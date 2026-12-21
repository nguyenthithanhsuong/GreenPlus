import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";

import { deliveryTrackingFacade } from "../../../../../backend/modules/delivery-tracking/facades/delivery-tracking.facade";
import { listDockerShippers } from "../../../../../backend/modules/delivery-tracking/canonical-delivery-api";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { logger } from "@/lib/logger";

const onlineGet = withSentry(async () => {
  logger.info("List shippers attempt");

  const start = Date.now();

  const items = await deliveryTrackingFacade.listShippers();

  logger.info("List shippers success", {
    count: items.length,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json({ items, total: items.length }, { status: 200 });
});

const dockerGet = withSentry(async (request: Request) => {
  const items = await listDockerShippers(request);
  return NextResponse.json({ items, total: items.length }, { status: 200 });
}, { publicRoute: true });

const handlerGET = (request: Request) =>
  selectBackend() === "docker-multitenant"
    ? dockerGet(request, { params: Promise.resolve({}) })
    : onlineGet(request, { params: Promise.resolve({}) });

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
