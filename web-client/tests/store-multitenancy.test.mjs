import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { randomUUID } from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..');

// Use Node's type stripper for these plain TS modules. Resolve only the
// two explicit relative imports in the real production store adapter.
function moduleUrl(rel,imports={}) {
  let source=stripTypeScriptTypes(fs.readFileSync(path.join(root,rel),'utf8'));
  for(const [name,url] of Object.entries(imports)){
    const target=JSON.stringify(name);
    assert.ok(source.includes(target),name);
    source=source.replace(target,JSON.stringify(url));
  }
  return 'data:text/javascript;base64,'+Buffer.from(source+'\n// '+randomUUID()).toString('base64');
}

async function init() {
  const entries = new Map();
  const sent = [];
  globalThis.window = {
    location: { origin: 'http://localhost:3000' },
    localStorage: {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => entries.set(key, value),
      removeItem: (key) => entries.delete(key),
    },
    dispatchEvent: (event) => sent.push(event),
  };
  globalThis.CustomEvent = class { constructor(type, options) { this.type = type; this.detail = options?.detail; } };
  const selectionsUrl=moduleUrl('src/lib/stores/store-selection.ts');
  const selections=await import(selectionsUrl);
  let calls = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ input, init });
    return { ok: true, status: 200 };
  };
  const {storeFetch}=await import(moduleUrl('src/lib/stores/store-fetch.ts',{
    './store-selection':selectionsUrl,'../commerce/commerce-events':moduleUrl('src/lib/commerce/commerce-events.ts'),
  }));
  return { selections, storeFetch, calls, sent, entries };
}

const STORE_A = '11111111-1111-4111-8111-111111111111';
const STORE_B = '22222222-2222-4222-8222-222222222222';

test('GET cart and orders use explicitly selected store', async () => {
  const { selections, storeFetch, calls } = await init();
  selections.selectStore(STORE_A);
  await storeFetch('/api/cart?userId=abc');
  await storeFetch('/api/orders?userId=abc');
  assert.equal(new URL(calls[0].input, 'http://localhost').searchParams.get('storeId'), STORE_A);
  assert.equal(new URL(calls[1].input, 'http://localhost').searchParams.get('storeId'), STORE_A);
});

test('JSON mutations for cart, order, cancel and payment carry storeId', async () => {
  const { selections, storeFetch, calls, sent } = await init();
  selections.selectStore(STORE_A);
  for (const [endpoint, method] of [
    ['/api/cart', 'POST'],
    ['/api/cart', 'PUT'],
    ['/api/cart', 'DELETE'],
    ['/api/cart/note', 'PUT'],
    ['/api/orders', 'POST'],
    ['/api/orders/order-123/cancel', 'PUT'],
    ['/api/orders/order-123/confirm-payment', 'PUT'],
  ]) {
    await storeFetch(endpoint, { method, body: JSON.stringify({ userId: 'abc' }) });
  }
  for (const call of calls) {
    assert.equal(new URL(call.input, 'http://localhost').searchParams.get('storeId'), STORE_A);
    assert.equal(JSON.parse(call.init.body).storeId, STORE_A);
  }
  assert.equal(sent.filter(event=>event.type==='greenplus:customer-commerce-changed').length,6);
});

test('changing store affects subsequent requests, without leaking previous store', async () => {
  const { selections, storeFetch, calls } = await init();
  selections.selectStore(STORE_A);
  await storeFetch('/api/products');
  selections.selectStore(STORE_B);
  await storeFetch('/api/cart');
  assert.equal(new URL(calls[0].input,'http://localhost').searchParams.get('storeId'), STORE_A);
  assert.equal(new URL(calls[1].input,'http://localhost').searchParams.get('storeId'), STORE_B);
});

test('missing selection blocks tenant requests, never silently chooses a store', async () => {
  const { selections, storeFetch, calls } = await init();
  await assert.rejects(storeFetch('/api/cart'), /Vui lòng chọn cửa hàng/);
  selections.selectStore(STORE_A);
  selections.clearSelectedStore();
  await assert.rejects(storeFetch('/api/orders'), /Vui lòng chọn cửa hàng/);
  assert.equal(calls.length, 0);
});

test('key screens use tenant-aware fetch and expose store switcher', () => {
  const files = [
    'frontend/orders/components/Orders.tsx',
    'frontend/orders/components/OrderDetail.tsx',
    'frontend/payment/components/OrderPaymentPage.tsx',
    'src/app/profile/transaction-history/page.tsx',
    'frontend/complaints/components/Complaints.tsx',
    'frontend/subscriptions/components/SubscriptionsManagementPage.tsx',
    'frontend/group-purchase/components/CreateGroupPurchasePage.tsx',
  ];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(source, /CommerceStorePicker/, file);
    assert.match(source, /storeFetch\(/, file);
    // Subscription management has a global owner-scoped list/mutations.
    // Only that endpoint is exempt; cart/product/order calls remain scoped.
    if (file.includes('SubscriptionsManagementPage')) {
      for(const match of source.matchAll(/\bfetch\s*\(\s*([`"'])([^`"']+)/g))
        assert.match(match[2],/^\/api\/subscriptions(?:\?|$)/,file);
    } else if (!file.includes('Complaints')) {
      assert.doesNotMatch(source, /\bawait\s+fetch\s*\(/, file);
    }
  }
});
