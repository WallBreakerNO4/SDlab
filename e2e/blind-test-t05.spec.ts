import { expect, test, type Page } from "@playwright/test";

import {
  deriveComboHistoryFromSubmissions,
  parseBlindDrawRequest,
} from "../lib/blind-test/draw-request";
import {
  drawNextBlindGroup,
  hasDrawableBlindGroup,
  listDrawableCatalogModels,
  type BlindDrawnGroup,
} from "../lib/blind-test/sampler";
import {
  isBlindCandidateCard,
  makeComboId,
  type BlindCandidateCard,
  type BlindComboHistoryEntry,
  type BlindDrawRequest,
  type BlindDrawResponse,
  type BlindGroup,
  type BlindGroupSubmission,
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

const MODEL_ORDER = [RUN_ALPHA, RUN_BETA, RUN_GAMMA] as const;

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

const SUBJECT_KEYS = [
  "desc:portrait",
  "desc:landscape",
  "desc:action",
  "desc:scenery",
] as const;

const STYLE_COUNT = 24;
const IMAGES_PER_COMBO = 2;

interface BlindTestMockOptions {
  seed?: number;
}

interface DrawCallRecord {
  body: Record<string, unknown>;
  parsed: BlindDrawRequest | null;
  status: number;
  returnedGroup: BlindDrawnGroup | null;
  responseGroup: BlindGroup | null;
}

interface MockControls {
  pool: BlindRawCellCandidate[];
  forbiddenUiStrings: string[];
  forbiddenResponseStrings: string[];
  drawCalls: DrawCallRecord[];
  returnedGroups: BlindDrawnGroup[];
}

function subjectSlug(subjectKey: string): string {
  return subjectKey.replace(/^desc:/, "");
}

function subjectLabelFor(subjectKey: string): BlindSubjectLabel {
  const slug = subjectSlug(subjectKey);
  return { zh: slug, en: slug };
}

function styleKeyFor(styleIndex: number): string {
  return `t05style:${styleIndex}`;
}

function artistLabelFor(styleKey: string): string {
  const [collection, index] = styleKey.split(":");
  return `artist:${collection.replace(/-/g, "_")}_${index}, studio lighting`;
}

function makePool(): BlindRawCellCandidate[] {
  const pool: BlindRawCellCandidate[] = [];
  for (const [subjectIndex, subjectKey] of SUBJECT_KEYS.entries()) {
    for (const [modelIndex, runDir] of MODEL_ORDER.entries()) {
      for (let styleIndex = 0; styleIndex < STYLE_COUNT; styleIndex += 1) {
        const styleKey = styleKeyFor(styleIndex);
        for (let xIndex = 0; xIndex < IMAGES_PER_COMBO; xIndex += 1) {
          const cacheKey = `t05-m${modelIndex}-s${subjectIndex}-k${styleIndex}-x${xIndex}`;
          pool.push({
            run_dir: runDir,
            model_name: MODEL_NAMES[runDir] ?? runDir,
            style_key: styleKey,
            y_index: styleIndex,
            x_index: xIndex,
            batch_index: 0,
            subject_key: subjectKey,
            subject_label: subjectLabelFor(subjectKey),
            category: "normal",
            width: 512,
            height: 768,
            blurhash: null,
            display_webp: {
              bucket: "public",
              key: `runs/${runDir}/sha256/t05/${cacheKey}/display_webp.webp`,
              cache_key: cacheKey,
            },
            display_avif: null,
            thumb_webp: null,
            thumb_avif: null,
          });
        }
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

function buildForbiddenUiStrings(pool: BlindRawCellCandidate[]): string[] {
  const forbidden = new Set<string>([
    "recheck",
    "cross_model",
    "slot_kind",
  ]);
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

function buildForbiddenResponseStrings(): string[] {
  const forbidden = new Set<string>([
    "recheck",
    "cross_model",
    "slot_kind",
    "model_name",
    "artist_label",
    "style_label",
    "subject_label",
  ]);
  for (const runDir of MODEL_ORDER) {
    forbidden.add(MODEL_NAMES[runDir] ?? runDir);
  }
  for (let styleIndex = 0; styleIndex < STYLE_COUNT; styleIndex += 1) {
    forbidden.add(artistLabelFor(styleKeyFor(styleIndex)));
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
  const rng = makeLcg(options.seed ?? 20260501);
  const controls: MockControls = {
    pool,
    forbiddenUiStrings: buildForbiddenUiStrings(pool),
    forbiddenResponseStrings: buildForbiddenResponseStrings(),
    drawCalls: [],
    returnedGroups: [],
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
        parsed: null,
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
        comboHistory: parsed.combo_history ?? {},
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
        parsed,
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
      parsed,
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
  const bodyVisibleText = await page.locator("body").evaluate((element) =>
    element instanceof HTMLElement ? element.innerText : "",
  );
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
    bodyVisibleText,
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
  forbiddenStrings: readonly string[],
): Promise<void> {
  const surface = await collectPerceivableSurface(page);
  for (const forbidden of forbiddenStrings) {
    expect(
      surface,
      `挑图阶段界面泄漏来源信息：${forbidden}`,
    ).not.toContain(forbidden.toLowerCase());
  }
}

function expectAnonymousCandidateCards(
  responseGroup: BlindGroup,
  forbiddenStrings: readonly string[],
): void {
  expect(responseGroup.candidates).toHaveLength(4);
  for (const card of responseGroup.candidates) {
    expect(isBlindCandidateCard(card)).toBe(true);
    expect(Object.keys(card).sort()).toEqual([
      "combo_id",
      "image",
      "slot_id",
      "slot_index",
      "stable_id",
      "subject_key",
    ]);
    const serialized = JSON.stringify(card).toLowerCase();
    expect(serialized).not.toContain("slot_kind");
    for (const forbidden of forbiddenStrings) {
      expect(
        serialized,
        `候选卡片响应泄漏来源信息：${forbidden}`,
      ).not.toContain(forbidden.toLowerCase());
    }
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

function buildSubmission(
  group: BlindDrawnGroup,
  selectedSlotIndexes: number[],
  skipped: boolean,
): BlindGroupSubmission {
  return {
    group_index: group.group_index,
    subject_key: group.subject_key,
    candidates: group.candidates.map((item) => ({
      slot_index: item.slot_index,
      combo_id: makeComboId(
        item.candidate.run_dir,
        item.candidate.style_key,
      ),
      stable_id: candidateStableId(item.candidate),
    })),
    selected_slot_indexes: [...selectedSlotIndexes],
    skipped,
  };
}

async function submitSelectedSlot(
  page: Page,
  slotIndex: number,
): Promise<void> {
  await page.getByTestId(`blind-test-card-${slotIndex}`).click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await page.getByTestId("blind-test-submit-btn").click();
}

async function submitDislikeAll(page: Page): Promise<void> {
  await page.getByTestId("blind-test-dislike-all-btn").click();
}

type DrawHistoryKind = "preload" | "fresh";

function findDisplayedDrawCall(
  controls: MockControls,
  groupIndex: number,
): DrawCallRecord | undefined {
  const candidates = controls.drawCalls.filter(
    (call) =>
      call.body.replace_slot == null &&
      call.status === 200 &&
      call.parsed?.group_index === groupIndex,
  );
  return candidates[candidates.length - 1];
}

function countDrawCallsThrough(
  controls: MockControls,
  maxGroupIndex: number,
): number {
  return controls.drawCalls.filter(
    (call) =>
      call.parsed !== null &&
      (call.parsed.group_index ?? 0) <= maxGroupIndex,
  ).length;
}

function expectDrawCallMatchesHistory(
  call: DrawCallRecord | undefined,
  expectedSubmissions: BlindGroupSubmission[],
  expectedGroupIndex: number,
  historyKind: DrawHistoryKind,
): Record<string, BlindComboHistoryEntry> {
  expect(call, `缺少 group_index=${expectedGroupIndex} 的抽题调用`).toBeDefined();
  if (!call) return {};
  expect(call.status).toBe(200);
  expect(call.body.group_index).toBe(expectedGroupIndex);
  expect(
    parseBlindDrawRequest(call.body),
    "抽题请求体应通过真实 parseBlindDrawRequest 校验",
  ).not.toBeNull();
  // 预加载在展示上一组、提交之前发出，combo_history 不含尚未提交的上一组；
  // 非预加载（首组或提交后重抽）才携带完整已提交历史。
  const historySubmissions =
    historyKind === "preload"
      ? expectedSubmissions.slice(0, Math.max(0, expectedGroupIndex - 1))
      : expectedSubmissions.slice(0, expectedGroupIndex);
  const expectedHistory =
    deriveComboHistoryFromSubmissions(historySubmissions);
  expect(call.body.combo_history).toEqual(expectedHistory);
  expect(call.parsed?.combo_history).toEqual(expectedHistory);
  return expectedHistory;
}

test("自由探索连续 9 组触发跨题材复选与跨模型探索且全程零来源泄漏", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const controls = await installBlindTestMocks(page, { seed: 20260501 });

  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await page.getByTestId("blind-test-start-btn").click();

  const submissions: BlindGroupSubmission[] = [];
  let selectedComboId = "";
  let selectedRunDir = "";
  let selectedStyleKey = "";
  let firstSubjectKey = "";
  const crossModelTargets: string[] = [];

  for (let groupIndex = 0; groupIndex < 9; groupIndex += 1) {
    await expect(page.getByText(`第 ${groupIndex + 1} 组`)).toBeVisible();
    await expectCandidateImagesLoaded(page);
    await expectNoSourceLeak(page, controls.forbiddenUiStrings);

    const call = findDisplayedDrawCall(controls, groupIndex);
    const expectedHistory = expectDrawCallMatchesHistory(
      call,
      submissions,
      groupIndex,
      groupIndex === 0 ? "fresh" : "preload",
    );
    expect(call?.body.mode).toBe("free");
    expect(call?.body.target_run_dir).toBeNull();

    const responseGroup = call?.responseGroup;
    expect(responseGroup).not.toBeNull();
    if (responseGroup) {
      expectAnonymousCandidateCards(
        responseGroup,
        controls.forbiddenResponseStrings,
      );
    }

    const group = call?.returnedGroup;
    expect(group, `缺少第 ${groupIndex + 1} 组抽题结果`).toBeDefined();
    if (!group) continue;
    expect(group.group_index).toBe(groupIndex);
    expect(group.candidates).toHaveLength(4);
    expect(
      new Set(group.candidates.map((item) => item.candidate.style_key)).size,
    ).toBe(4);

    if (groupIndex < 5) {
      expect(
        group.candidates.every((item) => item.slot_kind === "new"),
        `第 ${groupIndex + 1} 组应全部为 new 槽位`,
      ).toBe(true);
    }

    if (groupIndex === 0) {
      const chosen = group.candidates[0];
      expect(chosen).toBeDefined();
      if (!chosen) continue;
      expect(chosen.slot_kind).toBe("new");
      selectedStyleKey = chosen.candidate.style_key;
      selectedRunDir = chosen.candidate.run_dir;
      selectedComboId = makeComboId(selectedRunDir, selectedStyleKey);
      firstSubjectKey = group.subject_key;
      const modelsWithStyle = new Set(
        controls.pool
          .filter((candidate) => candidate.style_key === selectedStyleKey)
          .map((candidate) => candidate.run_dir),
      );
      expect(modelsWithStyle.size).toBeGreaterThanOrEqual(2);
      expect(
        new Set(
          controls.pool
            .filter(
              (candidate) =>
                candidate.style_key === selectedStyleKey &&
                candidate.subject_key !== group.subject_key,
            )
            .map((candidate) => candidate.subject_key),
        ).size,
      ).toBeGreaterThanOrEqual(2);
      expect(
        findDisplayedDrawCall(controls, 0)?.body.combo_history,
      ).toEqual({});

      await submitSelectedSlot(page, chosen.slot_index);
      submissions.push(
        buildSubmission(group, [chosen.slot_index], false),
      );
      continue;
    }

    if (groupIndex === 5) {
      const firstGroup = findDisplayedDrawCall(controls, 0)?.returnedGroup;
      expect(firstGroup).toBeDefined();
      if (!firstGroup) continue;
      const comboEntry = expectedHistory[selectedComboId];
      expect(comboEntry).toEqual({
        shown_subject_keys: [firstGroup.subject_key],
        selected_subject_keys: [firstGroup.subject_key],
        last_shown_group_index: 0,
      });
      expect(comboEntry?.selected_subject_keys.length).toBe(1);

      const recheckItem = group.candidates.find(
        (item) => item.slot_kind === "recheck",
      );
      expect(recheckItem, "第 6 组应包含 recheck 复选候选").toBeDefined();
      if (!recheckItem) continue;
      expect(
        makeComboId(
          recheckItem.candidate.run_dir,
          recheckItem.candidate.style_key,
        ),
      ).toBe(selectedComboId);
      expect(recheckItem.candidate.style_key).toBe(selectedStyleKey);
      expect(recheckItem.candidate.run_dir).toBe(selectedRunDir);
      expect(comboEntry?.shown_subject_keys).not.toContain(
        group.subject_key,
      );
      expect(comboEntry?.selected_subject_keys).not.toContain(
        group.subject_key,
      );
      expect(group.subject_key).not.toBe(firstGroup.subject_key);

      await submitSelectedSlot(page, recheckItem.slot_index);
      submissions.push(
        buildSubmission(group, [recheckItem.slot_index], false),
      );
      continue;
    }

    if (groupIndex > 5) {
      const comboEntry = expectedHistory[selectedComboId];
      expect(comboEntry).toBeDefined();
      if (groupIndex === 6) {
        // 第 7 组预加载发生在第 6 组复选提交之前，历史仍只含第 1 组选中
        expect(
          comboEntry?.selected_subject_keys,
          "复选提交前的预加载历史仅含首组选中题材",
        ).toEqual([firstSubjectKey]);
      } else {
        expect(
          comboEntry?.selected_subject_keys.length,
          "复选选中后后续预加载 combo_history 应累计跨 ≥2 题材",
        ).toBeGreaterThanOrEqual(2);
        expect(new Set(comboEntry?.selected_subject_keys ?? []).size).toBe(
          comboEntry?.selected_subject_keys.length,
        );
      }

      const crossSlots = group.candidates.filter(
        (item) => item.slot_kind === "cross_model",
      );
      if (groupIndex === 6) {
        expect(
          crossSlots,
          "复选提交前的预加载历史未累计跨题材选中，不触发跨模型探索",
        ).toHaveLength(0);
      }
      expect(
        crossSlots.length,
        "每组最多 1 个 cross_model 槽位",
      ).toBeLessThanOrEqual(1);
      for (const crossSlot of crossSlots) {
        expect(crossSlot.candidate.style_key).toBe(selectedStyleKey);
        expect(crossSlot.candidate.run_dir).not.toBe(selectedRunDir);
        expect(MODEL_ORDER).toContain(crossSlot.candidate.run_dir);
        const targetComboId = makeComboId(
          crossSlot.candidate.run_dir,
          crossSlot.candidate.style_key,
        );
        expect(
          expectedHistory[targetComboId],
          "跨模型探索目标模型不得是该 style_key 本局已出现过的模型",
        ).toBeUndefined();
        crossModelTargets.push(targetComboId);
      }
    }

    if (groupIndex === 8) {
      break;
    }

    await submitDislikeAll(page);
    submissions.push(buildSubmission(group, [], false));
  }

  expect(crossModelTargets.length).toBeGreaterThanOrEqual(1);
  expect(new Set(crossModelTargets).size).toBe(crossModelTargets.length);
  const finalDrawIndexes = controls.drawCalls.map(
    (call) => call.parsed?.group_index,
  );
  for (let groupIndex = 0; groupIndex < 9; groupIndex += 1) {
    expect(
      finalDrawIndexes.filter((index) => index === groupIndex),
    ).toHaveLength(1);
    expect(
      findDisplayedDrawCall(controls, groupIndex)?.returnedGroup?.group_index,
    ).toBe(groupIndex);
  }
  expect(
    finalDrawIndexes.every(
      (index) => typeof index === "number" && index >= 0 && index <= 9,
    ),
  ).toBe(true);
  expect(
    finalDrawIndexes.filter((index) => index === 9).length,
  ).toBeLessThanOrEqual(1);
  for (const call of controls.drawCalls) {
    expect(call.status).toBe(200);
    expect(call.body.mode).toBe("free");
    expect(call.body.target_run_dir).toBeNull();
  }
  const firstFiveGroups = Array.from(
    { length: 5 },
    (_, groupIndex) => findDisplayedDrawCall(controls, groupIndex)?.returnedGroup,
  );
  expect(
    firstFiveGroups.every(
      (group) =>
        group !== null &&
        group !== undefined &&
        group.candidates.every((item) => item.slot_kind === "new"),
    ),
  ).toBe(true);
  const returnedGroupIndexes = controls.returnedGroups.map(
    (group) => group.group_index,
  );
  for (let groupIndex = 0; groupIndex < 9; groupIndex += 1) {
    expect(
      returnedGroupIndexes.filter((index) => index === groupIndex),
    ).toHaveLength(1);
  }
  expect(
    returnedGroupIndexes.every((index) => index >= 0 && index <= 9),
  ).toBe(true);
});

test("回退改选后复选池随历史重算移除且不重组已展示的下一组", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const controls = await installBlindTestMocks(page, { seed: 20260502 });

  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await page.getByTestId("blind-test-start-btn").click();

  await expect(page.getByText("第 1 组")).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page, controls.forbiddenUiStrings);
  const group0 = findDisplayedDrawCall(controls, 0)?.returnedGroup;
  expect(group0).toBeDefined();
  if (!group0) return;
  const chosen = group0.candidates[0];
  expect(chosen).toBeDefined();
  if (!chosen) return;
  const cancelledComboId = makeComboId(
    chosen.candidate.run_dir,
    chosen.candidate.style_key,
  );
  const firstSubjectKey = group0.subject_key;

  const submissions: BlindGroupSubmission[] = [];
  await submitSelectedSlot(page, chosen.slot_index);
  submissions.push(buildSubmission(group0, [chosen.slot_index], false));

  await expect(page.getByText("第 2 组")).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page, controls.forbiddenUiStrings);
  const group1 = findDisplayedDrawCall(controls, 1)?.returnedGroup;
  expect(group1).toBeDefined();
  if (!group1) return;
  const preRollbackGroupIndexes = controls.drawCalls.map(
    (call) => call.parsed?.group_index,
  );
  expect(preRollbackGroupIndexes.filter((index) => index === 0)).toHaveLength(
    1,
  );
  expect(preRollbackGroupIndexes.filter((index) => index === 1)).toHaveLength(
    1,
  );
  expect(
    preRollbackGroupIndexes.every(
      (index) => typeof index === "number" && index >= 0 && index <= 2,
    ),
  ).toBe(true);
  expectDrawCallMatchesHistory(
    findDisplayedDrawCall(controls, 1),
    submissions,
    1,
    "preload",
  );
  await expect
    .poll(() =>
      controls.drawCalls.some(
        (call) =>
          call.status === 200 &&
          call.parsed?.group_index === 2 &&
          call.returnedGroup !== null,
      ),
    )
    .toBe(true);
  const preRollbackHistory = expectDrawCallMatchesHistory(
    findDisplayedDrawCall(controls, 2),
    submissions,
    2,
    "preload",
  );
  expect(
    preRollbackHistory[cancelledComboId]?.selected_subject_keys,
  ).toEqual([firstSubjectKey]);

  const sourcesBeforeRollback = await readCandidateImageSources(page);
  const drawCallsThrough1BeforeRollback = countDrawCallsThrough(controls, 1);

  await page.getByTestId("blind-test-rollback-btn").click();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-rollback-banner"),
  ).toBeVisible();
  await expect(
    page.getByTestId("blind-test-selected-count"),
  ).toHaveText("已选 1 张");
  await expect(
    page.getByTestId("blind-test-rollback-btn"),
  ).toBeDisabled();

  await page.getByTestId(`blind-test-card-${chosen.slot_index}`).click();
  await expect(
    page.getByTestId("blind-test-selected-count"),
  ).toHaveText("已选 0 张");
  await expect(page.getByTestId("blind-test-submit-btn")).toContainText(
    "保存修改",
  );
  await page.getByTestId("blind-test-dislike-all-btn").click();

  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-rollback-banner"),
  ).toHaveCount(0);
  await expect(
    page.getByTestId("blind-test-selected-count"),
  ).toHaveText("已选 0 张");
  await expectCandidateImagesLoaded(page);
  expect(await readCandidateImageSources(page)).toEqual(
    sourcesBeforeRollback,
  );
  expect(countDrawCallsThrough(controls, 1)).toBe(
    drawCallsThrough1BeforeRollback,
  );
  expect(
    controls.drawCalls.filter((call) => call.parsed?.group_index === 0),
  ).toHaveLength(1);
  expect(
    controls.drawCalls.filter((call) => call.parsed?.group_index === 1),
  ).toHaveLength(1);
  expect(
    controls.drawCalls.every(
      (call) =>
        call.parsed !== null &&
        (call.parsed.group_index ?? 0) >= 0 &&
        (call.parsed.group_index ?? 0) <= 2,
    ),
  ).toBe(true);

  submissions[0] = buildSubmission(group0, [], false);

  await submitDislikeAll(page);
  submissions.push(buildSubmission(group1, [], false));

  for (let groupIndex = 2; groupIndex <= 5; groupIndex += 1) {
    await expect(page.getByText(`第 ${groupIndex + 1} 组`)).toBeVisible();
    await expectCandidateImagesLoaded(page);
    await expectNoSourceLeak(page, controls.forbiddenUiStrings);

    const call = findDisplayedDrawCall(controls, groupIndex);
    const history = expectDrawCallMatchesHistory(
      call,
      submissions,
      groupIndex,
      "preload",
    );
    expect(
      history[cancelledComboId]?.selected_subject_keys,
      "回退取消选中后所有后续请求的 combo_history 都不得保留该组合的选中题材",
    ).toEqual([]);
    expect(call?.parsed?.combo_history?.[cancelledComboId]).toEqual({
      shown_subject_keys: [firstSubjectKey],
      selected_subject_keys: [],
      last_shown_group_index: 0,
    });

    const group = call?.returnedGroup;
    expect(group).toBeDefined();
    if (!group) continue;

    if (groupIndex === 5) {
      expect(
        group.candidates.some((item) => item.slot_kind === "recheck"),
        "复选池随历史重算后第 6 组不得抽回复选候选",
      ).toBe(false);
      expect(
        group.candidates.some(
          (item) =>
            item.slot_kind === "recheck" &&
            makeComboId(
              item.candidate.run_dir,
              item.candidate.style_key,
            ) === cancelledComboId,
        ),
      ).toBe(false);
      expect(
        group.candidates.some((item) => item.slot_kind === "cross_model"),
      ).toBe(false);
      break;
    }

    expect(
      group.candidates.every((item) => item.slot_kind === "new"),
    ).toBe(true);
    await submitDislikeAll(page);
    submissions.push(buildSubmission(group, [], false));
  }

  const finalDrawIndexes = controls.drawCalls.map(
    (call) => call.parsed?.group_index,
  );
  for (const expectedIndex of [0, 1, 3, 4, 5]) {
    expect(
      finalDrawIndexes.filter((index) => index === expectedIndex),
    ).toHaveLength(1);
  }
  // 回退前第 3 组的旧预加载被丢弃，回退保存后重新预加载第 3 组
  expect(finalDrawIndexes.filter((index) => index === 2)).toHaveLength(2);
  expect(
    finalDrawIndexes.every(
      (index) => typeof index === "number" && index >= 0 && index <= 6,
    ),
  ).toBe(true);
  for (const call of controls.drawCalls) {
    expect(call.status).toBe(200);
    expect(call.body.mode).toBe("free");
    expect(
      parseBlindDrawRequest(call.body),
      "所有抽题请求体应合法",
    ).not.toBeNull();
  }
});

test("指定单模型模式支持跨题材复选但绝不触发跨模型探索", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const controls = await installBlindTestMocks(page, { seed: 20260503 });
  const targetRunDir = RUN_BETA;

  await page.goto("/zh/blind-test");
  const toggle = page.getByTestId("blind-test-model-picker-toggle");
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const betaOption = page.getByTestId(
    `blind-test-model-option-${targetRunDir}`,
  );
  await betaOption.click();
  await expect(betaOption).toHaveAttribute("aria-checked", "true");
  const startModelButton = page.getByTestId("blind-test-start-model-btn");
  await expect(startModelButton).toBeEnabled();
  await startModelButton.click();

  const submissions: BlindGroupSubmission[] = [];
  let selectedComboId = "";
  let selectedSubjectKey = "";
  let selectedStyleKey = "";

  for (let groupIndex = 0; groupIndex < 9; groupIndex += 1) {
    await expect(page.getByText(`第 ${groupIndex + 1} 组`)).toBeVisible();
    await expectCandidateImagesLoaded(page);
    await expectNoSourceLeak(page, controls.forbiddenUiStrings);

    const call = findDisplayedDrawCall(controls, groupIndex);
    const expectedHistory = expectDrawCallMatchesHistory(
      call,
      submissions,
      groupIndex,
      groupIndex === 0 ? "fresh" : "preload",
    );
    expect(call?.body.mode).toBe("model");
    expect(call?.body.target_run_dir).toBe(targetRunDir);

    const responseGroup = call?.responseGroup;
    expect(responseGroup).not.toBeNull();
    if (responseGroup) {
      expectAnonymousCandidateCards(
        responseGroup,
        controls.forbiddenResponseStrings,
      );
    }

    const group = call?.returnedGroup;
    expect(group).toBeDefined();
    if (!group) continue;
    expect(group.candidates).toHaveLength(4);
    expect(
      group.candidates.every(
        (item) => item.candidate.run_dir === targetRunDir,
      ),
      "指定单模型模式所有候选必须严格属于目标模型",
    ).toBe(true);
    expect(
      group.candidates.some((item) => item.slot_kind === "cross_model"),
      "指定单模型模式绝不触发跨模型探索",
    ).toBe(false);
    if (groupIndex < 5) {
      expect(
        group.candidates.every((item) => item.slot_kind === "new"),
      ).toBe(true);
    }

    if (groupIndex === 0) {
      const chosen = group.candidates[0];
      expect(chosen).toBeDefined();
      if (!chosen) continue;
      selectedStyleKey = chosen.candidate.style_key;
      selectedSubjectKey = group.subject_key;
      selectedComboId = makeComboId(
        chosen.candidate.run_dir,
        selectedStyleKey,
      );
      expect(chosen.candidate.run_dir).toBe(targetRunDir);
      await submitSelectedSlot(page, chosen.slot_index);
      submissions.push(
        buildSubmission(group, [chosen.slot_index], false),
      );
      continue;
    }

    if (groupIndex === 5) {
      expect(expectedHistory[selectedComboId]).toEqual({
        shown_subject_keys: [selectedSubjectKey],
        selected_subject_keys: [selectedSubjectKey],
        last_shown_group_index: 0,
      });
      const recheckItem = group.candidates.find(
        (item) => item.slot_kind === "recheck",
      );
      expect(
        recheckItem,
        "指定单模型模式第 6 组应正常触发跨题材 recheck",
      ).toBeDefined();
      if (!recheckItem) continue;
      expect(recheckItem.candidate.run_dir).toBe(targetRunDir);
      expect(recheckItem.candidate.style_key).toBe(selectedStyleKey);
      expect(
        makeComboId(
          recheckItem.candidate.run_dir,
          recheckItem.candidate.style_key,
        ),
      ).toBe(selectedComboId);
      expect(group.subject_key).not.toBe(selectedSubjectKey);
      expect(
        expectedHistory[selectedComboId]?.shown_subject_keys,
      ).not.toContain(group.subject_key);

      await submitSelectedSlot(page, recheckItem.slot_index);
      submissions.push(
        buildSubmission(group, [recheckItem.slot_index], false),
      );
      continue;
    }

    if (groupIndex > 5) {
      const selectedHistory =
        expectedHistory[selectedComboId]?.selected_subject_keys;
      expect(selectedHistory).toBeDefined();
      if (groupIndex === 6) {
        expect(
          selectedHistory,
          "复选提交前的预加载历史仅含首组选中题材",
        ).toEqual([selectedSubjectKey]);
      } else {
        expect(selectedHistory?.length).toBeGreaterThanOrEqual(2);
        expect(new Set(selectedHistory).size).toBeGreaterThanOrEqual(2);
      }
    }

    if (groupIndex === 8) {
      break;
    }

    await submitDislikeAll(page);
    submissions.push(buildSubmission(group, [], false));
  }

  const finalDrawIndexes = controls.drawCalls.map(
    (call) => call.parsed?.group_index,
  );
  for (let groupIndex = 0; groupIndex < 9; groupIndex += 1) {
    expect(
      finalDrawIndexes.filter((index) => index === groupIndex),
    ).toHaveLength(1);
    const call = findDisplayedDrawCall(controls, groupIndex);
    expect(call?.returnedGroup?.group_index).toBe(groupIndex);
  }
  expect(
    finalDrawIndexes.every(
      (index) => typeof index === "number" && index >= 0 && index <= 9,
    ),
  ).toBe(true);
  expect(
    finalDrawIndexes.filter((index) => index === 9).length,
  ).toBeLessThanOrEqual(1);
  for (const call of controls.drawCalls) {
    expect(call.status).toBe(200);
    expect(call.body.mode).toBe("model");
    expect(call.body.target_run_dir).toBe(targetRunDir);
  }
  expect(
    controls.returnedGroups
      .flatMap((group) => group.candidates)
      .every(
        (item) =>
          item.candidate.run_dir === targetRunDir &&
          item.slot_kind !== "cross_model",
      ),
  ).toBe(true);
});
