// Server-only: imported exclusively by Next.js route handlers.
import { shipperDb } from "./shipper-db";
import { shipperIdentityDb } from "./identity-db";
import { selectBackend } from "../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../packages/supabase-shared/src/canonical-request.mjs";
import {
  ShipperError,
  requireDeliveryOperator,
  type ShipperUser,
} from "./shipper-auth";
import {
  allowedTransition,
  normalizeDelivery,
  safeOrderId,
} from "../lib/delivery-contract.mjs";
import { databasePoint, checkedStorePickup, checkedStorePickupConflict } from "../lib/map-helpers.mjs";

const columns =
  "delivery_id,order_id,employee_id,store_id,status,pickup_time,delivery_time,orders(order_date,delivery_address,delivery_latitude,delivery_longitude,total_amount,store_id,users(name))";

type DeliveryRow = {
  delivery_id: string;
  order_id: string;
  employee_id: string;
  store_id: string | null;
  status: string;
  pickup_time: string | null;
  delivery_time: string | null;
  orders: {
    order_date?: string | null;
    delivery_address: string | null;
    delivery_latitude: number | string | null;
    delivery_longitude: number | string | null;
    total_amount: number | null;
    note?: string | null;
    store_id: string | null;
    users: { name: string | null; phone?: string | null } | null;
  } | null;
};

type StoreMapRow = {
  store_id: string;
  name: string | null;
  phone: string | null;
  address: string | null;
  ward: string | null;
  district: string | null;
  city: string | null;
  latitude: number | string | null;
  longitude: number | string | null;
};

function isStoreMapRow(value: unknown): value is StoreMapRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const optionalText = (key: string) => row[key] === null || typeof row[key] === "string";
  const optionalCoordinate = (key: string) => row[key] === null || typeof row[key] === "number" || typeof row[key] === "string";
  return typeof row.store_id === "string" && optionalText("name") && optionalText("phone") &&
    optionalText("address") && optionalText("ward") && optionalText("district") && optionalText("city") &&
    optionalCoordinate("latitude") && optionalCoordinate("longitude");
}

async function assignedStores(user: ShipperUser): Promise<Set<string>> {
  const db = selectBackend() === "docker-multitenant" ? shipperIdentityDb() : shipperDb();
  const { data, error } = await db
    .from("store_members")
    .select("store_id")
    .eq("user_id", user.user_id)
    .eq("status", "active");
  if (error)
    throw new ShipperError(
      "Không xác minh được cửa hàng được phân quyền",
      503,
      "STORE_MEMBERSHIP_FAILED",
    );
  return new Set((data ?? []).map((member) => String(member.store_id)));
}

function scoped(row: DeliveryRow): boolean {
  return !!row.store_id && !!row.orders && row.orders.store_id === row.store_id;
}

function present(row: DeliveryRow) {
  return normalizeDelivery({
    delivery_id: row.delivery_id,
    order_id: row.order_id,
    store_id: row.store_id,
    status: row.status,
    pickup_time: row.pickup_time,
    order_date: row.orders?.order_date ?? null,
    delivery_time: row.delivery_time,
    customer_name: row.orders?.users?.name || "Khách hàng",
    delivery_address: row.orders?.delivery_address ?? "",
    total_amount: row.orders?.total_amount ?? 0,
  });
}

async function canonicalStoreDeliveries(user: ShipperUser, request: Request, storeId: string): Promise<DeliveryRow[]> {
  const rows = await canonicalAction(request, "shipper", storeId)("shipper-deliveries", {});
  if (!Array.isArray(rows) || rows.some((row) =>
    !row || row.store_id !== storeId || row.employee_id !== user.user_id || !scoped(row as DeliveryRow)
  )) {
    throw new ShipperError("Không tải được các đơn được phân công", 503, "DELIVERY_READ_FAILED");
  }
  return rows as DeliveryRow[];
}

export async function listShipperDeliveries(user: ShipperUser, request?: Request) {
  if (user.role_name === "admin") return [];
  const stores = await assignedStores(user);
  if (stores.size === 0) return [];
  if (selectBackend() === "docker-multitenant") {
    if (!request) throw new ShipperError("Thiếu ngữ cảnh phiên Shipper", 401, "SESSION_INVALID");
    const rows = (await Promise.all([...stores].map((storeId) =>
      canonicalStoreDeliveries(user, request, storeId)
    ))).flat();
    return rows
      .sort((a, b) => Date.parse(b.orders?.order_date ?? "") - Date.parse(a.orders?.order_date ?? ""))
      .slice(0, 100)
      .map(present);
  }
  const { data, error } = await shipperDb()
    .from("deliveries")
    .select(columns)
    .eq("employee_id", user.user_id)
    .in("store_id", Array.from(stores))
    // Keep a recent bounded window; the task list presents outstanding orders FIFO.
    .order("orders(order_date)", { ascending: false, nullsFirst: false })
    .order("delivery_id", { ascending: false })
    .limit(100);
  if (error)
    throw new ShipperError(
      "Không tải được các đơn được phân công",
      503,
      "DELIVERY_READ_FAILED",
    );
  return ((data ?? []) as unknown as DeliveryRow[])
    .filter((row) => scoped(row) && stores.has(row.store_id!))
    .map(present);
}

export async function updateShipperDelivery(
  user: ShipperUser,
  orderId: string,
  currentStatus: unknown,
  nextStatus: unknown,
  request?: Request,
) {
  requireDeliveryOperator(user);
  if (!safeOrderId(orderId))
    throw new ShipperError("Mã đơn không hợp lệ", 400, "INVALID_ORDER_ID");
  if (
    typeof currentStatus !== "string" ||
    typeof nextStatus !== "string" ||
    !allowedTransition(currentStatus, nextStatus)
  ) {
    throw new ShipperError(
      "Không thể chuyển trạng thái giao hàng như yêu cầu",
      409,
      "INVALID_STATUS_TRANSITION",
    );
  }
  if (selectBackend() === "docker-multitenant") {
    if (!request) throw new ShipperError("Thiếu ngữ cảnh phiên Shipper", 401, "SESSION_INVALID");
    const stores = await assignedStores(user);
    for (const storeId of stores) {
      const rows = await canonicalStoreDeliveries(user, request, storeId);
      if (!rows.some((row) => row.order_id === orderId)) continue;
      try {
        const changed = await canonicalAction(request, "shipper", storeId)("delivery-status", {
          orderId,
          currentStatus,
          status: nextStatus,
        });
        if (!changed || typeof changed !== "object" || Array.isArray(changed) ||
            (changed as DeliveryRow).order_id !== orderId ||
            (changed as DeliveryRow).employee_id !== user.user_id ||
            (changed as DeliveryRow).store_id !== storeId ||
            !scoped(changed as DeliveryRow)) {
          throw new ShipperError("Không cập nhật được đơn giao hàng", 503, "DELIVERY_UPDATE_FAILED");
        }
        return present(changed as DeliveryRow);
      } catch (error) {
        if (error instanceof ShipperError) throw error;
        const status = Number((error as { status?: number })?.status);
        if (status === 404) throw new ShipperError("Không tìm thấy đơn được giao", 404, "DELIVERY_NOT_FOUND");
        if (status === 409) throw new ShipperError("Đơn đã thay đổi hoặc không thể chuyển trạng thái", 409, "DELIVERY_CONFLICT");
        throw new ShipperError("Không cập nhật được đơn giao hàng", 503, "DELIVERY_UPDATE_FAILED");
      }
    }
    throw new ShipperError("Không tìm thấy đơn được giao", 404, "DELIVERY_NOT_FOUND");
  }
  const stores = await assignedStores(user);
  if (stores.size === 0)
    throw new ShipperError(
      "Không tìm thấy đơn được giao",
      404,
      "DELIVERY_NOT_FOUND",
    );
  const db = shipperDb();
  const { data, error } = await db
    .from("deliveries")
    .select(columns)
    .eq("order_id", orderId)
    .eq("employee_id", user.user_id)
    .maybeSingle();
  if (error)
    throw new ShipperError(
      "Không thể kiểm tra đơn giao hàng",
      503,
      "DELIVERY_READ_FAILED",
    );
  const row = data as unknown as DeliveryRow | null;
  if (!row || !scoped(row) || !stores.has(row.store_id!))
    throw new ShipperError(
      "Không tìm thấy đơn được giao",
      404,
      "DELIVERY_NOT_FOUND",
    );
  if (row.status !== currentStatus)
    throw new ShipperError(
      "Đơn đã được thay đổi. Hãy tải lại.",
      409,
      "DELIVERY_CONFLICT",
    );
  const patch: Record<string, string> = { status: nextStatus };
  if (nextStatus === "picked_up") patch.pickup_time = new Date().toISOString();
  if (nextStatus === "delivered")
    patch.delivery_time = new Date().toISOString();
  // Compare-and-swap + assignment + store scope to avoid concurrent/cross-tenant mutations.
  const { data: changed, error: updateError } = await db
    .from("deliveries")
    .update(patch)
    .eq("delivery_id", row.delivery_id)
    .eq("employee_id", user.user_id)
    .eq("store_id", row.store_id!)
    .eq("status", currentStatus)
    .select(columns)
    .maybeSingle();
  if (updateError?.code === "23514" || updateError?.code === "23503") {
    throw new ShipperError(
      "Đơn hàng chưa ở trạng thái Đang giao hoặc không khớp cửa hàng. Hãy báo quản lý kiểm tra trạng thái đơn trước khi xác nhận.",
      409,
      "ORDER_NOT_DELIVERING",
    );
  }
  if (updateError)
    throw new ShipperError(
      "Không cập nhật được đơn giao hàng",
      503,
      "DELIVERY_UPDATE_FAILED",
    );
  const updated = changed as unknown as DeliveryRow | null;
  if (!updated)
    throw new ShipperError(
      "Đơn đã thay đổi, vui lòng thử lại",
      409,
      "DELIVERY_CONFLICT",
    );
  if (!scoped(updated))
    throw new ShipperError(
      "Cửa hàng của đơn hàng không hợp lệ",
      409,
      "STORE_MISMATCH",
    );
  return present(updated);
}

/** Read just the verified delivery's store for the embedded map (never trust client store IDs). */
export async function getShipperMapDetails(user: ShipperUser, orderId: string, request?: Request) {
  requireDeliveryOperator(user);
  if (!safeOrderId(orderId))
    throw new ShipperError("Mã đơn không hợp lệ", 400, "INVALID_ORDER_ID");
  const stores = await assignedStores(user);
  if (!stores.size)
    throw new ShipperError(
      "Không tìm thấy đơn được giao",
      404,
      "DELIVERY_NOT_FOUND",
    );
  if (selectBackend() === "docker-multitenant") {
    if (!request) throw new ShipperError("Thiếu ngữ cảnh phiên Shipper", 401, "SESSION_INVALID");
    for (const storeId of stores) {
      try {
        const value = await canonicalAction(request, "shipper", storeId)("shipper-delivery-detail", { orderId });
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          throw new ShipperError("Không tải được chi tiết giao hàng", 503, "DELIVERY_READ_FAILED");
        }
        const detail = value as Record<string, unknown>;
        if (detail.orderId !== orderId || detail.storeId !== storeId || !isStoreMapRow(detail.store) ||
            detail.store.store_id !== storeId || typeof detail.coordinateConflict !== "boolean") {
          throw new ShipperError("Dữ liệu giao hàng không hợp lệ", 503, "DELIVERY_READ_FAILED");
        }
        const store = detail.store;
        const { pickup, warning: pickupWarning } = checkedStorePickupConflict(store, detail.coordinateConflict);
        return {
          orderId,
          status: String(detail.status ?? ""),
          customerName: String(detail.customerName || "Khách hàng"),
          customerPhone: typeof detail.customerPhone === "string" ? detail.customerPhone : null,
          storePhone: store.phone,
          note: typeof detail.note === "string" ? detail.note : null,
          totalAmount: typeof detail.totalAmount === "number" ? detail.totalAmount : null,
          storeId,
          pickup,
          pickupWarning,
          dropoff: databasePoint(
            typeof detail.dropoffLatitude === "number" || typeof detail.dropoffLatitude === "string" ? detail.dropoffLatitude : null,
            typeof detail.dropoffLongitude === "number" || typeof detail.dropoffLongitude === "string" ? detail.dropoffLongitude : null,
          ),
          storeName: String(store.name || "Cửa hàng GreenPlus"),
          storeAddress: [store.address, store.ward, store.district, store.city].filter(Boolean).join(", "),
          deliveryAddress: typeof detail.deliveryAddress === "string" ? detail.deliveryAddress : "",
        };
      } catch (error) {
        if (error instanceof ShipperError) throw error;
        const status = Number((error as { status?: number })?.status);
        if (status === 404) continue;
        if (status === 403) throw new ShipperError("Không tìm thấy đơn được giao", 404, "DELIVERY_NOT_FOUND");
        throw new ShipperError("Không thể tra cứu đơn giao", 503, "DELIVERY_READ_FAILED");
      }
    }
    throw new ShipperError("Không tìm thấy đơn được giao", 404, "DELIVERY_NOT_FOUND");
  }
  const db = shipperDb();
  const { data, error } = await db
    .from("deliveries")
    .select(
      "delivery_id,order_id,employee_id,store_id,status,pickup_time,delivery_time,orders(note,delivery_address,delivery_latitude,delivery_longitude,total_amount,store_id,users(name,phone))",
    )
    .eq("order_id", orderId)
    .eq("employee_id", user.user_id)
    .maybeSingle();
  if (error)
    throw new ShipperError(
      "Không thể tra cứu đơn giao",
      503,
      "DELIVERY_READ_FAILED",
    );
  const row = data as unknown as DeliveryRow | null;
  if (!row || !scoped(row) || !stores.has(row.store_id!))
    throw new ShipperError(
      "Không tìm thấy đơn được giao",
      404,
      "DELIVERY_NOT_FOUND",
    );
  const { data: store, error: storeError } = await db
    .from("stores")
    .select("store_id,name,phone,address,ward,district,city,latitude,longitude")
    .eq("store_id", row.store_id!)
    .maybeSingle();
  if (storeError)
    throw new ShipperError(
      "Không tải được vị trí cửa hàng",
      503,
      "STORE_READ_FAILED",
    );
  if (!store)
    throw new ShipperError(
      "Cửa hàng không còn tồn tại",
      404,
      "STORE_NOT_FOUND",
    );
  // The order's store is authoritative, never a default/current-user store.
  if (String(store.store_id) !== row.store_id)
    throw new ShipperError(
      "Cửa hàng của đơn không khớp",
      409,
      "STORE_MISMATCH",
    );

  // Detect the common corrupted-data case: two different addresses sharing one pickup point.
  // If the check cannot run, fail closed rather than silently show an unverified marker.
  const rawPickup = databasePoint(store.latitude, store.longitude);
  let coordinateConflicts: Array<{
    store_id: string;
    address: string | null;
    ward: string | null;
    district: string | null;
    city: string | null;
  }> = [];
  if (rawPickup) {
    const { data: duplicates, error: duplicateError } = await db
      .from("stores")
      .select("store_id,address,ward,district,city")
      .neq("store_id", row.store_id!)
      .eq("latitude", rawPickup.lat)
      .eq("longitude", rawPickup.lng)
      .limit(10);
    if (duplicateError)
      throw new ShipperError(
        "Không kiểm tra được tọa độ cửa hàng",
        503,
        "STORE_LOCATION_CHECK_FAILED",
      );
    coordinateConflicts = duplicates ?? [];
  }
  const { pickup, warning: pickupWarning } = checkedStorePickup(
    store,
    coordinateConflicts,
  );
  const dropoff = databasePoint(
    row.orders?.delivery_latitude,
    row.orders?.delivery_longitude,
  );
  return {
    orderId: row.order_id,
    status: row.status,
    customerName: String(row.orders?.users?.name || "Khách hàng"),
    customerPhone: row.orders?.users?.phone || null,
    storePhone: store.phone || null,
    note: row.orders?.note || null,
    totalAmount: row.orders?.total_amount ?? null,
    storeId: row.store_id,
    pickup,
    pickupWarning,
    dropoff,
    storeName: String(store.name || "Cửa hàng GreenPlus"),
    storeAddress: [store.address, store.ward, store.district, store.city]
      .filter(Boolean)
      .join(", "),
    deliveryAddress: String(row.orders?.delivery_address || ""),
  };
}
