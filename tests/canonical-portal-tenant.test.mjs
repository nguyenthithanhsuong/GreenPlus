import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { PORTAL_ROLE, PORTAL_TABLES, portalAuthorize, portalJwt, portalSql } from '../docker/three-tier/canonical/portal.mjs';
import { dataSql } from '../docker/three-tier/canonical/sql.mjs';
import { createCanonicalGateway } from '../docker/three-tier/canonical/gateway.mjs';
import { createCanonicalPortalFetch } from '../packages/supabase-shared/src/canonical-client.mjs';

const store = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const user = '00000000-0000-4000-8000-000000000003';
const roleId = '00000000-0000-4000-8000-000000000004';
const token = 'gpv1.payload.sig';
const key = 'a'.repeat(64);
const jwt = 'b'.repeat(64);
const identityKey = 'c'.repeat(64);
const identitySecret = 'd'.repeat(64);
const env = { GREENPLUS_DOCKER: 'true', GREENPLUS_CANONICAL_IDENTITY_KEY: identityKey };
const response = (v, status = 200) => new Response(JSON.stringify(v), { status });

async function serve(server, fn) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

function lookupFixtures({ roleName = 'manager', platform = false, isManager = true, isEmployee = false, extraGrants = [] } = {}) {
  return async (name, params) => {
    switch (name) {
      case 'gp_sessions':
        assert.equal(params.token_hash, 'eq.' + createHash('sha256').update(token).digest('hex'));
        return [{ user_id: user, portal: 'admin', expires_at: new Date(Date.now() + 60_000).toISOString(), revoked_at: null }];
      case 'users':
        return [{ user_id: user, status: 'active', role_id: roleId, roles: { role_name: roleName } }];
      case 'stores':
        return [{ store_id: store, status: 'active' }];
      case 'platform_admins':
        return platform ? [{ user_id: user }] : [];
      case 'store_members':
        return [{ store_id: store, user_id: user, role_id: roleId, status: 'active' }];
      case 'roles':
        return [{ role_id: roleId, role_name: roleName, is_admin: roleName === 'admin', is_manager: isManager, is_employee: isEmployee }];
      case 'role_permissions':
        return extraGrants.map((k) => ({ permissions: { key: k } }));
      default:
        throw Error('Unexpected lookup: ' + name);
    }
  };
}

test('portalSql enforces restrictive store/schema/db RLS and restricts users columns', () => {
  const sql = portalSql('shared', 'public');
  assert.match(sql, /AS RESTRICTIVE FOR ALL TO greenplus_canonical_portal/);
  assert.match(sql, /GRANT SELECT \(user_id, role_id, store_id, name, email, phone, address, image_url, status, created_at\) ON "public"\.users TO greenplus_canonical_portal/);
  assert.doesNotMatch(sql, /\b(password|mfa_secret|mfa_last_step|google_subject|self_locked)\b/);
  assert.doesNotMatch(sql, /GRANT.*service_role/);
  const full = dataSql('shared');
  assert.match(full, /CREATE ROLE "greenplus_canonical_portal"/);
  assert.match(full, /greenplus_canonical_portal TO greenplus_canonical_rest/);
  assert.doesNotMatch(full, /GRANT.*service_role/);
  assert.throws(() => portalSql('shared', 'bad'));
  assert.equal(Object.hasOwn(PORTAL_TABLES, 'suppliers'), true);
  assert.equal(Object.hasOwn(PORTAL_TABLES, 'users'), false);
});

test('portalAuthorize enforces table allowlist and effective role flags + role_permissions', async () => {
  await assert.rejects(portalAuthorize({ token, storeId: store, table: 'users', method: 'GET', lookup: lookupFixtures() }));
  await assert.rejects(portalAuthorize({ token, storeId: store, table: 'orders', method: 'POST', lookup: lookupFixtures() }));
  const mgr = await portalAuthorize({ token, storeId: store, table: 'audit_logs', method: 'GET', lookup: lookupFixtures({ roleName: 'manager', isManager: true }) });
  assert.equal(mgr.userId, user);
  const empRead = await portalAuthorize({ token, storeId: store, table: 'suppliers', method: 'GET', lookup: lookupFixtures({ roleName: 'employee', isManager: false, isEmployee: true }) });
  assert.equal(empRead.role, 'employee');
  await assert.rejects(portalAuthorize({ token, storeId: store, table: 'suppliers', method: 'POST', lookup: lookupFixtures({ roleName: 'employee', isManager: false, isEmployee: true }) }));
  await assert.rejects(portalAuthorize({ token, storeId: store, table: 'audit_logs', method: 'GET', lookup: lookupFixtures({ roleName: 'employee', isManager: false, isEmployee: true }) }));
  const admin = await portalAuthorize({ token, storeId: store, table: 'suppliers', method: 'DELETE', lookup: lookupFixtures({ roleName: 'admin', platform: true, isManager: false }) });
  assert.equal(admin.platform, true);
});

test('createCanonicalPortalFetch enforces canonical boundary and strips operator headers', async () => {
  const f = createCanonicalPortalFetch({
    session: token,
    storeId: store,
    env,
    fetcher: async (u, init) => {
      assert.equal(String(u), `http://127.0.0.1:4200/v1/portal/tenants/${store}/rest/v1/suppliers?select=supplier_id`);
      assert.equal(init.headers.get('x-greenplus-identity-key'), identityKey);
      assert.equal(init.headers.get('x-greenplus-session'), token);
      assert.equal(init.headers.get('x-greenplus-portal'), 'admin');
      assert.equal(init.headers.get('authorization'), null);
      assert.equal(init.headers.get('apikey'), null);
      assert.equal(init.headers.get('cookie'), null);
      assert.equal(init.headers.get('x-greenplus-canonical-key'), null);
      assert.equal(init.redirect, 'error');
      return response([]);
    },
  });
  assert.equal((await f('http://127.0.0.1:4200/rest/v1/suppliers?select=supplier_id', {
    headers: { authorization: 'Bearer x', apikey: 'y', cookie: 'z', 'x-greenplus-canonical-key': 'k' },
  })).status, 200);
  assert.throws(() => f('http://127.0.0.1:4200/rest/v1/rpc/checkout_cart'));
  assert.throws(() => f('https://cloud.example/rest/v1/suppliers'));
  assert.throws(() => createCanonicalPortalFetch({ session: 'bad', storeId: store, env }));
});

test('gateway /v1/portal/ pins store_id, verifies RBAC and JWT claims, and blocks cross-tenant writes', async () => {
  let roleMode = 'manager';
  const fetcher = async (input, init = {}) => {
    const u = new URL(input);
    if (u.hostname === 'canonical-identity-rest') {
      return response(await lookupFixtures(
        roleMode === 'employee' ? { roleName: 'employee', isManager: false, isEmployee: true } : { roleName: 'manager', isManager: true },
      )(u.pathname.slice(1), Object.fromEntries(u.searchParams)));
    }
    if (u.hostname === 'canonical-catalog-rest') {
      return response([{ store_id: store, tier: 'pro', slot: 'pro_a', status: 'ACTIVE' }]);
    }
    const claims = JSON.parse(Buffer.from(init.headers.Authorization.split(' ')[1].split('.')[1], 'base64url').toString());
    assert.equal(claims.role, PORTAL_ROLE);
    assert.equal(claims.store_id, store);
    assert.equal(claims.schema, 'pro_a');
    assert.equal(claims.database_key, 'shared');
    assert.equal(claims.portal, 'admin');
    assert.equal(init.headers['Accept-Profile'], 'pro_a');
    if (u.pathname === '/stores') return response([{ store_id: store, status: 'active' }]);
    if (init.method === 'POST') {
      assert.deepEqual(JSON.parse(init.body), { name: 'Sup A', store_id: store });
      return response([{ supplier_id: other, store_id: store, name: 'Sup A' }], 201);
    }
    if (init.method === 'PATCH') {
      assert.equal(u.searchParams.get('store_id'), `eq.${store}`);
      assert.deepEqual(JSON.parse(init.body), { name: 'Sup B' });
      return response([{ supplier_id: other, store_id: store, name: 'Sup B' }]);
    }
    assert.equal(u.searchParams.get('store_id'), `eq.${store}`);
    return response([{ supplier_id: other, store_id: store, name: 'Sup A' }]);
  };

  await serve(createCanonicalGateway({ key, jwtSecret: jwt, identityKey, identitySecret, fetcher }), async (base) => {
    const headers = { 'x-greenplus-identity-key': identityKey, 'x-greenplus-session': token, 'x-greenplus-portal': 'admin' };
    const p = `${base}/v1/portal/tenants/${store}/rest/v1/suppliers`;
    assert.equal((await fetch(p)).status, 401);
    assert.equal((await fetch(p, { headers: { ...headers, 'x-greenplus-portal': 'client' } })).status, 403);
    assert.equal((await fetch(`${base}/v1/portal/tenants/${store}/rest/v1/rpc/checkout_cart`, { method: 'POST', headers })).status, 405);
    assert.equal((await fetch(`${base}/v1/portal/tenants/${store}/rest/v1/users`, { headers })).status, 405);
    assert.equal((await fetch(p, { headers })).status, 200);
    assert.equal((await fetch(p, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Bad', store_id: other }) })).status, 400);
    assert.equal((await fetch(p, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Sup A' }) })).status, 201);
    assert.equal((await fetch(`${p}?supplier_id=eq.${other}`, { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Sup B' }) })).status, 200);
    roleMode = 'employee';
    assert.equal((await fetch(p, { headers })).status, 200);
    assert.equal((await fetch(p, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'No' }) })).status, 403);
  });

  const tok = portalJwt({ storeId: store, schema: 'pro_a', databaseKey: 'shared' }, { userId: user, storeId: store }, jwt, 1000);
  assert.equal(JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString()).role, PORTAL_ROLE);
});
