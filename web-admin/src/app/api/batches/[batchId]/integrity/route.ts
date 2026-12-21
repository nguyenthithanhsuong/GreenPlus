import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { AuthService } from "../../../../../../backend/modules/auth/auth.service";
import { resolveTenantScope } from "../../../../../../backend/core/tenant-request";
import { runTenantScope } from "../../../../../../backend/core/tenant-store";
import { requirePermissionForUser, requireStorePermissionForUser } from "../../../../../../backend/core/authorization";
import { createServiceRoleSupabaseClient } from "../../../../../../backend/core/supabase";
import { controlPlaneDb } from "../../../../../../backend/core/identity-db";
import { activeControlStores, extractAdminToken, extractExplicitStoreId, portalTenantDb } from "../../../../../../backend/core/portal-tenant-db";
import { selectBackend } from "../../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { createTraceQr } from "../../../../../../../packages/supabase-shared/src/traceability-integrity.mjs";
import { businessBody,businessResponse,rpcResult,uuid,ok,failure } from "../../../../../../../packages/supabase-shared/src/business-api.mjs";
export const runtime="nodejs";
async function handlerPOST(request:Request,context:{params:Promise<{batchId:string}>}){try{
 await businessBody(request);
 const scope=await resolveTenantScope(request);
 const token=extractAdminToken(request);if(!token)throw failure('UNAUTHORIZED',401);
 const actor=await new AuthService().verifySession(token);
 await requirePermissionForUser(actor.id,'batches.update');
 if(!['admin','manager'].includes(actor.role.toLowerCase()))throw failure('FORBIDDEN',403);
 const id=uuid((await context.params).batchId);
 const docker=selectBackend()==='docker-multitenant';
 let storeId:string|null=scope?scope.storeIds[0]:extractExplicitStoreId(request);
 if(docker && !storeId){
  for(const s of await activeControlStores()){
   const found=await portalTenantDb(token,s.store_id).from('batches').select('store_id').eq('batch_id',id).maybeSingle();
   if(found.data?.store_id){storeId=s.store_id;break;}
  }
  if(!storeId)throw failure('NOT_FOUND',404);
 }
 return await runTenantScope(scope,async()=>{const db=createServiceRoleSupabaseClient();const batch=rpcResult(await db.from('batches').select('store_id,batch_id,product_id,supplier_id,harvest_date,expire_date').eq('batch_id',id).maybeSingle());if(!batch||!batch.store_id || (scope && !scope.storeIds.includes(batch.store_id)))throw failure('NOT_FOUND',404);if(scope)await requireStorePermissionForUser(actor.id,batch.store_id,'batches.update');const storeDb=docker?controlPlaneDb():db;const store=rpcResult(await storeDb.from('stores').select('store_id').eq('store_id',batch.store_id).eq('status','active').maybeSingle());if(!store)throw failure('NOT_FOUND',404);const product=rpcResult(await db.from('products').select('product_id').eq('product_id',batch.product_id).eq('store_id',batch.store_id).maybeSingle());const supplier=rpcResult(await db.from('suppliers').select('supplier_id').eq('supplier_id',batch.supplier_id).eq('store_id',batch.store_id).maybeSingle());if(!product||!supplier)throw failure('NOT_FOUND',404);const qrCode=createTraceQr(batch);const saved=rpcResult(await db.from('batches').update({qr_code:qrCode}).eq('batch_id',id).eq('store_id',batch.store_id).eq('product_id',batch.product_id).eq('supplier_id',batch.supplier_id).eq('harvest_date',batch.harvest_date).eq('expire_date',batch.expire_date).select('batch_id').maybeSingle());if(!saved)throw failure('INVALID',409);return ok({qrCode,integrity_status:'verified'});},{sessionToken:token,storeId,isPlatformAdmin:scope===null});
 }catch(e){return businessResponse(request,e);}}

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
