/** Creates isolated local-only Regular/Pro/Enterprise demo tenants and accounts. */
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { hashPassword, verifyPassword } from "../packages/supabase-shared/src/identity-crypto.mjs";
import { selectIdentityDb } from "../packages/supabase-shared/src/identity-db.mjs";
import { createCanonicalAdminClient, createCanonicalBusinessClient } from "../packages/supabase-shared/src/canonical-client.mjs";
import { enforceTotp } from "../packages/supabase-shared/src/account-actions.mjs";
import { consumeLoginAttempt, registerSession, revokeSession } from "../packages/supabase-shared/src/account-security.mjs";
import { rootEnv } from "./local-core.mjs";
import { ensureCanonicalSecrets } from "./three-tier-canonical.mjs";

const root = resolve(import.meta.dirname, "..");
const dockerDir = resolve(root, "docker/three-tier");
const envFile = resolve(dockerDir, ".env");
const credentialsFile = resolve(dockerDir, "demo-credentials.json");
const sharedDb = "greenplus-three-tier-full-shared-db-1";
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
const ident = (value) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) throw Error("Invalid schema");
  return `"${value}"`;
};
const roles = {
  admin: { name: "Admin", flags: [true, false, false, false, false] },
  manager: { name: "Manager", flags: [false, false, true, false, false] },
  employee: { name: "Employee", flags: [false, false, false, true, false] },
  shipper: { name: "Shipper", flags: [false, false, false, false, true] },
  customer: { name: "Customer", flags: [false, true, false, false, false] },
};
const managerPermissions = [
  "auth.login", "users.read", "users.create", "users.update", "stores.read",
  "suppliers.create", "suppliers.read", "suppliers.update", "suppliers.approve",
  "categories.create", "categories.read", "categories.update",
  "products.create", "products.read", "products.update",
  "batches.create", "batches.read", "batches.update", "batches.delete",
  "deliveries.view_assigned", "inventory.read", "inventory.update", "prices.read",
  "prices.create", "prices.update", "orders.read", "orders.assign",
  "orders.update_status", "complaints.read", "complaints.update", "audit.read",
  "ai.use", "promotions.read", "promotions.manage",
];
const shipperPermissions = [
  "auth.login", "deliveries.view_assigned", "orders.read", "orders.update_status",
];

function account(email) {
  return { userId: randomUUID(), email, password: randomBytes(24).toString("base64url") };
}

export function newDemoCredentials() {
  const admin = account("docker-admin@greenplus.test");
  const customer = account("docker-customer@greenplus.test");
  const tenants = {};
  for (const tier of ["regular", "pro", "enterprise"]) {
    tenants[tier] = {
      storeId: randomUUID(),
      manager: account(`docker-manager-${tier}@greenplus.test`),
      shipper: account(`docker-shipper-${tier}@greenplus.test`),
      roleIds: Object.fromEntries(Object.keys(roles).map((name) => [name, randomUUID()])),
      categoryId: randomUUID(),
      productId: randomUUID(),
      supplierId: randomUUID(),
      batchId: randomUUID(),
      inventoryId: randomUUID(),
      priceId: randomUUID(),
      cartId: randomUUID(),
      cartItemId: randomUUID(),
      addressId: randomUUID(),
      checkoutKey: randomBytes(16).toString("hex"),
    };
  }
  return {
    version: 1,
    admin,
    customer,
    identityRoleIds: Object.fromEntries(Object.keys(roles).map((name) => [name, randomUUID()])),
    tenants,
  };
}

function validateCredentials(data) {
  if (!data || data.version !== 1 || !data.admin || !data.customer || !data.tenants)
    throw Error("Invalid Docker demo credential file");
  if (Object.keys(roles).some((name) => !/^[0-9a-f-]{36}$/.test(data.identityRoleIds?.[name] ?? "")))
    throw Error("Invalid Docker demo identity roles");
  for (const user of [data.admin, data.customer, ...Object.values(data.tenants).flatMap((t) => [t.manager, t.shipper])]) {
    if (!/^[0-9a-f-]{36}$/.test(user?.userId ?? "") || !/^[^@\s]+@greenplus\.test$/.test(user?.email ?? "") ||
        typeof user.password !== "string" || user.password.length < 32)
      throw Error("Invalid Docker demo account");
  }
  for (const tier of ["regular", "pro", "enterprise"]) {
    const tenant = data.tenants[tier];
    if (!/^[0-9a-f-]{36}$/.test(tenant?.storeId ?? "") ||
        Object.keys(roles).some((name) => !/^[0-9a-f-]{36}$/.test(tenant.roleIds?.[name] ?? "")) ||
        [...Object.values(tenant.roleIds ?? {}), tenant.categoryId, tenant.productId,
          tenant.supplierId, tenant.batchId, tenant.inventoryId, tenant.priceId,
          tenant.cartId, tenant.cartItemId, tenant.addressId]
          .some((id) => !/^[0-9a-f-]{36}$/.test(id ?? "")))
      throw Error("Invalid Docker demo tenant");
    if (!/^[a-f0-9]{32}$/.test(tenant.checkoutKey ?? ""))
      throw Error("Invalid Docker demo checkout key");
  }
  return data;
}

function credentials() {
  if (existsSync(credentialsFile)) {
    const data = JSON.parse(readFileSync(credentialsFile, "utf8"));
    let updated = false;
    for (const tier of ["regular", "pro", "enterprise"]) {
      if (data.tenants?.[tier] && !data.tenants[tier].checkoutKey) {
        data.tenants[tier].checkoutKey = randomBytes(16).toString("hex");
        updated = true;
      }
    }
    if (updated) writeFileSync(credentialsFile, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
    return validateCredentials(data);
  }
  const data = newDemoCredentials();
  writeFileSync(credentialsFile, JSON.stringify(data, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return data;
}

function run(args, { input, capture = false } = {}) {
  const result = spawnSync("docker", args, {
    cwd: root, encoding: "utf8", input, timeout: 900000,
    windowsHide: true, maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0)
    throw Error(`Docker ${args[0]} failed (${result.error?.code ?? result.status}); inspect local service logs`);
  return capture ? result.stdout.trim() : "";
}

function psql(container, database, sql, capture = false) {
  return run(["exec", "-i", container, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
    "-U", "postgres", "-d", database], { input: sql, capture });
}

export function identitySql(data, hashes) {
  const allAccounts = [
    { ...data.admin, role: "admin" }, { ...data.customer, role: "customer" },
    ...Object.values(data.tenants).flatMap((tenant) => [
      { ...tenant.manager, role: "manager", storeId: tenant.storeId },
      { ...tenant.shipper, role: "shipper", storeId: tenant.storeId },
    ]),
  ];
  const roleRows = Object.entries(roles).map(([key, role]) => {
    const flags = role.flags.map((flag) => flag ? "true" : "false").join(",");
    return `(${quote(data.identityRoleIds[key])},${quote(role.name)},${flags})`;
  }).join(",");
  const users = allAccounts.map((user) => {
    const roleId = data.identityRoleIds[user.role];
    return `(${quote(user.userId)},${quote(roleId)},${quote(user.role === "admin" ? "Docker Demo Admin" :
      user.role === "customer" ? "Docker Demo Customer" :
      `Docker Demo ${user.role} ${user.storeId.slice(0, 8)}`)},${quote(user.email)},${quote(hashes[user.userId])},'active',NULL)`;
  }).join(",\n");
  const storeRows = Object.values(data.tenants).map((tenant) =>
    `(${quote(tenant.storeId)},${quote(`GreenPlus Demo ${tenant.storeId.slice(0, 8)}`)},'Địa chỉ minh họa, không dùng giao hàng thực tế',${quote(tenant.manager.userId)},'active','TP. Hồ Chí Minh',10.8231,106.6297)`
  ).join(",\n");
  const membershipRows = Object.values(data.tenants).flatMap((tenant) => [
    `(${quote(tenant.storeId)},${quote(tenant.manager.userId)},${quote(data.identityRoleIds.manager)},'active')`,
    `(${quote(tenant.storeId)},${quote(tenant.shipper.userId)},${quote(data.identityRoleIds.shipper)},'active')`,
  ]).join(",\n");
  const permissionRows = [
    ...managerPermissions.map((key) => [data.identityRoleIds.manager, key]),
    ...shipperPermissions.map((key) => [data.identityRoleIds.shipper, key]),
  ];
  const grants = permissionRows.map(([roleId, key]) => `(${quote(roleId)},${quote(key)})`).join(",\n");
  return `BEGIN;
INSERT INTO gp_control.roles(role_id,role_name,is_admin,is_customer,is_manager,is_employee,is_shipper)
VALUES ${roleRows} ON CONFLICT(role_id) DO NOTHING;
INSERT INTO gp_control.users(user_id,role_id,name,email,password,status,store_id)
VALUES ${users} ON CONFLICT(user_id) DO NOTHING;
INSERT INTO gp_control.stores(store_id,name,address,manager_id,status,city,latitude,longitude)
VALUES ${storeRows} ON CONFLICT(store_id) DO NOTHING;
UPDATE gp_control.users AS u SET store_id=v.store_id::uuid
FROM (VALUES ${Object.values(data.tenants).flatMap((tenant) =>
    [tenant.manager, tenant.shipper].map((user) => `(${quote(tenant.storeId)},${quote(user.userId)})`)
  ).join(",")}) AS v(store_id,user_id)
WHERE u.user_id=v.user_id::uuid;
INSERT INTO gp_control.platform_admins(user_id) VALUES (${quote(data.admin.userId)}) ON CONFLICT DO NOTHING;
INSERT INTO gp_control.store_members(store_id,user_id,role_id,status)
VALUES ${membershipRows} ON CONFLICT(store_id,user_id) DO NOTHING;
INSERT INTO gp_control.role_permissions(role_id,permission_id)
SELECT v.role_id::uuid,p.id FROM (VALUES ${grants}) AS v(role_id,key)
JOIN gp_control.permissions p ON p.key=v.key ON CONFLICT DO NOTHING;
INSERT INTO gp_control.gp_customer_addresses(id,user_id,label,address,latitude,longitude,is_default)
VALUES (${quote(data.tenants.regular.addressId)},${quote(data.customer.userId)},'Docker demo',
  'Địa chỉ minh họa, không dùng giao hàng thực tế',10.8231,106.6297,true)
ON CONFLICT(id) DO NOTHING;
COMMIT;`;
}

export function businessSql(tier, tenant, data, passwordHashes) {
  const schema = tier === "pro" ? `pro_${tenant.storeId.replaceAll("-", "")}` : "public";
  const q = ident(schema);
  const localRoles = Object.entries(roles).map(([key, role]) => {
    const flags = role.flags.map((flag) => flag ? "true" : "false").join(",");
    return `(${quote(tenant.roleIds[key])},${quote(role.name)},${quote(`Docker demo ${role.name}`)},${flags})`;
  }).join(",");
  const staff = [
    { ...data.admin, role: "admin", display: "Docker Demo Admin" },
    { ...data.customer, role: "customer", display: "Docker Demo Customer" },
    { ...tenant.manager, role: "manager", display: `Docker Demo Manager ${tier}`, storeId: tenant.storeId },
    { ...tenant.shipper, role: "shipper", display: `Docker Demo Shipper ${tier}`, storeId: tenant.storeId },
  ];
  const users = staff.map((user) =>
    `(${quote(user.userId)},${quote(tenant.roleIds[user.role])},${quote(user.display)},${quote(user.email)},${quote(passwordHashes[user.userId])},'active',NULL)`
  ).join(",\n");
  const roleGrantRows = [
    ...managerPermissions.map((key) => `(${quote(tenant.roleIds.manager)},${quote(key)})`),
    ...shipperPermissions.map((key) => `(${quote(tenant.roleIds.shipper)},${quote(key)})`),
  ].join(",\n");
  return `BEGIN;
INSERT INTO ${q}.roles(role_id,role_name,description,is_admin,is_customer,is_manager,is_employee,is_shipper)
VALUES ${localRoles} ON CONFLICT(role_id) DO NOTHING;
INSERT INTO ${q}.users(user_id,role_id,name,email,password,status,store_id)
VALUES ${users} ON CONFLICT(user_id) DO NOTHING;
INSERT INTO ${q}.stores(store_id,name,address,manager_id,status,city,latitude,longitude)
VALUES (${quote(tenant.storeId)},${quote(`GreenPlus Demo ${tier}`)},
  'Địa chỉ minh họa, không dùng giao hàng thực tế',${quote(tenant.manager.userId)},
  'active','TP. Hồ Chí Minh',10.8231,106.6297) ON CONFLICT(store_id) DO NOTHING;
UPDATE ${q}.users SET store_id=${quote(tenant.storeId)}
WHERE user_id IN (${quote(tenant.manager.userId)},${quote(tenant.shipper.userId)});
INSERT INTO ${q}.store_settings(store_id,shipping_config)
VALUES (${quote(tenant.storeId)},'{"base_fee":15000,"per_km":3000,"min_fee":15000,"free_from":0,"max_radius_km":25,"distance_factor":1.25}'::jsonb)
ON CONFLICT(store_id) DO NOTHING;
INSERT INTO ${q}.store_members(store_id,user_id,role_id,status) VALUES
  (${quote(tenant.storeId)},${quote(tenant.manager.userId)},${quote(tenant.roleIds.manager)},'active'),
  (${quote(tenant.storeId)},${quote(tenant.shipper.userId)},${quote(tenant.roleIds.shipper)},'active')
ON CONFLICT(store_id,user_id) DO NOTHING;
INSERT INTO ${q}.role_permissions(role_id,permission_id)
SELECT v.role_id::uuid,p.id FROM (VALUES ${roleGrantRows}) AS v(role_id,key)
JOIN ${q}.permissions p ON p.key=v.key ON CONFLICT DO NOTHING;
INSERT INTO ${q}.categories(category_id,store_id,name,description)
VALUES (${quote(tenant.categoryId)},${quote(tenant.storeId)},'Rau củ','Danh mục demo Docker')
ON CONFLICT(category_id) DO NOTHING;
INSERT INTO ${q}.suppliers(supplier_id,store_id,name,address,status)
VALUES (${quote(tenant.supplierId)},${quote(tenant.storeId)},'Nhà cung cấp demo',
  'Địa chỉ minh họa','approved') ON CONFLICT(supplier_id) DO NOTHING;
INSERT INTO ${q}.products(product_id,store_id,category_id,name,description,unit,status)
VALUES (${quote(tenant.productId)},${quote(tenant.storeId)},${quote(tenant.categoryId)},
  'Cà rốt demo','Sản phẩm dữ liệu thử nghiệm Docker','kg','active')
ON CONFLICT(product_id) DO NOTHING;
INSERT INTO ${q}.batches(batch_id,store_id,product_id,supplier_id,harvest_date,expire_date,quantity,status,import_price)
VALUES (${quote(tenant.batchId)},${quote(tenant.storeId)},${quote(tenant.productId)},
  ${quote(tenant.supplierId)},CURRENT_DATE,CURRENT_DATE+30,100,'available',12000)
ON CONFLICT(batch_id) DO NOTHING;
INSERT INTO ${q}.inventory(inventory_id,store_id,batch_id,quantity_available,quantity_reserved)
VALUES (${quote(tenant.inventoryId)},${quote(tenant.storeId)},${quote(tenant.batchId)},100,0)
ON CONFLICT(inventory_id) DO NOTHING;
INSERT INTO ${q}.prices(price_id,store_id,batch_id,price,date,status)
VALUES (${quote(tenant.priceId)},${quote(tenant.storeId)},${quote(tenant.batchId)},25000,CURRENT_DATE,'active')
ON CONFLICT(price_id) DO NOTHING;
INSERT INTO ${q}.carts(cart_id,user_id,store_id)
VALUES (${quote(tenant.cartId)},${quote(data.customer.userId)},${quote(tenant.storeId)})
ON CONFLICT(cart_id) DO NOTHING;
INSERT INTO ${q}.cart_items(cart_item_id,cart_id,product_id,quantity,note,store_id)
VALUES (${quote(tenant.cartItemId)},${quote(tenant.cartId)},${quote(tenant.productId)},1,
  'Docker demo cart',${quote(tenant.storeId)}) ON CONFLICT(cart_item_id) DO NOTHING;
COMMIT;`;
}

function safeHost() {
  if (process.env.CI === "true" || process.env.VERCEL === "1" || process.env.NODE_ENV === "production")
    throw Error("Local Docker demo bootstrap is development-only");
  const result = spawnSync("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
    { encoding: "utf8", windowsHide: true, timeout: 30000 });
  const host = process.env.DOCKER_HOST || result.stdout?.trim();
  if (result.error || result.status !== 0 || !/^(?:unix:\/\/|npipe:\/\/)/.test(host ?? ""))
    throw Error("A local Docker context is required");
}

function registryRows() {
  const sql = "SELECT store_id||'|'||tier||'|'||slot||'|'||status FROM canonical_catalog.tenant_registry ORDER BY tier,slot;";
  return psql("greenplus-three-tier-catalog-db-1", "greenplus_catalog", sql, true)
    .split(/\r?\n/).filter(Boolean);
}

function signedSession(user, portal, secret) {
  const sessionId = randomUUID();
  const loginTime = new Date().toISOString();
  const payload = {
    userId: user.userId, email: user.email, sessionId, loginTime,
    ...(portal === "client" ? { exp: Math.floor(Date.now() / 1000) + 3600 } : { role: portal === "admin" ? "admin" : "shipper" }),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${portal === "client" ? "gpc1" : "gpv1"}.${encoded}.${createHmac("sha256", secret).update(encoded).digest("base64url")}`;
}

async function checkBusinessFlows(data) {
  const base = { ...rootEnv(), ...parseEnv(readFileSync(envFile, "utf8")), GREENPLUS_DOCKER: "true" };
  const authSecret = base.AUTH_HANDOFF_SECRET || base.AUTH_SESSION_SECRET;
  if (typeof authSecret !== "string" || Buffer.byteLength(authSecret) < 32)
    throw Error("Configure a 32-byte AUTH_HANDOFF_SECRET locally before checking Docker sign-in");
  const identityEnv = {
    ...base,
    GREENPLUS_CANONICAL_IDENTITY_KEY: base.CANONICAL_IDENTITY_KEY,
    GREENPLUS_CANONICAL_GATEWAY_KEY: base.CANONICAL_GATEWAY_KEY,
    GREENPLUS_DOCKER_CONTAINER: "false",
  };
  const identity = selectIdentityDb({ online: () => { throw Error("Online identity fallback invoked"); }, createClient, env: identityEnv });
  const previous = {
    AUTH_HANDOFF_SECRET: process.env.AUTH_HANDOFF_SECRET,
    AUTH_SESSION_SECRET: process.env.AUTH_SESSION_SECRET,
    GREENPLUS_REQUIRE_STAFF_MFA: process.env.GREENPLUS_REQUIRE_STAFF_MFA,
  };
  process.env.AUTH_HANDOFF_SECRET = authSecret;
  process.env.AUTH_SESSION_SECRET = authSecret;
  process.env.GREENPLUS_REQUIRE_STAFF_MFA = base.GREENPLUS_REQUIRE_STAFF_MFA ?? "false";
  const issued = [];
  const issue = async (user, portal) => {
    await consumeLoginAttempt(identity, user.email);
    const token = signedSession(user, portal, authSecret);
    await registerSession(identity, token, user.userId, portal, 3600);
    issued.push(token);
    return token;
  };
  try {
    const adminToken = await issue(data.admin, "admin");
    const customerToken = await issue(data.customer, "client");
    for (const tier of ["regular", "pro", "enterprise"]) {
      const tenant = data.tenants[tier];
      for (const [user, role] of [[data.admin, "admin"], [data.customer, "customer"], [tenant.manager, "manager"], [tenant.shipper, "shipper"]]) {
        const { data: row, error } = await identity.from("users")
          .select("user_id,status,password,roles!inner(role_name)")
          .eq("user_id", user.userId).maybeSingle();
        const actualRole = Array.isArray(row?.roles) ? row.roles[0]?.role_name : row?.roles?.role_name;
        if (error || !row || row.status !== "active" || String(actualRole).toLowerCase() !== role ||
            !await verifyPassword(user.password, row.password))
          throw Error("Docker account sign-in check failed");
        await enforceTotp(identity, user.userId, role);
      }

      const admin = createCanonicalAdminClient({
        session: adminToken, storeId: tenant.storeId, env: identityEnv,
      });
      const products = await admin("products", { query: { limit: "20" } });
      if (!Array.isArray(products) || !products.some((row) => row.product_id === tenant.productId && row.store_id === tenant.storeId))
        throw Error(`Docker Admin catalog read failed for ${tier}`);

      const shipperToken = await issue(tenant.shipper, "shipper");
      const shipper = createCanonicalBusinessClient({
        session: shipperToken, storeId: tenant.storeId, portal: "shipper", env: identityEnv,
      });
      const availability = await shipper("shipper-availability", { available: true });
      if (availability?.available !== true || availability?.store_id !== tenant.storeId)
        throw Error(`Docker Shipper availability failed for ${tier}`);

      const customer = createCanonicalBusinessClient({
        session: customerToken, storeId: tenant.storeId, portal: "client", env: identityEnv,
      });
      const order = await customer("checkout", {
        addressId: data.tenants.regular.addressId,
        idempotencyKey: tenant.checkoutKey,
        note: `Docker demo ${tier}`,
      });
      if (!/^[0-9a-f-]{36}$/i.test(order?.order_id ?? "") || order.status !== "pending")
        throw Error(`Docker COD checkout failed for ${tier}`);
    }
    console.log("PASS local Docker account authentication, Admin catalog reads, Shipper availability and COD checkout for all three tiers.");
  } finally {
    for (const token of issued) await revokeSession(identity, token);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function provisionDynamic(tier, tenant) {
  const store = tenant.storeId;
  const status = registryRows().find((row) => row.startsWith(`${store}|`));
  if (!status) {
    const result = spawnSync(process.execPath, [
      resolve(root, "scripts/three-tier-canonical-dynamic.mjs"), "provision",
      `--store=${store}`, `--tier=${tier}`, "--apply",
    ], { cwd: root, encoding: "utf8", timeout: 1800000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
    if (result.error || result.status !== 0)
      throw Error(`Could not provision ${tier} Docker scope (${result.error?.code ?? result.status})`);
  } else if (!status.endsWith("|PROVISIONED") && !status.endsWith("|ACTIVE")) {
    throw Error(`${tier} demo tenant has an unexpected registry state`);
  }
}

async function activateDynamic(tier, tenant) {
  const action = registryRows().some((row) => row.startsWith(`${tenant.storeId}|`) && row.endsWith("|ACTIVE"))
    ? "check" : "activate";
  const result = spawnSync(process.execPath, [
    resolve(root, "scripts/three-tier-canonical-dynamic.mjs"), action,
    `--store=${tenant.storeId}`, `--tier=${tier}`, ...(action === "activate" ? ["--apply"] : []),
  ], { cwd: root, encoding: "utf8", timeout: 1800000, windowsHide: true, maxBuffer: 8 * 1024 * 8 });
  if (result.error || result.status !== 0)
    throw Error(`Could not verify ${tier} Docker scope (${result.error?.code ?? result.status})`);
}

async function main() {
  const [action = "plan", ...args] = process.argv.slice(2);
  if (!["plan", "seed", "check"].includes(action) || args.some((arg) => arg !== "--apply"))
    throw Error("Use plan or seed|check --apply");
  if (action === "plan") {
    console.log(JSON.stringify({
      source: "none; fresh Docker-only data",
      tenants: ["regular/shared-public", "pro/dedicated-schema", "enterprise/dedicated-database"],
      accounts: "new local-only Admin, Manager, Shipper and Customer accounts",
      commerce: "synthetic catalog, inventory, prices and COD-ready cart",
      credentials: "random passwords in ignored docker/three-tier/demo-credentials.json",
      onlineWrites: false,
    }, null, 2));
    return;
  }
  if (!args.includes("--apply")) throw Error("Explicit local data creation requires --apply");
  safeHost();
  if (action === "check") {
    if (!existsSync(credentialsFile)) throw Error("Run canonical demo seed --apply first");
    await checkBusinessFlows(credentials());
    return;
  }
  ensureCanonicalSecrets(envFile);
  const registry = registryRows();
  if (!existsSync(credentialsFile) && registry.length)
    throw Error("Canonical tenant registry is not empty; refusing to create duplicate demo tenants");
  const data = credentials();
  const hashes = {};
  const accounts = [data.admin, data.customer, ...Object.values(data.tenants).flatMap((tenant) => [tenant.manager, tenant.shipper])];
  for (const user of accounts) hashes[user.userId] = await hashPassword(user.password);

  for (const tier of ["pro", "enterprise"]) await provisionDynamic(tier, data.tenants[tier]);
  psql(sharedDb, "greenplus_full_shared", identitySql(data, hashes));

  for (const tier of ["regular", "pro", "enterprise"]) {
    const tenant = data.tenants[tier];
    const container = tier === "enterprise"
      ? `gp-canonical-db-enterprise-${tenant.storeId.replaceAll("-", "")}`
      : sharedDb;
    const database = tier === "enterprise" ? "greenplus_tenant" : "greenplus_full_shared";
    psql(container, database, businessSql(tier, tenant, data, hashes));
    if (tier === "regular") {
      const current = registryRows().find((row) => row.startsWith(`${tenant.storeId}|`));
      if (!current) psql("greenplus-three-tier-catalog-db-1", "greenplus_catalog",
        `INSERT INTO canonical_catalog.tenant_registry(store_id,tier,slot,status) VALUES (${quote(tenant.storeId)},'regular','shared','PROVISIONED');`);
      psql("greenplus-three-tier-catalog-db-1", "greenplus_catalog",
        `UPDATE canonical_catalog.tenant_registry SET status='ACTIVE' WHERE store_id=${quote(tenant.storeId)} AND tier='regular' AND slot='shared' AND status IN ('PROVISIONED','ACTIVE');`);
      const verified = registryRows().find((row) => row.startsWith(`${tenant.storeId}|`));
      if (!verified?.endsWith("|ACTIVE")) throw Error("Regular Docker tenant activation failed");
    } else await activateDynamic(tier, tenant);
  }
  console.log("Created fresh Docker-only demo tenants and accounts. No Supabase Online data was read or written.");
  console.log(`Credentials: ${credentialsFile}`);
  console.log(`Active demo stores: regular=${data.tenants.regular.storeId}; pro=${data.tenants.pro.storeId}; enterprise=${data.tenants.enterprise.storeId}`);
  console.log("Quick data-plane check: npm run docker -- canonical check");
  console.log("Portal startup remains blocked until all application API families use certified Docker transports.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => { console.error("BLOCKED:", error.message); process.exitCode = 1; });
