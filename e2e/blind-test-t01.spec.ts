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

const EXHAUSTED_AFTER_GROUP_INDEX = 3;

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

interface MockControls {
  drawGroupIndexes: number[];
}

function makeCandidate(groupIndex: number, slotIndex: number) {
  const spec = SLOT_SPECS[slotIndex];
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
  const sampleImages: Array<Record<string, unknown>> = [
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
  ];
  if (index === 0) {
    sampleImages.push({
      stable_id: {
        run_dir: combo.run_dir,
        y_index: combo.y_index,
        x_index: 60 + index,
        batch_index: 0,
        cache_key: `missing-sample-${index}`,
      },
      display_url: null,
      thumb_url: null,
      width: null,
      height: null,
      blurhash: null,
      is_private: false,
      unavailable: true,
    });
  }

  return {
    combo_id: combo.combo_id,
    run_dir: combo.run_dir,
    model_name: modelName,
    style_key: combo.style_key,
    y_index: combo.y_index,
    artist_label: artistLabel,
    y_prompt_parts:
      index === 0
        ? { artist: "artist:alpha_one", common_prompt: "soft lighting" }
        : null,
    selected_subject_count: combo.selected_subject_count,
    selected_subject_labels: combo.selected_subject_keys.map(() => ({
      zh: "站立",
      en: "Standing",
    })),
    selected_count: combo.selected_count,
    shown_count: combo.shown_count,
    selection_rate: combo.selection_rate,
    picked_images: pickedImages,
    sample_images: sampleImages,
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
  const controls: MockControls = { drawGroupIndexes: [] };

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
    const body = route.request().postDataJSON() as { group_index?: number };
    const groupIndex =
      typeof body?.group_index === "number" ? body.group_index : 0;
    controls.drawGroupIndexes.push(groupIndex);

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
    const body = route.request().postDataJSON() as {
      combos?: RankedComboInput[];
    };
    const combos = Array.isArray(body?.combos) ? body.combos : [];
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

test("游客完成多组盲测并在揭晓前零来源泄漏", async ({ page }) => {
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");

  await expect(
    page.getByRole("heading", { name: "画风盲测" }),
  ).toBeVisible();
  const startButton = page.getByTestId("blind-test-start-btn");
  await expect(startButton).toBeVisible();
  await expect(startButton).toHaveText("开始盲测");
  await expect(page.getByTestId("auth-login-dialog")).toHaveCount(0);
  await expectNoSourceLeak(page);

  await startButton.click();

  // 第 1 组：4 张候选图加载完成，匿名提示不泄漏来源
  await expect(page.getByTestId("blind-test-card-0")).toBeVisible();
  await expect(page.getByTestId("blind-test-card-3")).toBeVisible();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await expect(page.getByText("可自由选择 0～4 张图片")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-label",
    "选择候选图片 1",
  );
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator('main img[alt="候选图片 1"]')).toHaveCount(1);
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);

  // 第 1 组：0 张选中直接提交
  const submitButton = page.getByTestId("blind-test-submit-btn");
  await expect(submitButton).toBeEnabled();
  await submitButton.click();

  // 第 2 组：多选 2 张
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);

  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-card-2").click();
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-card-2")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-card-1")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-label",
    "已选择候选图片 1，再次点击取消",
  );
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );
  await expect(
    page.getByTestId("blind-test-card-0").getByText("已选"),
  ).toBeVisible();
  await expectNoSourceLeak(page);
  await submitButton.click();

  // 第 3 组：全选 4 张
  await expect(page.getByText("第 3 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);

  for (const slotIndex of [0, 1, 2, 3]) {
    await page.getByTestId(`blind-test-card-${slotIndex}`).click();
  }
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 4 张",
  );
  await expectNoSourceLeak(page);
  await submitButton.click();

  // 提交第 3 组后候选耗尽：展示耗尽提示与揭晓入口
  await expect(page.getByText("本局可见候选已全部看完")).toBeVisible();
  await expect(page.getByTestId("blind-test-reveal-btn")).toBeVisible();
  await expectNoSourceLeak(page);

  await page.getByTestId("blind-test-reveal-btn").click();

  // 先进入匿名摘要，确认匿名统计后再正式揭晓
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("12");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "4",
  );
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
    "2",
  );
  await expectNoSourceLeak(page);
  await page.getByTestId("blind-test-summary-reveal-btn").click();

  // 结果页：多个「画师串 + 具体评测模型」组合，不强制唯一冠军
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-session-ended")).toBeVisible();
  await expect(
    page.getByText("共完成 3 组挑选，找到 4 个偏好的画师串与模型组合。"),
  ).toBeVisible();

  const resultCards = page.getByTestId("blind-test-result-card");
  await expect(resultCards).toHaveCount(3);
  const remainingToggle = page.getByTestId("blind-test-toggle-remaining-btn");
  await expect(remainingToggle).toContainText("展开其余 1 个组合");
  await expect(remainingToggle).toHaveAttribute("aria-expanded", "false");
  await remainingToggle.click();
  await expect(remainingToggle).toHaveAttribute("aria-expanded", "true");
  await expect(resultCards).toHaveCount(4);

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
  await expect(resultCards.nth(2)).toContainText("Beta Painter V2");
  await expect(resultCards.nth(2)).toContainText(
    "artist:beta_two, ink sketch",
  );
  await expect(resultCards.nth(3)).toContainText("Beta Painter V2");
  await expect(resultCards.nth(3)).toContainText(
    "artist:delta_four, cinematic",
  );

  // 亲选图与样图，以及折叠的其余样图中的不可用图片占位
  await expect(resultCards.nth(0).getByText("亲选").first()).toBeVisible();
  await expect(resultCards.nth(0).getByText("样图").first()).toBeVisible();
  await expect(
    resultCards
      .nth(0)
      .locator('img[alt^="Alpha Anime XL 下的画风展示图"]'),
  ).toHaveCount(3);
  const extraSamplesToggle = resultCards
    .nth(0)
    .getByTestId("blind-test-toggle-extra-samples-btn");
  await expect(extraSamplesToggle).toBeVisible();
  await extraSamplesToggle.click();
  await expect(
    resultCards.nth(0).getByTestId("blind-test-extra-samples"),
  ).toBeVisible();
  await expect(
    resultCards.nth(0).getByTestId("blind-test-result-image-unavailable"),
  ).toHaveText("该图片当前不可用");
  await expect(resultCards.nth(0)).toContainText("artist:alpha_one");
  await expect(resultCards.nth(0)).toContainText("soft lighting");

  await expect
    .poll(
      async () =>
        resultCards
          .nth(0)
          .locator("img")
          .evaluateAll((images) =>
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

  // 再测一局：清空上一局状态并回到开始页
  await page.getByTestId("blind-test-restart-btn").click();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(0);
  await expectNoSourceLeak(page);

  expect(controls.drawGroupIndexes).toEqual([0, 1, 2, 3]);
});

test("零选中揭晓呈现零结果空状态并允许再测一局", async ({ page }) => {
  await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectNoSourceLeak(page);

  // 第 1 组不选任何图片并提交，进入第 2 组
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectNoSourceLeak(page);

  // 当前组不提交也不选择，先查看匿名摘要
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("4");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "0",
  );
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
    "0",
  );
  await expect(
    page.getByTestId("blind-test-summary-reveal-btn"),
  ).toHaveCount(0);
  await expectNoSourceLeak(page);
  await page.getByTestId("blind-test-summary-reveal-empty-btn").click();

  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(
    page.getByText("共完成 1 组挑选，找到 0 个偏好的画师串与模型组合。"),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-session-ended")).toBeVisible();

  const emptyState = page.getByTestId("blind-test-results-empty");
  await expect(emptyState).toBeVisible();
  await expect(emptyState).toContainText("本局没有选中的画风");
  await expect(emptyState).toContainText(
    "你还没有选中任何图片，可以再开一局继续凭直觉探索。",
  );
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(0);

  await page.getByTestId("blind-test-restart-btn").click();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-results-empty")).toHaveCount(0);
});
