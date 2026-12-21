import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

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

interface MockOptions {
  exhaustedAfterGroupIndex?: number;
}

function makeCandidate(groupIndex: number, slotIndex: number) {
  const spec = SLOT_SPECS[slotIndex];
  if (!spec) throw new Error(`unexpected slot ${slotIndex}`);
  return {
    slot_index: slotIndex,
    slot_id: `t06-g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:subject-${groupIndex}`,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `t06-blind-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/t06-candidate-${groupIndex}-${slotIndex}.svg`,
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
    display_url: `/mock-blind-assets/t06-result-picked-${index}-${pickedIndex}.svg`,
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
          cache_key: `t06-sample-${index}`,
        },
        display_url: `/mock-blind-assets/t06-result-sample-${index}.svg`,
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

async function installBlindTestMocks(
  page: Page,
  options?: MockOptions,
): Promise<MockControls> {
  const controls: MockControls = { drawCalls: [], revealCalls: [] };
  const exhaustedAfterGroupIndex =
    options?.exhaustedAfterGroupIndex ?? Number.POSITIVE_INFINITY;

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

    if (groupIndex >= exhaustedAfterGroupIndex) {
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
  const mainText = await page
    .locator("main")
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
    .locator("main *")
    .evaluateAll((elements) =>
      elements.flatMap((element) =>
        Array.from(element.attributes)
          .filter((attribute) => attribute.name.startsWith("data-"))
          .map((attribute) => attribute.value),
      ),
    );

  return [
    mainText,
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

async function expectGroupHeadingVisible(page: Page, groupNumber: number) {
  await expect(
    page.getByRole("heading", { name: `第 ${groupNumber} 组` }),
  ).toBeVisible();
}

async function readCandidateImageSources(page: Page): Promise<string[]> {
  return page
    .locator('main img[alt^="候选图片"]')
    .evaluateAll((images) =>
      [...images]
        .map((image) => image.getAttribute("src") ?? "")
        .sort(),
    );
}

type GroupAction =
  | { kind: "submit"; slots: number[] }
  | { kind: "skip" }
  | { kind: "dislike_all" };

async function performGroupAction(page: Page, action: GroupAction) {
  if (action.kind === "submit") {
    for (const slot of action.slots) {
      await page.getByTestId(`blind-test-card-${slot}`).click();
    }
    await page.getByTestId("blind-test-submit-btn").click();
    return;
  }
  if (action.kind === "skip") {
    await page.getByTestId("blind-test-skip-btn").click();
    return;
  }
  await page.getByTestId("blind-test-dislike-all-btn").click();
}

async function expectSummaryMetrics(
  page: Page,
  expected: { viewed: number; selected: number; repeated: number },
) {
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText(
    String(expected.viewed),
  );
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    String(expected.selected),
  );
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
    String(expected.repeated),
  );
  await expectNoSourceLeak(page);
}

test("第 10 组邀请后继续探索、回退不误重触、第 15 组再邀请并正式揭晓锁定对局", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();

  const firstTenActions: GroupAction[] = [
    { kind: "submit", slots: [0] },
    { kind: "submit", slots: [0] },
    { kind: "submit", slots: [2] },
    { kind: "skip" },
    { kind: "submit", slots: [0] },
    { kind: "submit", slots: [1] },
    { kind: "submit", slots: [] },
    { kind: "dislike_all" },
    { kind: "submit", slots: [] },
    { kind: "submit", slots: [0] },
  ];

  for (let groupIndex = 0; groupIndex < firstTenActions.length; groupIndex += 1) {
    await expectGroupHeadingVisible(page, groupIndex + 1);
    await performGroupAction(page, firstTenActions[groupIndex]!);
    if (groupIndex < firstTenActions.length - 1) {
      await expectGroupHeadingVisible(page, groupIndex + 2);
    }
  }

  // 第 10 组完成后自动出现阶段邀请匿名摘要
  await expect(
    page.getByTestId("blind-test-summary").getByText("已完成第 10 组"),
  ).toBeVisible();
  await expect(
    page.getByTestId("blind-test-summary").getByText("尚未揭晓"),
  ).toBeVisible();
  await expectSummaryMetrics(page, { viewed: 40, selected: 3, repeated: 1 });
  expect(controls.revealCalls).toHaveLength(0);
  expect(controls.drawCalls.map((call) => call.groupIndex)).toEqual([
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
  ]);

  // 继续本局探索：直接展示已预取的下一组，不重复抽题
  await page.getByTestId("blind-test-summary-continue-btn").click();
  await expectGroupHeadingVisible(page, 11);
  const drawIndexesAfterContinue = drawCallGroupIndexes(controls);
  for (let groupIndex = 0; groupIndex <= 10; groupIndex += 1) {
    expect(
      drawIndexesAfterContinue.filter((index) => index === groupIndex),
    ).toHaveLength(1);
  }
  expect(
    drawIndexesAfterContinue.every((index) => index >= 0 && index <= 11),
  ).toBe(true);
  expect(
    drawIndexesAfterContinue.filter((index) => index === 11).length,
  ).toBeLessThanOrEqual(1);

  // 第 11 组回退修改第 10 组：保存后回到第 11 组且不误重触匿摘要邀请
  await page.getByTestId("blind-test-rollback-btn").click();
  await expect(page.getByTestId("blind-test-rollback-banner")).toBeVisible();
  await expectGroupHeadingVisible(page, 10);
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-card-2").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await page.getByTestId("blind-test-submit-btn").click();
  await expectGroupHeadingVisible(page, 11);
  await expect(page.getByTestId("blind-test-rollback-banner")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-summary")).toHaveCount(0);
  const drawIndexesAfterRollback = drawCallGroupIndexes(controls);
  for (let groupIndex = 0; groupIndex <= 10; groupIndex += 1) {
    expect(
      drawIndexesAfterRollback.filter((index) => index === groupIndex),
    ).toHaveLength(1);
  }
  expect(
    drawIndexesAfterRollback.every((index) => index >= 0 && index <= 11),
  ).toBe(true);
  expect(
    drawIndexesAfterRollback.filter((index) => index === 11).length,
  ).toBeLessThanOrEqual(2);

  const remainingActions: GroupAction[] = [
    { kind: "submit", slots: [3] },
    { kind: "submit", slots: [] },
    { kind: "submit", slots: [1] },
    { kind: "skip" },
    { kind: "submit", slots: [] },
  ];

  for (let offset = 0; offset < remainingActions.length; offset += 1) {
    const groupNumber = 11 + offset;
    await expectGroupHeadingVisible(page, groupNumber);
    await performGroupAction(page, remainingActions[offset]!);
    if (offset < remainingActions.length - 1) {
      await expectGroupHeadingVisible(page, groupNumber + 1);
    }
  }

  // 第 15 组完成后再次自动出现邀请匿名摘要，数字随回退修改与后续选择更新
  await expect(
    page.getByTestId("blind-test-summary").getByText("已完成第 15 组"),
  ).toBeVisible();
  await expectSummaryMetrics(page, { viewed: 60, selected: 4, repeated: 3 });
  expect(controls.revealCalls).toHaveLength(0);

  // 正式揭晓结果并锁定对局
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-session-ended")).toBeVisible();
  await expect(page.getByTestId("blind-test-session-ended")).toContainText(
    "本局已结束",
  );
  await expect(page.getByTestId("blind-test-session-ended")).toContainText(
    "无法继续挑图或回退修改",
  );
  expect(controls.revealCalls).toHaveLength(1);
  expect(controls.revealCalls[0]?.combos).toHaveLength(4);

  await expect(
    page.getByTestId("blind-test-summary-continue-btn"),
  ).toHaveCount(0);
  await expect(page.getByTestId("blind-test-rollback-btn")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-submit-btn")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-stage")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-exhausted")).toHaveCount(0);

  const restartButton = page.getByTestId("blind-test-restart-btn");
  await expect(restartButton).toBeVisible();
  await expect(restartButton).toHaveText("新开一局");
  await restartButton.click();
  await expect(
    page.getByRole("heading", { name: "画风盲测" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-results")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-session-ended")).toHaveCount(0);
  await expectNoSourceLeak(page);

  const finalDrawIndexes = drawCallGroupIndexes(controls);
  for (let groupIndex = 0; groupIndex < 16; groupIndex += 1) {
    const count = finalDrawIndexes.filter(
      (index) => index === groupIndex,
    ).length;
    if (groupIndex === 11) {
      expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBeLessThanOrEqual(2);
    } else {
      expect(count).toBe(1);
    }
  }
  expect(
    finalDrawIndexes.every((index) => index >= 0 && index <= 15),
  ).toBe(true);
});

test("探索中随时主动提前查看结果先进入匿名摘要，可继续本局再正式揭晓", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();

  await expectGroupHeadingVisible(page, 1);
  await performGroupAction(page, { kind: "submit", slots: [0] });
  await expectGroupHeadingVisible(page, 2);
  await performGroupAction(page, { kind: "submit", slots: [0] });
  await expectGroupHeadingVisible(page, 3);

  const drawCallsBeforeSummary = controls.drawCalls.length;
  const sourcesBeforeSummary = await readCandidateImageSources(page);
  expect(sourcesBeforeSummary).toHaveLength(4);

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(
    page.getByTestId("blind-test-summary").getByText("当前探索进度摘要"),
  ).toBeVisible();
  await expectSummaryMetrics(page, { viewed: 8, selected: 1, repeated: 1 });
  expect(controls.revealCalls).toHaveLength(0);

  // 继续本局探索：回到第 3 组且不重抽候选图
  await page.getByTestId("blind-test-summary-continue-btn").click();
  await expectGroupHeadingVisible(page, 3);
  expect(controls.drawCalls).toHaveLength(drawCallsBeforeSummary);
  const sourcesAfterSummary = await readCandidateImageSources(page);
  expect(sourcesAfterSummary).toEqual(sourcesBeforeSummary);

  // 再次提前查看并正式揭晓
  await page.getByTestId("blind-test-reveal-btn").click();
  await expectSummaryMetrics(page, { viewed: 8, selected: 1, repeated: 1 });
  expect(controls.revealCalls).toHaveLength(0);
  await page.getByTestId("blind-test-summary-reveal-btn").click();

  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-session-ended")).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
  await expect(page.getByTestId("blind-test-summary")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-reveal-btn")).toHaveCount(0);
});

test("零选中局的匿名摘要提供继续本局探索与重开一局，不强迫揭晓空结果", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();

  await expectGroupHeadingVisible(page, 1);
  await page.getByTestId("blind-test-dislike-all-btn").click();
  await expectGroupHeadingVisible(page, 2);
  await page.getByTestId("blind-test-skip-btn").click();
  await expectGroupHeadingVisible(page, 3);

  const drawCallsBeforeSummary = controls.drawCalls.length;
  await page.getByTestId("blind-test-reveal-btn").click();
  await expectSummaryMetrics(page, { viewed: 8, selected: 0, repeated: 0 });
  await expect(
    page.getByTestId("blind-test-summary-empty-note"),
  ).toBeVisible();
  expect(controls.revealCalls).toHaveLength(0);

  const continueButton = page.getByTestId("blind-test-summary-continue-btn");
  const restartButton = page.getByTestId("blind-test-summary-restart-btn");
  await expect(continueButton).toBeVisible();
  await expect(continueButton).toHaveText("继续本局探索");
  await expect(restartButton).toBeVisible();
  await expect(restartButton).toHaveText("重开一局");
  await expect(
    page.getByTestId("blind-test-summary-reveal-btn"),
  ).toHaveCount(0);
  await expect(
    page.getByTestId("blind-test-summary-reveal-empty-btn"),
  ).toBeVisible();

  // 继续本局探索回到当前挑图区
  await continueButton.click();
  await expectGroupHeadingVisible(page, 3);
  expect(controls.drawCalls).toHaveLength(drawCallsBeforeSummary);

  // 再次打开摘要后重开一局回到开始页
  await page.getByTestId("blind-test-reveal-btn").click();
  await expectSummaryMetrics(page, { viewed: 8, selected: 0, repeated: 0 });
  await page.getByTestId("blind-test-summary-restart-btn").click();
  await expect(
    page.getByRole("heading", { name: "画风盲测" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-results")).toHaveCount(0);
  expect(controls.revealCalls).toHaveLength(0);
});

test("候选耗尽提前结算同样先展示匿名摘要再正式揭晓", async ({ page }) => {
  const controls = await installBlindTestMocks(page, {
    exhaustedAfterGroupIndex: 2,
  });

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();

  await expectGroupHeadingVisible(page, 1);
  await performGroupAction(page, { kind: "submit", slots: [0] });
  await expectGroupHeadingVisible(page, 2);
  await performGroupAction(page, { kind: "submit", slots: [0] });

  await expect(page.getByTestId("blind-test-exhausted")).toBeVisible();
  const exhaustedOpenButton = page.getByTestId("blind-test-reveal-btn");
  await expect(exhaustedOpenButton).toHaveText("查看匿名摘要");
  await exhaustedOpenButton.click();

  await expect(
    page.getByTestId("blind-test-summary").getByText("已没有更多候选组"),
  ).toBeVisible();
  await expectSummaryMetrics(page, { viewed: 8, selected: 1, repeated: 1 });
  expect(controls.revealCalls).toHaveLength(0);
  await expect(
    page.getByTestId("blind-test-summary-continue-btn"),
  ).toHaveCount(0);
  await expect(
    page.getByTestId("blind-test-summary-restart-btn"),
  ).toHaveCount(0);
  const revealButton = page.getByTestId("blind-test-summary-reveal-btn");
  await expect(revealButton).toBeVisible();
  await expect(
    page.getByTestId("blind-test-summary-exhausted-note"),
  ).toBeVisible();

  await revealButton.click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-session-ended")).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
});
