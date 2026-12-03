// Local host worker: no listening port or mounted Docker socket; polls only the Docker catalog.
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {parseEnv} from './three-tier-connect-admin.mjs';
import {extrasArgs,localServiceEnv} from './docker-ops.mjs';
const root=resolve(import.meta.dirname,'..'),lab=resolve(root,'docker/three-tier');
const workerId=randomUUID(), version='006-dynamic', network='greenplus-three-tier_data-plane';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
let stopping=false, config;
const read=p=>readFileSync(resolve(lab,p),'utf8');
function run(args,{input,env=process.env,optional=false,timeout=180000}={}){const r=spawnSync('docker',args,{cwd:root,encoding:'utf8',input,env,timeout,maxBuffer:8*1024*1024,windowsHide:true});if(r.error||r.status!==0){if(optional)return null;throw Error(`Docker ${args[0]} failed`);}return r.stdout.trim();}
const compose=(args,opts)=>run(['compose','--project-directory',lab,...args],opts);
function catalog(sql){return compose(['exec','-T','catalog-db','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','greenplus_catalog'],{input:sql});}
function pg(container,db,sql,env=process.env){return run(['exec','-i',...(env.DEMO_POSTGREST_PASSWORD?['-e','DEMO_POSTGREST_PASSWORD']:[]),container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db],{input:sql,env});}
export function dynamicTarget(t){if(!uuid.test(t.store_id)||!['pro','enterprise'].includes(t.tier)||t.slot!==t.tier+'_'+t.store_id.replaceAll('-',''))throw Error('Invalid dynamic mapping');const key=t.slot.replaceAll('_','-');return {schema:t.tier==='pro'?t.slot:'public',db:t.tier==='pro'?'greenplus_demo':t.slot,dbContainer:t.tier==='pro'?null:`gp-db-${key}`,rest:`gp-rest-${key}`,volume:`gp-data-${key}`};}
// Only transform the reviewed static Docker demo SQL, not arbitrary user SQL or Supabase migrations.
export function schemaSql(t,{seed=true}={}){const {schema}=dynamicTarget(t);const transform=sql=>schema==='public'?sql:sql.replace(/\bpublic\./g,`${schema}.`).replace(/\bSCHEMA public\b/g,`SCHEMA ${schema}`).replace(/pg_catalog, public\b/g,`pg_catalog, ${schema}`).replace(/'public'/g,`'${schema}'`);
 const files=['002_product_category_slice.sql','003_inventory_orders.sql','004_payment_delivery_simulation.sql','005_rbac_audit_promotions.sql'];
 const body=files.map(f=>transform(read('sql/enterprise-a/'+f).replace(/^\s*(BEGIN|COMMIT);\s*$/gm,''))).join('\n');
 const rls=read('sql/catalog/002_business_rls.sql').replace(/^\s*(BEGIN|COMMIT);\s*$/gm,'').replace("ARRAY['public','pro_a','pro_b']",`ARRAY['${schema}']`);
 return `BEGIN;\nCREATE SCHEMA IF NOT EXISTS ${schema};\nREVOKE CREATE ON SCHEMA ${schema} FROM PUBLIC;\nCREATE TABLE IF NOT EXISTS ${schema}.products(product_id uuid PRIMARY KEY,store_id uuid NOT NULL,name text NOT NULL,price numeric(12,2) NOT NULL CHECK(price>=0));\nGRANT USAGE ON SCHEMA ${schema} TO web_anon;\n${body}\n${rls}\n${seed?`INSERT INTO ${schema}.products(product_id,store_id,name,price) VALUES('${t.store_id}','${t.store_id}','Demo starter item',12000) ON CONFLICT(product_id) DO NOTHING;`:""}\nCOMMIT;`;
}
function heartbeat(services){const data=services===undefined?'':`,services=${lit(JSON.stringify(services))}::jsonb`;const result=catalog(`UPDATE public.catalog_worker SET heartbeat=now()${data} WHERE singleton AND worker_id='${workerId}' RETURNING worker_id;`);if(result!==workerId)throw Error('Worker lease lost');}
function ownedContainer(name,tenant){const out=run(['inspect','--type','container',name],{optional:true});if(!out)return false;const c=JSON.parse(out)[0];if(c.Config.Labels?.['greenplus.tenant']!==tenant)throw Error('Container ownership conflict');if(!c.State.Running)run(['start',name]);return true;}
function ensureVolume(name,tenant,existing){const out=run(['volume','inspect',name],{optional:true});if(out){if(JSON.parse(out)[0].Labels?.['greenplus.tenant']!==tenant)throw Error('Volume ownership conflict');}else {if(existing)throw Error('Previously verified tenant volume is missing');run(['volume','create','--label',`greenplus.tenant=${tenant}`,name]);}}
async function provision(t){const target=dynamicTarget(t);let db=target.dbContainer;const dbKey=t.tier==='pro'?'shared':t.slot;const prior=catalog(`SELECT count(*) FROM public.storage_scope_versions WHERE database_key='${dbKey}' AND schema_name='${target.schema}';`);if(!['0','1'].includes(prior))throw Error('Invalid version history');
 if(db){ensureVolume(target.volume,t.store_id,prior==='1');if(!ownedContainer(db,t.store_id))run(['run','-d','--name',db,'--label',`greenplus.tenant=${t.store_id}`,'--network',network,'--memory','512m','--shm-size','128m','--log-opt','max-size=10m','--log-opt','max-file=2','--restart','unless-stopped','--mount',`type=volume,source=${target.volume},target=/var/lib/postgresql/data`,'-e','POSTGRES_PASSWORD','-e',`POSTGRES_DB=${target.db}`,'postgres:16-alpine'],{env:{...process.env,POSTGRES_PASSWORD:config.DEMO_POSTGRES_PASSWORD}});
  for(let i=0;i<40;i++){if(run(['exec',db,'pg_isready','-h','127.0.0.1','-U','postgres','-d',target.db],{optional:true,timeout:5000})!==null)break;if(i===39)throw Error('Database not ready');await delay(1000);}
  pg(db,target.db,"DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='web_anon') THEN CREATE ROLE web_anon NOLOGIN; END IF; END $$;\n\\getenv rest_password DEMO_POSTGREST_PASSWORD\n"+read('sql/auth/005_postgrest_authenticator.sql'),{...process.env,DEMO_POSTGREST_PASSWORD:config.DEMO_POSTGREST_PASSWORD});
 }else db=compose(['ps','-q','shared-db']);
 if(!db)throw Error('Shared database unavailable');heartbeat();if(prior==='1'&&pg(db,target.db,`SELECT to_regclass('${target.schema}.products') IS NOT NULL;`)!=='t')throw Error('Previously verified tenant schema is missing');pg(db,target.db,schemaSql(t,{seed:prior==='0'}));
 // Verify real role and RLS before any activation; do not use owner reads as evidence.
 const sentinel=randomUUID();const other=randomUUID();
 const checked=pg(db,target.db,`BEGIN; SET LOCAL ROLE web_anon; SELECT count(*) FROM ${target.schema}.products; SELECT set_config('request.headers','{"x-gp-tenant":"${t.store_id}"}',true); INSERT INTO ${target.schema}.products(product_id,store_id,name,price) VALUES('${sentinel}','${t.store_id}','isolation verification',1); SELECT count(*) FROM ${target.schema}.products WHERE product_id='${sentinel}' AND store_id='${t.store_id}'; DO $$ BEGIN IF EXISTS(SELECT 1 FROM ${target.schema}.products WHERE store_id<>'${t.store_id}') THEN RAISE EXCEPTION 'cross tenant read'; END IF; BEGIN INSERT INTO ${target.schema}.products(product_id,store_id,name,price) VALUES(gen_random_uuid(),'${other}','negative test',1); RAISE EXCEPTION 'cross tenant write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$; ROLLBACK;`).split('\n');
 if(checked[0]!=='0'||checked.at(-1)!=='1')throw Error('RLS verification failed');
 if(!ownedContainer(target.rest,t.store_id))run(['run','-d','--name',target.rest,'--label',`greenplus.tenant=${t.store_id}`,'--network',network,'--memory','128m','--log-opt','max-size=10m','--log-opt','max-file=2','--restart','unless-stopped','-e','PGRST_DB_URI','-e',`PGRST_DB_SCHEMAS=${target.schema}`,'-e','PGRST_DB_ANON_ROLE=web_anon','-e','PGRST_DB_POOL=3','postgrest/postgrest:v12.2.8'],{env:{...process.env,PGRST_DB_URI:`postgresql://greenplus_postgrest:${config.DEMO_POSTGREST_PASSWORD}@${target.dbContainer??'shared-db'}:5432/${target.db}`}});
 pg(db,target.db,"NOTIFY pgrst, 'reload schema';");
 // Probe from gateway container using only the validated server-owned name and exact tenant context.
 const probe=`const r=await fetch('http://${target.rest}:3000/products?select=store_id',{headers:{'Accept-Profile':'${target.schema}','x-gp-tenant':'${t.store_id}'},signal:AbortSignal.timeout(3000)});const a=await r.json();if(!r.ok||!Array.isArray(a)||a.some(x=>x.store_id!=='${t.store_id}'))process.exit(1);`;
 for(let i=0;i<30;i++){if(compose(['exec','-T','gateway','node','--input-type=module','-e',probe],{optional:true,timeout:5000})!==null)break;if(i===29)throw Error('REST verification failed');await delay(1000);}
 heartbeat();const databaseKey=t.tier==='pro'?'shared':t.slot;
 catalog(`BEGIN; INSERT INTO public.storage_scope_versions(database_key,schema_name,verified_version) VALUES('${databaseKey}','${target.schema}','${version}') ON CONFLICT(database_key,schema_name) DO UPDATE SET verified_version=EXCLUDED.verified_version,verified_at=now(); UPDATE public.tenant_registry SET status='ACTIVE',updated_at=now() WHERE store_id='${t.store_id}' AND status='PROVISIONING'; COMMIT;`);
 console.log(`Tenant ${t.store_id}: provisioned and verified (${t.tier})`);
}
function reconcileActive(){const tenants=JSON.parse(catalog("SELECT coalesce(json_agg(t),'[]') FROM (SELECT store_id,tier,slot FROM public.tenant_registry WHERE status='ACTIVE' AND slot ~ '^(pro|enterprise)_[0-9a-f]{32}$') t;"));for(const t of tenants){const target=dynamicTarget(t);const names=[target.rest,target.dbContainer].filter(Boolean);const ready=names.every(name=>{const result=run(['inspect','--type','container',name],{optional:true});if(!result)return false;const c=JSON.parse(result)[0];return c.Config.Labels?.['greenplus.tenant']===t.store_id&&c.State.Running;});if(!ready)catalog(`UPDATE public.tenant_registry SET status='PROVISIONING',updated_at=now() WHERE store_id='${t.store_id}' AND status='ACTIVE';`);}}
function stopDynamic(t){const target=dynamicTarget(t);for(const name of [target.rest,target.dbContainer].filter(Boolean)){const out=run(['inspect','--type','container',name],{optional:true});if(!out)continue;const c=JSON.parse(out)[0];if(c.Config.Labels?.['greenplus.tenant']!==t.store_id)throw Error('Container ownership conflict');if(c.State.Running)run(['stop',name]);}}
function listServices(){const raw=run(['ps','-a','--filter','label=com.docker.compose.project=greenplus-three-tier','--format','{{json .}}']);const dynamic=run(['ps','-a','--filter','label=greenplus.tenant','--format','{{json .}}']);return [raw,dynamic].flatMap(x=>x?x.split('\n').map(JSON.parse):[]).map(x=>({name:x.Names,state:x.State,status:x.Status,control:x.Names==='greenplus-three-tier-db-admin-1'?'db-admin':x.Names==='greenplus-three-tier-storage-1'?'storage':null}));}
function processCommand(job){if(!uuid.test(job.command_id)||!['db-admin','storage'].includes(job.service_key)||!['start','stop'].includes(job.action))throw Error('Invalid job');const claimed=catalog(`UPDATE public.catalog_service_commands SET status='RUNNING' WHERE command_id='${job.command_id}' AND status='QUEUED' RETURNING command_id;`);if(claimed!==job.command_id)return;let status='DONE';try{run([...extrasArgs,job.action,job.service_key],{env:localServiceEnv()});}catch{status='FAILED';}catalog(`UPDATE public.catalog_service_commands SET status='${status}',completed_at=now() WHERE command_id='${job.command_id}' AND status='RUNNING';`);}
// A lease held by another worker is a normal standby state, not a process failure.
// Never clear another worker's lease on startup; only the existing expiry rule can reclaim it.
export async function acquireWorkerLease({query=catalog,id=workerId,shouldStop=()=>stopping,sleep=delay,report=console.log,now=Date.now}={}){
 if(!uuid.test(id))throw Error('Invalid worker id');
 let nextReport=0;
 while(!shouldStop()){
  const lock=query(`UPDATE public.catalog_worker SET worker_id='${id}',heartbeat=now() WHERE singleton AND (worker_id IS NULL OR heartbeat<now()-interval '10 minutes') RETURNING worker_id;`);
  if(lock===id){report('Catalog worker lease acquired; automation ready.');return true;}
  if(now()>=nextReport){report('Another worker holds the lease. Standby: web/services stay online; retrying safely (stale leases expire after 10 minutes).');nextReport=now()+30000;}
  await sleep(3000);
 }
 return false;
}
async function main(){if(process.env.CI==='true'||process.env.NODE_ENV==='production')throw Error('Host worker is local-only');config=parseEnv(read('.env'));if(!/^[a-zA-Z0-9_-]{32,}$/.test(config.DEMO_POSTGREST_PASSWORD??'')||!config.DEMO_POSTGRES_PASSWORD)throw Error('Docker credentials missing');
 for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{stopping=true;});
 // IPC enables cooperative shutdown on Windows, where child.kill() is not graceful.
 if(process.connected){process.on('message',msg=>{if(msg==='greenplus:stop')stopping=true;});process.on('disconnect',()=>{stopping=true;});}
 if(!await acquireWorkerLease())return;
 try{reconcileActive();catalog("UPDATE public.catalog_service_commands SET status='FAILED',completed_at=now() WHERE status='RUNNING';");while(!stopping){heartbeat(listServices());const pending=JSON.parse(catalog("SELECT coalesce(json_agg(t),'[]') FROM (SELECT store_id,name,tier,slot FROM public.tenant_registry WHERE status='PROVISIONING' AND slot ~ '^(pro|enterprise)_[0-9a-f]{32}$' ORDER BY created_at LIMIT 1) t;"));for(const t of pending){try{await provision(t);}catch{if(uuid.test(t.store_id))catalog(`UPDATE public.tenant_registry SET status='FAILED',updated_at=now() WHERE store_id='${t.store_id}' AND status='PROVISIONING';`);console.error('Tenant provisioning failed; resources retained.');}}const stopped=JSON.parse(catalog("SELECT coalesce(json_agg(t),'[]') FROM (SELECT store_id,tier,slot FROM public.tenant_registry WHERE status IN ('SUSPENDED','OFFBOARDED') AND updated_at<now()-interval '30 seconds' AND slot ~ '^(pro|enterprise)_[0-9a-f]{32}$') t;"));for(const t of stopped){try{stopDynamic(t);}catch{console.error('Tenant resource stop failed; retrying next poll.');}}const jobs=JSON.parse(catalog("SELECT coalesce(json_agg(t),'[]') FROM (SELECT command_id,service_key,action FROM public.catalog_service_commands WHERE status='QUEUED' ORDER BY requested_at LIMIT 1) t;"));for(const j of jobs)processCommand(j);await delay(3000);}}finally{try{catalog(`UPDATE public.catalog_worker SET worker_id=NULL,heartbeat=NULL WHERE worker_id='${workerId}';`);}catch{}}
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))main().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>{if(process.connected)process.disconnect();});
