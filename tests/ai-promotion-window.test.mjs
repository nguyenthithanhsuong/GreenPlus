import test from 'node:test';
import assert from 'node:assert/strict';
import { validAiResponse } from '../packages/ai-core/ai-response-contract.mjs';
import { serverlessPromotion } from '../packages/ai-core/serverless-ai.mjs';
const payload={store_id:'00000000-0000-4000-8000-000000000001',product_id:'00000000-0000-4000-8000-000000000002',
 batch_id:'00000000-0000-4000-8000-000000000003',available:20,expiry_days:2,daily_demand:1,confidence:'low'};
test('AI promotion rejects fabricated future and expired windows before persistence',()=>{
 const valid=serverlessPromotion(payload);
 assert.equal(valid.eligible,true);
 assert.equal(validAiResponse('promotion',valid,payload),true);
 const now=Date.now();
 for(const [start,end] of [[now+86400000*30,now+86400000*31],[now-86400000*2,now-86400000],
 [now,now+86400000*3]]) {
  assert.equal(validAiResponse('promotion',{...valid,suggested_start_at:new Date(start).toISOString(),
   suggested_end_at:new Date(end).toISOString()},payload),false);
 }
});
