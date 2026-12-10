import type { ReminderStoreContext } from "../../../src/lib/subscriptions/reminder-store";

type Relation<T> = T | T[] | null;
type StoreRow = { name: string; status: string };
export type SubscriptionProductRow = {
  store_id: string | null;
  name: string;
  unit: string | null;
  image_url: string | null;
  status: string;
  stores: Relation<StoreRow>;
};
const first = <T>(value: Relation<T> | undefined): T | null => Array.isArray(value) ? value[0] ?? null : value ?? null;

export function subscriptionProductContext(value: Relation<SubscriptionProductRow> | undefined): ReminderStoreContext {
  const product = first(value);
  const store = first(product?.stores);
  return {
    storeId: product?.store_id ?? null,
    storeName: store?.name ?? null,
    productName: product?.name ?? null,
    productImageUrl: product?.image_url ?? null,
    productUnit: product?.unit ?? null,
    canShop: Boolean(product?.store_id && product.status === "active" && store?.status === "active"),
  };
}
