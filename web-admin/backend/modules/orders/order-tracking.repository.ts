import { AppError } from "../../core/errors";
import { requireStorePermissionForUser } from "../../core/authorization";
import { activeTenantScope } from "../../core/tenant-store";
import { createServiceRoleSupabaseClient } from "../../core/supabase";
import {OrderDetailRow, OrderItemRow, OrderListRow, OrderStatus, PaymentMethod, PaymentStatus} from "./order-tracking.types";

type UserJoin = {
  name?: string | null;
  phone?: string | null;
} | null;

type PaymentJoin =
  | {
      method?: string | null;
      status?: string | null;
    }
  | Array<{
      method?: string | null;
      status?: string | null;
    }>
  | null;

type OrderItemJoin = Array<{
  quantity?: number | null;
  order_item_id?: string;
  order_id?: string;
  product_id?: string;
  batch_id?: string;
  price?: number | string;
  products?: {
    name?: string | null;
  } | null;
  note?: string | null;
}>;

type OrderDbRow = {
  order_id: string;
  user_id: string | null;
  order_date: string | null;
  status: string;
  total_amount: number | string;
  delivery_address: string;
  delivery_fee: number | string | null;
  note: string | null;
  created_at: string | null;
  users?: UserJoin;
  payments?: PaymentJoin;
  order_items?: OrderItemJoin;
};

export class OrderTrackingRepository {
  private readonly supabase = createServiceRoleSupabaseClient();

  async listOrders(filters: {
    status?: OrderStatus;
    fromDate?: string;
    toDate?: string;
  }): Promise<OrderListRow[]> {
    let query = this.supabase
      .from("orders")
      .select(
        "order_id,user_id,order_date,status,total_amount,delivery_address,delivery_fee,note,created_at,users(name,phone),payments(method,status),order_items(quantity)",
      )
      .order("order_date", { ascending: false, nullsFirst: false });

    if (filters.status) {
      query = query.eq("status", filters.status);
    }

    if (filters.fromDate) {
      query = query.gte("order_date", `${filters.fromDate}T00:00:00.000Z`);
    }

    if (filters.toDate) {
      query = query.lte("order_date", `${filters.toDate}T23:59:59.999Z`);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(error.message);
    }

    return ((data ?? []) as OrderDbRow[]).map((row) =>
      this.toOrderListRow(row),
    );
  }

  async findOrderById(orderId: string): Promise<OrderDetailRow | null> {
    const { data, error } = await this.supabase
      .from("orders")
      .select(
        "order_id,user_id,order_date,status,total_amount,delivery_address,delivery_fee,note,created_at,users(name,phone),payments(method,status),order_items(order_item_id,order_id,product_id,batch_id,quantity,price,products(name),note)",
      )
      .eq("order_id", orderId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return data ? this.toOrderDetailRow(data as OrderDbRow) : null;
  }

  async cancelReservedOrder(orderId:string,note?:string):Promise<OrderDetailRow> {
    const {data:order,error:readError}=await this.supabase.from("orders").select("order_id,store_id").eq("order_id",orderId).maybeSingle();
    if(readError)throw new AppError("Không thể đọc đơn hàng",503);
    if(!order)throw new AppError("Order not found",404);
    const scope=activeTenantScope();
    if(scope){
      if(!scope.storeIds.includes(order.store_id))throw new AppError("Store access denied",403);
      await requireStorePermissionForUser(scope.userId,order.store_id,"orders.update_status");
    }
    const {data,error}=await this.supabase.rpc("gp_cancel_reserved_order",{
      p_order:orderId,p_store:order.store_id,p_customer:null,p_note:note??"",p_staff:true,
    });
    if(error)throw new AppError("Không thể hủy đơn hàng",error.code==="40001"?409:error.code==="22023"?400:503);
    if(data?.error)throw new AppError(data.error==="not_found"?"Order not found":"Đơn đã giao, đã thanh toán hoặc cần đối soát tồn kho; không thể hủy",data.error==="not_found"?404:409);
    if(data?.status!=="cancelled")throw new AppError("Invalid cancellation response",503);
    const updated=await this.findOrderById(orderId);
    if(!updated)throw new AppError("Order not found",404);
    return updated;
  }

  async updateOrderStatus(input: {
    orderId: string;
    status: OrderStatus;
    expectedStatus: OrderStatus;
  }): Promise<OrderDetailRow | null> {
    const { data, error } = await this.supabase
      .from("orders")
      .update({
        status: input.status,
        updated_at: new Date().toISOString(),
      })
      .eq("order_id", input.orderId)
      .eq("status", input.expectedStatus)
      .select(
        "order_id,user_id,order_date,status,total_amount,delivery_address,delivery_fee,note,created_at,users(name,phone),payments(method,status),order_items(order_item_id,order_id,product_id,batch_id,quantity,price,products(name),note)",
      )
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return data ? this.toOrderDetailRow(data as OrderDbRow) : null;
  }

  async updatePaymentStatus(input: {
    orderId: string;
    status: PaymentStatus;
  }): Promise<void> {
    const { error } = await this.supabase
      .from("payments")
      .update({
        status: input.status,
        updated_at: new Date().toISOString(),
      })
      .eq("order_id", input.orderId);

    if (error) {
      throw new Error(error.message);
    }
  }

  async appendTracking(input: {
    orderId: string;
    status: OrderStatus;
    note?: string;
  }): Promise<void> {
    const { error } = await this.supabase
      .from("orders")
      .update({
        note: input.note?.trim() || null,
      })
      .eq("order_id", input.orderId)
      .eq("status", input.status);

    if (error) {
      throw new Error(error.message);
    }
  }

  async startDelivery(input: { orderId: string; employeeId?: string; note?: string }): Promise<OrderDetailRow> {
    const scope = activeTenantScope();
    const store = scope?.storeIds[0];
    if (!scope || !store) throw new AppError("Store delivery permission required", 403);
    await requireStorePermissionForUser(scope.userId, store, "orders.update_status");
    if (input.employeeId) await requireStorePermissionForUser(scope.userId, store, "orders.assign");
    const { error } = await this.supabase.rpc("gp_start_order_delivery", {
      p_actor:scope.userId, p_store:store, p_order:input.orderId, p_shipper:input.employeeId ?? null, p_note:input.note ?? null,
    });
    if (error?.code === "P0002") throw new AppError("Order not found",404);
    if (error?.code === "42501") throw new AppError("Delivery denied",403);
    if (error && ["23514","23505","40001","40P01"].includes(error.code))
      throw new AppError("Order, assignment or reservation changed. Refresh and retry.",409);
    if (error && ["22023","22P02"].includes(error.code)) throw new AppError("Invalid delivery request",400);
    if (error) throw new AppError("Delivery unavailable",503);
    const result = await this.findOrderById(input.orderId);
    if (!result) throw new AppError("Could not read the updated order",503);
    return result;
  }

  private toOrderListRow(row: OrderDbRow): OrderListRow {
    const payment = this.pickPayment(row.payments);
    const itemCount = (row.order_items ?? []).reduce(
      (sum, item) => sum + Number(item.quantity ?? 0),
      0,
    );

    return {
      order_id: row.order_id,
      user_id: row.user_id,
      customer_name: row.users?.name ?? null,
      customer_phone: row.users?.phone ?? null,
      order_date: row.order_date,
      status: this.normalizeOrderStatus(row.status),
      total_amount: Number(row.total_amount),
      delivery_address: row.delivery_address,
      delivery_fee: Number(row.delivery_fee ?? 0),
      note: row.note,
      created_at: row.created_at,
      payment_method: this.normalizePaymentMethod(payment?.method),
      payment_status: this.normalizePaymentStatus(payment?.status),
      item_count: itemCount,
    };
  }

  private toOrderDetailRow(row: OrderDbRow): OrderDetailRow {
    const base = this.toOrderListRow(row);
    const items = (row.order_items ?? []).map((item) =>
      this.toOrderItemRow(item),
    );

    return {
      ...base,
      items,
    };
  }

  private toOrderItemRow(
    item: NonNullable<OrderDbRow["order_items"]>[number],
  ): OrderItemRow {
    const price = Number(item.price ?? 0);
    const quantity = Number(item.quantity ?? 0);

    return {
      order_item_id: item.order_item_id ?? "",
      order_id: item.order_id ?? null,
      product_id: item.product_id ?? null,
      product_name: item.products?.name ?? null,
      batch_id: item.batch_id ?? null,
      quantity,
      price,
      line_total: quantity * price,
      note: item.note || null,
    };
  }

  private pickPayment(
    payment: PaymentJoin | undefined,
  ): { method?: string | null; status?: string | null } | null {
    if (!payment) {
      return null;
    }

    if (Array.isArray(payment)) {
      return payment[0] ?? null;
    }

    return payment;
  }

  private normalizeOrderStatus(value: string): OrderStatus {
    if (
      value === "pending" ||
      value === "confirmed" ||
      value === "preparing" ||
      value === "delivering" ||
      value === "completed" ||
      value === "cancelled"
    ) {
      return value;
    }

    return "pending";
  }

  private normalizePaymentMethod(value?: string | null): PaymentMethod | null {
    if (
      value === "cod" ||
      value === "momo" ||
      value === "vnpay" ||
      value === "bank_transfer"
    ) {
      return value;
    }

    return null;
  }

  private normalizePaymentStatus(value?: string | null): PaymentStatus | null {
    if (
      value === "pending" ||
      value === "paid" ||
      value === "failed" ||
      value === "cancelled"
    ) {
      return value;
    }

    return null;
  }
}
