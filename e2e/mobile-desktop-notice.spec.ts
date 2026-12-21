import { expect, test } from "@playwright/test";

const STORAGE_KEY = "sd-style-lab:mobile-desktop-notice-shown:v1";
const ZH_NOTICE = "本站针对电脑端优化，推荐使用电脑访问；手机端同样可正常使用";
const EN_NOTICE =
  "Optimized for desktop for the best experience — mobile browsing is still supported.";

test.describe("移动端推荐电脑端访问提示", () => {
  test("390×844 首次打开显示顶部 Toast，刷新后同会话不再重复", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/zh");

    const toast = page.locator("[data-sonner-toast]").filter({
      hasText: ZH_NOTICE,
    });
    await expect(toast).toBeVisible();

    const headerBox = await page.locator("header").boundingBox();
    const toastBox = await toast.boundingBox();
    expect(headerBox).not.toBeNull();
    expect(toastBox).not.toBeNull();
    expect(
      toastBox!.y,
      "Toast 应位于页头下方，避免被 SiteHeader 遮挡",
    ).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height - 1);
    expect(toastBox!.y + toastBox!.height).toBeLessThanOrEqual(844);
    expect(
      await page.evaluate((key) => window.sessionStorage.getItem(key), STORAGE_KEY),
    ).toBe("1");

    await page.reload();
    await expect(page.locator("main")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  });

  test("英文移动端弹出英文提示，不出现中文文案", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/en");

    const toast = page.locator("[data-sonner-toast]");
    await expect(toast).toBeVisible();
    await expect(toast).toContainText(EN_NOTICE);
    await expect(toast).not.toContainText(/[\u4e00-\u9fff]/);
  });

  test("1280×800 桌面端不显示提示且不写入会话标记", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/zh");

    await expect(page.locator("main")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    expect(
      await page.evaluate((key) => window.sessionStorage.getItem(key), STORAGE_KEY),
    ).toBeNull();
  });
});

test.describe("移动端条件隐藏常驻页脚机制", () => {
  test("仅移动端且页面声明 data-hide-mobile-footer 时隐藏 SiteFooter", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/zh/info");

    const footer = page.locator('[data-site-footer="true"]');
    await expect(footer).toBeVisible();

    await page.evaluate(() => {
      document
        .querySelector("main")
        ?.setAttribute("data-hide-mobile-footer", "true");
    });
    await expect(footer).toBeHidden();

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(footer).toBeVisible();

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(footer).toBeVisible();
  });
});
