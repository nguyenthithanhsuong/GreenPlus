import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessBody, businessResponse, rpcResult, uuid } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { paymentProvider } from "../../../../../../packages/payment-gateways/registry.mjs";
import { requireCustomerIdentity } from "../../../../../backend/core/request-auth";
import { resolveStoreContext } from "../../../../../backend/core/store-context";
import { getSupabaseServer } from "../../../../../backend/core/supabase";

type Attempt = { reference: string; amount: number; provider: "momo" | "vnpay"; status: string; expires_at?: string };

const handlerPOST = withSentry(async (request: Request) => {
  try {
    if (Number(request.headers.get("content-length") ?? "0") > 4096) {
      return NextResponse.json({ error: "Yêu cầu quá lớn" }, { status: 413 });
    }
    const identity = await requireCustomerIdentity(request);
    const body = await businessBody(request) as Record<string, unknown>;
    const orderId = uuid(body.orderId);
    const provider = body.provider;
    const requestKey = request.headers.get("Idempotency-Key")?.trim() ?? "";
    const bodyKey = typeof body.requestKey === "string" ? body.requestKey.trim() : "";
    const key = requestKey || bodyKey;
    if (requestKey && bodyKey && requestKey !== bodyKey || !/^[A-Za-z0-9._:-]{8,128}$/.test(key) || (provider !== "momo" && provider !== "vnpay")) {
      return NextResponse.json({ error: "Thông tin thanh toán không hợp lệ" }, { status: 400 });
    }
    const selectedProvider = provider;
    const adapter = paymentProvider(selectedProvider);
    adapter.validate();
    const store = await resolveStoreContext(typeof body.storeId === "string" ? body.storeId : null, identity);
    let attempt: Attempt;
    if (selectBackend() === "docker-multitenant") {
      attempt = await canonicalAction(request, "client", store.storeId)("client-payment-begin", {
        orderId, provider, requestKey: key,
      }) as Attempt;
    } else {
      const result = await getSupabaseServer().rpc("gp_begin_online_payment", {
        p_order: orderId, p_user: identity.userId, p_store: store.storeId,
        p_provider: selectedProvider, p_request_key: key,
      });
      attempt = rpcResult(result) as Attempt;
    }
    if (!attempt || attempt.status !== "pending" || attempt.provider !== selectedProvider || !Number.isSafeInteger(Number(attempt.amount))) {
      return NextResponse.json({ error: "Không thể khởi tạo thanh toán" }, { status: 409 });
    }
    const payment = await adapter.create({ reference: attempt.reference, amount: Number(attempt.amount), orderInfo: `GreenPlus ${orderId}`,
      ...(selectedProvider === "vnpay" ? { ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "127.0.0.1" } : {}) });
    return NextResponse.json({ provider: payment.provider, reference: payment.reference, payUrl: payment.payUrl, expiresAt: attempt.expires_at ?? payment.expiresAt }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (selectBackend() === "docker-multitenant") return businessResponse(request, error);
    const code = (error as { code?: string })?.code;
    if (code === "PAYMENT_PROVIDER_NOT_CONFIGURED") return NextResponse.json({ error: "Cổng thanh toán chưa được cấu hình" }, { status: 503 });
    if (code === "PAYMENT_PROVIDER_UNAVAILABLE") return NextResponse.json({ error: "Cổng thanh toán tạm thời không khả dụng" }, { status: 502 });
    if (code === "P0002") return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    if (["40001", "22023"].includes(String(code))) return NextResponse.json({ error: "Đơn hàng không thể thanh toán hoặc yêu cầu bị xung đột" }, { status: 409 });
    throw error;
  }
});

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
