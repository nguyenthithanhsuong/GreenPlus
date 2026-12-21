import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createControlOperator,operatorActor,operatorTarget,metricSql,actionAllowed } from '../scripts/control-plane-operator.mjs';
import { resolveBridgeUpstream } from '../scripts/canonical-remote-bridge.mjs';

const id='92552297-27fe-4ec6-b06d-d3970472bd18';
const actor='00000000-0000-4000-8000-000000000001';
const key='a'.repeat(64);
const row={store_id:id,tier:'enterprise',slot:'enterprise_'+id.replaceAll('-',''),status:'SUSPENDED'};
const env={GREENPLUS_CONTROL_PLANE_URL:'https://control.supabase.co',GREENPLUS_CONTROL_PLANE_ANON_KEY:'anon-key',GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY:'control-key',GREENPLUS_CONTROL_PLANE_OPERATOR:'true'};
const token=(overrides={})=>'header.'+Buffer.from(JSON.stringify({sub:actor,aal:'aal1',exp:Date.now()/1000+600,iat:Date.now()/1000,...overrides})).toString('base64url')+'.signature';
function authFetch(url){
 if(url.endsWith('/auth/v1/user'))return Response.json({id:actor});
 if(url.includes('/gp_cp_admins?'))return Response.json([{user_id:actor}]);
 throw Error('Unexpected URL');
}
test('operator accepts verified password session with enabled independent membership',async()=>{
 assert.equal(await operatorActor(token(),env,authFetch),actor);
 assert.equal(await operatorActor(token({aal:'aal2'}),env,authFetch),actor);
 assert.equal(await operatorActor(token({aal:undefined}),env,authFetch),actor);
 assert.equal(await operatorActor(token({sub:id}),env,authFetch),null);
 assert.equal(await operatorActor(token({exp:Date.now()/1000-1}),env,authFetch),null);
 assert.equal(await operatorActor('invalid',env,authFetch),null);
 assert.equal(await operatorActor(token(),env,async()=>Response.json({}, {status:401})),null);
 assert.equal(await operatorActor(token({iat:Date.now()/1000-1000}),env,authFetch),null);
 assert.equal(await operatorActor(token(),env,async url=>url.includes('gp_cp_admins')?Response.json([]):authFetch(url)),null);
 assert.equal(await operatorActor(token(),{...env,NEXT_PUBLIC_SUPABASE_URL:env.GREENPLUS_CONTROL_PLANE_URL},authFetch),null);
});
test('catalog scope drives container names; metrics always filter store and use separate ledger',()=>{
 const t=operatorTarget(row);
 assert.equal(t.service,'gp-canonical-db-enterprise-'+id.replaceAll('-',''));
 assert.equal(t.schema,'public');
 const sql=metricSql(row,t);
 assert.match(sql,/dynamic_schema_migrations/);
 assert.equal((sql.match(new RegExp(id,'g'))??[]).length,4);
 const basic={...row,tier:'regular',slot:'shared',status:'ACTIVE'};
 assert.equal(operatorTarget(basic).databaseKey,undefined);
 assert.match(metricSql(basic,operatorTarget(basic)),/greenplus_meta.schema_migrations/);
 assert.throws(()=>operatorTarget({...row,slot:'unrelated-container'}));
 assert.throws(()=>metricSql(row,{...t,schema:'a"; DROP TABLE stores;--'}));
});
test('maintenance only dynamic tenant, with explicit lifecycle state',()=>{
 assert.equal(actionAllowed(row,'upgrade'),true);
 assert.equal(actionAllowed({...row,status:'ACTIVE'},'upgrade'),false);
 assert.equal(actionAllowed(row,'activate'),true);
 assert.equal(actionAllowed({...row,status:'ACTIVE'},'suspend'),true);
 assert.equal(actionAllowed({...row,tier:'regular',slot:'shared'},'suspend'),false);
});
test('bridge only adds the two exact protected operator paths',()=>{
 assert.equal(resolveBridgeUpstream('/orchestrator/v1/operator/inventory','GET').requireBridgeToken,true);
 assert.equal(resolveBridgeUpstream('/orchestrator/v1/operator/action','POST').requireBridgeToken,true);
 assert.equal(resolveBridgeUpstream('/orchestrator/v1/operator/action','GET'),null);
 assert.equal(resolveBridgeUpstream('/orchestrator/v1/operator/exec','POST'),null);
});
test('HTTP rejects missing credentials, malformed commands, and lease conflict before spawning lifecycle',async()=>{
 let commands=0, begin=0;
 const run=async(cmd,args)=>{
  if(cmd!=='docker'){commands++;throw Error('must not spawn');}
  if(args[0]==='context')return {stdout:'npipe://local'};
  if(args[0]==='inspect')return {stdout:'{"com.docker.compose.project":"greenplus-three-tier","com.docker.compose.service":"catalog-db"} true'};
  if(args[0]==='exec')return {stdout:JSON.stringify([row])};
  throw Error('Unexpected Docker command');
 };
 const fetcher=async(url)=>{
  if(url.endsWith('gp_cp_maintenance_begin')){begin++;return Response.json({conflict:true});}
  return authFetch(url);
 };
 const handler=createControlOperator({identityKey:key,env,run,fetcher});
 const server=createServer((req,res)=>handler(req,res,new URL(req.url,'http://localhost')));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const base='http://127.0.0.1:'+server.address().port+'/v1/operator/action';
  const body={action:'upgrade',storeId:id,version:1,confirmed:true};
  const post=async(payload,headers={})=>fetch(base,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(payload)});
  assert.equal((await post(body)).status,401);
  const headers={'x-greenplus-identity-key':key,'x-greenplus-control-token':token()};
  assert.equal((await post({...body,action:'exec',command:'docker rm -f'},headers)).status,400);
  assert.equal((await post({...body,confirmed:false},headers)).status,400);
  assert.equal((await post(body,headers)).status,409);
  assert.equal(begin,1);assert.equal(commands,0);
 }finally{await new Promise(r=>server.close(r));}
});
test('maintenance SQL serializes on routing state and retains failed lease',()=>{
 const sql=readFileSync(new URL('../control-plane/maintenance.sql',import.meta.url),'utf8');
 assert.match(sql,/for update/);
 assert.match(sql,/not s\.paused or exists\(select 1 from public\.gp_cp_leases\)/);
 assert.match(sql,/if found and p_success is true then delete from public\.gp_cp_leases/);
 assert.match(sql,/revoke all on function .* from public,anon,authenticated/);
});

test('accepted job uses only catalog tier and fixed script, and finishes after readback',async()=>{
 let started=false,finished=false, suspended=false;
 const run=async(cmd,args)=>{
  if(cmd!=='docker'){
    assert.equal(cmd,process.execPath);
    assert.match(args[0],/three-tier-canonical\.mjs$/);
    assert.deepEqual(args.slice(1),['suspend','--store='+id,'--apply']);
    started=true;suspended=true;return {stdout:''};
  }
  if(args[0]==='context')return {stdout:'npipe://local'};
  if(args[0]==='inspect')return {stdout:'{"com.docker.compose.project":"greenplus-three-tier","com.docker.compose.service":"catalog-db"} true'};
  if(args[0]==='exec')return {stdout:JSON.stringify([{...row,status:suspended?'SUSPENDED':'ACTIVE'}])};
  throw Error('Unexpected command');
 };
 const fetcher=async(url,options)=>{
  if(url.endsWith('gp_cp_maintenance_begin'))return Response.json({id:'00000000-0000-4000-8000-000000000002'});
  if(url.endsWith('gp_cp_maintenance_finish')){
    assert.equal(JSON.parse(options.body).p_success,true);
    finished=true;return Response.json(null);
  }
  return authFetch(url);
 };
 const handler=createControlOperator({identityKey:key,env,run,fetcher});
 const server=createServer((req,res)=>handler(req,res,new URL(req.url,'http://localhost')));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/v1/operator/action',{method:'POST',headers:{'Content-Type':'application/json','x-greenplus-identity-key':key,'x-greenplus-control-token':token()},body:JSON.stringify({action:'suspend',storeId:id,version:1,confirmed:true})});
  assert.equal(res.status,202);
  for(let i=0;i<30&&!finished;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(started,true);assert.equal(finished,true);
 }finally{await new Promise(r=>server.close(r));}
});

test('Global Admin password login verifies Auth and membership without MFA challenge',()=>{
 const route=readFileSync(new URL('../web-admin/src/app/api/control-plane/route.ts',import.meta.url),'utf8');
 const page=readFileSync(new URL('../web-admin/src/app/control/page.tsx',import.meta.url),'utf8');
 assert.match(route,/auth\.getUser\(token\)/);
 assert.match(route,/auth\.signInWithPassword/);
 assert.match(route,/data\.session\?\.access_token/);
 assert.match(route,/!await actorFor\(token\)/);
 assert.match(route,/\.eq\("enabled",true\)/);
 assert.match(route,/httpOnly:true/);
 assert.doesNotMatch(route,/\.auth\.mfa|input\.otp|claims\.aal/);
 assert.doesNotMatch(page,/(?:otp|setOtp)|Mã xác thực MFA/);
});
