import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { buildCommerceSummary } from '../web-client/backend/modules/commerce-summary/summary-model.ts';

const cart=(id,store,updated=null)=>({cart_id:id,store_id:store,updated_at:updated,created_at:'2026-12-01T00:00:00Z'});
const item=(id,cartId,store,quantity=1)=>({cart_item_id:id,cart_id:cartId,store_id:store,quantity});
const order=(id,store,status)=>({order_id:id,store_id:store,status});

test('overall cart badge counts item rows across stores, independently of quantity',()=>{
  const result=buildCommerceSummary('customer',['A','B'],[cart('ca','A'),cart('cb','B')],
    [item('apple-A','ca','A',3),item('orange-A','ca','A',2),item('apple-B','cb','B',10)],[]);
  assert.equal(result.totals.cartItemCount,3);
  assert.deepEqual(result.stores.map(s=>s.cartItemCount),[2,1]);
});

test('processing counts real open orders; completed/cancelled remain history',()=>{
  const result=buildCommerceSummary('customer',['A','B'],[],[],[
    ...['pending','confirmed','preparing','delivering'].map((status,i)=>order(String(i),'A',status)),
    order('completed','B','completed'),order('cancelled','B','cancelled'),
  ]);
  assert.equal(result.totals.activeOrderCount,4);
  assert.deepEqual(result.stores.map(s=>[s.activeOrderCount,s.hasOrderHistory]),[[4,true],[0,true]]);
});

test('legacy duplicate carts use the latest populated cart without adding old carts',()=>{
  const carts=[cart('old','A','2026-12-01'),cart('current','A','2026-12-02'),cart('empty','A','2026-12-03')];
  const before=structuredClone(carts);
  const result=buildCommerceSummary('customer',['A'],carts,[
    item('old-1','old','A'),item('old-2','old','A'),item('current-1','current','A'),
  ],[]);
  assert.equal(result.totals.cartItemCount,1);
  assert.deepEqual(carts,before);
});

test('items must belong to an owned cart in the same active store',()=>{
  const result=buildCommerceSummary('customer',['A'],[cart('own','A'),cart('inactive','X')],[
    item('valid','own','A'),item('wrong-store','own','B'),item('other-customer','not-owned','A'),
    item('inactive','inactive','X'),item('zero','own','A',0),item('negative','own','A',-1),
  ],[order('inactive-order','X','pending')]);
  assert.equal(result.totals.cartItemCount,1);
  assert.equal(result.totals.activeOrderCount,0);
  assert.equal(result.stores.length,1);
});

test('a GET-created empty cart does not imply previous shopping activity',()=>{
  const result=buildCommerceSummary('customer',['A'],[cart('empty','A')],[],[]);
  assert.deepEqual(result.stores,[{storeId:'A',cartItemCount:0,activeOrderCount:0,hasOrderHistory:false}]);
});

test('a valid zero-quantity legacy row does not make an older cart count twice',()=>{
  const result=buildCommerceSummary('customer',['A'],[cart('old','A'),cart('new','A','2026-12-02')],
    [item('old','old','A'),item('zero','new','A',0)],[]);
  assert.equal(result.totals.cartItemCount,0);
});

test('repository reads beyond the response cap and scopes both orders and cart items to the customer',async()=>{
  const calls=[];
  const rows={stores:[{store_id:'A'}],carts:[cart('ca','A')],
    cart_items:Array.from({length:1005},(_,i)=>item(String(i),'ca','A')),
    orders:Array.from({length:505},(_,i)=>order(String(i),'A','pending'))};
  const db={from(table){
    const filters=[];
    const chain={select(){return chain;},eq(key,value){filters.push([key,value]);return chain;},
      order(){return chain;},range(from,to){chain.bounds=[from,to];return chain;},
      async abortSignal(){calls.push({table,filters,bounds:chain.bounds});return {data:rows[table].slice(chain.bounds[0],chain.bounds[1]+1),error:null};}};
    return chain;
  }};
  const file=new URL('../web-client/backend/modules/commerce-summary/summary.repository.ts',import.meta.url);
  const compiled=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  const module={exports:{}};
  new Function('require','module','exports',compiled)(name=>{
    if(name==='../../core/supabase')return {getSupabaseServer:()=>db};
    if(name==='../../core/errors')return {AppError:Error};
    if(name==='./summary-model')return {buildCommerceSummary};
    throw Error('Unexpected import');
  },module,module.exports);
  const result=await module.exports.readCustomerCommerceSummary('customer',new AbortController().signal);
  assert.equal(result.totals.cartItemCount,1005);
  assert.equal(result.totals.activeOrderCount,505);
  for(const call of calls.filter(c=>c.table!=='stores')){
    assert.deepEqual(call.filters,[[call.table==='cart_items'?'carts.user_id':'user_id','customer']]);
  }
});
