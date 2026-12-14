import { expect, type Page } from "@playwright/test";

/** Observe a real React interaction; pre-paint theme attributes don't prove hydration. */
export async function waitForLoginReady(page: Page) {
  const password = page.locator('form input[placeholder^="Nhập mật khẩu"], form input#password').first();
  const visibility = password.locator("..").getByRole("button");
  await expect(async () => {
    if (await password.getAttribute("type") === "password") await visibility.click();
    await expect(password).toHaveAttribute("type", "text", { timeout: 1200 });
  }).toPass({ timeout: 20000, intervals: [250, 500, 1000] });
  await visibility.click();
  await expect(password).toHaveAttribute("type", "password");
}
