import { callAiService } from "../../../../packages/ai-core/ai-client.mjs";
import { assertSameStore, validUuid } from "../../../../packages/ai-core/policy.mjs";
import { aiDb, resultOrFail } from "./db";
import { AiError } from "./errors";
import { consumeAiQuota } from "./quota";
import { latestForecasts } from "./forecasts";
import { storeBusinessDay } from "./inventory";
import type { AiActor } from "./types";

export async function listSuggestions(storeId:string) {
  const {data,error} = await aiDb().from("promotion_suggestions")
    .select("id,product_id,batch_id,status,reason,suggested_discount_pct,suggested_start_at,suggested_end_at,expected_sell_through,model_version,created_at")
    .eq("store_id",storeId).order("created_at",{ascending:false}).limit(100);
  return resultOrFail(data,error);
}
export async function generateSuggestions(actor:AiActor) {
  await consumeAiQuota(actor,"promotions");
  const today = storeBusinessDay();
  const todayStart = Date.parse(`${today}T00:00:00+07:00`);
  const recent=(await latestForecasts(actor.storeId)).filter(row => row.batch_id &&
    typeof row.created_at === "string" && Date.parse(row.created_at) >= todayStart);
  const best = new Map<string,typeof recent[number]>();
  for (const row of recent) { const key=`${row.product_id}:${row.batch_id}`; if (!best.has(key)) best.set(key,row); }
  const known=await listSuggestions(actor.storeId);
  const pending=new Set(known.filter((row)=>row.status==="pending").map((row)=>`${row.product_id}:${row.batch_id}`));
  const candidates = [...best.values()].filter(row => !pending.has(`${row.product_id}:${row.batch_id}`)).slice(0,50);
  if (!candidates.length) return { created:0, suggestions:known };
  const db = aiDb();
  const batchIds = candidates.map(row => String(row.batch_id));
  const [batches, stock] = await Promise.all([
    db.from("batches").select("batch_id,product_id,expire_date").eq("store_id",actor.storeId)
      .eq("status","available").in("batch_id",batchIds),
    db.from("inventory").select("batch_id,quantity_available").eq("store_id",actor.storeId).in("batch_id",batchIds),
  ]);
  const byBatch = new Map(resultOrFail(batches.data,batches.error).map(batch => [batch.batch_id,batch]));
  const availableByBatch = new Map<string,number>();
  for (const item of resultOrFail(stock.data,stock.error)) {
    availableByBatch.set(item.batch_id,(availableByBatch.get(item.batch_id) ?? 0)+Number(item.quantity_available));
  }
  const generated=[];
  for (const row of candidates) {
    const batch = byBatch.get(row.batch_id);
    const available = availableByBatch.get(row.batch_id);
    if (!batch || batch.product_id !== row.product_id || !Number.isSafeInteger(available) || !available || available <= 0) continue;
    const expiryDays = batch.expire_date ? (Date.parse(batch.expire_date) - Date.parse(today))/86400000 : null;
    if (expiryDays !== null && (!Number.isInteger(expiryDays) || expiryDays <= 0)) continue;
    const result=await callAiService("promotion", {store_id:actor.storeId,product_id:row.product_id,batch_id:row.batch_id,
      available,expiry_days:expiryDays,daily_demand:row.predicted_daily_units,confidence:row.confidence});
    if (!result.eligible) continue;
    assertSameStore(actor.storeId,String(result.store_id));
    if (result.product_id!==row.product_id || result.batch_id!==row.batch_id || result.approval_required!==true)
      throw new AiError("Đề xuất AI không hợp lệ",503);
    const discount=Number(result.suggested_discount_pct);
    if (!Number.isFinite(discount) || discount<=0 || discount>50) throw new AiError("Mức giảm AI không an toàn",503);
    const suggestion={store_id:actor.storeId,product_id:row.product_id,batch_id:row.batch_id,
      suggested_discount_pct:discount,suggested_start_at:result.suggested_start_at,
      suggested_end_at:result.suggested_end_at,reason:result.reason,
      expected_sell_through:result.expected_sell_through,model_version:result.model_version,status:"pending"};
    const inserted=await db.from("promotion_suggestions").insert(suggestion).select("id").single();
    if (inserted.error?.code === "23505" && inserted.error.message.includes("ai_one_pending_suggestion")) continue;
    if (inserted.error) throw new AiError("Không lưu được đề xuất",503);
    generated.push(inserted.data);
  }
  return { created:generated.length, suggestions:await listSuggestions(actor.storeId) };
}
export async function decideSuggestion(actor:AiActor,id:string,choice:string,discount?:number) {
  if (!validUuid(id) || !["accepted","rejected"].includes(choice)) throw new AiError("Quyết định không hợp lệ",400);
  if (discount!=null && (!Number.isFinite(discount) || discount<=0 || discount>50)) throw new AiError("Mức giảm phải từ 0 đến 50%",400);
  const {data,error}=await aiDb().rpc("ai_decide_promotion",{p_store:actor.storeId,p_suggestion:id,
    p_actor:actor.id,p_decision:choice,p_discount:discount??null});
  if (error?.code === "42501") throw new AiError("Không có quyền duyệt tại cửa hàng này",403);
  if (error?.code === "P0002") throw new AiError("Không tìm thấy đề xuất",404);
  if (error && ["23514","23505","40001","40P01"].includes(error.code))
    throw new AiError("Đề xuất, tồn kho hoặc hạn sử dụng đã thay đổi. Vui lòng tải lại.",409);
  if (error?.code === "22023") throw new AiError("Quyết định không hợp lệ",400);
  return resultOrFail(data,error);
}
