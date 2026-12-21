import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { workspaceTasks, safeLogLine, workerStop, formatTabRows, portIsListening, runDockerDatabaseCheck, runSupabaseOnlineCheck } from '../scripts/dev-workspace.mjs';
import { acquireWorkerLease } from '../scripts/docker-tenant-worker.mjs';
const id='00000000-0000-4000-8000-000000000001';
test('dev workspace has deterministic user requested ordering with optional AI last',()=>{
 assert.deepEqual(workspaceTasks(true).map(t=>t.name),['web-admin','web-manager','web-shipper','web-client','docker','catalog-worker','pgadmin','storage','ai']);
 assert.deepEqual(workspaceTasks(false).map(t=>t.name),['web-admin','web-manager','web-shipper','web-client','docker','catalog-worker','pgadmin','storage']);
 assert.deepEqual(workspaceTasks().slice(0,4).map(t=>t.port),[3000,3001,3002,3003]);
 assert.equal(workspaceTasks()[4].service,'gateway');assert.equal(workspaceTasks()[5].worker,true);
 assert.deepEqual(workspaceTasks(true,true,{withExtras:false,includeDockerCheck:true,includeSupabaseCheck:true}).slice(-2).map(t=>t.label),['Test Docker DB','Test Supabase Online']);
});
test('TUI strips terminal escape sequences; worker receives cooperative stop instead of force kill',()=>{
 assert.equal(safeLogLine('\x1b[31mtest\x1b[0m\x07'),'test');
 const messages=[];workerStop({connected:true,send:(m)=>messages.push(m)});workerStop({connected:false});assert.deepEqual(messages,['greenplus:stop']);
});
test('tab navigation wraps labels and marks the active portal',()=>{
 const tasks=workspaceTasks(true,true,{withExtras:false,includeDockerCheck:true,includeSupabaseCheck:true});
 const rows=formatTabRows(tasks,0,80);
 assert.ok(rows.some(row=>row.includes('>[1 web-admin]')));
 assert.ok(rows.some(row=>row.includes('[8 Test Docker DB]')));
 assert.ok(rows.some(row=>row.includes('[9 Test Supabase Online]')));
 assert.ok(rows.every(row=>row.length<=78));
});
test('port check recognizes an already-running portal without spawning it',async()=>{
 const server=createServer();
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {port}=server.address();
 try{assert.equal(await portIsListening(port),true);assert.equal(await portIsListening(port+1),false);}
 finally{await new Promise(resolve=>server.close(resolve));}
});
test('Docker DB connection check is read-only and reports PostgreSQL plus gateway readiness',async()=>{
 const commands=[],messages=[];
 const ok=await runDockerDatabaseCheck({
  root:'C:\\repo',env:{},log:message=>messages.push(message),
  run:(command,args)=>{commands.push([command,args]);return {status:0};},
  fetcher:async()=>Response.json({status:'ready'}),
 });
 assert.equal(ok,true);assert.equal(commands.length,4);
 assert.ok(commands.every(([command,args])=>command==='docker'&&args.includes('pg_isready')));
 assert.equal(messages.filter(message=>message.startsWith('PASS')).length,5);
 const failed=await runDockerDatabaseCheck({
  root:'C:\\repo',env:{},log:message=>messages.push(message),
  run:(_command,_args,{})=>({status:1}),
  fetcher:async()=>Response.json({status:'unavailable'},{status:503}),
 });
 assert.equal(failed,false);
});
test('Docker DB check uses the canonical five-scope stack when Docker Full is selected',async()=>{
 const commands=[],messages=[];
 const ok=await runDockerDatabaseCheck({
  root:'C:\\repo',
  env:{GREENPLUS_DOCKER:'true',GREENPLUS_CANONICAL_GATEWAY_KEY:'a'.repeat(64)},
  log:message=>messages.push(message),
  run:(command,args)=>{commands.push([command,args]);return {status:0};},
  fetcher:async(url,init)=>{
   assert.equal(url,'http://127.0.0.1:4200/ready');
   assert.equal(init.headers['x-greenplus-canonical-key'],'a'.repeat(64));
   return Response.json({status:'catalog-ready',scopes:5,applicationParity:false});
  },
 });
 assert.equal(ok,true);
 assert.equal(commands.length,4);
 assert.ok(commands.every(([command,args])=>command==='docker'&&args[0]==='exec'&&args.includes('pg_isready')));
 assert.equal(messages.filter(message=>message.startsWith('PASS')).length,5);
});
test('Supabase Online tab uses the supplied environment and shows only a safe result',async()=>{
 const env={GREENPLUS_BACKEND:'supabase-online'},messages=[];
 assert.equal(await runSupabaseOnlineCheck({env,log:message=>messages.push(message),check:async value=>value===env}),true);
 assert.deepEqual(messages,['PASS Supabase Online database connection']);
});
test('worker lease collision retries; never clears existing lease; eventually acquires only with guarded update',async()=>{
 const calls=[],reports=[];let sleeps=0;
 assert.equal(await acquireWorkerLease({id,query:sql=>{calls.push(sql);return calls.length===3?id:'';},sleep:async()=>{sleeps++;},report:m=>reports.push(m),now:()=>0}),true);
 assert.equal(sleeps,2);assert.equal(calls.length,3);assert.ok(calls.every(sql=>sql.includes("worker_id IS NULL OR heartbeat<now()-interval '10 minutes'")));assert.match(reports[0],/Standby/);assert.match(reports.at(-1),/acquired/);
});
test('worker waiting for lease can stop without clearing or stealing lease',async()=>{
 let stopped=false,queries=0;
 assert.equal(await acquireWorkerLease({id,query:()=>{queries++;return '';},shouldStop:()=>stopped,sleep:async()=>{stopped=true;},report:()=>{}}),false);assert.equal(queries,1);
});
