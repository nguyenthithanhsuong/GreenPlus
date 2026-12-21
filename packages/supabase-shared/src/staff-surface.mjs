/** Staff portals share business code and identity storage, with separate browser sessions. */
export const STAFF_SURFACES = Object.freeze({
  admin: Object.freeze({ roles: Object.freeze(['admin']), cookie: 'gp_admin_auth', storeCookie: 'gp_current_store' }),
  manager: Object.freeze({ roles: Object.freeze(['manager', 'employee']), cookie: 'gp_manager_auth', storeCookie: 'gp_manager_current_store' }),
});
export function staffSurface(value) { return value === 'manager' ? 'manager' : 'admin'; }
export function staffRoleAllowed(surface, role) {
  return typeof role === 'string' && STAFF_SURFACES[staffSurface(surface)].roles.includes(role.toLowerCase());
}
/** Map the manager's private cookies to the shared staff handlers' internal names. */
export function staffRequestHeaders(headers, surface, pathname = '') {
  const result = new Headers(headers);
  if (staffSurface(surface) !== 'manager') return result;
  // Auth session/logout use the actual portal cookie, never the shared legacy alias.
  const nativeAuthCookie = pathname === '/api/auth/session' || pathname === '/api/auth/sign-out';
  const pairs = (headers.get('cookie') || '').split(';').map(p => p.trim()).filter(Boolean);
  const values = new Map(pairs.map(p => { const i=p.indexOf('='); return i<0 ? [p,''] : [p.slice(0,i),p.slice(i+1)]; }));
  const token=values.get('gp_manager_auth'), store=values.get('gp_manager_current_store');
  for (const name of ['gp_admin_auth','gp_current_store','gp_manager_auth','gp_manager_current_store']) values.delete(name);
  if(token) values.set(nativeAuthCookie ? STAFF_SURFACES.manager.cookie : STAFF_SURFACES.admin.cookie,token);
  if(store) values.set(nativeAuthCookie ? STAFF_SURFACES.manager.storeCookie : STAFF_SURFACES.admin.storeCookie,store);
  if(values.size) result.set('cookie',[...values].map(([k,v])=>`${k}=${v}`).join('; '));
  else result.delete('cookie');
  return result;
}
