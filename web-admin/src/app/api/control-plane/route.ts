import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { controlConfig, controlRpc } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { runtimeProviderEnabled } from "../../../../../packages/supabase-shared/src/provider-context.mjs";
import { backendReadiness } from "../../../../../packages/supabase-shared/src/readiness.mjs";
import { readBoundedJson } from "../../../../../packages/ai-core/response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const COOKIE = "gp_control_auth";
const noStore = { "Cache-Control": "private, no-store" };
const respond = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: noStore });
const denied = () => respond({error:"Control administrator authentication required"},401);
const clientOptions = { auth: { persistSession:false, autoRefreshToken:false, detectSessionInUrl:false } };
const modes = ["supabase-online","docker-multitenant"] as const;
type Mode = typeof modes[number];
function config() {
  if (!runtimeProviderEnabled()) throw Error("Control preview disabled");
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
        typeof claims.iat!=="number" || Date.now()-claims.iat*1000>15*60_000 ||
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
export async function GET(request:Request) {
  try {
    if (!await actorFor(tokenFrom(request))) return denied();
    return respond(await status());
  } catch {return respond({error:"Control plane unavailable or disabled"},503);}
}
export async function POST(request:Request) {
  try {
    config();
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
