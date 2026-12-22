import { expect, test, type Page } from "@playwright/test";

import { parseBlindDrawRequest } from "../lib/blind-test/draw-request";
import {
  drawNextBlindGroup,
  hasDrawableBlindGroup,
  listDrawableCatalogModels,
  type BlindDrawnGroup,
} from "../lib/blind-test/sampler";
import {
  makeComboId,
  serializeStableImageId,
  type BlindCandidateCard,
  type BlindDrawResponse,
  type BlindGroup,
  type BlindRankedCombo,
  type BlindRawCellCandidate,
  type BlindRevealedCombo,
  type BlindRevealedSampleImage,
  type BlindSubjectLabel,
} from "../lib/blind-test/types";

test.use({ viewport: { width: 1280, height: 800 } });

const RUN_ALPHA = "alpha-anime-xl";
const RUN_BETA = "beta-painter-v2";
const RUN_GAMMA = "gamma-ink-v3";

const MODEL_NAMES: Record<string, string> = {
  [RUN_ALPHA]: "Alpha Anime XL",
  [RUN_BETA]: "Beta Painter V2",
  [RUN_GAMMA]: "Gamma Ink V3",
};

const MODEL_PUBLISHED_AT: Record<string, string> = {
  [RUN_ALPHA]: "2026-01-03T00:00:00.000Z",
  [RUN_BETA]: "2026-01-02T00:00:00.000Z",
  [RUN_GAMMA]: "2026-01-01T00:00:00.000Z",
};

const MODEL_STYLE_COUNTS: Record<string, number> = {
  [RUN_ALPHA]: 24,
  [RUN_BETA]: 12,
  [RUN_GAMMA]: 8,
};

const SUBJECT_KEYS = ["desc:portrait", "desc:landscape", "desc:action"] as const;

const MODEL_ORDER = [RUN_ALPHA, RUN_BETA, RUN_GAMMA] as const;

interface BlindTestMockOptions {
  seed?: number;
  maxReturnedGroups?: number;
}

interface DrawCallRecord {
  body: Record<string, unknown>;
  status: number;
  returnedGroup: BlindDrawnGroup | null;
  responseGroup: BlindGroup | null;
}

interface RevealCallRecord {
  body: Record<string, unknown>;
  combos: BlindRankedCombo[];
  results: BlindRevealedCombo[];
}

interface MockControls {
  pool: BlindRawCellCandidate[];
  forbiddenSourceStrings: string[];
  drawCalls: DrawCallRecord[];
  returnedGroups: BlindDrawnGroup[];
  revealCalls: RevealCallRecord[];
}

function subjectSlug(subjectKey: string): string {
  return subjectKey.replace(/^desc:/, "");
}

function subjectLabelFor(subjectKey: string): BlindSubjectLabel {
  const slug = subjectSlug(subjectKey);
  return { zh: slug, en: slug };
}

function artistLabelFor(styleKey: string): string {
  const [collection, index] = styleKey.split(":");
  return `artist:${collection.replace(/-/g, "_")}_${index}, studio lighting`;
}

function makePool(): BlindRawCellCandidate[] {
  const pool: BlindRawCellCandidate[] = [];
  for (const [modelIndex, runDir] of MODEL_ORDER.entries()) {
    const styleCount = MODEL_STYLE_COUNTS[runDir] ?? 8;
    const modelSlug = `m${modelIndex}`;
    for (const [subjectIndex, subjectKey] of SUBJECT_KEYS.entries()) {
      const slug = subjectSlug(subjectKey);
      for (let styleIndex = 0; styleIndex < styleCount; styleIndex += 1) {
        const styleKey = `${slug}-${modelSlug}:${styleIndex}`;
        const cacheKey = `t04-${modelSlug}-${slug}-${styleIndex}`;
        pool.push({
          run_dir: runDir,
          model_name: MODEL_NAMES[runDir] ?? runDir,
          style_key: styleKey,
          y_index: subjectIndex * 100 + styleIndex,
          x_index: 0,
          batch_index: 0,
          subject_key: subjectKey,
          subject_label: subjectLabelFor(subjectKey),
          category: "normal",
          width: 512,
          height: 768,
          blurhash: null,
          display_webp: {
            bucket: "public",
            key: `runs/${runDir}/sha256/t04/${cacheKey}/display_webp.webp`,
            cache_key: cacheKey,
          },
          display_avif: null,
          thumb_webp: null,
          thumb_avif: null,
        });
      }
    }
  }
  return pool;
}

function buildCatalogRuns() {
  return MODEL_ORDER.map((runDir) => ({
    runDir,
    name: MODEL_NAMES[runDir] ?? runDir,
    publishedAt: MODEL_PUBLISHED_AT[runDir] ?? null,
  }));
}

function buildForbiddenSourceStrings(
  pool: BlindRawCellCandidate[],
): string[] {
  const forbidden = new Set<string>();
  for (const runDir of MODEL_ORDER) {
    forbidden.add(runDir);
    forbidden.add(MODEL_NAMES[runDir] ?? runDir);
  }
  for (const candidate of pool) {
    forbidden.add(candidate.style_key);
    forbidden.add(artistLabelFor(candidate.style_key));
  }
  return [...forbidden];
}

function makeLcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function candidateStableId(candidate: BlindRawCellCandidate) {
  const display = candidate.display_webp;
  if (!display) {
    throw new Error(`missing display variant for ${candidate.style_key}`);
  }
  return {
    run_dir: candidate.run_dir,
    y_index: candidate.y_index,
    x_index: candidate.x_index,
    batch_index: candidate.batch_index,
    cache_key: display.cache_key,
  };
}

function toCandidateCard(
  item: BlindDrawnGroup["candidates"][number],
  group: BlindDrawnGroup,
): BlindCandidateCard {
  const candidate = item.candidate;
  const display = candidate.display_webp;
  if (!display) {
    throw new Error(`missing display variant for ${candidate.style_key}`);
  }
  return {
    slot_index: item.slot_index,
    slot_id: item.slot_id,
    subject_key: group.subject_key,
    combo_id: makeComboId(candidate.run_dir, candidate.style_key),
    stable_id: candidateStableId(candidate),
    image: {
      display_url: `/mock-blind-assets/${encodeURIComponent(display.cache_key)}.svg`,
      thumb_url: null,
      width: candidate.width,
      height: candidate.height,
      blurhash: candidate.blurhash,
      is_private: false,
    },
  };
}

function toBlindGroup(group: BlindDrawnGroup): BlindGroup {
  return {
    group_index: group.group_index,
    subject_key: group.subject_key,
    candidates: group.candidates.map((item) => toCandidateCard(item, group)),
  };
}

function makeRevealedCombo(
  combo: BlindRankedCombo,
  pool: BlindRawCellCandidate[],
): BlindRevealedCombo {
  const pickedImages: BlindRevealedSampleImage[] = combo.picked_images.map(
    (stableId, index) => ({
      stable_id: stableId,
      display_url: `/mock-blind-assets/picked-${encodeURIComponent(stableId.cache_key)}-${index}.svg`,
      thumb_url: null,
      width: 512,
      height: 768,
      blurhash: null,
      is_private: false,
    }),
  );
  const sampleImages: BlindRevealedSampleImage[] = pool
    .filter(
      (candidate) =>
        candidate.run_dir === combo.run_dir &&
        candidate.style_key === combo.style_key,
    )
    .slice(0, 3)
    .map((candidate) => {
      const display = candidate.display_webp;
      if (!display) {
        throw new Error(`sample candidate missing display variant`);
      }
      return {
        stable_id: candidateStableId(candidate),
        display_url: `/mock-blind-assets/sample-${encodeURIComponent(display.cache_key)}.svg`,
        thumb_url: null,
        width: candidate.width,
        height: candidate.height,
        blurhash: candidate.blurhash,
        is_private: false,
      };
    });

  return {
    combo_id: combo.combo_id,
    run_dir: combo.run_dir,
    model_name: MODEL_NAMES[combo.run_dir] ?? combo.run_dir,
    style_key: combo.style_key,
    y_index: combo.y_index,
    artist_label: artistLabelFor(combo.style_key),
    y_prompt_parts: null,
    selected_subject_count: combo.selected_subject_count,
    selected_subject_labels: combo.selected_subject_keys.map((subjectKey) =>
      subjectLabelFor(subjectKey),
    ),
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

function readPostBody(route: {
  request(): { postDataJSON(): unknown };
}): Record<string, unknown> {
  const raw: unknown = route.request().postDataJSON();
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

async function installBlindTestMocks(
  page: Page,
  options: BlindTestMockOptions = {},
): Promise<MockControls> {
  const pool = makePool();
  const runs = buildCatalogRuns();
  const rng = makeLcg(options.seed ?? 20260401);
  const controls: MockControls = {
    pool,
    forbiddenSourceStrings: buildForbiddenSourceStrings(pool),
    drawCalls: [],
    returnedGroups: [],
    revealCalls: [],
  };

  await page.route("**/api/blind-test/catalog", async (route) => {
    const models = listDrawableCatalogModels(pool, runs);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        viewer_variant: "public",
        is_authenticated: false,
        global_show_nsfw: false,
        nsfw_enabled: true,
        models,
        can_start: hasDrawableBlindGroup(pool, { mode: "free" }),
      }),
    });
  });

  await page.route("**/api/blind-test/draw", async (route) => {
    const rawBody: unknown = route.request().postDataJSON();
    const body = readPostBody(route);
    const parsed = parseBlindDrawRequest(rawBody);
    if (!parsed) {
      controls.drawCalls.push({
        body,
        status: 400,
        returnedGroup: null,
        responseGroup: null,
      });
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: "Invalid blind test draw payload" }),
      });
      return;
    }

    const groupIndex = parsed.group_index ?? 0;
    const selection = drawNextBlindGroup(
      pool,
      {
        mode: parsed.mode ?? "free",
        targetRunDir: parsed.target_run_dir ?? null,
        shownImageKeys: parsed.shown_image_keys ?? [],
        shownStyleKeys: parsed.shown_style_keys ?? [],
        shownSubjectKeys: parsed.shown_subject_keys ?? [],
        lastSubjectKey: parsed.last_subject_key ?? null,
        modelAppearances: parsed.model_appearances ?? {},
        groupIndex,
      },
      rng,
    );

    if (selection.exhausted) {
      const payload: BlindDrawResponse = {
        exhausted: true,
        viewer_variant: "public",
      };
      controls.drawCalls.push({
        body,
        status: 200,
        returnedGroup: null,
        responseGroup: null,
      });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });
      return;
    }

    if (
      options.maxReturnedGroups !== undefined &&
      groupIndex >= options.maxReturnedGroups
    ) {
      const payload: BlindDrawResponse = {
        exhausted: true,
        viewer_variant: "public",
      };
      controls.drawCalls.push({
        body,
        status: 200,
        returnedGroup: null,
        responseGroup: null,
      });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });
      return;
    }

    const drawnGroup = selection.group;
    const responseGroup = toBlindGroup(drawnGroup);
    controls.drawCalls.push({
      body,
      status: 200,
      returnedGroup: drawnGroup,
      responseGroup,
    });
    controls.returnedGroups.push(drawnGroup);
    const payload: BlindDrawResponse = {
      exhausted: false,
      viewer_variant: "public",
      group: responseGroup,
    };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });

  await page.route("**/api/blind-test/reveal", async (route) => {
    const body = readPostBody(route);
    const combos = Array.isArray(body.combos)
      ? (body.combos as BlindRankedCombo[])
      : [];
    const results = combos.map((combo) => makeRevealedCombo(combo, pool));
    controls.revealCalls.push({ body, combos, results });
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
      docScrollWidth: doc.scrollWidth,
      docOverflow: doc.scrollWidth - window.innerWidth,
      mainScrollWidth: main?.scrollWidth ?? 0,
      mainClientWidth: main?.clientWidth ?? 0,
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

async function expectMinHeight(page: Page, testId: string, min = 43.5) {
  const locator = page.getByTestId(testId);
  await expect(locator).toBeVisible();
  await expect
    .poll(async () => (await locator.boundingBox())?.height ?? 0, {
      message: `${testId} 高度应 ≥ 44px`,
    })
    .toBeGreaterThanOrEqual(min);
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

async function expectNoSourceLeak(
  page: Page,
  forbiddenSourceStrings: readonly string[],
): Promise<void> {
  const surface = await collectPerceivableSurface(page);
  for (const forbidden of forbiddenSourceStrings) {
    expect(
      surface,
      `挑图阶段界面泄漏来源信息：${forbidden}`,
    ).not.toContain(forbidden.toLowerCase());
  }
}

async function expectStartMainHasNoModelLeak(page: Page): Promise<void> {
  const surface = await collectPerceivableSurface(page);
  const forbiddenTokens = MODEL_ORDER.flatMap((runDir) => [
    runDir,
    MODEL_NAMES[runDir] ?? runDir,
  ]);
  for (const token of forbiddenTokens) {
    expect(
      surface,
      `默认开始页不应出现模型信息：${token}`,
    ).not.toContain(token.toLowerCase());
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
      [...images].map((image) => image.getAttribute("src") ?? ""),
    );
}

const START_LOCALE_CASES = [
  { locale: "zh" as const, startButton: "开始盲测" },
  { locale: "en" as const, startButton: "Start blind test" },
] as const;

const START_VIEWPORTS = [
  { label: "桌面", width: 1280, height: 800 },
  { label: "移动", width: 390, height: 844 },
] as const;

test("开始页默认折叠不喧宾夺主且中英文桌面与移动布局稳定", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await installBlindTestMocks(page);

  for (const localeCase of START_LOCALE_CASES) {
    for (const viewport of START_VIEWPORTS) {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await page.goto(`/${localeCase.locale}/blind-test`);

      const startButton = page.getByTestId("blind-test-start-btn");
      await expect(startButton).toBeVisible();
      await expect(startButton).toBeEnabled();
      await expect(startButton).toHaveText(localeCase.startButton);

      const toggle = page.getByTestId("blind-test-model-picker-toggle");
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByTestId("blind-test-model-picker-panel")).toHaveCount(
        0,
      );
      await expectStartMainHasNoModelLeak(page);
      await expectNoHorizontalOverflow(
        page,
        `${localeCase.locale} ${viewport.label} 折叠态`,
      );
      await expectMinHeight(page, "blind-test-start-btn");
      await expectMinHeight(page, "blind-test-share-btn");
      await expectMinHeight(page, "blind-test-model-picker-toggle");

      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      const panel = page.getByTestId("blind-test-model-picker-panel");
      await expect(panel).toBeVisible();
      await expect(panel.getByRole("radio")).toHaveCount(3);
      for (const runDir of MODEL_ORDER) {
        const option = page.getByTestId(`blind-test-model-option-${runDir}`);
        await expect(option).toBeVisible();
        await expect(option).toContainText(MODEL_NAMES[runDir] ?? runDir);
      }
      const startModelButton = page.getByTestId("blind-test-start-model-btn");
      await expect(startModelButton).toBeVisible();
      await expect(startModelButton).toBeDisabled();
      await expectNoHorizontalOverflow(
        page,
        `${localeCase.locale} ${viewport.label} 展开态`,
      );
      await expectMinHeight(page, "blind-test-model-option-beta-painter-v2");
      await expectMinHeight(page, "blind-test-start-model-btn");
      await expectMinHeight(page, "blind-test-model-picker-toggle");
    }
  }
});

test("指定单模型开局严格限定 beta-painter-v2 且挑图阶段零来源泄漏", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const controls = await installBlindTestMocks(page, {
    seed: 20260401,
    maxReturnedGroups: 3,
  });

  await page.goto("/zh/blind-test");
  const toggle = page.getByTestId("blind-test-model-picker-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");

  const betaOption = page.getByTestId(`blind-test-model-option-${RUN_BETA}`);
  await betaOption.click();
  await expect(betaOption).toHaveAttribute("aria-checked", "true");
  const startModelButton = page.getByTestId("blind-test-start-model-btn");
  await expect(startModelButton).toBeEnabled();
  await startModelButton.click();

  // 第 1 组：选 1 张提交
  await expect(page.getByText("第 1 组")).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
  await page.getByTestId("blind-test-card-0").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
  await page.getByTestId("blind-test-submit-btn").click();

  // 第 2 组：都不喜欢
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
  await page.getByTestId("blind-test-dislike-all-btn").click();

  // 第 3 组：选 1 张提交
  await expect(page.getByText("第 3 组")).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
  await page.getByTestId("blind-test-card-1").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
  await page.getByTestId("blind-test-submit-btn").click();

  // 3 组后进入耗尽态
  await expect(page.getByTestId("blind-test-exhausted")).toBeVisible();
  await expect(page.getByText("本局可见候选已全部看完")).toBeVisible();
  await expectNoSourceLeak(page, controls.forbiddenSourceStrings);

  expect(controls.drawCalls).toHaveLength(4);
  expect(controls.drawCalls.map((call) => call.body.group_index)).toEqual([
    0, 1, 2, 3,
  ]);
  expect(
    controls.drawCalls.map(
      (call) => (call.body.shown_image_keys as string[] | undefined)?.length ?? 0,
    ),
  ).toEqual([0, 4, 8, 12]);
  expect(
    controls.drawCalls.map(
      (call) => (call.body.shown_style_keys as string[] | undefined)?.length ?? 0,
    ),
  ).toEqual([0, 4, 8, 12]);
  expect(
    controls.drawCalls.map(
      (call) =>
        (call.body.shown_subject_keys as string[] | undefined)?.length ?? 0,
    ),
  ).toEqual([0, 1, 2, 3]);
  for (const call of controls.drawCalls) {
    expect(call.status).toBe(200);
    expect(call.body.mode).toBe("model");
    expect(call.body.target_run_dir).toBe(RUN_BETA);
  }

  expect(controls.returnedGroups).toHaveLength(3);
  const returnedCandidates = controls.returnedGroups.flatMap(
    (group) => group.candidates,
  );
  expect(returnedCandidates).toHaveLength(12);
  for (const item of returnedCandidates) {
    expect(item.candidate.run_dir).toBe(RUN_BETA);
  }
  for (const group of controls.returnedGroups) {
    expect(group.candidates).toHaveLength(4);
    const styleKeys = group.candidates.map(
      (item) => item.candidate.style_key,
    );
    expect(new Set(styleKeys).size).toBe(4);
  }
  for (let index = 1; index < controls.returnedGroups.length; index += 1) {
    expect(controls.returnedGroups[index]?.subject_key).not.toBe(
      controls.returnedGroups[index - 1]?.subject_key,
    );
  }
  const returnedStableIds = returnedCandidates.map((item) =>
    serializeStableImageId(candidateStableId(item.candidate)),
  );
  expect(new Set(returnedStableIds).size).toBe(12);
  const responseStableIds = controls.returnedGroups.flatMap((group) =>
    toBlindGroup(group).candidates.map((candidate) =>
      serializeStableImageId(candidate.stable_id),
    ),
  );
  expect(responseStableIds).toHaveLength(12);
  expect(new Set(responseStableIds).size).toBe(12);

  // 先进入匿名摘要，确认匿名统计、零来源泄漏且未发起正式揭晓请求
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("12");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "2",
  );
  await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
  expect(controls.revealCalls).toHaveLength(0);

  // 正式揭晓结果只出现 Beta Painter V2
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
  for (let index = 0; index < 2; index += 1) {
    await expect(resultCards.nth(index)).toContainText(
      MODEL_NAMES[RUN_BETA] ?? RUN_BETA,
    );
    await expect(resultCards.nth(index)).not.toContainText(
      MODEL_NAMES[RUN_ALPHA] ?? RUN_ALPHA,
    );
    await expect(resultCards.nth(index)).not.toContainText(
      MODEL_NAMES[RUN_GAMMA] ?? RUN_GAMMA,
    );
  }
  expect(controls.revealCalls).toHaveLength(1);
  expect(controls.revealCalls[0]?.combos).toHaveLength(2);
  for (const combo of controls.revealCalls[0]?.combos ?? []) {
    expect(combo.run_dir).toBe(RUN_BETA);
  }
  const revealedResults = controls.revealCalls[0]?.results ?? [];
  expect(revealedResults).toHaveLength(2);
  for (const result of revealedResults) {
    expect(result.run_dir).toBe(RUN_BETA);
    expect(result.model_name).toBe(MODEL_NAMES[RUN_BETA] ?? RUN_BETA);
  }
});

test("自由探索连续 6 组保持模型均衡、同组混合、无重复图且题材轮换", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const controls = await installBlindTestMocks(page, {
    seed: 20260402,
    maxReturnedGroups: 6,
  });

  await page.goto("/zh/blind-test");

  // 曾展开并选中单模型、折叠后再启动单模型局并重启，确认自由探索主按钮仍走自由探索
  const toggle = page.getByTestId("blind-test-model-picker-toggle");
  await toggle.click();
  const betaOption = page.getByTestId(`blind-test-model-option-${RUN_BETA}`);
  await betaOption.click();
  await expect(betaOption).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("blind-test-model-picker-panel")).toHaveCount(0);

  await toggle.click();
  await expect(betaOption).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("blind-test-start-model-btn").click();
  await expect(page.getByTestId("blind-test-card-0")).toBeVisible();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "0",
  );
  await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
  expect(controls.revealCalls).toHaveLength(0);
  await page.getByTestId("blind-test-summary-reveal-empty-btn").click();
  await expect(page.getByTestId("blind-test-results-empty")).toBeVisible();
  const modelSessionDrawCalls = [...controls.drawCalls];
  const modelSessionIndexes = modelSessionDrawCalls.map(
    (call) => call.body.group_index,
  );
  const modelGroup0Calls = modelSessionDrawCalls.filter(
    (call) => call.body.group_index === 0,
  );
  expect(modelGroup0Calls).toHaveLength(1);
  expect(modelGroup0Calls[0]?.body.mode).toBe("model");
  expect(modelGroup0Calls[0]?.body.target_run_dir).toBe(RUN_BETA);
  expect(
    modelSessionIndexes.every((index) => index === 0 || index === 1),
  ).toBe(true);
  for (const call of modelSessionDrawCalls) {
    expect(call.status).toBe(200);
    expect(call.body.mode).toBe("model");
    expect(call.body.target_run_dir).toBe(RUN_BETA);
  }

  await page.getByTestId("blind-test-restart-btn").click();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("blind-test-model-picker-panel")).toHaveCount(0);

  await toggle.click();
  await expect(
    page.getByTestId(`blind-test-model-option-${RUN_BETA}`),
  ).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("blind-test-start-model-btn")).toBeDisabled();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  // 后续按 mode === "free" 过滤只针对自由探索，忽略上一局可能仍在途的预加载请求
  await page.getByTestId("blind-test-start-btn").click();
  const uiImageSources: string[] = [];

  for (let groupIndex = 0; groupIndex < 6; groupIndex += 1) {
    await expect(page.getByText(`第 ${groupIndex + 1} 组`)).toBeVisible();
    await expectCandidateImagesLoaded(page);
    await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
    const sources = await readCandidateImageSources(page);
    expect(sources).toHaveLength(4);
    uiImageSources.push(...sources);
    if (groupIndex % 2 === 0) {
      await page.getByTestId("blind-test-card-0").click();
      await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
        "已选 1 张",
      );
      await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
      await page.getByTestId("blind-test-submit-btn").click();
    } else {
      await page.getByTestId("blind-test-dislike-all-btn").click();
    }
  }

  await expect(page.getByTestId("blind-test-exhausted")).toBeVisible();
  await expectNoSourceLeak(page, controls.forbiddenSourceStrings);
  expect(new Set(uiImageSources).size).toBe(24);

  const freeDrawCalls = controls.drawCalls.filter(
    (call) => call.body.mode === "free",
  );
  for (const call of freeDrawCalls) {
    expect(call.status).toBe(200);
    expect(call.body.target_run_dir).toBeNull();
  }
  const freeCallsByGroupIndex = new Map<number, DrawCallRecord>();
  for (const call of freeDrawCalls) {
    const groupIndex = call.body.group_index;
    if (typeof groupIndex !== "number") continue;
    const existing = freeCallsByGroupIndex.get(groupIndex);
    if (
      !existing ||
      (existing.returnedGroup === null && call.returnedGroup !== null)
    ) {
      freeCallsByGroupIndex.set(groupIndex, call);
    }
  }
  expect(
    [...freeCallsByGroupIndex.keys()].sort((left, right) => left - right),
  ).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(
    freeDrawCalls.every((call) => {
      const groupIndex = call.body.group_index;
      return (
        typeof groupIndex === "number" && groupIndex >= 0 && groupIndex <= 6
      );
    }),
  ).toBe(true);

  const freeGroups: BlindDrawnGroup[] = [];
  for (let groupIndex = 0; groupIndex < 6; groupIndex += 1) {
    const call = freeCallsByGroupIndex.get(groupIndex);
    expect(call?.status).toBe(200);
    expect(
      call?.returnedGroup,
      `缺少 group_index=${groupIndex} 的抽题结果`,
    ).not.toBeNull();
    if (!call?.returnedGroup) continue;
    expect(call.returnedGroup.group_index).toBe(groupIndex);
    freeGroups.push(call.returnedGroup);
  }
  expect(freeGroups).toHaveLength(6);

  const expectedImageKeys: string[] = [];
  const expectedStyleKeys: string[] = [];
  const expectedSubjectKeys: string[] = [];
  const expectedModelAppearances: Record<string, number> = {};

  for (let groupIndex = 0; groupIndex <= 6; groupIndex += 1) {
    const call = freeCallsByGroupIndex.get(groupIndex);
    expect(call, `缺少 group_index=${groupIndex} 的抽题调用`).toBeDefined();
    if (!call) continue;
    const body = call.body;
    expect(body.group_index).toBe(groupIndex);
    expect(body.shown_image_keys).toEqual(expectedImageKeys);
    expect(body.shown_style_keys).toEqual(expectedStyleKeys);
    expect(body.shown_subject_keys).toEqual(expectedSubjectKeys);
    expect(body.last_subject_key).toBe(
      expectedSubjectKeys.length > 0
        ? expectedSubjectKeys[expectedSubjectKeys.length - 1]
        : null,
    );
    expect(body.model_appearances).toEqual(expectedModelAppearances);

    const group = freeGroups[groupIndex];
    if (!group) continue;
    expectedSubjectKeys.push(group.subject_key);
    for (const item of group.candidates) {
      expectedImageKeys.push(
        serializeStableImageId(candidateStableId(item.candidate)),
      );
      expectedStyleKeys.push(item.candidate.style_key);
      expectedModelAppearances[item.candidate.run_dir] =
        (expectedModelAppearances[item.candidate.run_dir] ?? 0) + 1;
    }
  }
  expect(expectedImageKeys).toHaveLength(24);
  expect(expectedStyleKeys).toHaveLength(24);
  expect(expectedSubjectKeys).toHaveLength(6);

  const allCandidates = freeGroups.flatMap((group) => group.candidates);
  expect(allCandidates).toHaveLength(24);

  // 模型出场均衡（max - min <= 1）且至少存在同组混合
  const modelAppearances: Record<string, number> = {};
  for (const item of allCandidates) {
    modelAppearances[item.candidate.run_dir] =
      (modelAppearances[item.candidate.run_dir] ?? 0) + 1;
  }
  expect(Object.keys(modelAppearances).sort()).toEqual(
    [...MODEL_ORDER].sort(),
  );
  const appearanceCounts = Object.values(modelAppearances);
  expect(Math.max(...appearanceCounts) - Math.min(...appearanceCounts)).toBeLessThanOrEqual(
    1,
  );
  expect(
    freeGroups.some(
      (group) =>
        new Set(group.candidates.map((item) => item.candidate.run_dir)).size >
        1,
    ),
  ).toBe(true);

  // 同组画师串无重复
  for (const group of freeGroups) {
    expect(group.candidates).toHaveLength(4);
    expect(
      new Set(group.candidates.map((item) => item.candidate.style_key)).size,
    ).toBe(4);
  }

  // 24 张图片 stable_id 全部唯一
  const returnedStableIds = allCandidates.map((item) =>
    serializeStableImageId(candidateStableId(item.candidate)),
  );
  expect(returnedStableIds).toHaveLength(24);
  expect(new Set(returnedStableIds).size).toBe(24);
  const responseStableIds = [0, 1, 2, 3, 4, 5].flatMap(
    (groupIndex) =>
      freeCallsByGroupIndex
        .get(groupIndex)
        ?.responseGroup?.candidates.map((candidate) =>
          serializeStableImageId(candidate.stable_id),
        ) ?? [],
  );
  expect(responseStableIds).toHaveLength(24);
  expect(new Set(responseStableIds).size).toBe(24);

  // 题材轮换：每题材都出现且相邻两组不重复
  const subjectKeys = freeGroups.map((group) => group.subject_key);
  expect(new Set(subjectKeys)).toEqual(new Set(SUBJECT_KEYS));
  for (let index = 1; index < subjectKeys.length; index += 1) {
    expect(subjectKeys[index]).not.toBe(subjectKeys[index - 1]);
  }
});

test("mock 抽取接口对非法请求返回 400", async ({ page }) => {
  await installBlindTestMocks(page);
  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();

  const status = await page.evaluate(async () => {
    const response = await fetch("/api/blind-test/draw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "model", target_run_dir: "BadRun" }),
    });
    return response.status;
  });
  expect(status).toBe(400);
});
