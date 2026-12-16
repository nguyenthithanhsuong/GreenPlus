import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessResponse } from "../../../../../packages/supabase-shared/src/business-api.mjs";
import { readOwnedAddress } from "../../../../backend/modules/addresses/saved-address.mjs";
import { getSupabaseServer } from "../../../../backend/core/supabase";
import { LocationError } from "../../../../../packages/location/index.mjs";
import { resolveCustomerAddressFallback } from "../../../../backend/modules/addresses/vn-address-resolver";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AppError } from "../../../../backend/core/errors";
import { orderFacade } from "../../../../backend/modules/orders/facades/order.facade";
import { PaymentMethod } from "../../../../backend/modules/orders/order.types";
import {
  assertCustomerId,
  requireCustomerIdentity,
} from "../../../../backend/core/request-auth";
import { logger } from "@/lib/logger";
import { resolveStoreContext } from "../../../../backend/core/store-context";
import { shippingQuote } from "../../../../backend/modules/shipping/shipping.service";

type CreateOrderBody = {
  userId?: string;
  user_id?: string;
  deliveryAddress?: string;
  deliveryAddressId?: string;
  delivery_address?: string;
  deliveryFee?: number;
  delivery_fee?: number;
  note?: string;
  paymentMethod?: string;
  payment_method?: string;
  storeId?: string;
  idempotencyKey?: string;
};

export const GET = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  let userId = "";

  try {
    const { searchParams } = new URL(request.url);
    const store = await resolveStoreContext(
      searchParams.get("storeId"),
      identity,
    );

    userId = assertCustomerId(
      searchParams.get("userId") ?? searchParams.get("user_id") ?? undefined,
      identity.userId,
    );
    if (selectBackend() === "docker-multitenant") {
      try {
        const items = await canonicalAction(request, "client", store.storeId)("client-orders", {});
        return NextResponse.json({ items }, { status: 200 });
      } catch (error) {
        return businessResponse(request, error);
      }
    }

    logger.info("Track orders attempt", { userId });

    if (!userId) {
      logger.error("Track orders failed - missing userId", {
        userId,
      });

      return NextResponse.json(
        { error: "userId is required" },
        { status: 400 },
      );
    }

    const start = Date.now();

    const result = await orderFacade.trackMyOrders(userId, store.storeId);

    logger.info("Track orders success", {
      userId,
      count: Array.isArray(result) ? result.length : 0,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json({ items: result }, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Track orders failed", {
        userId,
        message: error.message,
        status: error.statusCode,
      });

      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    throw error;
  }
});

export const POST = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  let userId = "";

  try {
    const body = (await request.json()) as CreateOrderBody;
    const headerKey = request.headers.get("Idempotency-Key")?.trim();
    const bodyKey = body.idempotencyKey?.trim();
    if (headerKey && bodyKey && headerKey !== bodyKey) {
      return NextResponse.json(
        {
          error: "Mã xác nhận đơn hàng không khớp.",
          code: "IDEMPOTENCY_KEY_MISMATCH",
        },
        { status: 400 },
      );
    }
    const idempotencyKey = headerKey || bodyKey || "";
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
      return NextResponse.json(
        {
          error:
            "Không thể xác nhận yêu cầu đặt hàng. Vui lòng tải lại trang và thử lại.",
          code: "INVALID_IDEMPOTENCY_KEY",
        },
        { status: 400 },
      );
    }

    userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);

    // Docker checkout uses the same transactional RPC, but resolves identity and
    // store/fee at the canonical gateway. No online fallback and no browser fee.
    if (selectBackend() === "docker-multitenant") {
      const payment = (body.paymentMethod ?? body.payment_method ?? "cod").trim().toLowerCase();
      if (payment !== "cod") return NextResponse.json({error:"Hiện chỉ hỗ trợ COD",code:"PAYMENT_METHOD_UNAVAILABLE"},{status:422});
      if (!body.storeId || !body.deliveryAddressId) return NextResponse.json({error:"Chọn cửa hàng và địa chỉ đã lưu"},{status:400});
      try {
        const result = await canonicalAction(request,"client",body.storeId)("checkout",{addressId:body.deliveryAddressId,idempotencyKey,note:body.note ?? ""});
        return NextResponse.json(result,{status:201});
      } catch (error) { return businessResponse(request,error); }
    }
    const store = await resolveStoreContext(body.storeId, identity);


    let deliveryAddress =
      body.deliveryAddress?.trim() ?? body.delivery_address?.trim() ?? "";

    let location;
    try {
      location = body.deliveryAddressId === undefined ? await resolveCustomerAddressFallback(deliveryAddress) : await readOwnedAddress(getSupabaseServer(),identity.userId,body.deliveryAddressId);
      if(body.deliveryAddressId !== undefined) deliveryAddress=location.address;
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Địa chỉ giao không hợp lệ",
        },
        { status: error instanceof LocationError ? error.status : (error as {status?:number})?.status ?? 422 },
      );
    }
    // NEVER trust deliveryFee from the browser: it could be forged to zero.
    const shipping = await shippingQuote(store.storeId, { latitude: location.latitude, longitude: location.longitude });
    const deliveryFee = shipping.fee;

    const note = body.note ?? "";

    const rawPaymentMethod = (
      body.paymentMethod?.trim() ??
      body.payment_method?.trim() ??
      "cod"
    ).toLowerCase();

    if (!["cod", "momo", "vnpay", "bank_transfer"].includes(rawPaymentMethod)) {
      return NextResponse.json({ error: "Phương thức thanh toán không hợp lệ" }, { status: 400 });
    }
    if (rawPaymentMethod !== "cod") {
      return NextResponse.json({ error: "Hiện chỉ hỗ trợ COD", code: "PAYMENT_METHOD_UNAVAILABLE" }, { status: 422 });
    }
    const paymentMethod: PaymentMethod = "cod";

    logger.info("Create order attempt", {
      userId,
      paymentMethod,
    });

    if (!userId || !deliveryAddress) {
      logger.error("Create order failed - missing required fields", {
        userId,
      });

      return NextResponse.json(
        { error: "userId and deliveryAddress are required" },
        { status: 400 },
      );
    }

    const start = Date.now();

    const result = await orderFacade.createOrderFromCart({
      userId,
      storeId: store.storeId,
      idempotencyKey,
      deliveryAddress,
      deliveryLatitude: location.latitude,
      deliveryLongitude: location.longitude,
      deliveryFee,
      note,
      paymentMethod,
    });

    logger.info("Create order success", {
      userId,
      paymentMethod,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Create order failed", {
        userId,
        message: error.message,
        status: error.statusCode,
      });

      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    throw error;
  }
});
