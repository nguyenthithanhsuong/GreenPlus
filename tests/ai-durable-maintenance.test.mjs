import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {processAiJob} from '../packages/ai-core/maintenance-worker.mjs';
import {canonicalMaintenance} from '../packages/supabase-shared/src/canonical-maintenance.mjs';
import {createCanonicalGateway} from '../docker/three-tier/canonical/gateway.mjs';
import {businessPayload,BUSINESS_OPS,businessSql} from '../docker/three-tier/canonical/business.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const store=id(1),foreign=id(2),key='a'.repeat(64),jwt='b'.repeat(64),identityKey='c'.repeat(64),identitySecret='d'.repeat(64);
const job={id:id(3),lease:id(4),kind:'complaints',payload:{store_id:store,text:'Synthetic fixture complaint'}};
const evaluation={runtime:'serverless',mode:'transparent_rules',requires_human_review:true,category:'quality',priority:'medium',confidence:0.9,signals:[]};
test('worker completes valid lease only after validated AI result',async()=>{
 const calls=[];
 const result=await processAiJob(store,async(action,s,args)=>{calls.push([action,s,args]);return action==='claim'?job:{status:'succeeded'};},{evaluate:async()=>evaluation});
 assert.equal(result.status,'succeeded');
 assert.deepEqual(calls[1],['finish',store,{jobId:job.id,lease:job.lease,failed:false,result:evaluation}]);
});
test('malformed AI response is retried and no malformed result is sent to persistence',async()=>{
 let args;
 await processAiJob(store,async(action,s,a)=>{if(action==='claim')return job;args=a;return {status:'retry'};},
 {evaluate:async()=>({...evaluation,requires_human_review:false})});
 assert.deepEqual(args,{jobId:job.id,lease:job.lease,failed:true,result:null});
});
test('cross-tenant lease is rejected without evaluating; ambiguous completion is not replayed',async()=>{
 let called=0;
 await assert.rejects(processAiJob(store,async()=>({...job,payload:{...job.payload,store_id:foreign}}),{evaluate:async()=>{called++;return evaluation}}),/Invalid maintenance lease/);
 assert.equal(called,0);
 let finishes=0;
 await assert.rejects(processAiJob(store,async action=>{if(action==='claim')return job;finishes++;throw Error('connection dropped')},
 {evaluate:async()=>evaluation}),/connection dropped/);
 assert.equal(finishes,1);
});
test('complaint business payload rejects forged actor/store and maps only explicit fields',()=>{
 assert.equal(BUSINESS_OPS['client-complaint-submit'].permission,'customer.complaints');
 assert.deepEqual(businessPayload('client-complaint-submit',{orderId:id(5),type:'quality',description:' synthetic complaint '}),
 {p_order:id(5),p_type:'quality',p_description:'synthetic complaint'});
 assert.throws(()=>businessPayload('client-complaint-submit',{orderId:id(5),type:'quality',description:'synthetic complaint',storeId:foreign}),/Unexpected/);
 assert.deepEqual(businessPayload('client-complaints',{}),{});
 assert.match(businessSql('shared','public'),/gp_submit_complaint\(\(c->>'store_id'\)::uuid,\(c->>'user_id'\)::uuid/);
});
test('canonical maintenance transport routes exact store with identity credential; invalid provider denied',async()=>{
 const env={GREENPLUS_DOCKER:'true',GREENPLUS_CANONICAL_IDENTITY_KEY:identityKey};
 const result=await canonicalMaintenance('claim',store,{},env,async(url,init)=>{
  assert.equal(url,'http://127.0.0.1:4200/v1/control/maintenance/'+store+'/claim');
  assert.equal(init.headers['x-greenplus-identity-key'],identityKey);
  assert.equal(init.headers['x-greenplus-canonical-key'],undefined);
  return Response.json(null);
 });
 assert.equal(result,null);
 await assert.rejects(canonicalMaintenance('claim',store,{}, {...env,GREENPLUS_DOCKER:'false'}),/Invalid canonical/);
});
test('gateway denies unauthorized and body override, forwards only signed tenant RPC',async()=>{
 let calls=0;
 const gateway=createCanonicalGateway({key,jwtSecret:jwt,identityKey,identitySecret,fetcher:async(input,init)=>{
  const url=new URL(input);calls++;
  if(url.hostname==='canonical-catalog-rest'){
   assert.equal(url.searchParams.get('store_id'),'eq.'+store);
   return Response.json([{store_id:store,tier:'regular',slot:'shared',status:'ACTIVE'}]);
  }
  assert.match(url.pathname,/rpc\/gp_claim_ai_job$/);
  assert.deepEqual(JSON.parse(init.body),{p_store:store});
  const claims=JSON.parse(Buffer.from(init.headers.Authorization.split('.')[1],'base64url'));
  assert.equal(claims.store_id,store);assert.equal(claims.role,'greenplus_canonical_write');
  assert.equal(init.headers['Content-Profile'],'public');
  return Response.json(null);
 }});
 await new Promise(resolve=>gateway.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+gateway.address().port+'/v1/control/maintenance/'+store+'/claim';
 const request=(body,key)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(key?{'x-greenplus-identity-key':key}:{})},body:JSON.stringify(body)});
 try {
  assert.equal((await request({},null)).status,401);
  assert.equal((await request({storeId:foreign},identityKey)).status,400);
  assert.equal(calls,0);
  const response=await request({},identityKey);
  assert.equal(response.status,200);assert.equal(await response.json(),null);assert.equal(calls,2);
 }finally{gateway.closeAllConnections();await new Promise(resolve=>gateway.close(resolve));}
});
test('job SQL only grants maintenance to trusted roles, with atomic complaint enqueue and lease guard',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/0034_durable_ai_maintenance.sql',import.meta.url),'utf8');
 assert.match(sql,/FOR UPDATE SKIP LOCKED/);
 assert.match(sql,/job\.lease_token IS DISTINCT FROM p_lease/);
 assert.match(sql,/INSERT INTO public\.complaints[\s\S]*INSERT INTO public\.gp_ai_jobs/);
 assert.match(sql,/REVOKE ALL ON FUNCTION[\s\S]*FROM PUBLIC,anon,authenticated/);
 assert.match(sql,/ALTER TABLE public\.gp_ai_jobs ENABLE ROW LEVEL SECURITY/);
});
