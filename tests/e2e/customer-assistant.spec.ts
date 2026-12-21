import { test, expect, type Page } from "@playwright/test";

test.skip(process.env.GREENPLUS_E2E_APP !== "client", "Customer assistant belongs to Web Client");
test.use({ baseURL: process.env.GREENPLUS_E2E_BASE_URL ?? "http://localhost:3003", launchOptions: process.env.GREENPLUS_E2E_CHROME_PATH
  ? { executablePath: process.env.GREENPLUS_E2E_CHROME_PATH } : {} });

const storeId = "c0000000-0000-4000-8000-000000000001";

async function catalog(page: Page, withStore = true) {
  if (withStore) {
    await page.addInitScript((id) => localStorage.setItem("greenplus:selected-store-v2", id), storeId);
  }
  // Exercise presentation and the existing chat request contract without writing
  // business data or requiring an online AI provider/database in CI.
  await page.route("**/api/stores", (route) => route.fulfill({ json: { items: withStore ? [{
    store_id: storeId, name: "Cửa hàng kiểm thử", address: null,
    ward: null, district: null, city: null, latitude: null, longitude: null,
  }] : [] } }));
  await page.route(/\/api\/(products|categories|promotions)(\?|$)/, (route) =>
    route.fulfill({ json: { items: [], total: 0, page: 1, limit: 8 } }));
}

for (const [width, height] of [[320, 568], [390, 844], [768, 900], [1366, 900], [1920, 1080]]) {
  test(`assistant opens independently from navigation at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await catalog(page);
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    const navigation = page.getByRole("navigation", { name: "Điều hướng chính" });
    await expect(navigation.getByRole("link")).toHaveCount(5);
    await expect(navigation.getByRole("link").first()).toHaveAttribute("href", "/dashboard");
    await expect(navigation.locator('a[href="/ai/chat"]')).toHaveCount(0);
    const trigger = page.getByRole("button", { name: "Mở Trợ lý GreenPlus" });
    await expect(trigger).toBeInViewport();
    if (width < 1024) {
      const launcherBox = await trigger.boundingBox();
      const navBox = await navigation.boundingBox();
      expect(launcherBox!.y + launcherBox!.height).toBeLessThan(navBox!.y);
    }
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Trợ lý GreenPlus", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Nhập câu hỏi cho trợ lý" })).toBeInViewport();
    await expect(dialog.getByRole("button", { name: "Gửi", exact: true })).toBeInViewport();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390 || width === 1366) {
      await page.screenshot({ path: info.outputPath(`assistant-${width}.png`) });
    }
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog")))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
}

test("chat keeps drafts, conversation and tenant payload when closed and reopened", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await catalog(page);
  const requests: Record<string, unknown>[] = [];
  await page.route("**/api/ai/chat", (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: {
      conversationId: "conversation-test", answer: "Thông tin thử nghiệm từ cửa hàng.", mode: "retrieval",
    } });
  });
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  const trigger = page.getByRole("button", { name: "Mở Trợ lý GreenPlus" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Trợ lý GreenPlus", exact: true });
  const question = dialog.getByRole("textbox", { name: "Nhập câu hỏi cho trợ lý" });
  await question.fill("Cửa hàng có rau gì?");
  await dialog.getByRole("button", { name: "Đóng trợ lý" }).click();
  await trigger.click();
  await expect(question).toHaveValue("Cửa hàng có rau gì?");
  await dialog.getByRole("button", { name: "Gửi", exact: true }).click();
  await expect(dialog.getByRole("log")).toContainText("Thông tin thử nghiệm từ cửa hàng.");
  await expect(question).toHaveValue("");
  expect(requests[0]).toMatchObject({ question: "Cửa hàng có rau gì?", storeId, level: "low", locale: "vi" });
  await page.keyboard.press("Escape");
  await trigger.click();
  await expect(dialog.getByRole("log")).toContainText("Cửa hàng có rau gì?");
  await question.fill("Cửa hàng mở lúc nào?");
  await dialog.getByRole("button", { name: "Gửi", exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]).toMatchObject({ conversationId: "conversation-test", storeId });

  await page.unroute("**/api/ai/chat");
  await page.route("**/api/ai/chat", (route) => route.fulfill({ status: 503, json: { error: "Trợ lý tạm bận, vui lòng thử lại." } }));
  await expect(question).toHaveValue("");
  await question.fill("Câu hỏi tiếp theo");
  await dialog.getByRole("button", { name: "Gửi", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Trợ lý tạm bận");
  await expect(question).toHaveValue("Câu hỏi tiếp theo");
});

test("launcher moves above install prompt and remains usable when it disappears", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await catalog(page);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  const trigger = page.getByRole("button", { name: "Mở Trợ lý GreenPlus" });
  await expect(trigger).toBeVisible();
  // Simulate the browser install event without triggering an actual installation.
  // The launcher exists in server HTML before PwaRegister's effect subscribes.
  // Wait for the event to be handled rather than depending on hydration timing.
  await expect.poll(() => page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, { prompt: async () => {}, userChoice: Promise.resolve({ outcome: "dismissed" }) });
    window.dispatchEvent(event);
    return Boolean(document.querySelector("[data-gp-pwa-prompt]"));
  })).toBe(true);
  const prompt = page.locator("[data-gp-pwa-prompt]");
  await expect(prompt).toBeVisible();
  await expect.poll(async () => {
    const a = await trigger.boundingBox(), p = await prompt.boundingBox();
    return a!.y + a!.height <= p!.y - 8;
  }).toBe(true);
  await prompt.getByRole("button", { name: "Ẩn lời nhắc cài ứng dụng" }).click();
  await expect(prompt).toHaveCount(0);
  await trigger.click();
  await expect(page.getByRole("dialog", { name: "Trợ lý GreenPlus", exact: true })).toBeVisible();
});

test("chat needs a store, closes for shortcuts, and the original chat URL still works", async ({ page }) => {
  test.setTimeout(90000); // First visits may compile these routes in local dev.
  await catalog(page, false);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Mở Trợ lý GreenPlus" }).click();
  const dialog = page.getByRole("dialog", { name: "Trợ lý GreenPlus", exact: true });
  await dialog.getByRole("textbox", { name: "Nhập câu hỏi cho trợ lý" }).fill("Tôi cần hỗ trợ");
  await dialog.getByRole("button", { name: "Gửi", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Vui lòng chọn cửa hàng");
  await dialog.getByRole("link", { name: "Ưu đãi đang có" }).click();
  await expect(page).toHaveURL(/\/ai\/promotions$/, { timeout: 30000 });
  await expect(dialog).not.toBeVisible();
  await page.goto("/ai/chat", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Trợ lý GreenPlus", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mở Trợ lý GreenPlus" })).toHaveCount(0);
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Mở Trợ lý GreenPlus" })).toHaveCount(0);
});
