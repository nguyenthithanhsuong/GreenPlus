import test from "node:test";
import assert from "node:assert/strict";
import { orderDeliveries } from "../src/lib/delivery-order.mjs";

test("outstanding tasks use order placement time, not UUID or delivery stage", () => {
  const items = [
    {
      order_id: "a",
      status: "delivering",
      order_date: "2026-12-11T09:00:00+07:00",
    },
    { order_id: "z", status: "picked_up", order_date: "2026-12-11T01:00:00Z" },
  ];
  assert.deepEqual(
    orderDeliveries(items).map((x) => x.order_id),
    ["z", "a"],
  );
  assert.equal(items[0].order_id, "a");
});
test("history uses latest delivery time even when placement sequence differs", () => {
  const items = [
    {
      order_id: "a",
      order_date: "2026-12-10T10:00:00Z",
      delivery_time: "2026-12-11T03:00:00Z",
    },
    {
      order_id: "b",
      order_date: "2026-12-11T01:00:00Z",
      delivery_time: "2026-12-11T02:00:00Z",
    },
  ];
  assert.equal(orderDeliveries(items, true)[0].order_id, "a");
});
test("missing or invalid dates stay last with a stable tie-breaker", () => {
  const items = [
    { order_id: "z" },
    { order_id: "b", order_date: "bad" },
    { order_id: "a", order_date: "2026-12-11T02:00:00Z" },
  ];
  assert.deepEqual(
    orderDeliveries(items).map((x) => x.order_id),
    ["a", "b", "z"],
  );
});
