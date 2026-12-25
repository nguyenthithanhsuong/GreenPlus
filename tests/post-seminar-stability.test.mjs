import test from 'node:test';
import assert from 'node:assert/strict';
import { namedTunnelOrigin, hostedUrls } from '../scripts/docker-live.mjs';
import { classify, dynamicResources, resumeDynamic } from '../scripts/tenant-runtime-inventory.mjs';
import { customerSessionToken } from '../packages/supabase-shared/src/account-security.mjs';
import { verifyLoginSession } from '../packages/support-ui/verify-login-session.mjs';
import { probePortal } from '../scripts/check-portal-auth.mjs';
const a='c1475088-7804-423d-8a82-f4d353e168d2',b='682da0cc-1a4d-43b7-ab81-88d06b84ef8e',c='92552297-27fe-4ec6-b06d-d3970472bd18';
const row=(store_id,tier,status='ACTIVE')=>({store_id,tier,status,slot:tier+'_'+store_id.replaceAll('-','')});
test('stable HTTPS tunnel URL maps all five routes, rejects quick tunnel and credentials',()=>{
 assert.equal(namedTunnelOrigin('https://bridge.greenplus.example.com/'),'https://bridge.greenplus.example.com');
 assert.equal(hostedUrls('https://bridge.greenplus.example.com',true).GREENPLUS_PROVISIONER_URL,'https://bridge.greenplus.example.com/orchestrator/v1/provision');
 for(const url of ['https://demo.trycloudflare.com','http://bridge.example.com','https://user@bridge.example.com','https://bridge.example.com/gateway','https://127.0.0.1'])assert.throws(()=>namedTunnelOrigin(url));
});
test('resume ACTIVE dynamic tenant resources only, reject wrong ownership',()=>{
 const enterprise=row(a,'enterprise'),pro=row(b,'pro'),suspended=row(c,'enterprise','SUSPENDED');
 assert.equal(dynamicResources(enterprise).length,2);assert.equal(dynamicResources(pro).length,1);assert.deepEqual(dynamicResources(suspended),[]);
 const resources=[...dynamicResources(enterprise),...dynamicResources(pro)],starts=[];
 const run=([command,op,name])=>{if(command==='container'){const r=resources.find(x=>x.name===name);return JSON.stringify([{Name:'/'+name,Config:{Labels:{'com.docker.compose.project':'greenplus-three-tier','com.greenplus.canonical-tenant':r.storeId,'com.greenplus.canonical-kind':r.kind}},State:{Running:false}}]);}if(command==='start')starts.push(op);};
 resumeDynamic([enterprise,pro,suspended],run);assert.deepEqual(starts,resources.map(r=>r.name));
 assert.throws(()=>resumeDynamic([enterprise],()=>JSON.stringify([{Name:'/wrong'}])));
});
test('orphan candidates require absence from BOTH registries, including suspended tenants',()=>{
 const r=classify([row(a,'enterprise','SUSPENDED')],[{store_id:b}], [{storeId:a},{storeId:b},{storeId:c}],['pro_a','pro_b']);
 assert.deepEqual(r.orphanContainers,[{storeId:c}]);assert.equal(r.catalogOnly[0].store_id,a);assert.equal(r.identityOnly[0].store_id,b);
});
test('browser session cookie takes priority; invalid cookie cannot fall back to bearer',()=>{
 const req=(cookie,authorization='Bearer old')=>new Request('https://example.com',{headers:{cookie,authorization}});
 assert.equal(customerSessionToken(req('gp_customer_auth=new')),'new');assert.equal(customerSessionToken(req('gp_customer_auth=%ZZ')),'');assert.equal(customerSessionToken(req('gp_customer_auth=')),'');assert.equal(customerSessionToken(req('other=1')),'old');
});
test('UI verifies actual cookie identity and routing generation before redirect',async()=>{
 const headers={'x-greenplus-provider':'docker-multitenant','x-greenplus-routing-version':'2'};
 const login=new Response(null,{headers});
 await verifyLoginSession('/api/auth/session',a,login,async()=>Response.json({userId:a},{headers}));
 await assert.rejects(verifyLoginSession('/api/auth/session',a,login,async()=>Response.json({userId:b},{headers})),/không khớp/);
 await assert.rejects(verifyLoginSession('/api/auth/session',a,login,async()=>Response.json({userId:a},{headers:{...headers,'x-greenplus-routing-version':'3'}})),/thay đổi/);
 await assert.rejects(verifyLoginSession('/api/auth/session',a,login,async()=>new Response(null,{status:401})),/401/);
});
test('all four auth smoke probes validate cookie, role, page and revocation',async()=>{
 for(const [portal,cookie,role] of [['admin','gp_admin_auth','admin'],['manager','gp_manager_auth','manager'],['shipper','gp_shipper_session','shipper'],['client','gp_customer_auth','customer']]){
  let revoked=false;const r=await probePortal(portal,'https://example.com',{email:'example@example.com',password:'test'},async(url,init)=>{
   const path=new URL(url).pathname;
   if(path.endsWith('/sign-in'))return Response.json({}, {headers:{'set-cookie':cookie+'=session; HttpOnly'}});
   assert.equal(init.headers.cookie,cookie+'=session');
   if(path.endsWith('/sign-out')||path.endsWith('/sync')){revoked=true;return Response.json({});}
   if(path.includes('/api/auth/'))return revoked?new Response(null,{status:401}):Response.json({role});
   return new Response('page');
  });
  assert.equal(r.reason,null,portal);assert.equal(r.revoked,true,portal);
 }
});
