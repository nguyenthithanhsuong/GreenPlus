/** Tiny synthetic comparison of DB-level contention. Local, disposable demo only.
 * Does not touch table data, change config, hold locks, or prove tenant-level CPU use.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run=promisify(execFile);
const args=process.argv.slice(2);
if(args.length!==1||args[0]!=='--confirm-demo'){
  console.error('Usage: node scripts/demo-shared-db-pressure.mjs --confirm-demo');process.exit(2);
}
const opts={timeout:5000,maxBuffer:65536,windowsHide:true};
const context=(await run('docker',['context','inspect','--format','{{.Endpoints.docker.Host}}'],opts)).stdout.trim();
if(!/^(unix:\/\/|npipe:\/\/)/.test(process.env.DOCKER_HOST||context))throw Error('Only local Docker is allowed');
const shared={service:'full-shared-db',db:'greenplus_full_shared'};
const dedicated={service:'full-enterprise-a-db',db:'greenplus_full_enterprise_a'};
for(const t of [shared,dedicated]){
  t.name='greenplus-three-tier-'+t.service+'-1';
  const out=(await run('docker',['inspect','--format','{{json .Config.Labels}} {{json .State.Running}}',t.name],opts)).stdout.trim();
  const cut=out.lastIndexOf(' '),labels=JSON.parse(out.slice(0,cut));
  if(labels['com.docker.compose.project']!=='greenplus-three-tier'||labels['com.docker.compose.service']!==t.service||out.slice(cut+1)!=='true')throw Error('Expected owned running demo DB missing');
}
async function sql(t,query){return (await run('docker',['exec','-e','PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=1500 -c lock_timeout=500',t.name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',t.db,'-c',query],opts)).stdout.trim();}
const probeSql='EXPLAIN (ANALYZE, FORMAT JSON) SELECT sum(length(md5(i::text))) FROM generate_series(1,20000) AS t(i)';
const workSql='SELECT sum(length(md5(i::text))) FROM generate_series(1,150000) AS t(i)';
async function probe(t,phase){
  const out=JSON.parse(await sql(t,probeSql));
  const ms=out[0]['Execution Time'];
  if(!Number.isFinite(ms))throw Error('Invalid execution timing');
  console.log(JSON.stringify({phase,db:t.db,executionMs:ms}));
  return ms;
}
const before={shared:[],dedicated:[]},during={shared:[],dedicated:[]};
for(let i=0;i<3;i++){
  before.shared.push(await probe(shared,'baseline'));
  before.dedicated.push(await probe(dedicated,'baseline'));
}
// Exactly one bounded synthetic read worker plus one probe at a time. No retries.
for(let i=0;i<2;i++){
  const results=await Promise.allSettled([sql(shared,workSql),probe(shared,'concurrent-shared')]);
  if(results.some(x=>x.status==='rejected'))throw Error('Stop: bounded shared run failed');
  during.shared.push(results[1].value);
  const remote=await Promise.allSettled([sql(shared,workSql),probe(dedicated,'concurrent-dedicated')]);
  if(remote.some(x=>x.status==='rejected'))throw Error('Stop: bounded dedicated run failed');
  during.dedicated.push(remote[1].value);
}
const avg=a=>Math.round(a.reduce((x,y)=>x+y,0)/a.length*100)/100;
console.table(['shared','dedicated'].map(k=>({database:k,baselineMeanMs:avg(before[k]),concurrentMeanMs:avg(during[k]),baselineSamples:before[k].length,concurrentSamples:during[k].length})));
console.log('Descriptive DB-only probe, no tenant CPU attribution; process startup may prevent overlap. Small sample or no difference is INCONCLUSIVE, not evidence of SLA or physical isolation.');
