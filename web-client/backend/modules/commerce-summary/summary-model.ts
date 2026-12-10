import type { CustomerCommerceSummary } from "../../../src/lib/commerce/summary-types";

export type SummaryCart = {
  cart_id: string;
  store_id: string | null;
  updated_at: string | null;
  created_at: string | null;
};
export type SummaryCartItem = {
  cart_item_id: string;
  cart_id: string | null;
  store_id: string | null;
  quantity: number;
};
export type SummaryOrder = {
  order_id: string;
  store_id: string | null;
  status: string | null;
};

const ACTIVE_STATUSES = new Set(["pending", "confirmed", "preparing", "delivering"]);

/** Inputs contain only the authenticated customer's rows. No prices or writes. */
export function buildCommerceSummary(
  userId: string,
  activeStoreIds: string[],
  carts: SummaryCart[],
  items: SummaryCartItem[],
  orders: SummaryOrder[],
): CustomerCommerceSummary {
  const stores = new Map(activeStoreIds.map((storeId) => [storeId, {
    storeId, cartItemCount: 0, activeOrderCount: 0, hasOrderHistory: false,
  }]));
  const ownedCarts = new Map(carts.map((cart) => [cart.cart_id, cart]));
  const itemsByCart = new Map<string, SummaryCartItem[]>();
  for (const item of items) {
    const cart = item.cart_id ? ownedCarts.get(item.cart_id) : undefined;
    if (!cart?.store_id || item.store_id !== cart.store_id || !stores.has(cart.store_id)) continue;
    const list = itemsByCart.get(cart.cart_id) ?? [];
    list.push(item);
    itemsByCart.set(cart.cart_id, list);
  }

  // Same intended rule as checkout_cart: latest populated cart per store.
  // Older duplicate carts must not inflate the badge; a newer empty cart
  // must not hide a populated cart. Count rows, not quantities or kilograms.
  const orderedCarts = [...carts].sort((a, b) =>
    Number(b.updated_at !== null) - Number(a.updated_at !== null) ||
    (b.updated_at ?? "").localeCompare(a.updated_at ?? "") ||
    (b.created_at ?? "").localeCompare(a.created_at ?? "") || a.cart_id.localeCompare(b.cart_id),
  );
  const chosenStores = new Set<string>();
  for (const cart of orderedCarts) {
    if (!cart.store_id || chosenStores.has(cart.store_id)) continue;
    const store = stores.get(cart.store_id);
    const cartItems = itemsByCart.get(cart.cart_id);
    if (!store || !cartItems?.length) continue;
    chosenStores.add(cart.store_id);
    store.cartItemCount = cartItems.filter((item) => Number.isFinite(item.quantity) && item.quantity > 0).length;
  }

  for (const order of orders) {
    const store = order.store_id ? stores.get(order.store_id) : undefined;
    if (!store) continue;
    store.hasOrderHistory = true;
    if (order.status && ACTIVE_STATUSES.has(order.status)) store.activeOrderCount += 1;
  }
  const result = [...stores.values()];
  return {
    userId,
    stores: result,
    totals: result.reduce((totals, store) => ({
      cartItemCount: totals.cartItemCount + store.cartItemCount,
      activeOrderCount: totals.activeOrderCount + store.activeOrderCount,
    }), { cartItemCount: 0, activeOrderCount: 0 }),
  };
}
