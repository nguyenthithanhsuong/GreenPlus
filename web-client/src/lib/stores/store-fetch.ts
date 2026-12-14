import { selectedStoreId } from "./store-selection";
import { notifyCustomerCommerceChanged } from "../commerce/commerce-events";
/** Explicit fetch adapter for same-origin tenant-scoped commerce endpoints. */
export function storeFetch(input: string, init: RequestInit = {}, explicitStoreId?: string | null) {
  if (!input.startsWith("/api/")) return fetch(input, init);
  const storeId = explicitStoreId === undefined ? selectedStoreId() : explicitStoreId;
  if (!storeId) {
    return Promise.reject(
      new Error(
        "Vui lòng chọn cửa hàng trước khi xem sản phẩm hoặc thêm vào giỏ hàng.",
      ),
    );
  }
  const url = new URL(input, window.location.origin);
  url.searchParams.set("storeId", storeId);
  let nextInit = init;
  if (typeof init.body === "string") {
    try {
      const data = JSON.parse(init.body);
      if (data && !Array.isArray(data) && typeof data === "object") {
        nextInit = { ...init, body: JSON.stringify({ ...data, storeId }) };
      }
    } catch {
      /* multipart and text requests are passed through without alteration */
    }
  }
  return fetch(url.pathname + url.search, nextInit).then((response) => {
    const method = (nextInit.method ?? "GET").toUpperCase();
    if (response.ok && ["POST", "PUT", "PATCH", "DELETE"].includes(method) &&
      (url.pathname === "/api/cart" || url.pathname === "/api/orders" || url.pathname.startsWith("/api/orders/"))) {
      notifyCustomerCommerceChanged();
    }
    return response;
  });
}
