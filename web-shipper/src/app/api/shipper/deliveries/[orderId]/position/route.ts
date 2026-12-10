import { selectBackend } from "../../../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { requireShipper, requireDeliveryOperator } from "../../../../../../server/shipper-auth";
import { shipperDb } from "../../../../../../server/shipper-db";
import { businessBody,businessResponse,rpcResult,uuid,coordinate,ok } from "../../../../../../../../packages/supabase-shared/src/business-api.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function POST(request:Request,context:{params:Promise<{orderId:string}>}){try{const user=await requireShipper();requireDeliveryOperator(user);const body=await businessBody(request);if(selectBackend()==='docker-multitenant')return ok(await canonicalAction(request,'shipper',body.storeId)('delivery-publish',{orderId:uuid((await context.params).orderId),latitude:coordinate(body.latitude,-90,90),longitude:coordinate(body.longitude,-180,180)}));return ok(rpcResult(await shipperDb().rpc('gp_publish_delivery_position',{p_user:user.user_id,p_order:uuid((await context.params).orderId),p_lat:coordinate(body.latitude,-90,90),p_lon:coordinate(body.longitude,-180,180)})));}catch(e){return businessResponse(request,e);}}
