import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createCanonicalGateway } from '../docker/three-tier/canonical/gateway.mjs';
import { businessSql } from '../docker/three-tier/canonical/business.mjs';
import { canonicalGatewayBase, canonicalBridgeHeaders } from '../packages/supabase-shared/src/canonical-client.mjs';
import { createDockerStorage } from '../packages/supabase-shared/src/storage-provider.mjs';
import { aiServiceEndpoint } from '../packages/ai-core/ai-client.mjs';
import { createRemoteBridge } from '../scripts/canonical-remote-bridge.mjs';
import {
  mapRawTierToDisplay,
  computeTierCounts,
  normalizeRequestedDockerTier,
} from '../web-admin/backend/modules/stores/store-tenancy.pure.mjs';

const key = 'a'.repeat(64);
const jwt = 'b'.repeat(64);
const idKey = 'c'.repeat(64);
const idSecret = 'd'.repeat(64);
const storageKey = 'e'.repeat(64);
const bridgeToken = 'f'.repeat(64);
const token = 'gpc1.testsessiontoken.1234567890abcdef';
const adminUser = '00000000-0000-4000-8000-000000000010';
const mgrUser = '00000000-0000-4000-8000-000000000011';
const storeReg = '00000000-0000-4000-8000-000000000020';
const storePro = '00000000-0000-4000-8000-000000000021';

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function serve(server, fn) {
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      try {
        const addr = server.address();
        await fn(`http://127.0.0.1:${addr.port}`);
        resolve();
      } catch (e) {
        reject(e);
      } finally {
        server.close();
      }
    });
  });
}

test('gp_canonical_sync_projection resolves role_name before insert to avoid 23505', () => {
  const sql = businessSql('shared', 'public');
  assert.match(sql, /lower\(btrim\(role_name\)\)=lower\(btrim\(r->>'role_name'\)\)/);
  assert.match(sql, /manager_user/);
  assert.match(sql, /store_settings/);
});

test('Store tenancy DTO normalization never defaults missing tier to basic', () => {
  assert.equal(normalizeRequestedDockerTier('regular'), 'basic');
  assert.equal(normalizeRequestedDockerTier('basic'), 'basic');
  assert.equal(normalizeRequestedDockerTier('pro'), 'pro');
  assert.equal(normalizeRequestedDockerTier('enterprise'), 'enterprise');
  assert.equal(normalizeRequestedDockerTier('unknown'), null);
  assert.equal(mapRawTierToDisplay('regular'), 'basic');
  assert.equal(mapRawTierToDisplay(undefined), null);
  const counts = computeTierCounts('docker-multitenant', [
    { tier: 'basic', provisioning_status: 'active', routing_status: 'healthy' },
    { tier: 'pro', provisioning_status: 'active', routing_status: 'healthy' },
    { tier: 'enterprise', provisioning_status: 'active', routing_status: 'healthy' },
    { tier: null, provisioning_status: 'unregistered', routing_status: 'unregistered' },
  ]);
  assert.deepEqual(counts, { all: 4, basic: 1, pro: 1, enterprise: 1, unknown: 1 });
});

test('GET /v1/control/tenants enforces role scope and hides spare slots from managers', async () => {
  let actorIsAdmin = true;
  const fetcher = async (input) => {
    const u = new URL(input);
    if (u.hostname === 'canonical-identity-rest') {
      const uid = actorIsAdmin ? adminUser : mgrUser;
      if (u.pathname === '/gp_sessions') return jsonRes([{ user_id: uid, portal: 'admin', expires_at: new Date(Date.now() + 60000).toISOString(), revoked_at: null }]);
      if (u.pathname === '/users') return jsonRes([{ user_id: uid, status: 'active', roles: { role_name: actorIsAdmin ? 'Admin' : 'Manager' } }]);
      if (u.pathname === '/platform_admins') return jsonRes(actorIsAdmin ? [{ user_id: adminUser }] : []);
      if (u.pathname === '/stores') {
        return jsonRes(u.searchParams.has('manager_id')
          ? [{ store_id: storeReg }]
          : [{ store_id: storeReg, name: 'Reg', status: 'active' }, { store_id: storePro, name: 'Pro', status: 'active' }]);
      }
      if (u.pathname === '/store_members') return jsonRes([{ store_id: storeReg }]);
    }
    if (u.hostname === 'canonical-catalog-rest') {
      return jsonRes([
        { store_id: storeReg, tier: 'regular', slot: 'shared', status: 'ACTIVE', bound_at: '2026-12-17T00:00:00Z' },
        { store_id: storePro, tier: 'pro', slot: 'pro_00000000000040008000000000000021', status: 'ACTIVE', bound_at: '2026-12-17T00:00:00Z' },
      ]);
    }
    return jsonRes([{ store_id: u.searchParams.get('store_id')?.replace('eq.', '') || storeReg, status: 'active' }]);
  };
  await serve(createCanonicalGateway({ key, jwtSecret: jwt, identityKey: idKey, identitySecret: idSecret, fetcher }), async (base) => {
    const adminResp = await fetch(`${base}/v1/control/tenants`, {
      headers: { 'x-greenplus-identity-key': idKey, 'x-greenplus-session': token },
    });
    assert.equal(adminResp.status, 200);
    const adminJson = await adminResp.json();
    assert.equal(adminJson.isPlatformAdmin, true);
    assert.equal(adminJson.items.length, 2);
    assert.equal(adminJson.spareSlots.length, 4);

    actorIsAdmin = false;
    const mgrResp = await fetch(`${base}/v1/control/tenants`, {
      headers: { 'x-greenplus-identity-key': idKey, 'x-greenplus-session': token },
    });
    assert.equal(mgrResp.status, 200);
    const mgrJson = await mgrResp.json();
    assert.equal(mgrJson.isPlatformAdmin, false);
    assert.equal(mgrJson.items.length, 1);
    assert.equal(mgrJson.items[0].storeId, storeReg);
    assert.equal(mgrJson.items[0].slot, undefined);
    assert.deepEqual(mgrJson.spareSlots, []);
  });
});

test('D4 remote bridge enforces token, strict allowlist, and VERCEL=1 fail-closed HTTPS checks', async () => {
  assert.throws(() => canonicalGatewayBase({ VERCEL: '1', GREENPLUS_CANONICAL_GATEWAY_URL: 'http://127.0.0.1:4200' }));
  assert.equal(canonicalGatewayBase({ VERCEL: '1', GREENPLUS_CANONICAL_GATEWAY_URL: 'https://bridge.example.com/gateway/' }), 'https://bridge.example.com/gateway');
  assert.deepEqual(canonicalBridgeHeaders({ GREENPLUS_BRIDGE_TOKEN: 'tok', GREENPLUS_BRIDGE_CF_ACCESS_CLIENT_ID: 'id', GREENPLUS_BRIDGE_CF_ACCESS_CLIENT_SECRET: 'sec' }), {
    'x-greenplus-bridge-token': 'tok',
    'CF-Access-Client-Id': 'id',
    'CF-Access-Client-Secret': 'sec',
  });
  assert.throws(() => createDockerStorage({ VERCEL: '1', GREENPLUS_STORAGE_HTTP_KEY: storageKey }));
  const prevEnv = { ...process.env };
  try {
    process.env.VERCEL = '1';
    process.env.GREENPLUS_AI_SERVICE_URL = 'http://127.0.0.1:8100';
    process.env.GREENPLUS_AI_SERVICE_KEY = 'x'.repeat(32);
    assert.throws(() => aiServiceEndpoint());
  } finally {
    process.env = prevEnv;
  }

  const bridge = createRemoteBridge({
    bridgeToken,
    fetcher: async (u) => jsonRes({ ok: true, upstream: String(u) }),
  });
  await serve(bridge, async (base) => {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/gateway/v1/identity/rest/v1/users`)).status, 401);
    assert.equal((await fetch(`${base}/gateway/v1/tenants/${storeReg}/categories`, { headers: { 'x-greenplus-bridge-token': bridgeToken } })).status, 404);
    const okResp = await fetch(`${base}/gateway/v1/identity/rest/v1/users`, { headers: { 'x-greenplus-bridge-token': bridgeToken } });
    assert.equal(okResp.status, 200);
    const okJson = await okResp.json();
    assert.equal(okJson.upstream, 'http://127.0.0.1:4200/v1/identity/rest/v1/users');
  });
});
