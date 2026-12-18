import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getCheckoutIdempotencyKey, clearCheckoutIdempotencyKey } from '../src/lib/orders/checkout-idempotency.ts';
import { isSellableBatch } from '../backend/modules/products/product-stock.ts';

const backing = new Map();
globalThis.sessionStorage = {
  getItem: (key) => backing.get(key) ?? null,
  setItem: (key,value) => backing.set(key,String(value)),
  removeItem: (key) => backing.delete(key),
};
const ctx = (change={}) => ({
  userId:'user-1',storeId:'store-1',cartId:'cart-1',
  items:[{cart_item_id:'line-1',quantity:2,note:''}],
  deliveryAddress:'42 Sample St',deliveryFee:15000,paymentMethod:'cod',
  ...change,
});
test('checkout key is valid and stable across retries and same-tab reloads', () => {
  backing.clear();
  const first=getCheckoutIdempotencyKey(ctx());
  assert.match(first,/^[A-Za-z0-9._:-]{8,128}$/);
  assert.equal(getCheckoutIdempotencyKey(ctx()),first);
});
test('checkout key varies by store, cart contents and address', () => {
  backing.clear();
  const first=getCheckoutIdempotencyKey(ctx());
  assert.notEqual(getCheckoutIdempotencyKey(ctx({storeId:'store-2'})),first);
  assert.notEqual(getCheckoutIdempotencyKey(ctx({items:[{cart_item_id:'line-1',quantity:3}]})),first);
  assert.notEqual(getCheckoutIdempotencyKey(ctx({deliveryAddress:'17 Another St'})),first);
});
test('one success clears only the associated cart key', () => {
  backing.clear();
  const initial=getCheckoutIdempotencyKey(ctx());
  const other=getCheckoutIdempotencyKey(ctx({cartId:'cart-2'}));
  clearCheckoutIdempotencyKey(ctx());
  assert.notEqual(getCheckoutIdempotencyKey(ctx()),initial);
  assert.equal(getCheckoutIdempotencyKey(ctx({cartId:'cart-2'})),other);
});
test('tampered cached identifier cannot be reused', () => {
  backing.clear();
  const c=ctx();const original=getCheckoutIdempotencyKey(c);
  const key=[...backing.keys()][0];const raw=JSON.parse(backing.get(key));
  backing.set(key,JSON.stringify({...raw,value:'bad key!'}));
  const next=getCheckoutIdempotencyKey(c);
  assert.notEqual(next,'bad key!');assert.match(next,/^[A-Za-z0-9._:-]{8,128}$/);
  assert.notEqual(next,original);
});
test('active customer checkout sends Idempotency-Key and idempotencyKey', () => {
  for (const path of ['frontend/orders/components/CartPage.tsx','frontend/orders/components/QuickCheckoutDrawer.tsx']) {
    const src=readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
    assert.match(src,/getCheckoutIdempotencyKey\(checkoutContext\)/);
    assert.match(src,/'?"Idempotency-Key"?: idempotencyKey/);
    assert.match(src,/\s+idempotencyKey,\s*\n/);
    assert.match(src,/clearCheckoutIdempotencyKey\(checkoutContext\)/);
    assert.match(src,/(?:checkoutInFlight|inFlight)\.current/);
  }
});
test('payment page operates on an existing order instead of repeating checkout', () => {
  const page = readFileSync(new URL('../src/app/orders/[orderId]/payment/page.tsx', import.meta.url), 'utf8');
  const component = readFileSync(new URL('../frontend/payment/components/OrderPaymentPage.tsx', import.meta.url), 'utf8');
  assert.match(page, /OrderPaymentPage/);
  assert.match(component, /\/api\/orders\/\$\{encodeURIComponent\(orderId\)\}/);
  assert.doesNotMatch(component, /\/confirm-payment|method:\s*["'](?:PUT|POST|PATCH)["']/);
  assert.doesNotMatch(component, /getCheckoutIdempotencyKey\(/);
});

test('API rejects missing or mismatching keys before geocoding', () => {
  for(const route of ['orders/route.ts','orders/checkout-selected/route.ts','orders/buy-now/route.ts']){
    const src=readFileSync(new URL('../src/app/api/'+route,import.meta.url),'utf8');
    const validate=src.indexOf('INVALID_IDEMPOTENCY_KEY');
    assert.ok(validate>=0,route);
    for(const call of ['resolveCustomerAddressFallback(deliveryAddress)','readOwnedAddress(']){
      const index=src.indexOf(call);
      assert.ok(index>validate,route+': '+call);
    }
    assert.match(src,/IDEMPOTENCY_KEY_MISMATCH/);
  }
});
test('batch with 100 units of available stock is sellable', () => {
  assert.equal(isSellableBatch('available','2030-12-31',100,new Date('2026-10-27T00:00:00Z')),true);
  assert.equal(isSellableBatch('available','2030-12-31',0,new Date('2026-10-27T00:00:00Z')),false);
  assert.equal(isSellableBatch('expired','2030-12-31',100,new Date('2026-10-27T00:00:00Z')),false);
});
test('product cards separate physical stock from missing price', () => {
  const src=readFileSync(new URL('../backend/modules/products/product.service.ts',import.meta.url),'utf8');
  assert.match(src,/const isAvailable = availableQuantity > 0/);
  assert.match(src,/const canPurchase =\s*isAvailable && price !== null && Number\.isFinite\(price\) && price > 0/);
  const repo=readFileSync(new URL('../backend/modules/products/product.repository.ts',import.meta.url),'utf8');
  assert.match(repo,/inventory\(quantity_available\)/);
  assert.match(repo,/\.eq\("inventory.store_id", storeId\)/);
  assert.match(repo,/isSellableBatch\(batch.status, batch.expire_date, available\)/);
});
