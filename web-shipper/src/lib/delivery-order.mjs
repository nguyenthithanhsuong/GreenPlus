const timestamp = (value) => {
  if (!value) return null;
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : null;
};

/** Sort a copy of the loaded tab, never change delivery progress or dispatch order. */
export function orderDeliveries(items, history = false) {
  return [...items].sort((a, b) => {
    const left = timestamp(
      history ? (a.delivery_time ?? a.order_date) : a.order_date,
    );
    const right = timestamp(
      history ? (b.delivery_time ?? b.order_date) : b.order_date,
    );
    if (left === null && right !== null) return 1;
    if (left !== null && right === null) return -1;
    if (left !== null && right !== null && left !== right)
      return history ? right - left : left - right;
    return a.order_id.localeCompare(b.order_id);
  });
}
