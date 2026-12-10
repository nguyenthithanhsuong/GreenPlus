import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { reminderStore, singleReminderStore } from '../web-client/src/lib/subscriptions/reminder-store.ts';
import { subscriptionProductContext } from '../web-client/backend/modules/subscriptions/subscription-product.ts';

const B='e9000000-0000-4000-8000-000000000001';
const C='e9000000-0000-4000-8000-000000000002';
const product={store_id:B,name:'Rau tại B',unit:'kg',image_url:'/b.jpg',status:'active',stores:{name:'Cửa hàng B',status:'active'}};

test('reminder store comes from its product, including object/array relations',()=>{
  const item=subscriptionProductContext(product);
  assert.equal(reminderStore(item),B);
  assert.equal(item.storeName,'Cửa hàng B');assert.equal(item.productName,'Rau tại B');
  assert.deepEqual(subscriptionProductContext([{...product,stores:[product.stores]}]),item);
});
test('missing, inactive or malformed store/product never falls back to the shopping store',()=>{
  for(const value of [null,[],{...product,store_id:null},{...product,status:'inactive'},{...product,stores:null},{...product,stores:{name:'B',status:'inactive'}}]){
    assert.equal(reminderStore(subscriptionProductContext(value)),null);
  }
  assert.equal(reminderStore({storeId:'malformed',canShop:true}),null);
  assert.equal(reminderStore({}),null);
});
test('bulk add only targets one known available store; mixed-store reminders require selection',()=>{
  const b=subscriptionProductContext(product),c={...b,storeId:C};
  assert.equal(singleReminderStore([b,{...b,productName:'Món khác'}]),B);
  assert.equal(singleReminderStore([b,c]),null);
  assert.equal(singleReminderStore([b,{storeId:B,canShop:false}]),null);
  assert.equal(singleReminderStore([]),null);
});
test('subscription list remains scoped to the authenticated customer and only enriches the read query',async()=>{
  const calls=[];
  const query={select:s=>{calls.push(['select',s]);return query},eq:(...v)=>{calls.push(['eq',...v]);return query},order:()=>query,limit:async()=>({data:[],error:null})};
  const db={from:name=>{assert.equal(name,'subscriptions');return query}};
  const source=readFileSync(new URL('../web-client/backend/modules/subscriptions/subscription.repository.ts',import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const mod={exports:{}};
  new Function('require','module','exports',compiled)(name=>{assert.equal(name,'../../core/supabase');return {supabaseServer:db}},mod,mod.exports);
  await new mod.exports.SubscriptionRepository().listSubscriptionsByUserId('authenticated-customer');
  assert(calls.some(c=>c[0]==='eq'&&c[1]==='user_id'&&c[2]==='authenticated-customer'));
  assert(calls.some(c=>c[0]==='select'&&c[1].includes('products(store_id,')&&c[1].includes('stores(name,status)')));
});
