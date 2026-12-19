import { test, expect } from '@playwright/test';
import { waitForLoginReady } from './helpers/login-ready';

// Use the same host as local dev; Next restricts cross-origin dev assets.
const port = process.env.GREENPLUS_E2E_APP === 'admin' ? 3000
  : process.env.GREENPLUS_E2E_APP === 'manager' ? 3001 : process.env.GREENPLUS_E2E_APP === 'shipper' ? 3002 : 3003;
test.use({ baseURL: process.env.GREENPLUS_E2E_BASE_URL ?? `http://localhost:${port}`, launchOptions: process.env.GREENPLUS_E2E_CHROME_PATH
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
    await waitForLoginReady(page);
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
      await waitForLoginReady(page);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);
  });
}

test('System follows OS changes while an explicit choice overrides them, including another tab', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await waitForLoginReady(page);
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-gp-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-gp-theme', 'light');
  const other = await context.newPage();
  await other.goto('/login', { waitUntil: 'domcontentloaded' });
  await other.evaluate(() => localStorage.setItem('greenplus.theme.v1', 'dark'));
  await expect(root).toHaveAttribute('data-gp-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-gp-theme', 'dark');
  await other.evaluate(() => localStorage.clear());
  await expect(root).toHaveAttribute('data-gp-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-gp-theme', 'dark');
  await other.close();
});

test('stored theme is painted before hydration with Next client bundles blocked', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('greenplus.theme.v1', 'dark'));
  await page.route('**/_next/static/**/*.js*', route => route.abort());
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-gp-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(16, 28, 23)');
});
