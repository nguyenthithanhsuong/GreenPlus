import {serverlessChat} from './serverless-ai.mjs';
import {safeText,validUuid} from './policy.mjs';
function fail(status){return Object.assign(new Error('Guest chat unavailable'),{status});}
// No external calls, tools, conversation storage or private/customer-only FAQ.
export async function askGuestChat(db,storeId,question,locale){
 if(!validUuid(storeId)||!safeText(question,500,2))throw fail(400);
 const quota=await db.rpc('gp_consume_guest_quota',{p_store:storeId});if(quota.error)throw fail(503);if(quota.data!==true)throw fail(429);
 const result=await db.from('ai_knowledge').select('id,question,answer').eq('store_id',storeId).eq('audience','customer').eq('guest_visible',true).eq('enabled',true).eq('review_status','approved').is('deleted_at',null).order('id').limit(75);
 if(result.error)throw fail(503);
 const answer=await serverlessChat({store_id:storeId,role:'customer',level:'low',locale:locale==='en'?'en':'vi',question,knowledge:result.data??[]});
 return {answer:answer.answer,sources:answer.sources,mode:answer.mode,confidence:answer.confidence,handoff:answer.handoff,level:'low'};
}
