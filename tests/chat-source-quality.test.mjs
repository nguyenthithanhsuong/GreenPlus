import test from 'node:test';import assert from 'node:assert/strict';
import {serverlessChat} from '../packages/ai-core/serverless-ai.mjs';
import {readAuthorizedOrderStatus} from '../packages/ai-core/order-insights.mjs';
const store_id='11111111-1111-4111-8111-111111111111';
const knowledge=[{id:'fee',question:'Phí giao hàng được tính như thế nào?',answer:'Phí giao hàng được tính theo khoảng cách.'},{id:'refund',question:'Khi nào được hoàn tiền?',answer:'Cửa hàng xem xét sau khi nhận yêu cầu.'},{id:'return',question:'Quy trình đổi trả hàng',answer:'Vào đơn hàng để gửi yêu cầu.'}];
test('synonyms improve recall and refund/return intent cannot silently cross',async()=>{
 const base={store_id,role:'customer',level:'medium',locale:'vi',knowledge};
 const fee=await serverlessChat({...base,question:'Phí ship tính sao?'});assert.deepEqual(fee.sources,['fee']);assert.equal(fee.answer,knowledge[0].answer);
 const refund=await serverlessChat({...base,question:'Trả lại tiền lúc nào?' });assert.deepEqual(refund.sources,['refund']);
 const missing=await serverlessChat({...base,question:'Hoàn tiền sau đổi trả được bao nhiêu ngày?',knowledge:[knowledge[2]]});assert.equal(missing.handoff,true);
});
test('generic receiving/check wording does not select an unrelated FAQ',async()=>{
 const result=await serverlessChat({store_id,role:'shipper',level:'low',locale:'vi',
  question:'Tôi cần kiểm tra gì trước khi nhận hàng?',
  knowledge:[{id:'certificate',question:'Kiểm tra chứng nhận VietGAP như thế nào?',answer:'Quét mã QR để xem chứng nhận.'},
   {id:'delivery-address',question:'Cách kiểm tra địa chỉ giao hàng của đơn được phân công?',answer:'Kiểm tra địa chỉ giao hàng và vị trí bản đồ.'}]});
 assert.equal(result.handoff,true);
 assert.deepEqual(result.sources,[]);
});
test('online explicit insufficient information does not fall back to unrelated FAQ',async()=>{
 const old={AI_LLM_URL:process.env.AI_LLM_URL,AI_LLM_KEY:process.env.AI_LLM_KEY,AI_LLM_MODEL:process.env.AI_LLM_MODEL};try{Object.assign(process.env,{AI_LLM_URL:'https://provider.example/v1/chat/completions',AI_LLM_KEY:'fake',AI_LLM_MODEL:'fake'});const response=await serverlessChat({store_id,role:'customer',level:'high',locale:'vi',knowledge,question:knowledge[0].question},{fetchImpl:async()=>Response.json({choices:[{message:{content:'INSUFFICIENT_INFORMATION'}}]})});assert.equal(response.handoff,true);assert.deepEqual(response.sources,[]);}finally{for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});
test('how-to question about tracking reaches FAQ, not the live order tool',async()=>{
 const db={from:()=>assert.fail('no lookup for how-to')};assert.equal(await readAuthorizedOrderStatus(db,{},'Theo dõi trạng thái đơn hàng ở đâu?'),null);assert.equal(await readAuthorizedOrderStatus(db,{},'Làm sao xem trạng thái đơn hàng?'),null);
});
