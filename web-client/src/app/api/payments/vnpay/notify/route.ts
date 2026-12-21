import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { getSupabaseServer } from "../../../../../../backend/core/supabase";
import { parseVnpayNotification } from "../../../../../../../packages/payment-gateways/vnpay.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function answer(code: string, message: string, status = 200) {
  return NextResponse.json({ RspCode: code, Message: message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function handlerGET(request: Request) {
  try {
    const url = new URL(request.url);
    if (url.search.length > 8192) return answer("99", "Invalid request", 400);
    const params: Record<string, string> = {};
    for (const [key, value] of url.searchParams) {
      if (Object.hasOwn(params, key)) return answer("99", "Duplicate parameter", 400);
      params[key] = value;
    }
    const reference = params.vnp_TxnRef ?? "";
    const lookup = await getSupabaseServer().rpc("gp_lookup_payment_attempt", { p_reference: reference, p_provider: "vnpay" });
    if (lookup.error || !lookup.data) return answer("01", "Order not found");
    const attempt = lookup.data as { amount: number };
    const event = parseVnpayNotification(params, { expectedReference: reference, expectedAmount: Number(attempt.amount) });
    if (!event.eventKey || event.success && !event.transactionId) return answer("99", "Invalid event", 400);
    const applied = await getSupabaseServer().rpc("gp_apply_payment_notification", {
      p_provider: event.provider, p_reference: event.reference, p_transaction: event.transactionId,
      p_amount: event.amount, p_success: event.success, p_event_key: event.eventKey,
    });
    if (applied.error) return answer("99", "Processing error", 503);
    return answer("00", "Confirm Success");
  } catch {
    return answer("97", "Invalid signature", 200);
  }
}

export const GET = withProviderRoute(handlerGET);
