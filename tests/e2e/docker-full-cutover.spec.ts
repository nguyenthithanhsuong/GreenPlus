import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

type Account = { userId: string; email: string; password: string };
type Tenant = {
  storeId: string;
  productId: string;
  addressId: string;
};
type DemoCredentials = {
  admin: Account;
  customer: Account;
  tenants: Record<string, { storeId: string; productId: string; addressId: string; shipper: Account }>;
};

const credentialsPath = resolve(process.cwd(), "docker", "three-tier", "demo-credentials.json");
const ports = { admin: 3000, manager: 3001, shipper: 3002, client: 3003 } as const;
const storeKey = "greenplus:selected-store-v2";
const origin = (portal: keyof typeof ports) => `http://127.0.0.1:${ports[portal]}`;

test.use({ trace: "off", screenshot: "off" });

async function signIn(page: Page, portal: keyof typeof ports, account: Account) {
  await page.goto(`${origin(portal)}/login`);
  const emailInput = portal === "shipper"
    ? page.locator("#email")
    : page.getByRole("textbox").nth(0);
  const passwordInput = portal === "shipper"
    ? page.locator("#password")
    : page.getByRole("textbox").nth(1);
  await emailInput.fill(account.email);
  await passwordInput.fill(account.password);
  if (portal === "shipper") {
    const reveal = page.getByRole("button", { name: "Hiện mật khẩu" });
    await reveal.click();
    await expect(passwordInput).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Ẩn mật khẩu" }).click();
  }
  await expect(page.locator("button[type=submit]")).toBeEnabled();
  const authResponse = page.waitForResponse(
    (candidate) =>
      new URL(candidate.url()).pathname === "/api/auth/sign-in" &&
      candidate.request().method() === "POST",
    { timeout: 60000 },
  );
  await page.locator("button[type=submit]").click();
  const response = await authResponse;
  expect(response.status()).toBe(200);
  expect((await page.context().cookies(origin(portal))).some((cookie) =>
    cookie.name === "gp_admin_auth" ||
    cookie.name === "gp_customer_auth" ||
    cookie.name === "gp_shipper_session"
  )).toBe(true);
  await page.waitForURL(
    (url) => url.pathname !== "/login",
    { timeout: 30000 },
  );
  await page.waitForLoadState("domcontentloaded");
}

async function callApi(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return page.evaluate(
    async ({ method, path, body, headers }) => {
      const response = await fetch(path, {
        method,
        credentials: "same-origin",
        signal: AbortSignal.timeout(30000),
        headers: {
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return {
        status: response.status,
        body: await response.json().catch(() => null),
      };
    },
    { method, path, body, headers },
  );
}

function insertUnselectedCartItem(target: Tenant, cartId: string, itemId: string) {
  const values = [cartId, itemId, target.storeId, target.productId];
  if (values.some((value) => !/^[0-9a-f-]{36}$/i.test(value))) {
    throw new Error("Invalid Docker E2E cart fixture identifiers");
  }
  const sql = `INSERT INTO public.cart_items(cart_item_id,cart_id,store_id,product_id,quantity)
    VALUES ('${itemId}','${cartId}','${target.storeId}','${target.productId}',1);`;
  const result = spawnSync(
    "docker",
    [
      "exec",
      "greenplus-three-tier-full-shared-db-1",
      "psql",
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "greenplus_full_shared",
      "-c",
      sql,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 30000 },
  );
  if (result.error || result.status !== 0) {
    throw new Error(`Could not create the isolated unselected-cart fixture (${result.error?.code ?? result.status})`);
  }
}

function verifyCommerceRows(target: Tenant, orderIds: string[], userId: string, retainedItemId: string) {
  const values = [...orderIds, userId, target.storeId, retainedItemId];
  if (values.some((value) => !/^[0-9a-f-]{36}$/i.test(value))) {
    throw new Error("Invalid Docker E2E verification identifiers");
  }
  const sql = `SELECT
    (SELECT count(*) FROM public.orders WHERE order_id IN ('${orderIds.join("','")}') AND user_id='${userId}' AND store_id='${target.storeId}')::text
    || '|' ||
    (SELECT count(*) FROM public.cart_items WHERE cart_item_id='${retainedItemId}' AND store_id='${target.storeId}')::text;`;
  const result = spawnSync(
    "docker",
    [
      "exec",
      "greenplus-three-tier-full-shared-db-1",
      "psql",
      "-X",
      "-qAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "greenplus_full_shared",
      "-c",
      sql,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 30000 },
  );
  if (result.error || result.status !== 0 || result.stdout.trim() !== "2|1") {
    throw new Error("Docker E2E order/cart effects did not match the canonical PostgreSQL rows");
  }
}

function cleanupTestCart(target: Tenant, cartId: string) {
  if (![target.storeId, target.productId, cartId].every((value) => /^[0-9a-f-]{36}$/i.test(value))) {
    throw new Error("Invalid Docker E2E cleanup identifiers");
  }
  const sql = `DELETE FROM public.cart_items WHERE cart_id='${cartId}' AND store_id='${target.storeId}' AND product_id='${target.productId}';`;
  const result = spawnSync(
    "docker",
    [
      "exec",
      "greenplus-three-tier-full-shared-db-1",
      "psql",
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "greenplus_full_shared",
      "-c",
      sql,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 30000 },
  );
  if (result.error || result.status !== 0) {
    throw new Error(`Could not clean the isolated Docker E2E cart (${result.error?.code ?? result.status})`);
  }
}

test("Docker portals sign in and complete tenant-scoped commerce and delivery workflows", async ({
  page,
  browser,
}) => {
  test.skip(process.env.GREENPLUS_DOCKER !== "true", "Docker-only application E2E");
  test.setTimeout(300000);
  const credentials = JSON.parse(readFileSync(credentialsPath, "utf8")) as DemoCredentials;
  const tenant = credentials.tenants.regular as Tenant;
  await page.addInitScript(
    ({ key, storeId }) => localStorage.setItem(key, storeId),
    { key: storeKey, storeId: tenant.storeId },
  );
  await signIn(page, "client", credentials.customer);
  console.log("[docker-e2e] Client authenticated");
  await page.goto(`${origin("client")}/dashboard`);

  const productsResponse = await callApi(
    page,
    "GET",
    `/api/products?storeId=${tenant.storeId}&page=1&limit=10`,
  );
  expect(productsResponse.status).toBe(200);
  const products = productsResponse.body as {
    items: Array<{ productId: string; categoryId: string; name: string; canPurchase: boolean }>;
  };
  const product = products.items.find(
    (item: { productId: string }) => item.productId === tenant.productId,
  );
  expect(product?.canPurchase).toBe(true);

  const categoriesResponse = await callApi(
    page,
    "GET",
    `/api/categories?storeId=${tenant.storeId}`,
  );
  expect(categoriesResponse.status).toBe(200);
  const categories = categoriesResponse.body as {
    items: Array<{ categoryId: string }>;
  };
  expect(categories.items.some((item: { categoryId: string }) => item.categoryId === product.categoryId)).toBe(true);

  const detailResponse = await callApi(
    page,
    "GET",
    `/api/products/${tenant.productId}?storeId=${tenant.storeId}`,
  );
  expect(detailResponse.status).toBe(200);
  console.log("[docker-e2e] Client catalog list, categories, and detail verified");

  await expect(page.getByText(product.name, { exact: true }).first()).toBeVisible();

  const cartPath = `/api/cart?storeId=${tenant.storeId}`;
  const clearCart = await callApi(page, "DELETE", "/api/cart", {
    storeId: tenant.storeId,
    productId: tenant.productId,
  });
  expect(clearCart.status).toBe(200);
  const addItem = await callApi(page, "POST", "/api/cart", {
    storeId: tenant.storeId,
    productId: tenant.productId,
    quantity: 1,
  });
  expect(addItem.status).toBe(200);
  const initialCartResponse = await callApi(page, "GET", cartPath);
  expect(initialCartResponse.status).toBe(200);
  const initialCart = initialCartResponse.body as {
    cart_id: string;
    items: Array<{ cart_item_id: string; product_id: string }>;
  };
  console.log("[docker-e2e] Client cart loaded");
  try {
  const selectedItem = initialCart.items.find(
    (item: { product_id: string }) => item.product_id === tenant.productId,
  );
  expect(selectedItem?.cart_item_id).toBeTruthy();

  const unselectedItemId = randomUUID();
  insertUnselectedCartItem(tenant, initialCart.cart_id, unselectedItemId);
  const selectedCheckout = await callApi(
    page,
    "POST",
    "/api/orders/checkout-selected",
    {
      storeId: tenant.storeId,
      cartItemIds: [selectedItem.cart_item_id],
      deliveryAddressId: tenant.addressId,
      idempotencyKey: `e2e-selected-${randomUUID()}`,
      paymentMethod: "cod",
    },
  );
  expect(selectedCheckout.status).toBe(201);
  const selectedOrder = selectedCheckout.body as { order_id: string };
  expect(selectedOrder.order_id).toBeTruthy();
  console.log("[docker-e2e] Selected checkout created an order");

  let remainingCartResponse = await callApi(page, "GET", cartPath);
  expect(remainingCartResponse.status).toBe(200);
  let remainingCart = remainingCartResponse.body as {
    items: Array<{ cart_item_id: string }>;
  };
  expect(remainingCart.items.map((item: { cart_item_id: string }) => item.cart_item_id)).toEqual([
    unselectedItemId,
  ]);

  const buyNow = await callApi(
    page,
    "POST",
    "/api/orders/buy-now",
    {
      storeId: tenant.storeId,
      productId: tenant.productId,
      quantity: 1,
      deliveryAddressId: tenant.addressId,
      idempotencyKey: `e2e-buy-now-${randomUUID()}`,
      paymentMethod: "cod",
    },
  );
  expect(buyNow.status).toBe(201);
  const buyNowOrder = buyNow.body as { order_id: string };
  expect(buyNowOrder.order_id).toBeTruthy();
  console.log("[docker-e2e] Buy-now preserved the existing cart item");
  remainingCartResponse = await callApi(page, "GET", cartPath);
  remainingCart = remainingCartResponse.body as { items: Array<{ cart_item_id: string }> };
  expect(remainingCart.items.map((item: { cart_item_id: string }) => item.cart_item_id)).toEqual([
    unselectedItemId,
  ]);
  verifyCommerceRows(
    tenant,
    [selectedOrder.order_id, buyNowOrder.order_id],
    credentials.customer.userId,
    unselectedItemId,
  );
  console.log("[docker-e2e] Canonical PostgreSQL order and cart rows verified");

  const adminPage = await browser.newPage();
  const shipperPage = await browser.newPage();
  try {
    await signIn(adminPage, "admin", credentials.admin);
    console.log("[docker-e2e] Admin authenticated");
    const assigned = await callApi(
      adminPage,
      "POST",
      "/api/deliveries",
      {
        orderId: selectedOrder.order_id,
        employeeId: credentials.tenants.regular.shipper.userId,
        note: "Docker application E2E",
      },
      { "x-greenplus-store-id": tenant.storeId },
    );
    expect(assigned.status).toBe(201);
    console.log("[docker-e2e] Admin assigned the selected order");

    const adminOrders = await callApi(
      adminPage,
      "GET",
      "/api/orders",
      undefined,
      { "x-greenplus-store-id": tenant.storeId },
    );
    expect(adminOrders.status).toBe(200);
    expect((adminOrders.body as { items: Array<{ order_id: string }> }).items.some(
      (item) => item.order_id === selectedOrder.order_id,
    )).toBe(true);

    for (const status of ["confirmed", "preparing", "delivering"] as const) {
      const changed = await callApi(
        adminPage,
        "PATCH",
        `/api/orders/${selectedOrder.order_id}`,
        {
          status,
          employeeId: status === "delivering" ? credentials.tenants.regular.shipper.userId : undefined,
        },
        { "x-greenplus-store-id": tenant.storeId },
      );
      expect(changed.status).toBe(200);
    }
    console.log("[docker-e2e] Admin order transitions verified");

    await signIn(shipperPage, "shipper", credentials.tenants.regular.shipper);
    console.log("[docker-e2e] Shipper authenticated");
    const deliveriesResponse = await callApi(
      shipperPage,
      "GET",
      "/api/shipper/deliveries",
    );
    expect(deliveriesResponse.status).toBe(200);
    const deliveries = deliveriesResponse.body as {
      items: Array<{ order_id: string }>;
    };
    expect(deliveries.items.some((item: { order_id: string }) => item.order_id === selectedOrder.order_id)).toBe(true);
    console.log("[docker-e2e] Shipper sees the assigned order");

    const updated = await callApi(
      shipperPage,
      "PATCH",
      `/api/shipper/deliveries/${selectedOrder.order_id}/status`,
      { currentStatus: "delivering", status: "delivered" },
    );
    expect(updated.status).toBe(200);
    console.log("[docker-e2e] Shipper completed delivery status transitions");

    const clientOrder = await callApi(
      page,
      "GET",
      `/api/orders/${selectedOrder.order_id}?storeId=${tenant.storeId}`,
    );
    expect(clientOrder.status).toBe(200);
    const orderDetail = clientOrder.body as { order_id: string };
    expect(orderDetail.order_id).toBe(selectedOrder.order_id);
    expect((orderDetail as { status?: string }).status).toBe("completed");
  } finally {
    await adminPage.close();
    await shipperPage.close();
  }
  } finally {
    cleanupTestCart(tenant, initialCart.cart_id);
  }
});
