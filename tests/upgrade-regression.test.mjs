import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServerSupabaseFetch, supabaseWireUrl } from '../packages/supabase-shared/src/server-transport.mjs';
import { databaseReady, supabaseOnlineDatabaseReady } from '../packages/supabase-shared/src/readiness.mjs';
import { containerWebEnv } from '../scripts/three-tier-app-stack.mjs';
const env={NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321',GREENPLUS_SUPABASE_INTERNAL_URL:'http://host.docker.internal:54321',GREENPLUS_DOCKER_CONTAINER:'true',SUPABASE_SERVICE_ROLE_KEY:'test-key'};
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('local transport rewrites wire only and rejects foreign origins and redirects',async()=>{
  const publicUrl=env.NEXT_PUBLIC_SUPABASE_URL;
  const calls=[];
  const f=createServerSupabaseFetch(env,async(input,init)=>{calls.push({url:String(input),init});return new Response('[]');});
  await f(publicUrl+'/rest/v1/products?limit=1',{headers:{Authorization:'Bearer test'}});
  assert.equal(calls[0].url,'http://host.docker.internal:54321/rest/v1/products?limit=1');
  assert.equal(calls[0].init.redirect,'error');
  assert.throws(()=>f('https://example.test/'),/origin/);
  assert.throws(()=>supabaseWireUrl(publicUrl,{...env,GREENPLUS_DOCKER_CONTAINER:'false'}),/Invalid/);
  assert.throws(()=>supabaseWireUrl(publicUrl,{...env,VERCEL:'1'}),/Invalid/);
  assert.throws(()=>supabaseWireUrl(publicUrl,{...env,GREENPLUS_SUPABASE_INTERNAL_URL:'https://example.test/'}),/Invalid/);
  assert.equal(supabaseWireUrl('https://example.test/auth/v1/user',{}).href,'https://example.test/auth/v1/user');
  assert.equal(supabaseWireUrl(publicUrl+'//example.test/a',env).origin,'http://host.docker.internal:54321');
});
test('request transport preserves method, headers and body',async()=>{
  const request=new Request(env.NEXT_PUBLIC_SUPABASE_URL+'/rest/v1/products',{method:'POST',body:'{}',headers:{'Content-Type':'application/json'}});
  const f=createServerSupabaseFetch(env,async(r,init)=>{
    assert.equal(r.url,'http://host.docker.internal:54321/rest/v1/products');
    assert.equal(r.method,'POST');assert.equal(await r.text(),'{}');assert.equal(r.headers.get('content-type'),'application/json');assert.equal(init.redirect,'error');return new Response('{}');
  });
  await f(request);
});
test('readiness uses protected zero-row query and fails closed',async()=>{
  assert.equal(await databaseReady(env,async(url,init)=>{assert.equal(String(url),'http://host.docker.internal:54321/rest/v1/gp_sessions?select=id&limit=0');assert.equal(init.headers.Authorization,'Bearer test-key');return new Response('[]');}),true);
  assert.equal(await databaseReady(env,async()=>new Response('',{status:503})),false);
  assert.equal(await databaseReady(env,async()=>{throw Error('secret');}),false);
  assert.equal(await databaseReady({...env,SUPABASE_SERVICE_ROLE_KEY:''},()=>{throw Error('must not call');}),false);
});
test('Docker readiness probes the authenticated canonical gateway and never Supabase',async()=>{
  const dockerEnv={
    GREENPLUS_DOCKER:'true',
    GREENPLUS_CANONICAL_GATEWAY_KEY:'a'.repeat(64),
    GREENPLUS_CANONICAL_IDENTITY_KEY:'b'.repeat(64),
    NEXT_PUBLIC_SUPABASE_URL:'https://online.example',
    SUPABASE_SERVICE_ROLE_KEY:'must-not-be-used',
  };
  assert.equal(await databaseReady(dockerEnv,async(url,init)=>{
    if (String(url).includes('/v1/identity/')) {
      assert.equal(String(url),'http://127.0.0.1:4200/v1/identity/rest/v1/stores?select=store_id&limit=0');
      assert.equal(init.headers['x-greenplus-identity-key'],'b'.repeat(64));
      return Response.json([]);
    }
    assert.equal(String(url),'http://127.0.0.1:4200/ready');
    assert.equal(init.headers['x-greenplus-canonical-key'],'a'.repeat(64));
    return Response.json({status:'catalog-ready',scopes:5,applicationParity:false});
  }),true);
  for(const payload of [
    {status:'catalog-ready',scopes:4,applicationParity:false},
    {status:'catalog-ready',scopes:5,applicationParity:true},
    {status:'ready',scopes:5,applicationParity:false},
  ]){
    assert.equal(await databaseReady(dockerEnv,async url=>Response.json(url.endsWith('/ready') ? payload : [])),false);
  }
  assert.equal(await databaseReady(dockerEnv,async url=>url.endsWith('/ready')
    ? Response.json({status:'catalog-ready',scopes:5,applicationParity:false})
    : new Response(null,{status:401})),false);
  assert.equal(await databaseReady({...dockerEnv,GREENPLUS_CANONICAL_GATEWAY_KEY:''},()=>{throw Error('must not call');}),false);
});
test('Supabase Online probe remains available while Docker is the selected app backend',async()=>{
  const dockerEnv={
    GREENPLUS_DOCKER:'true',
    GREENPLUS_BACKEND:'docker-multitenant',
    GREENPLUS_SUPABASE_INTERNAL_URL:'http://host.docker.internal:54321',
    NEXT_PUBLIC_SUPABASE_URL:'https://online.example',
    SUPABASE_URL:'https://online.example',
    SUPABASE_SERVICE_ROLE_KEY:'online-service-key',
  };
  assert.equal(await supabaseOnlineDatabaseReady(dockerEnv,async(url,init)=>{
    assert.equal(String(url),'https://online.example/rest/v1/gp_sessions?select=id&limit=0');
    assert.equal(init.headers.Authorization,'Bearer online-service-key');
    return new Response('[]');
  }),true);
  assert.equal(await supabaseOnlineDatabaseReady({...dockerEnv,NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321'},()=>{throw Error('must not call');}),false);
});
test('container mode explicitly selects Local vs Cloud and preserves portal origins',()=>{
  const local={url:env.NEXT_PUBLIC_SUPABASE_URL,anon:'a',service:'s',session:'x'.repeat(64),mfa:'m'};
  const result=containerWebEnv({NEXT_PUBLIC_SUPABASE_URL:'https://cloud.test'},local,{gateway:true});
  assert.equal(result.NEXT_PUBLIC_SUPABASE_URL,local.url);assert.equal(result.GREENPLUS_SUPABASE_INTERNAL_URL,'http://host.docker.internal:54321');
  assert.equal(result.GREENPLUS_DOCKER_WEB_ADMIN_URL,'http://admin.localhost:8080');assert.equal(result.GREENPLUS_DOCKER_AI_RUNTIME,'serverless');
  assert.throws(()=>containerWebEnv({},local,{useAI:true}),/AI key/);
  const cloud=containerWebEnv({NEXT_PUBLIC_SUPABASE_URL:'https://cloud.test',NEXT_PUBLIC_SUPABASE_ANON_KEY:'a',SUPABASE_SERVICE_ROLE_KEY:'b',AUTH_SESSION_SECRET:'a'.repeat(32)},null);
  assert.equal(cloud.GREENPLUS_SUPABASE_INTERNAL_URL,'');assert.equal(cloud.GREENPLUS_DOCKER_WEB_CLIENT_URL,'http://localhost:3103');
  assert.throws(()=>containerWebEnv({NEXT_PUBLIC_SUPABASE_URL:local.url},null),/Cloud requires HTTPS/);
});
test('checkout is a single RPC and online payments are unavailable, not fake success',()=>{
  const repo=read('web-client/backend/modules/orders/order.repository.ts');const sql=read('supabase/migrations/0026_atomic_checkout_coordinates.sql');
  assert.match(repo,/\.rpc\("checkout_cart_with_coordinates"/);assert.match(repo,/p_delivery_latitude: input.deliveryLatitude/);
  assert.match(sql,/v_result := public\.checkout_cart/);assert.match(sql,/UPDATE public\.orders/);assert.match(sql,/o\.user_id=p_user_id AND o\.store_id=p_store_id/);assert.match(sql,/REVOKE ALL ON FUNCTION/);
  assert.match(read('web-admin/src/app/api/payments/process/route.ts'),/PAYMENT_NOT_IMPLEMENTED/);
  assert.match(read('web-admin/src/lib/with-sentry.ts'),/PAYMENT_NOT_IMPLEMENTED/);
  assert.match(read('web-client/src/app/api/orders/route.ts'),/422/);
});
test('platform-wide access requires explicit membership and external read-only pilot cannot cut over',()=>{
  const auth=read('web-admin/backend/core/tenant-request.ts');
  assert.match(auth,/if \(role\?\.is_admin\) \{[\s\S]*?await requirePlatformMembership\(userId\);\s*return null;/);
  const membership=read('web-admin/backend/core/platform-membership.ts');
  assert.match(membership,/\.from\("platform_admins"\)[\s\S]*?\.eq\("user_id", userId\)[\s\S]*?if \(error\) throw new AppError\(.+503\);\s*return data\?\.user_id === userId;/);
  assert.match(membership,/if \(!\(await hasPlatformMembership\(userId\)\)\) throw new AppError\("Forbidden", 403\);/);
  assert.match(read('web-admin/backend/modules/auth/auth.service.ts'),/await requirePlatformMembership\(identity\.id\)/);
  assert.match(read('web-admin/backend/modules/admin-auth/facades/auth.facade.ts'),/await requirePlatformMembership\(user\.user_id\)/);
  assert.match(read('web-admin/backend/core/tenant-data.ts'),/route\.kind !== "supabase"/);
  assert.match(read('docker-compose.yml'),/GREENPLUS_TENANT_DATA_READ_PRODUCTS: "false"/);
});
