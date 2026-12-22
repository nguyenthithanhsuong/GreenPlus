import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STAFF_SURFACES, staffRequestHeaders, staffRoleAllowed } from '../packages/supabase-shared/src/staff-surface.mjs';
import { cookieToken } from '../packages/supabase-shared/src/account-security.mjs';

const both = new Headers({ cookie: 'gp_admin_auth=admin-token; gp_current_store=A; gp_manager_auth=manager-token; gp_manager_current_store=B; other=x' });
for (const path of ['/api/auth/session', '/api/auth/sign-out']) {
  test(`Manager ${path} receives its own cookie, not Admin's`, () => {
    const request = new Request('http://localhost:3001' + path, {headers:staffRequestHeaders(both,'manager',path)});
    assert.equal(cookieToken(request,STAFF_SURFACES.manager.cookie),'manager-token');
    assert.equal(cookieToken(request,STAFF_SURFACES.admin.cookie),'');
    assert.equal(cookieToken(request,STAFF_SURFACES.manager.storeCookie),'B');
  });
  test(`Manager ${path} rejects Admin-only cookie`, () => {
    const request = new Request('http://localhost:3001'+path, {headers:staffRequestHeaders(new Headers({cookie:'gp_admin_auth=admin-token'}),'manager',path)});
    assert.equal(cookieToken(request,STAFF_SURFACES.manager.cookie),'');
    assert.equal(cookieToken(request,STAFF_SURFACES.admin.cookie),'');
  });
  test(`Admin ${path} still receives the native Admin cookie`, () => {
    const request = new Request('http://localhost:3000'+path, {headers:staffRequestHeaders(both,'admin',path)});
    assert.equal(cookieToken(request,STAFF_SURFACES.admin.cookie),'admin-token');
  });
}
test('Manager shared business routes preserve native cookies',()=>{
  const headers=staffRequestHeaders(both,'manager','/api/orders');
  assert.equal(headers.get('cookie'),'gp_manager_auth=manager-token; gp_manager_current_store=B; other=x');
  assert.equal(staffRequestHeaders(new Headers({cookie:'gp_admin_auth=admin-token'}),'manager','/api/orders').get('cookie'),null);
});
test('Session and logout handlers use the real staff cookie and session keeps authorization checks',()=>{
 const session=readFileSync(new URL('../web-admin/src/app/api/auth/session/route.ts',import.meta.url),'utf8');
 const logout=readFileSync(new URL('../web-admin/src/app/api/auth/sign-out/route.ts',import.meta.url),'utf8');
 const middleware=readFileSync(new URL('../packages/staff-core/middleware.ts',import.meta.url),'utf8');
 assert.match(session,/cookieToken\(request,\s*staffCookieName\)/);
 assert.match(logout,/cookieToken\(request,\s*staffCookieName\)/);
 assert.match(middleware,/staffRequestHeaders\(request\.headers, surface, pathname\)/);
 assert.match(session,/verifySession\(token\)/);
 assert.match(session,/data\.status !== "active"/);
 assert.match(session,/!isStaffRole\(currentRole\)/);
 assert.match(session,/currentRole !== asPortalRole\(identity.role\)/);
 assert.match(session,/status: 403/);
 assert.equal(staffRoleAllowed('manager','admin'),false);
 assert.equal(staffRoleAllowed('manager','manager'),true);
 assert.equal(staffRoleAllowed('manager','employee'),true);
});

test('Native cookie resolution works even if middleware did not rewrite the header', async () => {
  const {staffCookiePattern, staffCookieNameFor} = await import('../packages/supabase-shared/src/staff-surface.mjs');
  const {canonicalSession} = await import('../packages/supabase-shared/src/canonical-request.mjs');
  const original = process.env.NEXT_PUBLIC_STAFF_SURFACE;
  try {
    const request = new Request('https://manager.example/api/orders', {
      headers: {cookie: 'gp_admin_auth=gpv1.admin.sig; gp_current_store=A; gp_manager_auth=gpv1.manager.sig; gp_manager_current_store=B'}
    });
    const adminOnly = new Request(request.url, {headers: {cookie: 'gp_admin_auth=gpv1.admin.sig; gp_current_store=A'}});
    process.env.NEXT_PUBLIC_STAFF_SURFACE = 'manager';
    assert.equal(staffCookieNameFor(), 'gp_manager_auth');
    assert.equal(request.headers.get('cookie').match(staffCookiePattern('auth'))?.[1], 'gpv1.manager.sig');
    assert.equal(request.headers.get('cookie').match(staffCookiePattern('store'))?.[1], 'B');
    assert.equal(canonicalSession(request, 'admin'), 'gpv1.manager.sig');
    assert.equal(adminOnly.headers.get('cookie').match(staffCookiePattern('auth')), null);
    assert.throws(() => canonicalSession(adminOnly, 'admin'), /UNAUTHORIZED/);
    process.env.NEXT_PUBLIC_STAFF_SURFACE = 'admin';
    assert.equal(canonicalSession(request, 'admin'), 'gpv1.admin.sig');
    assert.equal(request.headers.get('cookie').match(staffCookiePattern('store'))?.[1], 'A');
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_STAFF_SURFACE;
    else process.env.NEXT_PUBLIC_STAFF_SURFACE = original;
  }
});
