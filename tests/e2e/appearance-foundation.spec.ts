import { test, expect, type BrowserContext } from "@playwright/test";
import { waitForLoginReady } from "./helpers/login-ready";

const app = process.env.GREENPLUS_E2E_APP as "admin" | "manager" | "client" | "shipper";
const port = { admin: 3000, manager: 3001, shipper: 3002, client: 3003 }[app];
const baseURL = process.env.GREENPLUS_E2E_BASE_URL ?? `http://localhost:${port}`;
const settings = app === "admin" ? "/settings" : "/profile";
const home = app === "shipper" ? "/" : "/dashboard";

test.skip(!process.env.GREENPLUS_E2E_EMAIL || !process.env.GREENPLUS_E2E_PASSWORD,
  "Requires existing local demo credentials; does not create users or business data");
test.use({ baseURL, launchOptions: process.env.GREENPLUS_E2E_CHROME_PATH
  ? { executablePath: process.env.GREENPLUS_E2E_CHROME_PATH } : {} });

let state: Awaited<ReturnType<BrowserContext["storageState"]>>;
test.beforeAll(async ({ browser }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL).hostname);
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await waitForLoginReady(page);
    await page.locator('input[type="email"]').fill(process.env.GREENPLUS_E2E_EMAIL!);
    await page.locator('input[type="password"]').fill(process.env.GREENPLUS_E2E_PASSWORD!);
    const submitted = page.waitForResponse(response => response.url().endsWith("/api/auth/sign-in")
      && response.request().method() === "POST", { timeout: 45000 });
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    expect((await submitted).status(), "Normal local sign-in endpoint").toBe(200);
    await expect(page).toHaveURL(new URL(home, baseURL).href, { timeout: 30000 });
    state = await context.storageState();
  } finally {
    await context.close();
  }
});

test.beforeEach(async ({ context, page }) => {
  await context.addCookies(state.cookies);
  await page.addInitScript(origins => {
    for (const origin of origins) if (location.origin === origin.origin) {
      for (const entry of origin.localStorage) localStorage.setItem(entry.name, entry.value);
    }
  }, state.origins);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
});

for (const width of [390, 1366]) {
  test(`settings and semantic state colours remain readable at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(settings, { waitUntil: "domcontentloaded" });
    const control = page.locator("[data-gp-theme-control]");
    await expect(control).toBeVisible({ timeout: 15000 });
    for (const theme of ["light", "dark"] as const) {
      await control.getByRole("radio", { name: theme === "light" ? "Sáng" : "Tối", exact: true }).check();
      await expect(page.locator("html")).toHaveAttribute("data-gp-theme", theme);
      await expect(control).toHaveCSS("background-color", theme === "dark" ? "rgb(24, 41, 33)" : "rgb(255, 255, 255)");
      const ratios = await page.evaluate(() => {
        const tokens = getComputedStyle(document.documentElement);
        const value = (token: string) => {
          const raw = tokens.getPropertyValue(token).trim();
          if (!/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(raw)) throw new Error(`Unsupported colour for ${token}: ${raw}`);
          const hex = raw.length === 4 ? raw.slice(1).split("").map(c => c + c).join("") : raw.slice(1);
          const channels = [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
          return channels.reduce((sum, channel, i) => {
            const c = channel / 255;
            return sum + (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i];
          }, 0);
        };
        const pairs = [
          ["--gp-on-surface", "--gp-surface"], ["--gp-muted-text", "--gp-surface-muted"],
          ["--gp-accent-text", "--gp-accent-soft"], ["--gp-on-primary", "--gp-primary"],
          ...["success", "warning", "danger", "info"].map(tone => [`--gp-${tone}`, `--gp-${tone}-soft`]),
        ];
        const results = pairs.map(([foreground, background]) => {
          const a = value(foreground), b = value(background);
          return { token: foreground, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
        });
        return results;
      });
      for (const pair of ratios) expect(pair.ratio, `${theme}: ${pair.token}`).toBeGreaterThanOrEqual(4.5);
      const bounds = await control.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 2);
      await page.screenshot({ path: info.outputPath(`${app}-${width}-${theme}.png`), fullPage: true });
    }
  });
}

test("keyboard selection, System and page navigation preserve the user's appearance", async ({ page }) => {
  const hydrationErrors: string[] = [];
  page.on("console", message => {
    if (message.type() === "error" && /hydrat|did not match/i.test(message.text())) hydrationErrors.push(message.text());
  });
  await page.goto(settings, { waitUntil: "domcontentloaded" });
  const light = page.getByRole("radio", { name: "Sáng", exact: true });
  await expect(light).toBeEnabled({ timeout: 15000 });
  await light.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Tối", exact: true })).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-gp-theme", "dark");
  await page.goto(home, { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-gp-theme", "dark");
  await page.goto(settings, { waitUntil: "domcontentloaded" });
  await page.getByRole("radio", { name: "Hệ thống", exact: true }).check();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-gp-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-gp-theme", "light");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("radio", { name: "Hệ thống", exact: true })).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem("greenplus.theme.v1"))).toBe("system");
  expect(hydrationErrors).toEqual([]);
});

test("appearance can still change when the browser refuses storage writes", async ({ page }) => {
  await page.goto(settings, { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-gp-theme-control]")).toBeVisible();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "greenplus.theme.v1") throw new DOMException("Storage unavailable", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.getByRole("radio", { name: "Tối", exact: true }).check();
  await expect(page.locator("html")).toHaveAttribute("data-gp-theme", "dark");
  await expect(page.getByRole("radio", { name: "Tối", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "Sáng", exact: true }).check();
  await expect(page.locator("html")).toHaveAttribute("data-gp-theme", "light");
  await expect(page.getByRole("radio", { name: "Sáng", exact: true })).toBeChecked();
});
