import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createCanonicalGateway } from '../docker/three-tier/canonical/gateway.mjs';
import { businessPayload,businessSql } from '../docker/three-tier/canonical/business.mjs';
import { signMomo } from '../packages/payment-gateways/signatures.mjs';
import { createCanonicalBusinessClient } from '../packages/supabase-shared/src/canonical-client.mjs';

const gatewayKey='1'.repeat(64),jwtSecret='2'.repeat(64);
const store='00000000-0000-4000-8000-000000000001';
const row={store_id:store,status:'ACTIVE',tier:'regular',slot:'shared'};
const storeToken=Buffer.from(store.replaceAll('-',''),'hex').toString('base64url');
const reference='G'+storeToken+Buffer.from(randomUUID().replaceAll('-',''),'hex').toString('base64url');
const response=(value,status=200)=>new Response(JSON.stringify(value),{status});

async function withGateway(fetcher,fn){
 const server=createCanonicalGateway({key:gatewayKey,jwtSecret,fetcher});server.listen(0,'127.0.0.1');await once(server,'listening');
 try{await fn(`http://127.0.0.1:${server.address().port}`);}finally{server.closeAllConnections();server.close();}
}

test('canonical payment action derives the customer and tenant from signed identity and validates idempotency',()=>{
 const sql=businessSql('shared','public');
 assert.match(sql,/gp_canonical_begin_payment\(p_order uuid,p_provider text,p_request_key text\)/);
 assert.match(sql,/gp_begin_online_payment\(p_order,\(c->>'user_id'\)::uuid,\(c->>'store_id'\)::uuid,p_provider,p_request_key\)/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION "public"\.gp_canonical_begin_payment\(uuid,text,text\) TO greenplus_canonical_rpc/);
 assert.deepEqual(businessPayload('client-payment-begin',{orderId:store,provider:'momo',requestKey:'checkout-1234'}),{p_order:store,p_provider:'momo',p_request_key:'checkout-1234'});
 for(const bad of [{orderId:store,provider:'cod',requestKey:'checkout-1234'},{orderId:store,provider:'momo',requestKey:'short'},{orderId:randomUUID(),provider:'momo',requestKey:'checkout-1234',userId:store}])assert.throws(()=>businessPayload('client-payment-begin',bad));
});

test('canonical MoMo callback verifies signature and amount before tenant-scoped settlement',async()=>{
 const prior={};for(const [key,value] of Object.entries({MOMO_PARTNER_CODE:'MOMO',MOMO_ACCESS_KEY:'access',MOMO_SECRET_KEY:'momo-test-secret',MOMO_IPN_URL:'https://payments.example/v1/payments/momo/notify',MOMO_REDIRECT_URL:'https://shop.example/orders'})){prior[key]=process.env[key];process.env[key]=value;}
 const calls=[];
 const fetcher=async(input,init={})=>{
  const url=new URL(input);calls.push({url,init});
  if(url.hostname==='canonical-catalog-rest')return response([row]);
  assert.equal(url.hostname,'canonical-shared-rest');
  const claims=JSON.parse(Buffer.from(new Headers(init.headers).get('authorization').slice(7).split('.')[1],'base64url').toString());
  assert.equal(claims.role,'greenplus_canonical_write');assert.equal(claims.store_id,store);assert.equal(claims.schema,'public');
  if(url.pathname==='/rpc/gp_lookup_payment_attempt')return response({reference,provider:'momo',amount:25000,status:'pending'});
  if(url.pathname==='/rpc/gp_apply_payment_notification'){
   assert.deepEqual(JSON.parse(init.body),{p_provider:'momo',p_reference:reference,p_transaction:'tx-123',p_amount:25000,p_success:true,p_event_key:'tx-123'});
   return response({status:'paid',replayed:false});
  }
  throw Error('Unexpected RPC '+url.pathname);
 };
 try{
  await withGateway(fetcher,async base=>{
   const payload={accessKey:'access',amount:25000,extraData:'',message:'Success',orderId:reference,orderInfo:'GreenPlus',orderType:'momo_wallet',partnerCode:'MOMO',payType:'qr',requestId:reference,responseTime:1,resultCode:0,transId:'tx-123'};
   payload.signature=signMomo(payload,process.env.MOMO_SECRET_KEY);
   let result=await fetch(base+'/v1/payments/momo/notify',{method:'POST',headers:{'Content-Type':'application/json','Connection':'close'},body:JSON.stringify(payload)});
   assert.equal(result.status,204);assert.equal(calls.filter(c=>c.url.pathname==='/rpc/gp_apply_payment_notification').length,1);
   const invalid={...payload,amount:25001};
   result=await fetch(base+'/v1/payments/momo/notify',{method:'POST',headers:{'Content-Type':'application/json','Connection':'close'},body:JSON.stringify(invalid)});
   assert.equal(result.status,400);assert.equal(calls.filter(c=>c.url.pathname==='/rpc/gp_apply_payment_notification').length,1);
  });
 }finally{for(const key of Object.keys(prior)){if(prior[key]===undefined)delete process.env[key];else process.env[key]=prior[key];}}
});

test('canonical client permits payment initiation and keeps other portal actions denied',async()=>{
 const calls=[];
 const action=createCanonicalBusinessClient({
  session:'gpc1.payload.signature',storeId:store,portal:'client',
  env:{GREENPLUS_DOCKER:'true',GREENPLUS_CANONICAL_IDENTITY_KEY:'a'.repeat(64)},
  fetcher:async(url,init)=>{calls.push({url,init});return response({reference,status:'pending'});}
 });
 const result=await action('client-payment-begin',{orderId:store,provider:'momo',requestKey:'checkout-1234'});
 assert.equal(result.status,'pending');
 assert.match(calls[0].url,/\/actions\/client-payment-begin$/);
 await assert.rejects(()=>action('admin-orders',{}),/Unsupported business action/);
 assert.equal(calls.length,1);
});
