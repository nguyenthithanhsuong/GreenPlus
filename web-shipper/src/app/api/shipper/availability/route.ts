import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { requireShipper, requireDeliveryOperator } from "../../../../server/shipper-auth";
import { shipperDb } from "../../../../server/shipper-db";
import { shipperIdentityDb } from "../../../../server/identity-db";
import { businessBody,businessResponse,rpcResult,uuid,ok,failure } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

async function handlerGET(request:Request){try{
 const user=await requireShipper();if(user.role_name==="admin")return ok({items:[]});const db=shipperIdentityDb();
 const membership=rpcResult(await db.from('store_members').select('store_id').eq('user_id',user.user_id).eq('status','active'));
 const ids=(membership??[]).map(m=>m.store_id);if(!ids.length)return ok({items:[]});
 const stores=rpcResult(await db.from('stores').select('store_id,name').in('store_id',ids).eq('status','active'))??[];
 if (selectBackend() === "docker-multitenant") {
   const items = [];
   for (let cursor = 0; cursor < stores.length; cursor += 6) {
     const batch = await Promise.all(stores.slice(cursor, cursor + 6).map(async store => {
       const state = await canonicalAction(request, "shipper", store.store_id)("shipper-availability-read", {}) as {
         available?: unknown; updated_at?: unknown;
       } | null;
       if (typeof state?.available !== "boolean" || (state.updated_at !== null && typeof state.updated_at !== "string"))
         throw failure("UNAVAILABLE", 503);
       return { ...store, available: state.available, updated_at: state.updated_at };
     }));
     items.push(...batch);
   }
   return ok({ items });
 }
 const existing=rpcResult(await shipperDb().from('gp_shipper_availability').select('store_id,available,updated_at').eq('user_id',user.user_id).in('store_id',ids))??[];
 return ok({items:stores.map(store=>({store_id:store.store_id,name:store.name,available:existing.find(row=>row.store_id===store.store_id)?.available??false,updated_at:existing.find(row=>row.store_id===store.store_id)?.updated_at??null}))});
}catch(e){return businessResponse(request,e);}}
async function handlerPOST(request:Request){try{if(request.headers.get("origin")!==new URL(request.url).origin)throw failure("FORBIDDEN",403);const user=await requireShipper();requireDeliveryOperator(user);const body=await businessBody(request);if(typeof body.available!=='boolean')throw failure('INVALID',400);if(selectBackend()==='docker-multitenant')return ok(await canonicalAction(request,'shipper',body.storeId)('shipper-availability',{available:body.available}));return ok(rpcResult(await shipperDb().rpc('gp_set_shipper_availability',{p_user:user.user_id,p_store:uuid(body.storeId),p_available:body.available})));}catch(e){return businessResponse(request,e);}}

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
