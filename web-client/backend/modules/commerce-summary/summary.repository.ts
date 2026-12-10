import { getSupabaseServer } from "../../core/supabase";
import { AppError } from "../../core/errors";
import { buildCommerceSummary, type SummaryCart, type SummaryCartItem, type SummaryOrder } from "./summary-model";

const PAGE_SIZE = 500;

// PostgREST caps a response's rows. Never silently report a truncated total.
async function readAll<T>(load: (from: number, to: number) => PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
}>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await load(from, from + PAGE_SIZE - 1);
    if (error || !data) throw new AppError("Không tải được số liệu giỏ hàng và đơn hàng.", 503);
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

/** Read-only overview across the same active stores exposed by /api/stores. */
export async function readCustomerCommerceSummary(userId: string, signal: AbortSignal) {
  const db = getSupabaseServer();
  const [stores, carts, items, orders] = await Promise.all([
    readAll<{ store_id: string }>((from, to) => db.from("stores").select("store_id")
      .eq("status", "active").order("store_id").range(from, to).abortSignal(signal)),
    readAll<SummaryCart>((from, to) => db.from("carts").select("cart_id,store_id,updated_at,created_at")
      .eq("user_id", userId).order("cart_id").range(from, to).abortSignal(signal)),
    readAll<SummaryCartItem>((from, to) => db.from("cart_items")
      .select("cart_item_id,cart_id,store_id,quantity,carts!inner(user_id)")
      .eq("carts.user_id", userId).order("cart_item_id").range(from, to).abortSignal(signal)),
    readAll<SummaryOrder>((from, to) => db.from("orders").select("order_id,store_id,status")
      .eq("user_id", userId).order("order_id").range(from, to).abortSignal(signal)),
  ]);
  return buildCommerceSummary(userId, stores.map((store) => store.store_id), carts, items, orders);
}
