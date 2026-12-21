import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {dynamicTarget,canonicalRoute} from '../docker/three-tier/canonical/contract.mjs';
import {dynamicMigrationPlan} from '../scripts/three-tier-full-schema.mjs';
import {dynamicMigrationSql} from '../scripts/three-tier-canonical-dynamic.mjs';
import {identitySql,identityRequest,identityJwt,canonicalActor} from '../docker/three-tier/canonical/identity.mjs';
import {eventCursor,validateEvents,realtimeSql} from '../docker/three-tier/canonical/realtime.mjs';
import {createCanonicalGateway} from '../docker/three-tier/canonical/gateway.mjs';
import {createCanonicalAdminClient,createCanonicalIdentityFetch} from '../packages/supabase-shared/src/canonical-client.mjs';
import {createStorageGateway,mediaPath,uploadToken} from '../services/storage-gateway/server.mjs';
import {createDockerStorage,storageFor} from '../packages/supabase-shared/src/storage-provider.mjs';
import {backupTargets,portabilityPlan,verifySnapshot} from '../scripts/three-tier-canonical-backup.mjs';
const store='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',user='00000000-0000-4000-8000-000000000003',role='00000000-0000-4000-8000-000000000004',token='gpc1.payload.sig';
const key='a'.repeat(64),jwt='b'.repeat(64),identityKey='c'.repeat(64),identitySecret='d'.repeat(64),env={GREENPLUS_DOCKER:'true',GREENPLUS_CANONICAL_IDENTITY_KEY:identityKey};
const response=(v,status=200)=>new Response(JSON.stringify(v),{status});
async function serve(server,fn){server.listen(0,'127.0.0.1');await once(server,'listening');try{await fn(`http://127.0.0.1:${server.address().port}`);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}}
test('dynamic target names deterministic and store-bound; Enterprise own PG17 database, Pro own schema',()=>{for(const tier of ['pro','enterprise']){const a=dynamicTarget(store,tier),b=dynamicTarget(other,tier);assert.notEqual(a.rest,b.rest);assert.equal(canonicalRoute({store_id:store,tier,slot:a.slot,status:'ACTIVE'},store).url,`http://${a.rest}:3000/`);assert.throws(()=>canonicalRoute({store_id:store,tier,slot:b.slot,status:'ACTIVE'},store));assert.throws(()=>canonicalRoute({store_id:store,tier,slot:a.slot,status:'PROVISIONED'},store));assert.equal(a.schema,tier==='pro'?a.slot:'public');assert.equal(a.db,tier==='pro'?'greenplus_full_shared':'greenplus_tenant');}assert.throws(()=>dynamicTarget('bad','pro'));});
test('dynamic migration plan uses exact immutable checksums, schema-specific ledger and guard',()=>{const p=dynamicTarget(store,'pro'),plan=dynamicMigrationPlan(p.schema);assert.equal(plan.length,34);assert.equal(new Set(plan.map(x=>x.sha256)).size,34);const sql=dynamicMigrationSql(p,plan);assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/dynamic_schema_migrations/);assert.match(sql,/Scope already has data\/history/);assert.ok(sql.includes(p.schema));assert.match(sql,/COMMIT;$/);assert.equal(dynamicMigrationPlan('gp_control').length,34);assert.throws(()=>dynamicMigrationSql({schema:'bad'},[]));});
test('identity PostgREST role grants only approved tables, columns and RPCs',()=>{const sql=identitySql();assert.match(sql,/NOBYPASSRLS/);assert.match(sql,/GRANT EXECUTE ON FUNCTION gp_control.gp_use_totp/);assert.doesNotMatch(sql,/GRANT SELECT ON gp_control.orders/);assert.doesNotMatch(sql,/GRANT UPDATE\(role_id/);assert.equal(identityRequest('/v1/identity/rest/v1/users','PATCH').name,'users');for(const [p,m] of [['orders','GET'],['users','DELETE'],['platform_admins','POST'],['rpc/checkout_cart','POST']])assert.throws(()=>identityRequest('/v1/identity/rest/v1/'+p,m));assert.equal(JSON.parse(Buffer.from(identityJwt(identitySecret,1000).split('.')[1],'base64url')).exp,1030);});
function lookupFixtures({roleName='manager',portal='admin',expired=false,revoked=false,member=true,permission='products.read',platform=false}={}){return async(name,params)=>{switch(name){case'gp_sessions':assert.equal(params.token_hash,'eq.'+createHash('sha256').update(token).digest('hex'));return [{user_id:user,portal,expires_at:new Date(Date.now()+(expired?-5000:60000)).toISOString(),revoked_at:revoked?'2026-01-01':null}];case'users':return [{user_id:user,status:'active',role_id:role,roles:{role_name:roleName}}];case'stores':return [{store_id:store,status:'active'}];case'store_members':return member?[{store_id:store,user_id:user,role_id:role,status:'active'}]:[];case'role_permissions':return [{permissions:{key:permission}}];case'platform_admins':return platform?[{user_id:user}]:[];default:throw Error('Unexpected lookup');}};}
test('identity actor checks opaque session hash, expiry, revocation, store membership and grant',async()=>{const base={token,portal:'admin',storeId:store,permission:'products.read'};assert.equal((await canonicalActor({...base,lookup:lookupFixtures()})).userId,user);for(const opts of [{expired:true},{revoked:true},{member:false},{permission:'products.update'},{roleName:'admin'}])await assert.rejects(canonicalActor({...base,lookup:lookupFixtures(opts)}));await assert.rejects(canonicalActor({...base,storeId:other,lookup:lookupFixtures()}));assert.equal((await canonicalActor({...base,lookup:lookupFixtures({roleName:'admin',platform:true})})).platform,true);});
test('Client portal does not inherit admin platform authority',async()=>{const a=await canonicalActor({token,portal:'client',storeId:store,permission:'customer.checkout',lookup:lookupFixtures({roleName:'admin',portal:'client'})});assert.equal(a.platform,false);await assert.rejects(canonicalActor({token,portal:'client',storeId:store,permission:'products.update',lookup:lookupFixtures({roleName:'admin',portal:'client'})}));});
test('identity gateway strips operator auth, signs private control-plane role, denies raw business paths',async()=>{const calls=[];await serve(createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher:async(url,init)=>{calls.push({url:String(url),init});assert.ok(String(url).startsWith('http://canonical-identity-rest:3000/'));const claims=JSON.parse(Buffer.from(init.headers.Authorization.split(' ')[1].split('.')[1],'base64url'));assert.equal(claims.role,'greenplus_identity_service');return response([]);}}),async base=>{const headers={'x-greenplus-identity-key':identityKey};assert.equal((await fetch(base+'/v1/identity/rest/v1/users',{headers})).status,200);assert.equal((await fetch(base+'/v1/identity/rest/v1/orders',{headers})).status,405);assert.equal((await fetch(base+'/v1/identity/rest/v1/users',{headers:{'x-greenplus-canonical-key':key}})).status,401);});assert.equal(calls.length,1);});
test('Admin application pilot authorizes session before resolving tenant; mismatched permission denied',async()=>{let allowed=true,dataCalls=0;const fetcher=async(input,init)=>{const u=new URL(input);if(u.hostname==='canonical-identity-rest')return response(await lookupFixtures({permission:allowed?'categories.read':'products.read'})(u.pathname.slice(1),Object.fromEntries(u.searchParams)));dataCalls++;if(u.hostname==='canonical-catalog-rest')return response([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);if(u.pathname==='/stores')return response([{store_id:store,status:'active'}]);return response([{store_id:store,category_id:other,name:'A'}]);};await serve(createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher}),async base=>{const headers={'x-greenplus-identity-key':identityKey,'x-greenplus-session':token,'x-greenplus-portal':'admin'};const path=base+`/v1/app/tenants/${store}/categories`;assert.equal((await fetch(path,{headers})).status,200);assert.equal(dataCalls,3);allowed=false;assert.equal((await fetch(path,{headers})).status,403);assert.equal(dataCalls,3);assert.equal((await fetch(path,{headers:{...headers,'x-greenplus-portal':'client'}})).status,403);assert.equal((await fetch(base+`/v1/app/tenants/${store}/orders`,{headers})).status,403);});});
test('server canonical clients enforce provider and never forward Supabase credentials',async()=>{const fetcher=async(u,init)=>{assert.equal(String(u),'http://127.0.0.1:4200/v1/identity/rest/v1/users?limit=0');assert.equal(init.headers.get('x-greenplus-identity-key'),identityKey);assert.equal(init.headers.get('authorization'),null);assert.equal(init.headers.get('apikey'),null);assert.equal(init.redirect,'error');return response([]);};const f=createCanonicalIdentityFetch(env,fetcher);assert.equal((await f('http://127.0.0.1:4200/rest/v1/users?limit=0',{headers:{authorization:'Bearer cloud-secret',apikey:'cloud'}})).status,200);assert.throws(()=>f('https://cloud.example/rest/v1/users'));assert.throws(()=>createCanonicalIdentityFetch({}));const c=createCanonicalAdminClient({session:token,storeId:store,env,fetcher:async(u,init)=>{assert.ok(String(u).includes(`/v1/app/tenants/${store}/products`));assert.equal(init.headers['x-greenplus-session'],token);return response([]);}});assert.deepEqual(await c('products'),[]);await assert.rejects(c('orders'));});
test('Realtime outbox uses safe xid8 horizon and checks cursor bounds and tenant ownership',()=>{const sql=realtimeSql('shared','public');assert.match(sql,/AFTER INSERT OR UPDATE OR DELETE/);assert.match(sql,/pg_snapshot_xmin\(pg_current_snapshot\(\)\)/);assert.match(sql,/SECURITY DEFINER SET search_path = ''/);const c=eventCursor(new URLSearchParams('after_tx=9007199254740994&after_id=3&limit=2'));assert.equal(c.p_after_tx,'9007199254740994');for(const x of ['after_tx=-1','after_tx=18446744073709551616','limit=0','limit=201','after_id=1&after_id=2','store_id=x'])assert.throws(()=>eventCursor(new URLSearchParams(x)));const r={transaction_id:'9007199254740995',event_id:'1',store_id:store,entity:'orders',entity_id:other,operation:'INSERT',occurred_at:'2026-12-10T00:00:00Z',private:'do not leak'};assert.deepEqual(validateEvents([r],store,c).cursor,{after_tx:r.transaction_id,after_id:r.event_id});assert.equal(validateEvents([r],store,c).items[0].private,undefined);assert.throws(()=>validateEvents([{...r,store_id:other}],store,c));assert.throws(()=>validateEvents([r,r],store,c));});
test('Storage rejects traversal, unsigned upload and private public read; real HTTP mock S3 roundtrip',async()=>{assert.throws(()=>mediaPath('Product-Image','../bad'));assert.throws(()=>mediaPath('private-files','a//b'));const objects=new Map(),buckets=new Set();const s3=async(url,init)=>{assert.match(init.headers.Authorization,/AWS4-HMAC-SHA256/);const p=new URL(url).pathname;if(p==='/'&&init.method==='GET')return new Response('list');if(p.split('/').length===2){if(init.method==='HEAD')return new Response(null,{status:buckets.has(p)?200:404});buckets.add(p);return new Response(null,{status:200});}if(init.method==='PUT'){if(objects.has(p))return new Response(null,{status:412});objects.set(p,{body:Buffer.from(init.body),type:init.headers['Content-Type']});return new Response(null,{status:200});}const o=objects.get(p);return o?new Response(init.method==='HEAD'?null:o.body,{headers:{'Content-Type':o.type}}):new Response(null,{status:404});};const bytes=Buffer.from('89504e470d0a1a0a0000','hex'),headers={'x-greenplus-storage-key':identityKey,'content-type':'image/png'};await serve(createStorageGateway({access:key,secret:jwt,key:identityKey,fetcher:s3}),async base=>{const p='/v1/objects/Product-Image/test.png';assert.equal((await fetch(base+p,{method:'PUT',body:bytes})).status,401);assert.equal((await fetch(base+p,{method:'PUT',headers,body:'bad'})).status,415);assert.equal((await fetch(base+p,{method:'PUT',headers,body:bytes})).status,201);assert.equal((await fetch(base+p,{method:'PUT',headers,body:bytes})).status,409);const r=await fetch(base+'/v1/public/Product-Image/test.png');assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);assert.equal((await fetch(base+'/v1/public/private-files/secret')).status,403);const sign=uploadToken(identityKey,'Product-Image','browser.png');const upload=base+'/v1/signed/Product-Image/browser.png?token='+sign;assert.equal((await fetch(upload,{method:'PUT',headers:{origin:'https://untrusted.example','content-type':'image/png'},body:bytes})).status,403);assert.equal((await fetch(upload,{method:'PUT',headers:{origin:'http://localhost:3000','content-type':'image/png'},body:bytes})).status,201);});});
test('Storage provider preserves online object, Docker URL and signed upload only through local gateway',async()=>{const cloud={storage:{from(){}}};assert.equal(storageFor(cloud,{}),cloud.storage);const s=createDockerStorage({...env,GREENPLUS_STORAGE_HTTP_KEY:identityKey},async(u,init)=>{assert.ok(String(u).startsWith('http://127.0.0.1:8340/'));assert.equal(init.headers['x-greenplus-storage-key'],identityKey);return response(String(u).includes('/sign/')?{token:'a.b'}:{path:'x.png'});});const b=s.from('Product-Image');assert.equal((await b.upload('x.png',new Blob(['abc'],{type:'image/png'}))).error,null);assert.equal(b.getPublicUrl('x.png').data.publicUrl,'http://localhost:8340/v1/public/Product-Image/x.png');assert.ok((await b.createSignedUploadUrl('x.png')).data.signedUrl.includes('/v1/signed/'));assert.notEqual((await b.upload('x.png',new Blob(['abc']),{upsert:true})).error,null);});
test('backup inventory includes dynamic Enterprise, validates exact archive set and detects tampering',async()=>{const p=dynamicTarget(store,'enterprise'),registry=[{store_id:store,tier:'enterprise',slot:p.slot,status:'ACTIVE'}],targets=backupTargets(registry);assert.equal(targets.length,5);assert.ok(portabilityPlan().tableInventory.length>=54);assert.throws(()=>backupTargets([{...registry[0],slot:'bad'}]));const dir=mkdtempSync(join(tmpdir(),'gp-backup-'));try{const archives=targets.map(t=>{const bytes=Buffer.from(t.id),file=t.id+'.dump';writeFileSync(join(dir,file),bytes);return {id:t.id,db:t.db,major:t.major,file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),tables:[]};});writeFileSync(join(dir,'manifest.json'),JSON.stringify({format:1,complete:true,registry,roles:[],archives}));assert.equal((await verifySnapshot(dir)).archives.length,5);writeFileSync(join(dir,archives[0].file),'tamper');await assert.rejects(verifySnapshot(dir),/checksum mismatch/);}finally{rmSync(dir,{recursive:true,force:true});}});

test('checkout pilot obtains owned saved address, computes fee server-side, signs user and tenant, never accepts supplied fee',async()=>{let orderCalls=0;const addressId=other;const fetcher=async(input,init)=>{const u=new URL(input);if(u.hostname==='routing.fixture')return response({code:'Ok',routes:[{distance:0}]});if(u.hostname==='canonical-identity-rest'){const name=u.pathname.slice(1);if(name==='gp_customer_addresses'){assert.equal(u.searchParams.get('user_id'),'eq.'+user);return response([{id:addressId,user_id:user,address:'Test delivery address',latitude:10,longitude:106}]);}return response(await lookupFixtures({roleName:'customer',portal:'client'})(name,Object.fromEntries(u.searchParams)));}if(u.hostname==='canonical-catalog-rest')return response([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);const claims=JSON.parse(Buffer.from(init.headers.Authorization.split(' ')[1].split('.')[1],'base64url'));assert.equal(claims.role,'greenplus_canonical_rpc');assert.equal(claims.store_id,store);assert.equal(claims.user_id,user);assert.equal(claims.portal,'client');if(u.pathname==='/rpc/gp_canonical_shipping')return response({latitude:10,longitude:106,config:null});assert.equal(u.pathname,'/rpc/gp_canonical_routed_checkout');const request=JSON.parse(init.body).p_request;if(!request.route)return response({route_required:true});orderCalls++;assert.equal(request.route.meters,0);assert.equal(request.fee,undefined);assert.equal(request.address,'Test delivery address');return response({order_id:other,status:'pending'});};await serve(createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher,routingEndpoint:'https://routing.fixture'}),async base=>{const headers={'x-greenplus-identity-key':identityKey,'x-greenplus-session':token,'x-greenplus-portal':'client','Content-Type':'application/json'},url=base+`/v1/app/tenants/${store}/actions/checkout`,payload={addressId,idempotencyKey:'test-1234'};assert.equal((await fetch(url,{method:'POST',headers,body:JSON.stringify({...payload,deliveryFee:0})})).status,400);assert.equal(orderCalls,0);assert.equal((await fetch(url,{method:'POST',headers,body:JSON.stringify(payload)})).status,200);assert.equal(orderCalls,1);});});
test('shipper business pilot denies admin writes and pins assigned order to scoped wrapper',async()=>{let roleName='admin',calls=0;const capturedAt=new Date().toISOString();const fetcher=async(input,init)=>{const u=new URL(input);if(u.hostname==='canonical-identity-rest')return response(await lookupFixtures({roleName,portal:'shipper',platform:true,permission:'deliveries.view_assigned'})(u.pathname.slice(1),Object.fromEntries(u.searchParams)));if(u.hostname==='canonical-catalog-rest')return response([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);calls++;assert.equal(u.pathname,'/rpc/gp_canonical_publish_position');assert.deepEqual(JSON.parse(init.body),{p_order:other,p_lat:10,p_lon:106,p_accuracy:12,p_captured_at:capturedAt,p_stop:false});return response({accepted:true});};await serve(createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher}),async base=>{const headers={'x-greenplus-identity-key':identityKey,'x-greenplus-session':token,'x-greenplus-portal':'shipper','Content-Type':'application/json'},url=base+`/v1/app/tenants/${store}/actions/delivery-publish`,body=JSON.stringify({orderId:other,latitude:10,longitude:106,accuracy:12,capturedAt});assert.equal((await fetch(url,{method:'POST',headers,body})).status,403);assert.equal(calls,0);roleName='shipper';assert.equal((await fetch(url,{method:'POST',headers,body})).status,200);assert.equal(calls,1);});});
test('transaction wrappers derive actor from signed claims and deny direct raw RPCs',async()=>{const {businessSql,businessPayload}=await import('../docker/three-tier/canonical/business.mjs');const sql=businessSql('shared','pro_a');assert.match(sql,/checkout_cart_with_coordinates\(\(c->>'user_id'\)::uuid,\(c->>'store_id'\)::uuid/);assert.match(sql,/order_id=p_order AND store_id=\(c->>'store_id'\)::uuid/);assert.doesNotMatch(sql,/GRANT EXECUTE ON FUNCTION.*\.checkout_cart_with_coordinates/);assert.throws(()=>businessPayload('checkout',{addressId:other,idempotencyKey:'valid-key',userId:user}));assert.throws(()=>businessPayload('delivery-publish',{orderId:other,latitude:Infinity,longitude:0}));});
test('Shipper delivery actions validate transitions and remain bound to the assigned user and tenant',async()=>{
 const {businessSql,businessPayload}=await import('../docker/three-tier/canonical/business.mjs');
 const sql=businessSql('shared','public');
 assert.match(sql,/d\.employee_id=\(c->>'user_id'\)::uuid/);
 assert.match(sql,/d\.store_id=\(c->>'store_id'\)::uuid/);
 assert.match(sql,/gp_canonical_delivery_status\(p_order uuid,p_current text,p_next text\)/);
 assert.deepEqual(businessPayload('shipper-deliveries',{}),{});
 assert.deepEqual(businessPayload('delivery-status',{orderId:other,currentStatus:'assigned',status:'picked_up'}),{p_order:other,p_current:'assigned',p_next:'picked_up'});
 assert.throws(()=>businessPayload('delivery-status',{orderId:other,currentStatus:'assigned',status:'delivered'}));
 let rpcCalls=0;
 const fetcher=async(input,init)=>{
  const u=new URL(input);
  if(u.hostname==='canonical-identity-rest')return response(await lookupFixtures({roleName:'shipper',portal:'shipper',permission:'deliveries.view_assigned'})(u.pathname.slice(1),Object.fromEntries(u.searchParams)));
  if(u.hostname==='canonical-catalog-rest')return response([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);
  const claims=JSON.parse(Buffer.from(init.headers.Authorization.split('.')[1],'base64url'));
  assert.equal(claims.user_id,user);
  assert.equal(claims.store_id,store);
  if(u.pathname==='/rpc/gp_canonical_shipper_deliveries'){rpcCalls++;return response([]);}
  if(u.pathname==='/rpc/gp_canonical_delivery_status'){rpcCalls++;return response({error:'conflict'});}
  throw Error('Unexpected fetch');
 };
 await serve(createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher}),async base=>{
  const headers={'x-greenplus-identity-key':identityKey,'x-greenplus-session':token,'x-greenplus-portal':'shipper','Content-Type':'application/json'};
  const url=base+`/v1/app/tenants/${store}/actions/shipper-deliveries`;
  const listed=await fetch(url,{method:'POST',headers,body:'{}'});
  assert.equal(listed.status,200);
  assert.deepEqual(await listed.json(),[]);
  const changed=await fetch(base+`/v1/app/tenants/${store}/actions/delivery-status`,{method:'POST',headers,body:JSON.stringify({orderId:other,currentStatus:'assigned',status:'picked_up'})});
  assert.equal(changed.status,409);
  assert.equal((await changed.json()).code,'DELIVERY_CONFLICT');
 });
 assert.equal(rpcCalls,2);
});
test('Shipper map detail is resolved only through the assigned-shipper tenant RPC',async()=>{
 const {businessSql,businessPayload}=await import('../docker/three-tier/canonical/business.mjs');
 const sql=businessSql('shared','public');
 assert.match(sql,/x\.employee_id=\(c->>'user_id'\)::uuid/);
 assert.match(sql,/x\.store_id=\(c->>'store_id'\)::uuid/);
 assert.match(sql,/coordinateConflict/);
 assert.deepEqual(businessPayload('shipper-delivery-detail',{orderId:other}),{p_order:other});
 assert.throws(()=>businessPayload('shipper-delivery-detail',{orderId:other,storeId:store}));
 let rpcCalls=0,missing=false;
 const fetcher=async(input,init)=>{
  const u=new URL(input);
  if(u.hostname==='canonical-identity-rest')return response(await lookupFixtures({roleName:'shipper',portal:'shipper',permission:'deliveries.view_assigned'})(u.pathname.slice(1),Object.fromEntries(u.searchParams)));
  if(u.hostname==='canonical-catalog-rest')return response([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);
  const claims=JSON.parse(Buffer.from(init.headers.Authorization.split('.')[1],'base64url'));
  assert.equal(claims.user_id,user);
  assert.equal(claims.store_id,store);
  assert.equal(u.pathname,'/rpc/gp_canonical_shipper_delivery_detail');
  assert.deepEqual(JSON.parse(init.body),{p_order:other});
  rpcCalls++;
  return response(missing?{error:'not_found'}:{orderId:other,storeId:store,coordinateConflict:false});
 };
 await serve(createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher}),async base=>{
  const headers={'x-greenplus-identity-key':identityKey,'x-greenplus-session':token,'x-greenplus-portal':'shipper','Content-Type':'application/json'};
  const url=base+`/v1/app/tenants/${store}/actions/shipper-delivery-detail`;
  const found=await fetch(url,{method:'POST',headers,body:JSON.stringify({orderId:other})});
  assert.equal(found.status,200);
  missing=true;
  const absent=await fetch(url,{method:'POST',headers,body:JSON.stringify({orderId:other})});
  assert.equal(absent.status,404);
  assert.equal((await absent.json()).code,'DELIVERY_NOT_FOUND');
 });
 assert.equal(rpcCalls,2);
});
test('Admin delivery actions require the matching order permission and keep tenant-scoped RPC inputs',async()=>{
 const {businessSql,businessPayload}=await import('../docker/three-tier/canonical/business.mjs');
 const sql=businessSql('shared','public');
 assert.match(sql,/m\.store_id=\(c->>'store_id'\)::uuid/);
 assert.match(sql,/gp_assign_delivery\(\(c->>'user_id'\)::uuid,\(c->>'store_id'\)::uuid,p_order,p_employee,p_expected,p_status,p_note\)/);
 const migration=readFileSync(new URL('../supabase/migrations/0032_atomic_delivery_assignment.sql',import.meta.url),'utf8');
 assert.match(migration,/m\.store_id=NEW.store_id AND m\.user_id=NEW.employee_id AND m\.status='active'/);
 assert.match(migration,/u\.status='active'[\s\S]+r\.is_shipper IS TRUE/);
 assert.deepEqual(businessPayload('admin-delivery-assign',{orderId:other,employeeId:user,note:'Gate'}),{p_order:other,p_employee:user,p_expected:null,p_status:null,p_note:'Gate'});
 assert.throws(()=>businessPayload('admin-delivery-assign',{orderId:other,employeeId:user,storeId:store}));
 assert.deepEqual(businessPayload('admin-delivery-status',{orderId:other,status:'delivering',employeeId:user}),{p_order:other,p_status:'delivering',p_employee:user,p_note:''});
 assert.throws(()=>businessPayload('admin-delivery-status',{orderId:other,status:'unknown'}));
 let permission='orders.read',calls=0;
 const fetcher=async(input,init)=>{
  const u=new URL(input);
  if(u.hostname==='canonical-identity-rest')return response(await lookupFixtures({roleName:'manager',portal:'admin',permission})(u.pathname.slice(1),Object.fromEntries(u.searchParams)));
  if(u.hostname==='canonical-catalog-rest')return response([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);
  const claims=JSON.parse(Buffer.from(init.headers.Authorization.split('.')[1],'base64url'));
  assert.equal(claims.store_id,store);
  assert.equal(claims.portal,'admin');
  calls++;
  if(u.pathname==='/rpc/gp_canonical_admin_deliveries')return response([]);
  if(u.pathname==='/rpc/gp_canonical_admin_delivery_assign'){
   assert.deepEqual(JSON.parse(init.body),{p_order:other,p_employee:user,p_expected:null,p_status:null,p_note:null});
   return response({code:'23514'},400);
  }
  if(u.pathname==='/rpc/gp_canonical_admin_delivery_status'){
   assert.deepEqual(JSON.parse(init.body),{p_order:other,p_status:'delivering',p_employee:null,p_note:''});
   return response({delivery_id:other,order_id:other,employee_id:user,status:'delivering',orders:{},users:{}});
  }
  throw Error('Unexpected fetch');
 };
 await serve(createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher}),async base=>{
  const headers={'x-greenplus-identity-key':identityKey,'x-greenplus-session':token,'x-greenplus-portal':'admin','Content-Type':'application/json'};
  const listUrl=base+`/v1/app/tenants/${store}/actions/admin-deliveries`;
  assert.equal((await fetch(listUrl,{method:'POST',headers,body:'{}'})).status,200);
  const assignUrl=base+`/v1/app/tenants/${store}/actions/admin-delivery-assign`;
  assert.equal((await fetch(assignUrl,{method:'POST',headers,body:JSON.stringify({orderId:other,employeeId:user})})).status,403);
  assert.equal(calls,1);
  permission='orders.assign';
  const result=await fetch(assignUrl,{method:'POST',headers,body:JSON.stringify({orderId:other,employeeId:user})});
  assert.equal(result.status,409);
  assert.equal((await fetch(assignUrl,{method:'POST',headers,body:JSON.stringify({orderId:other,employeeId:user,status:'picked_up'})})).status,403);
  permission='orders.update_status';
  const statusUrl=base+`/v1/app/tenants/${store}/actions/admin-delivery-status`;
  assert.equal((await fetch(statusUrl,{method:'POST',headers,body:JSON.stringify({orderId:other,status:'delivering'})})).status,200);
 });
 assert.equal(calls,3);
});
test('Client order reads are bound to the signed customer and reject another customers order',async()=>{
 const {businessSql,businessPayload}=await import('../docker/three-tier/canonical/business.mjs');
 const sql=businessSql('shared','public');
 assert.match(sql,/o\.user_id=\(c->>'user_id'\)::uuid/);
 assert.match(sql,/o\.store_id=\(c->>'store_id'\)::uuid/);
 assert.deepEqual(businessPayload('client-orders',{}),{});
 assert.deepEqual(businessPayload('client-order-detail',{orderId:other}),{p_order:other});
 assert.throws(()=>businessPayload('client-orders',{userId:user}));
 let calls=0;
 const fetcher=async(input,init)=>{
  const u=new URL(input);
  if(u.hostname==='canonical-identity-rest')return response(await lookupFixtures({roleName:'customer',portal:'client'})(u.pathname.slice(1),Object.fromEntries(u.searchParams)));
  if(u.hostname==='canonical-catalog-rest')return response([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);
  const claims=JSON.parse(Buffer.from(init.headers.Authorization.split('.')[1],'base64url'));
  assert.equal(claims.user_id,user);
  assert.equal(claims.store_id,store);
  if(u.pathname==='/rpc/gp_canonical_client_orders'){calls++;return response([]);}
  if(u.pathname==='/rpc/gp_canonical_client_order_detail'){calls++;return response({error:'not_found'});}
  throw Error('Unexpected fetch');
 };
 await serve(createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher}),async base=>{
  const headers={'x-greenplus-identity-key':identityKey,'x-greenplus-session':token,'x-greenplus-portal':'client','Content-Type':'application/json'};
  const list=await fetch(base+`/v1/app/tenants/${store}/actions/client-orders`,{method:'POST',headers,body:'{}'});
  assert.equal(list.status,200);
  assert.deepEqual(await list.json(),[]);
  const detail=await fetch(base+`/v1/app/tenants/${store}/actions/client-order-detail`,{method:'POST',headers,body:JSON.stringify({orderId:other})});
  assert.equal(detail.status,404);
  assert.equal((await detail.json()).code,'ORDER_NOT_FOUND');
 });
 assert.equal(calls,2);
});
test('Client cart mutations are bound to the signed tenant and enforce stock before writes',async()=>{
 const {businessSql,businessPayload}=await import('../docker/three-tier/canonical/business.mjs');
 const sql=businessSql('shared','public');
 assert.match(sql,/gp_canonical_cart\(p_action text,p_product uuid,p_quantity integer,p_item uuid,p_note text\)/);
 assert.match(sql,/i\.store_id=b\.store_id/);
 assert.match(sql,/i\.quantity_available>0/);
 assert.match(sql,/ci\.store_id=\(c->>'store_id'\)::uuid/);
 assert.deepEqual(businessPayload('client-cart',{action:'set',productId:other,quantity:3}),{
  p_action:'set',p_product:other,p_quantity:3,p_item:null,p_note:null
 });
 assert.throws(()=>businessPayload('client-cart',{action:'set',productId:other,quantity:0}));
 assert.throws(()=>businessPayload('client-cart',{action:'read',userId:user}));
 let calls=0,failCart=false;
 const fetcher=async(input,init)=>{
  const u=new URL(input);
  if(u.hostname==='canonical-identity-rest')return response(await lookupFixtures({roleName:'customer',portal:'client'})(u.pathname.slice(1),Object.fromEntries(u.searchParams)));
  if(u.hostname==='canonical-catalog-rest')return response([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);
  const claims=JSON.parse(Buffer.from(init.headers.Authorization.split('.')[1],'base64url'));
  assert.equal(claims.user_id,user);
  assert.equal(claims.store_id,store);
  assert.deepEqual(JSON.parse(init.body),{p_action:'add',p_product:other,p_quantity:2,p_item:null,p_note:null});
  assert.equal(u.pathname,'/rpc/gp_canonical_cart');
  calls++;
  if(failCart)return response({code:'22023'},400);
  return response({cart_id:store,items:[]});
 };
 await serve(createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher}),async base=>{
  const headers={'x-greenplus-identity-key':identityKey,'x-greenplus-session':token,'x-greenplus-portal':'client','Content-Type':'application/json'};
  const result=await fetch(base+`/v1/app/tenants/${store}/actions/client-cart`,{method:'POST',headers,body:JSON.stringify({action:'add',productId:other,quantity:2})});
  assert.equal(result.status,200);
  failCart=true;
  const invalid=await fetch(base+`/v1/app/tenants/${store}/actions/client-cart`,{method:'POST',headers,body:JSON.stringify({action:'add',productId:other,quantity:2})});
  assert.equal(invalid.status,400);
  assert.equal((await invalid.json()).code,'INVALID_CART');
 });
 assert.equal(calls,2);
});
