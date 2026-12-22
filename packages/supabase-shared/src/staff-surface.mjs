/** Staff portals share business code and identity storage, with separate browser sessions. */
export const STAFF_SURFACES = Object.freeze({
  admin: Object.freeze({ roles: Object.freeze(['admin']), cookie: 'gp_admin_auth', storeCookie: 'gp_current_store' }),
  manager: Object.freeze({ roles: Object.freeze(['manager', 'employee']), cookie: 'gp_manager_auth', storeCookie: 'gp_manager_current_store' }),
});
export function staffSurface(value) { return value === 'manager' ? 'manager' : 'admin'; }
export function staffRoleAllowed(surface, role) {
  return typeof role === 'string' && STAFF_SURFACES[staffSurface(surface)].roles.includes(role.toLowerCase());
}
/** Resolve cookie names using the portal's build-time identity, never a request header. */
export function staffCookiePattern(kind, surface = staffSurface(process.env.NEXT_PUBLIC_STAFF_SURFACE)) {
  const name = STAFF_SURFACES[surface][kind === 'store' ? 'storeCookie' : 'cookie'];
  return new RegExp('(?:^|;\\s*)' + name + '=([^;]+)');
}
export function staffCookieNameFor(surface = staffSurface(process.env.NEXT_PUBLIC_STAFF_SURFACE)) {
  return STAFF_SURFACES[surface].cookie;
}
/** Preserve native portal cookies; do not forward Admin credentials to Manager. */
export function staffRequestHeaders(headers, surface, _pathname = '') {
  const result = new Headers(headers);
  if (staffSurface(surface) !== 'manager') return result;
  const pairs = (headers.get('cookie') || '').split(';').map(p => p.trim()).filter(Boolean);
  const excluded = new Set([STAFF_SURFACES.admin.cookie, STAFF_SURFACES.admin.storeCookie]);
  const kept = pairs.filter(p => !excluded.has(p.split('=', 1)[0]));
  if (kept.length) result.set('cookie', kept.join('; '));
  else result.delete('cookie');
  return result;
}
