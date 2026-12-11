import test from "node:test";
import assert from "node:assert/strict";
import {
  supportReturnTo,
  supportReturnAction,
  chooseSupportContext,
  orderSupportHref,
} from "../src/lib/support-navigation.mjs";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222",
  o = "33333333-3333-4333-8333-333333333333";
test("source shortcuts omit fallback/self destinations but keep exact task context", () => {
  for (const raw of [
    undefined,
    "/",
    "/?tracking=1",
    "//evil.test",
    "/support",
    "/support/live?storeId=" + a,
  ]) {
    assert.equal(supportReturnAction(raw), null);
    assert.equal(supportReturnAction(raw, "/support/live"), null);
  }
  assert.equal(supportReturnAction("/help", "/help"), null);
  const task = "/?tab=in_progress&map=" + o + "#order-" + o;
  assert.deepEqual(supportReturnAction(task), {
    href: task,
    label: "backDeliveries",
  });
  const scan = "/scan?orderId=" + o;
  assert.deepEqual(supportReturnAction(scan), {
    href: scan,
    label: "backScan",
  });
  assert.equal(supportReturnAction("/ai/chat").label, "backAssistant");
  assert.equal(
    supportReturnAction("/support/live?storeId=" + a, "/help").label,
    "backStaffSupport",
  );
});
test("return destinations reject external links, protocol confusion, auth/API targets", () => {
  for (const value of [
    "https://example.com",
    "//example.com",
    "/\\example.com",
    "/api/auth/sign-out",
    "/login",
    "/%2f%2fevil",
    "/support\n",
  ])
    assert.equal(supportReturnTo(value), "/");
  assert.equal(
    supportReturnTo("/?tab=in_progress&map=" + o + "#order-" + o),
    "/?tab=in_progress&map=" + o + "#order-" + o,
  );
});
test("security returns to its workspace without propagating reset or OAuth data", () => {
  const raw = "/account-security?google=complete#reset=private-token";
  assert.equal(supportReturnTo(raw), "/account-security");
  assert.deepEqual(supportReturnAction(raw, "/help"), {
    href: "/account-security",
    label: "backSecurity",
  });
  assert.equal(supportReturnAction(raw, "/account-security"), null);
});
test("order context chooses its actual permitted store, never the first store", () => {
  const stores = [{ id: a }, { id: b }],
    orders = [{ order_id: o, store_id: b }];
  assert.deepEqual(chooseSupportContext(stores, orders, "", o), {
    storeId: b,
    orderId: o,
    invalid: false,
  });
  assert.equal(chooseSupportContext(stores, orders, a, o).invalid, true);
  assert.equal(chooseSupportContext([{ id: a }], orders, "", o).invalid, true);
});
test("contact entry preserves exact order and safe return context without creating a conversation", () => {
  const url = new URL(
    orderSupportHref(o, b, "/scan?orderId=" + o),
    "https://greenplus.invalid",
  );
  assert.equal(url.pathname, "/support");
  assert.equal(url.searchParams.get("orderId"), o);
  assert.equal(url.searchParams.get("storeId"), b);
  assert.equal(url.searchParams.get("returnTo"), "/scan?orderId=" + o);
});
