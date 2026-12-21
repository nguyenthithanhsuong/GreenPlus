import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { getSupabaseServer } from "../../../../../../backend/core/supabase";
import { parseMomoNotification } from "../../../../../../../packages/payment-gateways/momo.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handlerPOST(request: Request) {
  try {
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > 8192) return NextResponse.json({ message: "invalid" }, { status: 413 });
    const payload = await request.json() as Record<string, unknown>;
    const reference = typeof payload.orderId === "string" ? payload.orderId : "";
    const lookup = await getSupabaseServer().rpc("gp_lookup_payment_attempt", { p_reference: reference, p_provider: "momo" });
    if (lookup.error || !lookup.data) return NextResponse.json({ message: "not found" }, { status: 404 });
    const attempt = lookup.data as { amount: number; status: string };
    const event = parseMomoNotification(payload, { expectedReference: reference, expectedAmount: Number(attempt.amount) });
    if (!event.eventKey || event.success && !event.transactionId) return NextResponse.json({ message: "invalid event" }, { status: 400 });
    const applied = await getSupabaseServer().rpc("gp_apply_payment_notification", {
      p_provider: event.provider, p_reference: event.reference, p_transaction: event.transactionId,
      p_amount: event.amount, p_success: event.success, p_event_key: event.eventKey,
    });
    if (applied.error) return NextResponse.json({ message: "retry" }, { status: 503 });
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "invalid" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}

export const POST = withProviderRoute(handlerPOST);
