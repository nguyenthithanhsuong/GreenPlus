import { test, expect, type Page } from "@playwright/test";

const app = process.env.GREENPLUS_E2E_APP as "admin" | "manager" | "client" | "shipper";
const port = { admin: 3000, manager: 3001, shipper: 3002, client: 3003 }[app];
const home = app === "shipper" ? "/" : "/dashboard";
const protectedApi = app === "admin" || app === "manager" ? "/api/users"
  : app === "shipper" ? "/api/auth/me" : "/api/account/profile";
const storeId = "c0000000-0000-4000-8000-000000000001";
test.use({ baseURL: `http://localhost:${port}`, launchOptions: process.env.GREENPLUS_E2E_CHROME_PATH
  ? { executablePath: process.env.GREENPLUS_E2E_CHROME_PATH } : {} });

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  const submitted = page.waitForResponse(response => response.url().endsWith("/api/auth/sign-in")
    && response.request().method() === "POST", { timeout: 45000 });
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  expect((await submitted).status(), "Local sign-in endpoint").toBe(200);
  await expect(page).toHaveURL(new RegExp(home === "/" ? `:${port}/$` : `${home}$`), { timeout: 15000 });
}

test("protected API refuses a browser without a session", async ({ request }) => {
  const response = await request.get(protectedApi);
  expect([401, 403]).toContain(response.status());
});

test("local demo login, core pages, responsive navigation and logout", async ({ page }) => {
  test.skip(!process.env.GREENPLUS_E2E_EMAIL || !process.env.GREENPLUS_E2E_PASSWORD,
    "Requires existing LOCAL demo credentials");
  test.setTimeout(120000);
  const runtimeErrors: string[] = [];
  page.on("pageerror", error => runtimeErrors.push(error.message));
  await page.addInitScript(id => localStorage.setItem("greenplus:selected-store-v2", id), storeId);
  await signIn(page, process.env.GREENPLUS_E2E_EMAIL!, process.env.GREENPLUS_E2E_PASSWORD!);
  expect((await page.request.get(protectedApi)).status()).toBe(200);

  const paths = app === "admin" ? ["/dashboard", "/users", "/settings"]
    : app === "shipper" ? ["/", "/scan", "/ai/chat", "/support", "/profile"]
      : ["/dashboard", "/category-products/all", "/orders", "/profile"];
  for (const path of paths) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.locator("main").first()).toBeVisible();
    await expect(page.getByText("Application error", { exact: false })).toHaveCount(0);
  }
  for (const width of app === "admin" ? [1366] : [320, 390, 768, 1366]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(home);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${app} ${width}px`).toBeLessThanOrEqual(width + 2);
    if (app === "client") await expect(page.getByRole("navigation", { name: "Điều hướng chính" }).getByRole("link")).toHaveCount(5);
  }
  if (app === "client") {
    await page.goto("/category-products/all?name=Tất+cả&backTo=%2Fdashboard&sort=price_asc");
    const product = page.locator('a[href^="/product-detail/"]').first();
    await expect(product).toBeVisible();
    const list = page.url();
    await product.click();
    await expect(page).toHaveURL(/\/product-detail\//);
    await page.getByRole("link", { name: "Quay lại", exact: true }).click();
    await expect(page).toHaveURL(list);
  }
  expect(runtimeErrors).toEqual([]);
  const logout = app === "client" ? { url: "/api/auth/sync", method: "DELETE" }
    : { url: "/api/auth/sign-out", method: "POST" };
  expect((await page.request.fetch(logout.url, { method: logout.method })).ok()).toBe(true);
  expect([401, 403]).toContain((await page.request.get(protectedApi)).status());
  await page.goto(app === "client" ? "/profile" : home);
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
});

if (app === "manager") test("existing Manager retains access to its store dashboard", async ({ page }) => {
  test.skip(!process.env.GREENPLUS_E2E_MANAGER_EMAIL || !process.env.GREENPLUS_E2E_MANAGER_PASSWORD,
    "Requires existing LOCAL Manager credentials");
  await signIn(page, process.env.GREENPLUS_E2E_MANAGER_EMAIL!, process.env.GREENPLUS_E2E_MANAGER_PASSWORD!);
  await expect(page.locator("main")).toBeVisible();
  expect((await page.request.get("/api/users?storeId=" + storeId)).status()).toBe(200);
});
