// Ordered local development console. No Docker mutations or migrations here.
import { spawn, fork, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { emitKeypressEvents } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { extrasArgs, localServiceEnv } from './docker-ops.mjs';

export function workspaceTasks(withAI=true){
 return [
  {name:'web-admin',port:3000}, {name:'web-shipper',port:3002}, {name:'web-client',port:3001},
  {name:'docker',service:'gateway',worker:true}, {name:'pgadmin',service:'db-admin'}, {name:'storage',service:'storage'},
  ...(withAI?[{name:'ai',service:'ai-assist'}]:[]),
 ];
}
export function safeLogLine(line){return stripVTControlCharacters(line).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,'').slice(0,4000);}
export function workerStop(child){if(child.connected){try{child.send('greenplus:stop',()=>{});}catch{ /* disconnect also requests shutdown */ }}}

export async function runWorkspace({root,withAI=true,webEnv=process.env}={}){
 const tasks=workspaceTasks(withAI).map(t=>({...t,logs:[],children:[],status:'STARTING'}));
 // Resolve everything before spawning so a missing dependency cannot leave a partial workspace.
 const env=localServiceEnv({create:false});
 const webBins=new Map(tasks.filter(t=>t.port).map(t=>[t.name,createRequire(resolve(root,t.name,'package.json')).resolve('next/dist/bin/next')]));
 const tty=Boolean(process.stdin.isTTY&&process.stdout.isTTY&&process.stdin.setRawMode);
 let selected=0,stopping=false,closed=false,timer,finish;
 let scroll=0,lastFrame="";
 const completion=new Promise(r=>{finish=r;});
 const line=(t,msg)=>{const s=safeLogLine(msg);if(!s)return;if(t.worker&&s.startsWith('[worker] Another worker holds the lease'))t.status='STANDBY';else if(t.worker&&s.startsWith('[worker] Catalog worker lease acquired'))t.status='RUNNING';t.logs.push(s);if(t.logs.length>500)t.logs.shift();if(!tty)console.log(`[${t.name}] ${s}`);};
 const render=()=>{
  if(!tty||closed)return;
  const width=Math.max(30,process.stdout.columns||80), height=Math.max(12,process.stdout.rows||24);
  const active=tasks[selected];const pad=s=>s.slice(0,width-1);
  const labels=tasks.map((t,i)=>`${i===selected?'>':' '} ${i+1}. ${t.name} [${t.status}]`);
  const help='Up/Down/Tab: switch | 1-7: select | PgUp/PgDn: logs | Ctrl+C: stop';
  const heading=`--- ${active.name}${active.port?` :${active.port}`:''} ---`;
  let output;
  if(width>=70){
   const left=32, right=width-left-4, rows=height-4;
   const wrapped=active.logs.flatMap(l=>{const parts=[];for(let i=0;i<l.length;i+=right)parts.push(l.slice(i,i+right));return parts;});
   const end=Math.max(0,wrapped.length-scroll), body=wrapped.slice(Math.max(0,end-rows),end);
   output=['GreenPlus development workspace',help,...Array.from({length:rows+1},(_,i)=>(labels[i]??'').slice(0,left).padEnd(left)+' | '+(i===0?heading:body[i-1]??''))];
  }else{
   const top=['GreenPlus development workspace',...labels,help,heading];
   const rows=Math.max(1,height-top.length-1),end=Math.max(0,active.logs.length-scroll);
   output=[...top,...active.logs.slice(Math.max(0,end-rows),end)];
  }
  const frame=output.slice(0,height-1).map(pad).join('\n');
  if(frame!==lastFrame){lastFrame=frame;process.stdout.write('\x1b[H\x1b[2J'+frame);}
 };
 const done=()=>{if(tasks.every(t=>t.children.every(c=>c.finished))&&!closed){closed=true;clearInterval(timer);if(tty){process.stdin.off('keypress',key);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\x1b[?25h\x1b[?1049l');}for(const sig of ['SIGINT','SIGTERM'])process.off(sig,stop);finish();}};
 function terminate(c){if(c.finished)return;if(c.worker){workerStop(c.child);return;}
  const pid=c.child.pid;if(!pid)return;
  // On Windows terminate only this owned log/Next process tree. The worker drains cooperatively.
  if(process.platform==='win32'){const result=spawnSync('taskkill.exe',['/PID',String(pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:10000});if(result.status!==0&&!c.finished)c.child.kill();}
  else {try{process.kill(-pid,'SIGTERM');}catch{c.child.kill('SIGTERM');}}
 }
 function stop(){if(stopping)return;stopping=true;selected=tasks.findIndex(t=>t.worker);scroll=0;for(const t of tasks){if(t.children.some(c=>c.worker&&!c.finished))line(t,'Stopping worker safely after current operation; Docker containers are kept.');for(const c of t.children)terminate(c);}render();done();}
 function key(str,k={}){if(k.ctrl&&k.name==='c'){stop();return;}if(stopping)return;if(k.name==='up'||(k.name==='tab'&&k.shift)){selected=(selected+tasks.length-1)%tasks.length;scroll=0;}else if(k.name==='down'||k.name==='tab'){selected=(selected+1)%tasks.length;scroll=0;}else if(/^[1-7]$/.test(str??'')&&Number(str)<=tasks.length){selected=Number(str)-1;scroll=0;}else if(k.name==='pageup')scroll=Math.min(tasks[selected].logs.length*8,scroll+10);else if(k.name==='pagedown')scroll=Math.max(0,scroll-10);render();}
 let starting=true;
 function attach(t,child,{worker=false,prefix=''}={}){
  const c={child,worker,finished:false};t.children.push(c);t.status='RUNNING';
  for(const stream of [child.stdout,child.stderr]){let pending='';stream?.setEncoding('utf8');stream?.on('data',chunk=>{pending+=chunk;const parts=pending.split(/\r?\n|\r/);pending=parts.pop();for(const p of parts)line(t,prefix+p);if(pending.length>8000){line(t,prefix+pending);pending='';}});stream?.on('end',()=>{if(pending)line(t,prefix+pending);});}
  child.on('error',()=>{line(t,prefix+'Process could not be started.');t.status='ERROR';process.exitCode=1;});
  child.on('close',(code,signal)=>{c.finished=true;if(!stopping){line(t,`${prefix}Process ended (${code??signal??'unknown'}). Other tasks stay running.`);t.status=code===0?'STOPPED':'ERROR';if(code!==0)process.exitCode=1;}else if(t.children.every(x=>x.finished))t.status='STOPPED';if(!starting)done();});
 }
 const spawnTask=(t,command,args,cwd,childEnv,prefix='')=>attach(t,spawn(command,args,{cwd,env:childEnv,stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'}),{prefix});
 for(const sig of ['SIGINT','SIGTERM'])process.on(sig,stop);
 if(tty){process.stdout.write('\x1b[?1049h\x1b[?25l');emitKeypressEvents(process.stdin);process.stdin.setRawMode(true);process.stdin.resume();process.stdin.on('keypress',key);timer=setInterval(render,150);}
 try{
  for(const t of tasks){
   if(t.port){spawnTask(t,process.execPath,[webBins.get(t.name),'dev','--webpack','-p',String(t.port),...(webEnv.GREENPLUS_DOCKER==='true'?['-H','127.0.0.1']:[])],resolve(root,t.name),{...webEnv,GREENPLUS_ACCOUNT_ORIGIN:`http://localhost:${t.port}`});continue;}
   const args=t.service==='ai-assist'?['compose','--env-file','.env.local','-f','docker-compose.ai.yml']:extrasArgs;
   spawnTask(t,'docker',[...args,'logs','--follow','--tail','20',t.service],root,env,t.worker?'[gateway] ':'');
   if(t.worker)attach(t,fork(resolve(root,'scripts/docker-tenant-worker.mjs'),[],{cwd:root,stdio:['ignore','pipe','pipe','ipc'],windowsHide:true,detached:process.platform!=='win32'}),{worker:true,prefix:'[worker] '});
  }
 }catch(error){process.exitCode=1;console.error('[GreenPlus] Workspace start failed:',error.message);stop();}
 starting=false;done();render();await completion;
}
