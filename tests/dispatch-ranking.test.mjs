import test from 'node:test';
import assert from 'node:assert/strict';
import { rankDispatchCandidates } from '../packages/location/dispatch-ranking.mjs';
import { validDeliveryFix } from '../packages/location/delivery-fix.mjs';
const time=Date.parse('2026-12-20T05:00:00Z');
const now=()=>time;
const stamp=new Date(time).toISOString();
const pickup={latitude:10.8,longitude:106.7};
const candidate=(id,changes={})=>({user_id:id,available:true,active_deliveries:0,
 position:{...pickup,accuracy_m:12,recorded_at:stamp,captured_at:stamp},...changes});
const route=async()=>({meters:1000,seconds:120});
test('null island is not a usable device observation',()=>{
 assert.equal(validDeliveryFix({latitude:0,longitude:0,accuracy:12,capturedAt:stamp},time),false);
});
test('dispatch excludes unavailable, busy, stale and invalid points and ranks actual road duration',async()=>{
 const rows=[candidate('a'),candidate('b',{position:{...candidate('b').position,latitude:10.81}}),
 candidate('busy',{active_deliveries:1}),candidate('off',{available:false}),
 candidate('stale',{position:{...candidate('stale').position,captured_at:new Date(time-60000).toISOString()}}),
 candidate('missing',{position:null})];
 const data={pickup,items:rows};
 let calls=0;
 const result=await rankDispatchCandidates(data,async()=>data,{now,route:async origin=>{
  calls++; return {seconds:origin.latitude===10.81?50:100,meters:2000};
 }});
 assert.equal(calls,2);
 assert.deepEqual(result.routes.map(r=>r.id),['b','a']);
});
test('availability changes and new assignments during routing remove recommendations',async()=>{
 const data={pickup,items:[candidate('a'),candidate('b'),candidate('c')]};
 const current={pickup,items:[candidate('a',{available:false}),candidate('b',{active_deliveries:1})]};
 const result=await rankDispatchCandidates(data,async()=>current,{now,route});
 assert.equal(result.status,'unavailable');
 assert.deepEqual(result.routes,[]);
});
test('no fabricated route when provider errors or pickup changes',async()=>{
 const data={pickup,items:[candidate('a')]};
 assert.deepEqual((await rankDispatchCandidates(data,async()=>data,{now,route:async()=>{throw Error('offline')}})).routes,[]);
 assert.equal((await rankDispatchCandidates(data,async()=>({...data,pickup:{...pickup,latitude:10.9}}),{now,route})).status,'pickup_changed');
 assert.equal((await rankDispatchCandidates({...data,pickup:{latitude:0,longitude:0}},async()=>data,{now,route})).status,'missing_pickup');
});
test('route expiry during computation and six-candidate limit',async()=>{
 const data={pickup,items:Array.from({length:10},(_,i)=>candidate(String(i)))};
 let calls=0, clock=time;
 const result=await rankDispatchCandidates(data,async()=>{clock=time+46000;return data;},
 {now:()=>clock,route:async()=>{calls++;return {meters:50,seconds:1}}});
 assert.equal(calls,6);
 assert.equal(result.matched,10);
 assert.deepEqual(result.routes,[]);
});
