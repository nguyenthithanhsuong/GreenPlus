import { spawnSync, fork } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, isAbsolute } from 'node:path';
import { randomBytes } from 'node:crypto';
import {homedir} from 'node:os';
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
 return {...process.env,GP_DB_ADMIN_EMAIL:c.email,GP_DB_ADMIN_PASSWORD:c.pgadmin,GP_STORAGE_DIR:storage,GP_STORAGE_CONFIG:s3};
}
export const extrasArgs=['compose','--project-directory',lab,'-f',resolve(lab,'compose.yaml'),'-f',resolve(lab,'compose.db-admin.yaml'),'-f',resolve(lab,'compose.storage.yaml'),'--profile','db-admin','--profile','storage'];
export function aiConfigured(){const text=existsSync(resolve(root,".env.local"))?readFileSync(resolve(root,".env.local"),"utf8"):"";const key=process.env.GREENPLUS_AI_SERVICE_KEY??/^GREENPLUS_AI_SERVICE_KEY=(.+)$/m.exec(text)?.[1]?.trim();return !!key&&key.length>=32&&process.env.GREENPLUS_AI_RUNTIME!=="serverless"&&!/^GREENPLUS_AI_RUNTIME=serverless$/m.test(text);}
export function startExtras(){const env=localServiceEnv();docker([...extrasArgs,'up','-d','db-admin','storage'],{env});console.log('pgAdmin http://127.0.0.1:5055 | S3 http://127.0.0.1:8333. Credentials: GREENPLUS_LOCAL_DATA_DIR/local-services/credentials.json (not printed).');if(aiConfigured())docker(['compose','--env-file','.env.local','-f','docker-compose.ai.yml','up','-d','--build']);else console.log('AI Docker not started: configure private AI key or use serverless.');}

const fullArgs=[...extrasArgs,'-f',resolve(lab,'compose.full-schema.yaml'),'--profile','full-schema'];
const aiArgs=['compose','--env-file','.env.local','-f','docker-compose.ai.yml'];
const baseStages=[
 ['catalog-db','shared-db','enterprise-a-db','enterprise-b-db','full-shared-db','full-enterprise-a-db','full-enterprise-b-db'],
 ['catalog-rest','shared-rest','enterprise-a-rest','enterprise-b-rest'],
 ['gateway','db-admin','storage'],
];
export function existingServicePlan(withAI=false){return [{args:fullArgs,stages:baseStages},...(withAI?[{args:aiArgs,stages:[['ai-assist']]}]:[])];}
export function resolveExistingServices(output,services){
 const lines=output.trim();const rows=!lines?[]:lines.startsWith('[')?JSON.parse(lines):lines.split(/\r?\n/).map(line=>JSON.parse(line));
 return services.map(service=>{const matches=rows.filter(r=>r.Service===service);if(matches.length!==1||! /^[a-f0-9]{12,64}$/i.test(matches[0].ID??''))throw Error(`Missing or ambiguous existing service: ${service}. Run npm run update first.`);return {service,id:matches[0].ID};});
}
export async function startExisting({runDocker=docker,withAI=aiConfigured(),env=localServiceEnv({create:false}),waitMs=150000,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const capture={env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000};
 const plans=existingServicePlan(withAI).map(({args,stages})=>{
  const output=runDocker([...args,'ps','--all','--format','json',...stages.flat()],capture);
  return {stages:stages.map(services=>resolveExistingServices(output,services))};
 });
 // Resolve every required container before starting anything. Never invoke compose up or one-shot SQL jobs.
 for(const {stages} of plans)for(const stage of stages){
  const ids=stage.map(x=>x.id);
  const inspect=()=>runDocker(['inspect','--format','{{json .State}}',...ids],capture).trim().split(/\r?\n/).map(x=>JSON.parse(x));
  let states=inspect();if(states.length!==ids.length)throw Error('Unexpected Docker inspect result');
  const ready=states=>states.length===ids.length&&states.every(s=>s.Running&&!s.Paused&&(!s.Health||s.Health.Status==='healthy'));
  if(ready(states))continue;
  if(states.some(s=>s.Paused||s.Dead))throw Error('Docker service paused/dead; inspect Docker Desktop before retrying.');
  const stopped=ids.filter((_,i)=>!states[i].Running&&!states[i].Restarting);
  if(stopped.length)runDocker(['start',...stopped],{env,timeout:90000});
  const deadline=Date.now()+waitMs;
  for(;;){states=inspect();if(ready(states))break;
   if(states.some(s=>s.Dead||(!s.Running&&!s.Restarting&&s.Status==='exited')))throw Error(`Service exited: ${stage.map(x=>x.service).join(', ')}. Inspect logs; run npm run update if configuration changed.`);
   if(Date.now()>=deadline)throw Error(`Services not ready: ${stage.map(x=>x.service).join(', ')}. Inspect logs; run npm run update if needed.`);
   await delay(1000);
  }
 }
 console.log('[GreenPlus] Existing Docker services running (no build, pull or migration).');
}
export function prepareAI(){if(!aiConfigured())throw Error('AI Docker not configured; check .env.local');docker([...aiArgs,'up','-d','--build','ai-assist']);}
export function startAI(){if(!aiConfigured())throw Error('AI Docker not configured; check .env.local and run npm run update.');docker([...aiArgs,'start','ai-assist'],{timeout:90000});}
export function checkRls(){const sql=readFileSync(resolve(lab,'sql/catalog/verify-rls.sql'),'utf8');docker(['compose','--project-directory',lab,'exec','-T','shared-db','psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','greenplus_demo'],{input:sql,stdio:['pipe','inherit','inherit']});}
export function checkAll(){runNode('scripts/ci/supabase-migration-gate.mjs',['--static']);runNode('scripts/three-tier-docker.mjs',['check']);runNode('scripts/ci/three-tier-parity-audit.mjs',['--static']);runNode('scripts/three-tier-catalog.mjs',['list']);runNode('scripts/three-tier-catalog.mjs',['versions']);checkRls();for(const script of ['test-three-tier-commerce.mjs','test-three-tier-transactions.mjs','test-three-tier-lifecycle.mjs'])runNode('scripts/'+script);runNode('scripts/docker-automation-check.mjs');}
function stopAll(){
 const cap={encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000};
 const running=docker(['ps','--filter','label=com.docker.compose.project=greenplus-three-tier','--format','{{.Names}}'],cap).trim().split(/\r?\n/).filter(n=>/^greenplus-three-tier-[a-z0-9-]+-1$/.test(n));
 if(running.includes('greenplus-three-tier-catalog-db-1')){const active=docker(['exec','greenplus-three-tier-catalog-db-1','psql','-X','-qAt','-U','postgres','-d','greenplus_catalog','-c',"SELECT count(*) FROM public.catalog_worker WHERE worker_id IS NOT NULL AND heartbeat>now()-interval '10 minutes'"],cap);if(active.trim()!=='0')throw Error('Stop the host worker (Ctrl+C) before stopping Docker; do not clear a live lease.');}
 const dynamic=docker(['ps','--filter','label=greenplus.tenant','--format','{{.Names}}'],cap).trim().split(/\r?\n/).filter(n=>/^gp-(db|rest)-(pro|enterprise)-[0-9a-f]{32}$/.test(n));
 const ai=docker(['ps','--filter','name=greenplus-ai-assist-1','--format','{{.Names}}'],cap).trim().split(/\r?\n/).filter(n=>n==='greenplus-ai-assist-1');
 if(dynamic.length)docker(['stop',...dynamic]);if(running.length)docker(['stop',...running]);if(ai.length)docker(['stop',...ai]);console.log('[GreenPlus] Lab and AI stopped; Local Supabase, volumes and images unchanged.');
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
 try{const action=process.argv[2];if(action==='up'||action==='run'){await startExisting();if(action==='run')launchWorker();}else if(action==='extras')startExtras();else if(action==='ai-start')startAI();else if(action==='ai-update')prepareAI();else if(action==='all')checkAll();else if(action==='rls')checkRls();else if(action==='stop')stopAll();else if(action==='ai-logs')docker(['compose','--env-file','.env.local','-f','docker-compose.ai.yml','logs','--follow','--tail','20','ai-assist'],{timeout:undefined});else if(action==='pgadmin-logs'||action==='storage-logs'){docker([...extrasArgs,'logs','--follow','--tail','20',action==='pgadmin-logs'?'db-admin':'storage'],{env:localServiceEnv({create:false}),timeout:undefined});}else throw Error('Use up|run|extras|all|rls|stop|ai-start|pgadmin-logs|storage-logs|ai-logs');}catch(e){console.error(e.message);process.exitCode=1;}
}
