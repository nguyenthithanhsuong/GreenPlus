import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { requireShipper, requireDeliveryOperator } from "../../../../server/shipper-auth";
import { shipperDb } from "../../../../server/shipper-db";
import { businessBody,businessResponse,rpcResult,uuid,ok,failure } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request:Request){try{
 const user=await requireShipper();if(user.role_name==="admin")return ok({items:[]});const db=shipperDb();
 const membership=rpcResult(await db.from('store_members').select('store_id').eq('user_id',user.user_id).eq('status','active'));
 const ids=(membership??[]).map(m=>m.store_id);if(!ids.length)return ok({items:[]});
 const stores=rpcResult(await db.from('stores').select('store_id,name').in('store_id',ids).eq('status','active'))??[];
 const existing=rpcResult(await db.from('gp_shipper_availability').select('store_id,available,updated_at').eq('user_id',user.user_id).in('store_id',ids))??[];
 return ok({items:stores.map(store=>({store_id:store.store_id,name:store.name,available:existing.find(row=>row.store_id===store.store_id)?.available??false,updated_at:existing.find(row=>row.store_id===store.store_id)?.updated_at??null}))});
}catch(e){return businessResponse(request,e);}}
export async function POST(request:Request){try{const user=await requireShipper();requireDeliveryOperator(user);const body=await businessBody(request);if(typeof body.available!=='boolean')throw failure('INVALID',400);if(selectBackend()==='docker-multitenant')return ok(await canonicalAction(request,'shipper',body.storeId)('shipper-availability',{available:body.available}));return ok(rpcResult(await shipperDb().rpc('gp_set_shipper_availability',{p_user:user.user_id,p_store:uuid(body.storeId),p_available:body.available})));}catch(e){return businessResponse(request,e);}}
