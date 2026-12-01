import { createServer } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { storageForTenant, TIERS } from "../../../packages/tenant-routing/index.mjs";

const KEY = process.env.DEMO_GATEWAY_KEY ?? "";
if (Buffer.byteLength(KEY) < 32) throw new Error("DEMO_GATEWAY_KEY must be >= 32 bytes");
const SOURCES = Object.freeze({
  catalog: process.env.DEMO_CATALOG_REST_URL ?? "http://catalog-rest:3000",
  shared: process.env.DEMO_SHARED_REST_URL ?? "http://shared-rest:3000",
  enterprise_a: process.env.DEMO_ENTERPRISE_A_REST_URL ?? "http://enterprise-a-rest:3000",
  enterprise_b: process.env.DEMO_ENTERPRISE_B_REST_URL ?? "http://enterprise-b-rest:3000",
});
const dynamicSlot = /^(pro|enterprise)_[0-9a-f]{32}$/;
const DYNAMIC_VERSION = "006-dynamic";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function authorize(req) {
  const supplied = req.headers["x-demo-gateway-key"];
  if (typeof supplied !== "string") return false;
  const actual = Buffer.from(KEY);
  const received = Buffer.from(supplied);
  return actual.length === received.length && timingSafeEqual(actual, received);
}
async function postgrest(key, path, { method = "GET", body, schema, storeId } = {}) {
  const base = SOURCES[key] ?? (dynamicSlot.test(key) ? `http://gp-rest-${key.replaceAll("_", "-")}:3000` : undefined);
  if (!base) throw new Error("Unknown backend");
  const headers = { Accept: "application/json" };
  if (storeId !== undefined) {
    if (key === "catalog" || !uuid.test(storeId)) throw new Error("Invalid tenant scope");
    headers["x-gp-tenant"] = storeId;
  }
  if (schema) {
    headers["Accept-Profile"] = schema;
    headers["Content-Profile"] = schema;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers.Prefer = "return=representation";
  }
  const response = await fetch(new URL(path, base), {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(7000), redirect: "error",
  });
  if (!response.ok) {
    console.error("[demo-postgrest]", key, response.status);
    throw new Error("Demo data provider unavailable");
  }
  return response.status === 204 ? [] : response.json();
}
async function readiness() {
  const checks = await Promise.allSettled(Object.keys(SOURCES).map(async (key) => {
    const endpoint = key === "catalog" ? "/catalog_bootstrap?version=eq.1&select=version" : key === "shared" ? "/demo_stores?select=store_id&limit=1" : "/products?select=product_id&limit=1";
    const rows = await postgrest(key, endpoint);
    if (key === "catalog" && (!Array.isArray(rows) || rows.length !== 1)) throw new Error("Catalog not initialized");
    return key;
  }));
  return checks.every((check) => check.status === "fulfilled");
}
async function catalog() {
  return postgrest("catalog", "/tenant_registry?status=eq.ACTIVE&select=store_id,name,tier,slot,created_at,status,storage_model,database_key,schema_name&order=created_at.asc");
}
function json(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(data));
}
async function getBody(req) {
  let text = "";
  for await (const chunk of req) {
    text += chunk.toString("utf8");
    if (text.length > 8192) throw new Error("Request too large");
  }
  return JSON.parse(text);
}
async function lookupStore(storeId) {
  const tenant = (await postgrest("catalog", `/tenant_registry?store_id=eq.${storeId}&status=eq.ACTIVE&limit=2`));
  if (!Array.isArray(tenant) || tenant.length > 1) throw new Error("Invalid catalog response");
  const row = tenant[0];
  if (row && (row.store_id !== storeId || row.status !== "ACTIVE")) throw new Error("Invalid catalog response");
  if (row) {
    const expected=storageForTenant(row);
    if (row.database_key!==undefined && (row.database_key!==expected.database || row.schema_name!==expected.schema)) throw new Error("Invalid catalog mapping");
    if(dynamicSlot.test(row.slot)){
      const version=await postgrest("catalog",`/storage_scope_versions?database_key=eq.${expected.database}&schema_name=eq.${expected.schema}&verified_version=eq.${DYNAMIC_VERSION}&limit=1`);
      if(!Array.isArray(version)||version.length!==1||version[0].database_key!==expected.database||version[0].schema_name!==expected.schema||version[0].verified_version!==DYNAMIC_VERSION)throw new Error("Dynamic scope version not ready");
    }
  }
  return row ?? null;
}
async function productsForStore(storeId) {
  const tenant = await lookupStore(storeId);
  if (!tenant) return null;
  const routing = storageForTenant(tenant);
  let path;
  let base;
  let schema;
  if (tenant.tier === "regular") {
    base = "shared";
    path = `/demo_products?select=product_id,store_id,name,price&store_id=eq.${storeId}`;
  } else {
    base = dynamicSlot.test(tenant.slot) ? tenant.slot : routing.database;
    schema = tenant.tier === "pro" ? routing.schema : undefined;
    path = `/products?select=product_id,store_id,name,price&store_id=eq.${storeId}`;
  }
  const products = await postgrest(base, path, { schema, storeId });
  if (!Array.isArray(products) || products.some(row=>row.store_id!==storeId)) throw new Error("Invalid tenant data response");
  return { tenant, routing, products };
}

// Local-only catalog management. The gateway chooses every backend, schema, and store_id;
// callers cannot supply an arbitrary PostgREST target or bypass the store filter.
const ALLOWED = Object.freeze({
  categories: new Set(["name", "description", "image_url"]),
  products: new Set(["name", "description", "unit", "image_url", "status", "nutrition", "price", "category_id"]),
});
async function resolveStore(storeId) {
  const tenant = await lookupStore(storeId);
  if (!tenant) return null;
  const routing = storageForTenant(tenant);
  return { tenant, base: dynamicSlot.test(tenant.slot) ? tenant.slot : tenant.tier === "enterprise" ? routing.database : "shared",
    schema: tenant.tier === "pro" ? routing.schema : undefined };
}
function cleanFields(input, kind, isCreate) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid payload");
  const keys = Object.keys(input);
  if (keys.length === 0 || keys.some((key) => !ALLOWED[kind].has(key))) throw new Error("Invalid payload fields");
  if (isCreate && !Object.hasOwn(input, "name")) throw new Error("Invalid name");
  const result = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "name" && (typeof value !== "string" || !value.trim() || value.length > 150 || (kind === "categories" && value.length > 100))) throw new Error("Invalid name");
    if (["description", "image_url", "nutrition"].includes(key) && value !== null && (typeof value !== "string" || value.length > 4000)) throw new Error("Invalid text");
    if (key === "unit" && (typeof value !== "string" || !value.trim() || value.length > 20)) throw new Error("Invalid unit");
    if (key === "status" && !["active", "inactive"].includes(value)) throw new Error("Invalid status");
    if (key === "price" && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 9999999999.99)) throw new Error("Invalid price");
    if (key === "category_id" && value !== null && (typeof value !== "string" || !uuid.test(value))) throw new Error("Invalid category_id");
    result[key] = key === "name" ? value.trim() : value;
  }
  return result;
}
async function manageCatalog(storeId, kind, method, itemId, input) {
  const target = await resolveStore(storeId);
  if (!target) return null;
  const { base, schema } = target;
  const table = kind === "categories" ? "categories" : "products";
  const idColumn = kind === "categories" ? "category_id" : "product_id";
  const scope = `store_id=eq.${storeId}`;
  const path = `/${table}?${scope}${itemId ? `&${idColumn}=eq.${itemId}` : ""}`;
  if (method === "GET") return postgrest(base, `${path}&select=*&limit=100`, { schema, storeId });
  if (method === "POST" || method === "PATCH") {
    const fields = cleanFields(input, kind, method === "POST");
    // The composite FK also enforces this in the database, independently of the gateway.
    if (kind === "products" && fields.category_id) {
      const matches = await postgrest(base, `/categories?${scope}&category_id=eq.${fields.category_id}&select=category_id&limit=1`, { schema, storeId });
      if (matches.length !== 1) throw new Error("Invalid category_id for store");
    }
    const body = method === "POST" ? { ...fields, store_id: storeId, [idColumn]: randomUUID() } : fields;
    return postgrest(base, method === "POST" ? `/${table}` : path, { schema, method, body, storeId });
  }
  if (method === "DELETE") return postgrest(base, path, { schema, method, storeId });
  throw new Error("Invalid operation");
}


// Commerce operations use one PostgreSQL RPC each so writes commit/rollback atomically.
// This remains a privileged LOCAL DEMO gateway, not customer-facing production checkout.
async function commerce(storeId, operation, body, orderId) {
  const target = await resolveStore(storeId);
  if (!target) return null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid payload');
  const { base, schema } = target;
  let fn, args;
  if (operation === 'restock') {
    if (!uuid.test(body.product_id ?? '') || !Number.isInteger(body.quantity) || body.quantity < 1 || body.quantity > 100000 || Object.keys(body).length !== 2) throw new Error('Invalid restock');
    fn='demo_restock'; args={p_store:storeId,p_product:body.product_id,p_quantity:body.quantity};
  } else if (operation === 'checkout') {
    if (!uuid.test(body.order_id ?? '') || !Array.isArray(body.items) || body.items.length<1 || body.items.length>50 || Object.keys(body).length !== 2 || body.items.some(x=>!x || !uuid.test(x.product_id ?? '') || !Number.isInteger(x.quantity) || x.quantity<1 || x.quantity>1000 || Object.keys(x).length !== 2)) throw new Error('Invalid checkout');
    fn='demo_checkout';args={p_store:storeId,p_order:body.order_id,p_items:body.items};
  } else if (operation === 'cancel') {
    if (!uuid.test(orderId ?? '') || Object.keys(body).length!==0) throw new Error('Invalid cancellation');
    fn='demo_cancel_order';args={p_store:storeId,p_order:orderId};
  } else throw new Error('Invalid operation');
  return postgrest(base, `/rpc/${fn}`, { schema, method:'POST', body:args, storeId });
}

// Local-only simulated payment/fulfillment. No actual payment processor or Shipper identity.
async function fulfillment(storeId, orderId, action, body) {
  const target = await resolveStore(storeId);
  if (!target) return null;
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid payload");
  const { base, schema } = target;
  let fn, args;
  if (action === "simulate-payment") {
    if (Object.keys(body).length !== 0) throw new Error("Invalid payment payload");
    fn = "demo_confirm_payment";
    args = {p_store:storeId,p_order:orderId};
  } else if (action === "assign-delivery") {
    if (Object.keys(body).length !== 1 || typeof body.assigned_to !== "string" || !body.assigned_to.trim() || body.assigned_to.length > 120)
      throw new Error("Invalid assignee");
    fn = "demo_assign_delivery";
    args = {p_store:storeId,p_order:orderId,p_assignee:body.assigned_to.trim()};
  } else if (action === "complete-delivery") {
    if (Object.keys(body).length !== 0) throw new Error("Invalid delivery payload");
    fn = "demo_complete_delivery";
    args = {p_store:storeId,p_order:orderId};
  } else throw new Error("Invalid fulfillment action");
  return postgrest(base, `/rpc/${fn}`, {schema,method:"POST",body:args,storeId});
}

// Read-only commerce inspection: always scope by tenant from the trusted catalog.
async function inspectCommerce(storeId, resource, orderId) {
  const target = await resolveStore(storeId);
  if (!target) return null;
  const { base, schema } = target;
  const scope = `store_id=eq.${storeId}`;
  if (resource === "inventory") {
    return { items: await postgrest(base, `/inventory_stock?select=store_id,product_id,available,updated_at&${scope}&order=product_id.asc&limit=200`, { schema, storeId }) };
  }
  if (resource === "orders" && !orderId) {
    return { items: await postgrest(base, `/commerce_orders?select=order_id,store_id,status,payment_status,total,created_at&${scope}&order=created_at.desc&limit=100`, { schema, storeId }) };
  }
  if (resource === "orders" && orderId) {
    const orders = await postgrest(base, `/commerce_orders?select=order_id,store_id,status,payment_status,total,created_at&${scope}&order_id=eq.${orderId}&limit=1`, { schema, storeId });
    if (orders.length === 0) return { items: [] };
    const lines = await postgrest(base, `/commerce_order_items?select=product_id,quantity,unit_price&${scope}&order_id=eq.${orderId}&limit=100`, { schema, storeId });
    const delivery = await postgrest(base, `/commerce_deliveries?select=assigned_to,status,assigned_at,delivered_at&${scope}&order_id=eq.${orderId}&limit=1`, { schema, storeId });
    const events = await postgrest(base, `/commerce_events?select=action,created_at&${scope}&order_id=eq.${orderId}&order=created_at.asc&limit=50`, { schema, storeId });
    return { items: [{ ...orders[0], lines, delivery: delivery[0] ?? null, events }] };
  }
  throw new Error("Invalid commerce resource");
}

// Single-process demo allocation guard: not a production distributed provisioning algorithm.
let queue = Promise.resolve();
async function provision(input) {
  if (!input || Object.keys(input).some(key=>!["tier","name"].includes(key)) || !TIERS.includes(input.tier) || typeof input.name !== "string") throw new Error("Invalid store input");
  const name = input.name.trim();
  if (name.length < 2 || name.length > 120) throw new Error("Invalid store name");
  const store_id = randomUUID();
  const record = await catalogRpc("catalog_reserve", {p_store:store_id,p_name:name,p_tier:input.tier});
  if (record.store_id !== store_id || record.status !== "PROVISIONING" || record.tier !== input.tier) throw new Error("Invalid catalog reservation");
  const routing = storageForTenant(record);
  if(dynamicSlot.test(record.slot)) return {...record,storage:routing}; // host worker provisions and verifies before activation
  const backend = routing.database;
  const schema = record.tier === "pro" ? routing.schema : undefined;
  const table = record.tier === "regular" ? "demo_products" : "products";
  try {
    // Legacy shared table is retained ONLY as a local FK parent, not routing authority.
    if (record.tier === "regular") await postgrest("shared", "/demo_stores", {method:"POST",body:{store_id,name,tier:record.tier,slot:record.slot}});
    const product = {product_id:randomUUID(),store_id,name:`Demo starter item - ${name}`,price:12000};
    await postgrest(backend, `/${table}`, {method:"POST",body:product,schema,storeId:store_id});
    const verified = await postgrest(backend, `/${table}?store_id=eq.${store_id}&product_id=eq.${product.product_id}`, {schema,storeId:store_id});
    if (!Array.isArray(verified) || verified.length!==1 || verified[0].store_id!==store_id || verified[0].product_id!==product.product_id) throw new Error("Provision verification failed");
    if(record.tier==="regular") {
      // Canonical catalog CRUD and legacy compatibility endpoint both start with the same item.
      await postgrest("shared","/products",{method:"POST",body:product,storeId:store_id});
    }
    const active=await catalogRpc("catalog_transition",{p_store:store_id,p_expected:"PROVISIONING",p_next:"ACTIVE"});
    if(active.store_id!==store_id||active.status!=="ACTIVE") throw new Error("Invalid catalog activation");
    return {...active,storage:routing};
  } catch (error) {
    // Keep reserved slot and data for diagnosis. Never recycle or route a failed tenant.
    await catalogRpc("catalog_transition",{p_store:store_id,p_expected:"PROVISIONING",p_next:"FAILED"}).catch(()=>{});
    throw error;
  }
}

async function catalogRpc(fn, body) {
  const result=await postgrest("catalog",`/rpc/${fn}`,{method:"POST",body});
  const row=Array.isArray(result) && result.length===1 ? result[0] : result;
  if (!row || Array.isArray(row) || typeof row!=="object") throw new Error("Invalid catalog RPC response");
  return row;
}

// Per-process protection for the demo. Not a distributed quota or billing system.
const traffic = new Map();
function acquireTenant(storeId, res) {
  const now=Date.now();
  for (const [id,state] of traffic) if(state.until<=now && state.inflight===0) traffic.delete(id);
  let state=traffic.get(storeId);
  if(!state){if(traffic.size>=1000)return false;state={until:now+60000,count:0,inflight:0};traffic.set(storeId,state);}
  if(state.until<=now){state.until=now+60000;state.count=0;}
  if(state.count>=120||state.inflight>=8)return false;
  state.count++;state.inflight++;
  res.once("close",()=>{state.inflight--;});
  return true;
}
createServer(async (req, res) => {
  try {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (req.method === "GET" && path === "/health") return json(res, 200, { status: "ok", service: "tenant-demo-gateway" });
    if (req.method === "GET" && path === "/ready") {
      const ready = await readiness();
      return json(res, ready ? 200 : 503, { status: ready ? "ready" : "unavailable" });
    }
    if (!authorize(req)) return json(res, 401, { error: "Unauthorized" });
    const trafficMatch=/^\/stores\/([0-9a-f-]{36})(?:\/|$)/i.exec(path);
    if(trafficMatch && uuid.test(trafficMatch[1]) && !acquireTenant(trafficMatch[1],res)) return json(res,429,{error:"Tenant request limit exceeded"});
    if (req.method === "GET" && path === "/stores") return json(res, 200, { items: await catalog() });
    // Operator-only via the existing server-held gateway credential. Never expose key to browser.
    if (req.method === "GET" && path === "/catalog/tenants") return json(res,200,{items:await postgrest("catalog","/tenant_registry?order=created_at.asc&limit=1000")});
    if (req.method === "GET" && path === "/catalog/versions") return json(res,200,{items:await postgrest("catalog","/storage_scope_versions?order=database_key,schema_name")});
    if (req.method === "GET" && path === "/catalog/operations") {
      const workers=await postgrest("catalog","/catalog_worker?singleton=eq.true&select=heartbeat,services");
      const jobs=await postgrest("catalog","/catalog_service_commands?order=requested_at.desc&limit=20");
      const worker=workers[0];
      return json(res,200,{connected:!!worker?.heartbeat && Date.now()-Date.parse(worker.heartbeat)<90000,services:worker?.services??[],jobs});
    }
    if (req.method === "POST" && path === "/catalog/operations") {
      const body=await getBody(req);
      if(!body||Object.keys(body).length!==2||!["db-admin","storage"].includes(body.service)||!["start","stop"].includes(body.action))throw new Error("Invalid service action");
      return json(res,202,await catalogRpc("catalog_request_service",{p_service:body.service,p_action:body.action}));
    }
    const stateMatch = /^\/catalog\/tenants\/([0-9a-f-]{36})\/state$/i.exec(path);
    if (req.method === "POST" && stateMatch && uuid.test(stateMatch[1])) {
      const input=await getBody(req);
      if (!input || Object.keys(input).length!==2 || !((input.expected==="ACTIVE" && input.next==="SUSPENDED") || (input.expected==="SUSPENDED" && ["ACTIVE","OFFBOARDED"].includes(input.next)) || (input.expected==="FAILED" && input.next==="PROVISIONING"))) throw new Error("Invalid lifecycle transition");
      return json(res,200,await catalogRpc("catalog_transition",{p_store:stateMatch[1],p_expected:input.expected,p_next:input.next}));
    }
    const matched = /^\/stores\/([0-9a-f-]{36})\/products$/i.exec(path);
    if (req.method === "GET" && matched && uuid.test(matched[1])) {
      const result = await productsForStore(matched[1]);
      return result ? json(res, 200, result) : json(res, 404, { error: "Store not found" });
    }
    const catalogMatch = /^\/stores\/([0-9a-f-]{36})\/(categories|catalog-products)(?:\/([0-9a-f-]{36}))?$/i.exec(path);
    if (catalogMatch && uuid.test(catalogMatch[1]) && (!catalogMatch[3] || uuid.test(catalogMatch[3]))) {
      const [, storeId, routeKind, itemId] = catalogMatch;
      const kind = routeKind === "catalog-products" ? "products" : "categories";
      if (["GET", "POST", "PATCH", "DELETE"].includes(req.method) &&
          ((req.method === "POST" && !itemId) || (req.method !== "POST" && (req.method === "GET" || !!itemId)))) {
        const body = ["POST", "PATCH"].includes(req.method) ? await getBody(req) : undefined;
        const result = await manageCatalog(storeId, kind, req.method, itemId, body);
        return result === null ? json(res, 404, { error: "Store not found" }) : json(res, req.method === "POST" ? 201 : 200, { items: result });
      }
    }
    const readMatch = /^\/stores\/([0-9a-f-]{36})\/(inventory|orders)(?:\/([0-9a-f-]{36}))?$/i.exec(path);
    if (req.method === "GET" && readMatch && uuid.test(readMatch[1]) && (!readMatch[3] || uuid.test(readMatch[3])) && (readMatch[2] === "orders" || !readMatch[3])) {
      const result = await inspectCommerce(readMatch[1], readMatch[2], readMatch[3]);
      return result === null ? json(res, 404, { error: "Store not found" }) : json(res, 200, result);
    }
    const fulfillmentMatch = /^\/stores\/([0-9a-f-]{36})\/orders\/([0-9a-f-]{36})\/(simulate-payment|assign-delivery|complete-delivery)$/i.exec(path);
    if (req.method === "POST" && fulfillmentMatch && uuid.test(fulfillmentMatch[1]) && uuid.test(fulfillmentMatch[2])) {
      const result = await fulfillment(fulfillmentMatch[1], fulfillmentMatch[2], fulfillmentMatch[3], await getBody(req));
      return result === null ? json(res,404,{error:"Store not found"}) : json(res,200,result);
    }
    const actionMatch = /^\/stores\/([0-9a-f-]{36})\/(restock|checkout|orders\/([0-9a-f-]{36})\/cancel)$/i.exec(path);
    if (req.method === 'POST' && actionMatch && uuid.test(actionMatch[1]) && (!actionMatch[3] || uuid.test(actionMatch[3]))) {
      const operation = actionMatch[2] === 'restock' ? 'restock' : actionMatch[2] === 'checkout' ? 'checkout' : 'cancel';
      const result = await commerce(actionMatch[1],operation,await getBody(req),actionMatch[3]);
      return result === null ? json(res,404,{error:'Store not found'}) : json(res,200,result);
    }
    if (req.method === "POST" && path === "/stores") {
      const body = await getBody(req);
      const current = queue.then(() => provision(body));
      queue = current.catch(() => {});
      const result=await current;
      return json(res, result.status === "PROVISIONING" ? 202 : 201, result);
    }
    return json(res, 404, { error: "Not found" });
  } catch (error) {
    console.error("[tenant-demo] request failed");
    const message = error instanceof Error ? error.message : "Unexpected failure";
    const clientError = /^(Invalid|No pre-provisioned|Request too large)/.test(message);
    json(res, clientError ? 422 : 503, { error: clientError ? message : "Demo data service unavailable" });
  }
}).listen(Number(process.env.DEMO_GATEWAY_PORT ?? 4100), "0.0.0.0", () => console.log("tenant demo gateway ready"));
