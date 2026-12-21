import type { ActiveStore } from "../../src/lib/stores/store-selection";
import type { StoreCommerceSummary } from "../../src/lib/commerce/summary-types";

export function commerceOptions(stores: ActiveStore[], summary: StoreCommerceSummary[] | undefined, selected: string | null) {
  const activity = new Map(summary?.map(item => [item.storeId, item]));
  const rank = (id: string) => {
    const item = activity.get(id);
    return item?.activeOrderCount ? 0 : item?.cartItemCount ? 1 : 2;
  };
  return stores.filter(store => {
    const item = activity.get(store.store_id);
    return summary === undefined || store.store_id === selected || Boolean(item?.cartItemCount || item?.hasOrderHistory);
  }).sort((a, b) => rank(a.store_id) - rank(b.store_id) || a.name.localeCompare(b.name, "vi") || a.store_id.localeCompare(b.store_id));
}
