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
import { logger } from "@/lib/logger";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessResponse } from "../../../../../../packages/supabase-shared/src/business-api.mjs";

export const runtime = "nodejs";

type SelectiveCheckoutBody = {
  userId?: string;
  user_id?: string;
  storeId?: string;
  cartItemIds?: string[];
  deliveryAddress?: string;
  deliveryAddressId?: string;
  note?: string;
  paymentMethod?: string;
  idempotencyKey?: string;
};

const userSelectiveLocks = new Map<string, Promise<unknown>>();

async function withUserLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = userSelectiveLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  userSelectiveLocks.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (userSelectiveLocks.get(key) === chained) {
      userSelectiveLocks.delete(key);
    }
  }
}

export const POST = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  let userId = "";

  try {
    const body = (await request.json()) as SelectiveCheckoutBody;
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
            "Không thể xác nhận yêu cầu đặt hàng. Vui lòng tải lại trang và thử lại.",
          code: "INVALID_IDEMPOTENCY_KEY",
        },
        { status: 400 },
      );
    }

    userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);
    const requestedIds = Array.isArray(body.cartItemIds)
      ? Array.from(
          new Set(
            body.cartItemIds
              .filter((id): id is string => typeof id === "string")
              .map((id) => id.trim())
              .filter(Boolean),
          ),
        )
      : [];

    if (requestedIds.length === 0) {
      return NextResponse.json(
        { error: "Vui lòng chọn ít nhất 1 sản phẩm để đặt hàng." },
        { status: 400 },
      );
    }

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
        )("checkout-selected", {
          addressId: body.deliveryAddressId.trim(),
          idempotencyKey,
          note: body.note ?? "",
          cartItemIds: requestedIds,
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

    const result = await withUserLock(`${userId}:${store.storeId}`, async () => {
      const db = getSupabaseServer();

      // Find user's carts for this store (same ordering as checkout_cart / cart.repository)
      const { data: carts, error: cartErr } = await db
        .from("carts")
        .select("cart_id,updated_at,created_at")
        .eq("user_id", userId)
        .eq("store_id", store.storeId)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(20);

      if (cartErr || !carts?.length) {
        throw new AppError("Giỏ hàng của bạn đang trống.", 400);
      }

      const cartIds = carts.map((c) => String(c.cart_id));
      const { data: allItems, error: itemsErr } = await db
        .from("cart_items")
        .select("cart_item_id,cart_id,product_id,quantity,note")
        .in("cart_id", cartIds)
        .eq("store_id", store.storeId);

      if (itemsErr) {
        throw new AppError("Không thể đọc sản phẩm trong giỏ hàng.", 500);
      }

      // Identify active populated cart (matching checkout_cart RPC)
      const itemsByCart = new Map<string, typeof allItems>();
      for (const item of allItems ?? []) {
        const cid = String(item.cart_id);
        const bucket = itemsByCart.get(cid) ?? [];
        bucket.push(item);
        itemsByCart.set(cid, bucket);
      }

      const activeCart = carts.find(
        (c) => (itemsByCart.get(String(c.cart_id))?.length ?? 0) > 0,
      );
      if (!activeCart) {
        throw new AppError("Giỏ hàng của bạn đang trống.", 400);
      }

      const activeCartId = String(activeCart.cart_id);
      const activeItems = itemsByCart.get(activeCartId) ?? [];
      const selectedItems = activeItems.filter((item) =>
        requestedIds.includes(String(item.cart_item_id)),
      );

      if (selectedItems.length === 0) {
        throw new AppError(
          "Không tìm thấy các sản phẩm bạn đã chọn trong giỏ hàng.",
          400,
        );
      }

      // Fast path: user selected EVERY item in the active cart -> use standard checkout directly
      if (selectedItems.length === activeItems.length) {
        return orderFacade.createOrderFromCart({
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
      }

      // Subset path: create temporary cart newer than activeCart so atomic checkout_cart RPC
      // checks out ONLY the selected items with full stock/FEFO/promotion/idempotency guarantees.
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
          "Không thể khởi tạo phiên đặt hàng cho các sản phẩm đã chọn.",
          500,
        );
      }

      const tempCartId = String(tempCart.cart_id);
      try {
        const { error: insertItemsErr } = await db.from("cart_items").insert(
          selectedItems.map((item) => ({
            cart_id: tempCartId,
            store_id: store.storeId,
            product_id: item.product_id,
            quantity: item.quantity,
            note: item.note ?? null,
          })),
        );

        if (insertItemsErr) {
          throw new AppError(
            "Không thể chuẩn bị danh sách sản phẩm đã chọn.",
            500,
          );
        }

        const created = await orderFacade.createOrderFromCart({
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

        // Remove ONLY the checked-out items from the user's main cart
        const checkedIds = selectedItems.map((i) => String(i.cart_item_id));
        const { error: removeCheckedErr } = await db
          .from("cart_items")
          .delete()
          .in("cart_item_id", checkedIds)
          .eq("cart_id", activeCartId)
          .eq("store_id", store.storeId);

        if (removeCheckedErr) {
          logger.error("Selective checkout succeeded but failed cleaning main cart items", {
            userId,
            orderId: created.order_id,
            message: removeCheckedErr.message,
          });
        }

        return created;
      } finally {
        // Always clean up temporary cart artifacts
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
