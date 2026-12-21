import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { readOwnedAddress } from "../../../../../backend/modules/addresses/saved-address.mjs";
import { getSupabaseServer } from "../../../../../backend/core/supabase";
import { LocationError } from '../../../../../../packages/location/index.mjs';
import { resolveCustomerAddressFallback } from '../../../../../backend/modules/addresses/vn-address-resolver';
import { requireCustomerIdentity } from '../../../../../backend/core/request-auth';
import { resolveStoreContext } from '../../../../../backend/core/store-context';
import { routedCheckout } from '../../../../../backend/modules/shipping/shipping.service';
import {checkoutIntent,type CheckoutIntentInput} from '../../../../../../packages/location/routed-checkout.mjs';
import { AppError } from '../../../../../backend/core/errors';
import { readBoundedJson } from '../../../../../../packages/ai-core/response.mjs';
import { selectBackend } from '../../../../../../packages/supabase-shared/src/backend-provider.mjs';
import { canonicalAction } from '../../../../../../packages/supabase-shared/src/canonical-request.mjs';
import { businessResponse } from '../../../../../../packages/supabase-shared/src/business-api.mjs';
export const runtime='nodejs';
async function handlerPOST(request:Request) {
  try {
    const identity=await requireCustomerIdentity(request);
    const input=await readBoundedJson(request,{maxBytes:8192}) as {storeId?:string;deliveryAddress?:string;deliveryAddressId?:string} & CheckoutIntentInput;
    if(!input||typeof input!=='object'||Array.isArray(input)||(input.storeId!==undefined&&typeof input.storeId!=='string')||(input.deliveryAddressId!==undefined&&typeof input.deliveryAddressId!=='string'))
      return Response.json({error:'Dữ liệu không hợp lệ'},{status:400,headers:{'Cache-Control':'no-store'}});
    if(input.deliveryAddressId===undefined&&(typeof input.deliveryAddress!=='string'||input.deliveryAddress.length<12||input.deliveryAddress.length>255))
      return Response.json({error:'Nhập địa chỉ giao hàng hợp lệ'}, {status:400});
    const selection={cartItemIds:input.cartItemIds,productId:input.productId,quantity:input.quantity,itemNote:input.itemNote};
    try{checkoutIntent(selection);}catch{return Response.json({error:'Danh sách đặt hàng không hợp lệ'},{status:400});}
    const store=await resolveStoreContext(input.storeId,identity);
    if(selectBackend()==='docker-multitenant'){
      if(typeof input.deliveryAddressId!=='string'||!input.deliveryAddressId.trim())
        return Response.json({error:'Chọn một địa chỉ đã lưu trước khi đặt hàng.'},{status:400,headers:{'Cache-Control':'no-store'}});
      try {
        const quote=await canonicalAction(request,'client',store.storeId)('shipping-quote',{addressId:input.deliveryAddressId.trim(),...selection});
        return Response.json(quote,{headers:{'Cache-Control':'no-store'}});
      } catch(error) { return businessResponse(request,error); }
    }
    const location=input.deliveryAddressId===undefined?await resolveCustomerAddressFallback(input.deliveryAddress ?? ''):await readOwnedAddress(getSupabaseServer(),identity.userId,input.deliveryAddressId);
    const quote=await routedCheckout(identity.userId,store.storeId,{address:input.deliveryAddressId===undefined?input.deliveryAddress??'':('address' in location?String(location.address):''),latitude:location.latitude,longitude:location.longitude},selection,true);
    return Response.json(quote, {headers:{'Cache-Control':'no-store'}});
  } catch(error) {
    const status=(error instanceof AppError)?error.statusCode:(error instanceof LocationError)?error.status:([400,401,403,404,413,415,422,503].includes((error as {status?:number})?.status??0)?(error as {status:number}).status:500);
    return Response.json({error:status===500?'Không thể tính phí giao hàng':(error instanceof Error?error.message:'Dữ liệu không hợp lệ')},{status});
  }
}

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
