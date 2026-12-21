import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { requireShipperAi } from "../../../../server/ai-actor";
import { shipperTenantDb } from "../../../../server/portal-db";
import { apiFailure, requireJsonOrigin, readBoundedJson } from "../../../../../../packages/ai-core/response.mjs";
import { listInquiries, startInquiry } from "../../../../../../packages/ai-core/general-support.mjs";
export const runtime = "nodejs";
async function context(request:Request, selected?:string|null, ability:"support.read"|"support.write"="support.read") {
  return requireShipperAi(request,ability,selected);
}
async function handlerGET(request:Request) {
  try {
    const actor=await context(request,new URL(request.url).searchParams.get("storeId"));
    return Response.json({items:await listInquiries(shipperTenantDb(request, actor.storeId),actor)},{headers:{"Cache-Control":"no-store"}});
  } catch(error) { return apiFailure(error); }
}
async function handlerPOST(request:Request) {
  try {
    requireJsonOrigin(request);
    const data=await readBoundedJson(request) as {storeId?:string;subject?:string};
    const actor=await context(request,data.storeId,"support.write");
    return Response.json(await startInquiry(shipperTenantDb(request, actor.storeId),actor,data.subject),{status:201,headers:{"Cache-Control":"no-store"}});
  } catch(error) { return apiFailure(error); }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
