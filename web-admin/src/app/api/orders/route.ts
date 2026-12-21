import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { orderTrackingFacade } from "../../../../backend/modules/orders/facades/order-tracking.facade";
import { logger } from "@/lib/logger";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessResponse } from "../../../../../packages/supabase-shared/src/business-api.mjs";
import { resolveSelectedStoreId } from "../../../../backend/modules/delivery-tracking/canonical-delivery-api";

const dockerGet = withSentry(async (request: Request) => {
  const { searchParams } = new URL(request.url);
  try {
    const items = await canonicalAction(
      request,
      "admin",
      await resolveSelectedStoreId(request),
    )("admin-orders", {
      status: searchParams.get("status") ?? undefined,
      fromDate: searchParams.get("fromDate") ?? undefined,
      toDate: searchParams.get("toDate") ?? undefined,
    });
    if (!Array.isArray(items)) {
      return NextResponse.json({ error: "Invalid Docker order response" }, { status: 503 });
    }
    return NextResponse.json({ items, total: items.length }, { status: 200 });
  } catch (error) {
    return businessResponse(request, error);
  }
}, { publicRoute: true });

const onlineGet = withSentry(async (request: Request) => {
  const { searchParams } = new URL(request.url);

  const status = searchParams.get("status") ?? undefined;
  const fromDate = searchParams.get("fromDate") ?? undefined;
  const toDate = searchParams.get("toDate") ?? undefined;

  logger.info("List orders attempt", {
    status,
    fromDate,
    toDate,
  });

  const start = Date.now();

  const items = await orderTrackingFacade.listOrders({
    status,
    fromDate,
    toDate,
  });

  logger.info("List orders success", {
    count: items.length,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(
    {
      items,
      total: items.length,
    },
    { status: 200 },
  );
});

const handlerGET = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) =>
  selectBackend() === "docker-multitenant"
    ? dockerGet(request, context)
    : onlineGet(request, context);

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
