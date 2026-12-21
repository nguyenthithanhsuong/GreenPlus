import test from 'node:test';
import assert from 'node:assert/strict';
import { withProviderRoute,controlConfig,previewBlockedPath } from '../packages/supabase-shared/src/control-plane.mjs';
import { runWithProvider, currentProvider, runtimeProviderEnabled } from '../packages/supabase-shared/src/provider-context.mjs';
import { selectBackend } from '../packages/supabase-shared/src/backend-provider.mjs';
const env={GREENPLUS_CONTROL_PLANE_MODE:'preview',VERCEL_ENV:'preview'};
const snapshot = provider=>({provider,version:2,lease:'00000000-0000-4000-8000-000000000001'});
const req=(path='/api/products',method='GET')=>new Request('https://preview.example.test'+path,{method});
test('fixed mode passes through without contacting control database',async()=>{
 const res=await withProviderRoute(()=>Response.json({ok:true}),{env:{},rpc:()=>{throw Error('unexpected');}})(req());
 assert.equal(res.status,200);
});
test('request pinning remains isolated across concurrent asynchronous operations',async()=>{
 const before=process.env.GREENPLUS_CONTROL_PLANE_MODE;
 process.env.GREENPLUS_CONTROL_PLANE_MODE='preview';
 try {
  const result=await Promise.all(['supabase-online','docker-multitenant'].map(provider=>runWithProvider(snapshot(provider),async()=>{
   await new Promise(r=>setTimeout(r,provider==='supabase-online'?10:1));
   return selectBackend();
  })));
  assert.deepEqual(result,['supabase-online','docker-multitenant']);
  assert.throws(()=>selectBackend(),/trusted request snapshot/);
 } finally {if(before===undefined)delete process.env.GREENPLUS_CONTROL_PLANE_MODE;else process.env.GREENPLUS_CONTROL_PLANE_MODE=before;}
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
test('unreachable control, paused state, and production fail closed',async()=>{
 let called=0;
 const h=()=>{called++;return Response.json({});};
 for(const [e,rpc] of [[env,async()=>{throw Error('down');}],[env,async()=>({paused:true})],[{...env,VERCEL_ENV:'production'},async()=>snapshot('supabase-online')]]){
  assert.equal((await withProviderRoute(h,{env:e,rpc})(req())).status,503);
 }
 assert.equal(called,0);
});
test('preview rejects business writes, payment, cron and stream',async()=>{
 const h=withProviderRoute(()=>{throw Error('unexpected');},{env,rpc:()=>{throw Error('unexpected');}});
 assert.equal((await h(req('/api/products','POST'))).status,409);
 for(const path of ['/api/payments/session','/api/ai/cron','/api/activity/stream','/api/storage/signed-upload'])assert.equal((await h(req(path))).status,409);
 assert.equal(previewBlockedPath('/api/products'),false);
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
