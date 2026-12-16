import { NextResponse } from "next/server";
import { readOwnedAddress } from "../../../../../backend/modules/addresses/saved-address.mjs";
import { resolveCustomerAddressFallback } from "../../../../../backend/modules/addresses/vn-address-resolver";
import { getSupabaseServer } from "../../../../../backend/core/supabase";
import { LocationError } from "../../../../../../packages/location/index.mjs";
import { withSentry } from "@/lib/with-sentry";
import { AppError } from "../../../../../backend/core/errors";
import { orderFacade } from "../../../../../backend/modules/orders/facades/order.facade";
import { PaymentMethod } from "../../../../../backend/modules/orders/order.types";
import {
  assertCustomerId,
  requireCustomerIdentity,
} from "../../../../../backend/core/request-auth";
import { resolveStoreContext } from "../../../../../backend/core/store-context";
import { shippingQuote } from "../../../../../backend/modules/shipping/shipping.service";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessResponse } from "../../../../../../packages/supabase-shared/src/business-api.mjs";

export const runtime = "nodejs";

type BuyNowBody = {
  userId?: string;
  user_id?: string;
  storeId?: string;
  productId?: string;
  quantity?: number;
  itemNote?: string;
  deliveryAddress?: string;
  deliveryAddressId?: string;
  note?: string;
  paymentMethod?: string;
  idempotencyKey?: string;
};

const userBuyNowLocks = new Map<string, Promise<unknown>>();

async function withUserLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = userBuyNowLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  userBuyNowLocks.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (userBuyNowLocks.get(key) === chained) {
      userBuyNowLocks.delete(key);
    }
  }
}

export const POST = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  let userId = "";

  try {
    const body = (await request.json()) as BuyNowBody;
    const store = await resolveStoreContext(body.storeId, identity);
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
            "Không thể xác nhận yêu cầu đặt hàng. Vui lòng thử lại.",
          code: "INVALID_IDEMPOTENCY_KEY",
        },
        { status: 400 },
      );
    }

    userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);
    const productId = typeof body.productId === "string" ? body.productId.trim() : "";
    const quantity = Number(body.quantity ?? 0);

    if (!productId || !Number.isInteger(quantity) || quantity <= 0 || quantity > 999) {
      return NextResponse.json(
        { error: "Thông tin sản phẩm hoặc số lượng không hợp lệ." },
        { status: 400 },
      );
    }

    const itemNote =
      typeof body.itemNote === "string" && body.itemNote.trim()
        ? body.itemNote.trim().slice(0, 250)
        : null;

    if (selectBackend() === "docker-multitenant") {
      const paymentMethod =
        typeof body.paymentMethod === "string"
          ? body.paymentMethod.trim().toLowerCase()
          : "cod";
      if (paymentMethod !== "cod") {
        return NextResponse.json(
          {
            error: "Hiện chỉ hỗ trợ COD",
            code: "PAYMENT_METHOD_UNAVAILABLE",
          },
          { status: 422 },
        );
      }
      if (typeof body.deliveryAddressId !== "string" || !body.deliveryAddressId.trim()) {
        return NextResponse.json(
          { error: "Chọn một địa chỉ đã lưu trước khi đặt hàng." },
          { status: 400 },
        );
      }
      try {
        const result = await canonicalAction(
          request,
          "client",
          store.storeId,
        )("buy-now", {
          addressId: body.deliveryAddressId.trim(),
          idempotencyKey,
          note: body.note ?? "",
          productId,
          quantity,
          itemNote: itemNote ?? undefined,
        });
        return NextResponse.json(result, { status: 201 });
      } catch (error) {
        return businessResponse(request, error);
      }
    }

    let deliveryAddress = body.deliveryAddress?.trim() ?? "";
    let location;
    try {
      location =
        body.deliveryAddressId === undefined
          ? await resolveCustomerAddressFallback(deliveryAddress)
          : await readOwnedAddress(
              getSupabaseServer(),
              identity.userId,
              body.deliveryAddressId,
            );
      if (body.deliveryAddressId !== undefined) {
        deliveryAddress = location.address;
      }
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Địa chỉ giao không hợp lệ.",
        },
        {
          status:
            error instanceof LocationError
              ? error.status
              : ((error as { status?: number })?.status ?? 422),
        },
      );
    }

    const shipping = await shippingQuote(store.storeId, {
      latitude: location.latitude,
      longitude: location.longitude,
    });
    const deliveryFee = shipping.fee;

    const rawPaymentMethod = (body.paymentMethod?.trim() ?? "cod").toLowerCase();
    const paymentMethod: PaymentMethod =
      rawPaymentMethod === "momo" ||
      rawPaymentMethod === "vnpay" ||
      rawPaymentMethod === "bank_transfer"
        ? rawPaymentMethod
        : "cod";

    const note = body.note ?? "";

    // Isolated temporary cart so the user's existing shopping cart is NEVER touched.
    const result = await withUserLock(`${userId}:${store.storeId}`, async () => {
      const db = getSupabaseServer();
      const futureTimestamp = new Date(Date.now() + 5000).toISOString();
      const { data: tempCart, error: tempCartErr } = await db
        .from("carts")
        .insert({
          user_id: userId,
          store_id: store.storeId,
          created_at: futureTimestamp,
          updated_at: futureTimestamp,
        })
        .select("cart_id")
        .single();

      if (tempCartErr || !tempCart?.cart_id) {
        throw new AppError(
          "Không thể khởi tạo phiên mua ngay. Vui lòng thử lại.",
          500,
        );
      }

      const tempCartId = String(tempCart.cart_id);
      try {
        const { error: insertItemErr } = await db.from("cart_items").insert({
          cart_id: tempCartId,
          store_id: store.storeId,
          product_id: productId,
          quantity,
          note: itemNote,
        });

        if (insertItemErr) {
          throw new AppError(
            "Không thể chuẩn bị sản phẩm mua ngay.",
            500,
          );
        }

        return await orderFacade.createOrderFromCart({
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
      } finally {
        await db
          .from("cart_items")
          .delete()
          .eq("cart_id", tempCartId)
          .eq("store_id", store.storeId);
        await db
          .from("carts")
          .delete()
          .eq("cart_id", tempCartId)
          .eq("user_id", userId);
      }
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    throw error;
  }
});
