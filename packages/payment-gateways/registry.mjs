import { createMomoPayment,validateMomoPaymentConfig,parseMomoNotification } from './momo.mjs';
import { createVnpayPayment,validateVnpayPaymentConfig,parseVnpayNotification } from './vnpay.mjs';

const providers=Object.freeze({
  momo:Object.freeze({validate:validateMomoPaymentConfig,create:createMomoPayment,parse:parseMomoNotification}),
  vnpay:Object.freeze({validate:validateVnpayPaymentConfig,create:createVnpayPayment,parse:parseVnpayNotification}),
});

export function paymentProvider(name) {
  if(typeof name!=='string'||!Object.hasOwn(providers,name))throw Object.assign(new Error('Unsupported online payment provider'),{code:'PAYMENT_PROVIDER_UNSUPPORTED'});
  return providers[name];
}
