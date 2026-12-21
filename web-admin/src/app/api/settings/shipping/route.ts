import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { portalActor, managerStoreIds } from '../../../../../backend/core/manager-scope';
import { AppError } from '../../../../../backend/core/errors';
import { createServiceRoleSupabaseClient } from '../../../../../backend/core/supabase';
import { controlPlaneDb } from '../../../../../backend/core/identity-db';
import { extractAdminToken, portalTenantDb } from '../../../../../backend/core/portal-tenant-db';
import { selectBackend } from '../../../../../../packages/supabase-shared/src/backend-provider.mjs';
import { normalizeShippingConfig } from '../../../../../../packages/location/shipping-fee.mjs';
export const runtime='nodejs';
const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
async function actorStores(request:Request, write = false) {
  const actor=write ? await portalActor(request) : await portalActor(request,{allowEmployee:true});
  if (write && actor.role !== 'manager') throw new AppError('Không có quyền cập nhật phí vận chuyển',403);
  const docker=selectBackend()==='docker-multitenant';
  const db=docker?controlPlaneDb():createServiceRoleSupabaseClient();
  if(actor.role==='admin') {
    const {data,error}=await db.from('stores').select('store_id,name').order('name').limit(100);
    if(error)throw Error('Stores unavailable');
    return {db,stores:data??[],docker,canEdit:false};
  }
  const allowed=await managerStoreIds(actor.id);
  if(!allowed.length)return {db,stores:[],docker,canEdit:false};
  const {data,error}=await db.from('stores').select('store_id,name').in('store_id',allowed).order('name').limit(100);
  if(error)throw Error('Stores unavailable');
  return {db,stores:data??[],docker,canEdit:actor.role==='manager'};
}
async function handlerGET(request:Request) {
  try {
    const {db,stores,docker,canEdit}=await actorStores(request);
    const storeId=new URL(request.url).searchParams.get('storeId')??stores[0]?.store_id;
    if(!storeId) return Response.json({stores,storeId:null,config:null},{headers:{'Cache-Control':'no-store'}});
    if(!stores.some(store=>store.store_id===storeId))return Response.json({error:'Forbidden'},{status:403});
    const settingsDb=docker?portalTenantDb(extractAdminToken(request),storeId):db;
    const {data,error}=await settingsDb.from('store_settings').select('shipping_config,updated_at').eq('store_id',storeId).maybeSingle();
    if(error)throw Error('Settings unavailable');
    return Response.json({stores,storeId,config:normalizeShippingConfig(data?.shipping_config as Record<string,unknown>|null),updatedAt:data?.updated_at??null,canEdit},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {
    if(error instanceof AppError && (error.statusCode===401 || error.statusCode===403))
      return Response.json({error:error.statusCode===401?'Chưa đăng nhập':'Không có quyền truy cập'},{status:error.statusCode});
    return Response.json({error:'Không thể đọc cấu hình phí vận chuyển'},{status:503});
  }
}
async function handlerPUT(request:Request) {
  try {
    const origin=request.headers.get('origin');
    if(origin && origin!==new URL(request.url).origin)return Response.json({error:'Origin không hợp lệ'},{status:403});
    if(!(request.headers.get('content-type')??'').startsWith('application/json'))return Response.json({error:'JSON required'},{status:415});
    if(Number(request.headers.get('content-length')??0)>2048)return Response.json({error:'Payload quá lớn'},{status:413});
    const {db,stores,docker}=await actorStores(request, true);
    const body=await request.json() as {storeId?:string;config?:Record<string,unknown>;updatedAt?:string|null};
    if (!body.config || (body.updatedAt !== null && typeof body.updatedAt !== 'string')) throw new TypeError('Invalid settings update');
    if(!UUID.test(body.storeId??'') || !stores.some(store=>store.store_id===body.storeId))return Response.json({error:'Forbidden'},{status:403});
    const config=normalizeShippingConfig(body.config,{strict:true});
    const settingsDb=docker?portalTenantDb(extractAdminToken(request),body.storeId!):db;
    const now=new Date().toISOString();
    // Optimistic concurrency: do not silently overwrite another manager's edits.
    let query=settingsDb.from('store_settings').update({shipping_config:config,updated_at:now}).eq('store_id',body.storeId!);
    query=body.updatedAt===null?query.is('updated_at',null):query.eq('updated_at',body.updatedAt);
    const result=await query.select('updated_at').maybeSingle();
    if(result.error)throw Error('Settings write failed');
    let data=result.data;
    if(!data && docker && typeof body.updatedAt!=='string') {
      const inserted=await settingsDb.from('store_settings').insert({store_id:body.storeId!,shipping_config:config,updated_at:now}).select('updated_at').maybeSingle();
      if(inserted.error?.code==='23505')return Response.json({error:'Cấu hình đã thay đổi. Tải lại trước khi lưu.'},{status:409});
      if(inserted.error)throw Error('Settings write failed');
      data=inserted.data;
    }
    if(!data)return Response.json({error:'Cấu hình đã thay đổi hoặc không tồn tại. Tải lại trước khi lưu.'},{status:409});
    return Response.json({storeId:body.storeId,config,updatedAt:data.updated_at},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {
    if(error instanceof AppError && (error.statusCode===401 || error.statusCode===403))
      return Response.json({error:error.statusCode===401?'Chưa đăng nhập':'Không có quyền truy cập'},{status:error.statusCode});
    return Response.json({error:error instanceof TypeError?'Cấu hình phí ship không hợp lệ':'Không lưu được cài đặt phí vận chuyển'},{status:error instanceof TypeError?400:503});
  }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const PUT = withProviderRoute(handlerPUT);
