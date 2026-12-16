import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";

import { AppError } from "../../../../backend/core/errors";
import { deliveryTrackingFacade } from "../../../../backend/modules/delivery-tracking/facades/delivery-tracking.facade";
import {
  assignDockerShipper,
  listDockerDeliveries,
  updateDockerDeliveryStatus,
} from "../../../../backend/modules/delivery-tracking/canonical-delivery-api";
import type { DeliveryStatus } from "../../../../backend/modules/delivery-tracking/delivery-tracking.types";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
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

const onlinePost = withSentry(async (request: Request) => {
  const body = (await request.json()) as {
    orderId?: string;
    employeeId?: string;
    note?: string;
    status?: string;
  };
  logger.info("Assign shipper attempt", {
    orderId: body.orderId,
    employeeId: body.employeeId,
  });
  const start = Date.now();
  const assigned = await deliveryTrackingFacade.assignShipper({
    orderId: body.orderId ?? "",
    employeeId: body.employeeId ?? "",
    note: body.note,
  });
  const nextStatus = body.status ? parseDeliveryStatus(body.status) : undefined;
  if (nextStatus) {
    const updated = await deliveryTrackingFacade.updateDeliveryStatus({
      orderId: assigned.order_id,
      employeeId: assigned.employee_id ?? undefined,
      status: nextStatus,
      note: body.note,
    });
    logger.info("Assign shipper and update status success", {
      orderId: assigned.order_id,
      status: nextStatus,
      duration_ms: Date.now() - start,
    });
    return NextResponse.json(updated, { status: 201 });
  }
  logger.info("Assign shipper success", {
    orderId: assigned.order_id,
    duration_ms: Date.now() - start,
  });
  return NextResponse.json(assigned, { status: 201 });
});

const dockerPost = withSentry(async (request: Request) => {
  const body = (await request.json()) as {
    orderId?: string;
    employeeId?: string;
    note?: string;
    status?: string;
  };
  const assigned = await assignDockerShipper(request, {
    orderId: body.orderId ?? "",
    employeeId: body.employeeId ?? "",
    note: body.note,
  });
  let updated = assigned;
  if (body.status) {
    const status = parseDeliveryStatus(body.status);
    if (!status) throw new AppError("Unsupported delivery status", 400);
    updated = await updateDockerDeliveryStatus(request, {
      orderId: assigned.order_id,
      employeeId: assigned.employee_id ?? undefined,
      status,
      note: body.note,
    });
  }
  return NextResponse.json(updated, { status: 201 });
}, { publicRoute: true });

const routeContext = { params: Promise.resolve({}) };

export const GET = (request: Request) =>
  selectBackend() === "docker-multitenant"
    ? dockerGet(request, routeContext)
    : onlineGet(request, routeContext);

export const POST = (request: Request) =>
  selectBackend() === "docker-multitenant"
    ? dockerPost(request, routeContext)
    : onlinePost(request, routeContext);
