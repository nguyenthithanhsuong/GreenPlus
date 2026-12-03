// Client is a customer-facing portal, not a source of staff/admin permissions.
export const CLIENT_PORTAL_ROLES=Object.freeze(['admin','manager','customer']);
export function canUseClientPortal(role){return typeof role==='string'&&CLIENT_PORTAL_ROLES.includes(role.toLowerCase());}
