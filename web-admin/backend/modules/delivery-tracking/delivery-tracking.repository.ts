import { createServiceRoleSupabaseClient } from "../../core/supabase";
import { activeTenantScope } from "../../core/tenant-store";
import { AppError } from "../../core/errors";
import { requireStorePermissionForUser } from "../../core/authorization";
import {
  AssignShipperInput,
  DeliveryShipperOption,
  DeliveryStatus,
  DeliveryTrackingFilterInput,
  DeliveryTrackingRow,
} from "./delivery-tracking.types";

type DeliveryDbRow = {
  delivery_id: string;
  order_id: string | null;
  employee_id: string | null;
  status: string | null;
  pickup_time: string | null;
  delivery_time: string | null;
  note: string | null;
  orders?: {
    order_date?: string | null;
    total_amount?: number | string | null;
    delivery_address?: string | null;
    users?: {
      name?: string | null;
      phone?: string | null;
    } | null;
  } | null;
  users?: {
    name?: string | null;
    phone?: string | null;
  } | null;
};

type ShipperDbRow = {
  user_id: string;
  name: string;
  phone: string | null;
  status: string | null;
  roles?: {
    role_name?: string | null;
    is_shipper?: boolean | null;
  } | null;
};

export class DeliveryTrackingRepository {
  private readonly supabase = createServiceRoleSupabaseClient();

  async listDeliveries(
    filters: DeliveryTrackingFilterInput = {},
  ): Promise<DeliveryTrackingRow[]> {
    const { data, error } = await this.supabase
      .from("deliveries")
      .select(
        "delivery_id,order_id,employee_id,status,pickup_time,delivery_time,note,orders(order_date,total_amount,delivery_address,users(name,phone)),users(name,phone)",
      );

    if (error) {
      throw new Error(error.message);
    }

    const rows = ((data ?? []) as DeliveryDbRow[]).map((row) =>
      this.toDeliveryTrackingRow(row),
    );

    return rows
      .filter((row) => (filters.status ? row.status === filters.status : true))
      .filter((row) =>
        filters.employeeId ? row.employee_id === filters.employeeId : true,
      )
      .filter((row) =>
        this.matchesDateRange(row, filters.fromDate, filters.toDate),
      )
      .sort(
        (left, right) =>
          this.toSortTimestamp(right) - this.toSortTimestamp(left),
      );
  }

  async getDeliveryByOrderId(
    orderId: string,
  ): Promise<DeliveryTrackingRow | null> {
    const { data, error } = await this.supabase
      .from("deliveries")
      .select(
        "delivery_id,order_id,employee_id,status,pickup_time,delivery_time,note,orders(order_date,total_amount,delivery_address,users(name,phone)),users(name,phone)",
      )
      .eq("order_id", orderId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return data ? this.toDeliveryTrackingRow(data as DeliveryDbRow) : null;
  }

  async assignDelivery(input: AssignShipperInput): Promise<void> {
    const scope = activeTenantScope();
    const store = scope?.storeIds[0];
    if (!scope || !store) throw new AppError("Store assignment permission required", 403);
    await requireStorePermissionForUser(scope.userId, store, "orders.assign");
    if (input.status && input.status !== "assigned")
      await requireStorePermissionForUser(scope.userId, store, "orders.update_status");
    const { error } = await this.supabase.rpc("gp_assign_delivery", {
      p_actor: scope.userId, p_store: store, p_order: input.orderId, p_shipper: input.employeeId,
      p_expected_shipper: input.expectedEmployeeId ?? null, p_status: input.status ?? null, p_note: input.note ?? null,
    });
    if (!error) return;
    if (error.code === "42501") throw new AppError("Assignment denied", 403);
    if (error.code === "P0002") throw new AppError("Order not found in the selected store", 404);
    if (["23514", "23505", "40001", "40P01"].includes(error.code))
      throw new AppError("Order or shipper availability changed. Refresh and retry.", 409);
    if (["22023", "22P02"].includes(error.code)) throw new AppError("Invalid assignment", 400);
    throw new AppError("Assignment unavailable", 503);
  }

  async updateDeliveryStatus(input: {
    deliveryId: string;
    expectedStatus: DeliveryStatus;
    status: DeliveryStatus;
    note?: string;
  }): Promise<void> {
    const updateData: Partial<DeliveryDbRow> = {
      status: input.status,
      note: input.note?.trim() || null,
    };

    if (input.status === "picked_up") {
      updateData.pickup_time = new Date().toISOString();
    }

    if (input.status === "delivered") {
      updateData.delivery_time = new Date().toISOString();
    }

    const { data, error } = await this.supabase
      .from("deliveries")
      .update(updateData)
      .eq("delivery_id", input.deliveryId).eq("status", input.expectedStatus)
      .select("delivery_id").maybeSingle();

    if (error) {
      throw new Error(error.message);
    }
    if (!data) throw new AppError("Delivery changed. Refresh and retry.", 409);
  }

  async orderExistsInScope(orderId: string): Promise<boolean> {
    const { data, error } = await this.supabase
      .from("orders")
      .select("order_id")
      .eq("order_id", orderId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return Boolean(data);
  }

  private async authorizedShipperIds(): Promise<string[] | null> {
    const scope = activeTenantScope();
    if (!scope) return null;
    const { data, error } = await this.supabase
      .from("store_members")
      .select("user_id")
      .in("store_id", scope.storeIds)
      .eq("status", "active");
    if (error) throw new Error("Shipper store membership lookup failed");
    return [...new Set((data ?? []).map((row) => String(row.user_id)))];
  }

  async listShippers(): Promise<DeliveryShipperOption[]> {
    const allowed = await this.authorizedShipperIds();
    if (allowed && !allowed.length) return [];
    let query = this.supabase
      .from("users")
      .select("user_id,name,phone,status,roles!inner(role_name,is_shipper)")
      .eq("roles.is_shipper", true)
      .eq("status", "active");
    if (allowed) query = query.in("user_id", allowed);
    const { data, error } = await query.order("name", { ascending: true });

    if (error) {
      throw new Error(error.message);
    }

    return ((data ?? []) as ShipperDbRow[]).map((row) => ({
      user_id: row.user_id,
      name: row.name,
      phone: row.phone,
      role_name: row.roles?.role_name ?? null,
      status: row.status,
    }));
  }

  async findShipperById(
    employeeId: string,
  ): Promise<DeliveryShipperOption | null> {
    const allowed = await this.authorizedShipperIds();
    if (allowed && !allowed.includes(employeeId)) return null;
    const { data, error } = await this.supabase
      .from("users")
      .select("user_id,name,phone,status,roles!inner(role_name,is_shipper)")
      .eq("user_id", employeeId)
      .eq("roles.is_shipper", true)
      .eq("status", "active")
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    if (!data) {
      return null;
    }

    const row = data as ShipperDbRow;
    return {
      user_id: row.user_id,
      name: row.name,
      phone: row.phone,
      role_name: row.roles?.role_name ?? null,
      status: row.status,
    };
  }

  private normalizeStatus(value: string | null): DeliveryStatus {
    if (
      value === "assigned" ||
      value === "picked_up" ||
      value === "delivering" ||
      value === "delivered"
    ) {
      return value;
    }

    return "assigned";
  }

  private toDeliveryTrackingRow(row: DeliveryDbRow): DeliveryTrackingRow {
    const order = row.orders ?? null;
    const customer = order?.users ?? null;
    const shipper = row.users ?? null;

    return {
      delivery_id: row.delivery_id,
      order_id: row.order_id ?? "",
      employee_id: row.employee_id,
      shipper_name: shipper?.name ?? null,
      shipper_phone: shipper?.phone ?? null,
      customer_name: customer?.name ?? null,
      customer_phone: customer?.phone ?? null,
      order_date: order?.order_date ?? null,
      delivery_address: order?.delivery_address ?? "",
      total_amount: Number(order?.total_amount ?? 0),
      status: this.normalizeStatus(row.status),
      note: row.note,
      pickup_time: row.pickup_time,
      delivery_time: row.delivery_time,
    };
  }

  private matchesDateRange(
    row: DeliveryTrackingRow,
    fromDate?: string,
    toDate?: string,
  ): boolean {
    const source = row.order_date ?? row.pickup_time ?? row.delivery_time;
    if (!source) {
      return !fromDate && !toDate;
    }

    const timestamp = Date.parse(source);
    if (Number.isNaN(timestamp)) {
      return true;
    }

    if (fromDate && timestamp < Date.parse(`${fromDate}T00:00:00.000Z`)) {
      return false;
    }

    if (toDate && timestamp > Date.parse(`${toDate}T23:59:59.999Z`)) {
      return false;
    }

    return true;
  }

  private toSortTimestamp(row: DeliveryTrackingRow): number {
    const source = row.pickup_time ?? row.delivery_time ?? row.order_date;
    if (!source) {
      return 0;
    }

    const timestamp = Date.parse(source);
    return Number.isNaN(timestamp) ? 0 : timestamp;
  }
}
