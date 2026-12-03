import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('catalog is separate, private, and persists allocation state',()=>{
 const compose=read('docker/three-tier/compose.yaml');const sql=read('docker/three-tier/sql/catalog/001_catalog.sql');const gateway=read('docker/three-tier/gateway/server.mjs');
 assert.match(compose,/catalog-db:[\s\S]*?catalog_data:/);assert.match(compose,/catalog-init:[\s\S]*?condition: service_healthy/);assert.match(compose,/DEMO_CATALOG_REST_URL: http:\/\/catalog-rest:3000/);
 assert.match(sql,/CREATE UNIQUE INDEX IF NOT EXISTS exclusive_tenant_slot/);assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/status=p_expected/);assert.match(sql,/REVOKE ALL ON public\.tenant_registry/);assert.match(gateway,/postgrest\("catalog", `\/tenant_registry/);
 assert.match(read('docker/three-tier/sql/catalog/import-legacy.sql'),/WHERE NOT EXISTS \(SELECT 1 FROM public.catalog_bootstrap WHERE version=1\)/);
});
test('RLS applies as restrictive tenant policy with transaction-local PostgREST header',()=>{
 const sql=read('docker/three-tier/sql/catalog/002_business_rls.sql');const gateway=read('docker/three-tier/gateway/server.mjs');
 assert.match(sql,/FORCE ROW LEVEL SECURITY/);assert.match(sql,/AS RESTRICTIVE TO web_anon USING/);assert.match(sql,/WITH CHECK/);assert.match(sql,/current_setting\(''request.headers'',true\)/);assert.match(gateway,/headers\["x-gp-tenant"\] = storeId/);
 assert.match(read('docker/three-tier/sql/catalog/verify-rls.sql'),/SET LOCAL ROLE web_anon/);
});
test('database administration is opt-in and bound to localhost',()=>{
 const compose=read('docker/three-tier/compose.db-admin.yaml');assert.match(compose,/profiles: \[db-admin\]/);assert.match(compose,/127\.0\.0\.1:5055:80/);assert.match(compose,/GP_DB_ADMIN_PASSWORD:\?/);
});
