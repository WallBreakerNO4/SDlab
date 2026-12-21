import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  installModelViewMock,
  MOCK_MODEL_VIEW_BLURHASH,
  MOCK_MODEL_VIEW_RELEASE_ID,
  MOCK_MODEL_VIEW_RUN_DIR,
  PUBLIC_ROW_URL_PATTERN,
} from "./model-view-test-helpers";

const FOUR_SCENES = [
  { type: "normal", description: { zh: "暖阳街景", en: "Warm Street" } },
  { type: "normal", description: { zh: "霓虹夜巷", en: "Neon Alley" } },
  { type: "normal", description: { zh: "晨雾森林", en: "Misty Forest" } },
  { type: "normal", description: { zh: "雪原极光", en: "Snow Aurora" } },
];

const SCENE_FILLS = ["#7c8799", "#c2573f", "#3f8f6b", "#5b5fc7"];

const MOBILE_VIEWPORT = { width: 390, height: 844 };

type DrawerPanel = "scene" | "search" | "favorites" | "tools";

const DRAWER_TRIGGER_TEST_IDS: Record<DrawerPanel, string> = {
  scene: "run-grid-mobile-tools",
  search: "run-grid-mobile-search-trigger",
  favorites: "run-grid-mobile-favorites-trigger",
  tools: "run-grid-mobile-tools",
};

function buildSceneSvg({
  xIndex,
  yIndex,
  variant,
}: {
  xIndex: number;
  yIndex: number;
  variant: "thumb" | "display";
}) {
  const fill = SCENE_FILLS[xIndex % SCENE_FILLS.length] ?? "#7c8799";
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"',
    ' viewBox="0 0 320 480">',
    `<rect width="320" height="480" fill="${fill}"/>`,
    `<text x="20" y="64" font-size="28" fill="#ffffff">${variant}-${xIndex}-${yIndex}</text>`,
    "</svg>",
  ].join("");
}

const SCENE_MOCK_OPTIONS = {
  xColumns: FOUR_SCENES,
  buildImageBody: buildSceneSvg,
};

function runGrid(page: Page) {
  return page.getByTestId("run-grid");
}

function scrollEl(page: Page) {
  return page.getByTestId("run-grid-scroll");
}

function drawer(page: Page) {
  return page.getByTestId("mobile-tools-drawer");
}

async function gotoModelDetail(
  page: Page,
  options: { locale?: "zh" | "en"; suffix?: string } = {},
) {
  const { locale = "zh", suffix = "" } = options;
  await page.goto(`/${locale}/models/${MOCK_MODEL_VIEW_RUN_DIR}${suffix}`);
  await expect(runGrid(page)).toBeVisible();
}

async function readRowHeight(page: Page) {
  await expect
    .poll(
      async () => Number((await runGrid(page).getAttribute("data-row-height")) ?? "0"),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
  return Number((await runGrid(page).getAttribute("data-row-height")) ?? "0");
}

async function readRowsPerVirtualRow(page: Page) {
  return Number(
    (await runGrid(page).getAttribute("data-rows-per-virtual-row")) ?? "1",
  );
}

async function scrollToVirtualRowForYIndex(
  page: Page,
  yIndex: number,
  offsetRatio = 0,
) {
  const rowHeight = await readRowHeight(page);
  const rowsPerVirtualRow = await readRowsPerVirtualRow(page);
  const virtualRow = Math.floor(yIndex / rowsPerVirtualRow);
  await scrollEl(page).evaluate(
    (element, top) => {
      element.scrollTop = top;
    },
    rowHeight * virtualRow + rowHeight * offsetRatio,
  );
}

function lineNumberBadge(row: Locator) {
  return row.locator(
    '[data-testid="run-grid-gallery-line-number"], [data-testid="single-column-line-number"]',
  );
}

async function waitForAnimationFrames(page: Page, frames = 2) {
  await page.evaluate(
    (frameCount) =>
      new Promise<void>((resolve) => {
        let remaining = frameCount;
        const step = () => {
          remaining -= 1;
          if (remaining <= 0) {
            resolve();
            return;
          }
          window.requestAnimationFrame(step);
        };
        window.requestAnimationFrame(step);
      }),
    frames,
  );
}

async function getVisibleRowRange(page: Page) {
  return page.evaluate(() => {
    const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
    if (!scroll) return null;
    const scrollRect = scroll.getBoundingClientRect();
    const visibleRows = Array.from(
      document.querySelectorAll('[data-testid="run-grid-row"]'),
    )
      .filter((row) => {
        const rect = row.getBoundingClientRect();
        return rect.bottom > scrollRect.top + 2 && rect.top < scrollRect.bottom - 2;
      })
      .map((row) => Number(row.getAttribute("data-row-index")))
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b);
    return {
      min: visibleRows[0] ?? null,
      max: visibleRows[visibleRows.length - 1] ?? null,
      scrollTop: scroll.scrollTop,
      clientHeight: scroll.clientHeight,
      scrollHeight: scroll.scrollHeight,
    };
  });
}

async function waitForVisibleRowIncluding(page: Page, yIndex: number) {
  await expect
    .poll(
      async () => {
        const range = await getVisibleRowRange(page);
        if (!range || range.min === null || range.max === null) return false;
        return range.min <= yIndex && range.max >= yIndex;
      },
      { timeout: 10_000, message: `逻辑行 ${yIndex} 应处于可视区域` },
    )
    .toBe(true);
  await waitForAnimationFrames(page);
}

async function expectMinTouchTarget(locator: Locator, label: string) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.width, `${label} 宽度不足 44px`).toBeGreaterThanOrEqual(43.5);
  expect(box!.height, `${label} 高度不足 44px`).toBeGreaterThanOrEqual(43.5);
}

async function expectWithinViewport(
  locator: Locator,
  label: string,
  viewport: { width: number; height: number },
) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.x, `${label} 超出左边界`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${label} 超出上边界`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label} 超出右边界`).toBeLessThanOrEqual(
    viewport.width + 1,
  );
  expect(box!.y + box!.height, `${label} 超出下边界`).toBeLessThanOrEqual(
    viewport.height + 1,
  );
}

async function assertNoPageHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => {
    const rectOf = (element: Element | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    };
    const main = document.querySelector("main");
    const grid = document.querySelector('[data-testid="run-grid"]');
    const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
    return {
      viewportWidth: window.innerWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      documentClientWidth: document.documentElement.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      main: main
        ? {
            ...rectOf(main),
            scrollWidth: main.scrollWidth,
            clientWidth: main.clientWidth,
          }
        : null,
      grid: grid
        ? {
            ...rectOf(grid),
            scrollWidth: grid.scrollWidth,
            clientWidth: grid.clientWidth,
          }
        : null,
      scroll: rectOf(scroll),
    };
  });

  expect(
    metrics.documentScrollWidth,
    `document 出现横向溢出: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.documentClientWidth + 1);
  expect(
    metrics.bodyScrollWidth,
    `body 出现横向溢出: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.viewportWidth + 1);
  expect(metrics.main, "缺少 <main>").not.toBeNull();
  expect(metrics.grid, "缺少 run-grid").not.toBeNull();
  expect(metrics.scroll, "缺少 run-grid-scroll").not.toBeNull();
  for (const [label, entry] of [
    ["main", metrics.main],
    ["run-grid", metrics.grid],
    ["run-grid-scroll", metrics.scroll],
  ] as const) {
    expect(entry, `${label} 缺失`).not.toBeNull();
    if (!entry) continue;
    expect(entry.left, `${label} 左侧越界`).toBeGreaterThanOrEqual(-1);
    expect(entry.right, `${label} 右侧越界`).toBeLessThanOrEqual(
      metrics.viewportWidth + 1,
    );
  }
  expect(
    metrics.main!.scrollWidth,
    `<main> 被超宽元素撑出: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.main!.clientWidth + 1);
  expect(
    metrics.grid!.scrollWidth,
    `run-grid 被超宽元素撑出: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.grid!.clientWidth + 1);
}

async function expectRestoredFocus(page: Page, testId: string) {
  await expect
    .poll(
      () =>
        page.evaluate((id) => {
          const active = document.activeElement;
          return active instanceof HTMLElement
            ? active.getAttribute("data-testid") === id
            : false;
        }, testId),
      { timeout: 5_000, message: `焦点应恢复到 ${testId}` },
    )
    .toBe(true);
  const visible = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) return false;
    const style = window.getComputedStyle(active);
    const hasOutline =
      style.outlineStyle !== "none" &&
      Number.parseFloat(style.outlineWidth) > 0;
    const hasBoxShadow =
      style.boxShadow.trim().length > 0 && style.boxShadow !== "none";
    return active.matches(":focus-visible") || hasOutline || hasBoxShadow;
  });
  expect(visible, `${testId} 恢复焦点后应有可见焦点样式`).toBe(true);
}

async function openDrawer(page: Page, panel: DrawerPanel) {
  await page.getByTestId(DRAWER_TRIGGER_TEST_IDS[panel]).click();
  await expect(drawer(page)).toBeVisible();
  if (panel === "scene") {
    await page.getByTestId("mobile-drawer-tab-scene").click();
  }
  await expect(drawer(page)).toHaveAttribute("data-drawer-panel", panel);
}

function buildRowPayload(options: {
  runDir?: string;
  xColumnCount: number;
  yIndex: number;
  width?: number;
  height?: number;
}) {
  const {
    runDir = MOCK_MODEL_VIEW_RUN_DIR,
    xColumnCount,
    yIndex,
    width = 512,
    height = 768,
  } = options;
  return {
    run_dir: runDir,
    y_index: yIndex,
    cells: Array.from({ length: xColumnCount }, (_, xIndex) => ({
      x_index: xIndex,
      y_index: yIndex,
      items: [
        {
          batch_index: 0,
          category: "normal",
          width,
          height,
          blurhash: MOCK_MODEL_VIEW_BLURHASH,
          meta: {
            seed: String(30_000 + yIndex),
            prompt_hash: `mobile-anchor-prompt-${xIndex}-${yIndex}`,
            positive_prompt: `mock prompt ${xIndex}-${yIndex}`,
            y_value: `第 ${yIndex} 行`,
          },
          thumb: {
            webp: {
              bucket: "public",
              cache_key: `thumb-${xIndex}-${yIndex}`,
              key: `runs/${runDir}/media/${xIndex}-${yIndex}/thumb_webp.webp`,
            },
          },
          display: {
            webp: {
              bucket: "public",
              cache_key: `display-${xIndex}-${yIndex}`,
              key: `runs/${runDir}/media/${xIndex}-${yIndex}/display_webp.webp`,
            },
          },
        },
      ],
    })),
  };
}

function getMockSupabaseProjectRef() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return "127";
  return new URL(supabaseUrl).hostname.split(".")[0] || "127";
}

function buildMockAuthState() {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const user = {
    id: "e2e-task25-mock-user",
    aud: "authenticated",
    role: "authenticated",
    email: "task25-mock@example.com",
    email_confirmed_at: new Date(nowSeconds * 1000).toISOString(),
    phone: "",
    confirmed_at: new Date(nowSeconds * 1000).toISOString(),
    last_sign_in_at: new Date(nowSeconds * 1000).toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "Task25 Mock" },
    identities: [],
    created_at: new Date(nowSeconds * 1000).toISOString(),
    updated_at: new Date(nowSeconds * 1000).toISOString(),
    is_anonymous: false,
  };
  const session = {
    access_token: "mock-access-token",
    token_type: "bearer",
    expires_in: 60 * 60 * 24 * 365,
    expires_at: nowSeconds + 60 * 60 * 24 * 365,
    refresh_token: "mock-refresh-token",
    user,
  };
  const storageKey = `sb-${getMockSupabaseProjectRef()}-auth-token`;
  return { user, session, storageKey };
}

async function installMockAuthCookie(page: Page) {
  const { session, storageKey } = buildMockAuthState();
  const encoded = `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`;
  await page.context().addCookies([
    {
      name: storageKey,
      value: encoded,
      domain: "localhost",
      path: "/",
      expires: -1,
      httpOnly: false,
      secure: false,
      sameSite: "Lax",
    },
  ]);
  await page.route(/\/auth\/v1\/user(?:\?.*)?$/, async (route) => {
    const origin = route.request().headers()["origin"];
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": origin ?? "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
        },
      });
      return;
    }
    const { user } = buildMockAuthState();
    await route.fulfill({
      status: 200,
      headers: {
        "access-control-allow-origin": origin ?? "*",
        "content-type": "application/json",
      },
      body: JSON.stringify(user),
    });
  });
}

async function broadcastMockAuthSession(page: Page) {
  const { session, storageKey } = buildMockAuthState();
  await page.evaluate(
    ({ key, payload }) =>
      new Promise<void>((resolve) => {
        const channel = new BroadcastChannel(key);
        channel.postMessage({ event: "SIGNED_IN", session: payload });
        window.setTimeout(() => {
          channel.close();
          resolve();
        }, 20);
      }),
    { key: storageKey, payload: session },
  );
}

test.describe("task 25: fixed mobile actions and mutually exclusive drawers", () => {
  test.describe("touch device", () => {
    test.use({ hasTouch: true, isMobile: true, viewport: MOBILE_VIEWPORT });

    test("主操作在滚动后仍固定可达且触控热区不小于 44px", async ({ page }) => {
      await installModelViewMock(page, {
        ...SCENE_MOCK_OPTIONS,
        rowCount: 80,
      });
      await gotoModelDetail(page);
      await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

      const controls = [
        page.getByTestId("run-grid-mobile-view-toggle"),
        page.getByTestId("run-grid-mobile-search-trigger"),
        page.getByTestId("run-grid-mobile-favorites-trigger"),
        page.getByTestId("run-grid-mobile-tools"),
      ];
      for (const [index, control] of controls.entries()) {
        await expectMinTouchTarget(control, `主操作 ${index}`);
      }
      for (const testId of ["run-grid-scene-prev", "run-grid-scene-next"]) {
        const box = await page.getByTestId(testId).boundingBox();
        expect(box, `${testId} 缺少 boundingBox`).not.toBeNull();
        expect(box!.height, `${testId} 高度不足 32px`).toBeGreaterThanOrEqual(31.5);
        expect(box!.width, `${testId} 宽度不足 32px`).toBeGreaterThanOrEqual(31.5);
      }

      await scrollToVirtualRowForYIndex(page, 32, 0.5);
      await waitForVisibleRowIncluding(page, 32);

      for (const [index, control] of controls.entries()) {
        await expectWithinViewport(control, `滚动后主操作 ${index}`, MOBILE_VIEWPORT);
      }
      await assertNoPageHorizontalOverflow(page);

      await page.getByTestId("run-grid-mobile-search-trigger").tap();
      await expect(drawer(page)).toBeVisible();
      await expect(drawer(page)).toHaveAttribute("data-drawer-panel", "search");
      await page.getByTestId("mobile-tools-drawer-close").tap();
      await expect(drawer(page)).toBeHidden();
    });
  });

  test("四个抽屉互斥覆盖，支持关闭按钮 / 遮罩 / Escape 关闭并恢复焦点与循环焦点", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 40,
    });
    await gotoModelDetail(page);

    // 面板互斥：任意时刻只有 1 个 mobile-tools-drawer
    await openDrawer(page, "tools");
    const overlayMetrics = await runGrid(page).evaluate((element) => {
      const absoluteChildren = Array.from(element.children).filter(
        (child) => window.getComputedStyle(child).position === "absolute",
      );
      return { count: absoluteChildren.length };
    });
    expect(overlayMetrics.count).toBe(1);
    await expect(drawer(page)).toHaveAttribute("role", "dialog");
    await expect(drawer(page)).toHaveAttribute("aria-modal", "true");
    const backgroundInert = await page.evaluate(() => {
      const grid = document.querySelector('[data-testid="run-grid"]');
      const firstChild = grid?.firstElementChild;
      return firstChild instanceof HTMLElement && firstChild.hasAttribute("inert");
    });
    expect(backgroundInert).toBe(true);

    await page.getByTestId("mobile-drawer-tab-search").click();
    await expect(drawer(page)).toHaveCount(1);
    await expect(drawer(page)).toHaveAttribute("data-drawer-panel", "search");
    await page.getByTestId("mobile-drawer-tab-favorites").click();
    await expect(drawer(page)).toHaveCount(1);
    await expect(drawer(page)).toHaveAttribute("data-drawer-panel", "favorites");
    await page.getByTestId("mobile-drawer-tab-scene").click();
    await expect(drawer(page)).toHaveCount(1);
    await expect(drawer(page)).toHaveAttribute("data-drawer-panel", "scene");
    await page.getByTestId("mobile-drawer-tab-tools").click();
    await expect(drawer(page)).toHaveCount(1);
    await expect(drawer(page)).toHaveAttribute("data-drawer-panel", "tools");

    // 关闭按钮
    await page.getByTestId("mobile-tools-drawer-close").click();
    await expect(drawer(page)).toBeHidden();
    await expectRestoredFocus(page, "run-grid-mobile-tools");
    expect(
      await page.evaluate(
        () =>
          document
            .querySelector('[data-testid="run-grid"]')
            ?.firstElementChild?.hasAttribute("inert") ?? false,
      ),
    ).toBe(false);

    await openDrawer(page, "search");
    await page.getByTestId("mobile-tools-drawer-close").click();
    await expect(drawer(page)).toBeHidden();
    await expectRestoredFocus(page, "run-grid-mobile-search-trigger");

    // 遮罩
    await openDrawer(page, "tools");
    await page
      .getByTestId("mobile-tools-drawer-backdrop")
      .click({ position: { x: 8, y: 8 } });
    await expect(drawer(page)).toBeHidden();
    await expectRestoredFocus(page, "run-grid-mobile-tools");

    // Escape + 焦点陷阱
    await openDrawer(page, "favorites");
    const focusTrapInside = async (key: "Tab" | "Shift+Tab", count: number) => {
      for (let i = 0; i < count; i += 1) {
        await page.keyboard.press(key);
        const inside = await page.evaluate(() => {
          const dialog = document.querySelector('[data-testid="mobile-tools-drawer"]');
          const active = document.activeElement;
          return Boolean(dialog && active && dialog.contains(active));
        });
        expect(inside, `第 ${i + 1} 次 ${key} 后焦点仍在抽屉内`).toBe(true);
      }
    };
    await focusTrapInside("Tab", 20);
    await focusTrapInside("Shift+Tab", 8);
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toBeHidden();
    await expectRestoredFocus(page, "run-grid-mobile-favorites-trigger");

    await openDrawer(page, "scene");
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toBeHidden();
    await expectRestoredFocus(page, "run-grid-mobile-tools");

    // 窄屏下 "/" 与 Ctrl/Cmd+F 打开搜索抽屉并聚焦搜索框
    const mobileSearchInput = page.getByPlaceholder(
      "搜索 Artist 或 Common Prompt...",
    );
    await page.keyboard.press("/");
    await expect(drawer(page)).toBeVisible();
    await expect(drawer(page)).toHaveAttribute("data-drawer-panel", "search");
    await expect(mobileSearchInput).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toBeHidden();

    await page.keyboard.press("Control+f");
    await expect(drawer(page)).toBeVisible();
    await expect(drawer(page)).toHaveAttribute("data-drawer-panel", "search");
    await expect(mobileSearchInput).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toBeHidden();
  });
});

test.describe("task 25: navigation, search, favorites jumps", () => {
  test("非连续 y_indexes 下行号跳转自动关闭抽屉、精准定位高亮并恢复焦点", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    const yIndexes = Array.from({ length: 40 }, (_, index) => index * 3 + 2);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      yIndexes,
    });
    await gotoModelDetail(page);

    const targetLine = 18;
    const targetListIndex = targetLine - 1;
    const targetYIndex = yIndexes[targetListIndex]!;

    await openDrawer(page, "tools");
    await page.getByPlaceholder("行号").fill(String(targetLine));
    await page.getByRole("button", { name: "跳转", exact: true }).click();

    await expect(drawer(page)).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toBe(`#${targetLine}`);
    const url = new URL(page.url());
    expect(url.search).toBe("");
    await waitForVisibleRowIncluding(page, targetYIndex);

    const targetRow = page.locator(
      `[data-testid="run-grid-row"][data-row-index="${targetYIndex}"]`,
    );
    await expect(targetRow).toBeVisible();
    await expect(targetRow).toHaveAttribute("data-highlighted", "true");
    await expect(targetRow).toHaveAttribute("data-highlight-state", "ready");
    await expect(
      lineNumberBadge(targetRow),
    ).toHaveText(`#${targetLine}`);
    await expectRestoredFocus(page, "run-grid-mobile-tools");
  });

  test("搜索画师串并选择结果自动关闭、定位高亮并立即继续比较", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 40,
      yPromptParts: [
        { yIndex: 7, artist: "needle-artist", commonPrompt: "warm light" },
        { yIndex: 12, artist: "other-artist", commonPrompt: "needle tag" },
      ],
    });
    await gotoModelDetail(page);

    await openDrawer(page, "search");
    const searchInput = page.getByPlaceholder("搜索 Artist 或 Common Prompt...");
    await searchInput.fill("needle");
    await expect(page.getByTestId("run-grid-search-result-item")).toHaveCount(2);

    const targetResult = page.locator(
      '[data-testid="run-grid-search-result-item"][data-line-number="8"]',
    );
    await expect(targetResult).toBeVisible();
    await targetResult.click();

    await expect(drawer(page)).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toBe("#8");
    await waitForVisibleRowIncluding(page, 7);
    const targetRow = page.locator(
      '[data-testid="run-grid-row"][data-row-index="7"]',
    );
    await expect(targetRow).toHaveAttribute("data-highlighted", "true");
    await expect(targetRow).toHaveAttribute("data-highlight-state", "ready");
    await expect(
      targetRow.getByTestId("run-grid-gallery-card"),
    ).toBeVisible();

    // 抽屉关闭后没有模态遮挡，可立即继续切换场景比较
    await page
      .locator('[data-testid="run-grid-scene-option"][data-x-index="2"]')
      .click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expect.poll(() => new URL(page.url()).searchParams.get("scene")).toBe("2");
    await expect(
      page
        .locator('[data-testid="run-grid-row"][data-row-index="7"]')
        .getByTestId("run-grid-image")
        .first(),
    ).toBeVisible();
  });

  test("收藏抽屉在未登录态严格门控并弹出登录弹窗", async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    let favoritesRequested = false;
    page.on("request", (request) => {
      if (request.url().includes("/api/viewer/style-favorites")) {
        favoritesRequested = true;
      }
    });
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 20,
    });
    await gotoModelDetail(page);

    await openDrawer(page, "favorites");
    await expect(page.getByTestId("run-grid-favorites-item")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "登录查看收藏" }),
    ).toBeVisible();
    await expect(page.getByText("登录后即可查看并快速跳转到收藏的画师串")).toBeVisible();

    await page.getByRole("button", { name: "登录查看收藏" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("button", { name: /GitHub/ })).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);
    await expect(page.getByTestId("run-grid-favorites-item")).toHaveCount(0);
    expect(favoritesRequested).toBe(false);
  });

  test("已登录态收藏抽屉显示收藏条目，点击后关闭并定位高亮且保留场景", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 30,
    });

    const favoriteStyleKey = "task25-collection:10";
    const favoriteYIndex = 10;
    const favoriteLineNumber = favoriteYIndex + 1;

    await page.route(
      `**/api/comfyui/run/${MOCK_MODEL_VIEW_RUN_DIR}/style-items`,
      async (route) => {
        await route.fulfill({
          json: [{ y_index: favoriteYIndex, style_key: favoriteStyleKey }],
        });
      },
    );
    await page.route("**/api/viewer/style-favorites", async (route) => {
      await route.fulfill({
        json: {
          favorites: [
            {
              style_key: favoriteStyleKey,
              label: "Saved Artist Snapshot",
              created_at: "2026-01-01T00:00:00.000Z",
              runs: [],
            },
          ],
        },
      });
    });
    await page.route(
      `**/api/comfyui/run/${MOCK_MODEL_VIEW_RUN_DIR}/access`,
      async (route) => {
        await route.fulfill({
          json: {
            run_dir: MOCK_MODEL_VIEW_RUN_DIR,
            release_id: MOCK_MODEL_VIEW_RELEASE_ID,
            viewer_variant: "auth_sfw",
            grant: "task25-mock-grant",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        });
      },
    );
    await page.route("**/api/private-object?*", async (route) => {
      const key = new URL(route.request().url()).searchParams.get("key") ?? "";
      if (!key.includes("/rows/")) {
        await route.continue();
        return;
      }
      const rowMatch = key.match(/\/rows\/[^/]+\/(\d+)\.json$/);
      const yIndex = rowMatch ? Number(rowMatch[1]) : 0;
      await route.fulfill({
        json: buildRowPayload({
          xColumnCount: FOUR_SCENES.length,
          yIndex: Number.isFinite(yIndex) ? yIndex : 0,
        }),
      });
    });
    await installMockAuthCookie(page);

    await gotoModelDetail(page, { suffix: "?scene=2" });
    // no-env 服务器缺少 RUN_MEDIA_GRANT_SECRET，SSR 无法提供 initialUser；
    // 通过浏览器端 Supabase client 的跨标签页通道广播已登录 session，
    // 走生产 AuthProvider 的 onAuthStateChange 路径建立登录态。
    await expect
      .poll(
        async () => {
          await broadcastMockAuthSession(page);
          return page
            .getByRole("banner")
            .getByRole("button", { name: /用户菜单|User menu/ })
            .count();
        },
        { timeout: 8_000, intervals: [200, 400] },
      )
      .toBeGreaterThan(0);
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2", {
      timeout: 10_000,
    });

    await openDrawer(page, "favorites");
    const favoriteItem = page.locator(
      `[data-testid="run-grid-favorites-item"][data-line-number="${favoriteLineNumber}"]`,
    );
    await expect(favoriteItem).toBeVisible({ timeout: 15_000 });
    await expect(favoriteItem).toContainText(`#${favoriteLineNumber}`);
    await expect(favoriteItem).toContainText("第 10 行");

    await favoriteItem.click();
    await expect(drawer(page)).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toBe(`#${favoriteLineNumber}`);
    const url = new URL(page.url());
    expect(url.searchParams.get("scene")).toBe("2");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");

    await waitForVisibleRowIncluding(page, favoriteYIndex);
    const targetRow = page.locator(
      `[data-testid="run-grid-row"][data-row-index="${favoriteYIndex}"]`,
    );
    await expect(targetRow).toHaveAttribute("data-highlighted", "true");
    await expect(targetRow).toHaveAttribute("data-highlight-state", "ready");
    await expect(
      lineNumberBadge(targetRow),
    ).toHaveText(`#${favoriteLineNumber}`);
    await expectRestoredFocus(page, "run-grid-mobile-favorites-trigger");
  });
});

test.describe("task 25: deep link restore and async row alignment", () => {
  test("?scene=2#35 深链恢复场景、未就绪时逻辑定位、就绪后按新行高精准对齐并高亮", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    const rowCount = 40;
    const targetLine = 35;
    const targetListIndex = targetLine - 1;
    const targetYIndex = targetListIndex;

    let releaseTargetManifest!: () => void;
    const targetManifestGate = new Promise<void>((resolve) => {
      releaseTargetManifest = resolve;
    });
    let markTargetRequested!: () => void;
    const targetRequested = new Promise<void>((resolve) => {
      markTargetRequested = resolve;
    });

    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount,
    });

    const releaseBase = `runs/${MOCK_MODEL_VIEW_RUN_DIR}/view/v2/${MOCK_MODEL_VIEW_RELEASE_ID}`;
    await page.route(
      new RegExp(`/${releaseBase}/rows/public/\\d+\\.json(\\?.*)?$`),
      async (route) => {
        const match = route.request().url().match(PUBLIC_ROW_URL_PATTERN);
        const yIndex = match ? Number(match[1]) : 0;
        if (yIndex === targetYIndex) {
          markTargetRequested();
          await targetManifestGate;
          await route.fulfill({
            json: buildRowPayload({
              xColumnCount: FOUR_SCENES.length,
              yIndex: targetYIndex,
              width: 1200,
              height: 600,
            }),
          });
          return;
        }
        await route.fulfill({ status: 500, body: "mock row failure" });
      },
    );

    await page.goto(
      `/zh/models/${MOCK_MODEL_VIEW_RUN_DIR}?scene=2#${targetLine}`,
    );
    await expect(runGrid(page)).toBeVisible();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");

    await targetRequested;
    const initialRowHeight = await readRowHeight(page);
    expect(initialRowHeight).toBeGreaterThan(0);

    // 目标行 manifest 未返回时：已定位到估算的逻辑虚拟槽位，未跳回顶部
    const rowsPerVirtualRow = await readRowsPerVirtualRow(page);
    const targetVirtualRow = Math.floor(targetListIndex / rowsPerVirtualRow);
    const initialScrollTop = await scrollEl(page).evaluate(
      (element) => element.scrollTop,
    );
    expect(initialScrollTop).toBeGreaterThan(initialRowHeight * 10);
    expect(
      Math.abs(initialScrollTop - targetVirtualRow * initialRowHeight),
    ).toBeLessThanOrEqual(initialRowHeight);
    const pendingRow = page.locator(
      `[data-testid="run-grid-row"][data-row-index="${targetYIndex}"]`,
    );
    await expect(pendingRow).toBeVisible();
    await expect(pendingRow).toHaveAttribute("data-highlighted", "true");
    await expect(pendingRow).toHaveAttribute("data-highlight-state", "pending");

    // 放行目标行 manifest（宽高比 1200×600 与初始 512×768 估算不同）
    releaseTargetManifest();
    await expect
      .poll(async () => Number((await runGrid(page).getAttribute("data-row-height")) ?? "0"), {
        timeout: 10_000,
      })
      .not.toBe(initialRowHeight);
    const newRowHeight = await readRowHeight(page);
    expect(newRowHeight).toBeLessThan(initialRowHeight);

    await expect
      .poll(
        async () => {
          const row = page.locator(
            `[data-testid="run-grid-row"][data-row-index="${targetYIndex}"]`,
          );
          if ((await row.count()) === 0) return null;
          return {
            highlighted: await row.getAttribute("data-highlighted"),
            state: await row.getAttribute("data-highlight-state"),
          };
        },
        { timeout: 10_000 },
      )
      .toEqual({ highlighted: "true", state: "ready" });

    const readyRow = page.locator(
      `[data-testid="run-grid-row"][data-row-index="${targetYIndex}"]`,
    );
    await expect(readyRow).toBeVisible();
    await expect(lineNumberBadge(readyRow)).toHaveText(
      `#${targetLine}`,
    );
    const image = readyRow.getByTestId("run-grid-image").first();
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.getAttribute("src"))
      .toContain(`/media/2-${targetYIndex}/thumb_webp.webp`);

    await expect
      .poll(async () => {
        const range = await getVisibleRowRange(page);
        if (!range) return false;
        return range.min !== null && range.max !== null && range.min <= targetYIndex && range.max >= targetYIndex;
      })
      .toBe(true);
    const alignedScrollTop = await scrollEl(page).evaluate(
      (element) => element.scrollTop,
    );
    const alignedMetrics = await scrollEl(page).evaluate((element) => ({
      maxScroll: Math.max(0, element.scrollHeight - element.clientHeight),
    }));
    const expectedAlignedTop = Math.min(
      targetVirtualRow * newRowHeight,
      alignedMetrics.maxScroll,
    );
    expect(
      Math.abs(alignedScrollTop - expectedAlignedTop),
      `二次对齐 scrollTop=${alignedScrollTop}, 目标=${expectedAlignedTop}`,
    ).toBeLessThanOrEqual(16);
    await expect(page).toHaveURL(
      new RegExp(`\\?scene=2#${targetLine}$`),
    );
  });

  test("?x=1#20 兼容格式与纯 #25 深链恢复", async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 60,
    });

    await gotoModelDetail(page, { suffix: "?x=1#20" });
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await waitForVisibleRowIncluding(page, 19);
    const legacyRow = page.locator(
      '[data-testid="run-grid-row"][data-row-index="19"]',
    );
    await expect(legacyRow).toHaveAttribute("data-highlighted", "true");
    await expect(legacyRow).toHaveAttribute("data-highlight-state", "ready");
    await expect(page).toHaveURL(new RegExp(`\\?x=1#20$`));

    await gotoModelDetail(page, { suffix: "#25" });
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");
    await waitForVisibleRowIncluding(page, 24);
    const plainRow = page.locator(
      '[data-testid="run-grid-row"][data-row-index="24"]',
    );
    await expect(plainRow).toHaveAttribute("data-highlighted", "true");
    await expect(plainRow).toHaveAttribute("data-highlight-state", "ready");
    await expect(page).toHaveURL(new RegExp(`#25$`));
  });
});

test.describe("task 25: scene, rotation and view mode anchor retention", () => {
  test("切换 X 轴场景（顶部场景条与移动抽屉）更新 URL ?scene= 且保留 hash 与当前行", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 60,
    });
    await gotoModelDetail(page);

    const targetLine = 26;
    const targetYIndex = targetLine - 1;
    await openDrawer(page, "tools");
    await page.getByPlaceholder("行号").fill(String(targetLine));
    await page.getByRole("button", { name: "跳转", exact: true }).click();
    await expect(drawer(page)).toBeHidden();
    await waitForVisibleRowIncluding(page, targetYIndex);

    const beforeSceneSwitch = await scrollEl(page).evaluate(
      (element) => element.scrollTop,
    );

    await page
      .locator('[data-testid="run-grid-scene-option"][data-x-index="1"]')
      .click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    let url = new URL(page.url());
    expect(url.searchParams.get("scene")).toBe("1");
    expect(url.hash).toBe(`#${targetLine}`);
    const afterTopSceneSwitch = await scrollEl(page).evaluate(
      (element) => element.scrollTop,
    );
    const rowHeight = await readRowHeight(page);
    expect(Math.abs(afterTopSceneSwitch - beforeSceneSwitch)).toBeLessThanOrEqual(
      4,
    );
    await waitForVisibleRowIncluding(page, targetYIndex);

    await openDrawer(page, "scene");
    await page
      .locator('[data-testid="mobile-drawer-scene-item"][data-x-index="2"]')
      .click();
    await expect(drawer(page)).toBeHidden();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    url = new URL(page.url());
    expect(url.searchParams.get("scene")).toBe("2");
    expect(url.hash).toBe(`#${targetLine}`);
    const afterDrawerSceneSwitch = await scrollEl(page).evaluate(
      (element) => element.scrollTop,
    );
    expect(
      Math.abs(afterDrawerSceneSwitch - afterTopSceneSwitch),
    ).toBeLessThanOrEqual(Math.max(rowHeight, 48));
    await waitForVisibleRowIncluding(page, targetYIndex);
    await expectRestoredFocus(page, "run-grid-mobile-tools");
  });

  test("横竖屏旋转保留当前画师行与场景，切宽屏自动收起移动抽屉", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 80,
    });
    await gotoModelDetail(page, { suffix: "?scene=1#31" });
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
    await waitForVisibleRowIncluding(page, 30);

    await openDrawer(page, "scene");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect(drawer(page)).toHaveCount(0);
    await expect(page.getByTestId("run-grid-mobile-bar")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /打开网格工具|Open Grid Tools/ }),
    ).toBeVisible();
    await expect
      .poll(
        async () => {
          const range = await getVisibleRowRange(page);
          if (!range || range.min === null || range.max === null) return null;
          return range.min - 2 <= 30 && range.max + 2 >= 30;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    await assertNoPageHorizontalOverflow(page);

    await page.setViewportSize(MOBILE_VIEWPORT);
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect(drawer(page)).toHaveCount(0);
    await waitForVisibleRowIncluding(page, 30);
    await assertNoPageHorizontalOverflow(page);
  });

  test("深链目标行尚未就绪时旋转屏幕仍保留目标行与高亮状态", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    const targetLine = 31;
    const targetListIndex = targetLine - 1;
    const targetYIndex = targetListIndex;

    let releaseTargetManifest!: () => void;
    const targetManifestGate = new Promise<void>((resolve) => {
      releaseTargetManifest = resolve;
    });
    let markTargetRequested!: () => void;
    const targetRequested = new Promise<void>((resolve) => {
      markTargetRequested = resolve;
    });

    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 80,
    });
    const releaseBase = `runs/${MOCK_MODEL_VIEW_RUN_DIR}/view/v2/${MOCK_MODEL_VIEW_RELEASE_ID}`;
    await page.route(
      new RegExp(`/${releaseBase}/rows/public/\\d+\\.json(\\?.*)?$`),
      async (route) => {
        const match = route.request().url().match(PUBLIC_ROW_URL_PATTERN);
        const yIndex = match ? Number(match[1]) : 0;
        if (yIndex === targetYIndex) {
          markTargetRequested();
          await targetManifestGate;
          await route.fulfill({
            json: buildRowPayload({
              xColumnCount: FOUR_SCENES.length,
              yIndex: targetYIndex,
              width: 1200,
              height: 600,
            }),
          });
          return;
        }
        await route.fulfill({ status: 500, body: "mock row failure" });
      },
    );

    await page.goto(
      `/zh/models/${MOCK_MODEL_VIEW_RUN_DIR}?scene=1#${targetLine}`,
    );
    await expect(runGrid(page)).toBeVisible();
    await targetRequested;
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");

    const pendingRow = page.locator(
      `[data-testid="run-grid-row"][data-row-index="${targetYIndex}"]`,
    );
    await expect(pendingRow).toBeVisible();
    await expect(pendingRow).toHaveAttribute("data-highlight-state", "pending");

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect
      .poll(
        async () => {
          const range = await getVisibleRowRange(page);
          if (!range || range.min === null || range.max === null) return false;
          return range.min - 2 <= targetYIndex && range.max + 2 >= targetYIndex;
        },
        { timeout: 10_000 },
      )
      .toBe(true);

    releaseTargetManifest();
    await expect
      .poll(async () => {
        const row = page.locator(
          `[data-testid="run-grid-row"][data-row-index="${targetYIndex}"]`,
        );
        if ((await row.count()) === 0) return null;
        return {
          highlighted: await row.getAttribute("data-highlighted"),
          state: await row.getAttribute("data-highlight-state"),
        };
      })
      .toEqual({ highlighted: "true", state: "ready" });
    await expect
      .poll(
        async () => {
          const range = await getVisibleRowRange(page);
          if (!range || range.min === null || range.max === null) return false;
          return range.min - 2 <= targetYIndex && range.max + 2 >= targetYIndex;
        },
        { timeout: 10_000 },
      )
      .toBe(true);

    await page.setViewportSize(MOBILE_VIEWPORT);
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await waitForVisibleRowIncluding(page, targetYIndex);
    await expect(
      page.locator(
        `[data-testid="run-grid-row"][data-row-index="${targetYIndex}"]`,
      ),
    ).toHaveAttribute("data-highlight-state", "ready");
  });

  test("画廊 ↔ 紧凑矩阵手动切换保留当前画师行、场景与浏览位置", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 60,
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    const anchorYIndex = 24;
    await scrollToVirtualRowForYIndex(page, anchorYIndex, 0.5);
    await waitForVisibleRowIncluding(page, anchorYIndex);

    await page
      .locator('[data-testid="run-grid-scene-option"][data-x-index="1"]')
      .click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect.poll(() => new URL(page.url()).searchParams.get("scene")).toBe("1");

    const viewToggle = page.getByTestId("run-grid-mobile-view-toggle");
    await viewToggle.click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await waitForVisibleRowIncluding(page, anchorYIndex);
    expect(
      await scrollEl(page).evaluate((element) => element.scrollTop),
    ).toBeGreaterThan(0);
    expect(new URL(page.url()).searchParams.get("scene")).toBe("1");
    await assertNoPageHorizontalOverflow(page);

    await viewToggle.click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await waitForVisibleRowIncluding(page, anchorYIndex);
    expect(
      await scrollEl(page).evaluate((element) => element.scrollTop),
    ).toBeGreaterThan(0);
    expect(new URL(page.url()).searchParams.get("scene")).toBe("1");
    await assertNoPageHorizontalOverflow(page);
  });
});

test.describe("task 25: responsive matrix, zoom and desktop regression", () => {
  test("中英文 × 八视口均无整页横向溢出，窄屏固定操作栏与抽屉可达、宽屏保留桌面工具面板", async ({
    page,
  }) => {
    test.slow();
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 20,
    });

    const viewports = [
      { width: 320, height: 568, narrow: true },
      { width: 360, height: 800, narrow: true },
      { width: 390, height: 844, narrow: true },
      { width: 430, height: 932, narrow: true },
      { width: 844, height: 390, narrow: false },
      { width: 768, height: 1024, narrow: false },
      { width: 1024, height: 768, narrow: false },
      { width: 1440, height: 900, narrow: false },
    ];

    for (const locale of ["zh", "en"] as const) {
      for (const viewport of viewports) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });
        await gotoModelDetail(page, { locale });
        await expect(runGrid(page)).toHaveAttribute(
          "data-width-bucket",
          viewport.narrow ? "narrow" : "wide",
        );
        await expect(runGrid(page)).toHaveAttribute(
          "data-view-mode",
          viewport.narrow ? "gallery" : "matrix",
        );
        await assertNoPageHorizontalOverflow(page);

        if (viewport.narrow) {
          await expect(page.getByTestId("run-grid-mobile-bar")).toBeVisible();
          for (const testId of Object.values(DRAWER_TRIGGER_TEST_IDS)) {
            await expect(page.getByTestId(testId)).toBeVisible();
          }
          await page.getByTestId("run-grid-mobile-search-trigger").click();
          await expect(drawer(page)).toBeVisible();
          await expect(drawer(page)).toHaveAttribute(
            "data-drawer-panel",
            "search",
          );
          await page.keyboard.press("Escape");
          await expect(drawer(page)).toBeHidden();
        } else {
          await expect(page.getByTestId("run-grid-mobile-bar")).toHaveCount(0);
          await expect(drawer(page)).toHaveCount(0);
          await expect(
            page.getByRole("button", {
              name: /打开网格工具|Open Grid Tools/,
            }),
          ).toBeVisible();
        }
      }
    }

    // 桌面端回归：宽屏打开工具面板保持 384px 推挤，移动端抽屉不出现
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoModelDetail(page, { locale: "zh" });
    await page
      .getByRole("button", { name: /打开网格工具|Open Grid Tools/ })
      .click();
    await expect(
      page.getByRole("button", { name: /收起工具面板|Collapse Tool Panel/ }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        runGrid(page).evaluate((element) => {
          const children = Array.from(element.children);
          const panel = children[children.length - 1];
          return panel ? Math.round(panel.getBoundingClientRect().width) : 0;
        }),
      )
      .toBe(384);
    await expect(drawer(page)).toHaveCount(0);
    await expect(page.getByTestId("run-grid-mobile-bar")).toHaveCount(0);
    await assertNoPageHorizontalOverflow(page);
  });

  test("390×844 下 150% 字体缩放下主操作栏与抽屉仍可用且无整页横向溢出", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 30,
    });
    await gotoModelDetail(page);

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "24px";
    });

    await expect(page.getByTestId("run-grid-mobile-bar")).toBeVisible();
    for (const trigger of Object.values(DRAWER_TRIGGER_TEST_IDS)) {
      await expectWithinViewport(
        page.getByTestId(trigger),
        `缩放后主操作 ${trigger}`,
        MOBILE_VIEWPORT,
      );
    }
    await assertNoPageHorizontalOverflow(page);

    await page.getByTestId("run-grid-mobile-search-trigger").click();
    await expect(drawer(page)).toBeVisible();
    await expect(page.getByTestId("mobile-tools-drawer-close")).toBeVisible();
    await expectWithinViewport(
      drawer(page),
      "缩放后抽屉",
      MOBILE_VIEWPORT,
    );
    await assertNoPageHorizontalOverflow(page);

    await page.getByTestId("mobile-drawer-tab-tools").click();
    await page.getByPlaceholder("行号").fill("3");
    await page.getByRole("button", { name: "跳转", exact: true }).click();
    await expect(drawer(page)).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toBe("#3");
    await waitForVisibleRowIncluding(page, 2);
    await expect(
      page.locator('[data-testid="run-grid-row"][data-row-index="2"]'),
    ).toHaveAttribute("data-highlighted", "true");
    await assertNoPageHorizontalOverflow(page);
  });
});

test.describe("task 25: review regression coverage", () => {
  test("单列滚动后打开抽屉切换列显隐，关闭抽屉后继续滚动仍正常持久化锚点", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 60,
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    const storageKey = `sd-style-lab:model-grid-anchor:${MOCK_MODEL_VIEW_RUN_DIR}`;
    const readStoredYIndex = () =>
      page.evaluate((key) => {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { yIndex?: unknown };
        return typeof parsed.yIndex === "number" ? parsed.yIndex : null;
      }, storageKey);

    const initialYIndex = 24;
    await scrollToVirtualRowForYIndex(page, initialYIndex, 0.5);
    await waitForVisibleRowIncluding(page, initialYIndex);
    await expect.poll(readStoredYIndex).toBe(initialYIndex);

    await openDrawer(page, "tools");
    const columnsSection = page.getByTestId("mobile-drawer-columns-section");
    await columnsSection.locator('[data-slot="collapsible-trigger"]').click();
    const hiddenTargetColumn = columnsSection.getByRole("checkbox").nth(3);
    await expect(hiddenTargetColumn).toBeChecked();
    await hiddenTargetColumn.click();
    await expect(hiddenTargetColumn).not.toBeChecked();
    await waitForAnimationFrames(page, 2);

    await page.getByTestId("mobile-tools-drawer-close").click();
    await expect(drawer(page)).toBeHidden();
    await expectRestoredFocus(page, "run-grid-mobile-tools");

    const nextYIndex = 42;
    await scrollToVirtualRowForYIndex(page, nextYIndex, 0.5);
    await waitForVisibleRowIncluding(page, nextYIndex);
    await expect
      .poll(readStoredYIndex, { timeout: 10_000 })
      .toBe(nextYIndex);
  });

  test("搜索框按 Enter 选择首个匹配结果，自动关闭抽屉并定位高亮目标行", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 30,
      yPromptParts: [
        { yIndex: 4, artist: "enter-artist", commonPrompt: "cool light" },
        { yIndex: 18, artist: "other-artist", commonPrompt: "enter tag" },
      ],
    });
    await gotoModelDetail(page);

    await openDrawer(page, "search");
    const searchInput = page.getByPlaceholder("搜索 Artist 或 Common Prompt...");
    await searchInput.fill("enter-artist");
    await expect(page.getByTestId("run-grid-search-result-item")).toHaveCount(1);
    await expect(searchInput).toBeFocused();

    await page.keyboard.press("Enter");

    await expect(drawer(page)).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toBe("#5");
    await waitForVisibleRowIncluding(page, 4);
    const targetRow = page.locator(
      '[data-testid="run-grid-row"][data-row-index="4"]',
    );
    await expect(targetRow).toHaveAttribute("data-highlighted", "true");
    await expect(targetRow).toHaveAttribute("data-highlight-state", "ready");
    await expectRestoredFocus(page, "run-grid-mobile-search-trigger");
  });

  test("popstate 回到无 ?scene= 的 URL 时场景恢复为默认场景 0", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installModelViewMock(page, {
      ...SCENE_MOCK_OPTIONS,
      rowCount: 40,
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");

    await page.evaluate(() => {
      // 清除初始条目的 App Router history state 并构造同文档历史项，
      // 让 goBack 只触发组件自身的 popstate 监听。
      window.history.replaceState(null, "", window.location.href);
      window.history.pushState(
        null,
        "",
        `${window.location.pathname}?scene=2`,
      );
    });
    await page
      .locator('[data-testid="run-grid-scene-option"][data-x-index="2"]')
      .click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    expect(new URL(page.url()).searchParams.get("scene")).toBe("2");

    await page.goBack();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");
    expect(new URL(page.url()).searchParams.get("scene")).toBeNull();
  });
});
