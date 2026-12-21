/** Local operator lifecycle. No Docker socket in the application or gateway. */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { dynamicTarget, READ_TABLES, UUID } from '../docker/three-tier/canonical/contract.mjs';
import { dataSql, smokeSql } from '../docker/three-tier/canonical/sql.mjs';
import { canonicalJwt } from '../docker/three-tier/canonical/gateway.mjs';
import { dynamicMigrationPlan, buildCanonicalVerificationCopySql } from './three-tier-full-schema.mjs';
import { ensureCanonicalSecrets } from './three-tier-canonical.mjs';
const root=resolve(import.meta.dirname,'..'),envFile=resolve(root,'docker/three-tier/.env');
const network='greenplus-three-tier_canonical-plane', catalog='greenplus-three-tier-catalog-db-1', gateway='greenplus-three-tier-canonical-gateway-1';
const capture={encoding:'utf8',maxBuffer:32*1024*1024,timeout:240000,windowsHide:true};
const literal=x=>`'${String(x).replaceAll("'","''")}'`;
export function dynamicPlan(store,tier){const t=dynamicTarget(store,tier);return {...t,store,tier,volume:tier==='enterprise'?`${t.service}-data`:null,migrations:dynamicMigrationPlan(t.schema).length};}
function run(args,{input,env=process.env,allowMissing=false}={}){
 const r=spawnSync('docker',args,{...capture,input,env});
 if(r.error||r.status!==0){if(allowMissing&&!r.error&&/No such (object|container|volume)/i.test(r.stderr??''))return null;throw Error(`Docker ${args[0]} failed (${r.error?.code??r.status}); inspect local logs; no resource deleted`);}return r.stdout.trim();
}
function safeHost(){if(process.env.CI==='true'||process.env.VERCEL==='1'||process.env.NODE_ENV==='production')throw Error('Local operator only');const endpoint=process.env.DOCKER_HOST||run(['context','inspect','--format','{{.Endpoints.docker.Host}}']);if(!/^(unix:\/\/|npipe:\/\/)/.test(endpoint))throw Error('Local Docker socket only');run(['version']);const n=JSON.parse(run(['network','inspect',network]))[0];if(!n.Internal||n.Labels?.['com.docker.compose.project']!=='greenplus-three-tier')throw Error('Canonical private network missing or wrong owner');}
function psql(container,db,sql){return run(['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db],{input:sql});}
const cat=sql=>psql(catalog,'greenplus_catalog',sql);
function registry(p){return cat(`SELECT tier||'|'||slot||'|'||status FROM canonical_catalog.tenant_registry WHERE store_id=${literal(p.store)};`);}
function labels(p,kind){return {'com.docker.compose.project':'greenplus-three-tier','com.greenplus.canonical-tenant':p.store,'com.greenplus.canonical-kind':kind};}
function labelArgs(p,kind){return Object.entries(labels(p,kind)).flatMap(([k,v])=>['--label',`${k}=${v}`]);}
function assertOwner(meta,p,kind){const actual=meta.Config?.Labels??meta.Labels??{};if(Object.entries(labels(p,kind)).some(([k,v])=>actual[k]!==v))throw Error('Existing resource ownership mismatch; refusing reuse');}
function ensureVolume(p){const raw=run(['volume','inspect',p.volume],{allowMissing:true});if(raw){assertOwner(JSON.parse(raw)[0],p,'volume');return;}run(['volume','create',...labelArgs(p,'volume'),p.volume]);}
function ensureContainer(name,p,kind,image,args,env){const raw=run(['container','inspect',name],{allowMissing:true});if(raw){const m=JSON.parse(raw)[0];assertOwner(m,p,kind);if(m.Config.Image!==image||!m.NetworkSettings.Networks[network]||Object.keys(m.HostConfig.PortBindings??{}).length)throw Error('Existing canonical container config drift');if(kind==='db'&&!m.Mounts.some(x=>x.Name===p.volume&&x.Destination==='/var/lib/postgresql/data'))throw Error('Canonical volume mismatch');if(!m.State.Running)run(['start',name]);return;}run(['run','-d','--name',name,'--network',network,'--restart','unless-stopped',...labelArgs(p,kind),...args,image],{env});}
async function waitDb(p){for(let i=0;i<45;i++){try{const v=psql(p.service,p.db,"SELECT current_setting('server_version_num')::int;");if(Number(v)>=170000&&Number(v)<180000)return;throw Error('PG17 required');}catch(e){if(i===44)throw e;await new Promise(r=>setTimeout(r,1000));}}}
export function dynamicMigrationSql(p,plan=dynamicMigrationPlan(p.schema)){
 const schema=p.schema;
 if(!['public','gp_control'].includes(schema)&&!/^pro_[a-f0-9]{32}$/.test(schema))throw Error('Invalid dynamic schema');
 // Entire new scope + separate checksum ledger commits atomically. A retry checks the exact ledger first.
 return `BEGIN;\nSELECT pg_advisory_xact_lock(hashtextextended(${literal('gp-dynamic:'+schema)},0));\nCREATE SCHEMA IF NOT EXISTS greenplus_meta;\nREVOKE ALL ON SCHEMA greenplus_meta FROM PUBLIC,anon,authenticated;\nCREATE TABLE IF NOT EXISTS greenplus_meta.dynamic_schema_migrations(scope text NOT NULL,migration text NOT NULL,source_sha256 text NOT NULL, PRIMARY KEY(scope,migration));\nDO $guard$ BEGIN IF EXISTS(SELECT 1 FROM greenplus_meta.dynamic_schema_migrations WHERE scope=${literal(schema)}) OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=${literal(schema)} AND c.relkind IN ('r','p','v','m')) THEN RAISE EXCEPTION 'Scope already has data/history; inspect before retry'; END IF; END $guard$;\nCREATE SCHEMA IF NOT EXISTS "${schema}";\n${plan.map(m=>m.sql+'\nINSERT INTO greenplus_meta.dynamic_schema_migrations VALUES('+[schema,m.name,m.sha256].map(literal).join(',')+');').join('\n')}\nCOMMIT;`;
}
// Allow only a verified prefix of the pinned ledger, never rewrite history.
export function dynamicPendingMigrationSql(schema, actual, plan=dynamicMigrationPlan(schema)){
 if(!['public','gp_control'].includes(schema)&&!/^pro_[a-f0-9]{32}$/.test(schema))throw Error('Invalid dynamic schema');
 const rows=actual.split(/\r?\n/).filter(Boolean);
 const expected=plan.map(m=>`${m.name}|${m.sha256}`);
 if(!rows.length||rows.length>expected.length||rows.some((r,i)=>r!==expected[i]))throw Error('Dynamic migration history drift');
 if(rows.length===expected.length)return '';
 const scope=literal(schema), ledger=rows.join('\n');
 return `BEGIN;\nSELECT pg_advisory_xact_lock(hashtextextended(${literal('gp-dynamic:'+schema)},0));\nDO $guard$ BEGIN IF (SELECT string_agg(migration||'|'||source_sha256, E'\\n' ORDER BY migration) FROM greenplus_meta.dynamic_schema_migrations WHERE scope=${scope}) IS DISTINCT FROM ${literal(ledger)} THEN RAISE EXCEPTION 'Dynamic history changed; retry'; END IF; END $guard$;\n${plan.slice(rows.length).map(m=>m.sql+'\nINSERT INTO greenplus_meta.dynamic_schema_migrations VALUES('+[schema,m.name,m.sha256].map(literal).join(',')+');').join('\n')}\nCOMMIT;`;
}
function migrate(p,secrets){
 psql(p.service,p.db,readFileSync(resolve(root,'docker/three-tier/full-schema/bootstrap.sql'),'utf8'));
 psql(p.service,p.db,"DO $$BEGIN IF NOT EXISTS(SELECT FROM pg_publication WHERE pubname='supabase_realtime') THEN CREATE PUBLICATION supabase_realtime; END IF; END$$;");
 const plan=dynamicMigrationPlan(p.schema),has=psql(p.service,p.db,"SELECT to_regclass('greenplus_meta.dynamic_schema_migrations') IS NOT NULL;");
 const actual=has==='t'?psql(p.service,p.db,`SELECT migration||'|'||source_sha256 FROM greenplus_meta.dynamic_schema_migrations WHERE scope=${literal(p.schema)} ORDER BY migration;`):'';
 const expected=plan.map(m=>`${m.name}|${m.sha256}`).join('\n');
 if(!actual)psql(p.service,p.db,dynamicMigrationSql(p,plan));
 else if(actual!==expected){const pending=dynamicPendingMigrationSql(p.schema,actual,plan);if(pending)psql(p.service,p.db,pending);}
 if(psql(p.service,p.db,buildCanonicalVerificationCopySql(p.schema))!=='PASS')throw Error('Dynamic schema verification failed');
 psql(p.service,p.db,`\\set rest_password ${secrets.CANONICAL_REST_PASSWORD}\n`+dataSql(p.databaseKey,[p.schema]));
 psql(p.service,p.db,smokeSql(p.databaseKey,p.schema,Array.from({length:8},()=>randomUUID())));
}
async function probe(p,secrets){
 // Test real REST from the gateway's private network, with claims and anonymous denial.

 const code=`let s='';for await(const c of process.stdin)s+=c;const x=JSON.parse(s);const h={'Accept-Profile':x.schema};const r=await fetch(x.url,{headers:{...h,Authorization:'Bearer '+x.token},signal:AbortSignal.timeout(5000)});const a=await fetch(x.url,{headers:h,signal:AbortSignal.timeout(5000)});if(!r.ok||![401,403,404].includes(a.status))process.exit(1);const rows=await r.json();if(!Array.isArray(rows)||rows.some(v=>v.store_id!==x.store))process.exit(1);console.log(JSON.stringify(rows));`;
 for(let i=0;i<30;i++){try{const token=canonicalJwt({storeId:p.store,databaseKey:p.databaseKey,schema:p.schema},false,secrets.CANONICAL_JWT_SECRET);const input=JSON.stringify({url:`http://${p.rest}:3000/stores?select=store_id,status&limit=2`,schema:p.schema,token,store:p.store});return JSON.parse(run(['exec','-i',gateway,'node','--input-type=module','-e',code],{input}));}catch(e){if(i===29)throw e;await new Promise(r=>setTimeout(r,500));}}
}
async function provision(p,secrets,env){
 cat(`INSERT INTO canonical_catalog.tenant_registry(store_id,tier,slot,status) VALUES (${[p.store,p.tier,p.slot,'PROVISIONED'].map(literal).join(',')}) ON CONFLICT(store_id) DO NOTHING;`);
 if(registry(p)!==`${p.tier}|${p.slot}|PROVISIONED`)throw Error('Existing active/suspended or incompatible binding; use check/activate, not provision');
 if(p.tier==='enterprise'){
  ensureVolume(p);ensureContainer(p.service,p,'db','postgres:17-alpine',['--memory','512m','--shm-size','128m','--mount',`type=volume,source=${p.volume},target=/var/lib/postgresql/data`,'--env','POSTGRES_PASSWORD','--env','POSTGRES_DB=greenplus_tenant','--env','POSTGRES_USER=postgres'],{...process.env,POSTGRES_PASSWORD:env.DEMO_POSTGRES_PASSWORD});
 }
 await waitDb(p);migrate(p,secrets);
 const host=p.tier==='pro'?'full-shared-db':p.service;
 const restEnv={...process.env,PGRST_DB_URI:`postgresql://greenplus_canonical_rest:${secrets.CANONICAL_REST_PASSWORD}@${host}:5432/${p.db}`,PGRST_DB_SCHEMAS:p.schema,PGRST_DB_ANON_ROLE:'greenplus_canonical_anon',PGRST_DB_EXTRA_SEARCH_PATH:'extensions',PGRST_JWT_SECRET:secrets.CANONICAL_JWT_SECRET,PGRST_JWT_AUD:'greenplus-canonical',PGRST_DB_POOL:'5'};
 ensureContainer(p.rest,p,'rest','postgrest/postgrest:v12.2.8',['--memory','128m',...Object.keys(restEnv).filter(k=>k.startsWith('PGRST_')).flatMap(k=>['--env',k])],restEnv);
 await probe(p,secrets);console.log('PASS dynamic scope migrations, RLS transaction, signed REST + anonymous denial. PROVISIONED only; import and activate separately.');
}
async function check(p,secrets,activate=false,allowSuspended=false){
 const state=registry(p);if(!['PROVISIONED','SUSPENDED','ACTIVE'].some(s=>state===`${p.tier}|${p.slot}|${s}`))throw Error('Missing or mismatched registry');
 if(p.tier==='enterprise')assertOwner(JSON.parse(run(['container','inspect',p.service]))[0],p,'db');
 assertOwner(JSON.parse(run(['container','inspect',p.rest]))[0],p,'rest');
 const plan=dynamicMigrationPlan(p.schema),actual=psql(p.service,p.db,`SELECT migration||'|'||source_sha256 FROM greenplus_meta.dynamic_schema_migrations WHERE scope=${literal(p.schema)} ORDER BY migration;`);
 if(actual!==plan.map(m=>`${m.name}|${m.sha256}`).join('\n')||psql(p.service,p.db,buildCanonicalVerificationCopySql(p.schema))!=='PASS')throw Error('Dynamic migration/schema drift');
 psql(p.service,p.db,smokeSql(p.databaseKey,p.schema,Array.from({length:8},()=>randomUUID())));
 const rows=await probe(p,secrets);
 if(activate&&!allowSuspended&&state.endsWith('|SUSPENDED'))throw Error('Suspended tenant requires explicit activation');
 if(activate){const allowed=allowSuspended?"'PROVISIONED','SUSPENDED'":"'PROVISIONED'";const q=`"${p.schema}"`,s=literal(p.store),conditions=[`(SELECT count(*) FROM ${q}.stores WHERE store_id=${s} AND status='active')=1`,`(SELECT count(*) FROM ${q}.stores)=1`,...READ_TABLES.map(t=>`NOT EXISTS(SELECT 1 FROM ${q}.${t} WHERE store_id IS DISTINCT FROM ${s}::uuid)`)];if(rows.length!==1||rows[0].status!=='active'||psql(p.service,p.db,`SELECT CASE WHEN ${conditions.join(' AND ')} THEN 'PASS' ELSE 'FAIL' END;`)!=='PASS')throw Error('Tenant data missing or contaminated; activation refused');cat(`UPDATE canonical_catalog.tenant_registry SET status='ACTIVE' WHERE store_id=${s} AND tier=${literal(p.tier)} AND slot=${literal(p.slot)} AND status IN (${allowed});`);if(registry(p)!==`${p.tier}|${p.slot}|ACTIVE`)throw Error('Activation not verified');}
 console.log(`PASS dynamic tenant ${p.store}: ${activate?'ACTIVE':state.split('|').at(-1)}; application parity not certified.`);
}
// Apply updated canonical grants/RPCs only after the tenant is non-routable.
export function canUpgradeDynamic(state,p){return ['PROVISIONED','SUSPENDED'].some(s=>state===`${p.tier}|${p.slot}|${s}`);}
async function upgrade(p,secrets){
 if(!canUpgradeDynamic(registry(p),p))throw Error('Suspend active tenant before upgrade; no automatic activation');
 if(p.tier==='enterprise'){const db=JSON.parse(run(['container','inspect',p.service]))[0];assertOwner(db,p,'db');if(!db.State.Running)run(['start',p.service]);}
 const rest=JSON.parse(run(['container','inspect',p.rest]))[0];assertOwner(rest,p,'rest');
 await waitDb(p);
 const plan=dynamicMigrationPlan(p.schema),actual=psql(p.service,p.db,`SELECT migration||'|'||source_sha256 FROM greenplus_meta.dynamic_schema_migrations WHERE scope=${literal(p.schema)} ORDER BY migration;`);
 const pending=dynamicPendingMigrationSql(p.schema,actual,plan);if(pending)psql(p.service,p.db,pending);
 if(psql(p.service,p.db,buildCanonicalVerificationCopySql(p.schema))!=='PASS')throw Error('Dynamic migration/schema drift');
 psql(p.service,p.db,`\\set rest_password ${secrets.CANONICAL_REST_PASSWORD}\n`+dataSql(p.databaseKey,[p.schema]));
 run([rest.State.Running?'restart':'start',p.rest]);
 await check(p,secrets);
 console.log('PASS canonical DDL upgrade; tenant remains non-routable until explicit activation.');
}
async function main(){const [action='plan',...args]=process.argv.slice(2);const store=args.find(x=>x.startsWith('--store='))?.slice(8),tier=args.find(x=>x.startsWith('--tier='))?.slice(7);if(!['plan','provision','check','activate','activate-provisioned','resume','upgrade'].includes(action)||!UUID.test(store??'')||!['pro','enterprise'].includes(tier)||args.some(x=>!/^--(store|tier)=/.test(x)&&x!=='--apply')||new Set(args.map(x=>x.split('=')[0])).size!==args.length)throw Error('Use plan|provision|check|activate|activate-provisioned|resume|upgrade --store=<lowercase-uuid> --tier=pro|enterprise [--apply]');const p=dynamicPlan(store,tier);console.log(JSON.stringify(p,null,2));if(action==='plan'||(['provision','activate','activate-provisioned','resume','upgrade'].includes(action)&&!args.includes('--apply')))return;safeHost();const secrets=ensureCanonicalSecrets(envFile),env=parseEnv(readFileSync(envFile,'utf8'));if(action==='provision')await provision(p,secrets,env);else if(action==='upgrade')await upgrade(p,secrets);else if(action==='resume'){if(!['ACTIVE','PROVISIONED','SUSPENDED'].some(s=>registry(p)===`${p.tier}|${p.slot}|${s}`))throw Error('Missing registry');if(p.tier==='enterprise'){assertOwner(JSON.parse(run(['container','inspect',p.service]))[0],p,'db');run(['start',p.service]);}await waitDb(p);assertOwner(JSON.parse(run(['container','inspect',p.rest]))[0],p,'rest');run(['start',p.rest]);await check(p,secrets);}else await check(p,secrets,['activate','activate-provisioned'].includes(action),action==='activate');}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('BLOCKED: '+e.message);process.exitCode=1;});
