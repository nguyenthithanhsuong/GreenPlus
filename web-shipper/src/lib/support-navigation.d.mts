export declare function supportId(value: unknown): value is string;
export declare function supportReturnTo(
  raw: unknown,
  fallback?: string,
): string;
export declare function supportReturnAction(
  raw: unknown,
  currentPath?: string,
): {
  href: string;
  label:
    | "backDeliveries"
    | "backScan"
    | "backAssistant"
    | "backProfile"
    | "backSecurity"
    | "backHelp"
    | "backOrderMessages"
    | "backStaffSupport";
} | null;
export declare function orderSupportHref(
  orderId: unknown,
  storeId: unknown,
  returnTo: unknown,
): string;
export declare function chooseSupportContext(
  stores: readonly { id: string }[],
  orders: readonly { order_id: string; store_id?: string | null }[],
  storeId?: string,
  orderId?: string,
): { storeId: string; orderId: string; invalid: boolean };
