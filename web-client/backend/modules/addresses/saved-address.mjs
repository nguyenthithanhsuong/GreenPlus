// Shared checkout/quote lookup: address and coordinates are read from the authenticated user's row.
import {validUuid} from '../../../../packages/ai-core/policy.mjs';
import {validCoordinates,validStreetAddress} from '../../../../packages/location/index.mjs';
export async function readOwnedAddress(db,userId,id){
 if(!validUuid(userId)||!validUuid(id))throw Object.assign(new Error('Địa chỉ không hợp lệ'),{status:400});
 const {data,error}=await db.from('gp_customer_addresses').select('id,user_id,address,latitude,longitude').eq('id',id).eq('user_id',userId).maybeSingle();
 if(error)throw Object.assign(new Error('Không thể xác minh địa chỉ đã lưu'),{status:503});
 if(!data||data.user_id!==userId||data.id!==id)throw Object.assign(new Error('Không tìm thấy địa chỉ của bạn'),{status:404});
 if(!validCoordinates(data.latitude,data.longitude)||!validStreetAddress(data.address))throw Object.assign(new Error('Vui lòng xác minh lại địa chỉ trong sổ địa chỉ'),{status:422});
 return {address:data.address,latitude:data.latitude,longitude:data.longitude};
}
