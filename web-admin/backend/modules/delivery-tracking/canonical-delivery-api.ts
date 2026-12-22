import { staffCookiePattern } from "../../../../packages/supabase-shared/src/staff-surface.mjs";
import { canonicalAction } from "../../../../packages/supabase-shared/src/canonical-request.mjs";
import { AppError } from "../../core/errors";
import { resolveTenantScope } from "../../core/tenant-request";
import type {
  AssignShipperInput,
  DeliveryShipperOption,
  DeliveryStatus,
  DeliveryTrackingDetailRow,
  DeliveryTrackingFilterInput,
  DeliveryTrackingRow,
} from "./delivery-tracking.types";

type BusinessAction =
  | "admin-deliveries"
  | "admin-delivery-detail"
  | "admin-delivery-shippers"
  | "admin-delivery-assign"
  | "admin-delivery-status";

export function selectedStoreId(request: Request): string {
  const cookie = request.headers.get("cookie") ?? "";
  const cookieStore = cookie.match(staffCookiePattern("store"))?.[1];
  let storeId: string;
  try {
    storeId = decodeURIComponent(request.headers.get("x-greenplus-store-id") ?? cookieStore ?? "");
  } catch {
    throw new AppError("Invalid store scope", 400);
  }
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(storeId))
    throw new AppError("Select an authorized store", 400);
  return storeId;
}

export async function resolveSelectedStoreId(request: Request): Promise<string> {
  const headerStore = request.headers.get("x-greenplus-store-id");
  const cookie = request.headers.get("cookie") ?? "";
  const cookieStore = cookie.match(staffCookiePattern("store"))?.[1];
  if (headerStore || cookieStore) return selectedStoreId(request);
  const scope = await resolveTenantScope(request);
  if (scope?.storeIds[0]) return scope.storeIds[0];
  throw new AppError("Select an authorized store", 400);
}

async function call<T>(request: Request, action: BusinessAction, payload: unknown): Promise<T> {
  try {
    return await canonicalAction(request, "admin", await resolveSelectedStoreId(request))(action, payload) as T;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const status = Number((error as { status?: number })?.status);
    if ([400, 401, 403, 404, 409].includes(status))
      throw new AppError(status === 404 ? "Delivery not found" : "Delivery operation rejected", status);
    throw new AppError("Docker delivery service is unavailable", 503);
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function deliveryRow(value: unknown): DeliveryTrackingDetailRow {
  const row = record(value);
  const order = record(row?.orders);
  const shipper = record(row?.users);
  const customer = record(order?.users);
  const status = row?.status;
  if (typeof row?.delivery_id !== "string" || typeof row.order_id !== "string" ||
      !["assigned", "picked_up", "delivering", "delivered"].includes(String(status)) || !order) {
    throw new AppError("Invalid Docker delivery response", 503);
  }
  const amount = Number(order.total_amount ?? 0);
  if (!Number.isFinite(amount)) throw new AppError("Invalid Docker delivery amount", 503);
  return {
    delivery_id: row.delivery_id,
    order_id: row.order_id,
    employee_id: nullableText(row.employee_id),
    shipper_name: nullableText(shipper?.name),
    shipper_phone: nullableText(shipper?.phone),
    customer_name: nullableText(customer?.name),
    customer_phone: nullableText(customer?.phone),
    order_date: nullableText(order.order_date),
    delivery_address: typeof order.delivery_address === "string" ? order.delivery_address : "",
    total_amount: amount,
    status: status as DeliveryStatus,
    note: nullableText(row.note),
    pickup_time: nullableText(row.pickup_time),
    delivery_time: nullableText(row.delivery_time),
  };
}

export async function listDockerDeliveries(
  request: Request,
  filters: DeliveryTrackingFilterInput,
): Promise<DeliveryTrackingRow[]> {
  const result = await call<unknown>(request, "admin-deliveries", {});
  if (!Array.isArray(result)) throw new AppError("Invalid Docker delivery response", 503);
  return result.map(deliveryRow)
    .filter((row) => !filters.status || row.status === filters.status)
    .filter((row) => !filters.employeeId || row.employee_id === filters.employeeId)
    .filter((row) => {
      const source = row.order_date ?? row.pickup_time ?? row.delivery_time;
      if (!source) return !filters.fromDate && !filters.toDate;
      const timestamp = Date.parse(source);
      if (Number.isNaN(timestamp)) return true;
      if (filters.fromDate && timestamp < Date.parse(`${filters.fromDate}T00:00:00.000Z`)) return false;
      if (filters.toDate && timestamp > Date.parse(`${filters.toDate}T23:59:59.999Z`)) return false;
      return true;
    });
}

export async function listDockerShippers(request: Request): Promise<DeliveryShipperOption[]> {
  const result = await call<unknown>(request, "admin-delivery-shippers", {});
  if (!Array.isArray(result)) throw new AppError("Invalid Docker shipper response", 503);
  return result.map((value) => {
    const row = record(value);
    if (typeof row?.user_id !== "string" || typeof row.name !== "string")
      throw new AppError("Invalid Docker shipper response", 503);
    return {
      user_id: row.user_id,
      name: row.name,
      phone: nullableText(row.phone),
      role_name: nullableText(row.role_name),
      status: nullableText(row.status),
    };
  });
}

export async function getDockerDelivery(request: Request, orderId: string): Promise<DeliveryTrackingDetailRow> {
  const result = await call<unknown>(request, "admin-delivery-detail", { orderId });
  return deliveryRow(result);
}

export async function assignDockerShipper(
  request: Request,
  input: AssignShipperInput,
): Promise<DeliveryTrackingDetailRow> {
  const result = await call<unknown>(request, "admin-delivery-assign", input);
  return deliveryRow(result);
}

export async function updateDockerDeliveryStatus(
  request: Request,
  input: { orderId: string; status: DeliveryStatus; employeeId?: string; note?: string },
): Promise<DeliveryTrackingDetailRow> {
  const result = await call<unknown>(request, "admin-delivery-status", input);
  return deliveryRow(result);
}
