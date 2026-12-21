import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkoutIntent,routedRequest,routeSnapshot} from '../packages/location/routed-checkout.mjs';
import {getCheckoutIdempotencyKey,clearCheckoutIdempotencyKey} from '../web-client/src/lib/orders/checkout-idempotency.ts';

const id='11111111-1111-4111-8111-111111111111';
const id2='22222222-2222-4222-8222-222222222222';
test('routed checkout accepts selected, buy-now, and full-cart intents only',()=>{
  assert.equal(checkoutIntent().mode,'cart');
  assert.deepEqual(checkoutIntent({cartItemIds:[id,id2]}).item_ids,[id,id2]);
  assert.equal(checkoutIntent({productId:id,quantity:2}).mode,'buy-now');
  for(const input of [{cartItemIds:[]},{cartItemIds:[id,id]},{cartItemIds:[id],productId:id,quantity:1},{productId:id,quantity:0},{productId:id,quantity:1.2},{quantity:1},{idempotencyKey:'bad'},{expectedTotal:-1},{expectedTotal:'50000'},{expectedTotal:Infinity},{note:{bad:true}}])assert.throws(()=>checkoutIntent(input),TypeError);
});
test('trusted routing snapshot preserves exact meters and discards browser fee and route',()=>{
  const intent=checkoutIntent({productId:id,quantity:1,fee:0,route:{meters:0},latitude:0});
  assert.equal(intent.fee,undefined);assert.equal(intent.route,undefined);
  const origin={latitude:10.0123456,longitude:106.1234567};
  const snapshot=routeSnapshot({distance_km:1.235,distance_meters:1234.5,distance_kind:'road_route'},origin);
  assert.deepEqual(snapshot,{meters:1234.5,origin_latitude:origin.latitude,origin_longitude:origin.longitude});
  assert.throws(()=>routeSnapshot({distance_km:1,distance_kind:'straight_line_estimate'},origin));
  assert.deepEqual(routedRequest(intent,{address:'Verified address',latitude:10,longitude:106},{route:snapshot}).route,snapshot);
});
test('idempotency key stays stable when shipping fee changes but changes for a new order note',t=>{
  const map=new Map();
  const original=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)}});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'sessionStorage',original);else delete globalThis.sessionStorage;});
  const ctx={userId:id,storeId:id2,cartId:id,items:[{cart_item_id:id,quantity:2}],deliveryAddress:'Verified address',deliveryFee:10000,paymentMethod:'cod',note:'A'};
  const key=getCheckoutIdempotencyKey(ctx);
  assert.equal(getCheckoutIdempotencyKey({...ctx,deliveryFee:20000}),key);
  assert.notEqual(getCheckoutIdempotencyKey({...ctx,note:'B'}),key);
  clearCheckoutIdempotencyKey(ctx);
});
test('all active checkout paths use same routed SQL transaction, quote never reserves stock',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  for(const path of ['orders/route.ts','orders/checkout-selected/route.ts','orders/buy-now/route.ts','shipping/quote/route.ts'])assert.match(read('web-client/src/app/api/'+path),/routedCheckout\(/);
  const sql=read('supabase/migrations/0028_routed_checkout.sql');
  assert.match(sql,/IF preview THEN RETURN jsonb_build_object\('fee'/);
  assert.ok(sql.indexOf('IF preview THEN RETURN')<sql.indexOf('INSERT INTO public.orders'));
  assert.match(sql,/IF expected IS NOT NULL AND expected<>subtotal\+fee/);
  assert.match(sql,/REVOKE ALL ON FUNCTION public.gp_checkout_routed\(uuid,uuid,jsonb\) FROM PUBLIC,anon,authenticated/);
  assert.doesNotMatch(sql,/INSERT INTO public.carts/);
  assert.match(sql,/DELETE FROM public.cart_items ci WHERE ci.cart_id=cart AND ci.store_id=p_store AND ci.cart_item_id=ANY\(planned_ids\)/);
});
