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
    const groupIndex =
      typeof rawGroupIndex === "number" ? rawGroupIndex : 0;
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

async function readCandidateImageSources(page: Page): Promise<string[]> {
  return page
    .locator('main img[alt^="候选图片"]')
    .evaluateAll((images) =>
      [...images]
        .map((image) => image.getAttribute("src") ?? "")
        .sort(),
    );
}

test("连续挑选混合都不喜欢、跳过与回退改选后揭晓偏好不叠加且零来源泄漏", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await expect(
    page.getByRole("heading", { name: "画风盲测" }),
  ).toBeVisible();
  await expectNoSourceLeak(page);

  await page.getByTestId("blind-test-start-btn").click();

  // 第 1 组：初始不可回退；选中卡片 0 提交
  await expect(page.getByText("第 1 组")).toBeVisible();
  const rollbackButton = page.getByTestId("blind-test-rollback-btn");
  await expect(rollbackButton).toBeVisible();
  await expect(rollbackButton).toBeDisabled();
  const dislikeAllButton = page.getByTestId("blind-test-dislike-all-btn");
  const skipButton = page.getByTestId("blind-test-skip-btn");
  const submitButton = page.getByTestId("blind-test-submit-btn");
  await expect(dislikeAllButton).toBeVisible();
  await expect(dislikeAllButton).toHaveText("都不喜欢");
  await expect(skipButton).toBeVisible();
  await expect(skipButton).toHaveText("跳过整组");
  await expect(submitButton).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  const indexesAfterGroup1 = drawCallGroupIndexes(controls);
  expect(indexesAfterGroup1.filter((index) => index === 0)).toHaveLength(1);
  expect(
    indexesAfterGroup1.every((index) => index === 0 || index === 1),
  ).toBe(true);

  await page.getByTestId("blind-test-card-0").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await submitButton.click();

  // 第 2 组：先勾选一张，再点击独立「跳过整组」按钮
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  const indexesAfterGroup2 = drawCallGroupIndexes(controls);
  expect(indexesAfterGroup2.filter((index) => index === 0)).toHaveLength(1);
  expect(indexesAfterGroup2.filter((index) => index === 1)).toHaveLength(1);
  expect(
    indexesAfterGroup2.every((index) => index >= 0 && index <= 2),
  ).toBe(true);

  await page.getByTestId("blind-test-card-1").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await skipButton.click();

  // 第 3 组：点击独立「都不喜欢」按钮
  await expect(page.getByText("第 3 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  const indexesAfterGroup3 = drawCallGroupIndexes(controls);
  for (const expectedIndex of [0, 1, 2]) {
    expect(
      indexesAfterGroup3.filter((index) => index === expectedIndex),
    ).toHaveLength(1);
  }
  expect(
    indexesAfterGroup3.every((index) => index >= 0 && index <= 3),
  ).toBe(true);
  await dislikeAllButton.click();

  // 第 4 组：记录候选图 src 与当前 draw 调用次数
  await expect(page.getByText("第 4 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  const indexesAfterGroup4 = drawCallGroupIndexes(controls);
  for (const expectedIndex of [0, 1, 2, 3]) {
    expect(
      indexesAfterGroup4.filter((index) => index === expectedIndex),
    ).toHaveLength(1);
  }
  expect(
    indexesAfterGroup4.every((index) => index >= 0 && index <= 4),
  ).toBe(true);
  const drawCallsThrough3BeforeRollback = countDrawCallsThrough(controls, 3);
  const sourcesBeforeRollback = await readCandidateImageSources(page);
  expect(sourcesBeforeRollback).toHaveLength(4);
  for (const source of sourcesBeforeRollback) {
    expect(source).toContain("/mock-blind-assets/candidate-3-");
  }

  // 回退到第 3 组：横幅可见、回退按钮禁用（最多回退一组）
  await rollbackButton.click();
  await expect(page.getByTestId("blind-test-rollback-banner")).toBeVisible();
  await expect(page.getByTestId("blind-test-rollback-banner")).toContainText(
    "最多可回退一组",
  );
  await expect(page.getByText("第 3 组")).toBeVisible();
  await expect(rollbackButton).toBeDisabled();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectNoSourceLeak(page);
  expect(countDrawCallsThrough(controls, 3)).toBe(
    drawCallsThrough3BeforeRollback,
  );

  // 在第 3 组改选卡片 0 与卡片 2，保存修改后直接恢复第 4 组且不重新抽题
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-card-2").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );
  await expect(submitButton).toContainText("保存修改");
  await expectNoSourceLeak(page);
  await submitButton.click();

  await expect(page.getByText("第 4 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-rollback-banner")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  expect(countDrawCallsThrough(controls, 3)).toBe(
    drawCallsThrough3BeforeRollback,
  );
  expect(
    drawCallGroupIndexes(controls).every((index) => index >= 0 && index <= 4),
  ).toBe(true);
  const sourcesAfterRollback = await readCandidateImageSources(page);
  expect(sourcesAfterRollback).toEqual(sourcesBeforeRollback);
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);

  // 第 4 组点击「都不喜欢」进入耗尽态
  await dislikeAllButton.click();
  await expect(page.getByTestId("blind-test-exhausted")).toBeVisible();
  await expect(page.getByText("本局可见候选已全部看完")).toBeVisible();
  await expect(page.getByTestId("blind-test-reveal-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-rollback-btn")).toBeEnabled();
  await expectNoSourceLeak(page);
  const finalIndexes = drawCallGroupIndexes(controls);
  for (const expectedIndex of [0, 1, 2, 3]) {
    expect(
      finalIndexes.filter((index) => index === expectedIndex),
    ).toHaveLength(1);
  }
  expect(
    finalIndexes.filter((index) => index === 4).length,
  ).toBeGreaterThanOrEqual(1);
  expect(
    finalIndexes.every((index) => index >= 0 && index <= 4),
  ).toBe(true);
  for (const call of controls.drawCalls) {
    expect(call.body.group_index).toBe(call.groupIndex);
    expect(call.body.mode).toBe("free");
  }

  // 先进入匿名摘要，确认匿名统计且未发起正式揭晓请求
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("16");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "2",
  );
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
    "1",
  );
  await expectNoSourceLeak(page);
  expect(controls.revealCalls).toHaveLength(0);

  // 正式揭晓结果
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-session-ended")).toBeVisible();
  await expect(
    page.getByText("共完成 3 组挑选，找到 2 个偏好的画师串与模型组合。"),
  ).toBeVisible();
  const resultCards = page.getByTestId("blind-test-result-card");
  await expect(resultCards).toHaveCount(2);
  await expect(resultCards.nth(0)).toContainText("Alpha Anime XL");
  await expect(resultCards.nth(0)).toContainText(
    "artist:alpha_one, soft lighting",
  );
  await expect(resultCards.nth(0).getByTestId("blind-test-result-reason")).toHaveText(
    "在「站立」共 2 个题材中被选中 · 有效展示 3 次中选中 2 次",
  );
  await expect(resultCards.nth(1)).toContainText("Alpha Anime XL");
  await expect(resultCards.nth(1)).toContainText(
    "artist:gamma_three, watercolor",
  );
  await expect(resultCards.nth(1).getByTestId("blind-test-result-reason")).toHaveText(
    "在「站立」共 1 个题材中被选中 · 有效展示 3 次中选中 1 次",
  );

  expect(controls.revealCalls).toHaveLength(1);
  expect(controls.revealCalls[0]?.body).toEqual({
    exclude_nsfw_in_session: false,
    combos: [
      {
        combo_id: `${RUN_ALPHA}::col:0`,
        run_dir: RUN_ALPHA,
        style_key: "col:0",
        y_index: 0,
        selected_subject_keys: ["desc:subject-0", "desc:subject-2"],
        selected_subject_count: 2,
        selected_count: 2,
        shown_count: 3,
        selection_rate: 2 / 3,
        first_selected_order: 0,
        picked_images: [
          {
            run_dir: RUN_ALPHA,
            y_index: 0,
            x_index: 0,
            batch_index: 0,
            cache_key: "blind-g0-s0",
          },
          {
            run_dir: RUN_ALPHA,
            y_index: 0,
            x_index: 2,
            batch_index: 0,
            cache_key: "blind-g2-s0",
          },
        ],
      },
      {
        combo_id: `${RUN_ALPHA}::col:2`,
        run_dir: RUN_ALPHA,
        style_key: "col:2",
        y_index: 2,
        selected_subject_keys: ["desc:subject-2"],
        selected_subject_count: 1,
        selected_count: 1,
        shown_count: 3,
        selection_rate: 1 / 3,
        first_selected_order: 1,
        picked_images: [
          {
            run_dir: RUN_ALPHA,
            y_index: 2,
            x_index: 2,
            batch_index: 0,
            cache_key: "blind-g2-s2",
          },
        ],
      },
    ],
  });
});
