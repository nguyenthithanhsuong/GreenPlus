import test from 'node:test';
import assert from 'node:assert/strict';
import {signMomo,verifyMomo,signVnpay,verifyVnpay} from '../packages/payment-gateways/signatures.mjs';
import {createMomoPayment,parseMomoNotification,validateMomoPaymentConfig} from '../packages/payment-gateways/momo.mjs';
import {createVnpayPayment,parseVnpayNotification} from '../packages/payment-gateways/vnpay.mjs';
import {paymentProvider} from '../packages/payment-gateways/registry.mjs';

const momoEnv={MOMO_PARTNER_CODE:'MOMO',MOMO_ACCESS_KEY:'access',MOMO_SECRET_KEY:'momo-secret',MOMO_IPN_URL:'https://shop.example/api/payments/momo/notify',MOMO_REDIRECT_URL:'https://shop.example/orders/return'};
const vnpEnv={VNPAY_TMN_CODE:'ABC12345',VNPAY_HASH_SECRET:'vnp-secret',VNPAY_RETURN_URL:'https://shop.example/api/payments/vnpay/return'};
test('MoMo canonical signatures are stable, constant-time verified and reject changes',()=>{
 const body={partnerCode:'MOMO',accessKey:'access',requestId:'ref-12345678',amount:10000,orderId:'ref-12345678',orderInfo:'Order',redirectUrl:'https://shop.example/return',ipnUrl:'https://shop.example/notify',requestType:'captureWallet',extraData:'',lang:'vi'};
 const sig=signMomo(body,'momo-secret');
 assert.equal(sig.length,64);assert.ok(verifyMomo({...body,signature:sig},'momo-secret'));
 assert.ok(!verifyMomo({...body,amount:10001,signature:sig},'momo-secret'));
 assert.ok(!verifyMomo({...body,signature:'a'.repeat(128)},'momo-secret'));
});
test('MoMo payment session validates signed provider response and trusted HTTPS pay URL',async()=>{
 const reference='ref-12345678',amount=25000;
 const fetcher=async(_url,init)=>{
  const sent=JSON.parse(init.body);
  assert.ok(verifyMomo(sent,'momo-secret'));
  const result={requestId:reference,orderId:reference,amount,resultCode:0,payUrl:'https://test-payment.momo.vn/pay/example',message:'Success'};
  result.signature=signMomo(result,'momo-secret');
  return Response.json(result);
 };
 const session=await createMomoPayment({reference,amount,orderInfo:'GreenPlus test',env:momoEnv,fetcher});
 assert.equal(session.payUrl,'https://test-payment.momo.vn/pay/example');
 await assert.rejects(()=>createMomoPayment({reference,amount,env:momoEnv,fetcher:async()=>Response.json({requestId:reference,orderId:reference,amount,resultCode:0,payUrl:'https://evil.example/pay',signature:'0'.repeat(64)})}),/Invalid MoMo response/);
});
test('MoMo callback requires signed matching reference and exact VND amount',()=>{
 const payload={accessKey:'access',amount:25000,extraData:'',message:'Success',orderId:'ref-12345678',orderInfo:'Order',orderType:'momo_wallet',partnerCode:'MOMO',payType:'qr',requestId:'ref-12345678',responseTime:1,resultCode:0,transId:778899};
 payload.signature=signMomo(payload,'momo-secret');
 assert.deepEqual(parseMomoNotification(payload,{env:momoEnv,expectedReference:payload.orderId,expectedAmount:25000}),{provider:'momo',reference:payload.orderId,amount:25000,transactionId:'778899',success:true,eventKey:'778899',code:0});
 assert.throws(()=>parseMomoNotification(payload,{env:momoEnv,expectedReference:payload.orderId,expectedAmount:25001}),{code:'PAYMENT_ATTEMPT_MISMATCH'});
 const changed={...payload,amount:25001};
 assert.throws(()=>parseMomoNotification(changed,{env:momoEnv,expectedReference:payload.orderId,expectedAmount:25000}),{code:'INVALID_PAYMENT_SIGNATURE'});
});
test('VNPAY URL signs immutable order amount and uses VND minor units',()=>{
 const session=createVnpayPayment({reference:'ref-12345678',amount:25000,orderInfo:'GreenPlus order',ipAddress:'127.0.0.1',env:vnpEnv,now:new Date('2026-12-18T12:00:00Z')});
 const url=new URL(session.payUrl);
 const params=Object.fromEntries(url.searchParams);
 assert.equal(url.origin,'https://sandbox.vnpayment.vn');
 assert.equal(params.vnp_Amount,'2500000');
 assert.equal(params.vnp_CurrCode,'VND');
 assert.equal(params.vnp_Version,'2.1.0');
 assert.ok(verifyVnpay(params,'vnp-secret'));
});
test('VNPAY callback rejects tampering, wrong merchant, ref, amount, and unsuccessful transactions',()=>{
 const params={vnp_TmnCode:'ABC12345',vnp_TxnRef:'ref-12345678',vnp_Amount:'2500000',vnp_ResponseCode:'00',vnp_TransactionStatus:'00',vnp_TransactionNo:'778899',vnp_PayDate:'20261218120000'};
 params.vnp_SecureHash=signVnpay(params,'vnp-secret');
 assert.equal(parseVnpayNotification(params,{env:vnpEnv,expectedReference:params.vnp_TxnRef,expectedAmount:25000}).success,true);
 assert.throws(()=>parseVnpayNotification(params,{env:vnpEnv,expectedReference:params.vnp_TxnRef,expectedAmount:25001}),{code:'PAYMENT_ATTEMPT_MISMATCH'});
 assert.throws(()=>parseVnpayNotification({...params,vnp_TmnCode:'OTHER'},{env:vnpEnv,expectedReference:params.vnp_TxnRef,expectedAmount:25000}),{code:'INVALID_PAYMENT_SIGNATURE'});
 const fail={...params,vnp_ResponseCode:'24',vnp_TransactionStatus:'02'};fail.vnp_SecureHash=signVnpay(fail,'vnp-secret');
 assert.equal(parseVnpayNotification(fail,{env:vnpEnv,expectedReference:params.vnp_TxnRef,expectedAmount:25000}).success,false);
});
test('payment gateway providers fail closed for missing secrets and unsafe intent',async()=>{
 assert.throws(()=>createVnpayPayment({reference:'too-short',amount:10,env:vnpEnv}),TypeError);
 assert.throws(()=>createVnpayPayment({reference:'reference-12345678',amount:10000,env:{...vnpEnv,VNPAY_HASH_SECRET:''}}),{code:'PAYMENT_PROVIDER_NOT_CONFIGURED'});
 await assert.rejects(()=>createMomoPayment({reference:'ref-12345678',amount:10000,env:{...momoEnv,MOMO_SECRET_KEY:''}}),{code:'PAYMENT_PROVIDER_NOT_CONFIGURED'});
 assert.throws(()=>validateMomoPaymentConfig({...momoEnv,GREENPLUS_DOCKER:'true'}),{code:'PAYMENT_PROVIDER_NOT_CONFIGURED'});
 assert.equal(validateMomoPaymentConfig({...momoEnv,GREENPLUS_DOCKER:'true',MOMO_CANONICAL_IPN_URL:'https://bridge.example/gateway/v1/payments/momo/notify'}).ipnUrl,'https://bridge.example/gateway/v1/payments/momo/notify');
});
test('payment provider registry exposes verified adapters and rejects unknown providers',()=>{
 for(const name of ['momo','vnpay']){const provider=paymentProvider(name);assert.equal(typeof provider.validate,'function');assert.equal(typeof provider.create,'function');assert.equal(typeof provider.parse,'function');}
 assert.throws(()=>paymentProvider('cod'),{code:'PAYMENT_PROVIDER_UNSUPPORTED'});
});
