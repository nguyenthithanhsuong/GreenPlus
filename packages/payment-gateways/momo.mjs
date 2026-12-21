import { selectBackend } from '../supabase-shared/src/backend-provider.mjs';
import { signMomo,verifyMomo } from './signatures.mjs';

const DEFAULT_ENDPOINT='https://test-payment.momo.vn/v2/gateway/api/create';
function config(env) {
  const ipnUrl=selectBackend(env)==='docker-multitenant'?env.MOMO_CANONICAL_IPN_URL:env.MOMO_IPN_URL;
  const required=['MOMO_PARTNER_CODE','MOMO_ACCESS_KEY','MOMO_SECRET_KEY','MOMO_REDIRECT_URL'];
  const missing=required.filter(key=>!env[key]);
  if(!ipnUrl)missing.push(selectBackend(env)==='docker-multitenant'?'MOMO_CANONICAL_IPN_URL':'MOMO_IPN_URL');
  if(missing.length)throw Object.assign(new Error('MoMo payment is not configured'),{code:'PAYMENT_PROVIDER_NOT_CONFIGURED',missing});
  const endpoint=env.MOMO_ENDPOINT||DEFAULT_ENDPOINT;
  const url=new URL(endpoint);
  if(url.protocol!=='https:' && !(env.NODE_ENV!=='production'&&['localhost','127.0.0.1'].includes(url.hostname)))throw new Error('MoMo endpoint must use HTTPS');
  for(const [key,value] of [['MOMO_IPN_URL',ipnUrl],['MOMO_REDIRECT_URL',env.MOMO_REDIRECT_URL]]){
    const callback=new URL(value);if(callback.protocol!=='https:'&&env.NODE_ENV==='production')throw new Error(key+' must use HTTPS');
  }
  return {partnerCode:env.MOMO_PARTNER_CODE,accessKey:env.MOMO_ACCESS_KEY,secret:env.MOMO_SECRET_KEY,endpoint,ipnUrl,redirectUrl:env.MOMO_REDIRECT_URL};
}
export function validateMomoPaymentConfig(env=process.env) { return config(env); }
export async function createMomoPayment({reference,amount,orderInfo,env=process.env,fetcher=fetch,timeoutMs=10000}) {
  if(typeof reference!=='string'||!/^[A-Za-z0-9_-]{8,64}$/.test(reference)||!Number.isSafeInteger(amount)||amount<1000||amount>999999999)throw new TypeError('Invalid MoMo payment intent');
  const c=config(env);
  const body={partnerCode:c.partnerCode,accessKey:c.accessKey,requestId:reference,amount,orderId:reference,orderInfo:String(orderInfo||'GreenPlus order').slice(0,100),redirectUrl:c.redirectUrl,ipnUrl:c.ipnUrl,requestType:'captureWallet',extraData:'',lang:'vi'};
  body.signature=signMomo(body,c.secret);
  const response=await fetcher(c.endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok)throw Object.assign(new Error('MoMo payment request failed'),{code:'PAYMENT_PROVIDER_UNAVAILABLE'});
  const result=await response.json();
  if(!result||!verifyMomo(result,c.secret)||result.requestId!==reference||result.orderId!==reference||Number(result.amount)!==amount||Number(result.resultCode)!==0||typeof result.payUrl!=='string')throw Object.assign(new Error('Invalid MoMo response'),{code:'PAYMENT_PROVIDER_INVALID_RESPONSE'});
  const payUrl=new URL(result.payUrl);
  if(payUrl.protocol!=='https:'||!['test-payment.momo.vn','payment.momo.vn'].includes(payUrl.hostname))throw new Error('Untrusted MoMo payment URL');
  return {provider:'momo',reference,amount,payUrl:payUrl.href,expiresAt:null};
}
export function parseMomoNotification(payload,{env=process.env,expectedReference,expectedAmount}={}) {
  const c=config(env);
  if(!verifyMomo(payload,c.secret))throw Object.assign(new Error('Invalid MoMo signature'),{code:'INVALID_PAYMENT_SIGNATURE'});
  const reference=String(payload.orderId??'');
  const amount=Number(payload.amount);
  if(reference!==expectedReference||payload.requestId!==expectedReference||!Number.isSafeInteger(amount)||amount!==expectedAmount)throw Object.assign(new Error('MoMo notification does not match payment attempt'),{code:'PAYMENT_ATTEMPT_MISMATCH'});
  const resultCode=Number(payload.resultCode);
  const transactionId=String(payload.transId??''),success=resultCode===0;
  if(success&&!transactionId)throw Object.assign(new Error('MoMo success callback has no transaction ID'),{code:'INVALID_PAYMENT_NOTIFICATION'});
  return {provider:'momo',reference,amount,transactionId,success,eventKey:String(payload.transId??payload.responseTime??''),code:resultCode};
}
