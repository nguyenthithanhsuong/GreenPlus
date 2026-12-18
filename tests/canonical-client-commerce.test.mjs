import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createCanonicalGateway } from '../docker/three-tier/canonical/gateway.mjs';
import { businessPayload, businessSql } from '../docker/three-tier/canonical/business.mjs';

const store = '00000000-0000-4000-8000-000000000001';
const user = '00000000-0000-4000-8000-000000000002';
const addressId = '00000000-0000-4000-8000-000000000003';
const itemId = '00000000-0000-4000-8000-000000000004';
const productId = '00000000-0000-4000-8000-000000000005';
const key = 'a'.repeat(64);
const jwtSecret = 'b'.repeat(64);
const identityKey = 'c'.repeat(64);
const identitySecret = 'd'.repeat(64);
const token = 'gpc1.payload.sig';
const response = (value, status = 200) =>
  new Response(JSON.stringify(value), { status });

async function serve(server, action) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await action(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

function identityFixture(name, params) {
  if (name === 'gp_sessions') {
    assert.equal(params.token_hash?.startsWith('eq.'), true);
    return [{
      user_id: user,
      portal: 'client',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      revoked_at: null,
    }];
  }
  if (name === 'users') {
    return [{
      user_id: user,
      status: 'active',
      role_id: '00000000-0000-4000-8000-000000000006',
      roles: { role_name: 'customer' },
    }];
  }
  if (name === 'stores') return [{ store_id: store, status: 'active' }];
  if (name === 'store_members') {
    return [{ store_id: store, user_id: user, role_id: '00000000-0000-4000-8000-000000000006', status: 'active' }];
  }
  if (name === 'role_permissions') return [{ permissions: { key: 'customer.checkout' } }];
  if (name === 'gp_customer_addresses') {
    return [{ id: addressId, user_id: user, address: 'Verified delivery address', latitude: 10, longitude: 106 }];
  }
  throw new Error(`Unexpected identity lookup: ${name}`);
}

test('selected-cart and buy-now route through scoped transactional checkout RPCs', async () => {
  const expected = new Map([
    ['checkout-selected', {
      p_idempotency_key: 'selected-1234',
      p_note: 'Leave at door',
      p_item_ids: [itemId],
      p_address: 'Verified delivery address',
      p_fee: 15000,
      p_lat: 10,
      p_lon: 106,
    }],
    ['buy-now', {
      p_idempotency_key: 'buy-now-1234',
      p_note: 'Call first',
      p_product: productId,
      p_quantity: 2,
      p_item_note: 'Ripe please',
      p_address: 'Verified delivery address',
      p_fee: 15000,
      p_lat: 10,
      p_lon: 106,
    }],
  ]);
  let checkoutCalls = 0;
  const fetcher = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === 'canonical-identity-rest') {
      return response(identityFixture(
        url.pathname.slice(1),
        Object.fromEntries(url.searchParams),
      ));
    }
    if (url.hostname === 'canonical-catalog-rest') {
      return response([{
        store_id: store,
        tier: 'regular',
        slot: 'shared',
        status: 'ACTIVE',
      }]);
    }
    const claims = JSON.parse(
      Buffer.from(init.headers.Authorization.split(' ')[1].split('.')[1], 'base64url'),
    );
    assert.equal(claims.user_id, user);
    assert.equal(claims.store_id, store);
    if (url.pathname === '/rpc/gp_canonical_shipping') {
      return response({ latitude: 10, longitude: 106, config: null });
    }
    const action = url.pathname.endsWith('checkout_selected')
      ? 'checkout-selected'
      : 'buy-now';
    const rpc = action === 'checkout-selected'
      ? '/rpc/gp_canonical_checkout_selected'
      : '/rpc/gp_canonical_buy_now';
    assert.equal(url.pathname, rpc);
    assert.deepEqual(JSON.parse(init.body), expected.get(action));
    checkoutCalls += 1;
    return response({ order_id: productId, status: 'pending' });
  };

  await serve(createCanonicalGateway({
    key,
    jwtSecret,
    identityKey,
    identitySecret,
    fetcher,
  }), async (base) => {
    const headers = {
      'x-greenplus-identity-key': identityKey,
      'x-greenplus-session': token,
      'x-greenplus-portal': 'client',
      'Content-Type': 'application/json',
    };
    const endpoint = `${base}/v1/app/tenants/${store}/actions/`;
    const shipping = await fetch(endpoint+'shipping-quote',{method:'POST',headers,body:JSON.stringify({addressId})});
    assert.equal(shipping.status,200);
    assert.deepEqual(await shipping.json(),{fee:15000,distanceKm:0,distanceKind:'straight_line_estimate',currency:'VND'});
    assert.equal(checkoutCalls,0);
    for(const payload of [{addressId,fee:0},{addressId,latitude:10},{addressId:itemId}]){
      const denied=await fetch(endpoint+'shipping-quote',{method:'POST',headers,body:JSON.stringify(payload)});
      assert.equal(denied.status,payload.addressId===itemId?403:400);
    }
    const selected = await fetch(endpoint + 'checkout-selected', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        addressId,
        idempotencyKey: 'selected-1234',
        note: 'Leave at door',
        cartItemIds: [itemId],
      }),
    });
    assert.equal(selected.status, 200);

    const buyNow = await fetch(endpoint + 'buy-now', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        addressId,
        idempotencyKey: 'buy-now-1234',
        note: 'Call first',
        productId,
        quantity: 2,
        itemNote: 'Ripe please',
      }),
    });
    assert.equal(buyNow.status, 200);

    const invalid = await fetch(endpoint + 'checkout-selected', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        addressId,
        idempotencyKey: 'selected-1234',
        cartItemIds: [itemId, itemId],
      }),
    });
    assert.equal(invalid.status, 400);
  });
  assert.equal(checkoutCalls, 2);
});

test('checkout payload validation and SQL preserve unselected and unrelated cart items', () => {
  assert.deepEqual(
    businessPayload('checkout-selected', {
      addressId,
      idempotencyKey: 'selected-1234',
      cartItemIds: [itemId],
    }),
    {
      addressId,
      p_idempotency_key: 'selected-1234',
      p_note: '',
      p_item_ids: [itemId],
    },
  );
  assert.throws(() => businessPayload('checkout-selected', {
    addressId,
    idempotencyKey: 'selected-1234',
    cartItemIds: [itemId, itemId],
  }));
  assert.deepEqual(
    businessPayload('buy-now', {
      addressId,
      idempotencyKey: 'buy-now-1234',
      productId,
      quantity: 2,
    }),
    {
      addressId,
      p_idempotency_key: 'buy-now-1234',
      p_note: '',
      p_product: productId,
      p_quantity: 2,
      p_item_note: null,
    },
  );
  const sql = businessSql('shared', 'public');
  assert.match(sql, /DELETE FROM "public"\.cart_items WHERE cart_id=v_cart AND store_id=v_store AND cart_item_id=ANY\(p_item_ids\)/);
  assert.match(sql, /gp_canonical_buy_now/);
  assert.match(sql, /pg_advisory_xact_lock\(pg_catalog\.hashtextextended\(v_user::text\|\|':'\|\|v_store::text,0\)\)/);
});

test('Docker buy-now exits before any Supabase-backed address or shipping calls', () => {
  const route = readFileSync(
    new URL('../web-client/src/app/api/orders/buy-now/route.ts', import.meta.url),
    'utf8',
  );
  const dockerBranch = route.indexOf('if (selectBackend() === "docker-multitenant")');
  const onlineAddressRead = route.indexOf('readOwnedAddress(');
  const onlineShipping = route.indexOf('shippingQuote(');
  assert.ok(dockerBranch >= 0);
  assert.ok(onlineAddressRead > dockerBranch);
  assert.ok(onlineShipping > dockerBranch);
});

test('client order actions route only signed owner/tenant claims; reject forged actor, status and fee',async()=>{
  let rpcCalls=0;
  const replies={
    gp_canonical_client_order_cancel:{order_id:productId,status:'cancelled',payment_status:'cancelled'},
    gp_canonical_client_order_note:{order_id:productId,message:'Order updated successfully'},
    gp_canonical_client_payment_history:[{payment_id:itemId,order_id:productId,amount:15000,payment_status:'pending'}],
  };
  const fetcher=async(input,init={})=>{
    const url=new URL(input);
    if(url.hostname==='canonical-identity-rest')return response(identityFixture(url.pathname.slice(1),Object.fromEntries(url.searchParams)));
    if(url.hostname==='canonical-catalog-rest')return response([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);
    const claims=JSON.parse(Buffer.from(init.headers.Authorization.split(' ')[1].split('.')[1],'base64url'));
    assert.equal(claims.user_id,user);
    assert.equal(claims.store_id,store);
    assert.equal(claims.portal,'client');
    const rpc=url.pathname.split('/').at(-1);
    const payload=JSON.parse(init.body);
    rpcCalls++;
    if(rpc==='gp_canonical_client_order_cancel'&&payload.p_order!==productId)return response({error:'not_found'});
    if(rpc==='gp_canonical_client_order_note')assert.deepEqual(payload,{p_order:productId,p_note:'note'});
    assert.ok(Object.hasOwn(replies,rpc));
    return response(replies[rpc]);
  };
  await serve(createCanonicalGateway({key,jwtSecret,identityKey,identitySecret,fetcher}),async base=>{
    const headers={'x-greenplus-identity-key':identityKey,'x-greenplus-session':token,'x-greenplus-portal':'client','Content-Type':'application/json'};
    const post=(action,payload,h=headers)=>fetch(base+`/v1/app/tenants/${store}/actions/${action}`,{method:'POST',headers:h,body:JSON.stringify(payload)});
    for(const [action,payload] of [
      ['client-order-cancel',{orderId:productId,userId:itemId}],
      ['client-order-cancel',{orderId:productId,status:'completed'}],
      ['client-order-note',{orderId:productId,note:'note',deliveryFee:0}],
      ['client-payment-history',{userId:itemId}],
    ])assert.equal((await post(action,payload)).status,400);
    assert.equal(rpcCalls,0);
    assert.equal((await post('client-order-cancel',{orderId:productId},{...headers,'x-greenplus-identity-key':'wrong'})).status,401);
    assert.equal((await post('client-order-cancel',{orderId:itemId})).status,404);
    assert.deepEqual(await (await post('client-order-cancel',{orderId:productId})).json(),replies.gp_canonical_client_order_cancel);
    assert.deepEqual(await (await post('client-order-note',{orderId:productId,note:'note'})).json(),replies.gp_canonical_client_order_note);
    assert.deepEqual(await (await post('client-payment-history',{})).json(),replies.gp_canonical_client_payment_history);
    assert.equal(rpcCalls,4);
  });
  const sql=businessSql('shared','public');
  assert.match(sql,/gp_cancel_reserved_order\(p_order,\(c->>'store_id'\)::uuid,\(c->>'user_id'\)::uuid,p_note,false\)/);
  assert.match(sql,/o\.user_id=\(c->>'user_id'\)::uuid/);
});

test('both checkout surfaces branch to the canonical quote before accessing Supabase business data',()=>{
  const src=readFileSync(new URL('../web-client/src/app/api/shipping/quote/route.ts',import.meta.url),'utf8');
  assert.ok(src.indexOf("('shipping-quote'") > -1);
  assert.ok(src.indexOf("('shipping-quote'") < src.indexOf('await shippingQuote('));
  assert.ok(src.indexOf("('shipping-quote'") < src.indexOf('readOwnedAddress(getSupabaseServer()'));
});
