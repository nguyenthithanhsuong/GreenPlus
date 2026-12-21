export const CUSTOMER_COMMERCE_CHANGED = "greenplus:customer-commerce-changed";

export function notifyCustomerCommerceChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CUSTOMER_COMMERCE_CHANGED));
}
