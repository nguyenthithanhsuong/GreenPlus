import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { readOwnedAddress } from "../../../../../backend/modules/addresses/saved-address.mjs";
import { resolveCustomerAddressFallback } from "../../../../../backend/modules/addresses/vn-address-resolver";
import { getSupabaseServer } from "../../../../../backend/core/supabase";
import { LocationError } from "../../../../../../packages/location/index.mjs";
import { withSentry } from "@/lib/with-sentry";
import { AppError } from "../../../../../backend/core/errors";
import {
  assertCustomerId,
  requireCustomerIdentity,
} from "../../../../../backend/core/request-auth";
import { resolveStoreContext } from "../../../../../backend/core/store-context";
import { routedCheckout } from "../../../../../backend/modules/shipping/shipping.service";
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
  expectedTotal?: number;
};

const handlerPOST = withSentry(async (request: Request) => {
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
    const quantity = body.quantity ?? 0;

    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(productId) || !Number.isInteger(quantity) || quantity <= 0 || quantity > 999) {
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
          expectedTotal:body.expectedTotal,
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

    const paymentMethod=typeof body.paymentMethod==='string'?body.paymentMethod.trim().toLowerCase():'cod';
    if(paymentMethod!=='cod')return NextResponse.json({error:'Hiện chỉ hỗ trợ COD',code:'PAYMENT_METHOD_UNAVAILABLE'},{status:422});
    const result=await routedCheckout(userId,store.storeId,{address:deliveryAddress,latitude:location.latitude,longitude:location.longitude},
      {productId,quantity,itemNote,idempotencyKey,note:body.note,expectedTotal:body.expectedTotal});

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

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
