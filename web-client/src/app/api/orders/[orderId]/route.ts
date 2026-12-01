import {
  resolveDeliveryAddress,
  LocationError,
} from "../../../../../../packages/location/index.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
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

export const GET = withSentry(async (request: Request, context: Context) => {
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

export const PUT = withSentry(async (request: Request, context: Context) => {
  const identity = await requireCustomerIdentity(request);
  let userId = "";
  let orderId = "";

  try {
    const body = (await request.json()) as UpdateOrderBody;
    const store = await resolveStoreContext(body.storeId, identity);

    userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);
    const deliveryAddress =
      body.deliveryAddress?.trim() ?? body.delivery_address?.trim();

    let location;
    if (deliveryAddress !== undefined) {
      try {
        location = await resolveDeliveryAddress(deliveryAddress);
      } catch (error) {
        return NextResponse.json(
          {
            error:
              error instanceof Error
                ? error.message
                : "Địa chỉ giao không hợp lệ",
          },
          { status: error instanceof LocationError ? error.status : 422 },
        );
      }
    }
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

    const result = await orderFacade.updateOrder({
      userId,
      storeId: store.storeId,
      orderId,
      deliveryAddress,
      deliveryLatitude: location?.latitude,
      deliveryLongitude: location?.longitude,
      deliveryFee:
        typeof deliveryFeeRaw === "undefined"
          ? undefined
          : Number(deliveryFeeRaw),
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
