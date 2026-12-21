import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { requireCustomerIdentity } from "../../../../../../backend/core/request-auth";
import { getSupabaseServer } from "../../../../../../backend/core/supabase";
import { businessResponse,rpcResult,uuid,ok } from "../../../../../../../packages/supabase-shared/src/business-api.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

async function handlerGET(request:Request,context:{params:Promise<{orderId:string}>}){try{const user=await requireCustomerIdentity(request);if(selectBackend()==='docker-multitenant'){const position=await canonicalAction(request,'client',new URL(request.url).searchParams.get('storeId'))('delivery-read',{orderId:uuid((await context.params).orderId)});return ok({position:position??null});}const position=rpcResult(await getSupabaseServer().rpc('gp_read_delivery_position',{p_user:user.userId,p_order:uuid((await context.params).orderId)}));return ok({position:position??null});}catch(e){return businessResponse(request,e);}}

export const GET = withProviderRoute(handlerGET);
