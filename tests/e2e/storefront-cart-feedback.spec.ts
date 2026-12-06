import { test, expect, type Page } from "@playwright/test";

test.skip(process.env.GREENPLUS_E2E_APP !== "client", "Storefront belongs to Web Client");
test.use({ baseURL: process.env.GREENPLUS_E2E_BASE_URL ?? "http://localhost:3002", launchOptions: process.env.GREENPLUS_E2E_CHROME_PATH
  ? { executablePath: process.env.GREENPLUS_E2E_CHROME_PATH } : {} });

const storeId = "c0000000-0000-4000-8000-000000000001";
const productId = "c2000000-0000-4000-8000-000000000001";
const productName = "Rau kiểm thử";

async function storefront(page: Page, authenticated: boolean) {
  // Presentation fixtures only: no real credentials or business writes.
  await page.addInitScript(({ storeId, authenticated }) => {
    localStorage.setItem("greenplus:selected-store-v2", storeId);
    if (authenticated) localStorage.setItem("greenplus-customer-auth", JSON.stringify({
      session: { session_id: "cart-ui-fixture", user_id: "cart-ui-user", login_time: new Date().toISOString() },
      user: { user_id: "cart-ui-user", name: "UI fixture", email: "fixture@example.invalid",
        phone: null, address: null, image_url: null, status: "active" },
      token: "not-a-real-token", expiresAt: Date.now() + 60_000,
    }));
  }, { storeId, authenticated });
  await page.route("**/api/stores", route => route.fulfill({ json: { items: [{
    store_id: storeId, name: "Cửa hàng kiểm thử", address: null, ward: null,
    district: null, city: null, latitude: null, longitude: null,
  }] } }));
  await page.route(/\/api\/(categories|promotions)(\?|$)/, route => route.fulfill({ json: { items: [] } }));
  await page.route(/\/api\/products(\?|$)/, route => route.fulfill({ json: { items: [{
    productId, name: productName, imageUrl: null, categoryId: "vegetables", categoryName: "Rau",
    price: 25000, isAvailable: true, availableQuantity: 10, canPurchase: true,
  }], total: 1, page: 1, limit: 40 } }));
}

for (const path of ["/dashboard", "/category-products/all"]) {
  test(`${path}: only a successful cart response shows the added check`, async ({ page }) => {
    test.setTimeout(90000); // First route visits may compile in local dev.
    await storefront(page, true);
    const requests: Record<string, unknown>[] = [];
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/api\/cart(\?|$)/, async route => {
      requests.push(route.request().postDataJSON());
      await pending;
      await route.fulfill({ json: { success: true } });
    });
    await page.goto(path, { waitUntil: "domcontentloaded" });
    const add = page.getByRole("button", { name: `Thêm ${productName}`, exact: true }).first();
    await expect(add).toBeEnabled();
    await add.click();
    try {
      await expect.poll(() => requests.length).toBe(1);
      await expect(add).toBeDisabled();
      await expect(add.locator(".lucide-check")).toHaveCount(0);
    } finally {
      release();
    }
    await expect(add.locator(".lucide-check")).toBeVisible();
    await expect(page.getByRole("status")).toContainText(`Đã thêm ${productName}`);
    expect(requests[0]).toMatchObject({ userId: "cart-ui-user", productId, quantity: 1, storeId });

    await page.unroute(/\/api\/cart(\?|$)/);
    await page.route(/\/api\/cart(\?|$)/, route => route.fulfill({
      status: 503, json: { error: "Giỏ hàng tạm bận, vui lòng thử lại." },
    }));
    await add.click();
    await expect(page.getByRole("status")).toContainText("Giỏ hàng tạm bận");
    await expect(add.locator(".lucide-check")).toHaveCount(0);
    await expect(page.getByRole("status").locator(".lucide-circle-alert")).toBeVisible();
    await expect(add).toBeEnabled();
  });

  test(`${path}: signed-out add reports login without sending a cart request`, async ({ page }) => {
    test.setTimeout(90000);
    await storefront(page, false);
    let cartRequests = 0;
    await page.route(/\/api\/cart(\?|$)/, route => {
      cartRequests += 1;
      return route.fulfill({ status: 401, json: { error: "Unexpected request" } });
    });
    await page.goto(path, { waitUntil: "domcontentloaded" });
    const add = page.getByRole("button", { name: `Thêm ${productName}`, exact: true }).first();
    await expect(add).toBeEnabled();
    await add.click();
    await expect(page.getByRole("status")).toContainText("Vui lòng đăng nhập");
    await expect(add.locator(".lucide-check")).toHaveCount(0);
    await expect(page.getByRole("status").locator(".lucide-circle-alert")).toBeVisible();
    expect(cartRequests).toBe(0);
  });
}
