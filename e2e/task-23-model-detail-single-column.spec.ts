import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  DISPLAY_VARIANT_URL_PATTERN,
  installModelViewMock,
  MOCK_MODEL_VIEW_RUN_DIR,
  PUBLIC_ROW_URL_PATTERN,
} from "./model-view-test-helpers";

const VIEW_PREF_STORAGE_KEY = "sd-style-lab:model-detail-view:v1";

const FOUR_SCENES = [
  { type: "normal", description: { zh: "暖阳街景", en: "Warm Street" } },
  { type: "normal", description: { zh: "霓虹夜巷", en: "Neon Alley" } },
  { type: "normal", description: { zh: "晨雾森林", en: "Misty Forest" } },
  { type: "normal", description: { zh: "雪原极光", en: "Snow Aurora" } },
];

const EIGHT_SCENES = [
  ...FOUR_SCENES,
  { type: "normal", description: { zh: "海岸礁石", en: "Coastal Reef" } },
  { type: "normal", description: { zh: "旧城书店", en: "Old Town Bookstore" } },
  { type: "normal", description: { zh: "雨夜电车", en: "Rainy Night Tram" } },
  { type: "normal", description: { zh: "山顶星空", en: "Summit Stars" } },
];

const SCENE_FILLS = [
  "#7c8799",
  "#c2573f",
  "#3f8f6b",
  "#5b5fc7",
  "#b9913d",
  "#8a4f7d",
  "#3d8ea6",
  "#4f6b3a",
];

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
  const label = `${variant}-${xIndex}-${yIndex}`;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"',
    ' viewBox="0 0 320 480">',
    `<rect width="320" height="480" fill="${fill}"/>`,
    `<text x="20" y="64" font-size="28" fill="#ffffff">${label}</text>`,
    "</svg>",
  ].join("");
}

const DEFAULT_MOCK_OPTIONS = {
  xColumns: FOUR_SCENES,
  buildImageBody: buildSceneSvg,
};

const DEFAULT_MOCK_ROW_COUNT = 80;
const DEFAULT_MOCK_Y_INDEXES = Array.from(
  { length: DEFAULT_MOCK_ROW_COUNT },
  (_, index) => index,
);

async function gotoModelDetail(page: Page, locale: "zh" | "en" = "zh") {
  await page.goto(`/${locale}/models/${MOCK_MODEL_VIEW_RUN_DIR}`);
  await expect(page.getByTestId("run-grid")).toBeVisible();
}

function runGrid(page: Page) {
  return page.getByTestId("run-grid");
}

function trackRuntimeErrors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const hydrationErrors: string[] = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error") {
      consoleErrors.push(text);
    }
    if (/hydration|did not match|mismatch/i.test(text)) {
      hydrationErrors.push(text);
    }
  });
  return {
    expectClean: () => {
      expect(pageErrors, `出现 pageerror: ${pageErrors.join("\n")}`).toEqual([]);
      expect(consoleErrors, `出现 console error: ${consoleErrors.join("\n")}`).toEqual(
        [],
      );
      expect(
        hydrationErrors,
        `出现 hydration mismatch: ${hydrationErrors.join("\n")}`,
      ).toEqual([]);
    },
  };
}

async function readGridRowHeight(page: Page) {
  const grid = runGrid(page);
  await expect
    .poll(
      async () => Number((await grid.getAttribute("data-row-height")) ?? "0"),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
  return Number((await grid.getAttribute("data-row-height")) ?? "0");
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
  const rowHeight = await readGridRowHeight(page);
  const rowsPerVirtualRow = await readRowsPerVirtualRow(page);
  const virtualRow = Math.floor(yIndex / rowsPerVirtualRow);
  await page.getByTestId("run-grid-scroll").evaluate(
    (element, top) => {
      element.scrollTop = top;
    },
    rowHeight * virtualRow + rowHeight * offsetRatio,
  );
}

function galleryOrSingleCard(row: Locator) {
  return row.locator(
    '[data-testid="run-grid-gallery-card"], [data-testid="single-column-artist-card"]',
  );
}

function lineNumberBadge(row: Locator) {
  return row.locator(
    '[data-testid="run-grid-gallery-line-number"], [data-testid="single-column-line-number"]',
  );
}

async function waitForAnimationFrames(page: Page, frames = 3) {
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

async function waitForRowMounted(page: Page, targetRowIndex: number) {
  const rowSelector = `[data-testid="run-grid-row"][data-row-index="${targetRowIndex}"]`;
  await expect
    .poll(() => page.locator(rowSelector).count(), { timeout: 10_000 })
    .toBeGreaterThan(0);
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
  await waitForAnimationFrames(page, 3);
}

async function expectLineNumbersFollowListOrder(
  page: Page,
  yIndexes: readonly number[],
) {
  const mismatches = await page.evaluate((orderedYIndexes) => {
    const rows = Array.from(
      document.querySelectorAll('[data-testid="run-grid-row"]'),
    );
    const results: Array<{
      rowIndex: number;
      text: string | null;
      expected: string | null;
    }> = [];
    for (const row of rows) {
      const card = row.querySelector(
        '[data-testid="run-grid-gallery-card"], [data-testid="single-column-artist-card"]',
      );
      if (!card) continue;
      const rowIndex = Number(row.getAttribute("data-row-index"));
      const listPosition = orderedYIndexes.indexOf(rowIndex);
      const lineNumber = card.querySelector(
        '[data-testid="run-grid-gallery-line-number"], [data-testid="single-column-line-number"]',
      );
      const text = lineNumber?.textContent?.trim() ?? null;
      const expected = listPosition >= 0 ? `#${listPosition + 1}` : null;
      if (expected === null || text !== expected) {
        results.push({ rowIndex, text, expected });
      }
    }
    return results;
  }, [...yIndexes]);
  expect(mismatches).toEqual([]);
}

type SurfaceMetrics = {
  viewportWidth: number;
  documentScrollWidth: number;
  main: {
    left: number;
    right: number;
    scrollWidth: number;
    clientWidth: number;
  } | null;
  grid: {
    left: number;
    right: number;
    scrollWidth: number;
    clientWidth: number;
  } | null;
  scroll: { left: number; right: number } | null;
};

async function assertNoPageHorizontalOverflow(page: Page) {
  const metrics: SurfaceMetrics = await page.evaluate(() => {
    const rectOf = (element: Element | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    };
    const main = document.querySelector("main");
    const grid = document.querySelector('[data-testid="run-grid"]');
    const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
    const mainRect = rectOf(main);
    const gridRect = rectOf(grid);
    return {
      viewportWidth: window.innerWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      main:
        main && mainRect
          ? {
              ...mainRect,
              scrollWidth: main.scrollWidth,
              clientWidth: main.clientWidth,
            }
          : null,
      grid:
        grid && gridRect
          ? {
              ...gridRect,
              scrollWidth: grid.scrollWidth,
              clientWidth: grid.clientWidth,
            }
          : null,
      scroll: rectOf(scroll),
    };
  });

  expect(
    metrics.documentScrollWidth,
    `document 横向溢出: ${JSON.stringify(metrics)}`,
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
    expect(entry.left, `${label} 左侧越界: ${JSON.stringify(metrics)}`).toBeGreaterThanOrEqual(-1);
    expect(entry.right, `${label} 右侧越界: ${JSON.stringify(metrics)}`).toBeLessThanOrEqual(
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

type CardImageState = {
  rowIndex: number;
  src: string | null;
  xIndex: number | null;
  yIndex: number | null;
};

async function collectCardImageStates(page: Page): Promise<CardImageState[]> {
  return page.evaluate(() => {
    const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
    const scrollRect = scroll?.getBoundingClientRect() ?? null;
    const rows = Array.from(
      document.querySelectorAll('[data-testid="run-grid-row"]'),
    );
    const states: Array<{
      rowIndex: number;
      src: string | null;
      xIndex: number | null;
      yIndex: number | null;
    }> = [];
    for (const row of rows) {
      const rowIndex = Number(row.getAttribute("data-row-index"));
      const cards = Array.from(
        row.querySelectorAll(
          '[data-testid="run-grid-gallery-card"], [data-testid="single-column-artist-card"]',
        ),
      );
      for (const card of cards) {
        if (scrollRect) {
          const cardRect = card.getBoundingClientRect();
          if (
            cardRect.bottom <= scrollRect.top + 1 ||
            cardRect.top >= scrollRect.bottom - 1
          ) {
            continue;
          }
        }
        const image = card.querySelector('[data-testid="run-grid-image"]');
        const src = image?.getAttribute("src") ?? null;
        const match = src?.match(
          /\/media\/(\d+)-(\d+)\/(?:thumb|display)_(?:webp|avif)\.(?:webp|avif)/,
        );
        states.push({
          rowIndex,
          src,
          xIndex: match ? Number(match[1]) : null,
          yIndex: match ? Number(match[2]) : null,
        });
      }
    }
    return states;
  });
}

async function expectAllCardsOnScene(
  page: Page,
  xIndex: number,
  minCards = 1,
) {
  await expect
    .poll(
      async () => {
        const cards = await collectCardImageStates(page);
        const allMatch =
          cards.length >= minCards &&
          cards.every(
            (card) =>
              card.xIndex === xIndex &&
              card.yIndex === card.rowIndex &&
              card.src !== null &&
              card.src.includes(
                `/media/${xIndex}-${card.rowIndex}/thumb_webp.webp`,
              ),
          );
        return {
          ok: allMatch,
          count: cards.length,
          cards,
        };
      },
      { timeout: 10_000, message: `所有卡片应同步显示场景 ${xIndex}` },
    )
    .toMatchObject({ ok: true });
}

async function waitForRowRendered(page: Page, targetRowIndex: number) {
  const scrollEl = page.getByTestId("run-grid-scroll");
  const rowSelector = `[data-testid="run-grid-row"][data-row-index="${targetRowIndex}"]`;
  await expect
    .poll(
      async () => {
        const count = await page.locator(rowSelector).count();
        if (count > 0) return count;
        await scrollEl.evaluate((element) => {
          element.scrollTop += Math.max(
            120,
            Math.floor(element.clientHeight * 0.8),
          );
        });
        return count;
      },
      { timeout: 10_000, intervals: [100, 150, 200] },
    )
    .toBeGreaterThan(0);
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
    };
  });
}

async function assertCardsHaveNoHorizontalOverflow(page: Page) {
  const offenders = await page.evaluate(() => {
    const cards = Array.from(
      document.querySelectorAll(
        '[data-testid="run-grid-gallery-card"], [data-testid="single-column-artist-card"]',
      ),
    );
    const results: Array<{
      tag: string;
      testId: string | null;
      scrollWidth: number;
      clientWidth: number;
    }> = [];
    for (const card of cards) {
      const nodes = [card, ...Array.from(card.querySelectorAll("*"))];
      for (const node of nodes) {
        const element = node as HTMLElement;
        if (element.scrollWidth > element.clientWidth + 1) {
          results.push({
            tag: element.tagName,
            testId: element.getAttribute("data-testid"),
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
          });
        }
      }
    }
    return results;
  });
  expect(offenders, `卡片内出现横向溢出: ${JSON.stringify(offenders)}`).toEqual(
    [],
  );
}

async function expectMinTouchTarget(locator: Locator, label: string) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.width, `${label} 宽度不足 44px`).toBeGreaterThanOrEqual(43.5);
  expect(box!.height, `${label} 高度不足 44px`).toBeGreaterThanOrEqual(43.5);
}

async function focusByTab(page: Page, selector: string) {
  const isFocused = () =>
    page.evaluate((targetSelector) => {
      const active = document.activeElement;
      return !!active && active.matches(targetSelector);
    }, selector);

  if (await isFocused()) return;

  // 将顺序焦点起点重置到 <main> 开头，确保只向前 Tab 即可遍历全部模型详情控件。
  await page.evaluate(() => {
    const main = document.querySelector("main");
    if (main instanceof HTMLElement) {
      main.setAttribute("tabindex", "-1");
      main.focus({ preventScroll: true });
      main.removeAttribute("tabindex");
    } else {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    }
  });

  for (let index = 0; index < 120; index += 1) {
    await page.keyboard.press("Tab");
    if (await isFocused()) return;
  }
  throw new Error(`无法通过 Tab 聚焦到 ${selector}`);
}

async function expectActiveHasFocusVisible(page: Page) {
  const result = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) {
      return { ok: false, reason: "no-active-element" };
    }
    const matchesFocusVisible = active.matches(":focus-visible");
    const style = window.getComputedStyle(active);
    const hasVisibleFocusStyle =
      (style.outlineStyle !== "none" &&
        Number.parseFloat(style.outlineWidth) > 0) ||
      (style.boxShadow.trim().length > 0 && style.boxShadow !== "none");
    return {
      ok: matchesFocusVisible || hasVisibleFocusStyle,
      matchesFocusVisible,
      hasVisibleFocusStyle,
      testId: active.getAttribute("data-testid"),
    };
  });
  expect(result, `聚焦元素没有 focus-visible 样式: ${JSON.stringify(result)}`).toMatchObject(
    { ok: true },
  );
}

test.describe("task 23: model detail single-column view", () => {
  test("720–767px 视口保持窄屏双列画廊，768px 平板切换宽屏矩阵", async ({
    page,
  }) => {
    await installModelViewMock(page, DEFAULT_MOCK_OPTIONS);
    await page.setViewportSize({ width: 740, height: 800 });
    await gotoModelDetail(page);

    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(page.getByTestId("run-grid-gallery-card").first()).toBeVisible();
    await expect(page.getByTestId("run-grid-mobile-bar")).toBeVisible();
    await expect(page.getByTestId("model-detail-info-trigger")).toBeVisible();
    await expect(page.getByTestId("run-grid-view-matrix")).toHaveCount(0);

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(page.getByTestId("run-grid-mobile-bar")).toHaveCount(0);
    await expect(page.getByTestId("model-detail-info-trigger")).toHaveCount(0);
    await expect(page.getByTestId("run-grid-corner")).toBeVisible();

    await page.setViewportSize({ width: 740, height: 800 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(page.getByTestId("run-grid-mobile-bar")).toBeVisible();
  });

  test("容器宽度响应：窄视口默认双列画廊，宽视口默认矩阵，容器宽度变化不依赖 UA", async ({
    page,
  }) => {
    test.slow();

    await installModelViewMock(page, DEFAULT_MOCK_OPTIONS);
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
    await expect(page.getByTestId("run-grid-gallery-card").first()).toBeVisible();
    await assertNoPageHorizontalOverflow(page);

    for (const viewport of [
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await gotoModelDetail(page);
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");

    const userAgentBefore = await page.evaluate(() => navigator.userAgent);

    await page.evaluate(() => {
      const main = document.querySelector("main");
      if (main instanceof HTMLElement) {
        main.style.width = "420px";
      }
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
    await expect(page.getByTestId("run-grid-gallery-card").first()).toBeVisible();
    await assertNoPageHorizontalOverflow(page);

    const userAgentDuringNarrow = await page.evaluate(() => navigator.userAgent);
    expect(userAgentDuringNarrow).toBe(userAgentBefore);

    await page.evaluate(() => {
      const main = document.querySelector("main");
      if (main instanceof HTMLElement) {
        main.style.width = "";
      }
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");
  });

  test("视口切换时未手动覆盖的默认布局随之切换", async ({ page }) => {
    await installModelViewMock(page, DEFAULT_MOCK_OPTIONS);
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery", {
      timeout: 5_000,
    });
    await expect(page.getByTestId("run-grid-gallery-card").first()).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix", {
      timeout: 5_000,
    });
  });

  test("手动切换视图并分别记忆窄/宽容器偏好，且无服务端偏好写请求", async ({ page }) => {
    await installModelViewMock(page, DEFAULT_MOCK_OPTIONS);
    const preferenceWrites: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "GET" || request.method() === "HEAD") return;
      const url = request.url();
      if (url.includes("/api/viewer/") || /preference/i.test(url)) {
        preferenceWrites.push(`${request.method()} ${url}`);
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");

    const narrowViewToggle = page.getByTestId("run-grid-mobile-view-toggle");
    await expect(narrowViewToggle).toBeVisible();
    await expect(narrowViewToggle).toHaveAttribute(
      "data-active-view-mode",
      "gallery",
    );
    await expect(narrowViewToggle).toHaveAttribute(
      "aria-label",
      "切换到矩阵视图",
    );

    await narrowViewToggle.click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(narrowViewToggle).toHaveAttribute(
      "data-active-view-mode",
      "matrix",
    );
    await expect(narrowViewToggle).toHaveAttribute(
      "aria-label",
      "切换到画廊视图",
    );

    const storedAfterNarrowChoice = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      VIEW_PREF_STORAGE_KEY,
    );
    expect(storedAfterNarrowChoice).not.toBeNull();
    expect(JSON.parse(storedAfterNarrowChoice!)).toMatchObject({
      narrow: "matrix",
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");

    const wideSingleButton = page.getByTestId("run-grid-view-single");
    const wideMatrixButton = page.getByTestId("run-grid-view-matrix");
    await expect(wideSingleButton).toBeVisible();
    await expect(wideMatrixButton).toBeVisible();
    await wideSingleButton.click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "single");
    await expect(wideSingleButton).toHaveAttribute("aria-pressed", "true");

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "single");

    await page.reload();
    await expect(runGrid(page)).toBeVisible();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "single");

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");

    expect(preferenceWrites, `出现服务端偏好写请求: ${preferenceWrites.join(", ")}`).toEqual(
      [],
    );
  });

  test("单列卡片显示 1-based 行号、宽大可辨认图片，并按需加载 row 与 display", async ({
    page,
  }) => {
    const runtimeErrors = trackRuntimeErrors(page);
    const requestedRows = new Set<number>();
    let displayRequestCount = 0;
    page.on("request", (request) => {
      const url = request.url();
      const rowMatch = url.match(PUBLIC_ROW_URL_PATTERN);
      if (rowMatch) {
        const yIndex = Number(rowMatch[1]);
        if (Number.isFinite(yIndex)) requestedRows.add(yIndex);
      }
      if (DISPLAY_VARIANT_URL_PATTERN.test(url)) {
        displayRequestCount += 1;
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, DEFAULT_MOCK_OPTIONS);
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    await expect(page.getByTestId("run-grid-gallery-card").first()).toBeVisible();
    const firstRow = page.locator(
      '[data-testid="run-grid-row"][data-row-index="0"]',
    );
    await expect(
      lineNumberBadge(firstRow).first(),
    ).toHaveText("#1");
    await expect(
      lineNumberBadge(
        page.locator('[data-testid="run-grid-row"][data-row-index="1"]'),
      ).first(),
    ).toHaveText("#2");

    await expectLineNumbersFollowListOrder(page, DEFAULT_MOCK_Y_INDEXES);

    const firstCard = galleryOrSingleCard(firstRow).first();
    const firstImage = firstCard.getByTestId("run-grid-image");
    await expect(firstImage).toHaveAttribute(
      "src",
      /\/media\/0-0\/thumb_webp\.webp/,
    );
    await expect(firstImage).toHaveClass(/opacity-100/, { timeout: 10_000 });

    const cardContentWidth = await firstCard.evaluate((element) => {
      const style = window.getComputedStyle(element);
      return (
        element.getBoundingClientRect().width -
        Number.parseFloat(style.paddingLeft || "0") -
        Number.parseFloat(style.paddingRight || "0")
      );
    });
    const imageBox = await firstImage.boundingBox();
    expect(imageBox).not.toBeNull();
    // 390px 双列画廊单卡约 189px，图片贴合卡片宽度消除黑边。
    expect(imageBox!.width).toBeGreaterThanOrEqual(170);
    expect(imageBox!.width).toBeGreaterThanOrEqual(cardContentWidth * 0.9);

    await expect
      .poll(() => requestedRows.size, { timeout: 10_000 })
      .toBeGreaterThan(0);
    const initialRequestedRows = requestedRows.size;
    expect(displayRequestCount).toBe(0);

    const scrollEl = page.getByTestId("run-grid-scroll");
    await scrollEl.evaluate((element) => {
      element.scrollTop = element.scrollTop + element.clientHeight * 4;
    });
    await expect
      .poll(() => requestedRows.size, { timeout: 10_000 })
      .toBeGreaterThan(initialRequestedRows);
    expect(displayRequestCount).toBe(0);

    const visibleRowIndex = await page.evaluate(() => {
      const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
      if (!scroll) return null;
      const scrollRect = scroll.getBoundingClientRect();
      const rows = Array.from(
        document.querySelectorAll('[data-testid="run-grid-row"]'),
      );
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        if (rect.bottom > scrollRect.top + 2 && rect.top < scrollRect.bottom - 2) {
          return Number(row.getAttribute("data-row-index"));
        }
      }
      return null;
    });
    expect(visibleRowIndex).not.toBeNull();

    const targetCard = galleryOrSingleCard(
      page.locator(
        `[data-testid="run-grid-row"][data-row-index="${visibleRowIndex}"]`,
      ),
    ).first();
    const targetImage = targetCard.getByTestId("run-grid-image");
    await expect(targetImage).toBeVisible({ timeout: 10_000 });
    await expect(targetImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
    expect(displayRequestCount).toBe(0);

    await targetImage.click();
    await expect(page.getByTestId("cell-dialog")).toBeVisible();
    await expect
      .poll(() => displayRequestCount, { timeout: 10_000 })
      .toBeGreaterThan(0);
    runtimeErrors.expectClean();
  });

  test("全局唯一 X 轴场景同步切换，卡片无独立场景状态", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      rowCount: 60,
    });
    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");
    await expectAllCardsOnScene(page, 0);

    await waitForRowRendered(page, 15);
    const row15 = page.locator(
      '[data-testid="run-grid-row"][data-row-index="15"]',
    );
    await row15.scrollIntoViewIfNeeded();
    await expectAllCardsOnScene(page, 0, 2);
    const rangeBeforeSwitch = await getVisibleRowRange(page);
    expect(rangeBeforeSwitch).not.toBeNull();
    expect(rangeBeforeSwitch!.scrollTop).toBeGreaterThan(0);

    const optionTwo = page.locator(
      '[data-testid="run-grid-scene-option"][data-x-index="2"]',
    );
    await expect(optionTwo).toBeVisible();
    await optionTwo.click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expect(optionTwo).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.locator('[data-testid="run-grid-scene-option"][data-x-index="0"]'),
    ).toHaveAttribute("aria-pressed", "false");
    await expectAllCardsOnScene(page, 2, 2);

    const rangeAfterSwitch = await getVisibleRowRange(page);
    expect(rangeAfterSwitch).not.toBeNull();
    expect(rangeAfterSwitch!.scrollTop).toBeGreaterThan(0);
    expect(
      Math.abs(rangeAfterSwitch!.scrollTop - rangeBeforeSwitch!.scrollTop),
    ).toBeLessThanOrEqual(rangeBeforeSwitch!.clientHeight);
    expect(rangeAfterSwitch!.min).toBeLessThanOrEqual(16);
    expect(rangeAfterSwitch!.max).toBeGreaterThanOrEqual(14);

    const cardsAfterSwitch = await collectCardImageStates(page);
    expect(new Set(cardsAfterSwitch.map((card) => card.xIndex)).size).toBe(1);

    await page.getByTestId("run-grid-scene-next").click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "3");
    await expectAllCardsOnScene(page, 3, 2);

    await page.getByTestId("run-grid-scene-prev").click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expectAllCardsOnScene(page, 2, 2);

    const firstCard = page.getByTestId("run-grid-gallery-card").first();
    const cardSceneControls = await firstCard.evaluate((card, labels) => {
      const sceneTestIds = Array.from(
        card.querySelectorAll('[data-testid^="run-grid-scene"]'),
      ).length;
      const buttons = Array.from(card.querySelectorAll("button"));
      const sceneButtons = buttons.filter((button) => {
        const text = button.textContent ?? "";
        const ariaLabel = button.getAttribute("aria-label") ?? "";
        return (
          labels.some((label) => text.includes(label)) ||
          /场景|scene/i.test(ariaLabel)
        );
      }).length;
      return sceneTestIds + sceneButtons;
    }, FOUR_SCENES.map((scene) => scene.description.zh));
    expect(cardSceneControls).toBe(0);

    await assertCardsHaveNoHorizontalOverflow(page);

    const box = await firstCard.boundingBox();
    expect(box).not.toBeNull();
    await firstCard.evaluate((card) => {
      for (const element of [card, ...Array.from(card.querySelectorAll("*"))]) {
        if (element instanceof HTMLElement) {
          element.scrollLeft = 120;
        }
      }
    });
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.wheel(160, 0);

    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expectAllCardsOnScene(page, 2, 2);
    await assertCardsHaveNoHorizontalOverflow(page);
    const allCards = await collectCardImageStates(page);
    expect(new Set(allCards.map((card) => card.xIndex)).size).toBe(1);
  });

  test("矩阵视图在桌面与移动手动切换后支持双向滚动且不撑宽整页", async ({
    page,
  }) => {
    await installModelViewMock(page, {
      xColumns: EIGHT_SCENES,
      buildImageBody: buildSceneSvg,
      rowCount: 60,
    });

    const assertBidirectionalScroll = async () => {
      const scrollEl = page.getByTestId("run-grid-scroll");
      const metrics = await scrollEl.evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      }));
      expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
      expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

      const moved = await scrollEl.evaluate((element) => {
        element.scrollLeft = 120;
        element.scrollTop = 360;
        return { left: element.scrollLeft, top: element.scrollTop };
      });
      expect(moved.left).toBeGreaterThan(0);
      expect(moved.top).toBeGreaterThan(0);

      const stickyHeader = await page.evaluate(() => {
        const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
        if (!scroll) return null;
        const scrollRect = scroll.getBoundingClientRect();
        const corner = document.querySelector('[data-testid="run-grid-corner"]');
        if (corner) {
          const cornerRect = corner.getBoundingClientRect();
          const headerGrid = corner.parentElement;
          const sceneHeaders = headerGrid
            ? Array.from(headerGrid.children)
                .filter((child) => child !== corner)
                .map((child) => {
                  const rect = child.getBoundingClientRect();
                  return {
                    top: rect.top,
                    bottom: rect.bottom,
                    left: rect.left,
                    right: rect.right,
                  };
                })
            : [];
          return {
            mode: "desktop" as const,
            scroll: {
              top: scrollRect.top,
              bottom: scrollRect.bottom,
              left: scrollRect.left,
              right: scrollRect.right,
            },
            corner: {
              top: cornerRect.top,
              bottom: cornerRect.bottom,
              left: cornerRect.left,
              right: cornerRect.right,
            },
            sceneHeaders,
          };
        }
        const compactHeader = document.querySelector(
          '[data-testid="run-grid-compact-scene-header"]',
        );
        const headerRect = compactHeader?.getBoundingClientRect() ?? null;
        const rowHeaders = Array.from(
          document.querySelectorAll(
            '[data-testid="run-grid-row"] [data-testid="run-grid-y-label"]',
          ),
        ).map((label) => {
          const rect = label.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
          };
        });
        return {
          mode: "compact" as const,
          scroll: {
            top: scrollRect.top,
            bottom: scrollRect.bottom,
            left: scrollRect.left,
            right: scrollRect.right,
          },
          header: headerRect
            ? {
                top: headerRect.top,
                bottom: headerRect.bottom,
                left: headerRect.left,
                right: headerRect.right,
              }
            : null,
          rowHeaders,
        };
      });
      expect(stickyHeader, "缺少 sticky 表头").not.toBeNull();
      if (stickyHeader!.mode === "desktop") {
        expect(
          Math.abs(stickyHeader!.corner.top - stickyHeader!.scroll.top),
          `固定表头角格未贴住滚动容器顶部: ${JSON.stringify(stickyHeader)}`,
        ).toBeLessThanOrEqual(2);
        expect(
          Math.abs(stickyHeader!.corner.left - stickyHeader!.scroll.left),
          `固定表头角格未贴住滚动容器左侧: ${JSON.stringify(stickyHeader)}`,
        ).toBeLessThanOrEqual(2);
        expect(stickyHeader!.corner.bottom).toBeGreaterThan(
          stickyHeader!.scroll.top,
        );
        expect(stickyHeader!.sceneHeaders.length).toBeGreaterThan(0);
        for (const header of stickyHeader!.sceneHeaders) {
          expect(
            Math.abs(header.top - stickyHeader!.scroll.top),
            `场景列头未停留在滚动容器顶部: ${JSON.stringify(stickyHeader)}`,
          ).toBeLessThanOrEqual(2);
          expect(header.bottom).toBeGreaterThan(stickyHeader!.scroll.top);
          expect(header.top).toBeLessThan(stickyHeader!.scroll.bottom);
        }
        const visibleSceneHeaders = stickyHeader!.sceneHeaders.filter(
          (header) =>
            header.right > stickyHeader!.scroll.left + 1 &&
            header.left < stickyHeader!.scroll.right - 1,
        );
        expect(visibleSceneHeaders.length).toBeGreaterThan(0);
      } else {
        expect(stickyHeader!.header, "缺少紧凑矩阵场景列头").not.toBeNull();
        expect(
          Math.abs(stickyHeader!.header!.top - stickyHeader!.scroll.top),
          `紧凑矩阵场景列头未贴顶: ${JSON.stringify(stickyHeader)}`,
        ).toBeLessThanOrEqual(2);
        expect(stickyHeader!.header!.bottom).toBeGreaterThan(
          stickyHeader!.scroll.top,
        );
        expect(stickyHeader!.header!.bottom - stickyHeader!.header!.top).toBeLessThanOrEqual(
          28,
        );
        const visibleRowHeaders = stickyHeader!.rowHeaders.filter(
          (label) =>
            label.bottom > stickyHeader!.scroll.top &&
            label.top < stickyHeader!.scroll.bottom,
        );
        expect(visibleRowHeaders.length).toBeGreaterThan(0);
        for (const label of visibleRowHeaders) {
          expect(
            Math.abs(label.left - stickyHeader!.scroll.left),
            `紧凑矩阵行头未 sticky-left: ${JSON.stringify(stickyHeader)}`,
          ).toBeLessThanOrEqual(2);
        }
      }
      await assertNoPageHorizontalOverflow(page);
    };

    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");
    await assertBidirectionalScroll();

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await page.getByTestId("run-grid-mobile-view-toggle").click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
    await assertBidirectionalScroll();
  });

  for (const locale of ["zh", "en"] as const) {
    test(`八视口 ${locale} 模式：默认模式、场景文案与无整页横向溢出`, async ({
      page,
      context,
    }) => {
      test.slow();
      await context.addInitScript((key) => {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // ignore storage access errors
        }
      }, VIEW_PREF_STORAGE_KEY);

      await installModelViewMock(page, {
        xColumns: FOUR_SCENES,
        buildImageBody: buildSceneSvg,
      });

      const viewports = [
        { width: 320, height: 568, mode: "gallery", bucket: "narrow" },
        { width: 360, height: 800, mode: "gallery", bucket: "narrow" },
        { width: 390, height: 844, mode: "gallery", bucket: "narrow" },
        { width: 430, height: 932, mode: "gallery", bucket: "narrow" },
        { width: 844, height: 390, mode: "matrix", bucket: "wide" },
        { width: 768, height: 1024, mode: "matrix", bucket: "wide" },
        { width: 1024, height: 768, mode: "matrix", bucket: "wide" },
        { width: 1440, height: 900, mode: "matrix", bucket: "wide" },
      ] as const;

      const assertLocaleSceneOptions = async () => {
        const options = page.getByTestId("run-grid-scene-option");
        await expect(options).toHaveCount(FOUR_SCENES.length);
        for (let index = 0; index < FOUR_SCENES.length; index += 1) {
          const scene = FOUR_SCENES[index];
          const expectedText =
            locale === "zh" ? scene.description.zh : scene.description.en;
          await expect(options.nth(index)).toContainText(expectedText);
        }
      };

      for (const viewport of viewports) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });
        await gotoModelDetail(page, locale);
        await expect(runGrid(page)).toHaveAttribute(
          "data-view-mode",
          viewport.mode,
        );
        await expect(runGrid(page)).toHaveAttribute(
          "data-width-bucket",
          viewport.bucket,
        );
        await assertNoPageHorizontalOverflow(page);

        if (viewport.bucket === "narrow") {
          await expect(
            page.getByTestId("run-grid-gallery-card").first(),
          ).toBeVisible();
          await assertLocaleSceneOptions();

          await page
            .locator('[data-testid="run-grid-scene-option"][data-x-index="1"]')
            .click();
          await expect(runGrid(page)).toHaveAttribute(
            "data-active-x-index",
            "1",
          );
          await assertNoPageHorizontalOverflow(page);

          const viewToggle = page.getByTestId("run-grid-mobile-view-toggle");
          await viewToggle.click();
          await expect(runGrid(page)).toHaveAttribute(
            "data-view-mode",
            "matrix",
          );
          await assertNoPageHorizontalOverflow(page);

          await viewToggle.click();
          await expect(runGrid(page)).toHaveAttribute(
            "data-view-mode",
            "gallery",
          );
          await assertNoPageHorizontalOverflow(page);
        } else {
          await page.getByTestId("run-grid-view-single").click();
          await expect(runGrid(page)).toHaveAttribute(
            "data-view-mode",
            "single",
          );
          await assertNoPageHorizontalOverflow(page);
          await assertLocaleSceneOptions();

          await page
            .locator('[data-testid="run-grid-scene-option"][data-x-index="2"]')
            .click();
          await expect(runGrid(page)).toHaveAttribute(
            "data-active-x-index",
            "2",
          );
          await assertNoPageHorizontalOverflow(page);

          await page.getByTestId("run-grid-view-matrix").click();
          await expect(runGrid(page)).toHaveAttribute(
            "data-view-mode",
            "matrix",
          );
          await assertNoPageHorizontalOverflow(page);
        }
      }
    });
  }

  test("非连续 y_indexes 按列表位次显示行号，1 列场景按钮禁用并使用真实 yIndex 资源", async ({
    page,
  }) => {
    const yIndexes = [2, 5, 9, 14];
    const requestedRows = new Set<number>();
    page.on("request", (request) => {
      const match = request.url().match(PUBLIC_ROW_URL_PATTERN);
      if (!match) return;
      const yIndex = Number(match[1]);
      if (Number.isFinite(yIndex)) requestedRows.add(yIndex);
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      xColumns: [FOUR_SCENES[0]],
      yIndexes,
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-row-count", "4");
    await expect(page.getByTestId("run-grid-scene-option")).toHaveCount(1);
    await expect(page.getByTestId("run-grid-scene-prev")).toBeDisabled();
    await expect(page.getByTestId("run-grid-scene-next")).toBeDisabled();

    for (let listIndex = 0; listIndex < yIndexes.length; listIndex += 1) {
      const yIndex = yIndexes[listIndex];
      await waitForRowRendered(page, yIndex);
      await expect
        .poll(() => requestedRows.has(yIndex), { timeout: 10_000 })
        .toBe(true);
      const row = page.locator(
        `[data-testid="run-grid-row"][data-row-index="${yIndex}"]`,
      );
      await expect(lineNumberBadge(row).first()).toHaveText(
        `#${listIndex + 1}`,
      );
      await expect(row.getByTestId("run-grid-image")).toHaveAttribute(
        "src",
        new RegExp(`/media/0-${yIndex}/thumb_webp\\.webp`),
        { timeout: 10_000 },
      );
    }
    await expectLineNumbersFollowListOrder(page, yIndexes);
  });

  test("0 个场景列时双列画廊与紧凑矩阵均安全不崩溃", async ({ page }) => {
    const runtimeErrors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      xColumns: [],
      yIndexes: [3, 7],
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toBeVisible();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-row-count", "2");
    await expect(page.getByTestId("run-grid-gallery-card")).toHaveCount(0);
    await expect(page.getByTestId("run-grid-single-empty").first()).toBeVisible();
    await expect(page.getByTestId("run-grid-scene-option")).toHaveCount(0);

    await page.getByTestId("run-grid-mobile-view-toggle").click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(page.getByTestId("run-grid-compact-scene-header")).toBeVisible();
    runtimeErrors.expectClean();
  });

  test("宽屏矩阵滚动到中部后缩窄自动切单列并保持逻辑行锚点", async ({
    page,
  }) => {
    const runtimeErrors = trackRuntimeErrors(page);
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      rowCount: 60,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");

    const wideRowHeight = await readGridRowHeight(page);
    const anchorYIndex = 30;
    const scrollEl = page.getByTestId("run-grid-scroll");
    await scrollEl.evaluate((element, offset) => {
      element.scrollTop = offset;
    }, wideRowHeight * anchorYIndex + wideRowHeight / 2);
    await waitForRowMounted(page, anchorYIndex);
    const beforeResizeRange = await getVisibleRowRange(page);
    expect(beforeResizeRange).not.toBeNull();
    expect(beforeResizeRange!.scrollTop).toBeGreaterThan(
      wideRowHeight * (anchorYIndex - 2),
    );

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow", {
      timeout: 5_000,
    });
    const narrowRowHeight = await readGridRowHeight(page);
    expect(narrowRowHeight).not.toBe(wideRowHeight);

    await waitForVisibleRowIncluding(page, anchorYIndex);
    const afterResizeRange = await getVisibleRowRange(page);
    expect(afterResizeRange).not.toBeNull();
    expect(afterResizeRange!.min).not.toBeNull();
    expect(afterResizeRange!.max).not.toBeNull();
    expect(afterResizeRange!.min!).toBeGreaterThan(20);
    expect(afterResizeRange!.max!).toBeLessThan(40);
    expect(afterResizeRange!.min!).toBeLessThanOrEqual(anchorYIndex);
    expect(afterResizeRange!.max!).toBeGreaterThanOrEqual(anchorYIndex);
    runtimeErrors.expectClean();
  });

  test("自动跨断点 1440x900 → 320x568 在 200ms debounce 后仍保持第 30 行锚点", async ({
    page,
  }) => {
    const runtimeErrors = trackRuntimeErrors(page);
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      rowCount: 60,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");

    const wideRowHeight = await readGridRowHeight(page);
    const anchorYIndex = 30;
    const scrollEl = page.getByTestId("run-grid-scroll");
    await scrollEl.evaluate((element, offset) => {
      element.scrollTop = offset;
    }, wideRowHeight * anchorYIndex + wideRowHeight / 2);
    await waitForRowMounted(page, anchorYIndex);
    const beforeResizeRange = await getVisibleRowRange(page);
    expect(beforeResizeRange).not.toBeNull();
    expect(beforeResizeRange!.scrollTop).toBeGreaterThan(0);

    await page.setViewportSize({ width: 320, height: 568 });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow", {
      timeout: 5_000,
    });

    // 等待覆盖 ResizeObserver 200ms debounce 周期，确认行高与锚点都已按 320px 宽度稳定。
    await page.waitForTimeout(500);
    const narrowRowHeight = await readGridRowHeight(page);
    expect(narrowRowHeight).not.toBe(wideRowHeight);
    const rangeAfterDebounce = await getVisibleRowRange(page);
    expect(rangeAfterDebounce).not.toBeNull();
    expect(rangeAfterDebounce!.min).not.toBeNull();
    expect(rangeAfterDebounce!.max).not.toBeNull();
    expect(rangeAfterDebounce!.min!).toBeLessThanOrEqual(anchorYIndex);
    expect(rangeAfterDebounce!.max!).toBeGreaterThanOrEqual(anchorYIndex);

    await page.waitForTimeout(250);
    expect(await readGridRowHeight(page)).toBe(narrowRowHeight);
    const rangeAfterExtraWait = await getVisibleRowRange(page);
    expect(rangeAfterExtraWait).not.toBeNull();
    expect(rangeAfterExtraWait!.min).not.toBeNull();
    expect(rangeAfterExtraWait!.max).not.toBeNull();
    expect(rangeAfterExtraWait!.min!).toBeLessThanOrEqual(anchorYIndex);
    expect(rangeAfterExtraWait!.max!).toBeGreaterThanOrEqual(anchorYIndex);
    runtimeErrors.expectClean();
  });

  test("跨桶恢复后同桶宽度变化 320x568 → 430x932 仍保持第 30 行锚点并释放持久化抑制", async ({
    page,
  }) => {
    const runtimeErrors = trackRuntimeErrors(page);
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      rowCount: 60,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");

    const wideRowHeight = await readGridRowHeight(page);
    const anchorYIndex = 30;
    const scrollEl = page.getByTestId("run-grid-scroll");
    await scrollEl.evaluate((element, offset) => {
      element.scrollTop = offset;
    }, wideRowHeight * anchorYIndex + wideRowHeight / 2);
    await waitForRowMounted(page, anchorYIndex);

    await page.setViewportSize({ width: 320, height: 568 });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow", {
      timeout: 5_000,
    });

    // 等待覆盖跨桶预提交与 ResizeObserver 200ms debounce，确认首次恢复稳定。
    await page.waitForTimeout(500);
    const rowHeightAt320 = await readGridRowHeight(page);
    expect(rowHeightAt320).not.toBe(wideRowHeight);
    await waitForVisibleRowIncluding(page, anchorYIndex);
    const rangeAt320 = await getVisibleRowRange(page);
    expect(rangeAt320).not.toBeNull();
    expect(rangeAt320!.min).not.toBeNull();
    expect(rangeAt320!.max).not.toBeNull();
    expect(rangeAt320!.min!).toBeLessThanOrEqual(anchorYIndex);
    expect(rangeAt320!.max!).toBeGreaterThanOrEqual(anchorYIndex);

    // 窄桶内继续调整宽度：200ms debounce 后触发真实行高变化。
    await page.setViewportSize({ width: 430, height: 932 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await page.waitForTimeout(500);
    const rowHeightAt430 = await readGridRowHeight(page);
    expect(rowHeightAt430).toBeGreaterThan(rowHeightAt320);

    await waitForVisibleRowIncluding(page, anchorYIndex);
    const rangeAt430 = await getVisibleRowRange(page);
    expect(rangeAt430).not.toBeNull();
    expect(rangeAt430!.min).not.toBeNull();
    expect(rangeAt430!.max).not.toBeNull();
    expect(rangeAt430!.min!).toBeLessThanOrEqual(anchorYIndex);
    expect(rangeAt430!.max!).toBeGreaterThanOrEqual(anchorYIndex);

    await page.waitForTimeout(250);
    expect(await readGridRowHeight(page)).toBe(rowHeightAt430);
    const rangeAfterExtraWait = await getVisibleRowRange(page);
    expect(rangeAfterExtraWait).not.toBeNull();
    expect(rangeAfterExtraWait!.min).not.toBeNull();
    expect(rangeAfterExtraWait!.max).not.toBeNull();
    expect(rangeAfterExtraWait!.min!).toBeLessThanOrEqual(anchorYIndex);
    expect(rangeAfterExtraWait!.max!).toBeGreaterThanOrEqual(anchorYIndex);

    // 继续手动滚动到另一行，localStorage 锚点应正常更新（持久化抑制已释放）。
    const storageKey = `sd-style-lab:model-grid-anchor:${MOCK_MODEL_VIEW_RUN_DIR}`;
    const readAnchor = () =>
      page.evaluate((key) => {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        try {
          const parsed = JSON.parse(raw) as { yIndex?: unknown };
          return typeof parsed.yIndex === "number" ? parsed.yIndex : null;
        } catch {
          return null;
        }
      }, storageKey);

    const nextTarget = 44;
    await scrollToVirtualRowForYIndex(page, nextTarget, 0.5);
    await waitForRowMounted(page, nextTarget);
    await expect
      .poll(readAnchor, {
        timeout: 10_000,
        message: "同桶宽度变化恢复后继续滚动应把锚点更新为新行",
      })
      .toBe(nextTarget);
    runtimeErrors.expectClean();
  });

  test("宽屏单列与窄屏画廊跨断点 1440x900 → 320x568 仍保持第 25 行锚点", async ({
    page,
  }) => {
    const runtimeErrors = trackRuntimeErrors(page);
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      rowCount: 60,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await page.getByTestId("run-grid-view-single").click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "single");

    const wideSingleRowHeight = await readGridRowHeight(page);
    const anchorYIndex = 25;
    const scrollEl = page.getByTestId("run-grid-scroll");
    await scrollEl.evaluate((element, offset) => {
      element.scrollTop = offset;
    }, wideSingleRowHeight * anchorYIndex + wideSingleRowHeight / 2);
    await waitForRowMounted(page, anchorYIndex);

    await page.setViewportSize({ width: 320, height: 568 });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery", {
      timeout: 5_000,
    });
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow", {
      timeout: 5_000,
    });

    await page.waitForTimeout(500);
    const narrowRowHeight = await readGridRowHeight(page);
    expect(narrowRowHeight).not.toBe(wideSingleRowHeight);
    const rangeAfterDebounce = await getVisibleRowRange(page);
    expect(rangeAfterDebounce).not.toBeNull();
    expect(rangeAfterDebounce!.min).not.toBeNull();
    expect(rangeAfterDebounce!.max).not.toBeNull();
    expect(rangeAfterDebounce!.min!).toBeLessThanOrEqual(anchorYIndex);
    expect(rangeAfterDebounce!.max!).toBeGreaterThanOrEqual(anchorYIndex);

    await page.waitForTimeout(250);
    expect(await readGridRowHeight(page)).toBe(narrowRowHeight);
    const rangeAfterExtraWait = await getVisibleRowRange(page);
    expect(rangeAfterExtraWait).not.toBeNull();
    expect(rangeAfterExtraWait!.min).not.toBeNull();
    expect(rangeAfterExtraWait!.max).not.toBeNull();
    expect(rangeAfterExtraWait!.min!).toBeLessThanOrEqual(anchorYIndex);
    expect(rangeAfterExtraWait!.max!).toBeGreaterThanOrEqual(anchorYIndex);
    runtimeErrors.expectClean();
  });

  test("窄屏画廊与紧凑矩阵手动切换后继续滚动仍会更新本地滚动锚点", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      rowCount: 60,
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    const scrollEl = page.getByTestId("run-grid-scroll");
    const storageKey = `sd-style-lab:model-grid-anchor:${MOCK_MODEL_VIEW_RUN_DIR}`;
    const readAnchor = () =>
      page.evaluate((key) => {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        try {
          const parsed = JSON.parse(raw) as { yIndex?: unknown };
          return typeof parsed.yIndex === "number" ? parsed.yIndex : null;
        } catch {
          return null;
        }
      }, storageKey);

    const galleryRowHeight = await readGridRowHeight(page);
    const firstTarget = 12;
    await scrollToVirtualRowForYIndex(page, firstTarget, 0.5);
    await waitForRowMounted(page, firstTarget);
    await expect.poll(readAnchor, { timeout: 10_000 }).toBe(firstTarget);

    const viewToggle = page.getByTestId("run-grid-mobile-view-toggle");
    await viewToggle.click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect
      .poll(() => readGridRowHeight(page), { timeout: 10_000 })
      .not.toBe(galleryRowHeight);
    await waitForVisibleRowIncluding(page, firstTarget);

    const matrixRowHeight = await readGridRowHeight(page);
    const secondTarget = 30;
    await scrollEl.evaluate((element, offset) => {
      element.scrollTop = offset;
    }, matrixRowHeight * secondTarget + matrixRowHeight / 2);
    await waitForRowMounted(page, secondTarget);
    await expect
      .poll(readAnchor, {
        timeout: 10_000,
        message: "切到矩阵后继续滚动应把锚点更新为新行",
      })
      .toBe(secondTarget);

    await viewToggle.click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect
      .poll(() => readGridRowHeight(page), { timeout: 10_000 })
      .not.toBe(matrixRowHeight);
    await waitForVisibleRowIncluding(page, secondTarget);

    const restoredGalleryRowHeight = await readGridRowHeight(page);
    expect(restoredGalleryRowHeight).toBe(galleryRowHeight);
    const thirdTarget = 44;
    await scrollToVirtualRowForYIndex(page, thirdTarget, 0.5);
    await waitForRowMounted(page, thirdTarget);
    await expect
      .poll(readAnchor, {
        timeout: 10_000,
        message: "切回画廊后继续滚动应把锚点更新为新行",
      })
      .toBe(thirdTarget);
  });

  test("相同行高下手动切换单列与矩阵后继续滚动仍会更新本地滚动锚点", async ({
    page,
  }) => {
    const runtimeErrors = trackRuntimeErrors(page);
    // 2 列矩阵在 1440×900 下 cellWidth 被截顶到 400（内宽 384）：
    // matrixRowHeight = 16 + 384 × (650 / 384) = 666；
    // Legacy 单列 singleRowHeight = 50 + 48 + 88 + 480(截顶) = 666。
    const sameRowHeightCellDimensions = { width: 384, height: 650 };
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES.slice(0, 2),
      buildImageBody: buildSceneSvg,
      cellDimensions: sameRowHeightCellDimensions,
      rowCount: 60,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");

    const scrollEl = page.getByTestId("run-grid-scroll");
    const storageKey = `sd-style-lab:model-grid-anchor:${MOCK_MODEL_VIEW_RUN_DIR}`;
    const readAnchor = () =>
      page.evaluate((key) => {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        try {
          const parsed = JSON.parse(raw) as { yIndex?: unknown };
          return typeof parsed.yIndex === "number" ? parsed.yIndex : null;
        } catch {
          return null;
        }
      }, storageKey);

    const matrixRowHeight = await readGridRowHeight(page);
    const firstTarget = 20;
    await scrollEl.evaluate((element, offset) => {
      element.scrollTop = offset;
    }, matrixRowHeight * firstTarget + matrixRowHeight / 2);
    await waitForRowMounted(page, firstTarget);
    await expect.poll(readAnchor, { timeout: 10_000 }).toBe(firstTarget);

    await page.getByTestId("run-grid-view-single").click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "single");
    const singleRowHeight = await readGridRowHeight(page);
    expect(singleRowHeight).toBe(matrixRowHeight);
    await waitForVisibleRowIncluding(page, firstTarget);

    const secondTarget = 35;
    await scrollEl.evaluate((element, offset) => {
      element.scrollTop = offset;
    }, singleRowHeight * secondTarget + singleRowHeight / 2);
    await waitForRowMounted(page, secondTarget);
    await expect
      .poll(readAnchor, {
        timeout: 10_000,
        message: "同高切换单列后继续滚动应把锚点更新为新行",
      })
      .toBe(secondTarget);

    await page.getByTestId("run-grid-view-matrix").click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await waitForVisibleRowIncluding(page, secondTarget);
    expect(await readGridRowHeight(page)).toBe(matrixRowHeight);

    const thirdTarget = 50;
    await scrollEl.evaluate((element, offset) => {
      element.scrollTop = offset;
    }, matrixRowHeight * thirdTarget + matrixRowHeight / 2);
    await waitForRowMounted(page, thirdTarget);
    await expect
      .poll(readAnchor, {
        timeout: 10_000,
        message: "切回矩阵后继续滚动应把锚点更新为新行",
      })
      .toBe(thirdTarget);
    runtimeErrors.expectClean();
  });

  test("窄屏工具面板为覆盖层且不污染宽屏 384/40 推挤模式", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      rowCount: 60,
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    const grid = runGrid(page);
    const scrollEl = page.getByTestId("run-grid-scroll");
    const initialGridClientWidth = await grid.evaluate(
      (element) => element.clientWidth,
    );
    const initialScrollClientWidth = await scrollEl.evaluate(
      (element) => element.clientWidth,
    );

    await page.getByTestId("run-grid-mobile-tools").click();
    const searchInput = page.getByPlaceholder(
      "搜索 Artist 或 Common Prompt...",
    );
    await expect(searchInput).toBeVisible();

    const overlayMetrics = await grid.evaluate((gridEl) => {
      const absoluteChildren = Array.from(gridEl.children).filter(
        (child) => window.getComputedStyle(child).position === "absolute",
      );
      const gridRect = gridEl.getBoundingClientRect();
      return {
        count: absoluteChildren.length,
        widths: absoluteChildren.map(
          (child) => child.getBoundingClientRect().width,
        ),
        gridWidth: gridRect.width,
        clientWidth: gridEl.clientWidth,
      };
    });
    expect(overlayMetrics.count).toBe(1);
    expect(overlayMetrics.widths[0]).toBeGreaterThan(200);
    expect(overlayMetrics.widths[0]).toBeLessThanOrEqual(
      overlayMetrics.gridWidth + 1,
    );
    expect(overlayMetrics.clientWidth).toBe(initialGridClientWidth);
    const openedScrollClientWidth = await scrollEl.evaluate(
      (element) => element.clientWidth,
    );
    expect(openedScrollClientWidth).toBe(initialScrollClientWidth);
    await assertNoPageHorizontalOverflow(page);

    await page.getByRole("button", { name: "收起工具面板" }).click();
    await expect(searchInput).toBeHidden();
    await expect(page.getByTestId("run-grid-mobile-tools")).toBeVisible();

    await page.getByTestId("run-grid-mobile-tools").click();
    await expect(searchInput).toBeVisible();
    await page.getByPlaceholder("行号").fill("5");
    await page.getByRole("button", { name: "跳转", exact: true }).click();
    await expect(searchInput).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toBe("#5");
    await waitForVisibleRowIncluding(page, 4);

    await page.getByTestId("run-grid-mobile-tools").click();
    await expect(searchInput).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(grid).toHaveAttribute("data-width-bucket", "wide", {
      timeout: 5_000,
    });
    await expect(grid).toHaveAttribute("data-view-mode", "matrix", {
      timeout: 5_000,
    });

    const getToolsPanelWidth = () =>
      grid.evaluate((gridEl) => {
        const children = Array.from(gridEl.children);
        const panel = children[children.length - 1];
        return panel ? panel.getBoundingClientRect().width : null;
      });
    await expect
      .poll(async () => Math.round((await getToolsPanelWidth()) ?? 0))
      .toBe(40);
    const wideScrollClosedWidth = await scrollEl.evaluate(
      (element) => element.clientWidth,
    );

    const openWideToolsButton = page.getByRole("button", {
      name: "打开网格工具",
    });
    await expect(openWideToolsButton).toBeVisible();
    await openWideToolsButton.click();
    await expect(
      page.getByRole("button", { name: "收起工具面板" }),
    ).toBeVisible();
    await expect
      .poll(async () => Math.round((await getToolsPanelWidth()) ?? 0))
      .toBe(384);
    await expect
      .poll(async () => {
        const current = await scrollEl.evaluate(
          (element) => element.clientWidth,
        );
        const diff = wideScrollClosedWidth - current;
        return diff >= 340 && diff <= 348;
      })
      .toBe(true);
    await assertNoPageHorizontalOverflow(page);
  });

  test("未登录窄屏单列对非 normal 分类显示锁定控件并弹出登录框", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, {
      ...DEFAULT_MOCK_OPTIONS,
      rowCount: 12,
      cellCategory: "nsfw",
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    const lockButton = page
      .getByRole("button", { name: "需要登录才能查看" })
      .first();
    await expect(lockButton).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-testid="run-grid-image"]')).toHaveCount(0);
    const exposedMediaUrls = await page.evaluate(() => {
      const html = document.documentElement.innerHTML;
      return html.match(/\/media\/\d+-\d+\/(?:thumb|display)_webp\.webp/g) ?? [];
    });
    expect(exposedMediaUrls).toEqual([]);

    await lockButton.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("登录后可查看高级内容和下载图片");
  });
});

test.describe("task 23: touch targets", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("触摸模拟下底部栏热区 >= 44px、场景条 >= 32px 且可用 tap 操作", async ({ page }) => {
    await installModelViewMock(page, DEFAULT_MOCK_OPTIONS);
    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    for (const testId of [
      "run-grid-mobile-view-toggle",
      "run-grid-mobile-search-trigger",
      "run-grid-mobile-favorites-trigger",
      "run-grid-mobile-tools",
    ]) {
      await expectMinTouchTarget(page.getByTestId(testId), testId);
    }

    const expectCompactMinHeight = async (locator: Locator, label: string) => {
      await expect(locator, `${label} 不可见`).toBeVisible();
      const box = await locator.boundingBox();
      expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
      expect(box!.height, `${label} 高度不足 32px`).toBeGreaterThanOrEqual(31.5);
      expect(box!.width, `${label} 宽度不足 32px`).toBeGreaterThanOrEqual(31.5);
    };

    await expectCompactMinHeight(
      page.getByTestId("run-grid-scene-prev"),
      "上一场景按钮",
    );
    await expectCompactMinHeight(
      page.getByTestId("run-grid-scene-next"),
      "下一场景按钮",
    );

    const sceneOptions = page.getByTestId("run-grid-scene-option");
    await expect(sceneOptions).toHaveCount(FOUR_SCENES.length);
    for (let index = 0; index < FOUR_SCENES.length; index += 1) {
      await expectCompactMinHeight(sceneOptions.nth(index), `场景选项 ${index}`);
    }

    await page.getByTestId("run-grid-scene-next").tap();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expectAllCardsOnScene(page, 1);

    await page
      .locator('[data-testid="run-grid-scene-option"][data-x-index="2"]')
      .tap();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expectAllCardsOnScene(page, 2);

    await page.getByTestId("run-grid-mobile-view-toggle").tap();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(
      page.getByTestId("run-grid-compact-matrix-hint"),
    ).toBeVisible();

    await page.getByTestId("run-grid-mobile-view-toggle").tap();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
  });
});

test.describe("task 23: keyboard and zoom", () => {
  test("键盘 Tab 聚焦后可用 Enter / Space 切换场景与视图", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, DEFAULT_MOCK_OPTIONS);
    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    await focusByTab(page, '[data-testid="run-grid-scene-next"]');
    await expectActiveHasFocusVisible(page);
    await page.keyboard.press("Enter");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expectAllCardsOnScene(page, 1);

    await focusByTab(page, '[data-testid="run-grid-scene-option"][data-x-index="2"]');
    await expectActiveHasFocusVisible(page);
    await page.keyboard.press("Space");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expectAllCardsOnScene(page, 2);

    await focusByTab(page, '[data-testid="run-grid-mobile-view-toggle"]');
    await expectActiveHasFocusVisible(page);
    await page.keyboard.press("Space");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");

    await focusByTab(page, '[data-testid="run-grid-mobile-view-toggle"]');
    await expectActiveHasFocusVisible(page);
    await page.keyboard.press("Enter");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
  });

  test("约 150% 文本缩放下核心控件与双列画廊图片仍可见可用且无整页横向溢出", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, DEFAULT_MOCK_OPTIONS);
    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "24px";
    });

    for (const testId of [
      "run-grid-mobile-view-toggle",
      "run-grid-scene-prev",
      "run-grid-scene-next",
    ]) {
      await expect(page.getByTestId(testId)).toBeVisible();
    }
    await expect(
      page.locator('[data-testid="run-grid-scene-option"][data-x-index="0"]'),
    ).toBeVisible();

    const firstImage = page.getByTestId("run-grid-image").first();
    await expect(firstImage).toBeVisible({ timeout: 10_000 });
    const imageBox = await firstImage.boundingBox();
    expect(imageBox).not.toBeNull();
    expect(imageBox!.width).toBeGreaterThan(0);
    expect(imageBox!.height).toBeGreaterThan(0);
    await assertNoPageHorizontalOverflow(page);

    await page
      .locator('[data-testid="run-grid-scene-option"][data-x-index="1"]')
      .click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await assertNoPageHorizontalOverflow(page);

    await page.getByTestId("run-grid-mobile-view-toggle").click();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await assertNoPageHorizontalOverflow(page);
  });
});
