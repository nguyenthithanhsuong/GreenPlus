import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessResponse } from "../../../../../packages/supabase-shared/src/business-api.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AppError } from "../../../../backend/core/errors";
import { orderFacade } from "../../../../backend/modules/orders/facades/order.facade";
import {
  assertCustomerId,
  requireCustomerIdentity,
} from "../../../../backend/core/request-auth";
import { logger } from "@/lib/logger";
import { resolveStoreContext } from "../../../../backend/core/store-context";

const handlerGET = withSentry(async (request: Request) => {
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

    logger.info("Track payment history attempt", { userId });

    if (!userId) {
      logger.error("Track payment history failed - missing userId", {
        userId,
      });

      return NextResponse.json(
        { error: "userId is required" },
        { status: 400 },
      );
    }

    if (selectBackend() === "docker-multitenant") {
      try {
        const items = await canonicalAction(request,"client",store.storeId)("client-payment-history",{});
        return NextResponse.json({items},{headers:{"Cache-Control":"no-store"}});
      } catch(error) { return businessResponse(request,error); }
    }
    const start = Date.now();

    const items = await orderFacade.trackMyPaymentHistory(
      userId,
      store.storeId,
    );

    logger.info("Track payment history success", {
      userId,
      count: Array.isArray(items) ? items.length : 0,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json({ items }, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Track payment history failed", {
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

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
