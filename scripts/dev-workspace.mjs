// Ordered local development console. No Docker mutations or migrations here.
import { spawn, fork, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createConnection } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { emitKeypressEvents } from 'node:readline';
import { parseEnv, stripVTControlCharacters } from 'node:util';
import { extrasArgs, labArgs, aiArgs, localServiceEnv } from './docker-ops.mjs';
import { supabaseOnlineDatabaseReady } from '../packages/supabase-shared/src/readiness.mjs';

export function workspaceTasks(withAI=true,withLab=true,{includeWeb=true,withExtras=withLab,includeDockerCheck=false,includeSupabaseCheck=false}={}){
 return [
  ...(includeWeb?[{name:'web-admin',port:3000}, {name:'web-shipper',port:3001}, {name:'web-client',port:3002}]:[]),
  ...(withLab?[{name:'docker',label:'Docker Gateway',service:'gateway'}, {name:'catalog-worker',label:'Catalog Worker',worker:true}]:[]),
  ...(withLab&&withExtras?[{name:'pgadmin',service:'db-admin'}, {name:'storage',service:'storage'}]:[]),
  ...(withAI?[{name:'ai',service:'ai-assist'}]:[]),
  ...(includeDockerCheck&&withLab?[{name:'test-docker-db',label:'Test Docker DB',check:'docker-db'}]:[]),
  ...(includeSupabaseCheck?[{name:'test-supabase-online',label:'Test Supabase Online',check:'supabase-online'}]:[]),
 ];
}
export function safeLogLine(line){return stripVTControlCharacters(line).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,'').slice(0,4000);}
export function workerStop(child){if(child.connected){try{child.send('greenplus:stop',()=>{});}catch{ /* disconnect also requests shutdown */ }}}
export function formatTabRows(tasks,selected,width=80){
 const rows=[];let row='';
 for(const [index,task] of tasks.entries()){
  const key=index<9?String(index+1):index===9?'0':' ';
  const token=`${index===selected?'>':' '}[${key} ${task.label??task.name}]`;
  if(row&&row.length+token.length+1>Math.max(14,width-2)){rows.push(row);row='';}
  row+=(row?' ':'')+token;
 }
 if(row)rows.push(row);
 return rows;
}
export function portIsListening(port){
 return new Promise(resolvePort=>{
  const socket=createConnection({host:'127.0.0.1',port});
  let settled=false;
  const finish=available=>{if(settled)return;settled=true;socket.destroy();resolvePort(available);};
  socket.setTimeout(500,()=>finish(false));
  socket.once('connect',()=>finish(true));
  socket.once('error',()=>finish(false));
 });
}

const dockerDatabases=[
 ['catalog-db','greenplus_catalog'],
 ['shared-db','greenplus_demo'],
 ['enterprise-a-db','enterprise_a'],
 ['enterprise-b-db','enterprise_b'],
];
const canonicalDockerDatabases=[
 ['greenplus-three-tier-catalog-db-1','greenplus_catalog'],
 ['greenplus-three-tier-full-shared-db-1','greenplus_full_shared'],
 ['greenplus-three-tier-full-enterprise-a-db-1','greenplus_full_enterprise_a'],
 ['greenplus-three-tier-full-enterprise-b-db-1','greenplus_full_enterprise_b'],
];
function canonicalGatewayKey(root,env){
 const configured=env.GREENPLUS_CANONICAL_GATEWAY_KEY??env.CANONICAL_GATEWAY_KEY;
 if(configured!==undefined)return /^[a-f0-9]{64}$/.test(configured)?configured:null;
 const file=resolve(root,'docker/three-tier/.env');
 if(!existsSync(file))return null;
 const key=parseEnv(readFileSync(file,'utf8')).CANONICAL_GATEWAY_KEY;
 return /^[a-f0-9]{64}$/.test(key??'')?key:null;
}
export async function runDockerDatabaseCheck({root=process.cwd(),env=process.env,log=()=>{},run=spawnSync,fetcher=fetch}={}){
 const canonical=env.GREENPLUS_DOCKER==='true';
 const databases=canonical?canonicalDockerDatabases:dockerDatabases;
 let passed=true;
 for(const [service,database] of databases){
  const args=canonical
   ? ['exec',service,'pg_isready','-U','postgres','-d',database]
   : [...labArgs,'exec','-T',service,'pg_isready','-U','postgres','-d',database];
  const result=run('docker',args,{
   cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10000,windowsHide:true,
  });
  const ready=!result.error&&result.status===0;
  log(`${ready?'PASS':'FAIL'} Docker PostgreSQL ${service}/${database}`);
  passed=passed&&ready;
 }
 let headers;
 let gateway='http://127.0.0.1:4100/ready';
 if(canonical){
  const key=canonicalGatewayKey(root,env);
  if(!key){log('FAIL canonical Docker gateway credentials unavailable');return false;}
  gateway='http://127.0.0.1:4200/ready';
  headers={'x-greenplus-canonical-key':key};
 }
 try{
  const response=await fetcher(gateway,{headers,signal:AbortSignal.timeout(5000),redirect:'error'});
  const payload=await response.json().catch(()=>null);
  const ready=canonical
   ? response.ok&&payload?.status==='catalog-ready'&&payload?.scopes===5&&payload?.applicationParity===false
   : response.ok&&payload?.status==='ready';
  log(`${ready?'PASS':'FAIL'} Docker PostgREST gateway readiness${ready?'':` (HTTP ${response.status})`}`);
  passed=passed&&ready;
 }catch{
  log('FAIL Docker PostgREST gateway readiness (unreachable or timed out)');
  passed=false;
 }
 return passed;
}
export async function runSupabaseOnlineCheck({env=process.env,log=()=>{},check=supabaseOnlineDatabaseReady}={}){
 const ready=await check(env);
 log(`${ready?'PASS':'FAIL'} Supabase Online database connection`);
 return ready;
}

// A single portal needs a normal terminal, not an alternate-screen log viewer.
function webArgs(t,bin,webEnv){return [bin,'dev','--webpack','-p',String(t.port),...(webEnv.GREENPLUS_DOCKER==='true'?['-H','127.0.0.1']:[])];}
function portalEnv(t,webEnv){return {...webEnv,GREENPLUS_ACCOUNT_ORIGIN:`http://localhost:${t.port}`};}
export async function runSinglePortal({root,task,bin,webEnv}){
 console.log(`[GreenPlus] Starting ${task.name} on http://localhost:${task.port} (direct console)`);
 const child=spawn(process.execPath,webArgs(task,bin,webEnv),{cwd:resolve(root,task.name),env:portalEnv(task,webEnv),stdio:'inherit',windowsHide:true});
 let interrupted=false;
 // The child shares the terminal/process group; Ctrl+C is delivered to both.
 // Also forward a programmatic signal to the owned child.
 const stop=()=>{interrupted=true;try{child.kill('SIGINT');}catch{}};
 process.on('SIGINT',stop);process.on('SIGTERM',stop);
 try{
  const result=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});
  if(!interrupted){
   console.error(`[GreenPlus] ${task.name} exited unexpectedly (code=${result.code??'none'}, signal=${result.signal??'none'}). See Next.js output above.`);
   process.exitCode=result.code||1;
  }
 }finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);}
}

export async function runWorkspace({root,withAI=true,withLab=true,withExtras=withLab,includeWeb=true,portal=null,webEnv=process.env,streamLogs=false}={}){
 const tasks=workspaceTasks(withAI,withLab,{
  includeWeb,withExtras,includeDockerCheck:withLab,includeSupabaseCheck:true,
 }).filter(t=>!t.port||!portal||t.name===`web-${portal}`).map(t=>({...t,logs:[],children:[],status:t.check?'READY':'STARTING',external:false}));
 // Resolve everything before spawning so a missing dependency cannot leave a partial workspace.
 const env=withLab&&withExtras?localServiceEnv({create:false}):webEnv;
 const webBins=new Map(tasks.filter(t=>t.port).map(t=>[t.name,createRequire(resolve(root,t.name,'package.json')).resolve('next/dist/bin/next')]));
 if(tasks.length===1&&tasks[0].port){await runSinglePortal({root,task:tasks[0],bin:webBins.get(tasks[0].name),webEnv});return;}
 const tty=Boolean(!streamLogs&&process.stdin.isTTY&&process.stdout.isTTY&&process.stdin.setRawMode);
 let selected=0,stopping=false,closed=false,timer,finish;
 const unexpected=[];
 let scroll=0,lastFrame="";
 const completion=new Promise(r=>{finish=r;});
 const line=(t,msg)=>{const s=safeLogLine(msg);if(!s)return;if(t.worker&&s.startsWith('[worker] Another worker holds the lease'))t.status='STANDBY';else if(t.worker&&s.startsWith('[worker] Catalog worker lease acquired'))t.status='RUNNING';t.logs.push(s);if(t.logs.length>500)t.logs.shift();if(!tty)console.log(`[${t.name}] ${s}`);};
 const render=()=>{
  if(!tty||closed)return;
  const width=Math.max(30,process.stdout.columns||80), height=Math.max(12,process.stdout.rows||24);
  const active=tasks[selected];const pad=s=>s.slice(0,width-1);
  const tabs=formatTabRows(tasks,selected,width);
  const heading=`--- ${active.label??active.name}${active.port?` :${active.port}`:''} [${active.status}] ---`;
  const help='Left/Right/Tab: switch | 1-0: select | Enter: run test | PgUp/PgDn: logs | R: restart/rerun | Ctrl+C: stop';
  const top=['GreenPlus development workspace',...tabs,help,heading];
  const rows=Math.max(1,height-top.length-1);
  const wrapped=active.logs.flatMap(log=>{
   const text=safeLogLine(log),parts=[];
   for(let i=0;i<text.length;i+=width-2)parts.push(text.slice(i,i+width-2));
   return parts.length?parts:[''];
  });
  const end=Math.max(0,wrapped.length-scroll);
  const body=wrapped.slice(Math.max(0,end-rows),end);
  const output=[...top,...body];
  const frame=output.slice(0,height-1).map(pad).join('\n');
  if(frame!==lastFrame){lastFrame=frame;process.stdout.write('\x1b[H\x1b[2J'+frame);}
 };
 const done=()=>{if(tasks.every(t=>((t.external||t.check)&&!stopping)||t.children.every(c=>c.finished))&&!closed){closed=true;clearInterval(timer);if(tty){process.stdin.off('keypress',key);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\x1b[?25h\x1b[?1049l');}for(const sig of ['SIGINT','SIGTERM'])process.off(sig,stop);for(const {t,code,signal} of unexpected){console.error(`[GreenPlus] ${t.name} exited unexpectedly (code=${code??'none'}, signal=${signal??'none'}).`);if(tty)for(const msg of t.logs.slice(-20))console.error(`[${t.name}] ${msg}`);}finish();}};
 function terminate(c){if(c.finished)return;if(c.worker){workerStop(c.child);return;}
  const pid=c.child.pid;if(!pid)return;
  // On Windows terminate only this owned log/Next process tree. The worker drains cooperatively.
  if(process.platform==='win32'){const result=spawnSync('taskkill.exe',['/PID',String(pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:10000});if(result.status!==0&&!c.finished)c.child.kill();}
  else {try{process.kill(-pid,'SIGTERM');}catch{c.child.kill('SIGTERM');}}
 }
 function stop(){if(stopping)return;stopping=true;selected=Math.max(0,tasks.findIndex(t=>t.worker));scroll=0;for(const t of tasks){if(t.children.some(c=>c.worker&&!c.finished))line(t,'Stopping worker safely after current operation; Docker containers are kept.');for(const c of t.children)terminate(c);}render();done();}
 async function runCheck(t){
  if(!t.check||t.checking||stopping)return;
  t.checking=true;t.status='CHECKING';t.logs=[];scroll=0;
  line(t,'Running read-only connection check...');
  render();
  try{
   const passed=t.check==='docker-db'
    ? await runDockerDatabaseCheck({root,env:{...env,...webEnv},log:message=>line(t,message)})
    : await runSupabaseOnlineCheck({env:webEnv,log:message=>line(t,message)});
   t.status=passed?'PASS':'FAILED';
  }catch{
   line(t,'FAIL Connection check could not complete; inspect the service and its configuration.');
   t.status='FAILED';
  }finally{t.checking=false;render();}
 }
 function key(str,k={}){
  if(k.ctrl&&k.name==='c'){stop();return;}
  if(stopping)return;
  const active=tasks[selected];
  if((str??'').toLowerCase()==='r'){
   if(active.check)runCheck(active);else restartSelected();
   render();return;
  }
  if(k.name==='return'){runCheck(active);return;}
  if(k.name==='left'||k.name==='up'||(k.name==='tab'&&k.shift)){selected=(selected+tasks.length-1)%tasks.length;scroll=0;}
  else if(k.name==='right'||k.name==='down'||k.name==='tab'){selected=(selected+1)%tasks.length;scroll=0;}
  else if(/^[0-9]$/.test(str??'')){
   const index=str==='0'?9:Number(str)-1;
   if(index<tasks.length){selected=index;scroll=0;}
  }else if(k.name==='pageup')scroll=Math.min(tasks[selected].logs.length*8,scroll+10);
  else if(k.name==='pagedown')scroll=Math.max(0,scroll-10);
  render();
 }
 let starting=true;
 function attach(t,child,{worker=false,prefix=''}={}){
  const c={child,worker,finished:false};t.children.push(c);t.status='RUNNING';
  for(const stream of [child.stdout,child.stderr]){let pending='';stream?.setEncoding('utf8');stream?.on('data',chunk=>{pending+=chunk;const parts=pending.split(/\r?\n|\r/);pending=parts.pop();for(const p of parts)line(t,prefix+p);if(pending.length>8000){line(t,prefix+pending);pending='';}});stream?.on('end',()=>{if(pending)line(t,prefix+pending);});}
  child.on('error',()=>{line(t,prefix+'Process could not be started.');t.status='ERROR';process.exitCode=1;});
  child.on('close',(code,signal)=>{c.finished=true;if(c.expectedStop){if(t.restarting&&t.children.every(x=>x.finished))finishRestart(t);if(!starting)done();return;}if(!stopping){line(t,`${prefix}Process ended (${code??signal??'unknown'}). Other tasks stay running.`);t.status=code===0?'STOPPED':'ERROR';unexpected.push({t,code,signal});process.exitCode=code||1;}else if(t.children.every(x=>x.finished))t.status='STOPPED';if(!starting)done();});
 }
 const spawnTask=(t,command,args,cwd,childEnv,prefix='')=>attach(t,spawn(command,args,{cwd,env:childEnv,stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'}),{prefix});
 const restartContainer=t=>{
  const args=t.service==='ai-assist'?aiArgs:t.service==='gateway'?labArgs:extrasArgs;
  const result=spawnSync('docker',[...args,'restart',t.service],{cwd:root,env:env??process.env,stdio:'inherit',windowsHide:true,timeout:90000});
  if(result.error||result.status!==0)throw Error(`Could not restart Docker service ${t.service}.`);
 };
 async function launchTask(t){
  t.children=[];t.status='STARTING';
  if(t.check){t.status='READY';line(t,'Press Enter to run this read-only check.');return;}
  if(t.port){
   if(await portIsListening(t.port)){t.external=true;t.status='EXTERNAL';line(t,`Port ${t.port} is already in use; keeping the existing server and not starting a duplicate.`);return;}
   t.external=false;
   spawnTask(t,process.execPath,webBins.get(t.name)?webArgs(t,webBins.get(t.name),webEnv):[],resolve(root,t.name),portalEnv(t,webEnv));return;
  }
  t.external=false;
  if(t.worker){attach(t,fork(resolve(root,'scripts/docker-tenant-worker.mjs'),[],{cwd:root,stdio:['ignore','pipe','pipe','ipc'],windowsHide:true,detached:process.platform!=='win32'}),{worker:true,prefix:'[worker] '});return;}
  const args=t.service==='ai-assist'?aiArgs:t.service==='gateway'?labArgs:extrasArgs;
  spawnTask(t,'docker',[...args,'logs','--follow','--tail','20',t.service],root,env);
 }
 async function finishRestart(t){
  const after=t.restartAfterStop;t.children=[];t.restarting=false;t.restartAfterStop=null;
  try{await after();}catch(error){t.status='ERROR';line(t,`Restart failed: ${error.message}`);process.exitCode=1;}
 }
 function restartSelected(){
  const t=tasks[selected];if(!t||t.restarting||stopping)return;
  if(t.check){runCheck(t);return;}
  if(t.external){line(t,'This server belongs to another process; stop it outside this workspace before restarting.');return;}
  t.restarting=true;t.status='RESTARTING';line(t,'Restart requested; other tasks keep running.');
  t.restartAfterStop=async()=>{if(t.service)restartContainer(t);await launchTask(t);};
  if(!t.children.length){finishRestart(t);return;}
  for(const c of t.children){c.expectedStop=true;terminate(c);}
 }
 for(const sig of ['SIGINT','SIGTERM'])process.on(sig,stop);
 if(tty){process.stdout.write('\x1b[?1049h\x1b[?25l');emitKeypressEvents(process.stdin);process.stdin.setRawMode(true);process.stdin.resume();process.stdin.on('keypress',key);timer=setInterval(render,150);}
 try{
  for(const t of tasks){
   await launchTask(t);
  }
 }catch(error){process.exitCode=1;console.error('[GreenPlus] Workspace start failed:',error.message);stop();}
 starting=false;done();render();await completion;
}
