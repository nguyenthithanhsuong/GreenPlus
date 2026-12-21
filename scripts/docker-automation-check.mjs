/** Live local-only automation and S3 round-trip check. Temporary bucket is removed in finally. */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {parseEnv} from './three-tier-connect-admin.mjs';
import {localServiceEnv} from './docker-ops.mjs';
import {storageForTenant} from '../packages/tenant-routing/index.mjs';
const root=resolve(import.meta.dirname,'..');
import {s3Headers} from '../services/storage-gateway/s3.mjs';
export {s3Headers};
async function main(){
 const key=parseEnv(readFileSync(resolve(root,'docker/three-tier/.env'),'utf8')).DEMO_GATEWAY_KEY;
 if(!key||key.length<32)throw Error('Gateway key unavailable');
 async function get(path){const r=await fetch('http://127.0.0.1:4100'+path,{headers:{'x-demo-gateway-key':key},redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Gateway check failed: HTTP '+r.status);return r.json();}
 const state=await get('/catalog/operations');if(!state.connected)throw Error('Host worker not connected; run npm run docker or npm run dev in another terminal');
 const catalog=await get('/catalog/tenants');const versions=await get('/catalog/versions');
 if(!Array.isArray(catalog.items)||!Array.isArray(versions.items))throw Error('Invalid catalog response');
 const active=catalog.items.filter(t=>t.status==='ACTIVE');let count=0;
 for(const t of active){const dest=storageForTenant(t);if(!versions.items.some(v=>v.database_key===dest.database&&v.schema_name===dest.schema&&v.verified_version=== (/^(pro|enterprise)_[0-9a-f]{32}$/.test(t.slot)?'006-dynamic':'005+RLS')))throw Error('Tenant schema not verified');const data=await get(`/stores/${t.store_id}/products`);if(!Array.isArray(data.products)||data.products.some(p=>p.store_id!==t.store_id))throw Error('Tenant isolation failed');if(/^(pro|enterprise)_[0-9a-f]{32}$/.test(t.slot))count++;}
 console.log(`PASS ${active.length} active tenant routes; ${count} dynamic tenant(s) exercised.`);
 for(const tier of ['pro','enterprise'])if(!active.some(t=>t.tier===tier&&/_[0-9a-f]{32}$/.test(t.slot)))console.warn(`NOT EXERCISED: create a dynamic ${tier} tenant in Admin first.`);
 const env=localServiceEnv();const creds=JSON.parse(readFileSync(env.GP_STORAGE_CONFIG,'utf8')).identities[0].credentials[0];
 const unsigned=await fetch('http://127.0.0.1:8333/',{redirect:'error',signal:AbortSignal.timeout(10000)});if(![401,403].includes(unsigned.status))throw Error('S3 must reject unauthenticated bucket listing');
 const bucket='gp-smoke-'+randomUUID(), object='/'+bucket+'/check.txt', payload=Buffer.from('GreenPlus S3 smoke '+randomUUID());
 async function s3(method,path,body=Buffer.alloc(0)){const response=await fetch('http://127.0.0.1:8333'+path,{method,headers:s3Headers({method,path,body,access:creds.accessKey,secret:creds.secretKey,date:new Date()}),body:method==='PUT'?body:undefined,redirect:'error',signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error(`S3 ${method} failed: HTTP ${response.status}`);return response;}
 let created=false;try{await s3('PUT','/'+bucket);created=true;await s3('PUT',object,payload);const actual=Buffer.from(await(await s3('GET',object)).arrayBuffer());if(!actual.equals(payload))throw Error('S3 content mismatch');console.log('PASS S3 authenticated object write/read and unsigned access denial.');}finally{if(created){await s3('DELETE',object);await s3('DELETE','/'+bucket);console.log('Temporary S3 test data removed.');}}
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))main().catch(e=>{console.error(e.message);process.exitCode=1;});
