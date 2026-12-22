import { expect, test, type Locator, type Page } from "@playwright/test";

const RUN_ALPHA = "alpha-anime-xl";
const RUN_BETA = "beta-painter-v2";

const MODEL_NAMES: Record<string, string> = {
  [RUN_ALPHA]: "Alpha Anime XL",
  [RUN_BETA]: "Beta Painter V2",
};

const STYLE_LABELS: Record<string, string> = {
  "col:0": "artist:alpha_one, soft lighting",
  "col:1": "artist:beta_two, ink sketch",
  "col:2": "artist:gamma_three, watercolor",
  "col:3": "artist:delta_four, cinematic",
};

const SLOT_SPECS = [
  { runDir: RUN_ALPHA, styleKey: "col:0", yIndex: 0 },
  { runDir: RUN_BETA, styleKey: "col:1", yIndex: 1 },
  { runDir: RUN_ALPHA, styleKey: "col:2", yIndex: 2 },
  { runDir: RUN_BETA, styleKey: "col:3", yIndex: 3 },
] as const;

const EXHAUSTED_AFTER_GROUP_INDEX = 4;

const FORBIDDEN_SOURCE_STRINGS = [
  "Alpha Anime XL",
  "Beta Painter V2",
  "alpha_one",
  "beta_two",
  "gamma_three",
  "delta_four",
  RUN_ALPHA,
  RUN_BETA,
];

interface StableIdInput {
  run_dir: string;
  y_index: number;
  x_index: number;
  batch_index: number;
  cache_key: string;
}

interface RankedComboInput {
  combo_id: string;
  run_dir: string;
  style_key: string;
  y_index: number;
  selected_subject_keys: string[];
  selected_subject_count: number;
  selected_count: number;
  shown_count: number;
  selection_rate: number;
  first_selected_order: number;
  picked_images: StableIdInput[];
}

interface DrawCall {
  groupIndex: number | null;
  body: Record<string, unknown>;
}

interface RevealCall {
  body: Record<string, unknown>;
  combos: RankedComboInput[];
}

interface MockControls {
  drawCalls: DrawCall[];
  revealCalls: RevealCall[];
}

function drawCallGroupIndexes(controls: MockControls): number[] {
  return controls.drawCalls
    .map((call) => call.groupIndex)
    .filter((index): index is number => index !== null);
}

function countDrawCallsThrough(
  controls: MockControls,
  maxGroupIndex: number,
): number {
  return drawCallGroupIndexes(controls).filter(
    (index) => index <= maxGroupIndex,
  ).length;
}

function expectOnlyDisplayedGroupAndNextPreload(
  controls: MockControls,
  displayedGroupIndex: number,
): void {
  const indexes = drawCallGroupIndexes(controls);
  for (let index = 0; index <= displayedGroupIndex; index += 1) {
    expect(
      indexes.filter((value) => value === index),
      `group_index=${index} 应只抽题一次`,
    ).toHaveLength(1);
  }
  expect(
    indexes.every(
      (index) => index >= 0 && index <= displayedGroupIndex + 1,
    ),
  ).toBe(true);
}

function makeCandidate(groupIndex: number, slotIndex: number) {
  const spec = SLOT_SPECS[slotIndex];
  if (!spec) throw new Error(`unexpected slot ${slotIndex}`);
  return {
    slot_index: slotIndex,
    slot_id: `g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:subject-${groupIndex}`,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `blind-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/candidate-${groupIndex}-${slotIndex}.svg`,
      thumb_url: null,
      width: 600,
      height: 800,
      blurhash: null,
      is_private: false,
    },
  };
}

function makeGroup(groupIndex: number) {
  return {
    group_index: groupIndex,
    subject_key: `desc:subject-${groupIndex}`,
    candidates: SLOT_SPECS.map((_, slotIndex) =>
      makeCandidate(groupIndex, slotIndex),
    ),
  };
}

function makeRevealedCombo(combo: RankedComboInput, index: number) {
  const modelName = MODEL_NAMES[combo.run_dir] ?? combo.run_dir;
  const artistLabel = STYLE_LABELS[combo.style_key] ?? combo.style_key;
  const pickedImages = combo.picked_images.map((stableId, pickedIndex) => ({
    stable_id: stableId,
    display_url: `/mock-blind-assets/result-picked-${index}-${pickedIndex}.svg`,
    thumb_url: null,
    width: 600,
    height: 800,
    blurhash: null,
    is_private: false,
  }));
  return {
    combo_id: combo.combo_id,
    run_dir: combo.run_dir,
    model_name: modelName,
    style_key: combo.style_key,
    y_index: combo.y_index,
    artist_label: artistLabel,
    y_prompt_parts: null,
    selected_subject_count: combo.selected_subject_count,
    selected_subject_labels: combo.selected_subject_keys.map(() => ({
      zh: "站立",
      en: "Standing",
    })),
    selected_count: combo.selected_count,
    shown_count: combo.shown_count,
    selection_rate: combo.selection_rate,
    picked_images: pickedImages,
    sample_images: [
      {
        stable_id: {
          run_dir: combo.run_dir,
          y_index: combo.y_index,
          x_index: 50 + index,
          batch_index: 0,
          cache_key: `sample-${index}`,
        },
        display_url: `/mock-blind-assets/result-sample-${index}.svg`,
        thumb_url: null,
        width: 600,
        height: 800,
        blurhash: null,
        is_private: false,
      },
    ],
  };
}

function makeSvgBody(pathname: string): string {
  let hash = 0;
  for (const char of pathname) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="hsl(${hash}, 55%, 45%)"/><circle cx="300" cy="400" r="120" fill="rgba(255,255,255,0.25)"/></svg>`;
}

async function installBlindTestMocks(page: Page): Promise<MockControls> {
  const controls: MockControls = { drawCalls: [], revealCalls: [] };

  await page.route("**/api/blind-test/catalog", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        viewer_variant: "public",
        is_authenticated: false,
        global_show_nsfw: false,
        nsfw_enabled: true,
        models: [
          {
            run_dir: RUN_ALPHA,
            name: MODEL_NAMES[RUN_ALPHA],
            published_at: "2026-01-02T00:00:00.000Z",
          },
          {
            run_dir: RUN_BETA,
            name: MODEL_NAMES[RUN_BETA],
            published_at: "2026-01-01T00:00:00.000Z",
          },
        ],
        can_start: true,
      }),
    });
  });

  await page.route("**/api/blind-test/draw", async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    const rawGroupIndex = body.group_index;
    const groupIndex = typeof rawGroupIndex === "number" ? rawGroupIndex : 0;
    controls.drawCalls.push({ groupIndex, body });

    if (groupIndex >= EXHAUSTED_AFTER_GROUP_INDEX) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          exhausted: true,
          viewer_variant: "public",
        }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        exhausted: false,
        viewer_variant: "public",
        group: makeGroup(groupIndex),
      }),
    });
  });

  await page.route("**/api/blind-test/resolve", async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    const images = Array.isArray(body.images)
      ? (body.images as StableIdInput[])
      : [];
    const items = images.map((raw) => {
      const stableId = {
        run_dir: raw.run_dir,
        y_index: raw.y_index,
        x_index: raw.x_index,
        batch_index: raw.batch_index,
        cache_key: raw.cache_key,
      };
      const slotMatch = /-s(\d+)$/.exec(stableId.cache_key);
      const slotIndex = slotMatch ? slotMatch[1] : "0";
      return {
        status: "available",
        stable_id: stableId,
        image: {
          display_url: `/mock-blind-assets/resolved-${stableId.x_index}-${slotIndex}.svg`,
          thumb_url: null,
          width: 600,
          height: 800,
          blurhash: null,
          is_private: false,
        },
      };
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ viewer_variant: "public", items }),
    });
  });

  await page.route("**/api/blind-test/reveal", async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    const combos = Array.isArray(body.combos)
      ? (body.combos as RankedComboInput[])
      : [];
    controls.revealCalls.push({ body, combos });
    const results = combos.map((combo, index) =>
      makeRevealedCombo(combo, index),
    );
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ viewer_variant: "public", results }),
    });
  });

  await page.route("**/mock-blind-assets/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: makeSvgBody(pathname),
    });
  });

  return controls;
}

async function collectPerceivableSurface(page: Page): Promise<string> {
  const bodyText = await page
    .locator("body")
    .evaluate((element) => element.textContent ?? "");
  const altValues = await page
    .locator("img[alt]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("alt") ?? ""),
    );
  const ariaLabelValues = await page
    .locator("[aria-label]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("aria-label") ?? ""),
    );
  const titleValues = await page
    .locator("[title]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("title") ?? ""),
    );
  const dataAttributeValues = await page
    .locator("body *")
    .evaluateAll((elements) =>
      elements.flatMap((element) =>
        Array.from(element.attributes)
          .filter((attribute) => attribute.name.startsWith("data-"))
          .map((attribute) => attribute.value),
      ),
    );

  return [
    bodyText,
    ...altValues,
    ...ariaLabelValues,
    ...titleValues,
    ...dataAttributeValues,
  ]
    .join("\n")
    .toLowerCase();
}

async function expectNoSourceLeak(page: Page): Promise<void> {
  const surface = await collectPerceivableSurface(page);
  for (const forbidden of FORBIDDEN_SOURCE_STRINGS) {
    expect(
      surface,
      `揭晓前界面泄漏来源信息：${forbidden}`,
    ).not.toContain(forbidden.toLowerCase());
  }
}

async function expectCandidateImagesLoaded(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        page
          .locator('main img[alt^="候选图片"]')
          .evaluateAll((images) =>
            images.length === 4 &&
            images.every(
              (image) =>
                image instanceof HTMLImageElement &&
                image.complete &&
                image.naturalWidth > 0,
            ),
          ),
      { timeout: 5_000 },
    )
    .toBe(true);
}

async function activeTestId(page: Page): Promise<string | null> {
  return page.evaluate(
    () => document.activeElement?.getAttribute("data-testid") ?? null,
  );
}

async function focusByTab(
  page: Page,
  testId: string,
  maxTabs = 40,
): Promise<void> {
  for (let attempt = 0; attempt <= maxTabs; attempt += 1) {
    if ((await activeTestId(page)) === testId) return;
    await page.keyboard.press("Tab");
  }
  expect(await activeTestId(page), `Tab 无法聚焦 ${testId}`).toBe(testId);
}

async function getCardBoxes(page: Page) {
  const boxes = [];
  for (const slotIndex of [0, 1, 2, 3]) {
    const box = await page
      .getByTestId(`blind-test-card-${slotIndex}`)
      .boundingBox();
    expect(box, `候选卡片 ${slotIndex} 缺少 boundingBox`).not.toBeNull();
    boxes.push(box!);
  }
  return boxes;
}

function expectNear(
  actual: number,
  expected: number,
  label: string,
  tolerance = 6,
): void {
  expect(
    Math.abs(actual - expected),
    `${label}: ${actual} 与 ${expected} 偏差过大`,
  ).toBeLessThanOrEqual(tolerance);
}

async function expectGridLayout(page: Page, rows: number, cols: number) {
  const boxes = await getCardBoxes(page);
  if (rows === 1 && cols === 4) {
    for (let index = 1; index < boxes.length; index += 1) {
      expectNear(boxes[index]!.y, boxes[0]!.y, `第 ${index} 张应同排`);
      expect(boxes[index]!.x).toBeGreaterThan(boxes[index - 1]!.x + 10);
    }
    return;
  }
  if (rows === 2 && cols === 2) {
    expectNear(boxes[0]!.y, boxes[1]!.y, "第一行两张应同排");
    expectNear(boxes[2]!.y, boxes[3]!.y, "第二行两张应同排");
    expect(boxes[2]!.y).toBeGreaterThan(boxes[0]!.y + 20);
    expectNear(boxes[0]!.x, boxes[2]!.x, "第一列两张应同列");
    expectNear(boxes[1]!.x, boxes[3]!.x, "第二列两张应同列");
    expect(boxes[1]!.x).toBeGreaterThan(boxes[0]!.x + 20);
    return;
  }
  throw new Error(`unsupported layout ${rows}x${cols}`);
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const main = document.querySelector("main");
    return {
      viewportWidth: window.innerWidth,
      docOverflow: doc.scrollWidth - window.innerWidth,
      mainOverflow: main ? main.scrollWidth - main.clientWidth : 0,
    };
  });
  expect(
    metrics.docOverflow,
    `${label} 页面横向溢出：${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(1);
  expect(
    metrics.mainOverflow,
    `${label} main 横向溢出：${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(1);
}

async function expectTouchTarget(
  locator: Locator,
  label: string,
  minHeight = 43.5,
) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.height, `${label} 高度不足 ${minHeight}px`).toBeGreaterThanOrEqual(
    minHeight,
  );
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

async function dispatchTouchSwipe(locator: Locator, dx: number) {
  await locator.evaluate(
    (element, deltaX) => {
      const rect = element.getBoundingClientRect();
      const startX = rect.left + rect.width / 2;
      const startY = rect.top + rect.height / 2;
      const makeTouch = (x: number) =>
        new Touch({
          identifier: 7,
          target: element,
          clientX: x,
          clientY: startY,
          pageX: x + window.scrollX,
          pageY: startY + window.scrollY,
          screenX: x,
          screenY: startY,
        });
      const start = makeTouch(startX);
      const end = makeTouch(startX + deltaX);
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
    dx,
  );
}

async function dispatchPinch(
  page: Page,
  startDistance: number,
  moveDistance: number,
) {
  const stage = page.getByTestId("viewer-stage");
  await stage.evaluate(
    (element, distances) => {
      const rect = element.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const makeTouch = (identifier: number, x: number) =>
        new Touch({
          identifier,
          target: element,
          clientX: x,
          clientY: centerY,
          pageX: x + window.scrollX,
          pageY: centerY + window.scrollY,
          screenX: x,
          screenY: centerY,
        });
      const firstStart = makeTouch(
        21,
        centerX - distances.startDistance / 2,
      );
      const secondStart = makeTouch(
        22,
        centerX + distances.startDistance / 2,
      );
      element.dispatchEvent(
        new TouchEvent("touchstart", {
          bubbles: true,
          cancelable: true,
          touches: [firstStart, secondStart],
          targetTouches: [firstStart, secondStart],
          changedTouches: [firstStart, secondStart],
        }),
      );
      const firstMove = makeTouch(21, centerX - distances.moveDistance / 2);
      const secondMove = makeTouch(22, centerX + distances.moveDistance / 2);
      element.dispatchEvent(
        new TouchEvent("touchmove", {
          bubbles: true,
          cancelable: true,
          touches: [firstMove, secondMove],
          targetTouches: [firstMove, secondMove],
          changedTouches: [firstMove, secondMove],
        }),
      );
      element.dispatchEvent(
        new TouchEvent("touchend", {
          bubbles: true,
          cancelable: true,
          touches: [],
          targetTouches: [],
          changedTouches: [firstMove, secondMove],
        }),
      );
    },
    { startDistance, moveDistance },
  );
}

test("挑图阶段沉浸隐藏站点头尾，退出保留进度并可继续，结果页恢复站点壳层", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  const header = page.locator('[data-site-header="true"]');
  const footer = page.locator('[data-site-footer="true"]');
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(page.locator('[data-blind-test-immersive="true"]')).toHaveCount(
    0,
  );
  await expect(page.getByTestId("blind-test-resume-btn")).toHaveCount(0);

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expect(header).toBeHidden();
  await expect(footer).toBeHidden();
  await expect(page.locator('[data-blind-test-immersive="true"]')).toHaveCount(
    1,
  );
  const exitButton = page.getByTestId("blind-test-exit-btn");
  await expect(exitButton).toBeVisible();
  const exitBox = await exitButton.boundingBox();
  expect(exitBox).not.toBeNull();
  expect(exitBox!.width).toBeGreaterThanOrEqual(43.5);
  expect(exitBox!.height).toBeGreaterThanOrEqual(43.5);
  await expectNoSourceLeak(page);

  await page.getByTestId("blind-test-card-1").click();
  await expect(page.getByTestId("blind-test-card-1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  expectOnlyDisplayedGroupAndNextPreload(controls, 0);

  await exitButton.click();
  await expect(page.getByTestId("blind-test-start")).toBeVisible();
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(page.locator('[data-blind-test-immersive="true"]')).toHaveCount(
    0,
  );
  const resumeButton = page.getByTestId("blind-test-resume-btn");
  await expect(resumeButton).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-slot")).toContainText(
    "第 1 组",
  );
  expectOnlyDisplayedGroupAndNextPreload(controls, 0);

  await resumeButton.click();
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-card-1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-card-badge-1")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await expect(header).toBeHidden();
  await expect(footer).toBeHidden();
  expectOnlyDisplayedGroupAndNextPreload(controls, 0);

  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expectNoSourceLeak(page);
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(page.locator('[data-blind-test-immersive="true"]')).toHaveCount(
    0,
  );
  expect(controls.revealCalls).toHaveLength(0);
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(page.locator('[data-blind-test-immersive="true"]')).toHaveCount(
    0,
  );
  expect(controls.revealCalls).toHaveLength(1);
  expect(controls.revealCalls[0]!.combos.map((combo) => combo.combo_id)).toEqual(
    [`${RUN_BETA}::col:1`],
  );
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(1);
});

test("移动端 390x844 一屏 2x2 挑图、独立放大与全屏滑动缩放松选全流程", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expectCandidateImagesLoaded(page);

  // 2x2 网格与完整 contain 展示
  await expectGridLayout(page, 2, 2);
  await expect(page.getByTestId("blind-test-keyboard-hint")).toBeHidden();
  const images = page.locator('main img[alt^="候选图片"]');
  await expect(images).toHaveCount(4);
  const imageMetrics = await images.evaluateAll((elements) =>
    elements.map((element) => {
      const image = element as HTMLImageElement;
      const style = getComputedStyle(image);
      const rect = image.getBoundingClientRect();
      const card = image.closest('[data-testid^="blind-test-card-"]');
      const cardRect = card?.getBoundingClientRect();
      return {
        objectFit: style.objectFit,
        complete: image.complete,
        naturalWidth: image.naturalWidth,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        cardLeft: cardRect?.left ?? 0,
        cardRight: cardRect?.right ?? 0,
        cardTop: cardRect?.top ?? 0,
        cardBottom: cardRect?.bottom ?? 0,
      };
    }),
  );
  for (const metric of imageMetrics) {
    expect(metric.objectFit).toBe("contain");
    expect(metric.complete).toBe(true);
    expect(metric.naturalWidth).toBeGreaterThan(0);
    expect(metric.right).toBeLessThanOrEqual(390.5);
    expect(metric.left).toBeGreaterThanOrEqual(-0.5);
    expect(metric.top).toBeGreaterThanOrEqual(-0.5);
    expect(metric.bottom).toBeLessThanOrEqual(844.5);
    expect(metric.left).toBeGreaterThanOrEqual(metric.cardLeft - 2);
    expect(metric.right).toBeLessThanOrEqual(metric.cardRight + 2);
    expect(metric.top).toBeGreaterThanOrEqual(metric.cardTop - 2);
    expect(metric.bottom).toBeLessThanOrEqual(metric.cardBottom + 2);
  }

  const cardBoxes = await getCardBoxes(page);
  for (const [index, box] of cardBoxes.entries()) {
    expect(box.y, `候选卡片 ${index} 顶部越界`).toBeGreaterThanOrEqual(-0.5);
    expect(
      box.y + box.height,
      `候选卡片 ${index} 底部越界`,
    ).toBeLessThanOrEqual(844.5);
  }

  // 底部固定主操作：提交/都不喜欢/跳过/回退/揭晓全部清晰可达
  const submitButton = page.getByTestId("blind-test-submit-btn");
  const dislikeAllButton = page.getByTestId("blind-test-dislike-all-btn");
  const skipButton = page.getByTestId("blind-test-skip-btn");
  const rollbackButton = page.getByTestId("blind-test-rollback-btn");
  const revealButton = page.getByTestId("blind-test-reveal-btn");
  await expectTouchTarget(submitButton, "提交按钮");
  await expectTouchTarget(dislikeAllButton, "都不喜欢按钮");
  await expectTouchTarget(skipButton, "跳过整组按钮");
  await expectTouchTarget(rollbackButton, "回退按钮");
  await expectTouchTarget(revealButton, "揭晓按钮");
  await expect(dislikeAllButton).toHaveText("都不喜欢");
  await expect(skipButton).toHaveText("跳过整组");
  const submitBox = await submitButton.boundingBox();
  const dislikeBox = await dislikeAllButton.boundingBox();
  const skipBox = await skipButton.boundingBox();
  expect(submitBox).not.toBeNull();
  expect(dislikeBox).not.toBeNull();
  expect(skipBox).not.toBeNull();
  expect(submitBox!.y + submitBox!.height).toBeLessThanOrEqual(844.5);
  expect(dislikeBox!.y + dislikeBox!.height).toBeLessThanOrEqual(844.5);
  expect(skipBox!.y + skipBox!.height).toBeLessThanOrEqual(844.5);
  expect(boxesOverlap(dislikeBox!, skipBox!)).toBe(false);
  for (const box of cardBoxes) {
    expect(box.y + box.height).toBeLessThanOrEqual(submitBox!.y + 1);
  }
  await expectNoHorizontalOverflow(page, "移动端挑图");
  const scrollMetrics = await page.evaluate(() => ({
    innerHeight: window.innerHeight,
    scrollHeight: document.documentElement.scrollHeight,
  }));
  expect(scrollMetrics.scrollHeight).toBeLessThanOrEqual(
    scrollMetrics.innerHeight + 1,
  );

  // 移动端点按切换选中：描边高亮 + 勾选徽章
  const card0 = page.getByTestId("blind-test-card-0");
  const card1 = page.getByTestId("blind-test-card-1");
  const card2 = page.getByTestId("blind-test-card-2");
  await card0.click();
  await expect(card0).toHaveAttribute("aria-pressed", "true");
  await expect(card1).toHaveAttribute("aria-pressed", "false");
  const card0Class = (await card0.getAttribute("class")) ?? "";
  expect(card0Class).toContain("border-primary");
  expect(card0Class).toContain("ring-primary");
  const badge0 = page.getByTestId("blind-test-card-badge-0");
  await expect(badge0).toBeVisible();
  await expect(badge0).toContainText("已选");
  expect(await badge0.locator("svg").count()).toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );

  // 独立放大未选中的卡片 1：不改变选中状态、无来源泄漏、无信息面板
  await page.getByTestId("blind-test-zoom-btn-1").click();
  const viewer = page.getByTestId("blind-test-fullscreen-viewer");
  await expect(viewer).toBeVisible();
  await expect(page.getByTestId("viewer-indicator")).toHaveText("2 / 4");
  await expectNoSourceLeak(page);
  await expect(page.getByTestId("viewer-info-panel")).toHaveCount(0);
  await expect(page.getByTestId("viewer-info-toggle")).toHaveCount(0);
  const viewerToggle = page.getByTestId("blind-test-viewer-toggle-select-btn");
  await expect(viewerToggle).toHaveAttribute("aria-pressed", "false");
  await expect(card0).toHaveAttribute("aria-pressed", "true");
  await expect(card1).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await page.getByTestId("viewer-close-btn").click();
  await expect(viewer).toHaveCount(0);
  await expect(card0).toHaveAttribute("aria-pressed", "true");
  await expect(card1).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  expectOnlyDisplayedGroupAndNextPreload(controls, 0);

  // 打开已选中的卡片 0：滑动切换 1/4 → 2/4 → 1/4，双指缩放与重置
  await page.getByTestId("blind-test-zoom-btn-0").click();
  await expect(viewer).toBeVisible();
  await expect(page.getByTestId("viewer-indicator")).toHaveText("1 / 4");
  await expect(
    page.getByTestId("blind-test-viewer-toggle-select-btn"),
  ).toHaveAttribute("aria-pressed", "true");
  await expectNoSourceLeak(page);
  const stage = page.getByTestId("viewer-stage");
  await dispatchTouchSwipe(stage, -160);
  await expect(page.getByTestId("viewer-indicator")).toHaveText("2 / 4");
  await dispatchTouchSwipe(stage, 160);
  await expect(page.getByTestId("viewer-indicator")).toHaveText("1 / 4");
  await dispatchPinch(page, 80, 180);
  await expect
    .poll(async () => Number(await viewer.getAttribute("data-viewer-zoom-scale")))
    .toBeGreaterThan(1);
  await expect(page.getByTestId("viewer-zoom-reset-btn")).toBeEnabled();
  await page.getByTestId("viewer-zoom-reset-btn").click();
  await expect
    .poll(async () => Number(await viewer.getAttribute("data-viewer-zoom-scale")))
    .toBeLessThanOrEqual(1.001);
  await page.getByTestId("viewer-close-btn").click();
  await expect(viewer).toHaveCount(0);
  await expect(card0).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );

  // 全屏内切换卡片 1 选中，关闭后保留并计入最终提交
  await page.getByTestId("blind-test-zoom-btn-1").click();
  await expect(viewer).toBeVisible();
  await expect(page.getByTestId("viewer-indicator")).toHaveText("2 / 4");
  const toggleButton = page.getByTestId(
    "blind-test-viewer-toggle-select-btn",
  );
  await expect(toggleButton).toHaveAttribute("aria-pressed", "false");
  await toggleButton.click();
  await expect(toggleButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("blind-test-viewer-selected-summary")).toHaveText(
    "本组已选 2 张",
  );
  await page.getByTestId("viewer-close-btn").click();
  await expect(viewer).toHaveCount(0);
  await expect(card1).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );

  // 仅放大卡片 2 但不选中，最终 reveal payload 不应包含它
  await page.getByTestId("blind-test-zoom-btn-2").click();
  await expect(viewer).toBeVisible();
  await expect(page.getByTestId("viewer-indicator")).toHaveText("3 / 4");
  await expect(
    page.getByTestId("blind-test-viewer-toggle-select-btn"),
  ).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("viewer-close-btn").click();
  await expect(viewer).toHaveCount(0);
  await expect(card2).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );

  await submitButton.click();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await revealButton.click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expectNoSourceLeak(page);
  await expect(page.locator('[data-site-header="true"]')).toBeVisible();
  await expect(page.locator('[data-site-footer="true"]')).toBeVisible();
  await expect(page.locator('[data-blind-test-immersive="true"]')).toHaveCount(
    0,
  );
  expect(controls.revealCalls).toHaveLength(0);
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
  const revealedCombos = controls.revealCalls[0]!.combos;
  expect(revealedCombos.map((combo) => combo.combo_id).sort()).toEqual(
    [`${RUN_ALPHA}::col:0`, `${RUN_BETA}::col:1`].sort(),
  );
  const pickedCacheKeys = revealedCombos
    .flatMap((combo) => combo.picked_images.map((image) => image.cache_key))
    .sort();
  expect(pickedCacheKeys).toEqual(["blind-g0-s0", "blind-g0-s1"]);
});

test("桌面视口按可用宽度自适应四图横排与 2x2，并支持方向键按列数移动焦点", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await installBlindTestMocks(page);
  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectCandidateImagesLoaded(page);

  await expectGridLayout(page, 1, 4);
  const keyboardHint = page.getByTestId("blind-test-keyboard-hint");
  await expect(keyboardHint).toBeVisible();
  await expect(keyboardHint).toHaveClass(/font-mono/);

  await page.getByTestId("blind-test-card-0").focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => activeTestId(page)).toBe("blind-test-card-1");

  await page.setViewportSize({ width: 960, height: 800 });
  await expectGridLayout(page, 2, 2);
  await page.getByTestId("blind-test-card-0").focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => activeTestId(page)).toBe("blind-test-card-2");
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => activeTestId(page)).toBe("blind-test-card-0");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => activeTestId(page)).toBe("blind-test-card-1");
  await expectNoHorizontalOverflow(page, "桌面 960 挑图");
});

test("桌面纯键盘完成挑图、全屏切图勾选、提交回退退出继续与揭晓", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const controls = await installBlindTestMocks(page);
  const header = page.locator('[data-site-header="true"]');
  const footer = page.locator('[data-site-footer="true"]');

  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await focusByTab(page, "blind-test-start-btn");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expect(header).toBeHidden();
  await expect(footer).toBeHidden();
  await expectCandidateImagesLoaded(page);

  // 第 1 组：数字键选图、方向键移动焦点、z 打开全屏
  await page.keyboard.press("1");
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await expect.poll(() => activeTestId(page)).toBe("blind-test-card-0");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => activeTestId(page)).toBe("blind-test-card-1");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => activeTestId(page)).toBe("blind-test-card-0");
  await page.keyboard.press("z");

  const viewer = page.getByTestId("blind-test-fullscreen-viewer");
  await expect(viewer).toBeVisible();
  await expect(page.getByTestId("viewer-indicator")).toHaveText("1 / 4");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("viewer-indicator")).toHaveText("2 / 4");
  await focusByTab(page, "blind-test-viewer-toggle-select-btn", 20);
  await page.keyboard.press("Enter");
  await expect(
    page.getByTestId("blind-test-viewer-toggle-select-btn"),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expect(page.getByTestId("blind-test-start")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-card-1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => activeTestId(page)).toBe("blind-test-card-0");
  await page.keyboard.press("Shift+Enter");
  await expect(page.getByText("第 2 组")).toBeVisible();

  // 第 2 组：数字键选图后 s 跳过整组
  await page.keyboard.press("2");
  await expect(page.getByTestId("blind-test-card-1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("s");
  await expect(page.getByText("第 3 组")).toBeVisible();

  // 第 3 组：选图并提交到第 4 组
  await page.keyboard.press("1");
  await page.keyboard.press("Shift+Enter");
  await expect(page.getByText("第 4 组")).toBeVisible();
  expectOnlyDisplayedGroupAndNextPreload(controls, 3);
  const drawCallsThrough3BeforeRollback = countDrawCallsThrough(controls, 3);

  // 第 4 组：b 回退修改上一组并保存返回
  await page.keyboard.press("b");
  await expect(page.getByTestId("blind-test-rollback-banner")).toBeVisible();
  await expect(page.getByText("第 3 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("2");
  await expect(page.getByTestId("blind-test-card-1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );
  await page.keyboard.press("Shift+Enter");
  await expect(page.getByText("第 4 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-rollback-banner")).toHaveCount(0);
  expect(countDrawCallsThrough(controls, 3)).toBe(
    drawCallsThrough3BeforeRollback,
  );
  expect(
    drawCallGroupIndexes(controls).every((index) => index >= 0 && index <= 4),
  ).toBe(true);

  // Escape 退出回开始页保留进度，Tab+Enter 继续当前盲测局且不重新抽题
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("blind-test-start")).toBeVisible();
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-btn")).toBeVisible();
  expect(countDrawCallsThrough(controls, 3)).toBe(
    drawCallsThrough3BeforeRollback,
  );
  await focusByTab(page, "blind-test-resume-btn");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expect(page.getByText("第 4 组")).toBeVisible();
  await expect(header).toBeHidden();
  expect(countDrawCallsThrough(controls, 3)).toBe(
    drawCallsThrough3BeforeRollback,
  );

  // d 都不喜欢进入耗尽态；耗尽态保留 b/r/Escape
  await page.keyboard.press("d");
  await expect(page.getByTestId("blind-test-exhausted")).toBeVisible();
  await expect(header).toBeHidden();
  expect(countDrawCallsThrough(controls, 3)).toBe(
    drawCallsThrough3BeforeRollback,
  );
  const indexesAtExhausted = drawCallGroupIndexes(controls);
  expect(
    indexesAtExhausted.every((index) => index >= 0 && index <= 4),
  ).toBe(true);
  expect(
    indexesAtExhausted.filter((index) => index === 4).length,
  ).toBeGreaterThanOrEqual(1);
  const drawCallsThrough4AtExhausted = countDrawCallsThrough(controls, 4);

  // 耗尽态 Escape 退出保留进度，再通过键盘继续回耗尽态且不重新抽题
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("blind-test-start")).toBeVisible();
  await expect(header).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-btn")).toBeVisible();
  expect(countDrawCallsThrough(controls, 4)).toBe(
    drawCallsThrough4AtExhausted,
  );
  await focusByTab(page, "blind-test-resume-btn");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("blind-test-exhausted")).toBeVisible();
  await expect(header).toBeHidden();
  expect(countDrawCallsThrough(controls, 4)).toBe(
    drawCallsThrough4AtExhausted,
  );

  await page.keyboard.press("b");
  await expect(page.getByTestId("blind-test-rollback-banner")).toBeVisible();
  await expect(page.getByText("第 4 组")).toBeVisible();
  await page.keyboard.press("d");
  await expect(page.getByTestId("blind-test-exhausted")).toBeVisible();
  expect(countDrawCallsThrough(controls, 4)).toBe(
    drawCallsThrough4AtExhausted,
  );
  expect(
    drawCallGroupIndexes(controls).every((index) => index >= 0 && index <= 4),
  ).toBe(true);

  // r 进入匿名摘要并恢复站点壳层，再纯键盘聚焦并正式揭晓结果
  await page.keyboard.press("r");
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expectNoSourceLeak(page);
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(page.locator('[data-blind-test-immersive="true"]')).toHaveCount(
    0,
  );
  expect(controls.revealCalls).toHaveLength(0);
  await focusByTab(page, "blind-test-summary-reveal-btn");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(page.locator('[data-blind-test-immersive="true"]')).toHaveCount(
    0,
  );
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(2);

  expect(controls.revealCalls).toHaveLength(1);
  const combos = controls.revealCalls[0]!.combos;
  expect(combos.map((combo) => combo.combo_id)).toEqual([
    `${RUN_ALPHA}::col:0`,
    `${RUN_BETA}::col:1`,
  ]);
  for (const combo of combos) {
    expect(combo.selected_subject_keys).toEqual([
      "desc:subject-0",
      "desc:subject-2",
    ]);
    expect(combo.selected_subject_count).toBe(2);
    expect(combo.selected_count).toBe(2);
    expect(combo.shown_count).toBe(3);
    expect(combo.picked_images.map((image) => image.x_index)).toEqual([0, 2]);
  }
});
