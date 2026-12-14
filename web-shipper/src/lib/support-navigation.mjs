const destinations = new Set([
  "/",
  "/scan",
  "/profile",
  "/account-security",
  "/help",
  "/support",
  "/support/live",
  "/ai/chat",
]);
export const supportId = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function supportReturnTo(raw, fallback = "/") {
  if (
    typeof raw !== "string" ||
    raw.length > 2000 ||
    !raw.startsWith("/") ||
    raw.startsWith("//") ||
    /[\\\u0000-\u001f\u007f]/.test(raw)
  )
    return fallback;
  try {
    const url = new URL(raw, "https://greenplus.invalid");
    if (
      url.origin !== "https://greenplus.invalid" ||
      !destinations.has(url.pathname)
    )
      return fallback;
    // Security has no return context to preserve. Never forward reset/OAuth data.
    if (url.pathname === "/account-security") return url.pathname;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
/** Show a source shortcut only when it restores useful context or another workspace. */
export function supportReturnAction(raw, currentPath = "/support") {
  const href = supportReturnTo(raw);
  const url = new URL(href, "https://greenplus.invalid");
  const inCommunication = (pathname) =>
    pathname === "/support" || pathname === "/support/live";
  if (
    url.pathname === currentPath ||
    (inCommunication(currentPath) && inCommunication(url.pathname))
  )
    return null;
  if (url.pathname === "/") {
    const hasTaskContext =
      ["assigned", "in_progress", "delivered"].includes(
        url.searchParams.get("tab"),
      ) ||
      supportId(url.searchParams.get("map")) ||
      (url.hash.startsWith("#order-") && supportId(url.hash.slice(7)));
    return hasTaskContext ? { href, label: "backDeliveries" } : null;
  }
  const labels = {
    "/scan": "backScan",
    "/ai/chat": "backAssistant",
    "/profile": "backProfile",
    "/account-security": "backSecurity",
    "/help": "backHelp",
    "/support": "backOrderMessages",
    "/support/live": "backStaffSupport",
  };
  return labels[url.pathname] ? { href, label: labels[url.pathname] } : null;
}
export function orderSupportHref(orderId, storeId, returnTo) {
  const query = new URLSearchParams({ returnTo: supportReturnTo(returnTo) });
  if (supportId(orderId)) query.set("orderId", orderId);
  if (supportId(storeId)) query.set("storeId", storeId);
  return "/support?" + query;
}
export function chooseSupportContext(stores, orders, storeId, orderId) {
  const allowed = new Set(stores.map((s) => s.id));
  if (orderId) {
    const order =
      supportId(orderId) && orders.find((o) => o.order_id === orderId);
    if (
      !order ||
      !allowed.has(order.store_id) ||
      (storeId && order.store_id !== storeId)
    )
      return { storeId: stores[0]?.id ?? "", orderId: "", invalid: true };
    return { storeId: order.store_id, orderId: order.order_id, invalid: false };
  }
  if (storeId && !allowed.has(storeId))
    return { storeId: stores[0]?.id ?? "", orderId: "", invalid: true };
  return {
    storeId: storeId || stores[0]?.id || "",
    orderId: "",
    invalid: false,
  };
}
