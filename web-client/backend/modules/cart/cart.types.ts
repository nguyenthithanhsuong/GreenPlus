export type CartItemView = {
  cart_item_id: string;
  cart_id: string;
  product_id: string;
  product_name: string;
  product_unit: string | null;
  product_image_url: string | null;
  quantity: number;
  note: string | null;
  original_price: number | null;
  discount_percent: number;
  product_price: number | null;
  subtotal: number;
};

export type CartView = {
  user_id: string;
  cart_id: string;
  items: CartItemView[];
  original_cart_total: number;
  discount_total: number;
  cart_total: number;
};
