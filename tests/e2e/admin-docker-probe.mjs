// Focused authenticated Admin API probe for Docker mode (A16-A18).
// Uses local demo credentials without printing secrets. Read-only.
// Usage: node tests/e2e/admin-docker-probe.mjs [admin|regular|pro|enterprise]
import { readFileSync } from 'node:fs';
const base = process.env.ADMIN_URL ?? 'http://localhost:3000';
const creds = JSON.parse(readFileSync(new URL('../../docker/three-tier/demo-credentials.json', import.meta.url), 'utf8'));
const who = process.argv[2] ?? 'admin';
const account = who === 'admin' ? creds.admin : creds.tenants[who].manager;
const ownStore = who === 'admin' ? creds.tenants.regular.storeId : creds.tenants[who].storeId;
const foreignStore = who === 'enterprise' ? creds.tenants.regular.storeId : creds.tenants.enterprise.storeId;

async function signIn() {
  const r = await fetch(base + '/api/auth/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: account.email, password: account.password }), redirect: 'manual' });
  const cookies = (r.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]);
  return { status: r.status, cookie: cookies.join('; ') };
}
function summarize(body) {
  if (!body || typeof body !== 'object') return body;
  const out = {};
  for (const [k, v] of Object.entries(body)) out[k] = Array.isArray(v) ? `[${v.length}]` : (v && typeof v === 'object' ? `{${Object.keys(v).slice(0, 8).join(',')}}` : v);
  return out;
}
function verifyUserIntegrity(path, body) {
  if (path === '/api/users/me') {
    const item = body?.item;
    if (!item || typeof item.user_id !== 'string' || !('role_name' in item)) return 'missing-profile-fields';
    if ('password' in item || 'mfa_secret' in item) return 'sensitive-field-leaked';
    return 'ok';
  }
  if (path === '/api/users' || path.startsWith('/api/users?')) {
    const items = body?.items;
    if (!Array.isArray(items)) return 'missing-items-array';
    for (const item of items) {
      if (!item || typeof item.user_id !== 'string' || !('role_name' in item)) return 'missing-user-fields';
      if ('password' in item || 'mfa_secret' in item) return 'sensitive-field-leaked';
    }
    return 'ok';
  }
  return undefined;
}
async function probe(path, cookie, extra = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(base + path, { headers: { cookie, ...extra }, signal: ctl.signal });
    const type = r.headers.get('content-type') ?? '';
    if (type.includes('event-stream')) { ctl.abort(); return { path, status: r.status, type: 'sse' }; }
    let body; try { body = await r.json(); } catch { body = null; }
    const integrity = r.ok ? verifyUserIntegrity(path, body) : undefined;
    return { path, status: r.status, ...(integrity ? { integrity } : {}), body: summarize(body) };
  } catch (e) { return { path, error: e.name }; } finally { clearTimeout(t); }
}
const login = await signIn();
console.log(JSON.stringify({ who, signIn: login.status, hasCookie: /gp_admin_auth=/.test(login.cookie) }));
const withStore = s => login.cookie + '; gp_current_store=' + s;
const results = [];
for (const p of ['/api/auth/session', '/api/stores', '/api/users', '/api/users/me', '/api/permissions/me', '/api/roles', '/api/roles/permissions']) results.push(await probe(p, login.cookie));
results.push(await probe(`/api/users?storeId=${ownStore}`, login.cookie));
results.push({ ...(await probe(`/api/users?storeId=${foreignStore}`, login.cookie)), note: 'foreign store' });
results.push(await probe('/api/activity/stream', login.cookie));
results.push(await probe('/api/activity/stream', withStore(ownStore)));
results.push({ ...(await probe('/api/activity/stream', withStore(foreignStore))), note: 'foreign store' });
for (const p of ['/api/auth/session', '/api/stores', '/api/users', '/api/users/me', '/api/permissions/me', '/api/activity/stream']) {
  results.push({ ...(await probe(p, '')), note: 'unauthenticated' });
}
for (const r of results) console.log(JSON.stringify(r));
