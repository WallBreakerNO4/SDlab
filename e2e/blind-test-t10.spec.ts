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
  "col:4": "artist:epsilon_five, oil paint",
  "col:5": "artist:zeta_six, marker sketch",
  "col:6": "artist:eta_seven, pastel",
  "col:7": "artist:theta_eight, studio light",
  "col:8": "artist:iota_nine, gouache",
  "col:9": "artist:kappa_ten, ligne claire",
  "col:10": "artist:lambda_eleven, charcoal",
  "col:11": "artist:mu_twelve, cel shading",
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

type CandidateVariant = "base" | "regroup" | "replacement";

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
  groupIndex: number;
  body: Record<string, unknown>;
  replaceSlot: Record<string, unknown> | null;
}

interface RevealCall {
  body: Record<string, unknown>;
  combos: RankedComboInput[];
}

interface AssetRequest {
  pathname: string;
  search: string;
  retry: number | null;
  url: string;
  callIndex: number;
}

type DrawMockResult =
  | { kind: "json"; status: number; body: unknown }
  | { kind: "abort" };

type AssetMockResult = { status?: number; abort?: boolean };

interface DrawResponderContext {
  body: Record<string, unknown>;
  groupIndex: number;
  callIndex: number;
  replaceSlot: Record<string, unknown> | null;
}

type DrawResponder = (ctx: DrawResponderContext) => DrawMockResult | Promise<DrawMockResult>;

type AssetResponder = (ctx: AssetRequest) => AssetMockResult | Promise<AssetMockResult>;

interface MockControls {
  drawCalls: DrawCall[];
  revealCalls: RevealCall[];
  assetRequests: AssetRequest[];
  drawResponder: DrawResponder | null;
  assetResponder: AssetResponder | null;
}

interface MockOptions {
  exhaustedAfterGroupIndex?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function slotSpecFor(slotIndex: number, variant: CandidateVariant) {
  const base = SLOT_SPECS[slotIndex]!;
  if (variant === "base") {
    return { runDir: base.runDir, styleKey: base.styleKey, yIndex: base.yIndex };
  }
  if (variant === "regroup") {
    return {
      runDir: slotIndex % 2 === 0 ? RUN_BETA : RUN_ALPHA,
      styleKey: `col:${4 + slotIndex}`,
      yIndex: 4 + slotIndex,
    };
  }
  return {
    runDir: base.runDir,
    styleKey: `col:${8 + slotIndex}`,
    yIndex: 8 + slotIndex,
  };
}

function makeCandidate(
  groupIndex: number,
  slotIndex: number,
  variant: CandidateVariant = "base",
  subjectKey: string = `desc:subject-${groupIndex}`,
) {
  const spec = slotSpecFor(slotIndex, variant);
  return {
    slot_index: slotIndex,
    slot_id: `t10-${variant}-g${groupIndex}-slot-${slotIndex}`,
    subject_key: subjectKey,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `t10-${variant}-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/t10-${variant}-candidate-${groupIndex}-${slotIndex}.svg`,
      thumb_url: null,
      width: 600,
      height: 800,
      blurhash: null,
      is_private: false,
    },
  };
}

function makeGroup(
  groupIndex: number,
  variant: CandidateVariant = "base",
  subjectKey: string = `desc:subject-${groupIndex}`,
) {
  return {
    group_index: groupIndex,
    subject_key: subjectKey,
    candidates: SLOT_SPECS.map((_, slotIndex) =>
      makeCandidate(groupIndex, slotIndex, variant, subjectKey),
    ),
  };
}

function drawGroupResponse(groupIndex: number, variant: CandidateVariant = "base"): DrawMockResult {
  return {
    kind: "json",
    status: 200,
    body: {
      exhausted: false,
      viewer_variant: "public",
      group: makeGroup(groupIndex, variant),
    },
  };
}

function drawExhaustedResponse(): DrawMockResult {
  return {
    kind: "json",
    status: 200,
    body: {
      exhausted: true,
      viewer_variant: "public",
    },
  };
}

function replaceSlotResponse(
  groupIndex: number,
  slotIndex: number,
  subjectKey: string,
  variant: CandidateVariant = "replacement",
): DrawMockResult {
  return {
    kind: "json",
    status: 200,
    body: {
      replaced: true,
      viewer_variant: "public",
      candidate: makeCandidate(groupIndex, slotIndex, variant, subjectKey),
    },
  };
}

function replaceSlotExhaustedResponse(): DrawMockResult {
  return {
    kind: "json",
    status: 200,
    body: {
      replaced: false,
      exhausted: true,
      viewer_variant: "public",
    },
  };
}

function makeRevealedCombo(combo: RankedComboInput, index: number) {
  const modelName = MODEL_NAMES[combo.run_dir] ?? combo.run_dir;
  const artistLabel = STYLE_LABELS[combo.style_key] ?? combo.style_key;
  const pickedImages = combo.picked_images.map((stableId, pickedIndex) => ({
    stable_id: stableId,
    display_url: `/mock-blind-assets/t10-result-picked-${index}-${pickedIndex}.svg`,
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
          cache_key: `t10-sample-${index}`,
        },
        display_url: `/mock-blind-assets/t10-result-sample-${index}.svg`,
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
  const controls: MockControls = {
    drawCalls: [],
    revealCalls: [],
    assetRequests: [],
    drawResponder: null,
    assetResponder: null,
  };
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
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    const rawGroupIndex = body.group_index;
    const groupIndex = typeof rawGroupIndex === "number" ? rawGroupIndex : 0;
    const rawReplaceSlot = body.replace_slot;
    const replaceSlot = isRecord(rawReplaceSlot) ? rawReplaceSlot : null;
    const callIndex = controls.drawCalls.filter(
      (call) =>
        call.groupIndex === groupIndex &&
        (call.replaceSlot !== null) === (replaceSlot !== null),
    ).length;
    controls.drawCalls.push({ groupIndex, body, replaceSlot });

    let result: DrawMockResult;
    if (controls.drawResponder) {
      result = await controls.drawResponder({
        body,
        groupIndex,
        callIndex,
        replaceSlot,
      });
    } else if (replaceSlot) {
      const slotIndex =
        typeof replaceSlot.slot_index === "number" ? replaceSlot.slot_index : 0;
      const replaceGroupIndex =
        typeof replaceSlot.group_index === "number"
          ? replaceSlot.group_index
          : groupIndex;
      const subjectKey =
        typeof replaceSlot.subject_key === "string"
          ? replaceSlot.subject_key
          : `desc:subject-${replaceGroupIndex}`;
      result = replaceSlotResponse(replaceGroupIndex, slotIndex, subjectKey);
    } else if (groupIndex >= exhaustedAfterGroupIndex) {
      result = drawExhaustedResponse();
    } else {
      result = drawGroupResponse(groupIndex);
    }

    if (result.kind === "abort") {
      await route.abort("failed");
      return;
    }
    await route.fulfill({
      status: result.status,
      contentType: "application/json",
      body: JSON.stringify(result.body),
    });
  });

  await page.route("**/api/blind-test/reveal", async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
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
    const url = new URL(route.request().url());
    const rawRetry = url.searchParams.get("_bt_retry");
    const retry = rawRetry === null ? null : Number(rawRetry);
    const callIndex = controls.assetRequests.filter(
      (request) => request.pathname === url.pathname,
    ).length;
    const request: AssetRequest = {
      pathname: url.pathname,
      search: url.search,
      retry,
      url: route.request().url(),
      callIndex,
    };
    controls.assetRequests.push(request);

    const result: AssetMockResult = controls.assetResponder
      ? await controls.assetResponder(request)
      : { status: 200 };
    if (result.abort) {
      await route.abort("failed");
      return;
    }
    const status = result.status ?? 200;
    if (status !== 200) {
      await route.fulfill({
        status,
        contentType: "text/plain",
        body: "asset error",
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: makeSvgBody(url.pathname),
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

async function readCardImageSources(page: Page): Promise<string[]> {
  return page
    .locator('main img[alt^="候选图片"]')
    .evaluateAll((images) =>
      [...images]
        .map((image) => image.getAttribute("src") ?? "")
        .sort(),
    );
}

function normalizeStableKey(value: unknown): string {
  if (!isRecord(value)) return "";
  return `${String(value.run_dir)}:${String(value.y_index)}:${String(value.x_index)}:${String(value.batch_index)}:${String(value.cache_key)}`;
}

async function readCardImageSrc(
  page: Page,
  slotIndex: number,
): Promise<string> {
  return (
    (await page
      .getByTestId(`blind-test-card-${slotIndex}`)
      .locator("img")
      .getAttribute("src")) ?? ""
  );
}

async function expectCardImageStatus(
  page: Page,
  slotIndex: number,
  status: string,
  timeout?: number,
) {
  await expect(page.getByTestId(`blind-test-card-${slotIndex}`)).toHaveAttribute(
    "data-image-status",
    status,
    timeout ? { timeout } : undefined,
  );
}

test("预加载下一组并预热图片，提交零重复请求且未展示候选不污染摘要与揭晓", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);

  // 进入第 1 组后无需提交即自动预加载 group_index 1 并预热其 4 张图
  await expect
    .poll(
      () =>
        controls.drawCalls.filter(
          (call) => call.groupIndex === 1 && call.replaceSlot === null,
        ).length,
      { timeout: 5_000 },
    )
    .toBe(1);
  await expect
    .poll(
      () =>
        new Set(
          controls.assetRequests
            .filter((request) =>
              request.pathname.includes("/t10-base-candidate-1-"),
            )
            .map((request) => request.pathname),
        ).size,
      { timeout: 5_000 },
    )
    .toBe(4);
  const preloadCall = controls.drawCalls.find(
    (call) => call.groupIndex === 1 && call.replaceSlot === null,
  );
  expect(preloadCall?.body.group_index).toBe(1);
  expect(preloadCall?.body.mode).toBe("free");
  expect(
    (preloadCall?.body.shown_image_keys as string[]).some((key) =>
      key.includes("t10-base-g0-s0"),
    ),
  ).toBe(true);

  // 后续抽题改为慢响应：提交第 1 组时应当立刻切入已预加载的第 2 组，不等待新请求
  const slowDrawGate: { release: (() => void) | null } = { release: null };
  controls.drawResponder = async ({ groupIndex, replaceSlot }) => {
    if (replaceSlot) {
      return replaceSlotExhaustedResponse();
    }
    if (groupIndex === 1) {
      return drawGroupResponse(1, "base");
    }
    if (groupIndex >= 2) {
      await new Promise<void>((resolve) => {
        slowDrawGate.release = resolve;
      });
      return drawExhaustedResponse();
    }
    return drawGroupResponse(groupIndex, "base");
  };

  try {
    await page.getByTestId("blind-test-card-0").click();
    await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
      "已选 1 张",
    );
    await page.getByTestId("blind-test-submit-btn").click();
    await expect(page.getByText("第 2 组")).toBeVisible({ timeout: 800 });
    await expectCandidateImagesLoaded(page);
    await expectNoSourceLeak(page);
    expect(
      controls.drawCalls.filter(
        (call) => call.groupIndex === 1 && call.replaceSlot === null,
      ),
    ).toHaveLength(1);
    const sources = await readCardImageSources(page);
    expect(sources).toHaveLength(4);
    for (const source of sources) {
      expect(source).toContain("/mock-blind-assets/t10-base-candidate-1-");
    }

    // 第 2 组尚未提交就提前查看摘要并揭晓：未提交组与预加载候选都不得进入统计或揭晓数据
    await page.getByTestId("blind-test-reveal-btn").click();
    await expect(page.getByTestId("blind-test-summary")).toBeVisible();
    await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("4");
    await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
      "1",
    );
    await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
      "0",
    );
    await expectNoSourceLeak(page);
    expect(controls.revealCalls).toHaveLength(0);

    await page.getByTestId("blind-test-summary-reveal-btn").click();
    await expect(
      page.getByRole("heading", { name: "本局盲测结果" }),
    ).toBeVisible();
    expect(controls.revealCalls).toHaveLength(1);
    const revealBody = JSON.stringify(controls.revealCalls[0]?.body ?? {});
    expect(revealBody).not.toContain("t10-base-g1-");
    expect(revealBody).not.toContain("t10-base-g2-");
    expect(controls.revealCalls[0]?.combos).toHaveLength(1);
    expect(controls.revealCalls[0]?.combos[0]?.picked_images).toHaveLength(1);
    expect(
      normalizeStableKey(controls.revealCalls[0]?.combos[0]?.picked_images[0]),
    ).toContain("t10-base-g0-s0");
  } finally {
    slowDrawGate.release?.();
  }
});

test("单张图片自动重试 2 次第 3 次成功，不触发单槽替换且重试期间禁止整组提交", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);
  const failingPath = "/mock-blind-assets/t10-base-candidate-0-1.svg";
  controls.assetResponder = async (request) => {
    if (request.pathname === failingPath) {
      if (request.callIndex < 2) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        return { status: 500 };
      }
      return { status: 200 };
    }
    return { status: 200 };
  };

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expect(
    page.getByTestId("blind-test-submit-btn"),
  ).toBeDisabled();
  await expect
    .poll(() =>
      page.getByTestId("blind-test-card-1").getAttribute("data-image-status"),
    )
    .toMatch(/loading|retrying/);
  await expectNoSourceLeak(page);

  await expectCardImageStatus(page, 1, "loaded", 5_000);
  await expectCandidateImagesLoaded(page);
  await expect(page.getByTestId("blind-test-submit-btn")).toBeEnabled();
  const slot1Src = await readCardImageSrc(page, 1);
  expect(slot1Src).toContain(failingPath);
  expect(slot1Src).toContain("_bt_retry=2");

  const slot1Requests = controls.assetRequests.filter(
    (request) => request.pathname === failingPath,
  );
  expect(slot1Requests.map((request) => request.retry)).toEqual([null, 1, 2]);
  expect(
    controls.drawCalls.filter((call) => call.replaceSlot !== null),
  ).toHaveLength(0);
  await expectNoSourceLeak(page);
});

test("单张图片连续 3 次失败自动单槽替换并保留其余 3 张与已选状态，坏图不进揭晓", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);
  const failingPath = "/mock-blind-assets/t10-base-candidate-0-1.svg";
  const retryGate: { release: (() => void) | null } = { release: null };
  const retryHeld = new Promise<void>((resolve) => {
    retryGate.release = resolve;
  });
  controls.assetResponder = async (request) => {
    if (request.pathname === failingPath) {
      if (request.callIndex === 1) {
        await retryHeld;
        return { status: 500 };
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
      return { status: 500 };
    }
    return { status: 200 };
  };

  try {
    await page.goto("/zh/blind-test");
    await page.getByTestId("blind-test-start-btn").click();
    await expectGroupHeadingVisible(page, 1);
    await expectCardImageStatus(page, 0, "loaded");
    await expectCardImageStatus(page, 2, "loaded");
    await expectCardImageStatus(page, 3, "loaded");
    await expect
      .poll(() =>
        page.getByTestId("blind-test-card-1").getAttribute("data-image-status"),
      )
      .toMatch(/loading|retrying|replacing/);

    const srcBefore0 = await readCardImageSrc(page, 0);
    const srcBefore2 = await readCardImageSrc(page, 2);
    const srcBefore3 = await readCardImageSrc(page, 3);

    // 坏图仍在重试期间（由 mock 门控挂起第二次失败请求），其余 3 张已加载卡片可正常勾选
    await expectCardImageStatus(page, 1, "retrying");
    await page.getByTestId("blind-test-card-0").click();
    await page.getByTestId("blind-test-card-2").click();
    await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
      "已选 2 张",
    );
    await expect(page.getByTestId("blind-test-submit-btn")).toBeDisabled();

    retryGate.release?.();
    await expect
      .poll(
        () =>
          controls.drawCalls.filter((call) => call.replaceSlot !== null).length,
        { timeout: 5_000 },
      )
      .toBe(1);
    const replaceCall = controls.drawCalls.find(
      (call) => call.replaceSlot !== null,
    );
    expect(replaceCall?.body.group_index).toBe(0);
    expect(replaceCall?.replaceSlot?.group_index).toBe(0);
    expect(replaceCall?.replaceSlot?.slot_index).toBe(1);
    expect(replaceCall?.replaceSlot?.subject_key).toBe("desc:subject-0");
    expect(replaceCall?.replaceSlot?.keep_style_keys).toEqual([
      "col:0",
      "col:2",
      "col:3",
    ]);
    expect(replaceCall?.replaceSlot?.excluded_image_keys).toContain(
      "beta-painter-v2:1:0:0:t10-base-g0-s1",
    );

    await expectCardImageStatus(page, 1, "loaded", 5_000);
    await expectCandidateImagesLoaded(page);
    const replacementSrc = await readCardImageSrc(page, 1);
    expect(replacementSrc).toContain(
      "/mock-blind-assets/t10-replacement-candidate-0-1.svg",
    );
    expect(await readCardImageSrc(page, 0)).toBe(srcBefore0);
    expect(await readCardImageSrc(page, 2)).toBe(srcBefore2);
    expect(await readCardImageSrc(page, 3)).toBe(srcBefore3);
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
    await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
      "已选 2 张",
    );
    await expect(page.getByTestId("blind-test-submit-btn")).toBeEnabled();
    await expectNoSourceLeak(page);
  } finally {
    retryGate.release?.();
  }

  await page.getByTestId("blind-test-submit-btn").click();
  await expectGroupHeadingVisible(page, 2);
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
  const revealBody = JSON.stringify(controls.revealCalls[0]?.body ?? {});
  expect(revealBody).not.toContain("t10-base-g0-s1");
  expect(revealBody).toContain("t10-base-g0-s0");
  expect(revealBody).toContain("t10-base-g0-s2");
});

test("下一组图片单次抖动先重试原候选组且不重复抽题，展示原组图片", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);
  const flakyPath = "/mock-blind-assets/t10-base-candidate-1-2.svg";
  controls.assetResponder = async (request) => {
    if (request.pathname === flakyPath) {
      if (request.callIndex === 0) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        return { status: 500 };
      }
      return { status: 200 };
    }
    return { status: 200 };
  };

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expectCandidateImagesLoaded(page);

  // 预加载第 2 组时其中一张图首次失败，随后以 _bt_retry=1 重试成功，不得重发抽题请求
  await expect
    .poll(
      () =>
        controls.assetRequests.filter(
          (request) =>
            request.pathname.includes("/t10-base-candidate-1-") &&
            request.retry === 1,
        ).length,
      { timeout: 5_000 },
    )
    .toBe(4);
  expect(
    controls.drawCalls.filter(
      (call) => call.groupIndex === 1 && call.replaceSlot === null,
    ),
  ).toHaveLength(1);

  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expectGroupHeadingVisible(page, 2);
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  expect(
    controls.drawCalls.filter(
      (call) => call.groupIndex === 1 && call.replaceSlot === null,
    ),
  ).toHaveLength(1);
  const sources = await readCardImageSources(page);
  expect(sources).toHaveLength(4);
  for (const source of sources) {
    expect(source).toContain("/mock-blind-assets/t10-base-candidate-1-");
    expect(source).toContain("_bt_retry=1");
  }
});

test("下一组原候选组重试仍失败才更换候选重组，失败组不进入偏好统计分母", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);
  controls.assetResponder = async (request) => {
    if (request.pathname.includes("/t10-base-candidate-1-")) {
      return { status: 500 };
    }
    return { status: 200 };
  };
  controls.drawResponder = async ({ groupIndex, replaceSlot }) => {
    if (replaceSlot) {
      return replaceSlotExhaustedResponse();
    }
    if (groupIndex === 0) {
      return drawGroupResponse(0, "base");
    }
    if (groupIndex === 1) {
      const calls = controls.drawCalls.filter(
        (call) => call.groupIndex === 1 && call.replaceSlot === null,
      );
      if (calls.length === 1) {
        return drawGroupResponse(1, "base");
      }
      return drawGroupResponse(1, "regroup");
    }
    return drawGroupResponse(groupIndex, "base");
  };

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expectCandidateImagesLoaded(page);

  await expect
    .poll(
      () =>
        controls.drawCalls.filter(
          (call) => call.groupIndex === 1 && call.replaceSlot === null,
        ).length,
      { timeout: 5_000 },
    )
    .toBe(2);
  const group1Calls = controls.drawCalls.filter(
    (call) => call.groupIndex === 1 && call.replaceSlot === null,
  );
  const secondDrawShownKeys = (group1Calls[1]?.body.shown_image_keys ??
    []) as string[];
  expect(secondDrawShownKeys).toEqual(
    expect.arrayContaining([
      expect.stringContaining("t10-base-g1-s0"),
      expect.stringContaining("t10-base-g1-s1"),
      expect.stringContaining("t10-base-g1-s2"),
      expect.stringContaining("t10-base-g1-s3"),
    ]),
  );
  await expect
    .poll(
      () =>
        new Set(
          controls.assetRequests
            .filter((request) =>
              request.pathname.includes("/t10-regroup-candidate-1-"),
            )
            .map((request) => request.pathname),
        ).size,
      { timeout: 5_000 },
    )
    .toBe(4);

  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expectGroupHeadingVisible(page, 2);
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  const sources = await readCardImageSources(page);
  expect(sources).toHaveLength(4);
  for (const source of sources) {
    expect(source).toContain("/mock-blind-assets/t10-regroup-candidate-1-");
  }

  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expectGroupHeadingVisible(page, 3);
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("8");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "2",
  );
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
    "0",
  );
  await expectNoSourceLeak(page);
  expect(controls.revealCalls).toHaveLength(0);

  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
  const revealBody = JSON.stringify(controls.revealCalls[0]?.body ?? {});
  expect(revealBody).not.toContain("t10-base-g1-");
  expect(revealBody).toContain("t10-base-g0-s0");
  expect(revealBody).toContain("t10-regroup-g1-s0");
  const col0Combo = controls.revealCalls[0]?.combos.find(
    (combo) => combo.style_key === "col:0",
  );
  expect(col0Combo?.shown_count).toBe(1);
  expect(col0Combo?.selection_rate).toBe(1);
});

test("下一组接口失败后保留已提交进度，恢复网络点重试继续可无损完成并计入揭晓", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);
  let failNextGroup = true;
  controls.drawResponder = async ({ groupIndex, replaceSlot }) => {
    if (replaceSlot) {
      return replaceSlotExhaustedResponse();
    }
    if (groupIndex === 1 && failNextGroup) {
      return { kind: "json", status: 500, body: { error: "temporary outage" } };
    }
    return drawGroupResponse(groupIndex, "base");
  };

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expectCandidateImagesLoaded(page);
  await page.getByTestId("blind-test-card-0").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await page.getByTestId("blind-test-submit-btn").click();

  const networkError = page.getByTestId("blind-test-network-error");
  await expect(networkError).toBeVisible();
  await expect(networkError).toContainText("网络异常");
  await expect(networkError).toContainText("已保留已完成 1 组的挑选进度。");
  const retryButton = page.getByTestId("blind-test-network-retry-btn");
  const earlySettleButton = page.getByTestId("blind-test-early-settle-btn");
  await expect(retryButton).toBeVisible();
  await expect(retryButton).toHaveText("重试继续");
  await expect(earlySettleButton).toBeVisible();
  await expect(earlySettleButton).toHaveText("提前结算");
  await expect(page.getByTestId("blind-test-stage")).toHaveCount(0);
  await expectNoSourceLeak(page);

  failNextGroup = false;
  await retryButton.click();
  await expectGroupHeadingVisible(page, 2);
  await expectCandidateImagesLoaded(page);
  await expect(page.getByTestId("blind-test-network-error")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await expectNoSourceLeak(page);

  await page.getByTestId("blind-test-card-2").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await page.getByTestId("blind-test-submit-btn").click();
  await expectGroupHeadingVisible(page, 3);

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("8");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "2",
  );
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
    "0",
  );
  await expectNoSourceLeak(page);
  expect(controls.revealCalls).toHaveLength(0);
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
  const revealBody = JSON.stringify(controls.revealCalls[0]?.body ?? {});
  expect(revealBody).toContain("t10-base-g0-s0");
  expect(revealBody).toContain("t10-base-g1-s2");
  for (const styleKey of ["col:0", "col:2"]) {
    const combo = controls.revealCalls[0]?.combos.find(
      (entry) => entry.style_key === styleKey,
    );
    expect(combo?.shown_count).toBe(2);
    expect(combo?.selected_count).toBe(1);
    expect(combo?.selection_rate).toBe(0.5);
  }
});

test("网络异常面板可提前结算进入匿名摘要并保留已提交统计后再正式揭晓", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);
  controls.drawResponder = async ({ groupIndex, replaceSlot }) => {
    if (replaceSlot) {
      return replaceSlotExhaustedResponse();
    }
    if (groupIndex >= 1) {
      return { kind: "json", status: 500, body: { error: "temporary outage" } };
    }
    return drawGroupResponse(groupIndex, "base");
  };

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expectCandidateImagesLoaded(page);
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();

  await expect(page.getByTestId("blind-test-network-error")).toBeVisible();
  await expect(page.getByTestId("blind-test-network-error")).toContainText(
    "已保留已完成 1 组的挑选进度。",
  );
  await page.getByTestId("blind-test-early-settle-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-summary").getByText("当前探索进度摘要"),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("4");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "1",
  );
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
    "0",
  );
  await expect(
    page.getByTestId("blind-test-summary-continue-btn"),
  ).toBeVisible();
  await expectNoSourceLeak(page);
  expect(controls.revealCalls).toHaveLength(0);

  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
  const revealBody = JSON.stringify(controls.revealCalls[0]?.body ?? {});
  expect(revealBody).toContain("t10-base-g0-s0");
});

test("单槽替换接口失败展示网络异常恢复条，提前结算返回后可重试继续且不污染统计", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);
  const failingPath = "/mock-blind-assets/t10-base-candidate-0-1.svg";
  controls.assetResponder = async (request) => {
    if (request.pathname === failingPath) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return { status: 500 };
    }
    return { status: 200 };
  };
  let failReplace = true;
  controls.drawResponder = async ({ groupIndex, replaceSlot }) => {
    if (replaceSlot) {
      if (failReplace) {
        return {
          kind: "json",
          status: 500,
          body: { error: "replace outage" },
        };
      }
      return replaceSlotResponse(0, 1, "desc:subject-0");
    }
    return drawGroupResponse(groupIndex, "base");
  };

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expectCardImageStatus(page, 0, "loaded");

  const networkError = page.getByTestId("blind-test-network-error");
  await expect(networkError).toBeVisible({ timeout: 8_000 });
  await expect(networkError).toContainText("已保留已完成 0 组的挑选进度。");
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expectCardImageStatus(page, 1, "failed");
  await expectNoSourceLeak(page);

  await page.getByTestId("blind-test-early-settle-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("0");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "0",
  );
  await expectNoSourceLeak(page);
  expect(controls.revealCalls).toHaveLength(0);

  await page.getByTestId("blind-test-summary-continue-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expect(page.getByTestId("blind-test-network-error")).toBeVisible();

  failReplace = false;
  await page.getByTestId("blind-test-network-retry-btn").click();
  await expectCardImageStatus(page, 1, "loaded", 5_000);
  await expectCandidateImagesLoaded(page);
  await expect(page.getByTestId("blind-test-network-error")).toHaveCount(0);
  expect(await readCardImageSrc(page, 1)).toContain(
    "/mock-blind-assets/t10-replacement-candidate-0-1.svg",
  );
  expect(
    controls.drawCalls.filter((call) => call.replaceSlot !== null),
  ).toHaveLength(2);

  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expectGroupHeadingVisible(page, 2);
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
  const revealBody = JSON.stringify(controls.revealCalls[0]?.body ?? {});
  expect(revealBody).toContain("t10-base-g0-s0");
  expect(revealBody).not.toContain("t10-base-g0-s1");
});

test("候选耗尽明确告知无法继续出题，并走提前结算、匿名摘要再正式揭晓", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page, {
    exhaustedAfterGroupIndex: 2,
  });

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expectCandidateImagesLoaded(page);
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expectGroupHeadingVisible(page, 2);
  await expectCandidateImagesLoaded(page);
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();

  const exhausted = page.getByTestId("blind-test-exhausted");
  await expect(exhausted).toBeVisible();
  await expect(exhausted).toContainText("本局可见候选已全部看完");
  await expect(exhausted).toContainText(
    "所有可见题材都已无法组满四张候选，本局无法继续出题",
  );
  const revealButton = page.getByTestId("blind-test-reveal-btn");
  await expect(revealButton).toHaveText("查看匿名摘要");
  await expectNoSourceLeak(page);
  expect(controls.revealCalls).toHaveLength(0);

  await revealButton.click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-summary").getByText("已没有更多候选组"),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("8");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText(
    "1",
  );
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
    "1",
  );
  await expect(
    page.getByTestId("blind-test-summary-continue-btn"),
  ).toHaveCount(0);
  await expectNoSourceLeak(page);
  expect(controls.revealCalls).toHaveLength(0);

  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-session-ended")).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
  expect(controls.revealCalls[0]?.combos).toHaveLength(1);
  expect(controls.revealCalls[0]?.combos[0]?.selected_subject_count).toBe(2);
  expect(controls.revealCalls[0]?.combos[0]?.selected_count).toBe(2);
  expect(controls.revealCalls[0]?.combos[0]?.shown_count).toBe(2);
});

test("单槽替换无候选时降级整组更换再遇耗尽，未完整展示的组不进入统计", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);
  const failingPath = "/mock-blind-assets/t10-base-candidate-0-1.svg";
  controls.assetResponder = async (request) => {
    if (request.pathname === failingPath) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return { status: 500 };
    }
    return { status: 200 };
  };
  let initialGroupServed = false;
  controls.drawResponder = async ({ groupIndex, replaceSlot }) => {
    if (replaceSlot) {
      return replaceSlotExhaustedResponse();
    }
    if (!initialGroupServed) {
      initialGroupServed = true;
      return drawGroupResponse(groupIndex, "base");
    }
    return drawExhaustedResponse();
  };

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);
  await expectCardImageStatus(page, 0, "loaded");
  await expectCardImageStatus(page, 2, "loaded");

  const exhausted = page.getByTestId("blind-test-exhausted");
  await expect(exhausted).toBeVisible({ timeout: 8_000 });
  await expect(exhausted).toContainText(
    "所有可见题材都已无法组满四张候选，本局无法继续出题",
  );
  await expectNoSourceLeak(page);

  const replaceCalls = controls.drawCalls.filter(
    (call) => call.replaceSlot !== null,
  );
  expect(replaceCalls).toHaveLength(1);
  expect(replaceCalls[0]?.replaceSlot?.slot_index).toBe(1);
  const degradeCalls = controls.drawCalls.filter(
    (call) =>
      call.replaceSlot === null &&
      call.groupIndex === 0 &&
      call.body.shown_image_keys !== undefined &&
      (call.body.shown_image_keys as string[]).some((key) =>
        key.includes("t10-base-g0-s1"),
      ),
  );
  expect(degradeCalls.length).toBeGreaterThanOrEqual(1);

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-summary").getByText("已没有更多候选组"),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("0");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText("0");
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText(
    "0",
  );
  await expect(
    page.getByTestId("blind-test-summary-empty-note"),
  ).toBeVisible();
  await expect(
    page.getByTestId("blind-test-summary-continue-btn"),
  ).toHaveCount(0);
  await expectNoSourceLeak(page);
  expect(controls.revealCalls).toHaveLength(0);

  await page.getByTestId("blind-test-summary-reveal-empty-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-results-empty")).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);
  expect(controls.revealCalls[0]?.combos).toEqual([]);
});

test("同组两个槽位同时 3 连败时替换请求严格串行，第二请求带上首轮替换候选且最终无冲突", async ({
  page,
}) => {
  const controls = await installBlindTestMocks(page);
  const failingPaths = new Set([
    "/mock-blind-assets/t10-base-candidate-0-1.svg",
    "/mock-blind-assets/t10-base-candidate-0-2.svg",
  ]);
  controls.assetResponder = async (request) => {
    if (failingPaths.has(request.pathname)) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { status: 500 };
    }
    return { status: 200 };
  };

  type PoolItem = {
    runDir: string;
    styleKey: string;
    yIndex: number;
    cacheKey: string;
    asset: string;
  };
  const pool: PoolItem[] = [
    {
      runDir: RUN_BETA,
      styleKey: "col:4",
      yIndex: 4,
      cacheKey: "t10-pool-p1",
      asset: "t10-pool-p1",
    },
    {
      runDir: RUN_ALPHA,
      styleKey: "col:5",
      yIndex: 5,
      cacheKey: "t10-pool-p2",
      asset: "t10-pool-p2",
    },
  ];
  const poolStableKey = (item: PoolItem) =>
    `${item.runDir}:${item.yIndex}:0:0:${item.cacheKey}`;

  let activeReplaceRequests = 0;
  let maxConcurrentReplaceRequests = 0;
  let preloadGroup1Rejected = false;

  controls.drawResponder = async ({ groupIndex, replaceSlot }) => {
    if (replaceSlot) {
      activeReplaceRequests += 1;
      maxConcurrentReplaceRequests = Math.max(
        maxConcurrentReplaceRequests,
        activeReplaceRequests,
      );
      const slotIndex =
        typeof replaceSlot.slot_index === "number"
          ? replaceSlot.slot_index
          : 0;
      const replaceGroupIndex =
        typeof replaceSlot.group_index === "number"
          ? replaceSlot.group_index
          : groupIndex;
      const subjectKey =
        typeof replaceSlot.subject_key === "string"
          ? replaceSlot.subject_key
          : `desc:subject-${replaceGroupIndex}`;
      const keepStyleKeys = Array.isArray(replaceSlot.keep_style_keys)
        ? (replaceSlot.keep_style_keys as string[])
        : [];
      const excludedImageKeys = Array.isArray(
        replaceSlot.excluded_image_keys,
      )
        ? (replaceSlot.excluded_image_keys as string[])
        : [];
      const picked = pool.find(
        (item) =>
          !keepStyleKeys.includes(item.styleKey) &&
          !excludedImageKeys.includes(poolStableKey(item)),
      );
      await new Promise((resolve) => setTimeout(resolve, 150));
      activeReplaceRequests -= 1;
      if (!picked) return replaceSlotExhaustedResponse();
      return {
        kind: "json",
        status: 200,
        body: {
          replaced: true,
          viewer_variant: "public",
          candidate: {
            slot_index: slotIndex,
            slot_id: `t10-pool-${picked.cacheKey}-slot-${slotIndex}`,
            subject_key: subjectKey,
            combo_id: `${picked.runDir}::${picked.styleKey}`,
            stable_id: {
              run_dir: picked.runDir,
              y_index: picked.yIndex,
              x_index: 0,
              batch_index: 0,
              cache_key: picked.cacheKey,
            },
            image: {
              display_url: `/mock-blind-assets/${picked.asset}.svg`,
              thumb_url: null,
              width: 600,
              height: 800,
              blurhash: null,
              is_private: false,
            },
          },
        },
      };
    }
    if (groupIndex === 1 && !preloadGroup1Rejected) {
      preloadGroup1Rejected = true;
      return { kind: "json", status: 500, body: { error: "preload outage" } };
    }
    return drawGroupResponse(groupIndex, "base");
  };

  await page.goto("/zh/blind-test");
  await page.getByTestId("blind-test-start-btn").click();
  await expectGroupHeadingVisible(page, 1);

  await expectCardImageStatus(page, 0, "loaded");
  await expectCardImageStatus(page, 3, "loaded");
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-card-3").click();
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-card-3")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );

  await expectCardImageStatus(page, 1, "loaded", 8_000);
  await expectCardImageStatus(page, 2, "loaded", 8_000);
  await expect
    .poll(
      () =>
        controls.drawCalls.filter((call) => call.replaceSlot !== null).length,
      { timeout: 8_000 },
    )
    .toBe(2);
  expect(maxConcurrentReplaceRequests).toBe(1);

  const replaceCalls = controls.drawCalls.filter(
    (call) => call.replaceSlot !== null,
  );
  const firstReplace = replaceCalls[0]!;
  const secondReplace = replaceCalls[1]!;
  const firstKeep = firstReplace.replaceSlot?.keep_style_keys as string[];
  const secondKeep = secondReplace.replaceSlot?.keep_style_keys as string[];
  const secondExcluded = secondReplace.replaceSlot
    ?.excluded_image_keys as string[];
  const firstSlot = firstReplace.replaceSlot?.slot_index as number;
  const secondSlot = secondReplace.replaceSlot?.slot_index as number;
  expect([firstSlot, secondSlot].sort()).toEqual([1, 2]);
  expect(firstKeep).not.toContain("col:4");
  expect(secondKeep).toContain("col:4");
  expect(secondExcluded).toContain(`${RUN_BETA}:4:0:0:t10-pool-p1`);
  expect(new Set([...firstKeep, "col:4", "col:5"]).size).toBe(
    [...firstKeep, "col:4", "col:5"].length,
  );

  const finalSources = await readCardImageSources(page);
  expect(finalSources).toEqual(
    [
      "/mock-blind-assets/t10-base-candidate-0-0.svg",
      "/mock-blind-assets/t10-base-candidate-0-3.svg",
      "/mock-blind-assets/t10-pool-p1.svg",
      "/mock-blind-assets/t10-pool-p2.svg",
    ].sort(),
  );
  expect(new Set(finalSources).size).toBe(4);

  const firstReplacedSlot = firstSlot;
  const secondReplacedSlot = secondSlot;
  await expect(
    page.getByTestId(`blind-test-card-${firstReplacedSlot}`).locator("img"),
  ).toHaveAttribute(
    "src",
    expect.stringContaining("/mock-blind-assets/t10-pool-p1.svg"),
  );
  await expect(
    page.getByTestId(`blind-test-card-${secondReplacedSlot}`).locator("img"),
  ).toHaveAttribute(
    "src",
    expect.stringContaining("/mock-blind-assets/t10-pool-p2.svg"),
  );

  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-card-3")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-card-badge-0")).toBeVisible();
  await expect(page.getByTestId("blind-test-card-badge-3")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );
  await expect(page.getByTestId("blind-test-card-1")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.getByTestId("blind-test-card-2")).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  await page.getByTestId("blind-test-submit-btn").click();
  await expectGroupHeadingVisible(page, 2);
  const group1Calls = controls.drawCalls.filter(
    (call) => call.groupIndex === 1 && call.replaceSlot === null,
  );
  expect(group1Calls.length).toBeGreaterThanOrEqual(2);
  const freshNextCall = group1Calls[1]!;
  const shownStyleKeys = freshNextCall.body.shown_style_keys as string[];
  const shownImageKeys = freshNextCall.body.shown_image_keys as string[];
  expect([...shownStyleKeys].sort()).toEqual([
    "col:0",
    "col:3",
    "col:4",
    "col:5",
  ]);
  expect(new Set(shownImageKeys).size).toBe(shownImageKeys.length);
  expect(shownImageKeys).toEqual(
    expect.arrayContaining([
      `${RUN_ALPHA}:0:0:0:t10-base-g0-s0`,
      `${RUN_BETA}:3:0:0:t10-base-g0-s3`,
      `${RUN_BETA}:4:0:0:t10-pool-p1`,
      `${RUN_ALPHA}:5:0:0:t10-pool-p2`,
    ]),
  );
});
