import { requireCustomerIdentity } from "../../../../../backend/core/request-auth";
import { getIdentityDb as getSupabaseServer } from "../../../../../backend/core/identity-db";
import { businessBody,businessResponse,rpcResult,uuid,addressInput,ok } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { resolveDeliveryAddress, LocationError } from "../../../../../../packages/location/index.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request:Request){try{const user=await requireCustomerIdentity(request);const items=rpcResult(await getSupabaseServer().from('gp_customer_addresses').select('id,label,address,latitude,longitude,is_default,created_at').eq('user_id',user.userId).order('is_default',{ascending:false}).order('created_at').limit(20));return ok({items});}catch(e){return businessResponse(request,e);}}
export async function POST(request:Request){try{const user=await requireCustomerIdentity(request);const input=addressInput(await businessBody(request));const verified=await resolveDeliveryAddress(input.p_address,{latitude:input.p_lat,longitude:input.p_lon});input.p_lat=verified.latitude;input.p_lon=verified.longitude;return ok(rpcResult(await getSupabaseServer().rpc('gp_write_address',{p_user:user.userId,p_action:'save',...input})));}catch(e){return businessResponse(request,e instanceof LocationError?Object.assign(new Error('INVALID'),{status:422}):e);}}
export async function DELETE(request:Request){try{const user=await requireCustomerIdentity(request);const body=await businessBody(request);return ok(rpcResult(await getSupabaseServer().rpc('gp_write_address',{p_user:user.userId,p_id:uuid(body.id),p_action:'delete',p_label:null,p_address:null,p_lat:null,p_lon:null,p_default:false})));}catch(e){return businessResponse(request,e);}}
