import { test, expect, type Page } from "@playwright/test";

test.skip(process.env.GREENPLUS_E2E_APP !== "client", "Customer storefront belongs to Web Client");
test.use({ baseURL: process.env.GREENPLUS_E2E_BASE_URL ?? "http://localhost:3003",
  launchOptions: process.env.GREENPLUS_E2E_CHROME_PATH ? { executablePath: process.env.GREENPLUS_E2E_CHROME_PATH } : {} });

const storeId = "c0000000-0000-4000-8000-000000000001";
const secondStoreId = "c0000000-0000-4000-8000-000000000002";
const productId = "c2000000-0000-4000-8000-000000000001";
const stores = [
  { store_id: storeId, name: "GreenPlus Thảo Điền", address: "Đường kiểm thử", latitude: null, longitude: null },
  { store_id: secondStoreId, name: "GreenPlus Bình Thạnh", address: "Đường kiểm thử khác", latitude: null, longitude: null },
];
const product = { productId, name: "Rau cải xanh", imageUrl: null, categoryId: "vegetables", categoryName: "Rau củ",
  price: 25000, isAvailable: true, availableQuantity: 12, canPurchase: true };

async function catalog(page: Page) {
  // Explicit browser fixtures: no account creation, external calls or business writes.
  await page.addInitScript(id => {
    localStorage.setItem("greenplus:selected-store-v2", id);
    localStorage.setItem("greenplus.theme.v1", "light");
  }, storeId);
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await page.route("**/api/stores", route => route.fulfill({ json: { items: stores } }));
  await page.route(/\/api\/categories(\?|$)/, route => route.fulfill({ json: { items:
    ["Rau củ", "Trái cây", "Nấm", "Rau ăn lá", "Rau gia vị"].map((name, index) => ({ categoryId: `cat-${index}`, name, imageUrl: null })) } }));
  await page.route(/\/api\/promotions(\?|$)/, route => route.fulfill({ json: { items: [] } }));
  await page.route(/\/api\/products(\?|$)/, route => route.fulfill({ json: {
    items: [product, { ...product, productId: "unavailable-product", name: "Cà rốt tạm hết", canPurchase: false, isAvailable: false, availableQuantity: 0 }],
    total: 2, page: 1, limit: 8,
  } }));
}

async function ready(page: Page) {
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: product.name, exact: true })).toBeVisible({ timeout: 30000 });
}

async function theme(page: Page, value: "light" | "dark") {
  await page.evaluate(value => {
    localStorage.setItem("greenplus.theme.v1", value);
    window.dispatchEvent(new Event("greenplus-theme-change"));
  }, value);
  await expect(page.locator("html")).toHaveAttribute("data-gp-theme", value);
}

test("home adapts continuously, keeps five destinations and readable surfaces in both themes", async ({ page }, info) => {
  test.setTimeout(120000);
  await catalog(page);
  await ready(page);
  for (const kind of ["basket", "orange", "greens"]) {
    const illustration = page.locator(`img[src="/illustrations/market-${kind}.svg"]`).first();
    await expect.poll(() => illustration.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  for (const width of [320, 375, 390, 412, 768, 1023, 1024, 1280, 1366, 1920]) {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 924 });
    for (const value of ["light", "dark"] as const) {
      await theme(page, value);
      const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
      await expect(nav.getByRole("link")).toHaveCount(5);
      await expect(nav.getByRole("link", { name: "AI", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Mở Trợ lý GreenPlus", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}: document overflow`).toBeLessThanOrEqual(width);
      const navBox = await nav.boundingBox();
      expect(navBox!.x).toBeGreaterThanOrEqual(0);
      expect(navBox!.x + navBox!.width).toBeLessThanOrEqual(width + 1);
      expect(navBox!.y + navBox!.height).toBeLessThanOrEqual((width === 375 ? 667 : 924) + 1);
      const action = page.getByRole("link", { name: "Khám phá sản phẩm", exact: true });
      await expect(action).toBeVisible();
      const headline = await page.getByRole("heading", { level: 1 }).evaluate(node => ({
        height: node.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(node).lineHeight),
      }));
      expect(headline.height, `${width}: balanced two-line headline`).toBeLessThanOrEqual(headline.lineHeight * 2 + 1);
      expect((await action.boundingBox())!.height, `${width}: single-line primary action`).toBeLessThanOrEqual(48);
      for (const control of [action, page.getByRole("button", { name: "Thêm Rau cải xanh", exact: true })]) {
        const box = await control.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
      await expect(page.getByRole("button", { name: "Thêm Cà rốt tạm hết", exact: true })).toBeDisabled();
      const ratios = await page.evaluate(() => {
        const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
        const luminance = (c: number[]) => c.slice(0, 3).reduce((a, v, i) => {
          v /= 255; return a + (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i];
        }, 0);
        return [...document.querySelectorAll("main h2, main h3, main p, .gp-client-nav a span")].map(node => {
          let ancestor: Element | null = node; let background = [255, 255, 255];
          while (ancestor) {
            const style = getComputedStyle(ancestor);
            const c = rgb(style.backgroundColor);
            // Hero copy sits on an intentional brand gradient, checked visually.
            if (style.backgroundImage.includes("gradient")) return null;
            if (c.length >= 3 && (c.length === 3 || c[3] === 1)) { background = c; break; }
            ancestor = ancestor.parentElement;
          }
          const a = luminance(rgb(getComputedStyle(node).color)), b = luminance(background);
          return { text: node.textContent, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
        }).filter(Boolean);
      });
      for (const item of ratios) expect(item!.ratio, `${width} ${value}: ${item!.text}`).toBeGreaterThanOrEqual(4.5);
      if ([320, 390, 1366].includes(width)) {
        await page.screenshot({ path: info.outputPath(`home-${width}-${value}.png`), fullPage: true });
      }
    }
  }
});

test("search, sort and returning home preserve existing destinations and query values", async ({ page }) => {
  await catalog(page);
  await ready(page);
  await page.getByRole("textbox", { name: "Tìm kiếm sản phẩm", exact: true }).fill("rau xanh");
  await page.getByRole("textbox", { name: "Tìm kiếm sản phẩm", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/category-products\/all\?/);
  const url = new URL(page.url());
  expect(url.searchParams.get("keyword")).toBe("rau xanh");
  expect(url.searchParams.get("backTo")).toBe("/dashboard");
  await expect(page.getByRole("textbox", { name: "Tìm kiếm sản phẩm", exact: true })).toHaveValue("rau xanh");
  await expect(page.getByRole("button", { name: /Đổi kiểu sắp xếp: Mới nhất/ })).toBeVisible();
  for (const label of ["Giá thấp", "Giá cao", "Cũ nhất", "Mới nhất"]) {
    await page.getByRole("button", { name: /Đổi kiểu sắp xếp:/ }).click();
    await expect(page.getByRole("button", { name: `Đổi kiểu sắp xếp: ${label}`, exact: true })).toBeVisible();
  }
  await page.getByRole("link", { name: "Quay lại Dashboard", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("navigation").getByRole("link", { name: "Trang chủ", exact: true })).toHaveAttribute("aria-current", "page");
});

test("store dialog remains readable and switching stores refreshes the existing scoped requests", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => { if (request.url().includes("/api/products?")) requests.push(request.url()); });
  await catalog(page);
  await ready(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await theme(page, "dark");
  await page.getByRole("button", { name: "Chọn cửa hàng mua sắm", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Chọn cửa hàng", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS("background-color", "rgb(24, 41, 33)");
  await expect(dialog.getByRole("heading")).toHaveCSS("color", "rgb(237, 247, 239)");
  await dialog.getByRole("button", { name: /GreenPlus Bình Thạnh/ }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Chọn cửa hàng mua sắm", exact: true })).toContainText("GreenPlus Bình Thạnh");
  await expect.poll(() => requests.some(url => new URL(url).searchParams.get("storeId") === secondStoreId)).toBe(true);
});

test("loading, empty and request errors retain clear feedback without invented products", async ({ page }) => {
  await catalog(page);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/api\/products(\?|$)/, async route => { await pending; await route.fulfill({ json: { items: [], total: 0 } }); });
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  try { await expect(page.getByLabel("Đang tải sản phẩm", { exact: true })).toBeVisible(); }
  finally { release(); }
  await expect(page.getByText("Chưa có sản phẩm phù hợp.", { exact: false })).toBeVisible();
  await page.route(/\/api\/products(\?|$)/, route => route.fulfill({ status: 503, json: { error: "Cửa hàng tạm bận, vui lòng thử lại." } }));
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByText("Cửa hàng tạm bận, vui lòng thử lại.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Thêm / })).toHaveCount(0);
});

test("promotions use API values instead of the prototype discount", async ({ page }) => {
  await catalog(page);
  await page.route(/\/api\/promotions(\?|$)/, route => route.fulfill({ json: { items: [{ id: "promo", product_id: productId,
    product_name: product.name, discount_type: "percentage", discount_value: 7, image_url: null, end_at: "2099-01-01" }] } }));
  await ready(page);
  await expect(page.getByRole("heading", { name: "Giảm 7%", exact: true })).toBeVisible();
  await expect(page.getByText("Giảm đến 20%", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Giỏ hàng", exact: true })).toHaveAttribute("href", "/cart");
});

test("existing local customer can browse real data, retain appearance and return from product detail", async ({ page, request }, info) => {
  test.skip(!process.env.GREENPLUS_E2E_EMAIL || !process.env.GREENPLUS_E2E_PASSWORD, "Requires an existing LOCAL customer");
  test.setTimeout(180000);
  const base = process.env.GREENPLUS_E2E_BASE_URL ?? "http://localhost:3003";
  expect(["localhost", "127.0.0.1"]).toContain(new URL(base).hostname);
  const response = await request.post("/api/auth/sign-in", { timeout: 60000, data: {
    email: process.env.GREENPLUS_E2E_EMAIL, password: process.env.GREENPLUS_E2E_PASSWORD,
  } });
  expect(response.status()).toBe(200);
  const login = await response.json();
  const available = await request.get("/api/stores");
  expect(available.ok()).toBeTruthy();
  const items = (await available.json()).items;
  expect(items.length).toBeGreaterThan(0);
  await page.context().addCookies((await request.storageState()).cookies);
  await page.addInitScript(({ login, id }) => {
    localStorage.setItem("greenplus:selected-store-v2", id);
    localStorage.setItem("greenplus-customer-auth", JSON.stringify({ session: login.session, user: login.user,
      token: login.session.access_token, expiresAt: Date.now() + 3600000 }));
  }, { login, id: items[0].store_id });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    const products = page.locator('a[href^="/product-detail/"]');
    await expect(products.first()).toBeVisible({ timeout: 60000 });
    for (const value of ["light", "dark"] as const) {
      await theme(page, value);
      await page.screenshot({ path: info.outputPath(`real-home-${width}-${value}.png`), fullPage: true });
    }
  }
  const destination = page.url();
  await page.locator('a[href^="/product-detail/"]').first().click();
  await expect(page).toHaveURL(/\/product-detail\//);
  await page.getByRole("link", { name: "Quay lại", exact: true }).click();
  await expect(page).toHaveURL(destination);
  await expect(page.locator("html")).toHaveAttribute("data-gp-theme", "dark");
  expect(errors).toEqual([]);
});
