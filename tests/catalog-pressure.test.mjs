import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalogPressure } from '../docker/three-tier/canonical/catalog-pressure.mjs';
import { createCanonicalGateway } from '../docker/three-tier/canonical/gateway.mjs';
import { resolveBridgeUpstream } from '../scripts/canonical-remote-bridge.mjs';
import { databaseSnapshots,databaseMetricSql } from '../scripts/control-plane-operator.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
test('per-tenant quota keeps independent buckets even on shared DB; resets window',()=>{
 let now=1000;
 const p=createCatalogPressure({rpm:2,now:()=>now});
 const one=p.admit(A,'shared');now+=12;one.finish(200);
 p.admit(A,'shared').finish(503);
 assert.equal(p.admit(A,'shared').allowed,false);
 assert.equal(p.admit(B,'shared').allowed,true);
 const a=p.snapshot().tenants.find(t=>t.storeId===A);
 assert.deepEqual([a.accepted,a.rejected,a.failures,a.pressureWarning,a.p95Ms],[2,1,1,true,12]);
 now+=60_000;
 assert.equal(p.admit(A,'shared').allowed,true);
 assert.equal(p.snapshot().tenants.find(t=>t.storeId===B).windowActive,false);
});
test('disabled policy permits reads, bounded state, malformed RPM rejected',()=>{
 const p=createCatalogPressure({rpm:0,capacity:1});
 for(let i=0;i<12;i++)assert.equal(p.admit(A,'shared').allowed,true);
 assert.equal(p.admit(B,'shared').allowed,true);assert.equal(p.snapshot().tenants.length,1);
 assert.throws(()=>createCatalogPressure({rpm:-1}));assert.throws(()=>createCatalogPressure({rpm:1.5}));
 const q=createCatalogPressure({rpm:4,capacity:1});
 q.admit(A,'shared');assert.equal(q.admit(B,'shared').allowed,false);
});
test('actual local HTTP gateway admits B while A hits quota; private metrics denied without key',async()=>{
 let rpcs=0;
 const key='a'.repeat(64),identityKey='b'.repeat(64);
 const gateway=createCanonicalGateway({key,identityKey,jwtSecret:'c'.repeat(64),identitySecret:'d'.repeat(64),catalogRpm:1,fetcher:async u=>{
   const url=new URL(u);
   if(url.hostname==='canonical-catalog-rest'){
     const id=url.searchParams.get('store_id')?.slice(3);
     return Response.json([A,B].includes(id)?[{store_id:id,tier:'regular',slot:'shared',status:'ACTIVE'}]:[]);
   }
   assert.match(url.pathname,/gp_canonical_catalog_products/);rpcs++;return Response.json([]);
 }});
 await new Promise(r=>gateway.listen(0,'127.0.0.1',r));
 try{
   const origin='http://127.0.0.1:'+gateway.address().port;
   const call=(id,secret=identityKey)=>fetch(origin+'/v1/public/tenants/'+id+'/catalog/products?limit=1',{headers:{'x-greenplus-identity-key':secret}});
   assert.equal((await call(A,'x')).status,401);
   assert.equal((await call(A)).status,200);
   const denied=await call(A);assert.equal(denied.status,429);assert.ok(Number(denied.headers.get('retry-after'))>0);
   assert.equal((await call(B)).status,200);assert.equal(rpcs,2);
   assert.equal((await fetch(origin+'/internal/catalog-pressure')).status,401);
   const result=await (await fetch(origin+'/internal/catalog-pressure',{headers:{'x-greenplus-canonical-key':key}})).json();
   assert.equal(result.tenants.find(x=>x.storeId===A).rejected,1);
   assert.equal(resolveBridgeUpstream('/gateway/internal/catalog-pressure','GET'),null);
 }finally{gateway.closeAllConnections();await new Promise(r=>gateway.close(r));}
});
test('DB snapshots deduplicate fixed shared DB and use read-only bounded SQL',async()=>{
 let queries=0;
 const rows=[A,B].map(store_id=>({store_id,tier:'regular',slot:'shared',status:'ACTIVE'}));
 const out=await databaseSnapshots(rows,async (cmd,args)=>{
   assert.equal(cmd,'docker');
   if(args[0]==='inspect'){
     const service=args.at(-1).replace(/^greenplus-three-tier-/,'').replace(/-1$/,'');
     return {stdout:JSON.stringify({'com.docker.compose.project':'greenplus-three-tier','com.docker.compose.service':service})+' true'};
   }
   queries++;
   assert.ok(args.some(x=>x.includes('default_transaction_read_only=on')));
   assert.equal(args.at(-1),databaseMetricSql);
   return {stdout:JSON.stringify({connections:3,blocksHit:100})};
 });
 assert.equal(queries,4);assert.equal(out.length,4);assert.equal(out.filter(x=>x.database==='greenplus_full_shared').length,1);
});
