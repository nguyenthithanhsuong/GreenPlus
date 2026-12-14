import type { Delivery } from "./delivery-types";
export declare function orderDeliveries(
  items: readonly Delivery[],
  history?: boolean,
): Delivery[];
