import { spawnSync, fork } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, isAbsolute } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import {homedir} from 'node:os';
import {parseEnv} from 'node:util';
const root=resolve(import.meta.dirname,'..'), lab=resolve(root,'docker/three-tier');
export function runNode(script,args=[]){const r=spawnSync(process.execPath,[resolve(root,script),...args],{cwd:root,stdio:'inherit',timeout:1800000,windowsHide:true});if(r.error||r.status!==0)throw Error(`${script} failed (${r.status??r.error?.code})`);}
export function docker(args,options={}){const r=spawnSync('docker',args,{cwd:root,stdio:'inherit',timeout:900000,windowsHide:true,...options});if(r.error||r.status!==0)throw Error('Docker command failed: '+args[0]);return r.stdout??'';}
const token=()=>randomBytes(32).toString('hex');
export function localServiceEnv({create=true}={}){
 const configured=process.env.GREENPLUS_LOCAL_DATA_DIR || (process.platform==='win32'?'F:/GreenPlusData':resolve(homedir(),'GreenPlusData'));
 if(!isAbsolute(configured)||configured.includes('\n')||configured.includes('\r'))throw Error('Use an absolute GREENPLUS_LOCAL_DATA_DIR');
 // Refuse to create storage on a missing drive or silently fall back to C:.
 if(process.platform==='win32'&&!existsSync(configured.slice(0,3)))throw Error('Configured data drive is unavailable');
 const data=resolve(configured), secrets=resolve(data,'local-services');if(create)mkdirSync(secrets,{recursive:true});
 const path=resolve(secrets,'credentials.json'), storage=resolve(data,'object-storage');if(create)mkdirSync(storage,{recursive:true});else if(!existsSync(path)||!existsSync(storage)||!existsSync(resolve(secrets,'s3.json')))throw Error('Local services not prepared. Run npm run update first.');
 if(create&&!existsSync(path))writeFileSync(path,JSON.stringify({email:'local-admin@example.com',pgadmin:token(),access:token(),secret:token()},null,2),{mode:0o600,flag:'wx'});
 const c=JSON.parse(readFileSync(path,'utf8'));
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)||![c.pgadmin,c.access,c.secret].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))throw Error('Invalid local service credentials');
 const s3=resolve(secrets,'s3.json');
 const expected={identities:[{name:'greenplus-local',credentials:[{accessKey:c.access,secretKey:c.secret}],actions:['Admin','Read','Write','List','Tagging']}]};if(create&&!existsSync(s3))writeFileSync(s3,JSON.stringify(expected,null,2),{mode:0o600,flag:'wx'});else if(JSON.stringify(JSON.parse(readFileSync(s3,'utf8')))!==JSON.stringify(expected))throw Error('S3 config differs from managed credentials; review manually');
 const http=resolve(secrets,'storage-http.json');if(create&&!existsSync(http))writeFileSync(http,JSON.stringify({access:c.access,secret:c.secret,key:token()},null,2),{mode:0o600,flag:'wx'});if(!existsSync(http))throw Error('Storage HTTP gateway not prepared; run npm run update');const h=JSON.parse(readFileSync(http,'utf8'));if(h.access!==c.access||h.secret!==c.secret||! /^[a-f0-9]{64}$/.test(h.key??'')||[c.access,c.secret].includes(h.key))throw Error('Storage HTTP credential drift');
 return {...process.env,GP_DB_ADMIN_EMAIL:c.email,GP_DB_ADMIN_PASSWORD:c.pgadmin,GP_STORAGE_DIR:storage,GP_STORAGE_CONFIG:s3,GP_STORAGE_HTTP_CONFIG:http};
}
export const labArgs=['compose','--project-directory',lab,'-f',resolve(lab,'compose.yaml')];
export const extrasArgs=['compose','--project-name','greenplus-services','--project-directory',lab,'-f',resolve(lab,'compose.db-admin.yaml'),'-f',resolve(lab,'compose.storage.yaml'),'--profile','db-admin','--profile','storage'];
function aiSourceHash(){
 const source=resolve(root,'services/ai-assist');
 const pythonFiles=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
  const path=resolve(directory,entry.name);
  return entry.isDirectory()?pythonFiles(path):entry.isFile()&&entry.name.endsWith('.py')?[path]:[];
 });
 const files=[resolve(source,'Dockerfile'),resolve(source,'requirements.txt'),...pythonFiles(resolve(source,'app'))].sort();
 const hash=createHash('sha256');
 for(const path of files)hash.update(path.slice(source.length+1)).update('\0').update(readFileSync(path)).update('\0');
 return hash.digest('hex');
}
export function aiComposeEnvironment(){
 const file=existsSync(resolve(root,'.env.local'))?parseEnv(readFileSync(resolve(root,'.env.local'),'utf8')):{};
 return {...file,...process.env,GREENPLUS_AI_SOURCE_HASH:aiSourceHash()};
}
const AI_CONTAINER_ENV=[
 ['AI_SERVICE_KEY','GREENPLUS_AI_SERVICE_KEY'],
 ['AI_LLM_URL','AI_LLM_URL'],
 ['AI_LLM_KEY','AI_LLM_KEY'],
 ['AI_LLM_MODEL','AI_LLM_MODEL'],
];
export function aiRuntimeConfigurationMatches(containerEnv,containerLabels,configuredEnv){
 const current=new Map((containerEnv??[]).map(entry=>{const index=entry.indexOf('=');return index<0?[entry,'']:[entry.slice(0,index),entry.slice(index+1)];}));
 return AI_CONTAINER_ENV.every(([containerKey,configuredKey])=>(current.get(containerKey)??'')===(configuredEnv[configuredKey]??''))&&
  containerLabels?.['com.greenplus.ai-source-hash']===configuredEnv.GREENPLUS_AI_SOURCE_HASH;
}
export function aiConfigured(){const env=aiComposeEnvironment(),key=env.GREENPLUS_AI_SERVICE_KEY;return !!key&&Buffer.byteLength(key)>=32&&env.GREENPLUS_AI_RUNTIME!=='serverless';}
// Retire only known legacy service containers; never remove named volumes or bind data.
export function retireLegacyServices(keys,{runDocker=docker}={}){
 const capture={encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000};
 const rows=runDocker(['ps','-a','--format','{{json .}}'],capture).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
 const names={ 'db-admin':'greenplus-three-tier-db-admin-1',storage:'greenplus-three-tier-storage-1','ai-assist':'greenplus-ai-assist-1' };
 for(const key of keys){const name=names[key];if(!name)throw Error('Unknown legacy service');if(!rows.some(x=>x.Names===name))continue;
  const meta=JSON.parse(runDocker(['inspect',name],capture))[0];const labels=meta.Config?.Labels??{};
  if(labels['com.docker.compose.project']!==(key==='ai-assist'?'greenplus':'greenplus-three-tier')||labels['com.docker.compose.service']!==key)throw Error('Legacy container ownership mismatch: '+name);
  if(key==='db-admin'&&!meta.Mounts?.some(m=>m.Type==='volume'&&m.Name==='greenplus-three-tier_db_admin_data'&&m.Destination==='/var/lib/pgadmin'))throw Error('Unexpected pgAdmin mount; back up before moving');
  if(key==='storage'&&!meta.Mounts?.some(m=>m.Type==='bind'&&m.Destination==='/data'))throw Error('Unexpected storage mount; back up before moving');
  if(meta.State?.Running)runDocker(['stop','-t','60',name]);runDocker(['rm',name]);
 }
}
export function startExtras(){const env=localServiceEnv();retireLegacyServices(['db-admin','storage']);docker(['volume','create','greenplus-three-tier_db_admin_data']);docker([...extrasArgs,'up','-d','--build','db-admin','storage','storage-gateway'],{env});console.log('pgAdmin http://127.0.0.1:5055 | S3 http://127.0.0.1:8333 | Media http://127.0.0.1:8340. Credentials: GREENPLUS_LOCAL_DATA_DIR/local-services/credentials.json (not printed).');if(aiConfigured())prepareAI();else console.log('AI Docker not started: configure private AI key or use serverless.');}

const fullArgs=[...labArgs,'-f',resolve(lab,'compose.full-schema.yaml'),'--profile','full-schema'];
export const canonicalArgs=[...fullArgs,'-f',resolve(lab,'compose.canonical.yaml'),'--profile','canonical','--profile','identity'];
export const aiArgs=['compose','--project-name','greenplus-services','--env-file','.env.local','-f','docker-compose.ai.yml'];
const baseStages=[
 ['catalog-db','shared-db','enterprise-a-db','enterprise-b-db','full-shared-db','full-enterprise-a-db','full-enterprise-b-db'],
 ['catalog-rest','shared-rest','enterprise-a-rest','enterprise-b-rest'],
 ['gateway'],
];
export function existingServicePlan(withAI=false,withExtras=true){return [{args:fullArgs,stages:baseStages},...(withExtras?[{args:extrasArgs,stages:[['db-admin','storage'],['storage-gateway']]}]:[]),...(withAI?[{args:aiArgs,stages:[['ai-assist']]}]:[])];}
export function canonicalExistingServicePlan(withAI=false,withExtras=true){return [
 {args:canonicalArgs,stages:[
  ['catalog-db','full-shared-db','full-enterprise-a-db','full-enterprise-b-db'],
  ['canonical-catalog-rest','canonical-shared-rest','canonical-enterprise-a-rest','canonical-enterprise-b-rest','canonical-identity-rest'],
  ['canonical-gateway'],
 ]},
 ...(withExtras?[{args:extrasArgs,stages:[['db-admin','storage'],['storage-gateway']]}]:[]),
 ...(withAI?[{args:aiArgs,stages:[['ai-assist']]}]:[]),
];}
export function resolveExistingServices(output,services,{onMissing='Run the appropriate Docker prepare command.'}={}){
 const lines=output.trim();const rows=!lines?[]:lines.startsWith('[')?JSON.parse(lines):lines.split(/\r?\n/).map(line=>JSON.parse(line));
 return services.map(service=>{const matches=rows.filter(r=>r.Service===service);if(matches.length!==1||! /^[a-f0-9]{12,64}$/i.test(matches[0].ID??''))throw Error(`Missing or ambiguous existing service: ${service}. ${onMissing}`);return {service,id:matches[0].ID};});
}
export async function startExisting({runDocker=docker,withAI=aiConfigured(),withExtras=true,canonical=false,env,waitMs=150000,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const servicePlan=canonical?canonicalExistingServicePlan(withAI,withExtras):existingServicePlan(withAI,withExtras);
 const plans=servicePlan.map(({args,stages})=>{
  const planEnv=args===aiArgs?aiComposeEnvironment():args===extrasArgs?(env??localServiceEnv({create:false})):env;
  const capture={...(planEnv?{env:planEnv}:{}),encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000};
  const output=runDocker([...args,'ps','--all','--format','json',...stages.flat()],capture);
  return {stages:stages.map(services=>resolveExistingServices(output,services)),env:planEnv,capture};
 });
 // Resolve every required container before starting anything. Never invoke compose up or one-shot SQL jobs.
 for(const {stages,env:planEnv,capture} of plans)for(const stage of stages){
  const ids=stage.map(x=>x.id);
  const inspect=()=>runDocker(['inspect','--format','{{json .State}}',...ids],capture).trim().split(/\r?\n/).map(x=>JSON.parse(x));
  let states=inspect();if(states.length!==ids.length)throw Error('Unexpected Docker inspect result');
  const ready=states=>states.length===ids.length&&states.every(s=>s.Running&&!s.Paused&&(!s.Health||s.Health.Status==='healthy'));
  if(ready(states))continue;
  if(states.some(s=>s.Paused||s.Dead))throw Error('Docker service paused/dead; inspect Docker Desktop before retrying.');
  const stopped=ids.filter((_,i)=>!states[i].Running&&!states[i].Restarting);
  if(stopped.length)runDocker(['start',...stopped],{...(planEnv?{env:planEnv}:{}),timeout:90000});
  const deadline=Date.now()+waitMs;
  for(;;){states=inspect();if(ready(states))break;
   if(states.some(s=>s.Dead||(!s.Running&&!s.Restarting&&s.Status==='exited')))throw Error(`Service exited: ${stage.map(x=>x.service).join(', ')}. Inspect logs; run npm run update if configuration changed.`);
   if(Date.now()>=deadline)throw Error(`Services not ready: ${stage.map(x=>x.service).join(', ')}. Inspect logs; run npm run update if needed.`);
   await delay(1000);
  }
 }
 console.log('[GreenPlus] Existing Docker services running (no further build, pull or migration).');
}
export function prepareAI(){if(!aiConfigured())throw Error('AI Docker not configured; check .env.local');retireLegacyServices(['ai-assist']);docker([...aiArgs,'up','-d','--build','ai-assist'],{env:aiComposeEnvironment()});}
export function startAI(){if(!aiConfigured())throw Error('AI Docker not configured; check .env.local and run npm run update.');docker([...aiArgs,'start','ai-assist'],{env:aiComposeEnvironment(),timeout:90000});}
export function ensureAI({runDocker=docker,prepare=prepareAI,environment=aiComposeEnvironment()}={}){
 const key=environment.GREENPLUS_AI_SERVICE_KEY;
 if(!key||Buffer.byteLength(key)<32||environment.GREENPLUS_AI_RUNTIME==='serverless')throw Error('AI Docker not configured; set GREENPLUS_AI_SERVICE_KEY in .env.local.');
 const capture={encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000};
 const composeOptions={...capture,env:environment};
 const lines=String(runDocker([...aiArgs,'ps','--all','--format','json','ai-assist'],composeOptions)??'').trim();
 if(!lines){prepare();return 'created';}
 const rows=lines.startsWith('[')?JSON.parse(lines):lines.split(/\r?\n/).map(line=>JSON.parse(line));
 const matches=rows.filter(row=>row.Service==='ai-assist');
 if(!matches.length){prepare();return 'created';}
 if(matches.length!==1||! /^[a-f0-9]{12,64}$/i.test(matches[0].ID??''))throw Error('Missing or ambiguous AI Docker service.');
 const inspected=JSON.parse(runDocker(['inspect',matches[0].ID],capture));
 if(!Array.isArray(inspected)||inspected.length!==1)throw Error('Could not inspect AI Docker configuration.');
 if(!aiRuntimeConfigurationMatches(inspected[0].Config?.Env,inspected[0].Config?.Labels,environment)){prepare();return 'updated';}
 return 'existing';
}
export function checkRls(){const sql=readFileSync(resolve(lab,'sql/catalog/verify-rls.sql'),'utf8');docker(['compose','--project-directory',lab,'exec','-T','shared-db','psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','greenplus_demo'],{input:sql,stdio:['pipe','inherit','inherit']});}
export function checkAll(){runNode('scripts/ci/supabase-migration-gate.mjs',['--static']);runNode('scripts/three-tier-docker.mjs',['check']);runNode('scripts/ci/three-tier-parity-audit.mjs',['--static']);runNode('scripts/three-tier-catalog.mjs',['list']);runNode('scripts/three-tier-catalog.mjs',['versions']);checkRls();for(const script of ['test-three-tier-commerce.mjs','test-three-tier-transactions.mjs','test-three-tier-lifecycle.mjs'])runNode('scripts/'+script);runNode('scripts/docker-automation-check.mjs');}
function stopAll(){
 const cap={encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000};
 const running=docker(['ps','--filter','label=com.docker.compose.project=greenplus-three-tier','--format','{{.Names}}'],cap).trim().split(/\r?\n/).filter(n=>/^greenplus-three-tier-[a-z0-9-]+-1$/.test(n));
 if(running.includes('greenplus-three-tier-catalog-db-1')){const query=sql=>docker(['exec','greenplus-three-tier-catalog-db-1','psql','-X','-qAt','-U','postgres','-d','greenplus_catalog','-c',sql],cap).trim();if(query("SELECT to_regclass('public.catalog_worker') IS NOT NULL")==='t'&&query("SELECT count(*) FROM public.catalog_worker WHERE worker_id IS NOT NULL AND heartbeat>now()-interval '10 minutes'")!=='0')throw Error('Stop the host worker (Ctrl+C) before stopping Docker; do not clear a live lease.');}
 const dynamic=docker(['ps','--filter','label=greenplus.tenant','--format','{{.Names}}'],cap).trim().split(/\r?\n/).filter(n=>/^gp-(db|rest)-(pro|enterprise)-[0-9a-f]{32}$/.test(n));
 const canonicalDynamic=docker(['ps','--filter','label=com.greenplus.canonical-tenant','--format','{{.Names}}'],cap).trim().split(/\r?\n/).filter(n=>/^gp-canonical-(db|rest)-(pro|enterprise)-[0-9a-f]{32}$/.test(n));
 const services=docker(['ps','--filter','label=com.docker.compose.project=greenplus-services','--format','{{.Names}}'],cap).trim().split(/\r?\n/).filter(n=>/^greenplus-services-[a-z0-9-]+-1$/.test(n));
 if(canonicalDynamic.length)docker(['stop',...canonicalDynamic]);if(dynamic.length)docker(['stop',...dynamic]);if(running.length)docker(['stop',...running]);if(services.length)docker(['stop',...services]);console.log('[GreenPlus] Three Tier and Services stopped; Local Supabase, volumes and images unchanged.');
}

export function launchWorker(){
 const child=fork(resolve(root,'scripts/docker-tenant-worker.mjs'),[],{cwd:root,stdio:['inherit','inherit','inherit','ipc']});
 let stopping=false;
 const stop=()=>{if(stopping)return;stopping=true;console.log('Stopping worker after its current operation; Docker containers are kept.');if(child.connected){try{child.send('greenplus:stop',()=>{});}catch{}}};
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,stop);
 const cleanup=()=>{for(const signal of ['SIGINT','SIGTERM'])process.off(signal,stop);};
 child.on('error',()=>{cleanup();console.error('Could not launch Catalog worker.');process.exitCode=1;});
 child.on('exit',(code)=>{cleanup();process.exitCode=code??1;});
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
 try{const action=process.argv[2];if(action==='run'&&process.argv[3]==='canonical')runNode('scripts/three-tier-canonical.mjs',process.argv.slice(4));else if(action==='up'||action==='run'){await startExisting();if(action==='run')launchWorker();}else if(action==='extras')startExtras();else if(action==='ai-start')startAI();else if(action==='ai-update')prepareAI();else if(action==='all')checkAll();else if(action==='rls')checkRls();else if(action==='stop')stopAll();else if(action==='ai-logs')docker([...aiArgs,'logs','--follow','--tail','20','ai-assist'],{env:aiComposeEnvironment(),timeout:undefined});else if(action==='pgadmin-logs'||action==='storage-logs'){docker([...extrasArgs,'logs','--follow','--tail','20',action==='pgadmin-logs'?'db-admin':'storage'],{env:localServiceEnv({create:false}),timeout:undefined});}else throw Error('Use up|run|extras|all|rls|stop|ai-start|pgadmin-logs|storage-logs|ai-logs');}catch(e){console.error(e.message);process.exitCode=1;}
}
