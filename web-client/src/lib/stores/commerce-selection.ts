export type CommerceScope = "cart" | "orders";
export const COMMERCE_STORE_CHANGE_EVENT = "greenplus:commerce-store-changed";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const origin = "https://customer.local";

export function commerceScope(href: string): CommerceScope | null {
  const url = new URL(href, origin);
  if (url.pathname === "/cart") return "cart";
  if (url.pathname === "/orders" || url.pathname.startsWith("/orders/")) return "orders";
  // Product, payment and support pages reached FROM commerce retain its context.
  if (/^\/(product-detail|payment|support|complaints)(\/|$)/.test(url.pathname)) {
    const scope = url.searchParams.get("commerce");
    if (scope === "cart" || scope === "orders") return scope;
  }
  return null;
}

export function commerceStoreParam(href: string) {
  const value = new URL(href, origin).searchParams.get("storeId");
  return value && UUID.test(value) ? value : null;
}

export function commerceHref(href: string, storeId: string | null, scope: CommerceScope): string {
  if (!storeId || !UUID.test(storeId)) return href;
  const url = new URL(href, origin);
  if (url.origin !== origin) return href;
  url.searchParams.set("storeId", storeId);
  url.searchParams.set("commerce", scope);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function commerceSelectionKey(userId: string, scope: CommerceScope) {
  return `greenplus:commerce-store-v1:${userId}:${scope}`;
}

export function selectedCommerceStore(userId: string, scope: CommerceScope) {
  if (typeof window === "undefined" || !userId) return null;
  try {
    const value = window.localStorage.getItem(commerceSelectionKey(userId, scope));
    return value && UUID.test(value) ? value : null;
  } catch { return null; }
}

export function selectCommerceStore(userId: string, scope: CommerceScope, storeId: string) {
  if (typeof window === "undefined" || !userId || !UUID.test(storeId)) return;
  if (selectedCommerceStore(userId, scope) === storeId) return;
  try { window.localStorage.setItem(commerceSelectionKey(userId, scope), storeId); } catch { return; }
  window.dispatchEvent(new Event(COMMERCE_STORE_CHANGE_EVENT));
}
