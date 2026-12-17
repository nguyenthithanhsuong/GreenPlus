/** Authenticated, RBAC-scoped, store-pinned canonical Admin portal data transport. */
import { createHmac } from 'node:crypto';
import { validScope, UUID } from './contract.mjs';
import { canonicalActor } from './identity.mjs';

export const PORTAL_ROLE = 'greenplus_canonical_portal';

export const PORTAL_RPCS = Object.freeze({
  ai_consume_quota: Object.freeze({ args: 'uuid, uuid, text, integer', portals: ['admin', 'client', 'shipper'], storeField: 'p_store', actorField: 'p_actor' }),
  ai_create_manual_promotion: Object.freeze({ args: 'uuid, uuid, uuid, uuid, numeric, timestamptz, timestamptz', portals: ['admin'], storeField: 'p_store', actorField: 'p_actor' }),
  ai_decide_promotion: Object.freeze({ args: 'uuid, uuid, uuid, text, numeric', portals: ['admin'], storeField: 'p_store', actorField: 'p_actor' }),
  ai_knowledge_bulk_action: Object.freeze({ args: 'uuid, uuid, text, uuid[], text', portals: ['admin'], storeField: 'p_store_id', actorField: 'p_actor_id' }),
  ai_knowledge_restore_drafts: Object.freeze({ args: 'uuid, uuid, text, uuid[]', portals: ['admin'], storeField: 'p_store_id', actorField: 'p_actor_id' }),
  gp_consume_submission_quota: Object.freeze({ args: 'uuid, uuid, text, integer', portals: ['admin', 'client', 'shipper'], storeField: 'p_store', actorField: 'p_actor' }),
  gp_consume_guest_quota: Object.freeze({ args: 'uuid', portals: ['guest'], storeField: 'p_store', actorField: null }),
});

export const PORTAL_TABLES = Object.freeze({
  suppliers: Object.freeze({ GET: 'suppliers.read', HEAD: 'suppliers.read', POST: 'suppliers.create', PATCH: 'suppliers.update', DELETE: 'suppliers.delete' }),
  categories: Object.freeze({ GET: 'categories.read', HEAD: 'categories.read', POST: 'categories.create', PATCH: 'categories.update', DELETE: 'categories.delete' }),
  products: Object.freeze({ GET: 'products.read', HEAD: 'products.read', POST: 'products.create', PATCH: 'products.update', DELETE: 'products.delete' }),
  batches: Object.freeze({ GET: 'batches.read', HEAD: 'batches.read', POST: 'batches.create', PATCH: 'batches.update', DELETE: 'batches.delete' }),
  inventory: Object.freeze({ GET: 'inventory.read', HEAD: 'inventory.read', POST: 'inventory.update', PATCH: 'inventory.update', DELETE: 'inventory.update' }),
  inventory_transactions: Object.freeze({ GET: 'inventory.read', HEAD: 'inventory.read', POST: 'inventory.update', DELETE: 'inventory.update' }),
  prices: Object.freeze({ GET: 'prices.read', HEAD: 'prices.read', POST: 'prices.create', PATCH: 'prices.update', DELETE: 'prices.delete' }),
  orders: Object.freeze({ GET: 'orders.read', HEAD: 'orders.read' }),
  order_items: Object.freeze({ GET: 'orders.read', HEAD: 'orders.read' }),
  payments: Object.freeze({ GET: 'orders.read', HEAD: 'orders.read' }),
  deliveries: Object.freeze({ GET: 'deliveries.view_assigned', HEAD: 'deliveries.view_assigned' }),
  complaints: Object.freeze({ GET: 'complaints.read', HEAD: 'complaints.read', PATCH: 'complaints.update' }),
  posts: Object.freeze({ GET: 'content.read', HEAD: 'content.read', POST: 'content.create', PATCH: 'content.update', DELETE: 'content.delete' }),
  post_medias: Object.freeze({ GET: 'content.read', HEAD: 'content.read', POST: 'content.create', DELETE: 'content.delete' }),
  post_interactions: Object.freeze({ GET: 'content.read', HEAD: 'content.read', DELETE: 'content.delete' }),
  reviews: Object.freeze({ GET: 'products.read', HEAD: 'products.read' }),
  subscriptions: Object.freeze({ GET: 'orders.read', HEAD: 'orders.read' }),
  carts: Object.freeze({ GET: 'orders.read', HEAD: 'orders.read' }),
  cart_items: Object.freeze({ GET: 'orders.read', HEAD: 'orders.read' }),
  store_members: Object.freeze({ GET: 'stores.read', HEAD: 'stores.read' }),
  store_settings: Object.freeze({ GET: 'stores.read', HEAD: 'stores.read', POST: 'stores.settings_write', PATCH: 'stores.settings_write' }),
  audit_logs: Object.freeze({ GET: 'audit.read', HEAD: 'audit.read' }),
  ai_knowledge: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  ai_conversations: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  ai_messages: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  ai_forecasts: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  ai_complaint_triage: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  ai_usage_windows: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  inventory_alerts: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  promotion_suggestions: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  promotions: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  support_threads: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  support_messages: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  support_inquiries: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
  support_inquiry_messages: Object.freeze({ GET: null, HEAD: null, POST: null, PATCH: null, DELETE: null }),
});

const CLIENT_PORTAL_TABLES = Object.freeze({
  ai_knowledge: ['GET', 'HEAD'],
  ai_conversations: ['GET', 'HEAD', 'POST'],
  ai_messages: ['GET', 'HEAD', 'POST'],
  ai_usage_windows: ['GET', 'HEAD'],
  support_threads: ['GET', 'HEAD', 'POST'],
  support_messages: ['GET', 'HEAD', 'POST'],
  support_inquiries: ['GET', 'HEAD', 'POST'],
  support_inquiry_messages: ['GET', 'HEAD', 'POST'],
  orders: ['GET', 'HEAD'],
  deliveries: ['GET', 'HEAD'],
  carts: ['GET', 'HEAD'],
  cart_items: ['GET', 'HEAD'],
  products: ['GET', 'HEAD'],
});

const SHIPPER_PORTAL_TABLES = Object.freeze({
  ai_knowledge: ['GET', 'HEAD'],
  ai_conversations: ['GET', 'HEAD', 'POST'],
  ai_messages: ['GET', 'HEAD', 'POST'],
  ai_usage_windows: ['GET', 'HEAD'],
  support_threads: ['GET', 'HEAD', 'POST'],
  support_messages: ['GET', 'HEAD','POST'],
  support_inquiries: ['GET', 'HEAD', 'POST'],
  support_inquiry_messages: ['GET', 'HEAD', 'POST'],
  orders: ['GET', 'HEAD'],
  deliveries: ['GET', 'HEAD'],
  store_members: ['GET', 'HEAD'],
});

const GUEST_PORTAL_TABLES = Object.freeze({
  ai_knowledge: ['GET', 'HEAD'],
});

const MANAGER_FLAGS = Object.freeze([
  'auth.login', 'users.read', 'users.create', 'users.update', 'stores.read', 'stores.settings_write',
  'suppliers.create', 'suppliers.read', 'suppliers.update', 'suppliers.approve',
  'categories.create', 'categories.read', 'categories.update',
  'products.create', 'products.read', 'products.update',
  'batches.create', 'batches.read', 'batches.update', 'batches.delete',
  'inventory.read', 'inventory.update',
  'prices.create', 'prices.read', 'prices.update',
  'orders.read', 'orders.assign', 'orders.update_status', 'deliveries.view_assigned',
  'content.create', 'content.read', 'content.update', 'content.delete',
  'complaints.read', 'complaints.update',
  'reports.business_view', 'reports.customer_analytics', 'reports.finance',
  'audit.read',
]);

const EMPLOYEE_FLAGS = Object.freeze([
  'auth.login', 'stores.read', 'suppliers.read', 'categories.read', 'products.read',
  'batches.read', 'batches.qr_scan', 'inventory.read', 'prices.read',
  'orders.read', 'orders.update_status', 'deliveries.view_assigned',
  'complaints.read', 'complaints.update',
]);

const validSecret = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const encode = x => Buffer.from(JSON.stringify(x)).toString('base64url');
const lit = s => `'${String(s).replaceAll("'", "''")}'`;

export function portalJwt(route, actor, secret, now = Math.floor(Date.now() / 1000)) {
  if (!validSecret(secret) || !UUID.test(actor?.userId ?? '') || actor.storeId !== route?.storeId) {
    throw Error('Invalid portal identity');
  }
  const input = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({
    role: PORTAL_ROLE,
    aud: 'greenplus-canonical',
    iat: now,
    exp: now + 30,
    store_id: route.storeId,
    schema: route.schema,
    database_key: route.databaseKey,
    user_id: actor.userId,
    portal: actor.portal ?? 'admin',
  });
  return input + '.' + createHmac('sha256', secret).update(input).digest('base64url');
}

export async function portalAuthorize({ token, portal = 'admin', storeId, table, rpc, method, lookup }) {
  if (!['admin', 'client', 'shipper', 'guest'].includes(portal)) {
    throw Error('Unsupported portal scope');
  }
  if (rpc) {
    const spec = Object.hasOwn(PORTAL_RPCS, rpc) ? PORTAL_RPCS[rpc] : null;
    if (!spec || method !== 'POST' || !spec.portals.includes(portal)) {
      throw Error('Unsupported portal RPC');
    }
    if (portal === 'guest') {
      return { userId: '00000000-0000-4000-8000-000000000000', role: 'guest', storeId, platform: false, portal: 'guest' };
    }
    const actor = await canonicalActor({ token, portal, storeId, lookup });
    return { ...actor, portal };
  }
  if (!Object.hasOwn(PORTAL_TABLES, table) || !Object.hasOwn(PORTAL_TABLES[table], method)) {
    throw Error('Unsupported portal operation');
  }
  if (portal === 'guest') {
    const allowed = Object.hasOwn(GUEST_PORTAL_TABLES, table) ? GUEST_PORTAL_TABLES[table] : [];
    if (!allowed.includes(method)) throw Error('Permission denied');
    return { userId: '00000000-0000-4000-8000-000000000000', role: 'guest', storeId, platform: false, portal: 'guest' };
  }
  const actor = await canonicalActor({ token, portal, storeId, lookup });
  if (portal === 'client') {
    const allowed = Object.hasOwn(CLIENT_PORTAL_TABLES, table) ? CLIENT_PORTAL_TABLES[table] : [];
    if (!allowed.includes(method)) throw Error('Permission denied');
    return { ...actor, portal };
  }
  if (portal === 'shipper') {
    const allowed = Object.hasOwn(SHIPPER_PORTAL_TABLES, table) ? SHIPPER_PORTAL_TABLES[table] : [];
    if (!allowed.includes(method)) throw Error('Permission denied');
    return { ...actor, portal };
  }
  if (actor.platform) return { ...actor, portal };
  const [roles, grants] = await Promise.all([
    lookup('roles', { select: 'role_id,role_name,is_admin,is_manager,is_employee', role_id: `eq.${actor.roleId}`, limit: '2' }),
    lookup('role_permissions', { select: 'permissions(key)', role_id: `eq.${actor.roleId}`, limit: '500' }),
  ]);
  const roleRow = Array.isArray(roles) && roles.length === 1 ? roles[0] : null;
  if (!roleRow) throw Error('Role denied');
  const effective = new Set();
  if (roleRow.is_manager === true || roleRow.is_manager === 1) {
    for (const k of MANAGER_FLAGS) effective.add(k);
  }
  if (roleRow.is_employee === true || roleRow.is_employee === 1) {
    for (const k of EMPLOYEE_FLAGS) effective.add(k);
  }
  if (Array.isArray(grants)) {
    for (const g of grants) {
      for (const p of (Array.isArray(g.permissions) ? g.permissions : [g.permissions])) {
        if (p?.key) effective.add(p.key);
      }
    }
  }
  const required = PORTAL_TABLES[table][method];
  if (required && !effective.has(required)) throw Error('Permission denied');
  return { ...actor, portal };
}

export function portalSql(databaseKey, schema) {
  if (!validScope(databaseKey, schema)) throw Error('Invalid portal scope');
  const q = `"${schema}"`;
  const claims = `(nullif(current_setting('request.jwt.claims',true),'')::jsonb)`;
  const scopeMatch = `${claims}->>'schema' = ${lit(schema)} AND ${claims}->>'database_key' = ${lit(databaseKey)}`;
  const condition = `store_id::text = ${claims}->>'store_id' AND ${scopeMatch}`;
  return `REVOKE ALL ON SCHEMA ${q} FROM ${PORTAL_ROLE};
REVOKE ALL ON ALL TABLES IN SCHEMA ${q} FROM ${PORTAL_ROLE};
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${q} FROM ${PORTAL_ROLE};
GRANT USAGE ON SCHEMA ${q}, extensions TO ${PORTAL_ROLE};
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${q} TO ${PORTAL_ROLE};
${Object.entries(PORTAL_TABLES).map(([table, methods]) => {
    const relation = `${q}."${table}"`;
    const ops = ['SELECT'];
    if (Object.hasOwn(methods, 'POST')) ops.push('INSERT');
    if (Object.hasOwn(methods, 'PATCH')) ops.push('UPDATE');
    if (Object.hasOwn(methods, 'DELETE')) ops.push('DELETE');
    return `ALTER TABLE ${relation} ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gp_canonical_portal_scope ON ${relation};
CREATE POLICY gp_canonical_portal_scope ON ${relation} AS RESTRICTIVE FOR ALL TO ${PORTAL_ROLE} USING (${condition}) WITH CHECK (${condition});
DROP POLICY IF EXISTS gp_canonical_portal_rw ON ${relation};
CREATE POLICY gp_canonical_portal_rw ON ${relation} FOR ALL TO ${PORTAL_ROLE} USING (${condition}) WITH CHECK (${condition});
GRANT ${ops.join(', ')} ON ${relation} TO ${PORTAL_ROLE};`;
  }).join('\n')}
ALTER TABLE ${q}.stores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gp_canonical_portal_stores_scope ON ${q}.stores;
CREATE POLICY gp_canonical_portal_stores_scope ON ${q}.stores AS RESTRICTIVE FOR ALL TO ${PORTAL_ROLE} USING (${condition}) WITH CHECK (${condition});
DROP POLICY IF EXISTS gp_canonical_portal_stores_select ON ${q}.stores;
CREATE POLICY gp_canonical_portal_stores_select ON ${q}.stores FOR SELECT TO ${PORTAL_ROLE} USING (${condition});
GRANT SELECT (store_id, name, status, address, ward, district, city, phone, email, latitude, longitude, opening_time, closing_time) ON ${q}.stores TO ${PORTAL_ROLE};
ALTER TABLE ${q}.users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gp_canonical_portal_users_scope ON ${q}.users;
CREATE POLICY gp_canonical_portal_users_scope ON ${q}.users AS RESTRICTIVE FOR SELECT TO ${PORTAL_ROLE} USING (${scopeMatch});
DROP POLICY IF EXISTS gp_canonical_portal_users ON ${q}.users;
CREATE POLICY gp_canonical_portal_users ON ${q}.users FOR SELECT TO ${PORTAL_ROLE} USING (${scopeMatch});
GRANT SELECT (user_id, role_id, store_id, name, email, phone, address, image_url, status, created_at) ON ${q}.users TO ${PORTAL_ROLE};
GRANT SELECT (role_id, role_name, is_admin, is_manager, is_employee, is_customer, is_shipper) ON ${q}.roles TO ${PORTAL_ROLE};
${Object.entries(PORTAL_RPCS).map(([fn, spec]) => `DO $$ BEGIN IF to_regprocedure(${lit(`${q}."${fn}"(${spec.args})`)}) IS NOT NULL THEN EXECUTE ${lit(`GRANT EXECUTE ON FUNCTION ${q}."${fn}"(${spec.args}) TO ${PORTAL_ROLE}`)}; END IF; END $$;`).join('\n')}`;
}
