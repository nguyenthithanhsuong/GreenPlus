/**
 * Bounded, read-only seminar check on local disposable demo tenants.
 * No arbitrary URL, payload, SQL, external target or high concurrency.
 */
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { UUID } from '../docker/three-tier/canonical/contract.mjs';
const args=process.argv.slice(2);
const [a,b]=args.filter(x=>!x.startsWith('--'));
if(args.length!==3||!args.includes('--confirm-demo')||!UUID.test(a??'')||!UUID.test(b??'')||a===b||a!==a.toLowerCase()||b!==b.toLowerCase()){
  console.error('Usage: node scripts/demo-catalog-pressure.mjs <DEMO_STORE_A_UUID> <DEMO_STORE_B_UUID> --confirm-demo');
  process.exit(2);
}
const secrets=parseEnv(readFileSync(new URL('../docker/three-tier/.env',import.meta.url),'utf8'));
const identity=secrets.CANONICAL_IDENTITY_KEY, gateway=secrets.CANONICAL_GATEWAY_KEY;
if(!/^[a-f0-9]{64}$/.test(identity??'')||!/^[a-f0-9]{64}$/.test(gateway??''))throw Error('Initialize local canonical identity and gateway credentials first.');
const origin='http://127.0.0.1:4200';
async function snapshot(){
  const response=await fetch(origin+'/internal/catalog-pressure',{headers:{'x-greenplus-canonical-key':gateway},redirect:'error',signal:AbortSignal.timeout(4000)});
  if(!response.ok)throw Error('Local metrics endpoint unavailable');
  const data=await response.json();
  if(!Number.isInteger(data.limitPerMinute)||data.limitPerMinute<4||data.limitPerMinute>8)throw Error('For this bounded demo configure Gateway RPM between 4 and 8, then recreate Gateway.');
  return data;
}
const measurements=[];
async function sample(store,phase,name){
  const start=performance.now();
  const r=await fetch(origin+'/v1/public/tenants/'+store+'/catalog/products?limit=1',{
    headers:{'x-greenplus-identity-key':identity},redirect:'error',signal:AbortSignal.timeout(4000)
  });
  await r.body?.cancel();
  const row={phase,tenant:name,status:r.status,ms:Math.round(performance.now()-start)};
  measurements.push(row);console.log(JSON.stringify(row));
  if(![200,429].includes(r.status))throw Error('Demo stopped: unexpected HTTP '+r.status);
  return row;
}
await snapshot();
// At most 16 total catalog GETs, two concurrent. No retries.
for(const [id,label] of [[a,'A'],[b,'B']]){
  const x=await sample(id,'baseline',label);
  if(x.status!==200)throw Error('Baseline not ready or quota already used; wait for the next window.');
}
for(let i=0;i<10;i++){
  await Promise.all([sample(a,'bounded-load','A'),...(i===2||i===6||i===9?[sample(b,'bounded-load','B')]:[])]);
  await sleep(1000);
}
const end=await snapshot();
const summary=['A','B'].map(tenant=>{
  const rows=measurements.filter(r=>r.tenant===tenant&&r.phase==='bounded-load');
  const samples=rows.filter(r=>r.status===200).map(r=>r.ms).sort((a,b)=>a-b);
  return {tenant,ok:samples.length,rejected:rows.filter(r=>r.status===429).length,p95Ms:samples.length?samples[Math.ceil(samples.length*.95)-1]:null};
});
console.table(summary);
console.log('Gateway window:',JSON.stringify(end.tenants.filter(t=>t.storeId===a||t.storeId===b)));
const pass=summary[0].rejected>0&&summary[1].ok===3;
console.log(pass?'PASS: A throttled while B retained service in this small run.':'INCONCLUSIVE: check active window and other traffic; do not claim isolation.');
console.log('Latency sample is descriptive, not a statistical benchmark or proof of noisy-neighbor resource contention.');
if(!pass)process.exitCode=1;
