import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const RUN_ALPHA = "alpha-anime-xl";
const RUN_BETA = "beta-painter-v2";

const SLOT_SPECS = [
  { runDir: RUN_ALPHA, styleKey: "col:0", yIndex: 0 },
  { runDir: RUN_BETA, styleKey: "col:1", yIndex: 1 },
  { runDir: RUN_ALPHA, styleKey: "col:2", yIndex: 2 },
  { runDir: RUN_BETA, styleKey: "col:3", yIndex: 3 },
] as const;

interface MockStableId {
  run_dir: string;
  y_index: number;
  x_index: number;
  batch_index: number;
  cache_key: string;
}

interface MockImage {
  stable_id: MockStableId;
  display_url: string | null;
  thumb_url: string | null;
  width: number | null;
  height: number | null;
  blurhash: string | null;
  is_private: boolean;
  unavailable?: boolean;
}

interface MockSubjectLabel {
  zh?: string | null;
  en?: string | null;
}

interface MockPromptParts {
  artist: string | null;
  common_prompt: string | null;
}

interface MockResultCombo {
  combo_id: string;
  run_dir: string;
  model_name: string;
  style_key: string;
  y_index: number;
  artist_label: string;
  y_prompt_parts?: MockPromptParts | null;
  selected_subject_count: number;
  selected_subject_labels: MockSubjectLabel[];
  selected_count: number;
  shown_count: number;
  selection_rate: number;
  picked_images: MockImage[];
  sample_images: MockImage[];
  extra_sample_images?: MockImage[];
}

interface MockOptions {
  results: MockResultCombo[];
}

interface ClipboardTestWindow extends Window {
  __blindTestCopied?: string[];
}

function makeImage(input: {
  runDir: string;
  yIndex: number;
  xIndex: number;
  cacheKey: string;
  available?: boolean;
}): MockImage {
  const available = input.available !== false;
  return {
    stable_id: {
      run_dir: input.runDir,
      y_index: input.yIndex,
      x_index: input.xIndex,
      batch_index: 0,
      cache_key: input.cacheKey,
    },
    display_url: available
      ? `/mock-blind-assets/${input.cacheKey}.svg`
      : null,
    thumb_url: null,
    width: available ? 600 : null,
    height: available ? 800 : null,
    blurhash: null,
    is_private: false,
    ...(available ? {} : { unavailable: true }),
  };
}

const FIVE_RESULTS: MockResultCombo[] = [
  {
    combo_id: `${RUN_ALPHA}::col:0`,
    run_dir: RUN_ALPHA,
    model_name: "Alpha Anime XL",
    style_key: "col:0",
    y_index: 0,
    artist_label: "artist:alpha_one, soft lighting",
    y_prompt_parts: {
      artist: "artist:alpha_one",
      common_prompt: "soft lighting",
    },
    selected_subject_count: 2,
    selected_subject_labels: [
      { zh: "站立", en: "Standing" },
      { zh: "坐姿", en: "Sitting" },
    ],
    selected_count: 2,
    shown_count: 3,
    selection_rate: 2 / 3,
    picked_images: [
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 0,
        xIndex: 0,
        cacheKey: "t07-r0-picked",
      }),
    ],
    sample_images: [
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 0,
        xIndex: 1,
        cacheKey: "t07-r0-sample-1",
      }),
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 0,
        xIndex: 2,
        cacheKey: "t07-r0-sample-2",
      }),
    ],
    extra_sample_images: [
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 0,
        xIndex: 3,
        cacheKey: "t07-r0-extra-1",
      }),
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 0,
        xIndex: 4,
        cacheKey: "t07-r0-extra-2",
      }),
    ],
  },
  {
    combo_id: `${RUN_ALPHA}::col:2`,
    run_dir: RUN_ALPHA,
    model_name: "Alpha Anime XL",
    style_key: "col:2",
    y_index: 2,
    artist_label: "artist:gamma_three, watercolor",
    y_prompt_parts: null,
    selected_subject_count: 1,
    selected_subject_labels: [{ zh: "坐姿", en: "Sitting" }],
    selected_count: 1,
    shown_count: 1,
    selection_rate: 1,
    picked_images: [
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 2,
        xIndex: 0,
        cacheKey: "t07-r1-picked-missing",
        available: false,
      }),
    ],
    sample_images: [
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 2,
        xIndex: 1,
        cacheKey: "t07-r1-sample-1",
      }),
    ],
  },
  {
    combo_id: `${RUN_BETA}::col:1`,
    run_dir: RUN_BETA,
    model_name: "Beta Painter V2",
    style_key: "col:1",
    y_index: 1,
    artist_label: "artist:beta_two, ink sketch",
    y_prompt_parts: null,
    selected_subject_count: 1,
    selected_subject_labels: [{ zh: "夜景", en: "Night" }],
    selected_count: 2,
    shown_count: 3,
    selection_rate: 2 / 3,
    picked_images: [
      makeImage({
        runDir: RUN_BETA,
        yIndex: 1,
        xIndex: 0,
        cacheKey: "t07-r2-picked",
      }),
    ],
    sample_images: [],
  },
  {
    combo_id: `${RUN_BETA}::col:0`,
    run_dir: RUN_BETA,
    model_name: "Beta Painter V2",
    style_key: "col:0",
    y_index: 0,
    artist_label: "artist:alpha_one, soft lighting",
    y_prompt_parts: {
      artist: "artist:alpha_one",
      common_prompt: null,
    },
    selected_subject_count: 1,
    selected_subject_labels: [{ zh: "站立", en: "Standing" }],
    selected_count: 1,
    shown_count: 2,
    selection_rate: 0.5,
    picked_images: [
      makeImage({
        runDir: RUN_BETA,
        yIndex: 0,
        xIndex: 0,
        cacheKey: "t07-r3-picked",
      }),
    ],
    sample_images: [],
  },
  {
    combo_id: `${RUN_BETA}::col:3`,
    run_dir: RUN_BETA,
    model_name: "Beta Painter V2",
    style_key: "col:3",
    y_index: 3,
    artist_label: "artist:delta_four, cinematic",
    y_prompt_parts: null,
    selected_subject_count: 1,
    selected_subject_labels: [{ zh: "风景", en: "Landscape" }],
    selected_count: 1,
    shown_count: 3,
    selection_rate: 1 / 3,
    picked_images: [
      makeImage({
        runDir: RUN_BETA,
        yIndex: 3,
        xIndex: 0,
        cacheKey: "t07-r4-picked",
      }),
    ],
    sample_images: [],
  },
];

function makeCandidate(groupIndex: number, slotIndex: number) {
  const spec = SLOT_SPECS[slotIndex];
  if (!spec) throw new Error(`unexpected slot ${slotIndex}`);
  return {
    slot_index: slotIndex,
    slot_id: `t07-g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:t07-subject-${groupIndex}`,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `t07-blind-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/t07-candidate-${groupIndex}-${slotIndex}.svg`,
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
    subject_key: `desc:t07-subject-${groupIndex}`,
    candidates: SLOT_SPECS.map((_, slotIndex) =>
      makeCandidate(groupIndex, slotIndex),
    ),
  };
}

function makeSvgBody(pathname: string): string {
  let hash = 0;
  for (const char of pathname) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="hsl(${hash}, 55%, 45%)"/><circle cx="300" cy="400" r="120" fill="rgba(255,255,255,0.25)"/></svg>`;
}

async function installClipboardStub(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const testWindow = window as ClipboardTestWindow;
    testWindow.__blindTestCopied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          testWindow.__blindTestCopied?.push(text);
        },
      },
    });
  });
}

async function readCopiedTexts(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (window as ClipboardTestWindow).__blindTestCopied ?? [],
  );
}

async function installBlindTestMocks(
  page: Page,
  options: MockOptions,
): Promise<void> {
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
            name: "Alpha Anime XL",
            published_at: "2026-01-02T00:00:00.000Z",
          },
          {
            run_dir: RUN_BETA,
            name: "Beta Painter V2",
            published_at: "2026-01-01T00:00:00.000Z",
          },
        ],
        can_start: true,
      }),
    });
  });

  await page.route("**/api/blind-test/draw", async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as {
      group_index?: number;
    };
    const groupIndex =
      typeof body.group_index === "number" ? body.group_index : 0;
    if (groupIndex >= 1) {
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
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        viewer_variant: "public",
        results: options.results,
      }),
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
}

async function openResultsPage(page: Page): Promise<void> {
  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByTestId("blind-test-card-0")).toBeVisible();
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByTestId("blind-test-exhausted")).toBeVisible();
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
}

function resultCardByRank(page: Page, rank: number): Locator {
  return page.locator(
    `[data-testid="blind-test-result-card"][data-rank="${rank}"]`,
  );
}

async function expectNoFabricatedReason(card: Locator): Promise<void> {
  await expect(card).not.toContainText("匹配度");
  await expect(card).not.toContainText(/match/i);
  await expect(card).not.toContainText("%");
  await expect(card).not.toContainText("梦幻笔触");
}

test("五个选中组合展示 Top 3、折叠其余、关联跳转、图片区与画师串复制", async ({
  page,
}) => {
  await installClipboardStub(page);
  await installBlindTestMocks(page, { results: FIVE_RESULTS });
  await openResultsPage(page);

  const resultCards = page.getByTestId("blind-test-result-card");
  const topSection = page.getByTestId("blind-test-top-results");
  await expect(topSection).toBeVisible();
  await expect(topSection.getByTestId("blind-test-result-card")).toHaveCount(3);
  await expect(resultCards).toHaveCount(3);

  const remainingSection = page.getByTestId("blind-test-remaining-section");
  await expect(remainingSection).toBeVisible();
  const remainingToggle = page.getByTestId(
    "blind-test-toggle-remaining-btn",
  );
  await expect(remainingToggle).toHaveAttribute("aria-expanded", "false");
  await expect(remainingToggle).toContainText("展开其余 2 个组合");
  await expect(resultCardByRank(page, 4)).toHaveCount(0);
  await expect(resultCardByRank(page, 5)).toHaveCount(0);

  // #1：长画师串 + Mixer 拆分 + 实际题材理由 + 亲选优先与其余样图折叠
  const card1 = resultCardByRank(page, 1);
  await expect(card1).toHaveAttribute(
    "data-combo-id",
    `${RUN_ALPHA}::col:0`,
  );
  await expect(card1.getByTestId("blind-test-result-rank")).toHaveText("#1");
  await expect(card1.getByTestId("blind-test-result-model")).toHaveText(
    "Alpha Anime XL",
  );
  await expect(card1).toContainText("artist:alpha_one, soft lighting");
  await expect(
    card1.getByTestId("blind-test-result-reason"),
  ).toHaveText(
    "在「站立、坐姿」共 2 个题材中被选中 · 有效展示 3 次中选中 2 次",
  );
  await expect(
    card1.locator("dl").getByText("artist:alpha_one", { exact: true }),
  ).toBeVisible();
  await expect(
    card1.locator("dl").getByText("soft lighting", { exact: true }),
  ).toBeVisible();
  await expectNoFabricatedReason(card1);

  const primaryImages = card1.getByTestId("blind-test-primary-images");
  await expect(primaryImages.locator("figure")).toHaveCount(3);
  const primaryFigures = primaryImages.locator("figure");
  await expect(primaryFigures.nth(0)).toContainText("亲选");
  await expect(primaryFigures.nth(0).locator("img")).toHaveAttribute(
    "src",
    /t07-r0-picked\.svg$/,
  );
  await expect(primaryFigures.nth(1)).toContainText("样图");
  await expect(primaryFigures.nth(2)).toContainText("样图");

  await expect(card1.getByTestId("blind-test-extra-samples")).toHaveCount(0);
  const extraSamplesToggle = card1.getByTestId(
    "blind-test-toggle-extra-samples-btn",
  );
  await expect(extraSamplesToggle).toHaveAttribute("aria-expanded", "false");
  await expect(extraSamplesToggle).toContainText("展开其余 2 张样图");
  await extraSamplesToggle.click();
  await expect(extraSamplesToggle).toHaveAttribute("aria-expanded", "true");
  await expect(extraSamplesToggle).toContainText("收起其余 2 张样图");
  const extraSamples = card1.getByTestId("blind-test-extra-samples");
  await expect(extraSamples).toBeVisible();
  await expect(extraSamples.locator("figure")).toHaveCount(2);
  await expect(extraSamples.locator("figure").nth(0)).toContainText("样图");
  await extraSamplesToggle.click();
  await expect(card1.getByTestId("blind-test-extra-samples")).toHaveCount(0);
  await expect(extraSamplesToggle).toHaveAttribute("aria-expanded", "false");

  // #2：失效亲选图保留亲选标记与不可用占位，不被样图冒充
  const card2 = resultCardByRank(page, 2);
  await expect(card2.getByTestId("blind-test-result-rank")).toHaveText("#2");
  await expect(card2.getByTestId("blind-test-result-model")).toHaveText(
    "Alpha Anime XL",
  );
  await expect(
    card2.getByTestId("blind-test-result-reason"),
  ).toHaveText(
    "在「坐姿」共 1 个题材中被选中 · 有效展示 1 次中选中 1 次",
  );
  const card2Primary = card2.getByTestId("blind-test-primary-images");
  await expect(card2Primary.locator("figure")).toHaveCount(2);
  const unavailablePicked = card2Primary.locator("figure").nth(0);
  await expect(unavailablePicked).toContainText("亲选");
  await expect(
    unavailablePicked.getByTestId("blind-test-result-image-unavailable"),
  ).toHaveText("该图片当前不可用");
  await expect(unavailablePicked.locator("img")).toHaveCount(0);
  await expect(card2Primary.locator("figure").nth(1)).toContainText("样图");
  await expect(card2Primary.locator("figure").nth(1).locator("img")).toBeVisible();
  await expectNoFabricatedReason(card2);

  // #3：独立排名与模型信息
  const card3 = resultCardByRank(page, 3);
  await expect(card3.getByTestId("blind-test-result-rank")).toHaveText("#3");
  await expect(card3.getByTestId("blind-test-result-model")).toHaveText(
    "Beta Painter V2",
  );
  await expect(card3).toContainText("artist:beta_two, ink sketch");
  await expect(
    card3.getByTestId("blind-test-result-reason"),
  ).toHaveText(
    "在「夜景」共 1 个题材中被选中 · 有效展示 3 次中选中 2 次",
  );
  await expectNoFabricatedReason(card3);

  // 同画师串关联：多模型各自独立排名
  const relatedModels = card1.getByTestId("blind-test-related-models");
  await expect(relatedModels).toBeVisible();
  const relatedLink = relatedModels.getByTestId(
    "blind-test-related-model-link",
  );
  await expect(relatedLink).toHaveCount(1);
  await expect(relatedLink).toContainText("Beta Painter V2 · #4");

  // 手动展开其余 2 个组合并核对 #4/#5
  await remainingToggle.click();
  await expect(remainingToggle).toHaveAttribute("aria-expanded", "true");
  await expect(remainingToggle).toContainText("收起其余 2 个组合");
  await expect(resultCards).toHaveCount(5);
  const card4 = resultCardByRank(page, 4);
  const card5 = resultCardByRank(page, 5);
  await expect(card4).toHaveAttribute("data-combo-id", `${RUN_BETA}::col:0`);
  await expect(card4.getByTestId("blind-test-result-rank")).toHaveText("#4");
  await expect(card4.getByTestId("blind-test-result-model")).toHaveText(
    "Beta Painter V2",
  );
  await expect(card4).toContainText("artist:alpha_one, soft lighting");
  await expect(
    card4.getByTestId("blind-test-result-reason"),
  ).toHaveText(
    "在「站立」共 1 个题材中被选中 · 有效展示 2 次中选中 1 次",
  );
  await expect(
    card4.getByTestId("blind-test-copy-artist-part-btn"),
  ).toBeVisible();
  await expect(
    card4.getByTestId("blind-test-copy-common-part-btn"),
  ).toHaveCount(0);
  await expect(
    card4.getByTestId("blind-test-related-model-link"),
  ).toContainText("Alpha Anime XL · #1");
  await expectNoFabricatedReason(card4);

  await expect(card5.getByTestId("blind-test-result-rank")).toHaveText("#5");
  await expect(card5.getByTestId("blind-test-result-model")).toHaveText(
    "Beta Painter V2",
  );
  await expect(card5).toContainText("artist:delta_four, cinematic");
  await expect(
    card5.getByTestId("blind-test-result-reason"),
  ).toHaveText(
    "在「风景」共 1 个题材中被选中 · 有效展示 3 次中选中 1 次",
  );
  await expectNoFabricatedReason(card5);

  // 再次收起，然后点击 #1 的关联按钮自动展开并高亮 #4
  await remainingToggle.click();
  await expect(remainingToggle).toHaveAttribute("aria-expanded", "false");
  await expect(resultCards).toHaveCount(3);
  await relatedLink.click();
  await expect(remainingToggle).toHaveAttribute("aria-expanded", "true");
  await expect(resultCards).toHaveCount(5);
  await expect(card4).toBeVisible();
  await expect(card4).toHaveAttribute("data-highlighted", "true");
  await expect(card4).not.toHaveAttribute("data-highlighted", "true", {
    timeout: 4_000,
  });

  // 复制画师串与 Mixer 拆分部分
  const copyArtistButton = card1.getByTestId("blind-test-copy-artist-btn");
  await expect(copyArtistButton).toBeEnabled();
  await copyArtistButton.click();
  await expect(copyArtistButton).toContainText("已复制");
  await expect(page.getByText("已复制到剪贴板").first()).toBeVisible();
  await expect.poll(() => readCopiedTexts(page)).toEqual([
    "artist:alpha_one, soft lighting",
  ]);

  const copyArtistPartButton = card1.getByTestId(
    "blind-test-copy-artist-part-btn",
  );
  await expect(copyArtistPartButton).toBeEnabled();
  await copyArtistPartButton.click();
  await expect(copyArtistPartButton).toContainText("已复制");
  const copyCommonPartButton = card1.getByTestId(
    "blind-test-copy-common-part-btn",
  );
  await expect(copyCommonPartButton).toBeEnabled();
  await copyCommonPartButton.click();
  await expect(copyCommonPartButton).toContainText("已复制");
  await expect.poll(() => readCopiedTexts(page)).toEqual([
    "artist:alpha_one, soft lighting",
    "artist:alpha_one",
    "soft lighting",
  ]);
});

test("不足三个组合时按实际数量展示且不出现其余折叠控件", async ({ page }) => {
  await installBlindTestMocks(page, { results: FIVE_RESULTS.slice(0, 2) });
  await openResultsPage(page);

  const resultCards = page.getByTestId("blind-test-result-card");
  await expect(resultCards).toHaveCount(2);
  await expect(
    page.getByTestId("blind-test-top-results").getByTestId(
      "blind-test-result-card",
    ),
  ).toHaveCount(2);
  await expect(page.getByTestId("blind-test-remaining-section")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-toggle-remaining-btn")).toHaveCount(
    0,
  );

  const card1 = resultCardByRank(page, 1);
  const card2 = resultCardByRank(page, 2);
  await expect(card1.getByTestId("blind-test-result-rank")).toHaveText("#1");
  await expect(card2.getByTestId("blind-test-result-rank")).toHaveText("#2");
  await expect(card1.getByTestId("blind-test-result-model")).toHaveText(
    "Alpha Anime XL",
  );
  await expect(card2.getByTestId("blind-test-result-model")).toHaveText(
    "Alpha Anime XL",
  );
  await expect(
    card1.getByTestId("blind-test-result-reason"),
  ).toContainText("站立、坐姿");
  await expect(
    card2.getByTestId("blind-test-result-reason"),
  ).toContainText("坐姿");
  await expectNoFabricatedReason(card1);
  await expectNoFabricatedReason(card2);
});
