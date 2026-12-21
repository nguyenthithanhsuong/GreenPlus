import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withProviderRoute,controlConfig,previewBlockedPath,previewMutationAllowed } from '../packages/supabase-shared/src/control-plane.mjs';
import { runWithProvider, currentProvider, runtimeProviderEnabled } from '../packages/supabase-shared/src/provider-context.mjs';
import { selectBackend } from '../packages/supabase-shared/src/backend-provider.mjs';
const env={VERCEL:'1',VERCEL_ENV:'production'};
const snapshot = provider=>({provider,version:2,lease:'00000000-0000-4000-8000-000000000001'});
const req=(path='/api/products',method='GET')=>new Request('https://preview.example.test'+path,{method});
test('fixed mode passes through without contacting control database',async()=>{
 const res=await withProviderRoute(()=>Response.json({ok:true}),{env:{},rpc:()=>{throw Error('unexpected');}})(req());
 assert.equal(res.status,200);
});
test('request pinning remains isolated across concurrent asynchronous operations',async()=>{
 const keys=['VERCEL','VERCEL_ENV','GREENPLUS_CONTROL_PLANE_MODE','GREENPLUS_DOCKER'];
 const before=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{VERCEL:'1',VERCEL_ENV:'production',GREENPLUS_CONTROL_PLANE_MODE:'fixed',GREENPLUS_DOCKER:'true'});
 try {
  const result=await Promise.all(['supabase-online','docker-multitenant'].map(provider=>runWithProvider(snapshot(provider),async()=>{
   await new Promise(r=>setTimeout(r,provider==='supabase-online'?10:1));
   return selectBackend();
  })));
  assert.deepEqual(result,['supabase-online','docker-multitenant']);
  assert.throws(()=>selectBackend(),/trusted request snapshot/);
 } finally {for(const k of keys) {if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k];}}
});
test('routing version changes on next request without changing environment',async()=>{
 let provider='supabase-online', released=0;
 const handler=withProviderRoute(async()=>Response.json({active:currentProvider().provider}),{env,rpc:async(name)=>{
  if(name==='gp_cp_acquire')return snapshot(provider);
  ++released;
 }});
 const a=await handler(req());
 assert.equal(a.headers.get('x-greenplus-provider'),'supabase-online');
 assert.deepEqual(await a.json(),{active:'supabase-online'});
 provider='docker-multitenant';
 const b=await handler(req());
 assert.equal(b.headers.get('x-greenplus-provider'),'docker-multitenant');
 assert.equal(released,2);
});
test('unreachable control, paused state and malformed snapshot fail closed on hosted main',async()=>{
 let called=0;
 const h=()=>{called++;return Response.json({});};
 for(const [e,rpc] of [[env,async()=>{throw Error('down');}],[env,async()=>({paused:true})],[env,async()=>({provider:'unknown',version:2,lease:snapshot('supabase-online').lease})]]){
  assert.equal((await withProviderRoute(h,{env:e,rpc})(req())).status,503);
 }
 assert.equal(called,0);
});
test('hosted demo permits supported writes under a pinned lease on both providers',async()=>{
 for(const provider of ['supabase-online','docker-multitenant']){
  const calls=[];
  const handler=withProviderRoute(request=>{
   calls.push('handler:'+currentProvider().provider+':'+request.method);
   return Response.json({accepted:true});
  },{env,rpc:async(name)=>{calls.push(name);return name==='gp_cp_acquire'?snapshot(provider):null;}});
  for(const [path,method] of [['/api/products','POST'],['/api/products/00000000-0000-4000-8000-000000000002','PUT'],['/api/cart','DELETE'],['/api/orders/checkout-selected','POST'],['/api/shipper/deliveries/00000000-0000-4000-8000-000000000002/status','PATCH']]){
   calls.length=0;
   const response=await handler(req(path,method));
   assert.equal(response.status,200);
   assert.deepEqual(calls,['gp_cp_acquire','handler:'+provider+':'+method,'gp_cp_release']);
   assert.equal(response.headers.get('x-greenplus-provider'),provider);
  }
 }
});
test('store CRUD and explicit provision retry use the pinned provider lease',async()=>{
 const id='00000000-0000-4000-8000-000000000002';
 for(const provider of ['supabase-online','docker-multitenant']){
  const calls=[];
  const handler=withProviderRoute(()=>{calls.push(currentProvider().provider);return Response.json({ok:true});},
   {env,rpc:async(name)=>{calls.push(name);return name==='gp_cp_acquire'?snapshot(provider):null;}});
  for(const [path,method] of [
   ['/api/stores','POST'],['/api/stores/'+id,'PUT'],['/api/stores/'+id,'PATCH'],
   ['/api/stores/'+id,'DELETE'],['/api/stores/'+id+'/provision','POST']
  ]){
   calls.length=0;
   assert.equal((await handler(req(path,method))).status,200);
   assert.deepEqual(calls,['gp_cp_acquire',provider,'gp_cp_release']);
  }
  assert.equal((await handler(req('/api/stores/'+id+'/unrecognized','POST'))).status,409);
  assert.equal((await handler(req('/api/stores/'+id+'/provision','DELETE'))).status,409);
  assert.equal((await handler(req('/api/stores','DELETE'))).status,409);
 }
});
test('unknown mutations and uncertified cross-request paths remain denied',async()=>{
 const h=withProviderRoute(()=>{throw Error('unexpected');},{env,rpc:()=>{throw Error('unexpected');}});
 for(const path of ['/api/payments/session','/api/ai/cron','/api/activity/stream','/api/storage/signed-upload'])assert.equal((await h(req(path))).status,409);
 for(const path of ['/api/stores/123/provision','/api/group-purchases','/api/account-security/reset-complete','/api/unknown-write','/api/products/future-action'])assert.equal((await h(req(path,'POST'))).status,409);
 assert.equal(previewBlockedPath('/api/products'),false);
 assert.equal(previewMutationAllowed('/api/products','POST'),true);
 assert.equal(previewMutationAllowed('/api/products','TRACE'),false);
});
test('foreign-origin writes rejected; paused and malformed routing still fail closed before writes',async()=>{
 const h=withProviderRoute(()=>{throw Error('unexpected');},{env,rpc:()=>{throw Error('unexpected');}});
 assert.equal((await h(new Request('https://preview.example.test/api/products',{method:'POST',headers:{origin:'https://foreign.example'}}))).status,403);
 assert.equal((await h(new Request('https://preview.example.test/api/products',{method:'POST',headers:{'sec-fetch-site':'cross-site'}}))).status,403);
 for(const state of [{paused:true},{provider:'invalid',version:2,lease:snapshot('supabase-online').lease}]){
  const blocked=withProviderRoute(()=>{throw Error('unexpected');},{env,rpc:async()=>state});
  assert.equal((await blocked(req('/api/products','POST'))).status,503);
 }
});
test('lease released on handler error',async()=>{
 let released=false;
 const h=withProviderRoute(()=>{throw Error('handler');},{env,rpc:async(name)=>name==='gp_cp_acquire'?snapshot('supabase-online'):(released=true)});
 await assert.rejects(h(req()),/handler/);assert.equal(released,true);
});
test('control project must be independent and HTTPS',()=>{
 const valid={GREENPLUS_CONTROL_PLANE_URL:'https://control.supabase.co',GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY:'control-secret',NEXT_PUBLIC_SUPABASE_URL:'https://business.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'other'};
 assert.equal(controlConfig(valid).base,'https://control.supabase.co');
 assert.throws(()=>controlConfig({...valid,GREENPLUS_CONTROL_PLANE_URL:valid.NEXT_PUBLIC_SUPABASE_URL}));
 assert.throws(()=>controlConfig({...valid,GREENPLUS_CONTROL_PLANE_URL:'http://localhost:54321'}));
 assert.throws(()=>controlConfig({...valid,GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY:'other'}));
});
test('portal routing uses anon + restricted router secret, not control service role',async()=>{
 const {controlRpc}=await import('../packages/supabase-shared/src/control-plane.mjs');
 const env={GREENPLUS_CONTROL_PLANE_URL:'https://control.supabase.co',GREENPLUS_CONTROL_PLANE_ANON_KEY:'sb_publishable_fixture',GREENPLUS_CONTROL_PLANE_ROUTER_KEY:'a'.repeat(64)};
 const result=await controlRpc('gp_cp_acquire',{},env,async(url,options)=>{
  assert.equal(url,'https://control.supabase.co/rest/v1/rpc/gp_cp_acquire');
  assert.equal(options.headers.apikey,env.GREENPLUS_CONTROL_PLANE_ANON_KEY);
  assert.equal(options.headers.Authorization,undefined);
  assert.equal(JSON.parse(options.body).p_router_key,env.GREENPLUS_CONTROL_PLANE_ROUTER_KEY);
  return Response.json(snapshot('supabase-online'));
 });
 assert.equal(result.provider,'supabase-online');
 await assert.rejects(controlRpc('gp_cp_change',{},env),/independent control credential/);
});

test('hosted Vercel demo does not depend on either user selector, and local fixed mode remains available',()=>{
 for(const hosted of [{VERCEL:'1',VERCEL_ENV:'production'},{VERCEL:'1',VERCEL_ENV:'preview'},{VERCEL:'1'},{VERCEL_ENV:'production'}]){
  assert.equal(runtimeProviderEnabled(hosted),true);
  assert.equal(runtimeProviderEnabled({...hosted,GREENPLUS_CONTROL_PLANE_MODE:'fixed',GREENPLUS_DOCKER:'true'}),true);
  assert.equal(runtimeProviderEnabled({...hosted,GREENPLUS_CONTROL_PLANE_MODE:'preview',GREENPLUS_DOCKER:'false'}),true);
 }
 assert.equal(runtimeProviderEnabled({GREENPLUS_DOCKER:'true'}),false);
 assert.equal(selectBackend({GREENPLUS_DOCKER:'true'}),'docker-multitenant');
 assert.equal(runtimeProviderEnabled({VERCEL:'1',VERCEL_ENV:'development'}),false);
 assert.equal(runtimeProviderEnabled({GREENPLUS_CONTROL_PLANE_MODE:'preview'}),true);
});
test('missing control credentials cannot silently use an otherwise available business DB',async()=>{
 const handler=withProviderRoute(()=>{throw Error('must not be called');},{env:{...env,GREENPLUS_DOCKER:'false',NEXT_PUBLIC_SUPABASE_URL:'https://business.supabase.co'}});
 const response=await handler(req('/api/auth/sign-in','POST'));
 assert.equal(response.status,503);
 assert.deepEqual(await response.json(),{error:'Control plane unavailable'});
});
test('mock hosted login, readiness and supported mutations share registry',async()=>{
 let provider='supabase-online', acquisitions=0, releases=0;
 const handler=withProviderRoute(()=>Response.json({provider:currentProvider().provider}),{
  env,rpc:async(name)=>{if(name==='gp_cp_acquire'){acquisitions++;return snapshot(provider);}releases++;}
 });
 // Admin, Manager and Client use the standard path; Shipper may use a nested path.
 for(const path of ['/api/auth/sign-in','/api/auth/sign-in','/api/auth/sign-in','/api/shipper/auth/sign-in']){
  const response=await handler(req(path,'POST'));
  assert.equal(response.status,200);
  assert.equal(response.headers.get('x-greenplus-provider'),'supabase-online');
 }
 provider='docker-multitenant';
 const response=await handler(req('/api/ready'));
 assert.equal(response.headers.get('x-greenplus-provider'),'docker-multitenant');
 assert.equal((await handler(req('/api/orders','POST'))).status,200);
 assert.equal((await handler(req('/api/payments/session','GET'))).status,409);
 assert.equal(acquisitions,6);
 assert.equal(releases,6);
});

test('all four real portal entry points use the shared provider wrapper',()=>{
 const source = relative=>readFileSync(new URL('../'+relative, import.meta.url),'utf8');
 for(const portal of ['admin','manager','shipper','client']){
  const root='web-'+portal+'/src/app/api/';
  assert.match(source(root+'ready/route.ts'),/export const GET = withProviderRoute/);
  assert.match(source(root+'auth/sign-in/route.ts'),portal==='manager'?/export \{ POST \} from .*web-admin.*auth\/sign-in\/route/:/export const POST = withProviderRoute/);
 }
 assert.match(source('web-admin/src/app/system/page.tsx'),/runtimeProviderEnabled\(\)/);
 assert.match(source('web-admin/src/app/settings/tenant-demo/page.tsx'),/if \(runtimeProviderEnabled\(\)/);
 assert.match(source('web-admin/src/app/api/control-plane/route.ts'),/if \(!runtimeProviderEnabled\(\)\)/);
});
