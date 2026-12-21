import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";

/** No provider or cash settlement verification is connected to this endpoint. */
const handlerPOST = withSentry(async (request: Request) => {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.orderId !== "string" || !body.orderId.trim() ||
      typeof body.amount !== "number" || !Number.isFinite(body.amount) || body.amount <= 0 ||
      !["cod", "momo", "vnpay"].includes(body.method)) {
    return NextResponse.json({ error: "Invalid payment request" }, { status: 400 });
  }
  return NextResponse.json({ code: "PAYMENT_NOT_IMPLEMENTED" }, { status: 501 });
});

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
