import test from 'node:test';
import assert from 'node:assert/strict';
import { commerceOptions } from '../web-client/frontend/stores/commerce-options.ts';
import { commerceScope, commerceHref, commerceSelectionKey, selectCommerceStore, selectedCommerceStore } from '../web-client/src/lib/stores/commerce-selection.ts';

const A='c0000000-0000-4000-8000-000000000001';
const B='e9000000-0000-4000-8000-000000000001';
const C='e9000000-0000-4000-8000-000000000002';
const stores=[{store_id:A,name:'A'},{store_id:B,name:'B'},{store_id:C,name:'C'},{store_id:'unused',name:'D'}];
const counts=[{storeId:A,cartItemCount:8,activeOrderCount:0,hasOrderHistory:false},
  {storeId:B,cartItemCount:0,activeOrderCount:1,hasOrderHistory:true},
  {storeId:C,cartItemCount:0,activeOrderCount:0,hasOrderHistory:true}];

test('orders take priority over carts, and zero-count history stays visible',()=>{
  assert.deepEqual(commerceOptions(stores,counts,null).map(s=>s.store_id),[B,A,C]);
  assert.deepEqual(stores.map(s=>s.store_id),[A,B,C,'unused']);
});
test('an emptied selected cart stays pinned; unavailable stores are not added',()=>{
  const empty=counts.map(row=>({...row,cartItemCount:0,activeOrderCount:0,hasOrderHistory:false}));
  assert.deepEqual(commerceOptions(stores,empty,A).map(s=>s.store_id),[A]);
  assert.deepEqual(commerceOptions(stores,empty,'removed'),[]);
  assert.equal(commerceOptions(stores,undefined,null).length,4,'failed summary permits existing active-store fallback');
});
test('shopping, cart and orders have independent account-scoped choices',()=>{
  const data=new Map([['greenplus:selected-store-v2',A]]);
  const events=[];
  globalThis.window={localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},dispatchEvent:e=>events.push(e.type)};
  try {
    selectCommerceStore('alice','cart',B);selectCommerceStore('alice','orders',C);
    assert.equal(selectedCommerceStore('alice','cart'),B);
    assert.equal(selectedCommerceStore('alice','orders'),C);
    assert.equal(selectedCommerceStore('bob','cart'),null);
    assert.equal(data.get('greenplus:selected-store-v2'),A);
    const previous=events.length;selectCommerceStore('alice','cart',B);assert.equal(events.length,previous);
    data.set(commerceSelectionKey('bob','cart'),'bad-input');assert.equal(selectedCommerceStore('bob','cart'),null);
  } finally {delete globalThis.window;}
});
test('commerce links carry their store across product/support/payment and preserve return targets',()=>{
  const target=commerceHref('/support?orderId=123&returnTo=%2Forders%3Fmode%3Dtrack#thread',B,'orders');
  const url=new URL(target,'https://customer.local');
  assert.equal(url.searchParams.get('storeId'),B);
  assert.equal(url.searchParams.get('returnTo'),'/orders?mode=track');
  assert.equal(url.hash,'#thread');
  assert.equal(commerceScope(target),'orders');
  assert.equal(commerceScope(commerceHref('/product-detail/123',B,'cart')),'cart');
  assert.equal(commerceScope('/orders/123/payment'),'orders');
  assert.equal(commerceScope('/dashboard?commerce=cart&storeId='+B),null);
  assert.equal(commerceScope('/green-creators'),null);
  assert.equal(commerceHref('https://outside.example/',B,'cart'),'https://outside.example/');
});
