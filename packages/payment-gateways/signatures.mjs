import { createHmac, timingSafeEqual } from 'node:crypto';

function equalHex(left,right) {
  if(typeof left!=='string'||typeof right!=='string'||left.length!==right.length||![64,128].includes(left.length)||!/^[a-f0-9]+$/i.test(left)||!/^[a-f0-9]+$/i.test(right))return false;
  return timingSafeEqual(Buffer.from(left,'hex'),Buffer.from(right,'hex'));
}
export function momoCanonicalString(payload) {
  return Object.keys(payload).filter(key=>key!=='signature').sort().map(key=>key+'='+String(payload[key]??'')).join('&');
}
export function signMomo(payload,secret) {
  if(!secret)throw new TypeError('MoMo secret is required');
  return createHmac('sha256',secret).update(momoCanonicalString(payload),'utf8').digest('hex');
}
export function verifyMomo(payload,secret) {
  return equalHex(payload?.signature,signMomo(payload,secret));
}
export function vnpayCanonicalString(params) {
  return Object.keys(params).filter(key=>key.startsWith('vnp_')&&!['vnp_SecureHash','vnp_SecureHashType'].includes(key))
    .sort().map(key=>encodeURIComponent(key)+'='+encodeURIComponent(String(params[key]??'')).replace(/%20/g,'+')).join('&');
}
export function signVnpay(params,secret) {
  if(!secret)throw new TypeError('VNPAY hash secret is required');
  return createHmac('sha512',secret).update(vnpayCanonicalString(params),'utf8').digest('hex');
}
export function verifyVnpay(params,secret) {
  return equalHex(params?.vnp_SecureHash,signVnpay(params,secret));
}
