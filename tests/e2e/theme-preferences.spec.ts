import { test, expect } from '@playwright/test';

// Use the same host as local dev; Next restricts cross-origin dev assets.
const port = process.env.GREENPLUS_E2E_APP === 'admin' ? 3000
  : process.env.GREENPLUS_E2E_APP === 'shipper' ? 3001 : 3002;
test.use({ baseURL: `http://localhost:${port}`, launchOptions: process.env.GREENPLUS_E2E_CHROME_PATH
  ? { executablePath: process.env.GREENPLUS_E2E_CHROME_PATH } : {} });

// Public controller checks across portals. Interactive settings and painted
// Client profile colors are covered by client-profile-appearance.spec.ts.
// These checks do not claim all legacy pages have complete dark styling.
for (const width of [390, 768, 1366]) {
  test(`portal restores stored appearance at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ colorScheme: 'light' });
    const response = await page.goto('/login', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    const root = page.locator('html');
    await expect(root).toHaveAttribute('data-gp-theme', 'light');
    await expect(page.locator('[data-gp-theme-control]')).toHaveCount(0);
    for (const theme of ['dark', 'light'] as const) {
      await page.evaluate((value) => {
        localStorage.setItem('greenplus.theme.v1', value);
        window.dispatchEvent(new Event('greenplus-theme-change'));
      }, theme);
      await expect(root).toHaveAttribute('data-gp-theme', theme);
      await expect(root).toHaveCSS('color-scheme', theme);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(root).toHaveAttribute('data-gp-theme', theme);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);
  });
}
