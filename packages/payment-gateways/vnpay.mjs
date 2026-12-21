import { signVnpay,verifyVnpay } from './signatures.mjs';

function config(env) {
 const required=['VNPAY_TMN_CODE','VNPAY_HASH_SECRET','VNPAY_RETURN_URL'];
 const missing=required.filter(key=>!env[key]);
 if(missing.length)throw Object.assign(new Error('VNPAY payment is not configured'),{code:'PAYMENT_PROVIDER_NOT_CONFIGURED',missing});
 const endpoint=env.VNPAY_PAYMENT_URL||'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
 for(const value of [endpoint,env.VNPAY_RETURN_URL]){const url=new URL(value);if(url.protocol!=='https:'&&env.NODE_ENV==='production')throw new Error('VNPAY URLs must use HTTPS');}
 return {tmnCode:env.VNPAY_TMN_CODE,secret:env.VNPAY_HASH_SECRET,returnUrl:env.VNPAY_RETURN_URL,endpoint};
}
export function validateVnpayPaymentConfig(env=process.env) { return config(env); }
function vnDate(date) {
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date);
 const v=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 return v.year+v.month+v.day+v.hour+v.minute+v.second;
}
export function createVnpayPayment({reference,amount,orderInfo,ipAddress='127.0.0.1',env=process.env,now=new Date()}) {
 if(typeof reference!=='string'||!/^[A-Za-z0-9_-]{8,64}$/.test(reference)||!Number.isSafeInteger(amount)||amount<1000||amount>999999999)throw new TypeError('Invalid VNPAY payment intent');
 if(typeof ipAddress!=='string'||ipAddress.length>45||!/^[0-9a-fA-F:.]+$/.test(ipAddress))throw new TypeError('Invalid payment client IP');
 const c=config(env);
 const params={vnp_Version:'2.1.0',vnp_Command:'pay',vnp_TmnCode:c.tmnCode,vnp_Amount:String(amount*100),vnp_CurrCode:'VND',vnp_TxnRef:reference,vnp_OrderInfo:String(orderInfo||'GreenPlus order').replace(/[\r\n]/g,' ').slice(0,255),vnp_OrderType:'other',vnp_Locale:'vn',vnp_ReturnUrl:c.returnUrl,vnp_IpAddr:ipAddress,vnp_CreateDate:vnDate(now)};
 params.vnp_SecureHash=signVnpay(params,c.secret);
 const url=new URL(c.endpoint);
 for(const key of Object.keys(params).sort())url.searchParams.append(key,params[key]);
 return {provider:'vnpay',reference,amount,payUrl:url.href,expiresAt:new Date(now.getTime()+15*60*1000).toISOString()};
}
export function parseVnpayNotification(params,{env=process.env,expectedReference,expectedAmount}={}) {
 const c=config(env);
 if(!verifyVnpay(params,c.secret)||params.vnp_TmnCode!==c.tmnCode)throw Object.assign(new Error('Invalid VNPAY signature or merchant'),{code:'INVALID_PAYMENT_SIGNATURE'});
 const reference=String(params.vnp_TxnRef??''),rawAmount=Number(params.vnp_Amount);
 if(reference!==expectedReference||!Number.isSafeInteger(rawAmount)||rawAmount!==expectedAmount*100)throw Object.assign(new Error('VNPAY notification does not match payment attempt'),{code:'PAYMENT_ATTEMPT_MISMATCH'});
 const code=String(params.vnp_ResponseCode??''),status=String(params.vnp_TransactionStatus??'');
 const transactionId=String(params.vnp_TransactionNo??''),success=code==='00'&&status==='00';
 if(success&&!transactionId)throw Object.assign(new Error('VNPAY success callback has no transaction ID'),{code:'INVALID_PAYMENT_NOTIFICATION'});
 return {provider:'vnpay',reference,amount:rawAmount/100,transactionId,success,eventKey:String(params.vnp_TransactionNo??params.vnp_PayDate??''),code,status};
}
