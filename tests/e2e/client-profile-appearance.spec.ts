import { test, expect, type APIRequestContext } from "@playwright/test";

// Uses an existing local demo account through the normal sign-in endpoint.
// Never create business data or keep credentials/session cookies in the repo.
test.skip(process.env.GREENPLUS_E2E_APP !== "client"
  || !process.env.GREENPLUS_E2E_CUSTOMER_EMAIL || !process.env.GREENPLUS_E2E_CUSTOMER_PASSWORD,
  "Requires Web Client and local demo credentials in the environment");
const baseURL = process.env.GREENPLUS_E2E_BASE_URL ?? "http://localhost:3002";
test.use({ baseURL, launchOptions: process.env.GREENPLUS_E2E_CHROME_PATH
  ? { executablePath: process.env.GREENPLUS_E2E_CHROME_PATH } : {} });

type Login = {
  session: { session_id: string; user_id: string; login_time: string; access_token: string };
  user: { user_id: string; name: string; email: string; status: string };
};
let login: Login;
let cookies: Awaited<ReturnType<APIRequestContext["storageState"]>>["cookies"];

test.beforeAll(async ({ playwright }) => {
  const api = await playwright.request.newContext({ baseURL });
  try {
    const response = await api.post("/api/auth/sign-in", { timeout: 45000, data: {
      email: process.env.GREENPLUS_E2E_CUSTOMER_EMAIL,
      password: process.env.GREENPLUS_E2E_CUSTOMER_PASSWORD,
    } });
    expect(response.status(), "Local demo account must sign in through the real endpoint").toBe(200);
    login = await response.json();
    cookies = (await api.storageState()).cookies;
  } finally {
    await api.dispose();
  }
});

test.beforeEach(async ({ context, page }) => {
  await context.addCookies(cookies);
  await page.addInitScript((record) => {
    localStorage.setItem("greenplus-customer-auth", JSON.stringify(record));
  }, { session: login.session, user: login.user, token: login.session.access_token,
    expiresAt: Date.now() + 60 * 60 * 1000 });
});

for (const [width, height] of [[320, 568], [440, 956], [1366, 900]]) {
  test(`profile paints both themes with readable navigation at ${width}px`, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto("/profile", { waitUntil: "domcontentloaded" });
    const profile = page.getByRole("button", { name: "Profile của tôi", exact: true });
    await expect(page.getByText(login.user.name, { exact: true })).toBeVisible();

    for (const theme of ["light", "dark"] as const) {
      const choice = page.getByRole("radio", { name: theme === "light" ? "Sáng" : "Tối", exact: true });
      await expect(choice).toBeInViewport();
      await choice.check();
      await expect(page.locator("html")).toHaveAttribute("data-gp-theme", theme);
      await expect(choice).toBeChecked();
      await expect(profile).toHaveCSS("background-color", theme === "dark" ? "rgb(24, 41, 33)" : "rgb(255, 255, 255)");

      // Check rendered text against its actual painted ancestor background.
      // Attribute/localStorage assertions alone missed the original regression.
      const contrast = await page.evaluate(() => {
        const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
        const luminance = (color: number[]) => color.slice(0, 3).reduce((sum, channel, i) => {
          const c = channel / 255;
          return sum + (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i];
        }, 0);
        return [...document.querySelectorAll("h1, main button, main section p, .gp-client-nav a span, .gp-client-nav a svg")].map((node) => {
          let ancestor: Element | null = node;
          let background = [255, 255, 255];
          while (ancestor) {
            const color = rgb(getComputedStyle(ancestor).backgroundColor);
            if (color.length >= 3 && (color.length === 3 || color[3] > 0)) {
              background = color;
              break;
            }
            ancestor = ancestor.parentElement;
          }
          const foreground = luminance(rgb(getComputedStyle(node).color));
          const back = luminance(background);
          return { text: node.textContent?.trim() || node.tagName,
            ratio: (Math.max(foreground, back) + .05) / (Math.min(foreground, back) + .05) };
        });
      });
      for (const item of contrast) expect(item.ratio, `${theme}: ${item.text}`).toBeGreaterThanOrEqual(4.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: info.outputPath(`profile-${width}-${theme}.png`), fullPage: true });
    }

    // A subsequent page load must retain the actual dark surfaces, not only the switch label.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("radio", { name: "Tối", exact: true })).toBeChecked();
    await expect(profile).toHaveCSS("background-color", "rgb(24, 41, 33)");
    await page.getByRole("radio", { name: "Sáng", exact: true }).check();
    await expect(page.locator("html")).toHaveAttribute("data-gp-theme", "light");
    await expect(profile).toHaveCSS("background-color", "rgb(255, 255, 255)");
    expect(await page.evaluate(() => localStorage.getItem("greenplus.theme.v1"))).toBe("light");
    await expect(page.getByRole("navigation", { name: "Điều hướng chính" }).getByRole("link", { name: "Hồ sơ" }))
      .toHaveAttribute("aria-current", "page");
  });
}
