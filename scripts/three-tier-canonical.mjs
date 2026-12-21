/** Local-only canonical data-plane lifecycle; no cloud URLs, writes or volume deletion. */
import { spawnSync } from 'node:child_process';
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { pathToFileURL } from 'node:url';
import { ensureDockerSecrets } from './three-tier-secrets.mjs';
import { TARGETS, READ_TABLES, WRITE_TABLES, UUID, canonicalRoute } from '../docker/three-tier/canonical/contract.mjs';
import { catalogSql, dataSql, smokeSql } from '../docker/three-tier/canonical/sql.mjs';
const root=resolve(import.meta.dirname,'..'),dir=resolve(root,'docker/three-tier'),file=resolve(dir,'.env');
const services=['canonical-catalog-rest','canonical-shared-rest','canonical-enterprise-a-rest','canonical-enterprise-b-rest','canonical-gateway'];
const compose=['compose','--project-directory',dir,'--env-file',file,'-f',resolve(dir,'compose.yaml'),'-f',resolve(dir,'compose.full-schema.yaml'),'-f',resolve(dir,'compose.canonical.yaml'),'--profile','full-schema','--profile','canonical'];
const catalog={service:'catalog-db',db:'greenplus_catalog'};
const keys=['CANONICAL_REST_PASSWORD','CANONICAL_JWT_SECRET','CANONICAL_GATEWAY_KEY'];
export function ensureCanonicalSecrets(path,create=false){
  if(create)ensureDockerSecrets(path);
  if(!existsSync(path))throw Error('Canonical secrets not initialized; run npm run docker -- canonical up');
  const text=readFileSync(path,'utf8'),values={};
  for(const key of keys){const found=[...text.matchAll(new RegExp(`^${key}=([^\\r\\n]*)$`,'gm'))];if(found.length>1)throw Error('Duplicate canonical secret');if(!found.length){if(!create)throw Error('Missing canonical secret');values[key]=randomBytes(32).toString('hex');}else{values[key]=found[0][1].trim();if(!/^[a-f0-9]{64}$/.test(values[key]))throw Error('Invalid canonical secret format');}}
  if(new Set(Object.values(values)).size!==keys.length)throw Error('Canonical secrets must be independent');
  if(create){const missing=keys.filter(key=>!new RegExp(`^${key}=`, 'm').test(text));if(missing.length)appendFileSync(path,'\n'+missing.map(key=>`${key}=${values[key]}`).join('\n')+'\n',{mode:0o600});}
  return values;
}
function run(command,args,{input,capture=false,env=process.env,timeout=240000}={}){
  const r=spawnSync(command,args,{cwd:root,encoding:'utf8',input,env,timeout,windowsHide:true,maxBuffer:16*1024*1024,stdio:capture?['pipe','pipe','pipe']:[input===undefined?'ignore':'pipe','inherit','inherit']});
  if(r.error||r.status!==0){
    const detail=capture?r.stderr?.match(/(?:ERROR|FATAL):\s*([^\r\n]{1,200})/)?.[1]?.replace(/[a-f0-9]{64}/gi,'[redacted]'):undefined;
    throw Error(`${command} ${args[0]} failed (${r.error?.code??r.status})${detail?`: ${detail}`:''}; inspect local service logs. No volumes removed.`);
  }
  return r.stdout?.trim()??'';
}
let secrets;
function dockerEnv(){return {...process.env,...parseEnv(readFileSync(file,'utf8')),...secrets};}
function docker(args,opts={}){return run('docker',[...compose,...args],{...opts,env:dockerEnv()});}
function psql(target,sql,{password=false,capture=false}={}){
  // Pass secrets via psql stdin, not argv or console. Hex validation happens before use.
  const input=password?`\\set rest_password ${secrets.CANONICAL_REST_PASSWORD}\n${sql}`:sql;
  return docker(['exec','-T',target.service,'psql','-X','-q','-At','-v','ON_ERROR_STOP=1','-U','postgres','-d',target.db],{input,capture});
}
function full(mode){run(process.execPath,[resolve(root,'scripts/three-tier-full-schema.mjs'),...(mode==='check'?['--check']:[])],{timeout:1800000,env:dockerEnv()});}
function safety(){if(process.env.CI==='true'||process.env.VERCEL==='1'||process.env.NODE_ENV==='production')throw Error('Canonical operations require a local development host');run('docker',['version'],{capture:true,timeout:30000});const endpoint=process.env.DOCKER_HOST||run('docker',['context','inspect','--format','{{.Endpoints.docker.Host}}'],{capture:true,timeout:30000});if(!/^(?:unix:\/\/|npipe:\/\/)/.test(endpoint))throw Error('Only local Docker socket/Windows named-pipe contexts are allowed');}
async function ready(){const until=Date.now()+60000;for(;;){try{const r=await fetch('http://127.0.0.1:4200/ready',{headers:{'x-greenplus-canonical-key':secrets.CANONICAL_GATEWAY_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});const b=await r.json();if(r.ok&&b.status==='catalog-ready'&&b.scopes===5&&b.applicationParity===false){console.log('PASS canonical Catalog + JWT REST readiness in all five scopes, anonymous REST denied');return;}}catch{}if(Date.now()>=until)throw Error('Canonical gateway/catalog/REST scopes not ready');await new Promise(r=>setTimeout(r,1000));}}
function smoke(){for(const [key,target] of Object.entries(TARGETS))for(const schema of target.schemas){psql(target,smokeSql(key,schema,Array.from({length:8},()=>randomUUID())),{capture:true});console.log(`PASS ${key}/${schema}: transactional tenant read/write isolation and denied RPC/anonymous access (fixtures rolled back)`);}}
function verifyBinding(route){const target=TARGETS[route.databaseKey],schema=route.schema,store=route.storeId;if(!target||!target.schemas.includes(schema))throw Error('Use canonical dynamic activate for a dynamic slot');const filter=route.tier==='regular'?`store_id IS NULL`:`store_id IS DISTINCT FROM '${store}'::uuid`;const conditions=[`(SELECT count(*) FROM ${schema}.stores WHERE store_id='${store}' AND status='active')=1`,...(route.tier==='regular'?[]:[`(SELECT count(*) FROM ${schema}.stores)=1`]),...READ_TABLES.map(t=>`NOT EXISTS(SELECT 1 FROM ${schema}.${t} WHERE ${filter})`)];const result=psql(target,`SELECT CASE WHEN ${conditions.join(' AND ')} THEN 'PASS' ELSE 'FAIL' END;`,{capture:true});if(result!=='PASS')throw Error('Store not imported/active or scope contains invalid tenant rows. Binding refused.');}
function bind(args){const storeId=args.find(x=>x.startsWith('--store='))?.slice(8),tier=args.find(x=>x.startsWith('--tier='))?.slice(7),slot=args.find(x=>x.startsWith('--slot='))?.slice(7);if(!UUID.test(storeId??'')||args.some(x=>!/^--(store|tier|slot)=/.test(x)&&x!=='--apply')||new Set(args.map(x=>x.split('=')[0])).size!==args.length)throw Error('Use bind --store=<uuid> --tier=regular|pro|enterprise --slot=shared|pro_a|pro_b|enterprise_a|enterprise_b [--apply]');const route=canonicalRoute({store_id:storeId,tier,slot,status:'ACTIVE'},storeId);verifyBinding(route);console.log(`Verified store scope: ${route.databaseKey}/${route.schema}; ${args.includes('--apply')?'binding':'preview only'}`);if(!args.includes('--apply'))return;psql(catalog,`INSERT INTO canonical_catalog.tenant_registry(store_id,tier,slot,status) VALUES ('${storeId}','${tier}','${slot}','ACTIVE') ON CONFLICT(store_id) DO NOTHING;`);const result=psql(catalog,`SELECT tier||'|'||slot||'|'||status FROM canonical_catalog.tenant_registry WHERE store_id='${storeId}';`,{capture:true});if(result!==`${tier}|${slot}|ACTIVE`)throw Error('Existing binding differs; refusing silent reassignment');console.log('Canonical catalog binding verified. Not an application cutover.');}
function suspend(args){const store=args.find(x=>x.startsWith('--store='))?.slice(8);if(!UUID.test(store??'')||args.length!==2||!args.includes('--apply'))throw Error('Use suspend --store=<uuid> --apply');psql(catalog,`UPDATE canonical_catalog.tenant_registry SET status='SUSPENDED' WHERE store_id='${store}' AND status='ACTIVE';`);console.log('Canonical tenant suspended if active. No data deleted.');}
async function httpProbe(){const rows=psql(catalog,"SELECT store_id FROM canonical_catalog.tenant_registry WHERE status='ACTIVE' ORDER BY store_id;",{capture:true}).split(/\r?\n/).filter(Boolean);if(!rows.length){console.log('SKIP: no imported and bound canonical tenant; HTTP business probe not certified.');return false;}for(const store of rows){const base=`http://127.0.0.1:4200/v1/tenants/${store}/categories?limit=1`;const options={headers:{'x-greenplus-canonical-key':secrets.CANONICAL_GATEWAY_KEY},redirect:'error',signal:AbortSignal.timeout(15000)};const r=await fetch(base,options);const data=await r.json();if(!r.ok||!Array.isArray(data)||data.some(x=>x.store_id!==store))throw Error('Bound tenant HTTP smoke failed');const unauthorized=await fetch(base,{redirect:'error',signal:AbortSignal.timeout(8000)});if(unauthorized.status!==401)throw Error('Gateway authentication smoke failed');console.log(`PASS canonical gateway bound tenant ${store} (read-only HTTP + denied unauthenticated request)`);}return true;}
async function main(){const [action='plan',...args]=process.argv.slice(2);
 if(action==='rehearsal'){run(process.execPath,[resolve(root,'scripts/three-tier-canonical-source-rehearsal.mjs'),...args],{timeout:7200000});return;}
 if(action==='source'){run(process.execPath,[resolve(root,'scripts/three-tier-canonical-source-export.mjs'),...args],{timeout:7200000});return;}
 if(action==='media'){run(process.execPath,[resolve(root,'scripts/three-tier-canonical-media-transfer.mjs'),...args],{timeout:7200000});return;}
 if(action==='runtime'){run(process.execPath,[resolve(root,'scripts/three-tier-canonical-runtime.mjs'),...args],{timeout:7200000});return;}
 if(action==='backup'){run(process.execPath,[resolve(root,'scripts/three-tier-canonical-backup.mjs'),...args],{timeout:3600000});return;}
 if(action==='identity'){run(process.execPath,[resolve(root,'scripts/three-tier-canonical-identity.mjs'),...args],{timeout:1800000});return;}
 if(action==='dynamic'){run(process.execPath,[resolve(root,'scripts/three-tier-canonical-dynamic.mjs'),...args],{timeout:1800000});return;}
 if(action==='demo'){run(process.execPath,[resolve(root,'scripts/three-tier-canonical-demo.mjs'),...args],{timeout:7200000});return;}
 if(action==='plan'){console.table(Object.entries(TARGETS).map(([key,t])=>({key,service:t.service,db:t.db,schemas:t.schemas.join(', ')})));console.log(`Catalog DB: catalog-db/canonical_catalog; gateway 127.0.0.1:4200; ${READ_TABLES.length} tenant collections read, ${WRITE_TABLES.length} validated catalog writes; independent of Supabase. Full swap BLOCKED.`);return;}
 if(!['up','check','smoke','bind','suspend','cutover-check'].includes(action))throw Error('Use plan|up|check|smoke|bind|suspend|cutover-check');
 if(action==='cutover-check'){throw Error('Full application swap BLOCKED: full identity projection, transactional business integration, object migration, browser realtime and three-portal E2E not certified. Do not change production provider.');}
 safety();secrets=ensureCanonicalSecrets(file,action==='up');
 if(action==='up'){
  full('apply');
  // Avoid re-entering Compose's wait loop for an already owned healthy Catalog.
  let existingCatalog;
  try{existingCatalog=JSON.parse(run('docker',['inspect','--format','{"Config":{"Labels":{{json .Config.Labels}}},"State":{{json .State}}}','greenplus-three-tier-catalog-db-1'],{capture:true,timeout:10000}));}catch{}
  if(existingCatalog&&(existingCatalog.Config?.Labels?.['com.docker.compose.project']!=='greenplus-three-tier'||existingCatalog.Config?.Labels?.['com.docker.compose.service']!=='catalog-db'))throw Error('Unexpected Catalog container ownership');
  if(existingCatalog?.State?.Running&&existingCatalog.State.Health?.Status==='healthy'){
    if(psql(catalog,'SELECT 1;',{capture:true})!=='1')throw Error('Catalog SQL readiness failed');
    console.log('PASS: Reusing healthy Catalog database');
  }else{
    docker(['up','-d','--wait','--wait-timeout','180','catalog-db'],{timeout:240000});
  }
  psql(catalog,catalogSql(),{password:true,capture:true});for(const [key,target] of Object.entries(TARGETS))psql(target,dataSql(key),{password:true,capture:true});
  smoke();docker(['up','-d','--build','--wait','--wait-timeout','180',...services],{timeout:900000});await ready();await httpProbe();console.log('Canonical data-plane staging ready. Full application parity is NOT certified.');
 }else if(action==='check'){full('check');smoke();await ready();await httpProbe();console.log('PASS staging checks only; production cutover remains blocked.');}
 else if(action==='smoke'){full('check');smoke();await ready();await httpProbe();}
 else if(action==='bind'){full('check');bind(args);}
 else if(action==='suspend')suspend(args);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('BLOCKED:',e.message);process.exitCode=1;});
