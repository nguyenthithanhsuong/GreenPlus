import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { controlConfig, controlRpc } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { runtimeProviderEnabled } from "../../../../../packages/supabase-shared/src/provider-context.mjs";
import { backendReadiness } from "../../../../../packages/supabase-shared/src/readiness.mjs";
import { canonicalBridgeHeaders } from "../../../../../packages/supabase-shared/src/canonical-client.mjs";
import { resolveProvisionerUrl } from "../../../../backend/modules/stores/store-tenancy.service";
import { platformDiagnostics, testBetterStack } from "../../../../../packages/supabase-shared/src/platform-diagnostics.mjs";
import { dockerStorageReady } from "../../../../../packages/supabase-shared/src/storage-provider.mjs";
import { callAiService } from "../../../../../packages/ai-core/ai-client.mjs";
import { readBoundedJson } from "../../../../../packages/ai-core/response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const COOKIE = "gp_control_auth";
const noStore = { "Cache-Control": "private, no-store" };
const respond = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: noStore });
const denied = () => respond({error:"Control administrator authentication required"},401);
const clientOptions = { auth: { persistSession:false, autoRefreshToken:false, detectSessionInUrl:false } };
const modes = ["supabase-online","docker-multitenant"] as const;
type Mode = typeof modes[number];
function config() {
  if (!runtimeProviderEnabled()) throw Error("Control routing disabled");
  const {base,key} = controlConfig();
  const anon = process.env.GREENPLUS_CONTROL_PLANE_ANON_KEY;
  if (!anon || anon === key) throw Error("Control public auth key missing");
  return {base,key,anon};
}
function authClient() {
  const {base,anon} = config();
  return createClient(base,anon,clientOptions);
}
async function allowed(userId:string) {
  const {base,key} = config();
  const {data,error} = await createClient(base,key,clientOptions).from("gp_cp_admins")
    .select("user_id").eq("user_id",userId).eq("enabled",true).maybeSingle();
  return !error && data?.user_id === userId;
}
function tokenFrom(request:Request) {
  return request.headers.get("cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="))?.slice(COOKIE.length+1) ?? "";
}
async function actorFor(token:string) {
  if (!token || token.length>8192) return null;
  const {data,error} = await authClient().auth.getUser(token);
  if (error || !data.user) return null;
  // getUser verifies the JWT with the independent Auth server first.
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1],"base64url").toString("utf8"));
    if (claims.sub!==data.user.id || claims.aal!=="aal2" ||
        typeof claims.exp!=="number" || claims.exp*1000<=Date.now() ||
        typeof claims.iat!=="number" || claims.iat*1000>Date.now()+30_000 || Date.now()-claims.iat*1000>15*60_000 ||
        !await allowed(data.user.id)) return null;
  } catch { return null; }
  return data.user.id;
}
async function probe(provider:Mode) {
  try {
    const env = {...process.env, GREENPLUS_DOCKER:provider==="docker-multitenant"?"true":"false",
      GreenPlus_Docker:undefined, GREENPLUS_BACKEND:undefined};
    const result = await backendReadiness(env);
    return result.provider===provider && result.ready;
  } catch {return false;}
}
async function status() {
  const state = await controlRpc("gp_cp_status");
  const [online,docker] = await Promise.all(modes.map(probe));
  return {...state, health:{"supabase-online":online,"docker-multitenant":docker}};
}
function businessDb() {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw Error("Business Supabase unavailable");
  const url = new URL(base);
  if (url.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/i.test(url.hostname) ||
      url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      url.origin === config().base || key === config().key) throw Error("Independent business Supabase required");
  return createClient(url.origin,key,clientOptions);
}
async function onlineStores(page:number) {
  const db=businessDb();
  const {data,error,count} = await db.from("stores").select("store_id,name,status,city,updated_at",{count:"exact"})
    .order("store_id").range(page*10,page*10+9).abortSignal(AbortSignal.timeout(6000));
  if(error || !Array.isArray(data) || count===null) throw Error("Business Supabase unavailable");
  return {items:data,total:count,page};
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
async function onlineStore(storeId:string) {
  const db=businessDb();
  const store=await db.from("stores").select("store_id,name,status,city,updated_at").eq("store_id",storeId).maybeSingle().abortSignal(AbortSignal.timeout(6000));
  if(store.error)throw Error("Store unavailable");
  if(!store.data)return respond({error:"Store not found"},404);
  const metrics=await Promise.all(["products","orders","inventory","audit_logs"].map(async table=>{
    const result=await db.from(table).select("*",{count:"exact",head:true}).eq("store_id",storeId).abortSignal(AbortSignal.timeout(6000));
    return [table,result.error?null:result.count];
  }));
  return respond({store:store.data,metrics:Object.fromEntries(metrics),checkedAt:new Date().toISOString()});
}
async function routingAudit(){
  const {base,key}=config();
  const {data,error}=await createClient(base,key,clientOptions).from("gp_cp_audit")
    .select("id,actor,operation,from_provider,to_provider,version,created_at").order("id",{ascending:false}).limit(50).abortSignal(AbortSignal.timeout(5000));
  if(error)throw Error("Routing audit unavailable");
  return data;
}
async function diagnostics(token:string){
  const required=async(ok:Promise<boolean>)=>{if(!await ok)throw Error("UNAVAILABLE");};
  let infrastructure:unknown=null;
  const results=await platformDiagnostics(process.env,fetch,{
    "docker-gateway":{label:"Docker · Gateway & identity",run:()=>required(probe("docker-multitenant"))},
    "docker-operator":{label:"Docker · Operator / Catalog",run:async()=>{const r=await operatorRequest(token,"inventory",0,undefined,undefined,true);if(!r.ok)throw Error("UNAVAILABLE");const data=await r.json();infrastructure={services:data.services,resources:data.resources,checkedAt:data.checkedAt};}},
    "docker-storage":{label:"Docker · Storage & S3",run:()=>required(dockerStorageReady())},
    "ai-rules":{label:"AI · Rules / Runtime",run:async()=>{await callAiService("complaints",{store_id:"00000000-0000-4000-8000-000000000000",text:"Kiểm tra kết nối AI Assist"},{timeoutMs:6000});}},
  });
  const {base,key}=config();
  const history=await createClient(base,key,clientOptions).from("gp_cp_diagnostic_runs")
    .select("id,actor,kind,created_at").order("created_at",{ascending:false}).limit(20).abortSignal(AbortSignal.timeout(5000));
  return {results,infrastructure,attempts:history.error?null:history.data,checkedAt:new Date().toISOString()};
}
async function operatorRequest(token:string, path:"inventory"|"action", page=0, body?:Record<string,unknown>, storeId?:string, resources=false) {
  const url=new URL(resolveProvisionerUrl());
  if(!url.pathname.endsWith("/v1/provision"))throw Error("Invalid Docker operator endpoint");
  const local=["localhost","127.0.0.1"].includes(url.hostname);
  if(process.env.VERCEL==="1" && (local || url.protocol!=="https:"))throw Error("Hosted operator requires HTTPS");
  const key=process.env.GREENPLUS_CANONICAL_IDENTITY_KEY;
  if(!key || !/^[a-f0-9]{64}$/.test(key))throw Error("Missing operator credential");
  if(process.env.VERCEL==="1"&&!/^[a-f0-9]{64}$/.test(process.env.GREENPLUS_BRIDGE_TOKEN??""))throw Error("Missing bridge credential");
  url.pathname=url.pathname.replace(/\/provision$/,"/operator/"+path);
  if(path==="inventory"){url.searchParams.set("page",String(page));if(storeId)url.searchParams.set("storeId",storeId);if(resources)url.searchParams.set("resources","1");}
  const response=await fetch(url,{method:path==="inventory"?"GET":"POST",
    headers:{...canonicalBridgeHeaders(),"x-greenplus-identity-key":key,"x-greenplus-control-token":token,"Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(30000)});
  if(!response.ok)return respond({error:"Docker operator unavailable or operation denied"},[400,401,403,409].includes(response.status)?response.status:503);
  return respond(await response.json(),response.status);
}
export async function GET(request:Request) {
  try {
    const token=tokenFrom(request);
    if (!await actorFor(token)) return denied();
    const params=new URL(request.url).searchParams;
    const view=params.get("view");
    if(view){
      const rawPage=params.get("page")??"0";
      if(!/^\d{1,4}$/.test(rawPage))return respond({error:"Invalid page"},400);
      const page=Number(rawPage);
      if(view==="diagnostics")return respond(await diagnostics(token));
      if(view==="routing-audit")return respond({items:await routingAudit()});
      if(view==="online-store"||view==="docker-store"){
        const storeId=params.get("storeId")??"";
        if(!uuid.test(storeId))return respond({error:"Invalid store ID"},400);
        return view==="online-store"?await onlineStore(storeId):await operatorRequest(token,"inventory",0,undefined,storeId);
      }
      if(view==="online")return respond(await onlineStores(page));
      if(view==="docker")return await operatorRequest(token,"inventory",page);
      if(view==="docker-metrics")return await operatorRequest(token,"inventory",page,undefined,undefined,true);
      return respond({error:"Invalid view"},400);
    }
    return respond(await status());
  } catch {return respond({error:"Control plane unavailable or disabled"},503);}
}
export async function POST(request:Request) {
  try {
    config();
    if(request.headers.get("origin")!==new URL(request.url).origin)return respond({error:"Forbidden origin"},403);
    const input = await readBoundedJson(request,{maxBytes:8192});
    if (input.action==="login") {
      if (typeof input.email!=="string" || input.email.length>254 || typeof input.password!=="string" ||
        input.password.length>1024 || typeof input.otp!=="string" || !/^\d{6}$/.test(input.otp)) return denied();
      const client = authClient();
      const {data,error} = await client.auth.signInWithPassword({email:input.email,password:input.password});
      if (error || !data.user || !await allowed(data.user.id)) return denied();
      const factors = await client.auth.mfa.listFactors();
      const factor = factors.data?.totp.find(item=>item.status==="verified");
      if (factors.error || !factor) return denied();
      const challenge = await client.auth.mfa.challengeAndVerify({factorId:factor.id,code:input.otp});
      const token = challenge.data?.access_token;
      if (challenge.error || !token || !await actorFor(token)) return denied();
      const result = respond({authenticated:true});
      result.cookies.set(COOKIE,token,{httpOnly:true,secure:new URL(request.url).protocol==="https:",sameSite:"strict",path:"/api/control-plane",maxAge:900});
      return result;
    }
    if (input.action==="logout") {
      const result=respond({authenticated:false});
      result.cookies.set(COOKIE,"",{httpOnly:true,secure:new URL(request.url).protocol==="https:",sameSite:"strict",path:"/api/control-plane",maxAge:0});
      return result;
    }
    const actor = await actorFor(tokenFrom(request));
    if (!actor) return denied();
    if(input.action==="test-ai"||input.action==="test-better-stack"){
      // This RPC records and rate-limits explicit synthetic tests across serverless instances.
      const gate=await controlRpc("gp_cp_diagnostic_begin",{p_actor:actor,p_kind:input.action});
      if(gate.allowed!==true)return respond({error:"Vui lòng chờ trước khi kiểm thử lại"},429);
      if(input.action==="test-better-stack")return respond(await testBetterStack());
      const level=input.level==="medium"?"medium":input.level==="high"?"high":"low";
      // Fixed synthetic fixture: no customer data, user prompt or secrets sent to an LLM.
      const data=await callAiService("chat",{store_id:"00000000-0000-4000-8000-000000000000",question:"Mã kiểm thử GreenPlus là gì?",level,locale:"vi",history:[],knowledge:[{id:"00000000-0000-4000-8000-000000000001",question:"Mã kiểm thử GreenPlus là gì?",answer:"Mã kiểm thử GreenPlus là GP-DEMO."}]},{timeoutMs:14000});
      return respond({answer:data.answer,mode:data.mode,runtime:data.runtime,level:data.level,degraded:data.degraded===true,handoff:data.handoff===true,modelVerified:data.mode==="hybrid_rag_llm"});
    }
    if(input.action==="docker-maintenance"){
      const {operation,storeId,version,confirmed}=input;
      if(typeof storeId!=="string" || !/^[0-9a-f-]{36}$/.test(storeId) || !["suspend","upgrade","activate"].includes(String(operation))
        || typeof version!=="number" || !Number.isSafeInteger(version) || confirmed!==true)return respond({error:"Invalid operation"},400);
      return await operatorRequest(tokenFrom(request),"action",0,{action:operation,storeId,version,confirmed});
    }
    const {action,version,provider} = input;
    if (action!=="pause" && action!=="activate" && action!=="resume") return respond({error:"Invalid action"},400);
    if (typeof version!=="number" || !Number.isSafeInteger(version) || version<1) return respond({error:"Invalid routing version"},400);
    if (action==="activate" || action==="resume") {
      const current = await controlRpc("gp_cp_status");
      if (current.version!==version || !current.paused || current.leases!==0) return respond({error:"Pause and drain requests first"},409);
      const target = action==="resume"?current.provider:provider;
      if (!modes.includes(target as Mode) || !await probe(target as Mode)) return respond({error:"Target database is not ready"},409);
    }
    const result = await controlRpc("gp_cp_change",{p_actor:actor,p_version:version,p_operation:action,p_provider:action==="activate"?provider:null});
    return result.conflict ? respond({error:"Routing version changed or requests still draining"},409) : respond(result);
  } catch(error) {
    const code=(error as {status?:number})?.status;
    return respond({error:"Control operation rejected"},code===400||code===403||code===413||code===415?code:503);
  }
}
