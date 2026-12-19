import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkLocalStorage,leanStartArgs} from '../scripts/local-core.mjs';
import {workspaceTasks} from '../scripts/dev-workspace.mjs';
import {cloudSource,localId,imageReference,importSql} from '../scripts/local-catalog-copy.mjs';
import {demoSeedSql,demoStore} from '../scripts/local-demo-seed.mjs';
const local={url:'http://127.0.0.1:54321',service:'local-service',anon:'local-anon'};
const manifest=[['Product-Image',true],['Category-Image',true],['User_Images',true],['Post-Attachment',true],['product-images',false]].map(([id,pub])=>({id,public:pub}));
test('lean core avoids lab and optional Supabase infrastructure, without changing the full workspace order',()=>{
 assert.deepEqual(workspaceTasks(false,false).map(x=>x.name),['web-admin','web-manager','web-shipper','web-client']);
 assert.deepEqual(workspaceTasks(true,false).map(x=>x.name),['web-admin','web-manager','web-shipper','web-client','ai']);
 assert.match(leanStartArgs.join(' '),/logflare,vector,edge-runtime,supavisor/);
 const src=readFileSync(new URL('../scripts/dev-with-docker.mjs',import.meta.url),'utf8');assert.match(src,/GREENPLUS_DOCKER_LAB/);assert.match(src,/if\(local&&!lab\)/);assert.match(src,/portal=admin\|manager\|client\|shipper/);
});
test('Storage check refuses remote credentials and only creates missing buckets during explicit prepare',async()=>{
 await assert.rejects(checkLocalStorage({...local,url:'https://remote.supabase.co'},{fetcher:()=>assert.fail('remote read')}));
 const calls=[];const fetcher=async(url,options)=>{calls.push([url,options]);return options.method==='POST'?new Response('{}',{status:200}):Response.json(manifest.slice(0,-1));};
 await assert.rejects(checkLocalStorage(local,{fetcher}),/missing or wrong visibility/);assert.equal(calls.length,1);
 await checkLocalStorage(local,{fetcher,createMissing:true});assert.equal(calls.length,3);const body=JSON.parse(calls.at(-1)[1].body);assert.equal(body.id,'product-images');assert.equal(body.public,false);
 await assert.rejects(checkLocalStorage(local,{createMissing:true,fetcher:async()=>Response.json(manifest.map(x=>x.id==='product-images'?{...x,public:true}:x))}),/wrong visibility/);
});
test('private Local Storage probe verifies bytes, rejects anon access and deletes only its own object',async()=>{
 let bytes,path,deleted=false;
 const fetcher=async(url,options)=>{assert.ok(url.startsWith(local.url+'/storage/v1/'));if(url.endsWith('/bucket'))return Response.json(manifest);if(options.method==='POST'){path=url;bytes=Buffer.from(options.body);return Response.json({Key:'probe'});}if(options.method==='DELETE'){const payload=JSON.parse(options.body);assert.equal(payload.prefixes.length,1);assert.equal(path,local.url+'/storage/v1/object/product-images/'+payload.prefixes[0]);deleted=true;return Response.json([]);}if(url.includes('/object/public/')){assert.equal(options.headers.apikey,local.anon);return new Response('',{status:404});}assert.equal(url,path);return new Response(bytes);};
 await checkLocalStorage(local,{roundtrip:true,fetcher});assert.ok(deleted);
});
test('copy selects only hosted Supabase and allowlisted public image origin and path',()=>{
 const source=cloudSource({NEXT_PUBLIC_SUPABASE_URL:'https://abc123.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'not-real'});
 assert.throws(()=>cloudSource({NEXT_PUBLIC_SUPABASE_URL:local.url,SUPABASE_SERVICE_ROLE_KEY:'x'}));
 assert.throws(()=>cloudSource({NEXT_PUBLIC_SUPABASE_URL:'https://abc.supabase.co.evil.example',SUPABASE_SERVICE_ROLE_KEY:'x'}));
 const url=source.url+'/storage/v1/object/public/Product-Image/a%20b/p.png';
 const ref=imageReference(source,url,'Product-Image');assert.equal(ref.key,'a%20b/p.png');assert.match(ref.target,/^cloud-import\/abc123\/[0-9a-f]{64}$/);
 for(const invalid of ['https://evil.example/storage/v1/object/public/Product-Image/a.png',source.url+'/storage/v1/object/sign/Product-Image/a.png?token=x',source.url+'/storage/v1/object/public/Product-Image/a%2Fb.png',source.url+'/storage/v1/object/public/User_Images/a.png'])assert.equal(imageReference(source,invalid,'Product-Image'),null);
 assert.notEqual(localId(source.project,demoStore,'category',demoStore),localId(source.project,demoStore,'product',demoStore));
 const q=importSql([{category_id:demoStore,name:"a'; drop table users;--"}],[]);assert.match(q,/BEGIN; SET LOCAL/);assert.match(q,/ON CONFLICT\(category_id\) DO NOTHING/);assert.match(q,/Cross-store ID collision/);assert.doesNotMatch(q,/drop table users/i);
});
test('demo SQL is transactional, has no plaintext password, has scoped catalog collision guards, and preserves existing rows',()=>{
 const hash='pbkdf2$310000$'+'a'.repeat(32)+'$'+'b'.repeat(128);const q=demoSeedSql(hash);assert.match(q,/^BEGIN;/);assert.match(q,/COMMIT;$/);assert.match(q,/Demo catalog ID collision/);assert.match(q,/Demo account collision/);assert.match(q,/manager@greenplus\.test/);assert.match(q,/ON CONFLICT\(store_id,question\) DO NOTHING/);assert.equal((q.match(/INSERT INTO public\.products\(/g)||[]).length,6);assert.doesNotMatch(q,/'password'/);assert.throws(()=>demoSeedSql('password'));
});
