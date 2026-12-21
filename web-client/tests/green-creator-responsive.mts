// Run with Node 22+ and a Web Client dev server:
// node --experimental-strip-types web-client/tests/green-creator-responsive.mts
// Set GREENPLUS_E2E_CUSTOMER_EMAIL / GREENPLUS_E2E_CUSTOMER_PASSWORD to an
// existing local demo account. Only sign-in is real; business APIs use fixtures.
import { chromium, type Locator } from "playwright";
import { strict as assert } from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const base = process.env.GREENPLUS_E2E_BASE_URL || "http://localhost:3003";
// An isolated local preview may render the same component when no demo login
// is available; production route protection remains in place.
const uploadPath = process.env.GREENPLUS_E2E_UPLOAD_PATH || "/green-upload";
const output = fileURLToPath(
  new URL("../.next/green-creator-check", import.meta.url),
);
const photo = "/illustrations/market-greens.svg";
const posts = Array.from({ length: 6 }, (_, i) => ({
  post_id: `post-${i}`,
  user_id: i < 2 ? "creator-me" : `creator-${i}`,
  title: `Công thức salad rau xanh và bơ cho bữa trưa ${i}`,
  content: "Chọn rau tươi, rửa sạch và trộn cùng bơ.\n".repeat(8),
  media_type: "JPG",
  media_url: photo,
  media_urls: [photo, "/illustrations/market-orange.svg"],
  type: "blog",
  status: i === 1 ? "pending" : "approved",
  created_at: "2026-12-07T08:00:00Z",
  author_name: `Người sáng tạo ${i}`,
  interactions: [],
}));

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath:
      process.env.GREENPLUS_E2E_CHROME_PATH ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const page = await browser.newPage({
      hasTouch: true,
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultNavigationTimeout(120000);
    const email = process.env.GREENPLUS_E2E_CUSTOMER_EMAIL;
    const password = process.env.GREENPLUS_E2E_CUSTOMER_PASSWORD;
    assert(
      (email && password) || uploadPath !== "/green-upload",
      "Set demo Customer credentials or supply a local component preview path",
    );
    if (email && password) {
      const login = await page
        .context()
        .request.post(`${base}/api/auth/sign-in`, {
          data: { email, password },
          timeout: 45000,
        });
      assert.equal(
        login.status(),
        200,
        "Local demo Customer sign-in must succeed",
      );
    }
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let interactions: Array<Record<string, unknown>> = [];
    let sentComments = 0;
    let sentPosts = 0;
    await page.addInitScript(() => {
      localStorage.setItem(
        "greenplus-customer-auth",
        JSON.stringify({
          session: {
            session_id: "fixture",
            user_id: "creator-me",
            login_time: new Date().toISOString(),
          },
          user: {
            user_id: "creator-me",
            name: "Người sáng tạo 0",
            email: "fixture@example.test",
            status: "active",
          },
          token: "fixture",
          expiresAt: Date.now() + 3600000,
        }),
      );
      localStorage.setItem("greenplus.theme.v1", "light");
    });
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/community/posts/interactions")) {
        if (route.request().method() === "POST") {
          const body = route.request().postDataJSON();
          interactions = [
            {
              ...body,
              interaction_id: "comment-1",
              post_id: body.postId,
              user_id: body.userId,
              created_at: new Date().toISOString(),
              status: "active",
            },
          ];
          sentComments++;
        }
        return route.fulfill({ json: { items: interactions } });
      }
      if (url.pathname.endsWith("/community/posts")) {
        if (route.request().method() === "POST") {
          sentPosts++;
          return route.fulfill({
            json: { ...posts[0], post_id: "new-post", status: "pending" },
          });
        }
        return route.fulfill({
          json: url.searchParams.get("scope") ? posts : posts.slice(0, 2),
        });
      }
      if (url.pathname.endsWith("/community/posts/attachment"))
        return route.fulfill({ json: { mediaUrls: [photo] } });
      return route.fulfill({ json: { items: [], count: 0 } });
    });
    const cls = (name: string) => page.locator(`[class*="_${name}_"]`);
    const visible = (locator: Locator) => locator.isVisible();
    for (const route of process.argv.includes("--actions-only")
      ? []
      : ["/green-creators", "/green-creators/post-0", "/green-upload"]) {
      await page.goto(base + (route === "/green-upload" ? uploadPath : route), {
        waitUntil: "domcontentloaded",
      });
      if (route === "/green-upload") await cls("postItem").first().waitFor();
      else if (route.endsWith("post-0"))
        await cls("postTitle").first().waitFor();
      else await cls("postCard").first().waitFor();
      for (const width of [320, 360, 390, 412, 640, 767, 768, 1024, 1366]) {
        await page.setViewportSize({ width, height: 844 });
        for (const theme of ["light", "dark"]) {
          await page.evaluate((value) => {
            localStorage.setItem("greenplus.theme.v1", value);
            window.dispatchEvent(new Event("greenplus-theme-change"));
          }, theme);
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            `${route} ${width} overflow`,
          );
          if (route === "/green-creators") {
            assert.equal(
              await visible(cls("mobileCreatorsStrip")),
              width < 768,
            );
            if (width < 768) {
              const cards = cls("postCard");
              const a = await cards.nth(0).boundingBox(),
                b = await cards.nth(1).boundingBox();
              assert(a && b);
              assert(Math.abs(a.y - b.y) < 2 && b.x > a.x, "two-column feed");
            }
          } else {
            const sticky =
              route === "/green-upload"
                ? cls("actions")
                : cls("mobileStickyBar");
            const position = await sticky.evaluate(
              (node) => getComputedStyle(node).position,
            );
            assert.equal(
              position === "fixed",
              width < 768,
              `${route} sticky breakpoint`,
            );
            if (width < 768) {
              const box = await sticky.boundingBox();
              assert(box);
              assert(
                box.x >= 0 &&
                  box.x + box.width <= width + 1 &&
                  Math.abs(box.y + box.height - 844) <= 1,
              );
              assert.equal(
                await page
                  .getByRole("navigation", {
                    name: "Điều hướng chính",
                    exact: true,
                  })
                  .isVisible(),
                false,
              );
              assert.equal(
                await page
                  .getByRole("button", {
                    name: "Mở Trợ lý GreenPlus",
                    exact: true,
                  })
                  .isVisible(),
                false,
              );
            }
          }
          if ([390, 1366].includes(width))
            await page.screenshot({
              path: path.join(
                output,
                `${route.replaceAll("/", "_")}-${width}-${theme}.png`,
              ),
              fullPage: true,
            });
        }
        console.log(`${route} ${width}: OK (light/dark)`);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + uploadPath, { waitUntil: "domcontentloaded" });
    await cls("postItem").first().waitFor();
    assert(
      (await cls("mediaColumn").boundingBox())!.y <
        (await cls("textColumn").boundingBox())!.y,
      "media precedes text",
    );
    await page
      .locator("#post-content")
      .fill("Chia sẻ công thức salad từ kiểm thử giao diện.");
    await page.locator("#post-attachment").setInputFiles({
      name: "salad.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7ioAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await cls("previewTile").waitFor();
    await page.getByRole("button", { name: "Đăng bài", exact: true }).click();
    await page
      .getByRole("status")
      .filter({ hasText: "Đã gửi bài viết thành công" })
      .waitFor();
    assert.equal(sentPosts, 1);
    await page.goto(base + "/green-creators/post-0", {
      waitUntil: "domcontentloaded",
    });
    await cls("mobileStickyInput")
      .waitFor()
      .catch(async (error) => {
        console.log("Detail check URL:", page.url());
        console.log("Browser errors:", errors);
        console.log("Main:", await page.locator("main").innerText());
        await page.screenshot({
          path: path.join(output, "action-failure.png"),
          fullPage: true,
        });
        throw error;
      });
    const touchSession = await page.context().newCDPSession(page);
    const swipe = async (dx: number, dy: number) => {
      const box = await cls("mediaStage").boundingBox();
      assert(box);
      const x = box.x + box.width * 0.7;
      const y = box.y + 60;
      await touchSession.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      await touchSession.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + dx, y: y + dy }],
      });
      await touchSession.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    };
    await swipe(-80, 180);
    assert.match(await cls("mediaCounter").innerText(), /1\s*\/\s*2/);
    await swipe(-100, 10);
    assert.match(await cls("mediaCounter").innerText(), /2\s*\/\s*2/);
    await cls("mobileStickyInput").fill("Công thức rất dễ thực hiện!");
    await cls("mobileStickyBar")
      .getByRole("button", { name: "Gửi bình luận" })
      .click();
    await page
      .getByText("Công thức rất dễ thực hiện!", { exact: true })
      .waitFor();
    assert.equal(sentComments, 1);
    await page
      .getByRole("button", { name: "Chỉnh sửa bài viết", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const box = await dialog.boundingBox();
    assert(box);
    assert(
      Math.abs(box.y + box.height - 844) <= 1,
      "edit dialog is a bottom sheet",
    );
    assert.deepEqual(errors, [], "no uncaught browser errors");
    console.log(
      "PASS: responsive layouts, upload, swipe, comment, owner bottom sheet",
    );
    console.log(`Screenshots: ${output}`);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
