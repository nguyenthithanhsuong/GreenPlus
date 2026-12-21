import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";

/** No provider or cash settlement verification is connected to this endpoint. */
export const POST = withSentry(async (request: Request) => {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.orderId !== "string" || !body.orderId.trim() ||
      typeof body.amount !== "number" || !Number.isFinite(body.amount) || body.amount <= 0 ||
      !["cod", "momo", "vnpay"].includes(body.method)) {
    return NextResponse.json({ error: "Invalid payment request" }, { status: 400 });
  }
  return NextResponse.json({ code: "PAYMENT_NOT_IMPLEMENTED" }, { status: 501 });
});
