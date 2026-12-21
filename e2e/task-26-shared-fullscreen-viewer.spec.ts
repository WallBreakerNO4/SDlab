import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  DISPLAY_VARIANT_URL_PATTERN,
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

const EIGHT_SCENES = [
  ...FOUR_SCENES,
  { type: "normal", description: { zh: "海岸礁石", en: "Coastal Reef" } },
  { type: "normal", description: { zh: "旧城书店", en: "Old Town Bookstore" } },
  { type: "normal", description: { zh: "雨夜电车", en: "Rainy Night Tram" } },
  { type: "normal", description: { zh: "山顶星空", en: "Summit Stars" } },
];

const TWO_SCENES = FOUR_SCENES.slice(0, 2);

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

const HOME_RUN_DIR = "e2e-in-progress-run";
const HOME_MODEL_NAME = "E2E In Progress Model";
const VIEWER_SOURCE_SELECTOR =
  '[data-testid="viewer-axis-switch"], [data-testid="viewer-axis-scene"], [data-testid="viewer-axis-artist"], [data-testid="viewer-info-toggle"]';

const EIGHT_VIEWPORTS = [
  { name: "320x568", width: 320, height: 568 },
  { name: "360x800", width: 360, height: 800 },
  { name: "390x844", width: 390, height: 844 },
  { name: "430x932", width: 430, height: 932 },
  { name: "844x390", width: 844, height: 390 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "1440x900", width: 1440, height: 900 },
] as const;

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

function runGrid(page: Page) {
  return page.getByTestId("run-grid");
}

function scrollEl(page: Page) {
  return page.getByTestId("run-grid-scroll");
}

function cellDialog(page: Page) {
  return page.getByTestId("cell-dialog");
}

function homePreviewDialog(page: Page) {
  return page.getByTestId("homepage-preview-dialog");
}

function cellOpenButton(page: Page, yIndex: number, columnIndex = 0) {
  return page
    .locator(`[data-testid="run-grid-row"][data-row-index="${yIndex}"]`)
    .locator('button[aria-label="打开单元格预览"]')
    .nth(columnIndex);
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

async function gotoModelDetail(
  page: Page,
  locale: "zh" | "en" = "zh",
  suffix = "",
) {
  await page.goto(`/${locale}/models/${MOCK_MODEL_VIEW_RUN_DIR}${suffix}`);
  await expect(runGrid(page)).toBeVisible();
}

async function readRowHeight(page: Page) {
  await expect
    .poll(
      async () =>
        Number((await runGrid(page).getAttribute("data-row-height")) ?? "0"),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
  return Number((await runGrid(page).getAttribute("data-row-height")) ?? "0");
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
        return (
          rect.bottom > scrollRect.top + 2 && rect.top < scrollRect.bottom - 2
        );
      })
      .map((row) => Number(row.getAttribute("data-row-index")))
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b);
    return {
      min: visibleRows[0] ?? null,
      max: visibleRows[visibleRows.length - 1] ?? null,
      scrollTop: scroll.scrollTop,
      scrollLeft: scroll.scrollLeft,
      clientHeight: scroll.clientHeight,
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

async function waitForRowMounted(page: Page, yIndex: number) {
  await expect
    .poll(
      async () =>
        page
          .locator(`[data-testid="run-grid-row"][data-row-index="${yIndex}"]`)
          .count(),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
}

async function readGridScroll(page: Page) {
  return scrollEl(page).evaluate((element) => ({
    top: element.scrollTop,
    left: element.scrollLeft,
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
}

async function setGridScroll(
  page: Page,
  next: { top?: number; left?: number },
) {
  await scrollEl(page).evaluate((element, value) => {
    if (typeof value.top === "number") {
      element.scrollTop = value.top;
    }
    if (typeof value.left === "number") {
      element.scrollLeft = value.left;
    }
  }, next);
  await waitForAnimationFrames(page, 3);
}

async function ensureViewerInfoOpen(page: Page) {
  if ((await page.getByTestId("viewer-info-panel").count()) === 0) {
    await page.getByTestId("viewer-info-toggle").click();
  }
  await expect(page.getByTestId("viewer-info-panel")).toBeVisible();
}

async function expectViewerCell(
  page: Page,
  expected: {
    xIndex: number;
    yIndex: number;
    sceneIndex: number;
    sceneCount: number;
    sceneLabel: string;
    artistLine: number;
    artistCount: number;
  },
) {
  const dialog = cellDialog(page);
  await expect(dialog).toBeVisible();
  const sceneSummary = page.getByTestId("viewer-current-scene");
  await expect(sceneSummary).toContainText(
    `${expected.sceneIndex + 1}/${expected.sceneCount}`,
  );
  await expect(sceneSummary).toContainText(expected.sceneLabel);
  const artistSummary = page.getByTestId("viewer-current-artist");
  await expect(artistSummary).toContainText(
    `#${expected.artistLine}/${expected.artistCount}`,
  );
  await expect(artistSummary).toContainText(`第 ${expected.yIndex} 行`);
  const displayImage = dialog.getByTestId("cell-dialog-display-image");
  await expect(displayImage).toHaveAttribute(
    "src",
    new RegExp(`/media/${expected.xIndex}-${expected.yIndex}/display_webp\\.webp`),
  );
  await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
}

async function expectViewerInfo(
  page: Page,
  expected: { prompt: string; seed: string },
) {
  await expect(page.getByTestId("cell-dialog-prompt")).toHaveText(
    expected.prompt,
  );
  await expect(page.getByTestId("cell-dialog-seed")).toHaveText(expected.seed);
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  await waitForAnimationFrames(page);
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${label} documentElement 横向溢出：${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function expectWithinViewportAndTouchTarget(
  locator: Locator,
  label: string,
  viewport: { width: number; height: number },
) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.width, `${label} 宽度不足 44px`).toBeGreaterThanOrEqual(43.5);
  expect(box!.height, `${label} 高度不足 44px`).toBeGreaterThanOrEqual(43.5);
  expect(box!.x, `${label} 左侧越界`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${label} 顶部越界`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label} 右侧越界`).toBeLessThanOrEqual(
    viewport.width + 1,
  );
  expect(box!.y + box!.height, `${label} 底部越界`).toBeLessThanOrEqual(
    viewport.height + 1,
  );
}

async function assertModelViewerCoreControls(
  page: Page,
  viewport: { width: number; height: number },
) {
  const controls: Array<[string, string]> = [
    ["viewer-close-btn", "关闭按钮"],
    ["viewer-prev-btn", "上一项按钮"],
    ["viewer-next-btn", "下一项按钮"],
    ["viewer-axis-scene", "固定画师切场景按钮"],
    ["viewer-axis-artist", "固定场景切画师按钮"],
    ["viewer-info-toggle", "详情开关按钮"],
  ];
  for (const [testId, label] of controls) {
    await expectWithinViewportAndTouchTarget(
      page.getByTestId(testId),
      label,
      viewport,
    );
  }
}

async function dispatchTouchSwipe(
  locator: Locator,
  dx: number,
  dy = 0,
) {
  await locator.evaluate(
    (element, delta) => {
      const rect = element.getBoundingClientRect();
      const startX = rect.left + rect.width / 2;
      const startY = rect.top + rect.height / 2;
      const makeTouch = (x: number, y: number) =>
        new Touch({
          identifier: 7,
          target: element,
          clientX: x,
          clientY: y,
          pageX: x + window.scrollX,
          pageY: y + window.scrollY,
          screenX: x,
          screenY: y,
        });
      const start = makeTouch(startX, startY);
      const end = makeTouch(startX + delta.dx, startY + delta.dy);
      element.dispatchEvent(
        new TouchEvent("touchstart", {
          bubbles: true,
          cancelable: true,
          touches: [start],
          targetTouches: [start],
          changedTouches: [start],
        }),
      );
      element.dispatchEvent(
        new TouchEvent("touchmove", {
          bubbles: true,
          cancelable: true,
          touches: [end],
          targetTouches: [end],
          changedTouches: [end],
        }),
      );
      element.dispatchEvent(
        new TouchEvent("touchend", {
          bubbles: true,
          cancelable: true,
          touches: [],
          targetTouches: [],
          changedTouches: [end],
        }),
      );
    },
    { dx, dy },
  );
}

async function tapViewerStage(page: Page) {
  await page.getByTestId("viewer-stage").tap({ position: { x: 40, y: 80 } });
}

async function readActiveElementInfo(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) return null;
    const style = window.getComputedStyle(active);
    const outlineVisible =
      style.outlineStyle !== "none" &&
      Number.parseFloat(style.outlineWidth || "0") > 0;
    const ringVisible =
      Boolean(style.boxShadow) && style.boxShadow !== "none";
    return {
      testId: active.getAttribute("data-testid"),
      ariaLabel: active.getAttribute("aria-label"),
      xIndex: active.getAttribute("data-x-index"),
      rowIndex:
        active.closest('[data-testid="run-grid-row"]')?.getAttribute(
          "data-row-index",
        ) ?? null,
      columnIndex: (() => {
        const row = active.closest('[data-testid="run-grid-row"]');
        if (!row) return null;
        const buttons = Array.from(
          row.querySelectorAll('button[aria-label="打开单元格预览"]'),
        );
        return buttons.indexOf(active);
      })(),
      matchesFocusVisible: active.matches(":focus-visible"),
      outlineVisible,
      ringVisible,
    };
  });
}

async function expectTriggerFocusRestored(
  page: Page,
  yIndex: number,
  columnIndex = 0,
) {
  await expect
    .poll(
      async () => {
        const info = await readActiveElementInfo(page);
        if (!info) return null;
        return {
          ariaLabel: info.ariaLabel,
          rowIndex: info.rowIndex,
          columnIndex: info.columnIndex,
        };
      },
      { timeout: 5_000, message: `焦点应恢复到行 ${yIndex} 的预览按钮` },
    )
    .toEqual({
      ariaLabel: "打开单元格预览",
      rowIndex: String(yIndex),
      columnIndex,
    });
}

async function readMainScrollTop(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    return main instanceof HTMLElement ? main.scrollTop : 0;
  });
}

async function expectHomeFixture(page: Page, locale: "zh" | "en") {
  await page.goto(`/${locale}`);
  const cards = page.locator('main a[href*="/models/"]');
  await expect(cards.first(), "首页模型卡片应可见").toBeVisible({
    timeout: 10_000,
  });
  const count = await cards.count();
  const firstHref = await cards.first().getAttribute("href");
  if (count !== 2 || !firstHref?.includes(HOME_RUN_DIR)) {
    test.skip(true, "需要 no-env 首页确定性数据（e2e-in-progress-run）");
  }
  await expect(cards).toHaveCount(2);
}

function buildTask26RowPayload(options: {
  yIndex: number;
  xCount: number;
  categoryForX?: (xIndex: number) => string;
  emptyXIndexes?: number[];
}) {
  const {
    yIndex,
    xCount,
    categoryForX = () => "normal",
    emptyXIndexes = [],
  } = options;
  const emptyXSet = new Set(emptyXIndexes);
  return {
    run_dir: MOCK_MODEL_VIEW_RUN_DIR,
    y_index: yIndex,
    cells: Array.from({ length: xCount }, (_, xIndex) => ({
      x_index: xIndex,
      y_index: yIndex,
      items: emptyXSet.has(xIndex)
        ? []
        : [
            {
              batch_index: 0,
              category: categoryForX(xIndex),
              width: 512,
              height: 768,
              blurhash: MOCK_MODEL_VIEW_BLURHASH,
              meta: {
                seed: String(30_000 + xIndex * 100 + yIndex),
                prompt_hash: `task26-prompt-${xIndex}-${yIndex}`,
                positive_prompt: `task26 prompt ${xIndex}-${yIndex}`,
                y_value: `第 ${yIndex} 行`,
              },
              thumb: {
                webp: {
                  bucket: "public",
                  cache_key: `task26-thumb-${xIndex}-${yIndex}`,
                  key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/thumb_webp.webp`,
                },
              },
              display: {
                webp: {
                  bucket: "public",
                  cache_key: `task26-display-${xIndex}-${yIndex}`,
                  key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/display_webp.webp`,
                },
              },
            },
          ],
    })),
  };
}

async function installTask26RowOverride(
  page: Page,
  options: {
    xCount: number;
    categoryForX?: (xIndex: number) => string;
    emptyXIndexes?: number[];
    buildPayload?: (yIndex: number) => unknown;
    onRequest?: (yIndex: number) => void | Promise<void>;
  },
) {
  const releaseBase = `runs/${MOCK_MODEL_VIEW_RUN_DIR}/view/v2/${MOCK_MODEL_VIEW_RELEASE_ID}`;
  await page.route(
    new RegExp(`/${releaseBase}/rows/public/\\d+\\.json(\\?.*)?$`),
    async (route) => {
      const match = route.request().url().match(PUBLIC_ROW_URL_PATTERN);
      const yIndex = match ? Number(match[1]) : 0;
      const resolvedYIndex = Number.isFinite(yIndex) ? yIndex : 0;
      await options.onRequest?.(resolvedYIndex);
      await route.fulfill({
        json: options.buildPayload
          ? options.buildPayload(resolvedYIndex)
          : buildTask26RowPayload({
              yIndex: resolvedYIndex,
              xCount: options.xCount,
              categoryForX: options.categoryForX,
              emptyXIndexes: options.emptyXIndexes,
            }),
      });
    },
  );
}

function buildLockedBootstrap(rowCount: number) {
  const yIndexes = Array.from({ length: rowCount }, (_, index) => index);
  const yLabels = yIndexes.map((yIndex) => `第 ${yIndex} 行`);
  return {
    run: {
      run_id: "task26-locked-run-id",
      created_at: "2026-07-19T00:00:00.000Z",
      run_dir: MOCK_MODEL_VIEW_RUN_DIR,
      selection: { total_cells: TWO_SCENES.length * rowCount },
      model: {
        name: "Task 26 Locked Model",
        description: {
          zh: "锁定态测试数据。",
          en: "Locked-state test data.",
        },
      },
      workflow: null,
    },
    xLabels: TWO_SCENES.map((scene) => scene.description.zh),
    yLabels,
    x_columns: TWO_SCENES.map((scene) => ({
      type: scene.type,
      description: scene.description,
    })),
    y_indexes: yIndexes,
    y_labels: yLabels,
    prompts: [],
    blurhash_cells: yIndexes.flatMap((yIndex) =>
      TWO_SCENES.map((_, xIndex) => ({
        x_index: xIndex,
        y_index: yIndex,
        batch_index: 0,
        category: xIndex === 1 ? "nsfw" : "normal",
        width: 512,
        height: 768,
        blurhash: MOCK_MODEL_VIEW_BLURHASH,
      })),
    ),
  };
}

function buildBatchBootstrap() {
  return {
    run: {
      run_id: "task26-batch-run-id",
      created_at: "2026-07-19T00:00:00.000Z",
      run_dir: MOCK_MODEL_VIEW_RUN_DIR,
      selection: { total_cells: TWO_SCENES.length },
      model: {
        name: "Task 26 Batch Model",
        description: {
          zh: "多 batch 切换测试数据。",
          en: "Multi-batch switching test data.",
        },
      },
      workflow: null,
    },
    xLabels: TWO_SCENES.map((scene) => scene.description.zh),
    yLabels: ["第 0 行"],
    x_columns: TWO_SCENES.map((scene) => ({
      type: scene.type,
      description: scene.description,
    })),
    y_indexes: [0],
    y_labels: ["第 0 行"],
    prompts: [
      {
        id: 1,
        prompt_hash: "task26-batch-hash-0-0",
        positive_prompt: "Prompt Batch 0",
      },
      {
        id: 2,
        prompt_hash: "task26-batch-hash-0-1",
        positive_prompt: "Prompt Batch 1",
      },
      {
        id: 3,
        prompt_hash: "task26-batch-hash-1-0",
        positive_prompt: "Next Scene Batch 0",
      },
      {
        id: 4,
        prompt_hash: "task26-batch-hash-1-1",
        positive_prompt: "Next Scene Batch 1",
      },
    ],
    blurhash_cells: [0, 1].map((xIndex) => ({
      x_index: xIndex,
      y_index: 0,
      batch_index: 0,
      category: "normal",
      width: 512,
      height: 768,
      blurhash: MOCK_MODEL_VIEW_BLURHASH,
    })),
  };
}

function buildBatchRowPayload(yIndex: number) {
  return {
    run_dir: MOCK_MODEL_VIEW_RUN_DIR,
    y_index: yIndex,
    cells: [0, 1].map((xIndex) => ({
      x_index: xIndex,
      y_index: yIndex,
      items: [0, 1].map((batchIndex) => {
        const nextScene = xIndex === 1;
        const prompt = nextScene
          ? `Next Scene Batch ${batchIndex}`
          : `Prompt Batch ${batchIndex}`;
        const seed = nextScene
          ? batchIndex === 0
            ? "3003"
            : "4004"
          : batchIndex === 0
            ? "1001"
            : "2002";
        return {
          batch_index: batchIndex,
          category: "normal",
          width: 512,
          height: 768,
          blurhash: MOCK_MODEL_VIEW_BLURHASH,
          meta: {
            seed,
            prompt_id: 1 + xIndex * 2 + batchIndex,
            prompt_hash: `task26-batch-hash-${xIndex}-${batchIndex}`,
            positive_prompt: prompt,
            y_value: `第 ${yIndex} 行`,
          },
          thumb: {
            webp: {
              bucket: "public",
              cache_key: `task26-batch-thumb-${xIndex}-${yIndex}-${batchIndex}`,
              key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/batch${batchIndex}/thumb_webp.webp`,
            },
          },
          display: {
            webp: {
              bucket: "public",
              cache_key: `task26-batch-display-${xIndex}-${yIndex}-${batchIndex}`,
              key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/batch${batchIndex}/display_webp.webp`,
            },
          },
        };
      }),
    })),
  };
}

const PRIVATE_MEDIA_PROOF = "task26-private-proof";
const PRIVATE_GRANT_OLD = "task26-grant-old";
const PRIVATE_GRANT_NEW = "task26-grant-new";

function buildPrivateDisplayRowPayload(yIndex: number) {
  return {
    run_dir: MOCK_MODEL_VIEW_RUN_DIR,
    y_index: yIndex,
    cells: [0, 1].map((xIndex) => ({
      x_index: xIndex,
      y_index: yIndex,
      items: [
        {
          batch_index: 0,
          category: "normal",
          width: 512,
          height: 768,
          blurhash: MOCK_MODEL_VIEW_BLURHASH,
          meta: {
            seed: "777",
            prompt_id: null,
            prompt_hash: "task26-private-hash",
            positive_prompt: "private proof prompt",
            y_value: `第 ${yIndex} 行`,
          },
          thumb: {
            webp: {
              bucket: "public",
              cache_key: `task26-private-thumb-${xIndex}-${yIndex}`,
              key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/thumb_webp.webp`,
            },
          },
          display: {
            webp: {
              bucket: "private",
              cache_key: `task26-private-display-${xIndex}-${yIndex}`,
              key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/display_webp.webp`,
            },
          },
          private_key_proof: PRIVATE_MEDIA_PROOF,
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
    id: "e2e-task26-mock-user",
    aud: "authenticated",
    role: "authenticated",
    email: "task26-mock@example.com",
    email_confirmed_at: new Date(nowSeconds * 1000).toISOString(),
    phone: "",
    confirmed_at: new Date(nowSeconds * 1000).toISOString(),
    last_sign_in_at: new Date(nowSeconds * 1000).toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "Task26 Mock" },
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

test.describe("task 26: 首页预览与模型详情入口隔离", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  for (const locale of ["zh", "en"] as const) {
    test(`${locale} 首页缩略图预览使用共享查看器、无模型详情控件，滑动/轻触不离开首页，关闭/Escape 恢复滚动与焦点`, async ({
      page,
    }) => {
      test.slow();
      await expectHomeFixture(page, locale);

      const previewButton = page
        .locator(`main a[href*="/models/${HOME_RUN_DIR}"]`)
        .getByTestId("homepage-thumb-preview-btn")
        .first();
      await expect(previewButton).toBeVisible();
      await previewButton.scrollIntoViewIfNeeded();
      await waitForAnimationFrames(page, 2);
      const scrollBefore = await readMainScrollTop(page);
      expect(scrollBefore, "打开预览前首页应处于已滚动位置").toBeGreaterThan(0);

      await previewButton.tap();
      const dialog = homePreviewDialog(page);
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute("data-viewer-source", "home");
      await expect(page).toHaveURL(new RegExp(`/${locale}/?$`));

      await expect(page.locator(VIEWER_SOURCE_SELECTOR)).toHaveCount(0);
      await expect(page.getByTestId("viewer-info-panel")).toHaveCount(0);
      await expect(page.getByTestId("viewer-bottom-bar")).toHaveCount(0);

      const viewerImages = await dialog
        .locator("img")
        .evaluateAll((images) => images.map((image) => image.getAttribute("src") ?? ""));
      expect(viewerImages.length).toBeGreaterThan(0);
      for (const src of viewerImages) {
        expect(src, "首页预览应使用主页缩略图 /media/card/").toMatch(
          /\/runs\/e2e-in-progress-run\/media\/card\//,
        );
        expect(src, "首页预览不应使用封面图").not.toMatch(/\/media\/cover\//);
        expect(src, "首页预览不应使用模型详情展示页缩略图").not.toMatch(
          /\/models\/[^/]+\/media\//,
        );
      }
      await expect(dialog.locator("img").first()).toBeVisible();
      await expect(page.getByTestId("homepage-preview-indicator")).toHaveText(
        /1\s*\/\s*1/,
      );

      await dispatchTouchSwipe(page.getByTestId("viewer-stage"), -140);
      await expect(page).toHaveURL(new RegExp(`/${locale}/?$`));
      await dispatchTouchSwipe(page.getByTestId("viewer-stage"), 140);
      await expect(page).toHaveURL(new RegExp(`/${locale}/?$`));
      await expect(dialog).toBeVisible();

      await tapViewerStage(page);
      await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "false");
      const topBar = page.getByTestId("viewer-top-bar");
      await expect(topBar).toHaveAttribute("aria-hidden", "true");
      await expect
        .poll(() => topBar.evaluate((element) => getComputedStyle(element).pointerEvents))
        .toBe("none");
      await expect
        .poll(() =>
          topBar.evaluate((element) => Number(getComputedStyle(element).opacity)),
        )
        .toBe(0);

      await tapViewerStage(page);
      await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
      await expect(topBar).toHaveAttribute("aria-hidden", "false");

      await page.getByTestId("homepage-preview-close").tap();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(new RegExp(`/${locale}/?$`));
      await expect(previewButton).toBeFocused();
      expect(Math.abs((await readMainScrollTop(page)) - scrollBefore)).toBeLessThanOrEqual(2);

      await previewButton.tap();
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(new RegExp(`/${locale}/?$`));
      await expect(previewButton).toBeFocused();
      expect(Math.abs((await readMainScrollTop(page)) - scrollBefore)).toBeLessThanOrEqual(2);

      const title = page
        .locator("main")
        .getByRole("heading", { name: HOME_MODEL_NAME })
        .first();
      await title.click();
      await expect(page).toHaveURL(
        new RegExp(`/${locale}/models/${HOME_RUN_DIR}/?$`),
      );

      await page.goto(`/${locale}`);
      await expect(page.locator('main a[href*="/models/"]')).toHaveCount(2);
      const cover = page.locator(`main img[alt="${HOME_MODEL_NAME}"]`).first();
      await expect(cover).toBeVisible();
      await cover.click({ force: true });
      await expect(page).toHaveURL(
        new RegExp(`/${locale}/models/${HOME_RUN_DIR}/?$`),
      );
    });
  }
});

test.describe("task 26: 模型详情共享查看器双轴导航（触摸设备）", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("固定画师切场景：显式按钮、触摸滑动与键盘方向键精准切换图片与 Prompt/Seed", async ({
    page,
  }) => {
    test.slow();
    const rowCount = 40;
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount,
      buildImageBody: buildSceneSvg,
    });
    await installTask26RowOverride(page, { xCount: FOUR_SCENES.length });
    await gotoModelDetail(page);

    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    await cellOpenButton(page, 0).tap();
    await expect(cellDialog(page)).toBeVisible();
    await expect(cellDialog(page)).toHaveAttribute(
      "data-viewer-source",
      "model-detail",
    );
    await expect(page.getByTestId("viewer-axis-scene")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("viewer-axis-artist")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(cellDialog(page)).toHaveAttribute("data-viewer-axis", "scene");

    await ensureViewerInfoOpen(page);

    await expectViewerCell(page, {
      xIndex: 0,
      yIndex: 0,
      sceneIndex: 0,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "暖阳街景",
      artistLine: 1,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 0-0", seed: "30000" });
    const artistBefore = await page
      .getByTestId("viewer-current-artist")
      .textContent();

    // 显式下一场景按钮
    await page.getByTestId("viewer-next-btn").tap();
    await expectViewerCell(page, {
      xIndex: 1,
      yIndex: 0,
      sceneIndex: 1,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "霓虹夜巷",
      artistLine: 1,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 1-0", seed: "30100" });
    expect(await page.getByTestId("viewer-current-artist").textContent()).toBe(
      artistBefore,
    );

    // 触摸左滑切到下一场景
    await dispatchTouchSwipe(page.getByTestId("viewer-stage"), -140);
    await expectViewerCell(page, {
      xIndex: 2,
      yIndex: 0,
      sceneIndex: 2,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "晨雾森林",
      artistLine: 1,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 2-0", seed: "30200" });

    // 触摸右滑返回上一场景
    await dispatchTouchSwipe(page.getByTestId("viewer-stage"), 140);
    await expectViewerCell(page, {
      xIndex: 1,
      yIndex: 0,
      sceneIndex: 1,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "霓虹夜巷",
      artistLine: 1,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 1-0", seed: "30100" });

    // 键盘 ArrowRight / ArrowLeft
    await page.keyboard.press("ArrowRight");
    await expectViewerCell(page, {
      xIndex: 2,
      yIndex: 0,
      sceneIndex: 2,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "晨雾森林",
      artistLine: 1,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 2-0", seed: "30200" });

    await page.keyboard.press("ArrowLeft");
    await expectViewerCell(page, {
      xIndex: 1,
      yIndex: 0,
      sceneIndex: 1,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "霓虹夜巷",
      artistLine: 1,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 1-0", seed: "30100" });

    // 显式上一场景按钮回到初始场景，首场景时上一按钮禁用
    await page.getByTestId("viewer-prev-btn").tap();
    await expectViewerCell(page, {
      xIndex: 0,
      yIndex: 0,
      sceneIndex: 0,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "暖阳街景",
      artistLine: 1,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 0-0", seed: "30000" });
    await expect(page.getByTestId("viewer-prev-btn")).toBeDisabled();
  });

  test("固定场景切画师串：轴切换、按钮/触摸/方向键切换，未缓存行按需请求并就绪后展示", async ({
    page,
  }) => {
    test.slow();
    const rowCount = 40;
    const targetYIndex = 15;
    const requestedRows: number[] = [];
    let releaseTargetRow!: () => void;
    const targetRowGate = new Promise<void>((resolve) => {
      releaseTargetRow = resolve;
    });

    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount,
      buildImageBody: buildSceneSvg,
    });
    await installTask26RowOverride(page, {
      xCount: FOUR_SCENES.length,
      onRequest: async (yIndex) => {
        requestedRows.push(yIndex);
        if (yIndex === targetYIndex) {
          await targetRowGate;
        }
      },
    });
    await gotoModelDetail(page);
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(() => requestedRows.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    const initialRequestedRows = new Set(requestedRows);
    expect(
      initialRequestedRows.has(targetYIndex),
      `目标行 ${targetYIndex} 不应在打开查看器前被预缓存`,
    ).toBe(false);

    await cellOpenButton(page, 0).tap();
    await expect(cellDialog(page)).toBeVisible();
    await ensureViewerInfoOpen(page);
    await expectViewerCell(page, {
      xIndex: 0,
      yIndex: 0,
      sceneIndex: 0,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "暖阳街景",
      artistLine: 1,
      artistCount: rowCount,
    });

    // 切换到画师轴
    await page.getByTestId("viewer-axis-artist").tap();
    await expect(page.getByTestId("viewer-axis-artist")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("viewer-axis-scene")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(cellDialog(page)).toHaveAttribute("data-viewer-axis", "artist");

    // 下一画师按钮
    await page.getByTestId("viewer-next-btn").tap();
    await expectViewerCell(page, {
      xIndex: 0,
      yIndex: 1,
      sceneIndex: 0,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "暖阳街景",
      artistLine: 2,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 0-1", seed: "30001" });

    // 触摸左滑切到下一画师
    await dispatchTouchSwipe(page.getByTestId("viewer-stage"), -140);
    await expectViewerCell(page, {
      xIndex: 0,
      yIndex: 2,
      sceneIndex: 0,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "暖阳街景",
      artistLine: 3,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 0-2", seed: "30002" });

    // 键盘 ArrowRight 切到下一画师
    await page.keyboard.press("ArrowRight");
    await expectViewerCell(page, {
      xIndex: 0,
      yIndex: 3,
      sceneIndex: 0,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "暖阳街景",
      artistLine: 4,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, { prompt: "task26 prompt 0-3", seed: "30003" });

    // 继续用按钮向后切换到未预缓存的目标画师行
    for (let line = 5; line <= targetYIndex + 1; line += 1) {
      await page.getByTestId("viewer-next-btn").tap();
      await expect(page.getByTestId("viewer-current-artist")).toContainText(
        `#${line}/${rowCount}`,
      );
      await expect(page.getByTestId("viewer-current-scene")).toContainText(
        "1/4",
      );
    }

    // 目标行请求已自动发出，未就绪前展示加载态而非旧图
    await expect
      .poll(
        () => requestedRows.filter((value) => value === targetYIndex).length,
        { timeout: 10_000 },
      )
      .toBe(1);
    await expect(page.getByTestId("viewer-state-loading")).toBeVisible();
    await expect(
      cellDialog(page).getByTestId("cell-dialog-display-image"),
    ).toHaveCount(0);

    releaseTargetRow();
    await expectViewerCell(page, {
      xIndex: 0,
      yIndex: targetYIndex,
      sceneIndex: 0,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "暖阳街景",
      artistLine: targetYIndex + 1,
      artistCount: rowCount,
    });
    await expectViewerInfo(page, {
      prompt: `task26 prompt 0-${targetYIndex}`,
      seed: String(30_000 + targetYIndex),
    });

    // 方向键回退到上一画师保持场景不变
    await page.keyboard.press("ArrowLeft");
    await expectViewerCell(page, {
      xIndex: 0,
      yIndex: targetYIndex - 1,
      sceneIndex: 0,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "暖阳街景",
      artistLine: targetYIndex,
      artistCount: rowCount,
    });

    // 切回场景轴后，画师保持当前行、场景推进
    await page.getByTestId("viewer-axis-scene").tap();
    await expect(cellDialog(page)).toHaveAttribute("data-viewer-axis", "scene");
    await page.getByTestId("viewer-next-btn").tap();
    await expectViewerCell(page, {
      xIndex: 1,
      yIndex: targetYIndex - 1,
      sceneIndex: 1,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "霓虹夜巷",
      artistLine: targetYIndex,
      artistCount: rowCount,
    });
  });

  test("轻触舞台显隐控制层，工具栏按钮不误隐藏，隐藏后 Escape/ArrowRight/Tab 行为正确", async ({
    page,
  }) => {
    test.slow();
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 20,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await cellOpenButton(page, 0).tap();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");

    const topBar = page.getByTestId("viewer-top-bar");
    await tapViewerStage(page);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "false");
    await expect(topBar).toHaveAttribute("aria-hidden", "true");
    await expect
      .poll(() => topBar.evaluate((element) => getComputedStyle(element).pointerEvents))
      .toBe("none");
    await expect
      .poll(() =>
        topBar.evaluate((element) => Number(getComputedStyle(element).opacity)),
      )
      .toBe(0);

    await tapViewerStage(page);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expect(topBar).toHaveAttribute("aria-hidden", "false");

    // 点击工具栏 / 底部控制按钮不误隐藏控制层
    await page.getByTestId("viewer-info-toggle").click();
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await page.getByTestId("viewer-axis-artist").click();
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await page.getByTestId("viewer-next-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#2/20",
    );

    // 控制层隐藏状态下 Escape 直接关闭
    await tapViewerStage(page);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "false");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // ArrowRight 恢复控制层并执行当前轴切换
    await cellOpenButton(page, 0).tap();
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await page.getByTestId("viewer-info-toggle").click();
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await tapViewerStage(page);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "false");
    await page.keyboard.press("ArrowRight");
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expect(page.getByTestId("viewer-current-scene")).toContainText("2/4");

    // Tab 恢复控制层
    await tapViewerStage(page);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "false");
    await page.keyboard.press("Tab");
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("窄屏单列关闭恢复：点击/触摸关闭按钮与 Escape 均恢复场景、滚动位置、URL 与原触发焦点", async ({
    page,
  }) => {
    test.slow();
    const rowCount = 40;
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page, "zh", "?scene=1#16");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await waitForVisibleRowIncluding(page, 15);
    await expect(cellOpenButton(page, 15)).toBeVisible({ timeout: 10_000 });
    await cellOpenButton(page, 15).scrollIntoViewIfNeeded();
    await waitForAnimationFrames(page, 3);

    const scrollBefore = await readGridScroll(page);
    expect(scrollBefore.top).toBeGreaterThan(0);

    const closeAndAssertRestored = async () => {
      await expect(cellDialog(page)).toBeHidden();
      await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
      const url = new URL(page.url());
      expect(url.searchParams.get("scene")).toBe("1");
      expect(url.hash).toBe("#16");
      const scrollAfter = await readGridScroll(page);
      expect(Math.abs(scrollAfter.top - scrollBefore.top)).toBeLessThanOrEqual(2);
      await expectTriggerFocusRestored(page, 15);
    };

    // 点击/触摸关闭按钮路径
    await cellOpenButton(page, 15).tap();
    await expect(cellDialog(page)).toBeVisible();
    expect(
      Math.abs((await readGridScroll(page)).top - scrollBefore.top),
    ).toBeLessThanOrEqual(2);
    await expectViewerCell(page, {
      xIndex: 1,
      yIndex: 15,
      sceneIndex: 1,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "霓虹夜巷",
      artistLine: 16,
      artistCount: rowCount,
    });
    await page.getByTestId("viewer-next-btn").tap();
    await expectViewerCell(page, {
      xIndex: 2,
      yIndex: 15,
      sceneIndex: 2,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "晨雾森林",
      artistLine: 16,
      artistCount: rowCount,
    });
    await page.getByTestId("viewer-axis-artist").tap();
    await page.getByTestId("viewer-next-btn").tap();
    await page.getByTestId("viewer-next-btn").tap();
    await expectViewerCell(page, {
      xIndex: 2,
      yIndex: 17,
      sceneIndex: 2,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "晨雾森林",
      artistLine: 18,
      artistCount: rowCount,
    });
    await page.getByTestId("viewer-close-btn").tap();
    await closeAndAssertRestored();

    // 键盘 Escape 路径
    await cellOpenButton(page, 15).tap();
    await expect(cellDialog(page)).toBeVisible();
    await page.getByTestId("viewer-next-btn").tap();
    await page.getByTestId("viewer-next-btn").tap();
    await page.getByTestId("viewer-axis-artist").tap();
    await page.getByTestId("viewer-next-btn").tap();
    await page.keyboard.press("Escape");
    await closeAndAssertRestored();
  });
});

test.describe("task 26: 关闭恢复（宽屏与横竖屏旋转）", () => {
  test("宽屏矩阵关闭后恢复 scrollTop/scrollLeft、场景与触发焦点", async ({
    page,
  }) => {
    test.slow();
    const rowCount = 40;
    await page.setViewportSize({ width: 1440, height: 900 });
    await installModelViewMock(page, {
      xColumns: EIGHT_SCENES,
      rowCount,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");

    const rowHeight = await readRowHeight(page);
    const targetYIndex = 25;
    await setGridScroll(page, {
      top: rowHeight * targetYIndex + 12,
      left: 220,
    });
    await waitForRowMounted(page, targetYIndex);
    const targetRow = page.locator(
      `[data-testid="run-grid-row"][data-row-index="${targetYIndex}"]`,
    );
    const trigger = targetRow
      .locator('button[aria-label="打开单元格预览"]')
      .nth(2);
    await expect(trigger).toBeVisible({ timeout: 10_000 });
    await waitForAnimationFrames(page, 3);

    const scrollBefore = await readGridScroll(page);
    expect(scrollBefore.top).toBeGreaterThan(0);
    expect(scrollBefore.left).toBeGreaterThan(0);
    expect(scrollBefore.scrollWidth).toBeGreaterThan(scrollBefore.clientWidth);

    await trigger.click();
    await expect(cellDialog(page)).toBeVisible();
    await expectViewerCell(page, {
      xIndex: 2,
      yIndex: targetYIndex,
      sceneIndex: 2,
      sceneCount: EIGHT_SCENES.length,
      sceneLabel: "晨雾森林",
      artistLine: targetYIndex + 1,
      artistCount: rowCount,
    });

    await page.getByTestId("viewer-next-btn").click();
    await expectViewerCell(page, {
      xIndex: 3,
      yIndex: targetYIndex,
      sceneIndex: 3,
      sceneCount: EIGHT_SCENES.length,
      sceneLabel: "雪原极光",
      artistLine: targetYIndex + 1,
      artistCount: rowCount,
    });
    await page.getByTestId("viewer-axis-artist").click();
    await page.getByTestId("viewer-next-btn").click();
    await page.getByTestId("viewer-next-btn").click();
    await expectViewerCell(page, {
      xIndex: 3,
      yIndex: targetYIndex + 2,
      sceneIndex: 3,
      sceneCount: EIGHT_SCENES.length,
      sceneLabel: "雪原极光",
      artistLine: targetYIndex + 3,
      artistCount: rowCount,
    });

    await page.keyboard.press("Escape");
    await expect(cellDialog(page)).toBeHidden();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");
    const scrollAfter = await readGridScroll(page);
    expect(Math.abs(scrollAfter.top - scrollBefore.top)).toBeLessThanOrEqual(2);
    expect(Math.abs(scrollAfter.left - scrollBefore.left)).toBeLessThanOrEqual(2);
    await expectTriggerFocusRestored(page, targetYIndex, 2);
  });

  test("打开查看器期间发生横竖屏旋转（390×844 → 844×390），关闭后仍恢复进入前的画师行与场景", async ({
    page,
  }) => {
    test.slow();
    const rowCount = 40;
    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page, "zh", "?scene=2#21");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await waitForVisibleRowIncluding(page, 20);
    await expect(cellOpenButton(page, 20)).toBeVisible({ timeout: 10_000 });

    await cellOpenButton(page, 20).click();
    await expect(cellDialog(page)).toBeVisible();
    await page.getByTestId("viewer-next-btn").click();
    await page.getByTestId("viewer-axis-artist").click();
    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-current-scene")).toContainText("4/4");

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(cellDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(cellDialog(page)).toBeHidden();

    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expect
      .poll(
        async () => {
          const range = await getVisibleRowRange(page);
          if (!range || range.min === null || range.max === null) return null;
          return range.min <= 20 && range.max >= 20;
        },
        { timeout: 10_000, message: "旋转关闭后仍应恢复进入前的第 20 行" },
      )
      .toBe(true);
    const url = new URL(page.url());
    expect(url.searchParams.get("scene")).toBe("2");
    expect(url.hash).toBe("#21");
  });

  test("从双列画廊右侧 #22 打开查看器，旋转后关闭仍精确恢复 #22", async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 40,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page, "zh", "?scene=2#22");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await waitForVisibleRowIncluding(page, 21);

    const targetRow = page.locator(
      '[data-testid="run-grid-row"][data-row-index="21"][data-line-number="22"]',
    );
    await expect(targetRow).toBeVisible();
    await expect(targetRow.getByTestId("run-grid-gallery-line-number")).toHaveText(
      "#22",
    );
    await cellOpenButton(page, 21).click();
    await expect(cellDialog(page)).toBeVisible();
    await expectViewerCell(page, {
      xIndex: 2,
      yIndex: 21,
      sceneIndex: 2,
      sceneCount: FOUR_SCENES.length,
      sceneLabel: "晨雾森林",
      artistLine: 22,
      artistCount: 40,
    });

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(cellDialog(page)).toBeVisible();
    await page.getByTestId("viewer-close-btn").click();
    await expect(cellDialog(page)).toBeHidden();

    await expect
      .poll(
        async () => {
          const range = await getVisibleRowRange(page);
          if (!range || range.min === null || range.max === null) return false;
          return range.min <= 21 && range.max >= 21;
        },
        { timeout: 10_000, message: "右侧卡片旋转关闭后应恢复 #22，而非 pair 左侧 #21" },
      )
      .toBe(true);
    expect(new URL(page.url()).hash).toBe("#22");
    await expectTriggerFocusRestored(page, 21, 2);
    await expect(
      page.locator('[data-testid="run-grid-row"][data-row-index="21"]'),
    ).toBeVisible();
  });
});

test.describe("task 26: 锁定态与按需加载守卫", () => {
  test("未登录查看锁定格展示登录态且不请求锁定格 thumb/display，点击登录关闭查看器并弹出登录弹窗", async ({
    page,
  }) => {
    test.slow();
    const rowCount = 10;
    const displayRequests: string[] = [];
    const lockedMediaRequests: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (DISPLAY_VARIANT_URL_PATTERN.test(url)) {
        displayRequests.push(url);
      }
      if (/\/media\/1-0\/(?:thumb|display)_webp\.webp/.test(url)) {
        lockedMediaRequests.push(url);
      }
    });

    await installModelViewMock(page, {
      xColumns: TWO_SCENES,
      rowCount,
      buildImageBody: buildSceneSvg,
    });
    const releaseBase = `runs/${MOCK_MODEL_VIEW_RUN_DIR}/view/v2/${MOCK_MODEL_VIEW_RELEASE_ID}`;
    await page.route(
      new RegExp(`/${releaseBase}/bootstrap\\.sfw\\.json(\\?.*)?$`),
      async (route) => {
        await route.fulfill({ json: buildLockedBootstrap(rowCount) });
      },
    );
    await installTask26RowOverride(page, {
      xCount: TWO_SCENES.length,
      categoryForX: (xIndex) => (xIndex === 1 ? "nsfw" : "normal"),
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    await waitForAnimationFrames(page, 3);

    expect(displayRequests, "打开查看器前不应请求 display").toEqual([]);
    expect(lockedMediaRequests).toEqual([]);
    await expect(
      page.locator('img[src*="/media/1-0/"]'),
      "打开查看器前不应渲染锁定格图片",
    ).toHaveCount(0);

    await cellOpenButton(page, 0).click();
    await expect(cellDialog(page)).toBeVisible();
    await expect
      .poll(() => displayRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    for (const url of displayRequests) {
      expect(url).toMatch(/\/media\/0-0\/display_webp\.webp/);
    }
    await expect(cellDialog(page).getByTestId("cell-dialog-display-image")).toHaveAttribute(
      "src",
      /\/media\/0-0\/display_webp\.webp/,
    );

    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-locked-login-btn")).toBeVisible();
    await expect(page.getByTestId("viewer-current-scene")).toContainText("2/2");
    await expect(
      cellDialog(page).getByTestId("cell-dialog-display-image"),
    ).toHaveCount(0);
    await waitForAnimationFrames(page, 3);

    for (const url of displayRequests) {
      expect(url).toMatch(/\/media\/0-0\/display_webp\.webp/);
    }
    expect(
      lockedMediaRequests,
      "锁定格不应发起 thumb/display 请求",
    ).toEqual([]);
    await expect(
      page.locator('img[src*="/media/1-0/"]'),
      "页面中不应出现锁定格图片 URL",
    ).toHaveCount(0);
    const lockedImageCount = await page.locator("img").evaluateAll((images) =>
      images.filter((image) =>
        (image.getAttribute("src") ?? "").includes("/media/1-0/"),
      ).length,
    );
    expect(lockedImageCount, "页面中不应出现锁定格图片 URL").toBe(0);

    await page.getByTestId("viewer-locked-login-btn").click();
    await expect(cellDialog(page)).toBeHidden();
    const loginDialog = page.getByTestId("auth-login-dialog");
    await expect(loginDialog).toBeVisible();
    await expect(
      loginDialog.getByRole("button", { name: /GitHub/ }),
    ).toBeVisible();
  });
});

test.describe("task 26: 八视口、双语言、缩放与键盘焦点", () => {
  for (const locale of ["zh", "en"] as const) {
    test(`${locale} 八视口下模型详情查看器无横向溢出、核心按钮在视口内且热区 ≥ 44px`, async ({
      page,
    }) => {
      test.slow();
      await installModelViewMock(page, {
        xColumns: FOUR_SCENES,
        rowCount: 20,
        buildImageBody: buildSceneSvg,
      });

      for (const viewport of EIGHT_VIEWPORTS) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });
        await gotoModelDetail(page, locale);
        await expectNoHorizontalOverflow(
          page,
          `${locale} 模型详情 ${viewport.name}`,
        );

        const openButton = cellOpenButton(page, 0);
        await expect(openButton).toBeVisible({ timeout: 10_000 });
        await openButton.click();
        await expect(cellDialog(page)).toBeVisible();
        await expect(cellDialog(page)).toHaveAttribute(
          "data-viewer-source",
          "model-detail",
        );
        await expectNoHorizontalOverflow(
          page,
          `${locale} 模型详情查看器 ${viewport.name}`,
        );
        await assertModelViewerCoreControls(page, viewport);
        const displayImage = cellDialog(page).getByTestId(
          "cell-dialog-display-image",
        );
        await expect(displayImage).toBeVisible({ timeout: 10_000 });
        await expectWithinViewportAndTouchTarget(
          displayImage,
          `${locale} 查看器图片 ${viewport.name}`,
          viewport,
        );
        await page.keyboard.press("Escape");
        await expect(cellDialog(page)).toBeHidden();
      }
    });

    test(`${locale} 八视口下首页查看器无横向溢出且关闭按钮在视口内热区 ≥ 44px`, async ({
      page,
    }) => {
      test.slow();
      await expectHomeFixture(page, locale);

      for (const viewport of EIGHT_VIEWPORTS) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });
        await waitForAnimationFrames(page);
        await expectNoHorizontalOverflow(
          page,
          `${locale} 首页 ${viewport.name}`,
        );
        const previewButton = page
          .locator(`main a[href*="/models/${HOME_RUN_DIR}"]`)
          .getByTestId("homepage-thumb-preview-btn")
          .first();
        await expect(previewButton).toBeVisible();
        await previewButton.click();
        const dialog = homePreviewDialog(page);
        await expect(dialog).toBeVisible();
        await expect(dialog).toHaveAttribute("data-viewer-source", "home");
        await expectNoHorizontalOverflow(
          page,
          `${locale} 首页查看器 ${viewport.name}`,
        );
        await expectWithinViewportAndTouchTarget(
          page.getByTestId("homepage-preview-close"),
          `${locale} 首页查看器关闭按钮 ${viewport.name}`,
          viewport,
        );
        await expect(page.locator(VIEWER_SOURCE_SELECTOR)).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      }
    });

    test(`${locale} 390×844 下 150% 字号缩放查看器核心按钮可见可达且无横向溢出`, async ({
      page,
    }) => {
      test.slow();
      const viewport = { width: 390, height: 844 };
      await page.setViewportSize(viewport);
      await installModelViewMock(page, {
        xColumns: FOUR_SCENES,
        rowCount: 20,
        buildImageBody: buildSceneSvg,
      });
      await gotoModelDetail(page, locale);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "150%";
      });
      await waitForAnimationFrames(page, 2);
      await expectNoHorizontalOverflow(page, `${locale} 150% 缩放模型详情`);

      await cellOpenButton(page, 0).click();
      await expect(cellDialog(page)).toBeVisible();
      await expectNoHorizontalOverflow(
        page,
        `${locale} 150% 缩放查看器`,
      );
      await assertModelViewerCoreControls(page, viewport);
      const image = cellDialog(page).getByTestId("cell-dialog-display-image");
      await expect(image).toBeVisible({ timeout: 10_000 });
      await expectWithinViewportAndTouchTarget(
        image,
        `${locale} 150% 缩放查看器图片`,
        viewport,
      );
      await page.keyboard.press("Tab");
      const activeInfo = await readActiveElementInfo(page);
      expect(activeInfo, "Tab 后应有聚焦元素").not.toBeNull();
      expect(activeInfo!.matchesFocusVisible).toBe(true);
      expect(
        activeInfo!.outlineVisible || activeInfo!.ringVisible,
        "聚焦元素应有可见焦点样式",
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(cellDialog(page)).toBeHidden();
    });

    test(`${locale} 键盘 Tab 可依次到达查看器核心控件且具备可见 :focus-visible 焦点样式`, async ({
      page,
    }) => {
      test.slow();
      await page.setViewportSize({ width: 390, height: 844 });
      await installModelViewMock(page, {
        xColumns: FOUR_SCENES,
        rowCount: 20,
        buildImageBody: buildSceneSvg,
      });
      await gotoModelDetail(page, locale);
      await cellOpenButton(page, 0).click();
      await expect(cellDialog(page)).toBeVisible();
      await expect(
        cellDialog(page).getByTestId("cell-dialog-display-image"),
      ).toHaveClass(/opacity-100/, { timeout: 10_000 });
      // 切到第二场景，确保上一/下一按钮均为可用可聚焦状态
      await page.getByTestId("viewer-next-btn").click();
      await expect(page.getByTestId("viewer-current-scene")).toContainText(
        "2/4",
      );
      await expect(page.getByTestId("viewer-prev-btn")).toBeEnabled();

      const expectedIds = [
        "viewer-close-btn",
        "viewer-info-toggle",
        "viewer-prev-btn",
        "viewer-next-btn",
        "viewer-axis-scene",
        "viewer-axis-artist",
      ];
      const seen = new Set<string>();
      for (let step = 0; step < 24; step += 1) {
        if (expectedIds.every((id) => seen.has(id))) break;
        await page.keyboard.press("Tab");
        const active = await readActiveElementInfo(page);
        if (!active) continue;
        if (active.testId && expectedIds.includes(active.testId)) {
          seen.add(active.testId);
          expect(
            active.matchesFocusVisible,
            `${locale} ${active.testId} 应匹配 :focus-visible`,
          ).toBe(true);
          expect(
            active.outlineVisible || active.ringVisible,
            `${locale} ${active.testId} 应有可见焦点样式`,
          ).toBe(true);
        }
      }
      expect(
        expectedIds.filter((id) => !seen.has(id)),
        `${locale} Tab 未到达的核心控件`,
      ).toEqual([]);
    });
  }
});

test.describe("task 26: 首页多张主页缩略图切换", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("已完结卡片 3 张主页缩略图在共享查看器内用按钮/滑动/键盘循环切换且不跳转详情", async ({
    page,
  }) => {
    test.slow();
    await page.route(
      /\/runs\/e2e-complete-run\/media\/card\/.*\.webp(?:\?.*)?$/,
      async (route) => {
        const url = route.request().url();
        const match = url.match(/card_(\d)_(?:display|thumb)_webp\.webp/);
        const cardIndex = match ? match[1] : "0";
        const fill =
          SCENE_FILLS[Number(cardIndex) % SCENE_FILLS.length] ?? "#7c8799";
        const body = [
          '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"',
          ' viewBox="0 0 320 480">',
          `<rect width="320" height="480" fill="${fill}"/>`,
          `<text x="20" y="64" font-size="28" fill="#ffffff">card-${cardIndex}</text>`,
          "</svg>",
        ].join("");
        await route.fulfill({
          status: 200,
          contentType: "image/svg+xml",
          body,
        });
      },
    );

    await expectHomeFixture(page, "zh");
    const completeCard = page.locator(
      'main a[href*="/models/e2e-complete-run"]',
    );
    await expect(completeCard).toBeVisible({ timeout: 10_000 });
    const previewButton = completeCard
      .getByTestId("homepage-thumb-preview-btn")
      .first();
    await expect(previewButton).toBeVisible();
    await previewButton.scrollIntoViewIfNeeded();
    await waitForAnimationFrames(page, 2);
    await previewButton.tap();

    const dialog = homePreviewDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-viewer-source", "home");
    await expect(page).toHaveURL(/\/zh\/?$/);
    await expect(page.locator(VIEWER_SOURCE_SELECTOR)).toHaveCount(0);
    await expect(page.getByTestId("viewer-bottom-bar")).toHaveCount(0);

    const indicator = page.getByTestId("homepage-preview-indicator");
    const image = dialog.locator("img");
    await expect(image).toHaveCount(1);

    const expectActiveCard = async (cardIndex: number, position: number) => {
      await expect(indicator).toHaveText(
        new RegExp(`^${position}\\s*/\\s*3$`),
      );
      await expect(image).toHaveAttribute(
        "src",
        new RegExp(
          `/runs/e2e-complete-run/media/card/card_${cardIndex}_display_webp\\.webp$`,
        ),
      );
      await expect(page.locator(VIEWER_SOURCE_SELECTOR)).toHaveCount(0);
      await expect(page).toHaveURL(/\/zh\/?$/);
    };

    await expectActiveCard(0, 1);

    // 显式下一张/上一张按钮，含首尾循环
    await page.getByTestId("homepage-preview-next").tap();
    await expectActiveCard(1, 2);
    await page.getByTestId("homepage-preview-next").tap();
    await expectActiveCard(2, 3);
    await page.getByTestId("homepage-preview-next").tap();
    await expectActiveCard(0, 1);
    await page.getByTestId("homepage-preview-prev").tap();
    await expectActiveCard(2, 3);

    // 触摸左滑/右滑
    await dispatchTouchSwipe(page.getByTestId("viewer-stage"), -140);
    await expectActiveCard(0, 1);
    await dispatchTouchSwipe(page.getByTestId("viewer-stage"), 140);
    await expectActiveCard(2, 3);

    // 键盘 ArrowRight / ArrowLeft
    await page.keyboard.press("ArrowRight");
    await expectActiveCard(0, 1);
    await page.keyboard.press("ArrowLeft");
    await expectActiveCard(2, 3);

    await page.getByTestId("homepage-preview-close").tap();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/zh\/?$/);
  });
});

test.describe("task 26: 多 batch 同步与切格首帧请求", () => {
  test("切 batch 同步 Prompt/Seed/display，切场景首帧仅请求新场景 batch0 display", async ({
    page,
  }) => {
    test.slow();
    await installModelViewMock(page, {
      xColumns: TWO_SCENES,
      rowCount: 1,
      buildImageBody: buildSceneSvg,
    });
    const releaseBase = `runs/${MOCK_MODEL_VIEW_RUN_DIR}/view/v2/${MOCK_MODEL_VIEW_RELEASE_ID}`;
    await page.route(
      new RegExp(`/${releaseBase}/bootstrap\\.sfw\\.json(\\?.*)?$`),
      async (route) => {
        await route.fulfill({ json: buildBatchBootstrap() });
      },
    );
    await installTask26RowOverride(page, {
      xCount: TWO_SCENES.length,
      buildPayload: buildBatchRowPayload,
    });

    const displayRequests: string[] = [];
    let releaseNextSceneDisplay!: () => void;
    const nextSceneDisplayGate = new Promise<void>((resolve) => {
      releaseNextSceneDisplay = resolve;
    });
    let gatedNextSceneDisplay = false;
    await page.route(
      new RegExp(`/runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/`),
      async (route) => {
        const url = route.request().url();
        const isDisplay = url.endsWith("/display_webp.webp");
        if (isDisplay) {
          displayRequests.push(url);
          if (
            !gatedNextSceneDisplay &&
            url.includes("/media/1-0/batch0/display_webp.webp")
          ) {
            gatedNextSceneDisplay = true;
            await nextSceneDisplayGate;
          }
        }
        const mediaMatch = url.match(
          /\/media\/(\d+)-(\d+)\/batch\d+\/(thumb|display)_webp\.webp$/,
        );
        await route.fulfill({
          status: 200,
          contentType: "image/svg+xml",
          body: buildSceneSvg({
            xIndex: mediaMatch ? Number(mediaMatch[1]) : 0,
            yIndex: mediaMatch ? Number(mediaMatch[2]) : 0,
            variant: mediaMatch && mediaMatch[3] === "display" ? "display" : "thumb",
          }),
        });
      },
    );

    await gotoModelDetail(page);
    const openButton = page.locator(
      '[data-testid="run-grid-preview-open-btn"][data-x-index="0"]',
    );
    await expect(openButton).toBeVisible({ timeout: 10_000 });
    await openButton.click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await ensureViewerInfoOpen(page);

    const displayImage = dialog.getByTestId("cell-dialog-display-image");
    await expect(page.getByTestId("viewer-batch-indicator")).toHaveText("1/2");
    await expect(page.getByTestId("cell-dialog-prompt")).toHaveText(
      "Prompt Batch 0",
    );
    await expect(page.getByTestId("cell-dialog-seed")).toHaveText("1001");
    await expect(displayImage).toHaveAttribute(
      "src",
      /\/media\/0-0\/batch0\/display_webp\.webp$/,
    );
    await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 10_000 });

    await page.getByTestId("viewer-batch-next").click();
    await expect(page.getByTestId("viewer-batch-indicator")).toHaveText("2/2");
    await expect(page.getByTestId("cell-dialog-prompt")).toHaveText(
      "Prompt Batch 1",
    );
    await expect(page.getByTestId("cell-dialog-seed")).toHaveText("2002");
    await expect(displayImage).toHaveAttribute(
      "src",
      /\/media\/0-0\/batch1\/display_webp\.webp$/,
    );
    await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 10_000 });

    // 在 batch 1 时直接切到下一场景：首帧只能用 batch 0
    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-current-scene")).toContainText(
      "2/2",
    );
    await expect(page.getByTestId("viewer-batch-indicator")).toHaveText("1/2");
    await expect(page.getByTestId("cell-dialog-prompt")).toHaveText(
      "Next Scene Batch 0",
    );
    await expect(page.getByTestId("cell-dialog-seed")).toHaveText("3003");
    await expect(displayImage).toHaveAttribute(
      "src",
      /\/media\/1-0\/batch0\/display_webp\.webp$/,
    );
    await expect
      .poll(
        () =>
          displayRequests.filter((url) => url.includes("/media/1-0/")).length,
        { timeout: 10_000 },
      )
      .toBeGreaterThan(0);

    const nextSceneDisplayRequests = displayRequests.filter((url) =>
      url.includes("/media/1-0/"),
    );
    expect(
      nextSceneDisplayRequests.filter((url) => url.includes("/batch1/")),
      "切到新场景首帧不应请求新场景 batch1 display",
    ).toEqual([]);
    expect(
      nextSceneDisplayRequests.every((url) =>
        url.includes("/media/1-0/batch0/display_webp.webp"),
      ),
    ).toBe(true);
    await expect(displayImage).toHaveClass(/opacity-0/);

    releaseNextSceneDisplay();
    await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await waitForAnimationFrames(page, 3);
    expect(
      displayRequests.filter(
        (url) =>
          url.includes("/media/1-0/") && url.includes("/batch1/"),
      ),
      "放行后仍不应出现新场景 batch1 display 请求",
    ).toEqual([]);
  });
});

test.describe("task 26: 行状态覆盖（pending / empty / error）", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("进行中评测空单元格显示 pending、失败行显示 error，且不残留旧图并可前后切换", async ({
    page,
  }) => {
    test.slow();
    await installModelViewMock(page, {
      xColumns: TWO_SCENES,
      rowCount: 3,
      runStatus: "in_progress",
      emptyRowIndexes: [1],
      failedRowIndexes: [2],
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    await cellOpenButton(page, 0).click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    const displayImage = dialog.getByTestId("cell-dialog-display-image");
    await expect(displayImage).toHaveAttribute(
      "src",
      /\/media\/0-0\/display_webp\.webp$/,
    );
    await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 10_000 });

    await page.getByTestId("viewer-axis-artist").click();
    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#2/3",
    );
    const status = page.getByTestId("viewer-state-status");
    await expect(status).toHaveAttribute("data-viewer-state", "pending");
    await expect(status).toContainText("待生成");
    await expect(dialog.locator("img")).toHaveCount(0);

    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#3/3",
    );
    await expect(status).toHaveAttribute("data-viewer-state", "error");
    await expect(status).toContainText("加载失败");
    await expect(dialog.locator("img")).toHaveCount(0);

    await page.getByTestId("viewer-prev-btn").click();
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#2/3",
    );
    await expect(status).toHaveAttribute("data-viewer-state", "pending");
    await expect(dialog.locator("img")).toHaveCount(0);

    await page.getByTestId("viewer-prev-btn").click();
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#1/3",
    );
    await expect(
      dialog.getByTestId("cell-dialog-display-image"),
    ).toHaveAttribute("src", /\/media\/0-0\/display_webp\.webp$/);
    await expect(
      dialog.getByTestId("cell-dialog-display-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(page.getByTestId("viewer-state-status")).toHaveCount(0);
  });

  test("已完结评测空单元格显示 empty（缺失）且不残留旧图、可前后切换", async ({
    page,
  }) => {
    await installModelViewMock(page, {
      xColumns: TWO_SCENES,
      rowCount: 2,
      runStatus: "complete",
      emptyRowIndexes: [1],
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    await cellOpenButton(page, 0).click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByTestId("cell-dialog-display-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });

    await page.getByTestId("viewer-axis-artist").click();
    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#2/2",
    );
    const status = page.getByTestId("viewer-state-status");
    await expect(status).toHaveAttribute("data-viewer-state", "empty");
    await expect(status).toContainText("缺失");
    await expect(dialog.locator("img")).toHaveCount(0);

    await page.getByTestId("viewer-prev-btn").click();
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#1/2",
    );
    await expect(
      dialog.getByTestId("cell-dialog-display-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(page.getByTestId("viewer-state-status")).toHaveCount(0);
  });
});

test.describe("task 26: 非连续 y_indexes 双轴切换", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("固定场景切画师按列表位次递增并请求真实行与媒体路径", async ({
    page,
  }) => {
    test.slow();
    const requestedRowUrls: string[] = [];
    const requestedDisplayUrls: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (/\/rows\/public\/\d+\.json(?:\?.*)?$/.test(url)) {
        requestedRowUrls.push(url);
      }
      if (DISPLAY_VARIANT_URL_PATTERN.test(url)) {
        requestedDisplayUrls.push(url);
      }
    });
    await installModelViewMock(page, {
      xColumns: TWO_SCENES,
      yIndexes: [2, 5, 9, 14],
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-row-count", "4");
    await expect(cellOpenButton(page, 2)).toBeVisible({ timeout: 10_000 });
    await cellOpenButton(page, 2).click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#1/4",
    );
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "第 2 行",
    );
    await expect(
      dialog.getByTestId("cell-dialog-display-image"),
    ).toHaveAttribute("src", /\/media\/0-2\/display_webp\.webp$/);
    await expect(
      dialog.getByTestId("cell-dialog-display-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });

    await page.getByTestId("viewer-axis-artist").click();
    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#2/4",
    );
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "第 5 行",
    );
    await expect(
      dialog.getByTestId("cell-dialog-display-image"),
    ).toHaveAttribute("src", /\/media\/0-5\/display_webp\.webp$/);
    await expect(
      dialog.getByTestId("cell-dialog-display-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });

    expect(
      requestedRowUrls.some((url) =>
        /\/runs\/mock-run-model-view\/view\/v2\/mock-model-view-release\/rows\/public\/5\.json(?:\?.*)?$/.test(
          url,
        ),
      ),
      `应请求真实的 rows/public/5.json，实际：${JSON.stringify(requestedRowUrls)}`,
    ).toBe(true);
    expect(
      requestedDisplayUrls.some((url) =>
        /\/media\/0-5\/display_webp\.webp(?:\?.*)?$/.test(url),
      ),
      `应请求真实的 /media/0-5/display_webp.webp，实际：${JSON.stringify(requestedDisplayUrls)}`,
    ).toBe(true);
  });
});

test.describe("task 26: 聚焦恢复精确列", () => {
  test("矩阵模式 X0 为空时从 X1 打开并在视口变化后关闭仍聚焦对应画廊卡片预览按钮", async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({ width: 1440, height: 900 });
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES.slice(0, 3),
      rowCount: 10,
      buildImageBody: buildSceneSvg,
    });
    await installTask26RowOverride(page, {
      xCount: 3,
      emptyXIndexes: [0],
    });
    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    const trigger = page.locator(
      '[data-testid="run-grid-row"][data-row-index="0"] [data-testid="run-grid-preview-open-btn"][data-x-index="1"]',
    );
    await expect(trigger).toBeVisible({ timeout: 10_000 });
    await trigger.click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByTestId("cell-dialog-display-image"),
    ).toHaveAttribute("src", /\/media\/1-0\/display_webp\.webp$/);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await expect
      .poll(
        async () => {
          const info = await readActiveElementInfo(page);
          if (!info) return null;
          return {
            testId: info.testId,
            xIndex: info.xIndex,
            rowIndex: info.rowIndex,
          };
        },
        { timeout: 5_000, message: "关闭查看器后应聚焦回对应卡片的预览按钮" },
      )
      .toEqual({
        testId: "run-grid-gallery-prompt",
        xIndex: null,
        rowIndex: "0",
      });
  });
});

test.describe("task 26: 私有媒体 proof 与 403 grant 刷新", () => {
  test("登录态私有 display 首次 403 后刷新 grant 并携带 proof 重试 200 成功渲染", async ({
    page,
  }) => {
    test.slow();
    await installModelViewMock(page, {
      xColumns: TWO_SCENES,
      rowCount: 5,
      buildImageBody: buildSceneSvg,
    });
    await installTask26RowOverride(page, {
      xCount: TWO_SCENES.length,
      buildPayload: buildPrivateDisplayRowPayload,
    });
    let accessCalls = 0;
    await page.route(
      new RegExp(`/api/comfyui/run/${MOCK_MODEL_VIEW_RUN_DIR}/access(?:\\?|$)`),
      async (route) => {
        accessCalls += 1;
        const grant =
          accessCalls === 1 ? PRIVATE_GRANT_OLD : PRIVATE_GRANT_NEW;
        await route.fulfill({
          json: {
            run_dir: MOCK_MODEL_VIEW_RUN_DIR,
            release_id: MOCK_MODEL_VIEW_RELEASE_ID,
            viewer_variant: "auth_sfw",
            grant,
            expires_at: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
          },
        });
      },
    );
    let privateRowRequests = 0;
    const privateMediaRequests: Array<{
      key: string;
      grant: string | null;
      proof: string | null;
    }> = [];
    await page.route(/\/api\/private-object\?/, async (route) => {
      const url = new URL(route.request().url());
      const key = url.searchParams.get("key") ?? "";
      const grant = url.searchParams.get("grant");
      const proof = url.searchParams.get("proof");
      if (key.endsWith(".json")) {
        const rowMatch = key.match(
          /\/rows\/(?:auth_sfw|auth_nsfw|public)\/(\d+)\.json$/,
        );
        if (!rowMatch) {
          await route.fulfill({ status: 404, json: { error: "not found" } });
          return;
        }
        privateRowRequests += 1;
        const yIndex = Number(rowMatch[1]);
        await route.fulfill({
          json: buildPrivateDisplayRowPayload(
            Number.isFinite(yIndex) ? yIndex : 0,
          ),
        });
        return;
      }
      if (key.includes("/media/")) {
        privateMediaRequests.push({ key, grant, proof });
        if (grant === PRIVATE_GRANT_OLD) {
          await route.fulfill({
            status: 403,
            json: { error: "Access denied" },
          });
          return;
        }
        if (grant === PRIVATE_GRANT_NEW && proof === PRIVATE_MEDIA_PROOF) {
          await route.fulfill({
            status: 200,
            contentType: "image/svg+xml",
            body: buildSceneSvg({ xIndex: 0, yIndex: 0, variant: "display" }),
          });
          return;
        }
        await route.fulfill({ status: 403, json: { error: "Access denied" } });
        return;
      }
      await route.fulfill({ status: 404, json: { error: "not found" } });
    });
    await installMockAuthCookie(page);

    await gotoModelDetail(page);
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
    await expect.poll(() => accessCalls, { timeout: 10_000 }).toBe(1);
    await expect
      .poll(() => privateRowRequests, { timeout: 10_000 })
      .toBeGreaterThan(0);
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    await waitForAnimationFrames(page, 3);
    expect(privateMediaRequests, "打开查看器前不应请求私有 display").toEqual(
      [],
    );

    await cellOpenButton(page, 0).click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    const displayImage = dialog.getByTestId("cell-dialog-display-image");
    await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 15_000 });
    await expect(displayImage).toHaveAttribute("src", /^blob:/);
    await expect.poll(() => accessCalls, { timeout: 10_000 }).toBe(2);
    expect(
      privateMediaRequests.length,
      "应至少经历一次 403 失败与一次 200 重试",
    ).toBeGreaterThanOrEqual(2);
    const firstRequest = privateMediaRequests[0];
    expect(firstRequest.key).toContain("/media/0-0/display_webp.webp");
    expect(firstRequest.grant).toBe(PRIVATE_GRANT_OLD);
    expect(firstRequest.proof).toBe(PRIVATE_MEDIA_PROOF);
    const retriedRequest = privateMediaRequests.find(
      (request) => request.grant === PRIVATE_GRANT_NEW,
    );
    expect(retriedRequest, "403 后应使用刷新后的 grant 重试").toBeTruthy();
    expect(retriedRequest!.proof).toBe(PRIVATE_MEDIA_PROOF);
    expect(retriedRequest!.key).toContain("/media/0-0/display_webp.webp");
  });
});
