export type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "delivering"
  | "completed"
  | "cancelled";

export type PaymentStatus =
  "pending" | "paid" | "failed" | "cancelled" | "unknown";

export type PaymentMethod = "cod" | "momo" | "vnpay" | "bank_transfer";

export type ShippingStatus =
  "assigned" | "picked_up" | "delivering" | "delivered" | "unknown";

export type OrderPreviewItem = {
  product_id: string;
  product_name: string | null;
  image_url: string | null;
  quantity: number;
  price: number;
};

export type OrderSummary = {
  order_id: string;
  order_date: string;
  status: OrderStatus;
  status_label:
    | "Pending"
    | "Confirmed"
    | "Processing"
    | "Shipping"
    | "Delivered"
    | "Cancelled";
  total_amount: number;
  delivery_address: string;
  delivery_fee: number;
  note: string | null;
  created_at: string;
  preview_images: string[];
  preview_items?: OrderPreviewItem[];
  item_count?: number;
};

export type PaymentHistoryItem = {
  payment_id: string;
  order_id: string;
  order_date: string;
  order_status: OrderStatus;
  payment_method: PaymentMethod | "unknown";
  payment_status: PaymentStatus;
  amount: number;
  transaction_id: string | null;
  payment_date: string | null;
};

export type OrderItemDetail = {
  order_item_id: string;
  product_id: string;
  batch_id: string;
  quantity: number;
  price: number;
  product_name: string | null;
  product_image_url: string | null;
  note: string | null;
};

export type OrderDetail = {
  order_id: string;
  user_id: string;
  order_date: string;
  order_status: OrderStatus;
  order_status_label:
    | "Pending"
    | "Confirmed"
    | "Processing"
    | "Shipping"
    | "Delivered"
    | "Cancelled";
  shipping_status: ShippingStatus;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod | "unknown";
  total_amount: number;
  delivery_address: string;
  delivery_fee: number;
  note: string | null;
  items: OrderItemDetail[];
};

export type CreateOrderInput = {
  userId: string;
  storeId: string;
  idempotencyKey: string;
  deliveryAddress: string;
  deliveryLatitude: number;
  deliveryLongitude: number;
  deliveryFee?: number;
  note?: string;
  paymentMethod?: PaymentMethod;
};

export type CancelOrderInput = {
  userId: string;
  storeId: string;
  orderId: string;
  note?: string;
};

export type ConfirmPaymentInput = {
  userId: string;
  storeId: string;
  orderId: string;
};

export type UpdateOrderInput = {
  userId: string;
  storeId: string;
  orderId: string;
  deliveryAddress?: string;
  deliveryLatitude?: number;
  deliveryLongitude?: number;
  deliveryFee?: number;
  note?: string;
};

export type OrderChangedEvent = {
  orderId: string;
  event: "created" | "updated" | "cancelled";
  changedAt: string;
};
