import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";

import { AppError } from "../../../../backend/core/errors";
import { deliveryTrackingFacade } from "../../../../backend/modules/delivery-tracking/facades/delivery-tracking.facade";
import {
  assignDockerShipper,
  listDockerDeliveries,
} from "../../../../backend/modules/delivery-tracking/canonical-delivery-api";
import type { AssignShipperInput, DeliveryStatus } from "../../../../backend/modules/delivery-tracking/delivery-tracking.types";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { businessBody } from "../../../../../packages/supabase-shared/src/business-api.mjs";
import { logger } from "@/lib/logger";

const parseDeliveryStatus = (
  value: string | null,
): DeliveryStatus | undefined => {
  if (!value) {
    return undefined;
  }

  if (
    value === "assigned" ||
    value === "picked_up" ||
    value === "delivering" ||
    value === "delivered"
  ) {
    return value;
  }

  throw new AppError("Unsupported delivery status filter", 400);
};

const onlineGet = withSentry(async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const status = parseDeliveryStatus(searchParams.get("status"));

  logger.info("List deliveries attempt", {
    status,
    employeeId: searchParams.get("employeeId"),
  });

  const start = Date.now();

  const items = await deliveryTrackingFacade.listDeliveries({
    status,
    fromDate: searchParams.get("fromDate") ?? undefined,
    toDate: searchParams.get("toDate") ?? undefined,
    employeeId: searchParams.get("employeeId") ?? undefined,
  });

  logger.info("List deliveries success", {
    count: items.length,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json({ items, total: items.length }, { status: 200 });
});

const dockerGet = withSentry(async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const status = parseDeliveryStatus(searchParams.get("status"));
  const dateFilter = (value: string | null) => {
    if (!value) return undefined;
    const timestamp = Date.parse(`${value}T00:00:00.000Z`);
    if (Number.isNaN(timestamp))
      throw new AppError("Date filter must use format YYYY-MM-DD", 400);
    return new Date(timestamp).toISOString().slice(0, 10);
  };
  const fromDate = dateFilter(searchParams.get("fromDate"));
  const toDate = dateFilter(searchParams.get("toDate"));
  if (fromDate && toDate && fromDate > toDate)
    throw new AppError("fromDate must be before or equal to toDate", 400);
  const items = await listDockerDeliveries(request, {
    status,
    fromDate,
    toDate,
    employeeId: searchParams.get("employeeId") ?? undefined,
  });
  return NextResponse.json({ items, total: items.length }, { status: 200 });
}, { publicRoute: true });

async function assignmentInput(request: Request): Promise<AssignShipperInput> {
  if (request.headers.get("origin") !== new URL(request.url).origin) throw new AppError("Invalid origin", 403);
  const body = await businessBody(request).catch((error: { status?: number }) => {
    throw new AppError("Invalid assignment request", error.status ?? 400);
  });
  const id = (value: unknown): value is string =>
    typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  if (!id(body.orderId) || !id(body.employeeId) || (body.expectedEmployeeId != null && !id(body.expectedEmployeeId)) ||
      (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) ||
      (body.status != null && typeof body.status !== "string"))
    throw new AppError("Invalid assignment", 400);
  return {
    orderId: body.orderId, employeeId: body.employeeId,
    expectedEmployeeId: body.expectedEmployeeId ?? null,
    status: parseDeliveryStatus(body.status ?? null), note: body.note,
  };
}

const onlinePost = withSentry(async (request: Request) =>
  NextResponse.json(await deliveryTrackingFacade.assignShipper(await assignmentInput(request)), { status: 201 }));
const dockerPost = withSentry(async (request: Request) =>
  NextResponse.json(await assignDockerShipper(request, await assignmentInput(request)), { status: 201 }),
{ publicRoute: true });

const routeContext = { params: Promise.resolve({}) };

const handlerGET = (request: Request) =>
  selectBackend() === "docker-multitenant"
    ? dockerGet(request, routeContext)
    : onlineGet(request, routeContext);

const handlerPOST = (request: Request) =>
  selectBackend() === "docker-multitenant"
    ? dockerPost(request, routeContext)
    : onlinePost(request, routeContext);

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
