import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { assertCustomerId, requireCustomerIdentity } from "../../../../backend/core/request-auth";
import { resolveStoreContext } from "../../../../backend/core/store-context";
import { getSupabaseServer } from "../../../../backend/core/supabase";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessBody,businessResponse,failure,rpcResult,uuid,ok } from "../../../../../packages/supabase-shared/src/business-api.mjs";

const handlerPOST = withSentry(async (request:Request) => {
  try {
    const origin=request.headers.get("origin");
    if(origin&&origin!==new URL(request.url).origin)throw failure("FORBIDDEN",403);
    const actor=await requireCustomerIdentity(request), body=await businessBody(request);
    const requested=body.userId??body.user_id;
    if(requested!==undefined&&typeof requested!=="string")throw failure("INVALID",400);
    const userId=assertCustomerId(requested as string|undefined,actor.userId);
    const store=await resolveStoreContext(new URL(request.url).searchParams.get("storeId"),actor);
    const orderId=uuid(body.orderId??body.order_id);
    const type=body.type, description=typeof body.description==="string"?body.description.trim():"";
    if(typeof type!=="string"||!["quality","damaged","missing_items","wrong_item","late_delivery","other"].includes(type)||
      description.length<10||description.length>3000)throw failure("INVALID",400);
    const result=selectBackend()==="docker-multitenant"
      ? await canonicalAction(request,"client",store.storeId)("client-complaint-submit",{orderId,type,description})
      : rpcResult(await getSupabaseServer().rpc("gp_submit_complaint",{p_store:store.storeId,p_actor:userId,p_order:orderId,p_type:type,p_description:description}));
    if(!result||typeof result!=="object"||!("complaintId" in result))throw failure("UNAVAILABLE",503);
    // Complaint + job committed together. AI outage never prevents submission.
    return Response.json({...result,aiClassification:{status:"queued",requiresHumanReview:true}},
      {status:201,headers:{"Cache-Control":"no-store"}});
  }catch(error){return businessResponse(request,error);}
});

const handlerGET = withSentry(async (request:Request) => {
  try {
    const actor=await requireCustomerIdentity(request), params=new URL(request.url).searchParams;
    const userId=assertCustomerId(params.get("userId")??params.get("user_id")??undefined,actor.userId);
    const store=await resolveStoreContext(params.get("storeId"),actor);
    const items=selectBackend()==="docker-multitenant"
      ? await canonicalAction(request,"client",store.storeId)("client-complaints",{})
      : rpcResult(await getSupabaseServer().rpc("gp_list_complaints",{p_store:store.storeId,p_actor:userId}));
    if(!Array.isArray(items))throw failure("UNAVAILABLE",503);
    return ok({items});
  }catch(error){return businessResponse(request,error);}
});

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
export const GET = withProviderRoute(handlerGET);
