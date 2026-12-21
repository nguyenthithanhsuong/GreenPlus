import { runChat } from "../../../../packages/ai-core/chat-runtime.mjs";
import { readAuthorizedOrderStatus } from "../../../../packages/ai-core/order-insights.mjs";
import { safeText, validUuid } from "../../../../packages/ai-core/policy.mjs";
import { chatPreferences } from "../../../../packages/ai-core/chat-levels.mjs";
import { aiDb, resultOrFail } from "./db";
import { AiError } from "./errors";
import { knowledgeAudiencesForRole } from "./knowledge";
import { consumeAiQuota } from "./quota";
import type { AiActor } from "./types";

export async function listConversations(actor:AiActor) {
  const {data,error}=await aiDb().from("ai_conversations").select("id,role,created_at")
    .eq("store_id",actor.storeId).eq("actor_id",actor.id).order("created_at",{ascending:false}).limit(30);
  return resultOrFail(data,error);
}
export async function readConversation(actor:AiActor,id:string) {
  if (!validUuid(id)) throw new AiError("Hội thoại không hợp lệ",400);
  const {data:owner,error:ownerError}=await aiDb().from("ai_conversations").select("id")
    .eq("id",id).eq("store_id",actor.storeId).eq("actor_id",actor.id).maybeSingle();
  resultOrFail(owner,ownerError);
  if (!owner) throw new AiError("Hội thoại không tồn tại",404);
  const {data,error}=await aiDb().from("ai_messages").select("id,question,answer,answer_mode,confidence,source_ids,handoff,created_at")
    .eq("conversation_id",id).eq("store_id",actor.storeId).order("created_at",{ascending:true}).limit(100);
  return resultOrFail(data,error);
}
export async function askAi(actor:AiActor,question:unknown,conversationId?:unknown,level:unknown="low",locale:unknown="vi") {
  const preferences=chatPreferences(level,locale);
  const query=safeText(question,1500,2);
  if (!query) throw new AiError("Câu hỏi cần từ 2 đến 1500 ký tự",400);
  if (conversationId!=null && !validUuid(conversationId)) throw new AiError("Hội thoại không hợp lệ",400);
  await consumeAiQuota(actor,"chat");
  let id=conversationId as string | undefined;
  let history:{role:"user"|"assistant";content:string}[]=[];
  if (id) {
    const {data,error}=await aiDb().from("ai_conversations").select("id")
      .eq("id",id).eq("store_id",actor.storeId).eq("actor_id",actor.id).maybeSingle();
    resultOrFail(data,error);
    if (!data) throw new AiError("Hội thoại không tồn tại",404);
    const {data:previous,error:historyError}=await aiDb().from("ai_messages")
      .select("question,answer").eq("store_id",actor.storeId)
      .eq("conversation_id",id).order("created_at",{ascending:false}).limit(4);
    const earlier=resultOrFail(previous,historyError);
    history=earlier.slice().reverse().flatMap(row=>[
      {role:"user" as const,content:safeText(row.question,1200)||""},
      {role:"assistant" as const,content:safeText(row.answer,1200)||""}
    ]).filter(item=>Boolean(item.content));
  } else {
    const {data,error}=await aiDb().from("ai_conversations")
      .insert({store_id:actor.storeId,actor_id:actor.id,role:actor.role}).select("id").single();
    id=resultOrFail(data,error).id;
  }
  const db=aiDb();
  const orderInsight=preferences.level==="high" ? await readAuthorizedOrderStatus(db,{userId:actor.id,storeId:actor.storeId,role:actor.role},query,preferences.locale) : null;
  // No private order data is forwarded to external LLM providers.
  const {data:approved,error:knowledgeError}=orderInsight?{data:[],error:null}:await db.from("ai_knowledge")
    .select("id,question,answer").eq("store_id",actor.storeId)
    .eq("enabled",true).eq("review_status","approved").is("deleted_at",null)
    .in("audience",knowledgeAudiencesForRole(actor.role)).order("updated_at",{ascending:false}).order("id",{ascending:true}).limit(75);
  const knowledge=resultOrFail(approved,knowledgeError);
  const response=orderInsight??await runChat({store_id:actor.storeId,role:actor.role,question:query,
    knowledge:knowledge.map((row)=>({id:row.id,question:row.question,answer:row.answer})),history,...preferences});
  const answer=safeText(response.answer,6000);
  if (!answer || !Array.isArray(response.sources)) throw new AiError("Phản hồi AI không hợp lệ",503);
  const sources=response.sources;
  const {data,error}=await aiDb().from("ai_messages").insert({store_id:actor.storeId,conversation_id:id,
    actor_id:actor.id,question:query,answer,answer_mode:String(response.mode??"unknown").slice(0,50),
    confidence:Math.max(0,Math.min(1,Number(response.confidence??0))),source_ids:sources,
    handoff:response.handoff===true}).select("id").single();
  resultOrFail(data,error);
  return {conversationId:id,answer,mode:response.mode,level:preferences.level,runtime:"runtime" in response ? response.runtime : "local",effectiveLevel:"effectiveLevel" in response ? response.effectiveLevel : "low",confidence:response.confidence,sources,sourceDetails:knowledge.filter(row=>sources.includes(row.id)).map(row=>({id:row.id,question:row.question})),handoff:response.handoff,degraded:response.degraded===true};
}
