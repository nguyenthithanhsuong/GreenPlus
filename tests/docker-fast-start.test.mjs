import test from 'node:test';
import assert from 'node:assert/strict';
import {startExisting, existingServicePlan, resolveExistingServices} from '../scripts/docker-ops.mjs';
function mock({stopped=[],missing=[],withAI=false,unhealthy=[]}={}) {
  const calls=[], byId=new Map(), byService=new Map();
  let i=0;
  for(const p of existingServicePlan(withAI))for(const s of p.stages.flat()) {
    const id=(++i).toString(16).padStart(12,'0');
    byId.set(id,{Running:!stopped.includes(s),Status:stopped.includes(s)?'exited':'running',Health:{Status:unhealthy.includes(s)?'unhealthy':'healthy'}});
    byService.set(s,id);
  }
  const runDocker=(args)=>{
    calls.push(args);
    if(args[0]==='compose'&&args.includes('ps')){
      return JSON.stringify(args.slice(args.indexOf('json')+1).filter(s=>!missing.includes(s)).map(s=>({Service:s,ID:byService.get(s)})));
    }
    if(args[0]==='inspect')return args.slice(3).map(id=>JSON.stringify(byId.get(id))).join('\n');
    if(args[0]==='start'){for(const id of args.slice(1)){byId.get(id).Running=true;byId.get(id).Status='running';}return '';}
    assert.fail('Unexpected command: '+args.join(' '));
  };
  return {calls,runDocker,byService};
}
test('warm start reads existing containers only; optional AI included without build or SQL jobs',async()=>{
 const m=mock({withAI:true});await startExisting({runDocker:m.runDocker,env:{},withAI:true});
 assert.equal(m.calls.filter(x=>x[0]==='compose').length,3);
 assert.equal(m.calls.filter(x=>x[0]==='inspect').length,6);
 assert.ok(m.calls.every(x=>x[0]==='inspect'||(x[0]==='compose'&&x.includes('ps'))));
});
test('cold start starts only stopped containers in dependency order, not init/migration jobs',async()=>{
 const m=mock({stopped:['shared-db','shared-rest','gateway','storage']});await startExisting({runDocker:m.runDocker,env:{},withAI:false});
 assert.deepEqual(m.calls.filter(x=>x[0]==='start').map(x=>x.slice(1)),[['shared-db'],['shared-rest'],['gateway'],['storage']].map(g=>g.map(s=>m.byService.get(s))));
});
test('missing service blocks before any start rather than auto-building or migrating',async()=>{
 const m=mock({missing:['storage'],stopped:['shared-db']});await assert.rejects(startExisting({runDocker:m.runDocker,env:{},withAI:false}),/Run the appropriate Docker prepare command\./);
 assert.ok(m.calls.every(x=>x[0]==='compose'&&x.includes('ps')));
 assert.throws(()=>resolveExistingServices('',['gateway'],{onMissing:'Run npm run update.'}),/Run npm run update\./);
});
test('unhealthy containers block; Compose NDJSON and duplicate IDs fail safely',async()=>{
 const m=mock({unhealthy:['shared-db']});await assert.rejects(startExisting({runDocker:m.runDocker,env:{},withAI:false,waitMs:0}),/not ready/);
 const row=JSON.stringify({Service:'gateway',ID:'123456789abc'});
 assert.deepEqual(resolveExistingServices(row,['gateway']),[{service:'gateway',id:'123456789abc'}]);
 assert.throws(()=>resolveExistingServices(row+'\n'+row,['gateway']),/ambiguous/);
});
