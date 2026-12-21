import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessResponse } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { AppError } from "../../../../../backend/core/errors";
import { orderFacade } from "../../../../../backend/modules/orders/facades/order.facade";
import {
  assertCustomerId,
  requireCustomerIdentity,
} from "../../../../../backend/core/request-auth";
import { logger } from "@/lib/logger";
import { resolveStoreContext } from "../../../../../backend/core/store-context";

type Context = {
  params: Promise<{
    orderId: string;
  }>;
};

type UpdateOrderBody = {
  userId?: string;
  user_id?: string;
  deliveryAddress?: string;
  delivery_address?: string;
  deliveryFee?: number;
  delivery_fee?: number;
  note?: string;
  storeId?: string;
};

const handlerGET = withSentry(async (request: Request, context: Context) => {
  const identity = await requireCustomerIdentity(request);
  let userId = "";
  let orderId = "";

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

    const params = await context.params;
    orderId = params.orderId;

    logger.info("Get order detail attempt", { userId, orderId });

    if (!userId) {
      logger.error("Get order detail failed - missing userId", {
        userId,
        orderId,
      });

      return NextResponse.json(
        { error: "userId is required" },
        { status: 400 },
      );
    }
    if (selectBackend() === "docker-multitenant") {
      try {
        const detail = await canonicalAction(request, "client", store.storeId)("client-order-detail", { orderId });
        return NextResponse.json(detail, { status: 200 });
      } catch (error) {
        return businessResponse(request, error);
      }
    }

    const start = Date.now();

    const detail = await orderFacade.getOrderDetail(
      userId,
      store.storeId,
      orderId,
    );

    logger.info("Get order detail success", {
      userId,
      orderId,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(detail, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Get order detail failed", {
        userId,
        orderId,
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

const handlerPUT = withSentry(async (request: Request, context: Context) => {
  const identity = await requireCustomerIdentity(request);
  let userId = "";
  let orderId = "";

  try {
    const body = (await request.json()) as UpdateOrderBody;
    const store = await resolveStoreContext(body.storeId, identity);

    userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);
    const deliveryAddress = body.deliveryAddress ?? body.delivery_address;
    const deliveryFeeRaw = body.deliveryFee ?? body.delivery_fee;

    const note = body.note;

    const params = await context.params;
    orderId = params.orderId;

    logger.info("Update order attempt", { userId, orderId });

    if (!userId) {
      logger.error("Update order failed - missing userId", {
        userId,
        storeId: store.storeId,
        orderId,
      });

      return NextResponse.json(
        { error: "userId is required" },
        { status: 400 },
      );
    }

    const start = Date.now();

    if (selectBackend() === "docker-multitenant") {
      try {
        // Shipping address/fee remain frozen; only note is mutable.
        if (deliveryAddress !== undefined || deliveryFeeRaw !== undefined) {
          const detail = await canonicalAction(request,"client",store.storeId)("client-order-detail",{orderId}) as {delivery_address?:string;delivery_fee?:number};
          if ((deliveryAddress !== undefined && (typeof deliveryAddress !== "string" || deliveryAddress.trim() !== detail.delivery_address)) ||
              (deliveryFeeRaw !== undefined && (typeof deliveryFeeRaw !== "number" || deliveryFeeRaw !== Number(detail.delivery_fee))))
            return NextResponse.json({error:"Delivery address and fee cannot be changed after checkout"},{status:409});
        }
        const result = await canonicalAction(request,"client",store.storeId)("client-order-note",{orderId,note});
        return NextResponse.json(result,{status:200});
      } catch(error) { return businessResponse(request,error); }
    }
    const result = await orderFacade.updateOrder({
      userId,
      storeId: store.storeId,
      orderId,
      deliveryAddress,
      deliveryFee: deliveryFeeRaw,
      note,
    });

    logger.info("Update order success", {
      userId,
      orderId,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Update order failed", {
        userId,
        orderId,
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

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const PUT = withProviderRoute(handlerPUT);
