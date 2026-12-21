import { withProviderRoute } from "../../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { requireShipperAi } from "../../../../../../server/ai-actor";
import { shipperTenantDb } from "../../../../../../server/portal-db";
import { apiFailure, requireJsonOrigin, readBoundedJson } from "../../../../../../../../packages/ai-core/response.mjs";
import { listInquiryMessages, sendInquiryMessage } from "../../../../../../../../packages/ai-core/general-support.mjs";
export const runtime = "nodejs";
async function context(request:Request, selected?:string|null, ability:"support.read"|"support.write"="support.read") {
  return requireShipperAi(request,ability,selected);
}
async function handlerGET(request:Request,{params}:{params:Promise<{inquiryId:string}>}) {
  try {
    const actor=await context(request,new URL(request.url).searchParams.get("storeId"));
    return Response.json({items:await listInquiryMessages(shipperTenantDb(request, actor.storeId),actor,(await params).inquiryId)},{headers:{"Cache-Control":"no-store"}});
  } catch(error) { return apiFailure(error); }
}
async function handlerPOST(request:Request,{params}:{params:Promise<{inquiryId:string}>}) {
  try {
    requireJsonOrigin(request);
    const data=await readBoundedJson(request) as {storeId?:string;body?:string};
    const actor=await context(request,data.storeId,"support.write");
    return Response.json(await sendInquiryMessage(shipperTenantDb(request, actor.storeId),actor,(await params).inquiryId,data.body),{status:201,headers:{"Cache-Control":"no-store"}});
  } catch(error) { return apiFailure(error); }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
