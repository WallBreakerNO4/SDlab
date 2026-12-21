import path from "node:path";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import runListItems from "./no-env-home-run-list.json";

const NO_ENV_OUTPUT_DIR = path.resolve("/tmp/sdlab-playwright-no-env/");
const IN_PROGRESS_RUN_DIR = "e2e-in-progress-run";
const COMPLETE_RUN_DIR = "e2e-complete-run";

const MIN_TOUCH = 43.5;

type ViewportSpec = { name: string; width: number; height: number };

function viewport(width: number, height: number): ViewportSpec {
  return { name: `${width}x${height}`, width, height };
}

const MOBILE_VIEWPORTS = [
  viewport(320, 568),
  viewport(360, 800),
  viewport(390, 844),
  viewport(430, 932),
];

const DESKTOP_VIEWPORTS = [
  viewport(768, 1024),
  viewport(1024, 768),
  viewport(1440, 900),
];

const EIGHT_VIEWPORTS = [
  viewport(320, 568),
  viewport(360, 800),
  viewport(390, 844),
  viewport(430, 932),
  viewport(844, 390),
  viewport(768, 1024),
  viewport(1024, 768),
  viewport(1440, 900),
];

const BASE_PAGE_VIEWPORTS = [
  viewport(320, 568),
  viewport(390, 844),
  viewport(844, 390),
];

function requireNoEnvHomeData(testInfo: TestInfo) {
  test.skip(
    path.resolve(testInfo.project.outputDir) !== NO_ENV_OUTPUT_DIR,
    "仅 no-env mock 模式提供确定性首页数据",
  );
}

async function waitForLayout(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
}

async function expectMinHeight(
  locator: Locator,
  label: string,
  min = MIN_TOUCH,
) {
  await expect(locator, `${label} 应可见`).toBeVisible();
  await expect
    .poll(
      async () => (await locator.boundingBox())?.height ?? 0,
      { message: `${label} 高度应 ≥ ${min}px` },
    )
    .toBeGreaterThanOrEqual(min);
}

async function expectMinTouchTarget(
  locator: Locator,
  label: string,
  min = MIN_TOUCH,
) {
  await expect(locator, `${label} 应可见`).toBeVisible();
  await expect
    .poll(
      async () => {
        const box = await locator.boundingBox();
        return box ? Math.min(box.width, box.height) : 0;
      },
      { message: `${label} 宽高均应 ≥ ${min}px` },
    )
    .toBeGreaterThanOrEqual(min);
}

async function expectWithinViewport(
  locator: Locator,
  vp: ViewportSpec,
  label: string,
) {
  await expect(locator, `${label} 应可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 应有布局盒`).not.toBeNull();
  expect(box!.x, `${label} 左侧越界`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${label} 顶部越界`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label} 右侧越界`).toBeLessThanOrEqual(
    vp.width + 1,
  );
  expect(box!.y + box!.height, `${label} 底部越界`).toBeLessThanOrEqual(
    vp.height + 1,
  );
}

async function expectReachable(
  locator: Locator,
  vp: ViewportSpec,
  label: string,
) {
  await locator.scrollIntoViewIfNeeded();
  await expectWithinViewport(locator, vp, label);
}

async function getOverflowMetrics(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const main = document.querySelector("main");
    return {
      innerWidth: window.innerWidth,
      docScrollWidth: doc.scrollWidth,
      docOverflow: doc.scrollWidth - window.innerWidth,
      mainScrollWidth: main?.scrollWidth ?? 0,
      mainClientWidth: main?.clientWidth ?? 0,
      mainOverflow: main ? main.scrollWidth - main.clientWidth : 0,
    };
  });
}

async function expectNoPageHorizontalOverflow(page: Page, label: string) {
  await waitForLayout(page);
  const metrics = await getOverflowMetrics(page);
  expect(
    metrics.docOverflow,
    `${label} documentElement 横向溢出：${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(0);
  expect(
    metrics.mainOverflow,
    `${label} main 横向溢出：${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(0);
}

async function scrollPageToBottom(page: Page) {
  const state = await page.evaluate(() => {
    const documentScroller = document.scrollingElement as HTMLElement | null;
    const main = document.querySelector("main");
    const candidates: HTMLElement[] = [];
    if (documentScroller) candidates.push(documentScroller);
    if (main) {
      candidates.push(main as HTMLElement);
      main
        .querySelectorAll<HTMLElement>("*")
        .forEach((node) => candidates.push(node));
    }

    let hasScrollable = false;
    let reachedBottom = false;
    for (const el of candidates) {
      const style = getComputedStyle(el);
      const isDocumentScroller = el === documentScroller;
      const overflowY = style.overflowY;
      if (
        !isDocumentScroller &&
        overflowY !== "auto" &&
        overflowY !== "scroll"
      ) {
        continue;
      }
      if (el.scrollHeight <= el.clientHeight + 1) continue;
      hasScrollable = true;
      el.scrollTop = el.scrollHeight;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
        reachedBottom = true;
      }
    }
    return { hasScrollable, reachedBottom };
  });
  await waitForLayout(page);
  return state;
}

function localePathLink(sheet: Locator, locale: "zh" | "en", pathSuffix: string) {
  if (!pathSuffix) {
    return sheet.locator(`a[href="/${locale}"], a[href="/${locale}/"]`).first();
  }
  return sheet
    .locator(
      `a[href="/${locale}/${pathSuffix}"], a[href="/${locale}/${pathSuffix}/"]`,
    )
    .first();
}

async function openLoginDialog(page: Page) {
  const dialog = page.getByTestId("auth-login-dialog");
  if (!(await dialog.isVisible())) {
    const loginButton = page
      .locator("header")
      .getByRole("button", { name: /^(登录|Login)$/ })
      .first();
    await expect(loginButton, "页头登录按钮应可见").toBeVisible();
    await loginButton.click();
  }
  await expect(dialog, "登录弹窗应可见").toBeVisible();
  return dialog;
}

async function expectDialogScrollable(dialog: Locator) {
  const hasScrollContainer = await dialog.evaluate((el) => {
    const nodes = [el, ...Array.from(el.querySelectorAll<HTMLElement>("*"))];
    return nodes.some((node) => {
      const style = getComputedStyle(node);
      return style.overflowY === "auto" || style.overflowY === "scroll";
    });
  });
  expect(hasScrollContainer, "登录弹窗应具备纵向滚动容器").toBe(true);
}

async function installVisualViewportMock(page: Page, height: number) {
  await page.evaluate((initialHeight) => {
    const viewport = new EventTarget() as EventTarget & {
      height: number;
      width: number;
      offsetTop: number;
      offsetLeft: number;
      pageTop: number;
      pageLeft: number;
      scale: number;
    };
    viewport.height = initialHeight;
    viewport.width = window.innerWidth;
    viewport.offsetTop = 0;
    viewport.offsetLeft = 0;
    viewport.pageTop = 0;
    viewport.pageLeft = 0;
    viewport.scale = 1;
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      get: () => viewport,
    });
  }, height);
}

async function updateVisualViewportMock(
  page: Page,
  next: { height: number; offsetTop?: number; offsetLeft?: number; event?: "resize" | "scroll" },
) {
  await page.evaluate(({ height, offsetTop, offsetLeft, event }) => {
    const viewport = window.visualViewport;
    if (!viewport) {
      throw new Error("visualViewport mock 未注入");
    }
    Object.defineProperty(viewport, "height", {
      configurable: true,
      value: height,
    });
    if (offsetTop !== undefined) {
      Object.defineProperty(viewport, "offsetTop", {
        configurable: true,
        value: offsetTop,
      });
    }
    if (offsetLeft !== undefined) {
      Object.defineProperty(viewport, "offsetLeft", {
        configurable: true,
        value: offsetLeft,
      });
    }
    viewport.dispatchEvent(new Event(event ?? "resize"));
  }, next);
}

test.describe("移动端折叠导航与宽屏导航回归", () => {
  test("窄屏页头保留品牌、登录与菜单触发器且不横向溢出", async ({ page }) => {
    for (const vp of MOBILE_VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto("/zh");

      const header = page.locator("header");
      await expect(header).toBeVisible();

      const brand = header.locator('a[href="/zh"]:visible').first();
      await expectMinTouchTarget(brand, `品牌首页链接 @ ${vp.name}`);

      const loginButton = header
        .getByRole("button", { name: /^(登录|Login)$/ })
        .first();
      await expectMinTouchTarget(loginButton, `登录按钮 @ ${vp.name}`);

      const trigger = header.getByTestId("mobile-nav-trigger");
      await expectMinTouchTarget(trigger, `移动菜单触发器 @ ${vp.name}`);

      await expect(
        header.locator('a[href$="/zh/prompts"]:visible'),
        `桌面内联 Prompt 法典链接在窄屏应折叠隐藏 @ ${vp.name}`,
      ).toHaveCount(0);

      const headerMetrics = await header.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(
        headerMetrics.scrollWidth,
        `页头横向溢出 @ ${vp.name}：${JSON.stringify(headerMetrics)}`,
      ).toBeLessThanOrEqual(headerMetrics.clientWidth + 1);
    }
  });

  test("点击菜单触发器展开抽屉并包含主要入口、主题与语言切换", async ({
    page,
  }) => {
    await page.setViewportSize(viewport(390, 844));
    await page.goto("/zh");

    const trigger = page.locator("header").getByTestId("mobile-nav-trigger");
    await expectMinTouchTarget(trigger, "移动菜单触发器");
    await trigger.click();

    const sheet = page.getByTestId("mobile-nav-sheet");
    await expect(sheet, "点击触发器后移动导航抽屉应展开").toBeVisible();

    const homeLink = sheet.getByRole("link", { name: /首页|Home/i }).first();
    await expectMinHeight(homeLink, "抽屉首页入口");

    for (const [label, suffix] of [
      ["Prompt 法典", "prompts"],
      ["收藏", "favorites"],
      ["关于", "info"],
      ["隐私权政策", "privacy-policy"],
    ] as const) {
      const link = localePathLink(sheet, "zh", suffix);
      await expect(link, `抽屉入口 ${label} 应可见`).toBeVisible();
      await expectMinHeight(link, `抽屉入口 ${label}`);
    }

    const themeToggle = sheet
      .getByRole("button", { name: /主题|theme/i })
      .or(sheet.getByRole("menuitem", { name: /主题|theme/i }))
      .or(sheet.getByRole("switch", { name: /主题|theme/i }))
      .first();
    await expectMinHeight(themeToggle, "抽屉主题切换");
    const themeBefore = await page.evaluate(
      () => document.documentElement.className,
    );
    await themeToggle.click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.className))
      .not.toBe(themeBefore);

    const languageLink = sheet.locator('a[href="/en"], a[href="/en/"]').first();
    const languageControl =
      (await languageLink.count()) > 0
        ? languageLink
        : sheet.getByRole("button", { name: /EN|English|英文/i }).first();
    await expectMinHeight(languageControl, "抽屉语言切换");
    await languageControl.click();
    await expect(page).toHaveURL(/\/en\/?$/);

    const sheetEn = page.getByTestId("mobile-nav-sheet");
    await expect(sheetEn, "语言切换后移动导航抽屉应关闭").toBeHidden();
    await page.locator("header").getByTestId("mobile-nav-trigger").click();
    await expect(sheetEn).toBeVisible();

    const promptLinkEn = localePathLink(sheetEn, "en", "prompts");
    await expect(promptLinkEn).toBeVisible();
    await expect(promptLinkEn).toContainText("Prompt Codex");
    await expect(promptLinkEn).not.toContainText("Prompt 法典");
    await expect(sheetEn.getByText("Prompt 法典")).toHaveCount(0);
  });

  test("同页 history.replaceState 后切换语言保留最新 query 与 hash", async ({
    page,
  }) => {
    const targetPath = "/zh/info?tab=2#section-5";
    const expectedEnUrl = /\/en\/info\?tab=2#section-5$/;

    // 移动端抽屉语言入口
    await page.setViewportSize(viewport(390, 844));
    await page.goto("/zh/info");
    await page.locator("header").getByTestId("mobile-nav-trigger").click();
    const sheet = page.getByTestId("mobile-nav-sheet");
    await expect(sheet).toBeVisible();
    await page.evaluate((nextUrl) => {
      window.history.replaceState(null, "", nextUrl);
    }, targetPath);
    const sheetEnLink = sheet.getByRole("link", {
      name: "English",
      exact: true,
    });
    await expect(sheetEnLink, "抽屉英文语言入口应可见").toBeVisible();
    await sheetEnLink.click();
    await expect(page).toHaveURL(expectedEnUrl);

    // 桌面端顶栏语言入口
    await page.setViewportSize(viewport(1440, 900));
    await page.goto("/zh/info");
    await page.evaluate((nextUrl) => {
      window.history.replaceState(null, "", nextUrl);
    }, targetPath);
    const headerEnLink = page
      .locator("header")
      .locator('a[href^="/en"]:visible')
      .first();
    await expect(headerEnLink, "桌面顶栏英文语言入口应可见").toBeVisible();
    await headerEnLink.click();
    await expect(page).toHaveURL(expectedEnUrl);
  });

  test("宽屏直接展示桌面导航且隐藏移动菜单触发器", async ({ page }) => {
    for (const vp of DESKTOP_VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto("/zh");

      const header = page.locator("header");
      await expect(
        header.getByTestId("mobile-nav-trigger"),
        `宽屏不应显示移动菜单触发器 @ ${vp.name}`,
      ).toBeHidden();
      await expect(
        header.locator('a[href="/zh"]:visible').first(),
        `品牌链接 @ ${vp.name}`,
      ).toBeVisible();

      const promptLink = header
        .locator('a[href$="/zh/prompts"]:visible')
        .first();
      await expect(promptLink, `桌面 Prompt 法典链接 @ ${vp.name}`).toBeVisible();
      await expect(promptLink).toContainText("Prompt 法典");

      await expect(
        header.locator('a[href^="/en"]:visible').first(),
        `桌面语言切换 @ ${vp.name}`,
      ).toBeVisible();
      await expect(
        header.getByRole("button", { name: /主题|theme/i }).first(),
        `桌面主题切换 @ ${vp.name}`,
      ).toBeVisible();
      await expect(
        header.getByRole("button", { name: /^(登录|Login)$/ }).first(),
        `桌面登录按钮 @ ${vp.name}`,
      ).toBeVisible();
    }

    await page.setViewportSize(viewport(1024, 768));
    await page.goto("/en");
    const headerEn = page.locator("header");
    const promptEn = headerEn.locator('a[href$="/en/prompts"]:visible').first();
    await expect(promptEn).toBeVisible();
    await expect(promptEn).toContainText("Prompt Codex");
    await expect(
      headerEn.getByText("Prompt 法典"),
      "英文页头不应出现硬编码中文 Prompt 法典",
    ).toHaveCount(0);
  });
});

test.describe("首页移动端卡片、预览与缩略图", () => {
  test("手机宽度下模型卡片单列排列且无横向溢出", async ({
    page,
  }, testInfo) => {
    requireNoEnvHomeData(testInfo);

    for (const vp of MOBILE_VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto("/zh");

      const cards = page.locator('main a[href*="/models/"]');
      await expect(cards).toHaveCount(runListItems.length);
      await expect(cards.nth(0)).toHaveAttribute(
        "href",
        new RegExp(`/models/${IN_PROGRESS_RUN_DIR}$`),
      );
      await expect(cards.nth(1)).toHaveAttribute(
        "href",
        new RegExp(`/models/${COMPLETE_RUN_DIR}$`),
      );
      await expect(
        page.getByTestId("model-status-badge"),
        `评测中徽章应可见 @ ${vp.name}`,
      ).toBeVisible();

      const first = await cards.nth(0).boundingBox();
      const second = await cards.nth(1).boundingBox();
      expect(first, `第一张卡片布局盒 @ ${vp.name}`).not.toBeNull();
      expect(second, `第二张卡片布局盒 @ ${vp.name}`).not.toBeNull();
      expect(
        Math.abs(first!.x - second!.x),
        `单列排列 x 应对齐 @ ${vp.name}`,
      ).toBeLessThanOrEqual(1);
      expect(
        second!.y,
        `第二张卡片应位于第一张下方 @ ${vp.name}`,
      ).toBeGreaterThan(first!.y + first!.height);
      expect(first!.x).toBeGreaterThanOrEqual(-1);
      expect(first!.x + first!.width).toBeLessThanOrEqual(vp.width + 1);

      await expectNoPageHorizontalOverflow(page, `首页 @ ${vp.name}`);
    }
  });

  test("桌面宽屏首页并排多列展示卡片且预览与详情跳转回归正常", async ({
    page,
  }, testInfo) => {
    requireNoEnvHomeData(testInfo);

    await page.setViewportSize(viewport(1440, 900));
    await page.goto("/zh");

    const cards = page.locator('main a[href*="/models/"]');
    await expect(cards).toHaveCount(runListItems.length);
    await expect
      .poll(
        async () => {
          const first = await cards.nth(0).boundingBox();
          const second = await cards.nth(1).boundingBox();
          if (!first || !second) return false;
          return first.x < second.x - 1;
        },
        { message: "1440x900 下两张卡片应并排显示（第二张列在右侧）" },
      )
      .toBe(true);

    const previewButton = page
      .getByTestId("homepage-thumb-preview-btn")
      .first();
    await expect(previewButton).toBeVisible();
    await previewButton.click();

    const dialog = page.getByTestId("homepage-preview-dialog");
    await expect(dialog, "桌面端缩略图预览弹窗应打开").toBeVisible();
    await expect(page).toHaveURL(/\/zh\/?$/);

    const closeButton = page.getByTestId("homepage-preview-close");
    await expect(closeButton).toBeVisible();
    await closeButton.click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/zh\/?$/);
    await expect(
      previewButton,
      "桌面端关闭预览后焦点应回到触发按钮",
    ).toBeFocused();

    const title = page
      .locator("main")
      .getByRole("heading", { name: "E2E In Progress Model" })
      .first();
    await title.click();
    await expect(page).toHaveURL(
      new RegExp(`/zh/models/${IN_PROGRESS_RUN_DIR}/?$`),
    );
  });

  test("缩略图预览不误跳详情，关闭后恢复焦点，封面/标题正常进入详情", async ({
    page,
  }, testInfo) => {
    requireNoEnvHomeData(testInfo);

    for (const vp of [viewport(320, 568), viewport(390, 844)]) {
      await page.setViewportSize(vp);
      await page.goto("/zh");
      await expect(page.locator('main a[href*="/models/"]')).toHaveCount(
        runListItems.length,
      );

      const previewButton = page
        .getByTestId("homepage-thumb-preview-btn")
        .first();
      await expectMinHeight(previewButton, `缩略图预览按钮 @ ${vp.name}`);
      await previewButton.click();

      const dialog = page.getByTestId("homepage-preview-dialog");
      await expect(dialog, `预览弹窗应打开 @ ${vp.name}`).toBeVisible();
      await expect(page).toHaveURL(/\/zh\/?$/);

      const closeButton = page.getByTestId("homepage-preview-close");
      await expect(closeButton, "预览关闭按钮应可见").toBeVisible();
      await expectMinTouchTarget(closeButton, `预览关闭按钮 @ ${vp.name}`);
      await expectWithinViewport(
        closeButton,
        vp,
        `预览关闭按钮 @ ${vp.name}`,
      );

      const previewImage = dialog.locator("img").first();
      await expect(previewImage, "预览大图应展示").toBeVisible();
      await expectWithinViewport(
        previewImage,
        vp,
        `预览大图 @ ${vp.name}`,
      );

      await closeButton.click();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(/\/zh\/?$/);
      await expect(
        previewButton,
        `关闭预览后焦点应回到触发按钮 @ ${vp.name}`,
      ).toBeFocused();

      const dragBox = await previewButton.boundingBox();
      expect(dragBox, `缩略图按钮布局盒 @ ${vp.name}`).not.toBeNull();
      const dragStartX = dragBox!.x + dragBox!.width / 2;
      const dragStartY = dragBox!.y + dragBox!.height / 2;
      await page.mouse.move(dragStartX, dragStartY);
      await page.mouse.down();
      await page.mouse.move(dragStartX + 24, dragStartY, { steps: 4 });
      await page.mouse.up();
      await expect(
        dialog,
        `横向拖动超过阈值不应打开预览弹窗 @ ${vp.name}`,
      ).toBeHidden();
      await expect(
        page,
        `横向拖动超过阈值不应跳转详情页 @ ${vp.name}`,
      ).toHaveURL(/\/zh\/?$/);

      const title = page
        .locator("main")
        .getByRole("heading", { name: "E2E In Progress Model" })
        .first();
      await title.click();
      await expect(page).toHaveURL(
        new RegExp(`/zh/models/${IN_PROGRESS_RUN_DIR}/?$`),
      );
    }
  });

  test("点击模型卡片封面图正常进入模型详情页", async ({ page }, testInfo) => {
    requireNoEnvHomeData(testInfo);

    for (const vp of [viewport(320, 568), viewport(390, 844)]) {
      await page.setViewportSize(vp);
      await page.goto("/zh");
      await expect(page.locator('main a[href*="/models/"]')).toHaveCount(
        runListItems.length,
      );

      const coverImage = page
        .locator('main img[alt="E2E In Progress Model"]')
        .first();
      await expect(coverImage, `模型卡片封面图应可见 @ ${vp.name}`).toBeVisible();
      await coverImage.click({ force: true });
      await expect(page).toHaveURL(
        new RegExp(`/zh/models/${IN_PROGRESS_RUN_DIR}/?$`),
      );
    }
  });

  test("缩略图区使用局部横滑容器、位置指示且封面/缩略图资源源正确", async ({
    page,
  }, testInfo) => {
    requireNoEnvHomeData(testInfo);

    for (const vp of [viewport(320, 568), viewport(390, 844)]) {
      await page.setViewportSize(vp);
      await page.goto("/zh");
      await page.mouse.move(0, 0);

      const inProgressCard = page.locator(
        `main a[href*="/models/${IN_PROGRESS_RUN_DIR}"]`,
      );
      const section = inProgressCard.getByTestId("homepage-thumbs-section");
      const scroller = inProgressCard.getByTestId("homepage-thumbs-scroller");
      const indicator = inProgressCard.getByTestId("homepage-thumbs-indicator");

      await expect(section, `缩略图区应可见 @ ${vp.name}`).toBeVisible();
      await expect(scroller, `缩略图局部滚动容器应可见 @ ${vp.name}`).toBeVisible();
      await expect(indicator, `缩略图位置指示应可见 @ ${vp.name}`).toBeVisible();
      await expect(indicator).toHaveText(/1\s*\/\s*1/);

      const indicatorStyle = await indicator.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          opacity: Number.parseFloat(style.opacity),
          visibility: style.visibility,
          display: style.display,
        };
      });
      expect(indicatorStyle.opacity, "位置指示不应依赖 hover 显示").toBeGreaterThan(
        0,
      );
      expect(indicatorStyle.visibility).toBe("visible");
      expect(indicatorStyle.display).not.toBe("none");

      const overflowX = await scroller.evaluate(
        (el) => getComputedStyle(el).overflowX,
      );
      expect(
        ["auto", "scroll"],
        `缩略图容器应为局部横向滚动容器 @ ${vp.name}`,
      ).toContain(overflowX);

      const scrollerBox = await scroller.boundingBox();
      expect(scrollerBox, `缩略图滚动容器布局盒 @ ${vp.name}`).not.toBeNull();
      expect(scrollerBox!.x).toBeGreaterThanOrEqual(-1);
      expect(scrollerBox!.x + scrollerBox!.width).toBeLessThanOrEqual(
        vp.width + 1,
      );

      const coverImage = page
        .locator('img[alt="E2E In Progress Model"]')
        .first();
      await expect(coverImage).toBeVisible();
      const coverSrc = (await coverImage.getAttribute("src")) ?? "";
      expect(coverSrc, "封面图应使用 /media/cover/").toMatch(
        /\/runs\/e2e-in-progress-run\/media\/cover\//,
      );
      expect(coverSrc, "封面图不应使用 /media/card/").not.toMatch(
        /\/media\/card\//,
      );

      const thumbSrcs = await scroller
        .locator("img")
        .evaluateAll((imgs) => imgs.map((img) => img.getAttribute("src") ?? ""));
      expect(
        thumbSrcs.length,
        `缩略图区应至少包含一张主页缩略图 @ ${vp.name}`,
      ).toBeGreaterThan(0);
      for (const src of thumbSrcs) {
        expect(src, "主页缩略图应使用 /media/card/").toMatch(
          /\/runs\/e2e-in-progress-run\/media\/card\//,
        );
        expect(src, "主页缩略图不应使用 /media/cover/").not.toMatch(
          /\/media\/cover\//,
        );
      }

      await expectNoPageHorizontalOverflow(page, `首页 @ ${vp.name}`);
    }
  });
});

test.describe("登录弹窗短屏适配与内联错误提示", () => {
  test("短屏与模拟软键盘视口下登录弹窗可滚动到达全部控件", async ({
    page,
  }) => {
    const shortViewports = [
      viewport(320, 568),
      viewport(844, 390),
      viewport(390, 360),
      viewport(320, 300),
    ];

    for (const vp of shortViewports) {
      await page.setViewportSize(vp);
      await page.goto("/zh");

      const dialog = await openLoginDialog(page);
      await expectWithinViewport(dialog, vp, `登录弹窗 @ ${vp.name}`);
      await expectDialogScrollable(dialog);

      const title = dialog
        .getByRole("heading", { name: /登录|Login/i })
        .first();
      await expectReachable(title, vp, `登录弹窗标题 @ ${vp.name}`);

      for (const provider of ["GitHub", "Google", "Microsoft"] as const) {
        const button = dialog
          .getByRole("button", { name: new RegExp(provider, "i") })
          .first();
        await expectReachable(button, vp, `${provider} 登录按钮 @ ${vp.name}`);
        await expectMinHeight(button, `${provider} 登录按钮 @ ${vp.name}`);
      }

      const closeButton = dialog
        .getByRole("button", { name: /close|关闭/i })
        .first();
      await expectReachable(closeButton, vp, `登录弹窗关闭按钮 @ ${vp.name}`);
      await closeButton.click();
      await expect(dialog).toBeHidden();
    }
  });

  test("真实模拟 visualViewport 软键盘压缩与偏移后登录弹窗仍落在可视区且内容可滚动到达", async ({
    page,
  }) => {
    const fullViewport = viewport(390, 844);
    const compressedViewport: ViewportSpec = {
      name: "390x260",
      width: 390,
      height: 260,
    };
    await page.setViewportSize(fullViewport);
    await page.goto("/zh?auth_error=oauth_cancelled");

    await installVisualViewportMock(page, fullViewport.height);
    const dialog = await openLoginDialog(page);
    await expect
      .poll(
        () => dialog.evaluate((el) => (el as HTMLElement).style.maxHeight),
        { message: "登录弹窗应已读取 visualViewport 并绑定 resize 监听" },
      )
      .not.toBe("");

    await updateVisualViewportMock(page, {
      height: compressedViewport.height,
      offsetTop: 0,
      event: "resize",
    });
    await expect
      .poll(
        async () => {
          const box = await dialog.boundingBox();
          if (!box) return false;
          return box.y >= -1 && box.y + box.height <= compressedViewport.height + 1;
        },
        {
          message:
            "登录弹窗整体高度与底边应落在模拟软键盘可视区 0..260px 内",
        },
      )
      .toBe(true);
    await expectWithinViewport(
      dialog,
      compressedViewport,
      "登录弹窗 @ 模拟软键盘 390x260",
    );
    await expectDialogScrollable(dialog);

    // 模拟软键盘可视区向下偏移（非零 offsetTop + scroll 事件），验证弹窗同步跟随移动。
    await updateVisualViewportMock(page, {
      height: compressedViewport.height,
      offsetTop: 60,
      event: "scroll",
    });
    await expect
      .poll(
        async () => {
          const box = await dialog.boundingBox();
          if (!box) return false;
          return (
            box.y >= 59 &&
            box.y + box.height <= 60 + compressedViewport.height + 1
          );
        },
        {
          message:
            "visualViewport 发生非零 offsetTop 偏移后，登录弹窗应随可视区同步移至 60..320px 内",
        },
      )
      .toBe(true);

    // 还原 offsetTop=0 以便后续断言相对顶部可视区验证控件可达。
    await updateVisualViewportMock(page, {
      height: compressedViewport.height,
      offsetTop: 0,
      event: "scroll",
    });

    const title = dialog.getByRole("heading", { name: /登录|Login/i }).first();
    await expectReachable(
      title,
      compressedViewport,
      "登录弹窗标题 @ 模拟软键盘 390x260",
    );

    const error = dialog.getByTestId("auth-login-error");
    await expect(error, "内联错误提示应展示").toBeVisible();
    await expectReachable(
      error,
      compressedViewport,
      "登录弹窗内联错误 @ 模拟软键盘 390x260",
    );

    for (const provider of ["GitHub", "Google", "Microsoft"] as const) {
      const button = dialog
        .getByRole("button", { name: new RegExp(provider, "i") })
        .first();
      await expectReachable(
        button,
        compressedViewport,
        `${provider} 登录按钮 @ 模拟软键盘 390x260`,
      );
    }

    const closeButton = dialog
      .getByRole("button", { name: /close|关闭/i })
      .first();
    await expectReachable(
      closeButton,
      compressedViewport,
      "登录弹窗关闭按钮 @ 模拟软键盘 390x260",
    );
  });

  for (const locale of ["zh", "en"] as const) {
    test(`携带 auth_error=oauth_cancelled 时 ${locale} 登录弹窗内联展示错误`, async ({
      page,
    }) => {
      const vp = locale === "zh" ? viewport(320, 568) : viewport(390, 844);
      await page.setViewportSize(vp);
      await page.goto(`/${locale}?auth_error=oauth_cancelled`);

      const dialog = await openLoginDialog(page);
      const error = dialog.getByTestId("auth-login-error");
      await expectReachable(error, vp, `登录弹窗内联错误 @ ${vp.name}`);
      await expect(error).toHaveAttribute("role", "alert");

      if (locale === "zh") {
        await expect(error).toContainText(/取消/);
      } else {
        await expect(error).toHaveText(/cancel/i);
        const errorText = (await error.textContent()) ?? "";
        expect(
          errorText,
          "英文错误提示不应包含中文",
        ).not.toMatch(/[\u4e00-\u9fff]/);
      }
    });
  }
});

test.describe("基础页面、404、视口安全区与无障碍", () => {
  test("viewport meta 包含 viewport-fit=cover", async ({ page }) => {
    await page.goto("/zh");
    const content = await page
      .locator('meta[name="viewport"]')
      .getAttribute("content");
    expect(content, "页面应输出 viewport meta").toBeTruthy();
    expect(content, "viewport meta 应包含 viewport-fit=cover").toMatch(
      /viewport-fit=cover/,
    );
  });

  for (const locale of ["zh", "en"] as const) {
    test(`${locale} 关于/隐私页在手机与横屏短屏下无横向滚动、长链接换行且可滚到底`, async ({
      page,
    }) => {
      for (const vp of BASE_PAGE_VIEWPORTS) {
        await page.setViewportSize(vp);
        for (const pagePath of [
          `/${locale}/info`,
          `/${locale}/privacy-policy`,
        ]) {
          await page.goto(pagePath);
          await expect(page.locator("main")).toBeVisible();
          await expectNoPageHorizontalOverflow(page, `${pagePath} @ ${vp.name}`);

          if (pagePath.endsWith("/privacy-policy")) {
            const urlLink = page
              .locator('main a[href="https://github.com/WallBreakerNO4/SDlab"]')
              .first();
            await expect(urlLink, "隐私页裸长 URL 链接应可见").toBeVisible();
            await expect(urlLink).toHaveText(
              "https://github.com/WallBreakerNO4/SDlab",
            );
            const linkBox = await urlLink.boundingBox();
            expect(linkBox, "长 URL 链接布局盒").not.toBeNull();
            expect(linkBox!.x).toBeGreaterThanOrEqual(-1);
            expect(
              linkBox!.x + linkBox!.width,
              `隐私页裸长 URL 撑出容器 @ ${vp.name}`,
            ).toBeLessThanOrEqual(vp.width + 1);
          }

          const scrollState = await scrollPageToBottom(page);
          expect(
            scrollState.hasScrollable,
            `${pagePath} @ ${vp.name} 应存在可滚动容器`,
          ).toBe(true);
          expect(
            scrollState.reachedBottom,
            `${pagePath} @ ${vp.name} 应可滚动到底部`,
          ).toBe(true);

          const lastContent = page.locator("main p, main li, main a").last();
          await expectWithinViewport(
            lastContent,
            vp,
            `${pagePath} 底部内容 @ ${vp.name}`,
          );
        }
      }
    });
  }

  for (const locale of ["zh", "en"] as const) {
    test(`${locale} 404 在手机、横屏与 150%–200% 文本缩放下可滚动并返回首页`, async ({
      page,
    }) => {
      const cases = [
        { vp: viewport(320, 568), zoom: "100%" },
        { vp: viewport(320, 568), zoom: "200%" },
        { vp: viewport(844, 390), zoom: "100%" },
        { vp: viewport(844, 390), zoom: "150%" },
      ];
      const copy =
        locale === "zh"
          ? {
              title: /页面未找到/,
              description: /不存在|已被移除/,
              homeLabel: /返回首页/,
              homePath: /\/zh\/?$/,
            }
          : {
              title: /Page Not Found/i,
              description: /does not exist|removed/i,
              homeLabel: /Back to Home/i,
              homePath: /\/en\/?$/,
            };
      // 非法 runDir 会在模型详情路由内触发本地化 not-found 页
      const notFoundPath = `/${locale}/models/not_valid_22`;

      for (const testCase of cases) {
        await page.setViewportSize(testCase.vp);
        await page.goto(notFoundPath);
        await expect(page.locator("main")).toBeVisible();
        await page.evaluate((fontSize) => {
          document.documentElement.style.fontSize = fontSize;
        }, testCase.zoom);
        await waitForLayout(page);

        const label = `${notFoundPath} ${testCase.vp.name} @ ${testCase.zoom}`;
        const title = page.locator("main").getByText(copy.title).first();
        await expectReachable(title, testCase.vp, `${label} 标题`);

        const description = page
          .locator("main")
          .getByText(copy.description)
          .first();
        await expectReachable(description, testCase.vp, `${label} 说明`);

        const homeLink = page
          .locator("main")
          .getByRole("link", { name: copy.homeLabel })
          .first();
        await expectReachable(homeLink, testCase.vp, `${label} 返回首页按钮`);
        await expectMinHeight(homeLink, `${label} 返回首页按钮`);
        await expectNoPageHorizontalOverflow(page, label);

        await homeLink.click();
        await expect(page).toHaveURL(copy.homePath);
      }
    });
  }

  test("八视口矩阵：首页在中英文下均无整页横向滚动", async ({
    page,
  }, testInfo) => {
    requireNoEnvHomeData(testInfo);

    for (const locale of ["zh", "en"] as const) {
      await page.setViewportSize(viewport(390, 844));
      await page.goto(`/${locale}`);
      await expect(page.locator("main")).toBeVisible();
      await expect(page.locator('main a[href*="/models/"]')).toHaveCount(
        runListItems.length,
      );

      for (const vp of EIGHT_VIEWPORTS) {
        await page.setViewportSize(vp);
        await expectNoPageHorizontalOverflow(
          page,
          `${locale} 首页 @ ${vp.name}`,
        );
      }
    }
  });

  test("八视口矩阵：关于页在中英文下均无整页横向滚动", async ({ page }) => {
    for (const locale of ["zh", "en"] as const) {
      await page.setViewportSize(viewport(390, 844));
      await page.goto(`/${locale}/info`);
      await expect(page.locator("main")).toBeVisible();

      for (const vp of EIGHT_VIEWPORTS) {
        await page.setViewportSize(vp);
        await expectNoPageHorizontalOverflow(
          page,
          `${locale} 关于页 @ ${vp.name}`,
        );
      }
    }
  });

  test("关于页 .prose-custom 的超长代码块与宽表格仅在局部横向滚动，不撑宽整页", async ({
    page,
  }) => {
    await page.setViewportSize(viewport(320, 568));
    await page.goto("/zh/info");

    const prose = page.locator(".prose-custom").first();
    await expect(prose).toBeVisible();
    await prose.evaluate((root) => {
      const pre = document.createElement("pre");
      pre.setAttribute("data-e2e-long-pre", "true");
      const code = document.createElement("code");
      code.textContent = `const longLine = "${"x".repeat(400)}";`;
      pre.appendChild(code);
      root.appendChild(pre);

      const table = document.createElement("table");
      table.setAttribute("data-e2e-wide-table", "true");
      const thead = document.createElement("thead");
      const headRow = document.createElement("tr");
      const tbody = document.createElement("tbody");
      const bodyRow = document.createElement("tr");
      for (let i = 0; i < 12; i += 1) {
        const th = document.createElement("th");
        th.textContent = `Column Header ${i + 1}`;
        headRow.appendChild(th);
        const td = document.createElement("td");
        td.textContent = `Value ${i + 1}`;
        bodyRow.appendChild(td);
      }
      thead.appendChild(headRow);
      tbody.appendChild(bodyRow);
      table.appendChild(thead);
      table.appendChild(tbody);
      root.appendChild(table);
    });
    await waitForLayout(page);

    const metrics = await page.evaluate(() => {
      const read = (selector: string) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) return null;
        const style = getComputedStyle(el);
        return {
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          overflowX: style.overflowX,
        };
      };
      return {
        pre: read('[data-e2e-long-pre="true"]'),
        table: read('[data-e2e-wide-table="true"]'),
      };
    });

    expect(metrics.pre, "应存在动态插入的代码块").not.toBeNull();
    expect(metrics.table, "应存在动态插入的表格").not.toBeNull();
    expect(
      metrics.pre!.scrollWidth,
      `代码块应横向溢出自身容器：${JSON.stringify(metrics.pre)}`,
    ).toBeGreaterThan(metrics.pre!.clientWidth);
    expect(["auto", "scroll"]).toContain(metrics.pre!.overflowX);
    expect(
      metrics.table!.scrollWidth,
      `宽表格应横向溢出自身容器：${JSON.stringify(metrics.table)}`,
    ).toBeGreaterThan(metrics.table!.clientWidth);
    expect(["auto", "scroll"]).toContain(metrics.table!.overflowX);

    await expectNoPageHorizontalOverflow(page, "关于页动态长代码与宽表格 @ 320x568");
  });

  test("八视口矩阵：隐私政策页在中英文下均无整页横向滚动", async ({
    page,
  }) => {
    for (const locale of ["zh", "en"] as const) {
      await page.setViewportSize(viewport(390, 844));
      await page.goto(`/${locale}/privacy-policy`);
      await expect(page.locator("main")).toBeVisible();

      for (const vp of EIGHT_VIEWPORTS) {
        await page.setViewportSize(vp);
        await expectNoPageHorizontalOverflow(
          page,
          `${locale} 隐私政策页 @ ${vp.name}`,
        );
      }
    }
  });

  test("Tab 可到达导航与首页卡片控件且具备可见 outline/ring", async ({
    page,
  }, testInfo) => {
    requireNoEnvHomeData(testInfo);
    await page.setViewportSize(viewport(390, 844));
    await page.goto("/zh");
    await expect(page.locator('main a[href*="/models/"]')).toHaveCount(
      runListItems.length,
    );

    const reached = { nav: false, card: false };
    for (let i = 0; i < 60 && !(reached.nav && reached.card); i += 1) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        const hasOutline =
          style.outlineStyle !== "none" &&
          Number.parseFloat(style.outlineWidth) > 0;
        const hasRing = Boolean(style.boxShadow && style.boxShadow !== "none");
        return {
          tag: el.tagName.toLowerCase(),
          testId: el.getAttribute("data-testid") ?? "",
          href: el.getAttribute("href") ?? "",
          inHeader: Boolean(el.closest("header")),
          inMain: Boolean(el.closest("main")),
          focusVisible: el.matches(":focus-visible"),
          hasFocusIndicator: hasOutline || hasRing,
        };
      });
      if (!info) continue;

      const isNavControl =
        info.inHeader &&
        (info.testId === "mobile-nav-trigger" ||
          info.tag === "a" ||
          info.tag === "button");
      const isCardControl =
        info.inMain && info.testId === "homepage-thumb-preview-btn";

      if (isNavControl) {
        expect(
          info.focusVisible,
          `导航控件应匹配 :focus-visible：${JSON.stringify(info)}`,
        ).toBe(true);
        expect(
          info.hasFocusIndicator,
          `导航控件应有可见 outline/ring：${JSON.stringify(info)}`,
        ).toBe(true);
        reached.nav = true;
      }
      if (isCardControl) {
        expect(
          info.focusVisible,
          `缩略图预览按钮应匹配 :focus-visible：${JSON.stringify(info)}`,
        ).toBe(true);
        expect(
          info.hasFocusIndicator,
          `缩略图预览按钮应有可见 outline/box-shadow：${JSON.stringify(info)}`,
        ).toBe(true);

        const previewButton = page
          .getByTestId("homepage-thumb-preview-btn")
          .first();
        await expect(
          previewButton,
          "键盘焦点应位于缩略图预览按钮",
        ).toBeFocused();
        await page.keyboard.press("Enter");
        const dialog = page.getByTestId("homepage-preview-dialog");
        await expect(
          dialog,
          "在缩略图预览按钮按 Enter 应打开预览弹窗",
        ).toBeVisible();
        await expect(
          page,
          "按 Enter 打开预览时不应跳转到模型详情页",
        ).toHaveURL(/\/zh\/?$/);
        await page.keyboard.press("Escape");
        await expect(dialog, "按 Escape 应关闭预览弹窗").toBeHidden();
        await expect(
          previewButton,
          "关闭预览弹窗后焦点应回到缩略图预览按钮",
        ).toBeFocused();

        reached.card = true;
      }
    }

    expect(reached.nav, "Tab 应能到达导航控件").toBe(true);
    expect(reached.card, "Tab 应能到达缩略图预览按钮").toBe(true);
  });
});

test.describe("触摸设备", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("可通过 tap 展开移动菜单、导航、打开缩略图预览并关闭", async ({
    page,
  }, testInfo) => {
    requireNoEnvHomeData(testInfo);
    await page.goto("/zh");

    const trigger = page.locator("header").getByTestId("mobile-nav-trigger");
    await expect(trigger).toBeVisible();
    await trigger.tap();

    const sheet = page.getByTestId("mobile-nav-sheet");
    await expect(sheet).toBeVisible();
    const infoLink = localePathLink(sheet, "zh", "info");
    await expect(infoLink).toBeVisible();
    await infoLink.tap();
    await expect(page).toHaveURL(/\/zh\/info\/?$/);
    await expect(page.locator("main")).toBeVisible();

    await page.goto("/zh");
    const previewButton = page
      .getByTestId("homepage-thumb-preview-btn")
      .first();
    await expect(previewButton).toBeVisible();
    await previewButton.tap();
    const dialog = page.getByTestId("homepage-preview-dialog");
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/zh\/?$/);

    const closeButton = page.getByTestId("homepage-preview-close");
    await expect(closeButton).toBeVisible();
    await closeButton.tap();
    await expect(dialog).toBeHidden();
  });
});
