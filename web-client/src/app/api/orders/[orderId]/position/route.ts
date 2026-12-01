import { requireCustomerIdentity } from "../../../../../../backend/core/request-auth";
import { getSupabaseServer } from "../../../../../../backend/core/supabase";
import { businessResponse,rpcResult,uuid,ok } from "../../../../../../../packages/supabase-shared/src/business-api.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request:Request,context:{params:Promise<{orderId:string}>}){try{const user=await requireCustomerIdentity(request);const position=rpcResult(await getSupabaseServer().rpc('gp_read_delivery_position',{p_user:user.userId,p_order:uuid((await context.params).orderId)}));return ok({position:position??null});}catch(e){return businessResponse(request,e);}}
