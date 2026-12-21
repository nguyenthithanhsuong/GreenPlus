import {readBoundedJson} from '../../ai-core/response.mjs';
import {validUuid} from '../../ai-core/policy.mjs';
export const messages=Object.freeze({
 vi:{INVALID:'Dữ liệu không hợp lệ',FORBIDDEN:'Không có quyền',NOT_FOUND:'Không tìm thấy dữ liệu',RATE_LIMIT:'Vui lòng thử lại sau',UNAVAILABLE:'Dịch vụ hiện không sẵn sàng',UNAUTHORIZED:'Vui lòng đăng nhập'},
 en:{INVALID:'Invalid input',FORBIDDEN:'Access denied',NOT_FOUND:'Resource not found',RATE_LIMIT:'Please try again later',UNAVAILABLE:'Service temporarily unavailable',UNAUTHORIZED:'Please sign in'}
});
export function requestLocale(request){return /^(en)([-,;]|$)/i.test((request.headers.get('x-greenplus-locale')||request.headers.get('accept-language')||'').trim())?'en':'vi';}
export function failure(code,status){return Object.assign(new Error(code),{status,code});}
export function businessResponse(request,error){const raw=error?.statusCode??error?.status;const status=[400,401,403,404,409,413,415,422,429,503].includes(raw)?raw:503;const code=status===401?'UNAUTHORIZED':status===403?'FORBIDDEN':status===404?'NOT_FOUND':status===429?'RATE_LIMIT':status>=500?'UNAVAILABLE':'INVALID';return Response.json({code,error:messages[requestLocale(request)][code]},{status,headers:{'Cache-Control':'no-store','Vary':'Accept-Language, X-Greenplus-Locale'}});}
export function rpcResult(result){if(result.error){const status={'42501':403,'P0002':404,'22023':400,'P0001':429,'23514':400}[result.error.code]||503;throw failure('RPC_FAILED',status);}return result.data;}
export function uuid(value){if(!validUuid(value))throw failure('INVALID',400);return value;}
export function coordinate(value,min,max){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw failure('INVALID',400);return value;}
export function addressInput(body){if(typeof body.label!=='string'||!body.label.trim()||body.label.length>80||typeof body.address!=='string'||!body.address.trim()||body.address.length>255||typeof body.isDefault!=='boolean')throw failure('INVALID',400);return {p_id:body.id==null?null:uuid(body.id),p_label:body.label.trim(),p_address:body.address.trim(),p_lat:coordinate(body.latitude,-90,90),p_lon:coordinate(body.longitude,-180,180),p_default:body.isDefault};}
export async function businessBody(request){return readBoundedJson(request,{maxBytes:8192});}
export const ok=data=>Response.json(data,{headers:{'Cache-Control':'no-store'}});
