import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AppError } from "../../../../../backend/core/errors";
import { deliveryTrackingFacade } from "../../../../../backend/modules/delivery-tracking/facades/delivery-tracking.facade";
import {
  getDockerDelivery,
  updateDockerDeliveryStatus,
} from "../../../../../backend/modules/delivery-tracking/canonical-delivery-api";
import type { DeliveryStatus } from "../../../../../backend/modules/delivery-tracking/delivery-tracking.types";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { logger } from "@/lib/logger";

type Context = {
  params: Promise<{
    orderId: string;
  }>;
};

const parseDeliveryStatus = (value: string | undefined): DeliveryStatus => {
  if (
    value === "assigned" ||
    value === "picked_up" ||
    value === "delivering" ||
    value === "delivered"
  ) {
    return value;
  }

  throw new AppError("Unsupported delivery status", 400);
};

const getHandler = async (_: Request, context: Context) => {
  const { orderId } = await context.params;
  logger.info("Get delivery detail attempt", { orderId });

  const start = Date.now();
  const detail = await deliveryTrackingFacade.getDeliveryDetail(orderId);

  logger.info("Get delivery detail success", {
    orderId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(detail, { status: 200 });
};

const patchHandler = async (request: Request, context: Context) => {
  const { orderId } = await context.params;

  const body = (await request.json()) as {
    status?: string;
    employeeId?: string;
    note?: string;
  };

  logger.info("Update delivery status attempt", {
    orderId,
    status: body.status,
  });

  const start = Date.now();
  const updated = await deliveryTrackingFacade.updateDeliveryStatus({
    orderId,
    employeeId: body.employeeId,
    status: parseDeliveryStatus(body.status),
    note: body.note,
  });

  logger.info("Update delivery status success", {
    orderId,
    status: body.status,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(updated, { status: 200 });
};

const onlineGet = withSentry(getHandler as Parameters<typeof withSentry>[0]);
const dockerGet = withSentry(async (request: Request, context: Context) => {
  const { orderId } = await context.params;
  return NextResponse.json(await getDockerDelivery(request, orderId), {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}, { publicRoute: true });

const handlerGET = (request: Request, context: Context) =>
  selectBackend() === "docker-multitenant"
    ? dockerGet(request, context)
    : onlineGet(request, context);

const onlinePatch = withSentry(
  patchHandler as Parameters<typeof withSentry>[0],
);
const dockerPatch = withSentry(async (request: Request, context: Context) => {
  const { orderId } = await context.params;
  const body = (await request.json()) as {
    status?: string;
    employeeId?: string;
    note?: string;
  };
  const updated = await updateDockerDeliveryStatus(request, {
    orderId,
    status: parseDeliveryStatus(body.status),
    employeeId: body.employeeId,
    note: body.note,
  });
  return NextResponse.json(updated, { status: 200 });
}, { publicRoute: true });

const handlerPATCH = (request: Request, context: Context) =>
  selectBackend() === "docker-multitenant"
    ? dockerPatch(request, context)
    : onlinePatch(request, context);

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const PATCH = withProviderRoute(handlerPATCH);
