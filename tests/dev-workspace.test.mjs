import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceTasks, safeLogLine, workerStop } from '../scripts/dev-workspace.mjs';
import { acquireWorkerLease } from '../scripts/docker-tenant-worker.mjs';
const id='00000000-0000-4000-8000-000000000001';
test('dev workspace has deterministic user requested ordering with optional AI last',()=>{
 assert.deepEqual(workspaceTasks(true).map(t=>t.name),['web-admin','web-shipper','web-client','docker','pgadmin','storage','ai']);
 assert.deepEqual(workspaceTasks(false).map(t=>t.name),['web-admin','web-shipper','web-client','docker','pgadmin','storage']);
 assert.deepEqual(workspaceTasks().slice(0,3).map(t=>t.port),[3000,3001,3002]);
 assert.equal(workspaceTasks()[3].worker,true);assert.equal(workspaceTasks()[3].service,'gateway');
});
test('TUI strips terminal escape sequences; worker receives cooperative stop instead of force kill',()=>{
 assert.equal(safeLogLine('\x1b[31mtest\x1b[0m\x07'),'test');
 const messages=[];workerStop({connected:true,send:(m)=>messages.push(m)});workerStop({connected:false});assert.deepEqual(messages,['greenplus:stop']);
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
