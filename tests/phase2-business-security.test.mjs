import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {addressInput,businessBody,businessResponse,rpcResult} from '../packages/supabase-shared/src/business-api.mjs';
import {traceChecksum,createTraceQr,verifyTraceQr} from '../packages/supabase-shared/src/traceability-integrity.mjs';
import {runChat} from '../packages/ai-core/chat-runtime.mjs';
import {askGuestChat} from '../packages/ai-core/guest-chat.mjs';
import {AiUnavailableError} from '../packages/ai-core/ai-client.mjs';
const id='12345678-1234-4234-8234-123456789abc';
const faq={id,question:'Delivery fee',answer:'Delivery fee is shown at checkout.'};
const payload={store_id:id,role:'customer',level:'low',locale:'en',question:faq.question,knowledge:[faq]};
test('address validation rejects invalid coordinates, IDs, missing default and empty fields',()=>{
 const valid={label:'Home',address:'Example street',latitude:10,longitude:106,isDefault:true};
 assert.equal(addressInput(valid).p_lat,10);
 for(const change of [{latitude:91},{longitude:Infinity},{latitude:'10'},{id:'bad'},{isDefault:undefined},{address:' '},{label:'x'.repeat(81)}])assert.throws(()=>addressInput({...valid,...change}));
});
test('business request rejects cross-origin and excessive body; errors never expose database messages',async()=>{
 const req=(body,origin='https://example.test')=>new Request('https://example.test/api/x',{method:'POST',body,headers:{origin,'content-type':'application/json','accept-language':'en'}});
 await assert.rejects(businessBody(req('{}','https://evil.test')),e=>e.status===403);
 await assert.rejects(businessBody(req(JSON.stringify({x:'a'.repeat(9000)}))),e=>e.status===413);
 const out=businessResponse(req('{}'),new Error('postgres://private'));
 assert.equal(out.status,503);assert.equal(out.headers.get('cache-control'),'no-store');assert.deepEqual(await out.json(),{code:'UNAVAILABLE',error:'Service temporarily unavailable'});
 assert.throws(()=>rpcResult({error:{code:'42501',message:'secret'}}),e=>e.status===403&&e.message==='RPC_FAILED');
});
test('QR integrity rejects tampering and distinguishes legacy unverified codes',()=>{
 const previous=process.env.GREENPLUS_QR_INTEGRITY_KEY;process.env.GREENPLUS_QR_INTEGRITY_KEY='aa'.repeat(32);
 try{const b={store_id:id,batch_id:id,product_id:id,supplier_id:id,harvest_date:'2026-11-01',expire_date:'2026-12-01'};
 const checksum=traceChecksum(b);assert.equal(verifyTraceQr(b,checksum,'1'),'verified');assert.equal(verifyTraceQr({...b,expire_date:'2027-01-01'},checksum,'1'),'invalid');assert.equal(verifyTraceQr(b,null,null),'legacy_unverified');assert.equal(new URLSearchParams(createTraceQr(b)).get('checksum'),checksum);}
 finally{if(previous===undefined)delete process.env.GREENPLUS_QR_INTEGRITY_KEY;else process.env.GREENPLUS_QR_INTEGRITY_KEY=previous;}
});
test('Low never calls remote; unavailable High safely falls back to approved FAQ',async()=>{
 const remote=async()=>{throw new AiUnavailableError();};
 const low=await runChat(payload,{remote:()=>assert.fail('Low called remote')});assert.equal(low.answer,faq.answer);
 const high=await runChat({...payload,level:'high'},{remote});assert.equal(high.answer,faq.answer);assert.equal(high.degraded,true);assert.equal(high.level,'high');
});
test('unavailable High hands off rather than returning an unrelated FAQ',async()=>{
 const remote=async()=>{throw new AiUnavailableError();};
 const result=await runChat({...payload,level:'high',question:'Tôi cần kiểm tra gì trước khi nhận hàng?',
  knowledge:[{id:'certificate',question:'Kiểm tra chứng nhận VietGAP như thế nào?',answer:'Quét mã QR để xem chứng nhận.'}]},{remote});
 assert.equal(result.handoff,true);assert.deepEqual(result.sources,[]);assert.equal(result.degraded,true);
});
test('guest chat is quota gated and selects only explicitly public approved knowledge',async()=>{
 const filters=[];const query={select(){return this;},eq(k,v){filters.push([k,v]);return this;},is(k,v){filters.push([k,v]);return this;},order(){return this;},limit(){return Promise.resolve({data:[faq]});}};
 const db={rpc:async(n,args)=>{assert.equal(n,'gp_consume_guest_quota');assert.equal(args.p_store,id);return {data:true};},from:t=>{assert.equal(t,'ai_knowledge');return query;}};
 const result=await askGuestChat(db,id,faq.question,'en');assert.equal(result.answer,faq.answer);assert.deepEqual(filters,[['store_id',id],['audience','customer'],['guest_visible',true],['enabled',true],['review_status','approved'],['deleted_at',null]]);
 await assert.rejects(askGuestChat({rpc:async()=>({data:false}),from:()=>assert.fail('quota bypass')},id,faq.question,'en'),e=>e.status===429);
});
test('new database objects use RLS and privileged RPC execution',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/0025_delivery_addresses_guest_security.sql',import.meta.url),'utf8');
 for(const name of ['gp_customer_addresses','gp_shipper_availability','gp_delivery_positions','gp_guest_quota'])assert.match(sql,new RegExp(`ALTER TABLE public\\.${name} ENABLE ROW LEVEL SECURITY`));
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.gp_write_address[\s\S]+FROM PUBLIC,anon,authenticated;/);assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.gp_write_address[\s\S]+TO service_role;/);
 assert.match(sql,/o\.user_id=p_user/);assert.match(sql,/x\.employee_id=p_user/);
});
test('guest publication is explicit and revoked when FAQ content or review status changes',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const route=read('web-admin/src/app/api/ai/knowledge/[id]/route.ts');
 assert.match(route,/actor\.role!=="manager"/);assert.match(route,/\.eq\("store_id",actor\.storeId\)/);assert.match(route,/\.eq\("review_status","approved"\)/);
 const sql=read('supabase/migrations/0025_delivery_addresses_guest_security.sql');assert.match(sql,/CREATE TRIGGER gp_reset_guest_visibility BEFORE UPDATE/);assert.match(sql,/NEW\.guest_visible=false/);
 const qr=read('web-admin/src/app/api/batches/[batchId]/integrity/route.ts');assert.match(qr,/!scope\.storeIds\.includes\(batch\.store_id\)/);assert.match(qr,/requireStorePermissionForUser\(actor\.id,batch\.store_id/);
});
