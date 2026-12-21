import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { portalActor } from "../../../../../backend/core/manager-scope";
import { fetchDockerGateway } from "../../../../../backend/core/docker-gateway.mjs";
import { AppError } from "../../../../../backend/core/errors";
import { readBoundedJson } from "../../../../../../packages/ai-core/response.mjs";
export const runtime = "nodejs";
const reply = (data: unknown, status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function guard(request: Request) {
  if(process.env.GREENPLUS_TENANCY_DEMO!=="true") throw new AppError("Unavailable",404);
  const actor=await portalActor(request);
  if(actor.role!=="admin") throw new AppError("Forbidden",403);
  if((await cookies()).get("greenplus_admin_storage_view")?.value!=="docker") throw new AppError("Select Docker first",409);
}
function failed(error: unknown){const status=error instanceof AppError?error.statusCode:503;return reply({error:status===503?"Docker unavailable":"Request denied"},status);}
async function handlerGET(request: Request){try{await guard(request);const results=await Promise.all([fetchDockerGateway("/catalog/operations"),fetchDockerGateway("/catalog/tenants"),fetchDockerGateway("/catalog/versions")]);if(results.some(r=>!r.ok))return reply({error:"Docker unavailable"},503);return reply({operations:results[0].data,tenants:results[1].data,versions:results[2].data});}catch(error){return failed(error);}}
async function handlerPOST(request: Request){try{await guard(request);if(request.headers.get("origin")!==new URL(request.url).origin)return reply({error:"Forbidden origin"},403);
 const input=await readBoundedJson(request,{maxBytes:1024}) as Record<string,unknown>;
 let path:string, body:unknown;
 if(input.kind==="service"&&Object.keys(input).length===3&&["db-admin","storage"].includes(String(input.service))&&["start","stop"].includes(String(input.action))){path="/catalog/operations";body={service:input.service,action:input.action};}
 else if(input.kind==="tenant"&&Object.keys(input).length===4&&typeof input.id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id)&&((input.expected==="ACTIVE"&&input.next==="SUSPENDED")||(input.expected==="SUSPENDED"&&input.next==="ACTIVE")||(input.expected==="FAILED"&&input.next==="PROVISIONING"))){path=`/catalog/tenants/${input.id}/state`;body={expected:input.expected,next:input.next};}
 else return reply({error:"Invalid action"},400);
 const response=await fetchDockerGateway(path,{method:"POST",body});return reply(response.data,response.status);
 }catch(error){return failed(error);}}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
