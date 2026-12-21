import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AppError, toErrorMessage } from "../../../../../backend/core/errors";
import { orderTrackingFacade } from "../../../../../backend/modules/orders/facades/order-tracking.facade";
import { logger } from "@/lib/logger";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessResponse } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { resolveSelectedStoreId } from "../../../../../backend/modules/delivery-tracking/canonical-delivery-api";

type Context = {
  params: Promise<{
    orderId: string;
  }>;
};

async function handleGET(request: Request, context: Context) {
  const { orderId } = await context.params;
  if (selectBackend() === "docker-multitenant") {
    try {
      const detail = await canonicalAction(
        request,
        "admin",
        await resolveSelectedStoreId(request),
      )("admin-order-detail", { orderId });
      if (!detail) return NextResponse.json({ error: "Order not found" }, { status: 404 });
      return NextResponse.json(detail, { status: 200 });
    } catch (error) {
      return businessResponse(request, error);
    }
  }
  logger.info("Get order detail attempt", { orderId });

  try {
    const start = Date.now();
    const detail = await orderTrackingFacade.getOrderDetail(orderId);

    logger.info("Get order detail success", {
      orderId,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(detail, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Get order detail failed", {
        orderId,
        message: error.message,
      });
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    logger.error("Get order detail unexpected error", {
      orderId,
      error: toErrorMessage(error),
    });
    return NextResponse.json({ error: "Lỗi hệ thống, vui lòng thử lại sau" }, { status: 500 });
  }
}

async function handlePATCH(request: Request, context: Context) {
  const { orderId } = await context.params;

  try {
    const body = (await request.json()) as {
      status?: string;
      note?: string;
      employeeId?: string;
    };

    if (selectBackend() === "docker-multitenant") {
      const updated = await canonicalAction(
        request,
        "admin",
        await resolveSelectedStoreId(request),
      )("admin-order-status", {
        orderId,
        status: body.status,
        note: body.note,
        employeeId: body.employeeId,
      });
      return NextResponse.json(updated, { status: 200 });
    }

    logger.info("Update order status attempt", {
      orderId,
      status: body.status,
      employeeId: body.employeeId,
    });

    const start = Date.now();
    const updated = await orderTrackingFacade.updateOrderStatus({
      orderId,
      status: body.status ?? "",
      note: body.note,
      employeeId: body.employeeId,
    });

    logger.info("Update order status success", {
      orderId,
      status: body.status,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(updated, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Update order status failed", {
        orderId,
        message: error.message,
      });
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    if (selectBackend() === "docker-multitenant") {
      return businessResponse(request, error);
    }

    logger.error("Update order status unexpected error", {
      orderId,
      error: toErrorMessage(error),
    });
    return NextResponse.json({ error: "Lỗi hệ thống, vui lòng thử lại sau" }, { status: 500 });
  }
}

const onlineGET = withSentry(handleGET);
const onlinePATCH = withSentry(handlePATCH);

const handlerGET = (request: Request, context: Context) =>
  selectBackend() === "docker-multitenant"
    ? handleGET(request, context)
    : onlineGET(request, context);

const handlerPATCH = (request: Request, context: Context) =>
  selectBackend() === "docker-multitenant"
    ? handlePATCH(request, context)
    : onlinePATCH(request, context);

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const PATCH = withProviderRoute(handlerPATCH);
