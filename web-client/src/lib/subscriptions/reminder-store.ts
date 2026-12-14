/** Store information comes from the reminder's product, never the banner. */
export type ReminderStoreContext = {
  storeId?: string | null;
  storeName?: string | null;
  productName?: string | null;
  productImageUrl?: string | null;
  productUnit?: string | null;
  canShop?: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function reminderStore(item: ReminderStoreContext): string | null {
  return item.canShop && item.storeId && UUID.test(item.storeId) ? item.storeId : null;
}

/** Only offer a bulk add when every reminder belongs to the same usable store. */
export function singleReminderStore(items: ReminderStoreContext[]): string | null {
  if (!items.length) return null;
  const store = reminderStore(items[0]);
  return store && items.every(item => reminderStore(item) === store) ? store : null;
}
