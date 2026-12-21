import { supabaseServer } from '../../core/supabase';
import { AppError } from '../../core/errors';
import { quoteRoutedShipping } from '../../../../packages/location/shipping-fee.mjs';
import {routeSnapshot,routedRequest, type CheckoutIntentInput, checkoutIntent} from '../../../../packages/location/routed-checkout.mjs';
import { RoadRoutingError } from '../../../../packages/location/road-routing.mjs';

/** Server-authoritative fee. Never accept price/distance/subtotal from a browser. */
async function shippingRoute(storeId:string, destination:{latitude:number;longitude:number}) {
  const [storeResult, configResult] = await Promise.all([
    supabaseServer.from('stores').select('store_id,latitude,longitude,status').eq('store_id',storeId).eq('status','active').maybeSingle(),
    supabaseServer.from('store_settings').select('shipping_config').eq('store_id',storeId).maybeSingle(),
  ]);
  if(storeResult.error||configResult.error)throw new AppError('Không lấy được cấu hình phí giao hàng',503);
  if(!storeResult.data)throw new AppError('Cửa hàng không hoạt động',404);
  const store=storeResult.data;
  try{
    const origin=(store.latitude==null||store.longitude==null)?null:{latitude:Number(store.latitude),longitude:Number(store.longitude)};
    const quote=await quoteRoutedShipping(configResult.data?.shipping_config as Record<string,unknown>|null,origin,destination);
    return {quote,route:routeSnapshot(quote,origin)};
  } catch(err) {
    if(err instanceof RoadRoutingError)throw new AppError(err.message,err.status);
    if(err instanceof RangeError)throw new AppError(err.message,422);
    throw new AppError('Cấu hình phí giao hàng không hợp lệ, liên hệ cửa hàng',503);
  }
}


// Preview and commit use the same database allocation and pricing rules.
// The first non-preview RPC resolves an already committed idempotency key
// without recalculating distance or changing the captured total.
export async function routedCheckout(userId:string,storeId:string,address:{address:string;latitude:number;longitude:number},
  selection:CheckoutIntentInput,preview=false) {
  let intent:Record<string,unknown>;
  try {intent=checkoutIntent(selection);}catch{throw new AppError('Yêu cầu đặt hàng không hợp lệ',400);}
  async function run(route:Record<string,number>|null) {
    const {data,error}=await supabaseServer.rpc('gp_checkout_routed',{
      p_user:userId,p_store:storeId,p_request:routedRequest(intent,address,{preview,route}),
    });
    if(error){
      const status=error.code==='P0002'?404:error.code==='42501'?403:['40001','P0001','40P01'].includes(error.code)?409:['22023','23514','22P02','22003'].includes(error.code)?422:503;
      throw new AppError(status===409?'Đơn hàng hoặc giá đã thay đổi, hãy tải lại báo giá và thử lại':status===404?'Không tìm thấy sản phẩm hoặc giỏ hàng':status===403?'Không có quyền đặt hàng':status===422?'Thông tin đặt hàng hoặc khoảng cách không hợp lệ':'Không thể xử lý đơn hàng',status);
    }
    return data;
  }
  if(!preview){
    const existing=await run(null);
    if(existing?.order_id)return existing;
    if(existing?.route_required!==true)throw new AppError('Phản hồi đặt hàng không hợp lệ',503);
  }
  const {route}=await shippingRoute(storeId,address);
  const result=await run(route);
  if(preview? !Number.isFinite(result?.fee)||!Number.isFinite(result?.total):!result?.order_id)throw new AppError('Phản hồi đặt hàng không hợp lệ',503);
  return result;
}
