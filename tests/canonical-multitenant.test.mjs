import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { selectBackend, assertApplicationBackend } from '../packages/supabase-shared/src/backend-provider.mjs';
import { supabaseWireUrl } from '../packages/supabase-shared/src/server-transport.mjs';
import { canonicalRoute, TARGETS, READ_TABLES, WRITE_TABLES } from '../docker/three-tier/canonical/contract.mjs';
import { createCanonicalGateway, canonicalJwt } from '../docker/three-tier/canonical/gateway.mjs';
import { catalogSql,dataSql,smokeSql } from '../docker/three-tier/canonical/sql.mjs';
import { businessSql } from '../docker/three-tier/canonical/business.mjs';
import { ensureCanonicalSecrets } from '../scripts/three-tier-canonical.mjs';
const key='a'.repeat(64),jwt='b'.repeat(64),store='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const row=(tier='regular',slot='shared')=>({store_id:store,status:'ACTIVE',tier,slot});
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const cases=[['regular','shared','shared','public'],['pro','pro_a','shared','pro_a'],['pro','pro_b','shared','pro_b'],['enterprise','enterprise_a','enterprise_a','public'],['enterprise','enterprise_b','enterprise_b','public']];
function response(value,status=200){return new Response(JSON.stringify(value),{status});}
async function withGateway(fetcher,fn){const server=createCanonicalGateway({key,jwtSecret:jwt,identityKey:'c'.repeat(64),identitySecret:'d'.repeat(64),fetcher});server.listen(0,'127.0.0.1');await once(server,'listening');try{await fn(`http://127.0.0.1:${server.address().port}`);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}}
const auth={'x-greenplus-canonical-key':key};
const claims=token=>JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
test('single Docker flag selects the app backend and prevents Supabase transport fallback',()=>{
 assert.equal(selectBackend({}),'supabase-online');assert.equal(selectBackend({GREENPLUS_DOCKER:'false'}),'supabase-online');
 assert.equal(selectBackend({GREENPLUS_DOCKER:'true'}),'docker-multitenant');
 assert.equal(selectBackend({GreenPlus_Docker:'true'}),'docker-multitenant');
 assert.throws(()=>selectBackend({GREENPLUS_DOCKER:'yes'}),/exactly true or false/);
 assert.throws(()=>selectBackend({GREENPLUS_DOCKER:'true',GREENPLUS_BACKEND:'supabase-online'}),/conflicts/);
 assert.throws(()=>selectBackend({GREENPLUS_DOCKER:'true',GreenPlus_Docker:'false'}),/conflicts with legacy/);
 assert.throws(()=>selectBackend({GREENPLUS_BACKEND:'supabase-local'}),/retired as a mode selector/);
 assert.equal(assertApplicationBackend({GREENPLUS_DOCKER:'true',GREENPLUS_CANONICAL_IDENTITY_KEY:key,GREENPLUS_CANONICAL_GATEWAY_KEY:jwt,GREENPLUS_STORAGE_HTTP_KEY:'c'.repeat(64),AUTH_HANDOFF_SECRET:'d'.repeat(64)}),'docker-multitenant');
 assert.throws(()=>supabaseWireUrl('https://cloud.example/rest/v1/products',{GREENPLUS_DOCKER:'true'}),/Supabase Online data access is disabled/);
});
test('canonical catalog resolves all five fixed targets, rejects untrusted, inactive and mismatched slots',()=>{
 for(const [tier,slot,db,schema] of cases){const route=canonicalRoute(row(tier,slot),store);assert.equal(route.databaseKey,db);assert.equal(route.schema,schema);assert.equal(route.url,`http://${TARGETS[db].rest}:3000/`);}
 for(const record of [{...row(),status:'SUSPENDED'},{...row(),store_id:other},row('enterprise','shared'),row('pro','pro_'+other.replaceAll('-','')),row('regular','../../etc')])assert.throws(()=>canonicalRoute(record,store));
});
test('canonical JWT pins role/store/database/schema/audience/expiry and is signed with a separate key',()=>{
 const route=canonicalRoute(row('pro','pro_a'),store);const token=canonicalJwt(route,true,jwt,1000),[h,p,sig]=token.split('.');assert.equal(createHmac('sha256',jwt).update(h+'.'+p).digest('base64url'),sig);assert.deepEqual(claims(token),{role:'greenplus_canonical_write',aud:'greenplus-canonical',iat:1000,exp:1030,store_id:store,schema:'pro_a',database_key:'shared'});assert.throws(()=>createCanonicalGateway({key,jwtSecret:key}),/independent/);
});
for(const [tier,slot,db,schema] of cases)test(`gateway read/write route stays on canonical ${db}/${schema}`,async()=>{
 const calls=[];const fetcher=async(input,init)=>{const url=new URL(input);calls.push({url,init});if(url.hostname==='canonical-catalog-rest')return response([row(tier,slot)]);const headers=new Headers(init.headers);const token=claims(headers.get('authorization').slice(7));assert.equal(token.store_id,store);assert.equal(token.database_key,db);assert.equal(token.schema,schema);assert.equal(headers.get('accept-profile'),schema);assert.equal(url.hostname,TARGETS[db].rest);if(url.pathname==='/stores')return response([{store_id:store,status:'active'}]);if(init.method==='POST'){assert.equal(token.role,'greenplus_canonical_write');assert.deepEqual(JSON.parse(init.body),{name:'Test',store_id:store});return response([{store_id:store,category_id:other,name:'Test'}]);}assert.equal(token.role,'greenplus_canonical_read');assert.equal(url.searchParams.get('store_id'),`eq.${store}`);return response([{store_id:store,name:'Test'}]);};
 await withGateway(fetcher,async base=>{const endpoint=base+`/v1/tenants/${store}/categories`;let r=await fetch(endpoint,{headers:auth});assert.equal(r.status,200);assert.equal((await r.json())[0].store_id,store);r=await fetch(endpoint,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({name:'Test'})});assert.equal(r.status,201);assert.equal((await r.json()).store_id,store);});assert.equal(calls.length,6);
});
test('gateway denies anonymous, query injection, cross-store write, unsupported writes and RPC calls without contacting upstream',async()=>{
 let count=0;await withGateway(async()=>{count++;throw Error('unexpected upstream');},async base=>{const p=base+`/v1/tenants/${store}/categories`;const result=await fetch(p);assert.equal(result.status,401);assert.equal((await fetch(p+'?store_id=eq.'+other,{headers:auth})).status,400);assert.equal((await fetch(p,{method:'POST',headers:auth,body:JSON.stringify({name:'bad',store_id:other})})).status,400);assert.equal((await fetch(base+`/v1/tenants/${store}/orders`,{method:'POST',headers:auth,body:'{}'})).status,405);assert.equal((await fetch(base+`/v1/tenants/${store}/rpc/checkout_cart`,{headers:auth})).status,404);});assert.equal(count,0);
});
test('gateway fails closed on missing catalog, wrong store or cross-tenant rows; no online/legacy fallback',async()=>{
 for(const fault of ['missing','store','rows','offline']){let calls=0;await withGateway(async(input)=>{calls++;const u=new URL(input);assert.ok(u.hostname.startsWith('canonical-'));if(u.hostname==='canonical-catalog-rest'){if(fault==='offline')throw Error('unavailable');return response(fault==='missing'?[]:[row()]);}if(u.pathname==='/stores')return response([{store_id:fault==='store'?other:store,status:'active'}]);return response([{store_id:other}]);},async base=>{const r=await fetch(base+`/v1/tenants/${store}/categories`,{headers:auth});assert.equal(r.status,fault==='missing'?404:503);});assert.ok(calls<=3);}
});
test('public client catalog uses signed read-only canonical RPCs and enforces tenant scope',async()=>{
 const identityKey='c'.repeat(64),identitySecret='d'.repeat(64),calls=[];
 const fetcher=async(input,init={})=>{const u=new URL(input),headers=new Headers(init.headers);calls.push({u,headers,body:init.body});
  if(u.hostname==='canonical-catalog-rest')return response([row()]);
  assert.equal(u.hostname,'canonical-shared-rest');assert.equal(u.pathname,'/rpc/gp_canonical_catalog_products');
  const claims=JSON.parse(Buffer.from(headers.get('authorization').split('.')[1],'base64url').toString());
  assert.deepEqual(claims,{role:'greenplus_canonical_read',aud:'greenplus-canonical',iat:claims.iat,exp:claims.iat+30,store_id:store,schema:'public',database_key:'shared'});
  assert.equal(headers.get('accept-profile'),'public');assert.equal(headers.get('content-profile'),'public');
  assert.deepEqual(JSON.parse(init.body),{p_keyword:'apple',p_category_id:null,p_certification:null,p_min_price:null,p_max_price:20,p_sort:'newest',p_page:1,p_limit:10});
  return response({page:1,limit:10,total:1,items:[{productId:other,name:'Apple'}]});
 };
 await withGateway(fetcher,async base=>{
  const result=await fetch(base+`/v1/public/tenants/${store}/catalog/products?keyword=apple&maxPrice=20&page=1&limit=10`,{headers:{'x-greenplus-identity-key':identityKey}});
  assert.equal(result.status,200);assert.equal((await result.json()).items[0].name,'Apple');
  const invalid=await fetch(base+`/v1/public/tenants/${store}/catalog/products?sort=unsafe`,{headers:{'x-greenplus-identity-key':identityKey}});
  assert.equal(invalid.status,400);
 });
 assert.equal(calls.length,3);
});
test('readiness probes actual signed and anonymous wire contracts on five scopes; failed scope blocks readiness',async()=>{
 let calls=[];for(const fail of [false,true]){calls=[];await withGateway(async(input,init)=>{const u=new URL(input),h=new Headers(init.headers);calls.push({u,h});if(u.hostname==='canonical-catalog-rest')return response([]);if(!h.has('authorization'))return response({error:'denied'},403);if(fail&&h.get('accept-profile')==='pro_b')return response({},503);return response([]);},async base=>{const r=await fetch(base+'/ready',{headers:auth});assert.equal(r.status,fail?503:200);if(!fail)assert.equal((await r.json()).scopes,5);});if(!fail)assert.equal(calls.length,11);}
});
test('SQL provisions only non-bypass RLS roles, fixed schemas, table allowlists and rollback fixtures',()=>{
 assert.equal(READ_TABLES.length,21);assert.deepEqual(WRITE_TABLES,['products','categories']);assert.match(catalogSql(),/CREATE UNIQUE INDEX.*canonical_exclusive_slot/);assert.match(catalogSql(),/GRANT SELECT ON canonical_catalog.tenant_registry/);
 for(const [db,target] of Object.entries(TARGETS)){const sql=dataSql(db);assert.match(sql,/NOBYPASSRLS/);assert.match(sql,/AS RESTRICTIVE FOR ALL/);assert.match(sql,/request.jwt.claims/);assert.match(sql,/REVOKE EXECUTE ON ALL FUNCTIONS/);assert.doesNotMatch(sql,/GRANT.*service_role/);for(const schema of target.schemas){assert.ok(sql.includes(`'${schema}'`));assert.ok(sql.includes(`'${db}'`));const smoke=smokeSql(db,schema,Array.from({length:8},()=>randomUUID()));assert.match(smoke,/Cross-store category allowed/);assert.match(smoke,/ROLLBACK;$/);}}
 assert.throws(()=>dataSql('other'));assert.throws(()=>smokeSql('shared','bad',[]));
 const catalog=businessSql('shared','public');assert.match(catalog,/gp_canonical_catalog_products/);
 assert.match(catalog,/gp_canonical_catalog_product/);assert.match(catalog,/GRANT EXECUTE ON FUNCTION .* TO greenplus_canonical_read/);
 assert.match(catalog,/p\.store_id=\(c->>'store_id'\)::uuid/);
});
test('canonical services use only new gateway port, and secrets are generated once without overwriting legacy keys',()=>{
 const compose=read('docker/three-tier/compose.canonical.yaml');assert.equal((compose.match(/^\s*ports:/gm)||[]).length,1);assert.match(compose,/127\.0\.0\.1:4200:4200/);assert.doesNotMatch(compose,/SUPABASE_SERVICE_ROLE_KEY|NEXT_PUBLIC_SUPABASE_URL/);assert.match(read('docker/three-tier/compose.yaml'),/canonical-plane:\n\s+internal: true/);const dir=mkdtempSync(join(tmpdir(),'gp-canonical-'));try{const path=join(dir,'.env');const first=ensureCanonicalSecrets(path,true);const file=readFileSync(path,'utf8');assert.deepEqual(ensureCanonicalSecrets(path,true),first);assert.equal(readFileSync(path,'utf8'),file);assert.equal(new Set(Object.values(first)).size,3);}finally{rmSync(dir,{recursive:true,force:true});}
});
