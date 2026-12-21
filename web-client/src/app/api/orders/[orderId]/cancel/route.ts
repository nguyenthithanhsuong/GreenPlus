import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessBody, businessResponse } from "../../../../../../../packages/supabase-shared/src/business-api.mjs";
import { NextResponse } from "next/server";
import {
  AppError,
  toErrorMessage,
} from "../../../../../../backend/core/errors";
import { orderFacade } from "../../../../../../backend/modules/orders/facades/order.facade";
import {
  assertCustomerId,
  requireCustomerIdentity,
} from "../../../../../../backend/core/request-auth";
import { logger } from "@/lib/logger";
import { resolveStoreContext } from "../../../../../../backend/core/store-context";

type Context = {
  params: Promise<{
    orderId: string;
  }>;
};

type CancelBody = {
  userId?: string;
  user_id?: string;
  note?: string;
  storeId?: string;
};

async function handlerPUT(request: Request, context: Context) {
  let userId = "";
  let orderId = "";

  try {
    const identity = await requireCustomerIdentity(request);
    const { orderId: id } = await context.params;
    orderId = id;

    const body = (await businessBody(request)) as CancelBody;
    if (!body || typeof body !== "object" || Array.isArray(body) || (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)))
      throw new AppError("Dữ liệu hủy đơn không hợp lệ",400);
    const store = await resolveStoreContext(body.storeId, identity);
    userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);

    logger.info("Cancel order attempt", {
      userId,
      storeId: store.storeId,
      orderId,
    });

    if (!userId) {
      logger.error("Cancel order failed - missing userId", {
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
        const result = await canonicalAction(request, "client", store.storeId)("client-order-cancel", { orderId, note: body.note ?? "" });
        return NextResponse.json(result, { status: 200 });
      } catch (error) { return businessResponse(request,error); }
    }
    const start = Date.now();

    const result = await orderFacade.cancelOrder({
      userId,
      storeId: store.storeId,
      orderId,
      note: body.note ?? "",
    });

    logger.info("Cancel order success", {
      userId,
      orderId,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Cancel order failed", {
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

    if ([400,403,413,415].includes(Number((error as {status?:number})?.status))) return businessResponse(request,error);
    logger.error("Cancel order unexpected error", {
      userId,
      orderId,
      error: toErrorMessage(error),
    });

    return NextResponse.json({ error: "Lỗi hệ thống, vui lòng thử lại sau" }, { status: 500 });
  }
}

export const dynamic = "force-dynamic";

export const PUT = withProviderRoute(handlerPUT);
