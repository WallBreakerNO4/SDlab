import assert from "node:assert/strict";
import test from "node:test";

import {
  isBlindCandidateCard,
  isStableImageId,
  makeComboId,
  parseComboId,
  parseStableImageId,
  serializeStableImageId,
  type BlindCandidateCard,
  type BlindGroupSubmission,
  type BlindRawCellCandidate,
  type StableImageId,
} from "../lib/blind-test/types";
import {
  filterEligiblePool,
  isCandidateEligible,
  isRunEligibleForBlindTest,
  normalizeSubjectKey,
  resolveBlindVisibility,
  selectVisibleImageVariants,
} from "../lib/blind-test/visibility";
import {
  drawNextBlindGroup,
  hasDrawableBlindGroup,
  type BlindSamplerContext,
} from "../lib/blind-test/sampler";
import {
  aggregateBlindResults,
  createInitialBlindSession,
  recordBlindGroupSubmission,
  toggleSlotSelection,
} from "../lib/blind-test/session";

function makeCandidate(
  overrides: Partial<BlindRawCellCandidate> = {},
): BlindRawCellCandidate {
  return {
    run_dir: "run-a",
    model_name: "Model A",
    style_key: "col:1",
    y_index: 1,
    x_index: 0,
    batch_index: 0,
    subject_key: "desc:standing",
    subject_label: { zh: "站立" },
    category: "normal",
    width: 512,
    height: 768,
    blurhash: null,
    thumb_webp: {
      bucket: "public",
      key: "runs/run-a/sha256/aa/hash1/thumb_webp.webp",
      cache_key: "cache-thumb-1",
    },
    thumb_avif: null,
    display_webp: {
      bucket: "public",
      key: "runs/run-a/sha256/aa/hash1/display_webp.webp",
      cache_key: "cache-display-1",
    },
    display_avif: null,
    ...overrides,
  };
}

test("稳定图片标识可序列化往返且绝不携带授权字段", () => {
  const stable: StableImageId = {
    run_dir: "run-a",
    y_index: 2,
    x_index: 1,
    batch_index: 0,
    cache_key: "cache-display-1",
  };
  const serialized = serializeStableImageId(stable);

  assert.deepEqual(parseStableImageId(serialized), stable);
  assert.equal(isStableImageId(stable), true);
  assert.equal(
    isStableImageId({ ...stable, grant: "secret-grant", proof: "secret-proof" }),
    false,
  );
  assert.equal(isStableImageId({ ...stable, y_index: -1 }), false);
  assert.equal(isStableImageId({ ...stable, cache_key: "" }), false);
  assert.equal(parseStableImageId("not-a-stable-id"), null);
  assert.equal(parseStableImageId(`${serialized}:extra`), null);
});

test("组合标识只由 run_dir 与 style_key 组成", () => {
  assert.equal(
    makeComboId("run-a", "col:1"),
    "run-a::col:1",
  );
  assert.deepEqual(parseComboId("run-a::col:1"), {
    runDir: "run-a",
    styleKey: "col:1",
  });
  assert.equal(parseComboId("no-separator"), null);
  assert.equal(parseComboId("run-a::bad-style-key"), null);
  assert.equal(parseComboId("BadRun::col:1"), null);
});

test("可见性解析：游客始终 public，登录态按 NSFW 开关与本局收窄判定", () => {
  assert.equal(
    resolveBlindVisibility({
      isAuthenticated: false,
      globalShowNsfw: true,
      nsfwEnabled: true,
      excludeNsfwInSession: false,
    }),
    "public",
  );
  assert.equal(
    resolveBlindVisibility({
      isAuthenticated: true,
      globalShowNsfw: true,
      nsfwEnabled: true,
      excludeNsfwInSession: false,
    }),
    "auth_nsfw",
  );
  assert.equal(
    resolveBlindVisibility({
      isAuthenticated: true,
      globalShowNsfw: true,
      nsfwEnabled: true,
      excludeNsfwInSession: true,
    }),
    "auth_sfw",
  );
  assert.equal(
    resolveBlindVisibility({
      isAuthenticated: true,
      globalShowNsfw: true,
      nsfwEnabled: false,
      excludeNsfwInSession: false,
    }),
    "auth_sfw",
  );
  assert.equal(
    resolveBlindVisibility({
      isAuthenticated: true,
      globalShowNsfw: false,
      nsfwEnabled: true,
      excludeNsfwInSession: false,
    }),
    "auth_sfw",
  );
});

test("评测资格仅限有发布视图且非进行中", () => {
  assert.equal(
    isRunEligibleForBlindTest({ hasViewIndex: true, status: "complete" }),
    true,
  );
  assert.equal(
    isRunEligibleForBlindTest({ hasViewIndex: true, status: null }),
    true,
  );
  assert.equal(
    isRunEligibleForBlindTest({ hasViewIndex: true, status: "in_progress" }),
    false,
  );
  assert.equal(
    isRunEligibleForBlindTest({ hasViewIndex: false, status: "complete" }),
    false,
  );
});

test("题材键按描述标准化跨模型对齐，缺失时回退 x 索引", () => {
  assert.deepEqual(
    normalizeSubjectKey(
      { type: "normal", description: { zh: "  Standing   POSE " } },
      2,
    ),
    {
      subjectKey: "desc:standing pose",
      subjectLabel: { zh: "Standing POSE", en: null },
    },
  );
  assert.deepEqual(
    normalizeSubjectKey(
      { type: "normal", description: { zh: "   ", en: "Sitting Down" } },
      4,
    ),
    {
      subjectKey: "desc:sitting down",
      subjectLabel: { zh: null, en: "Sitting Down" },
    },
  );
  assert.deepEqual(normalizeSubjectKey({ type: "normal" }, 5), {
    subjectKey: "x:5",
    subjectLabel: null,
  });
  assert.deepEqual(normalizeSubjectKey(null, 0), {
    subjectKey: "x:0",
    subjectLabel: null,
  });
});

test("公开可见性仅允许 normal 且全部选用 public 桶变体", () => {
  const normal = makeCandidate();
  const selected = selectVisibleImageVariants(normal, "public");
  assert.ok(selected);
  assert.equal(selected.display.cache_key, "cache-display-1");
  assert.equal(selected.thumb?.cache_key, "cache-thumb-1");
  assert.equal(selected.isPrivate, false);

  assert.equal(
    selectVisibleImageVariants(
      makeCandidate({ category: "advance" }),
      "public",
    ),
    null,
  );
  assert.equal(
    selectVisibleImageVariants(makeCandidate({ category: "nsfw" }), "public"),
    null,
  );

  const privateNormal = makeCandidate({
    display_webp: {
      bucket: "private",
      key: "runs/run-a/sha256/aa/hash1/display_webp.webp",
      cache_key: "cache-display-1",
    },
    thumb_webp: {
      bucket: "private",
      key: "runs/run-a/sha256/aa/hash1/thumb_webp.webp",
      cache_key: "cache-thumb-1",
    },
  });
  assert.equal(
    selectVisibleImageVariants(privateNormal, "public"),
    null,
  );

  const mixedBuckets = makeCandidate({
    display_webp: {
      bucket: "private",
      key: "runs/run-a/sha256/aa/hash1/display_webp.webp",
      cache_key: "cache-display-webp",
    },
    display_avif: {
      bucket: "public",
      key: "runs/run-a/sha256/aa/hash1/display_avif.avif",
      cache_key: "cache-display-avif",
    },
  });
  const mixedSelected = selectVisibleImageVariants(mixedBuckets, "public");
  assert.ok(mixedSelected);
  assert.equal(mixedSelected.display.cache_key, "cache-display-avif");
  assert.equal(mixedSelected.thumb?.cache_key, "cache-thumb-1");
});

test("登录 SFW 排除 NSFW，登录 NSFW 允许全部三分类", () => {
  const advance = makeCandidate({
    category: "advance",
    display_webp: {
      bucket: "private",
      key: "runs/run-a/sha256/aa/hash1/display_webp.webp",
      cache_key: "cache-display-1",
    },
    thumb_webp: {
      bucket: "private",
      key: "runs/run-a/sha256/aa/hash1/thumb_webp.webp",
      cache_key: "cache-thumb-1",
    },
  });
  const sfwSelected = selectVisibleImageVariants(advance, "auth_sfw");
  assert.ok(sfwSelected);
  assert.equal(sfwSelected.isPrivate, true);
  assert.equal(sfwSelected.display.bucket, "private");

  const nsfw = makeCandidate({ category: "nsfw" });
  assert.equal(selectVisibleImageVariants(nsfw, "auth_sfw"), null);
  assert.ok(selectVisibleImageVariants(nsfw, "auth_nsfw"));
  assert.ok(selectVisibleImageVariants(makeCandidate(), "auth_nsfw"));
});

test("无效变体 key 或缺失 cache_key 不参与选图", () => {
  const broken = makeCandidate({
    display_webp: {
      bucket: "public",
      key: "not-runs/display_webp.webp",
      cache_key: "cache-display-1",
    },
    display_avif: {
      bucket: "public",
      key: "runs/run-a/sha256/aa/hash1/display_avif.avif",
      cache_key: "",
    },
    thumb_webp: null,
    thumb_avif: null,
  });
  assert.equal(selectVisibleImageVariants(broken, "public"), null);

  const thumbOnly = makeCandidate({
    display_webp: null,
    display_avif: null,
  });
  const selected = selectVisibleImageVariants(thumbOnly, "public");
  assert.ok(selected);
  assert.equal(selected.display.cache_key, "cache-thumb-1");
  assert.equal(selected.thumb?.cache_key, "cache-thumb-1");
});

test("候选资格校验 run_dir、style_key、y_index 与可见变体并过滤候选池", () => {
  const valid = makeCandidate();
  assert.equal(isCandidateEligible(valid, "public"), true);
  assert.equal(
    isCandidateEligible(makeCandidate({ run_dir: "../run" }), "public"),
    false,
  );
  assert.equal(
    isCandidateEligible(makeCandidate({ style_key: "bad-style" }), "public"),
    false,
  );
  assert.equal(
    isCandidateEligible(makeCandidate({ y_index: -1 }), "public"),
    false,
  );
  assert.equal(
    isCandidateEligible(makeCandidate({ y_index: 1.5 }), "public"),
    false,
  );
  assert.equal(
    isCandidateEligible(
      makeCandidate({
        display_webp: null,
        display_avif: null,
        thumb_webp: null,
        thumb_avif: null,
      }),
      "public",
    ),
    false,
  );

  const pool = [
    valid,
    makeCandidate({ y_index: 2 }),
    makeCandidate({ category: "advance" }),
    makeCandidate({ run_dir: "INVALID" }),
  ];
  assert.deepEqual(
    filterEligiblePool(pool, "public").map(
      (candidate) => candidate.y_index,
    ),
    [1, 2],
  );
});

function makeSamplerCandidate(options: {
  subjectKey: string;
  styleCollection: string;
  styleIndex: number;
  runDir?: string;
  yIndex?: number;
  xIndex?: number;
  batchIndex?: number;
}): BlindRawCellCandidate {
  const runDir = options.runDir ?? "run-a";
  const yIndex = options.yIndex ?? options.styleIndex;
  const xIndex = options.xIndex ?? 0;
  const batchIndex = options.batchIndex ?? 0;
  const id = `${runDir}-${yIndex}-${xIndex}-${batchIndex}`;
  return makeCandidate({
    run_dir: runDir,
    model_name: `Model ${runDir}`,
    style_key: `${options.styleCollection}:${options.styleIndex}`,
    y_index: yIndex,
    x_index: xIndex,
    batch_index: batchIndex,
    subject_key: options.subjectKey,
    subject_label: { zh: options.subjectKey },
    display_webp: {
      bucket: "public",
      key: `runs/${runDir}/sha256/aa/${id}/display_webp.webp`,
      cache_key: `cache-display-${id}`,
    },
    thumb_webp: {
      bucket: "public",
      key: `runs/${runDir}/sha256/aa/${id}/thumb_webp.webp`,
      cache_key: `cache-thumb-${id}`,
    },
  });
}

function makeSubjectPool(options: {
  subjectKey: string;
  styleCollection: string;
  styleCount: number;
  runDir?: string;
  yOffset?: number;
  imagesPerStyle?: number;
}): BlindRawCellCandidate[] {
  const pool: BlindRawCellCandidate[] = [];
  const imagesPerStyle = options.imagesPerStyle ?? 1;
  for (let styleIndex = 0; styleIndex < options.styleCount; styleIndex += 1) {
    for (let xIndex = 0; xIndex < imagesPerStyle; xIndex += 1) {
      pool.push(
        makeSamplerCandidate({
          subjectKey: options.subjectKey,
          styleCollection: options.styleCollection,
          styleIndex,
          runDir: options.runDir,
          yIndex: (options.yOffset ?? 0) + styleIndex,
          xIndex,
        }),
      );
    }
  }
  return pool;
}

function stableKeyOf(candidate: BlindRawCellCandidate): string {
  return serializeStableImageId({
    run_dir: candidate.run_dir,
    y_index: candidate.y_index,
    x_index: candidate.x_index,
    batch_index: candidate.batch_index,
    cache_key: candidate.display_webp?.cache_key ?? "",
  });
}

test("单组抽取同题材 4 张不同画师串并编号 0..3", () => {
  const pool = [
    ...makeSubjectPool({
      subjectKey: "desc:portrait",
      styleCollection: "col-a",
      styleCount: 6,
    }),
    ...makeSubjectPool({
      subjectKey: "desc:landscape",
      styleCollection: "col-b",
      styleCount: 3,
    }),
  ];
  const drawn = drawNextBlindGroup(
    pool,
    { mode: "free", groupIndex: 2 },
    () => 0.5,
  );

  assert.equal(drawn.exhausted, false);
  if (drawn.exhausted) return;
  assert.equal(drawn.group.group_index, 2);
  assert.equal(drawn.group.subject_key, "desc:portrait");
  assert.equal(drawn.group.candidates.length, 4);
  assert.deepEqual(
    drawn.group.candidates.map((item) => item.slot_index),
    [0, 1, 2, 3],
  );
  assert.equal(
    new Set(drawn.group.candidates.map((item) => item.slot_id)).size,
    4,
  );
  assert.ok(
    drawn.group.candidates.every(
      (item) => item.candidate.subject_key === "desc:portrait",
    ),
  );
  assert.equal(
    new Set(
      drawn.group.candidates.map((item) => item.candidate.style_key),
    ).size,
    4,
  );
});

test("跨组不重复展示同一张图片，全部展示后耗尽", () => {
  const pool = makeSubjectPool({
    subjectKey: "desc:portrait",
    styleCollection: "col-a",
    styleCount: 8,
  });
  const rng = () => 0.37;
  const first = drawNextBlindGroup(pool, { mode: "free" }, rng);
  assert.equal(first.exhausted, false);
  if (first.exhausted) return;
  const shownImageKeys = first.group.candidates.map((item) =>
    stableKeyOf(item.candidate),
  );
  assert.equal(new Set(shownImageKeys).size, 4);

  const second = drawNextBlindGroup(
    pool,
    { mode: "free", shownImageKeys },
    rng,
  );
  assert.equal(second.exhausted, false);
  if (second.exhausted) return;
  const secondKeys = second.group.candidates.map((item) =>
    stableKeyOf(item.candidate),
  );
  assert.ok(secondKeys.every((key) => !shownImageKeys.includes(key)));
  assert.equal(new Set(secondKeys).size, 4);

  const exhausted = drawNextBlindGroup(
    pool,
    {
      mode: "free",
      shownImageKeys: [...shownImageKeys, ...secondKeys],
    },
    rng,
  );
  assert.equal(exhausted.exhausted, true);
});

test("同组画师串互不重复：同一 style_key 跨模型也只出现一次", () => {
  const pool: BlindRawCellCandidate[] = [
    makeSamplerCandidate({
      subjectKey: "desc:portrait",
      styleCollection: "shared",
      styleIndex: 1,
      runDir: "run-a",
      yIndex: 0,
    }),
    makeSamplerCandidate({
      subjectKey: "desc:portrait",
      styleCollection: "shared",
      styleIndex: 1,
      runDir: "run-b",
      yIndex: 0,
    }),
    makeSamplerCandidate({
      subjectKey: "desc:portrait",
      styleCollection: "shared",
      styleIndex: 2,
      runDir: "run-a",
      yIndex: 1,
    }),
    makeSamplerCandidate({
      subjectKey: "desc:portrait",
      styleCollection: "shared",
      styleIndex: 3,
      runDir: "run-a",
      yIndex: 2,
    }),
    makeSamplerCandidate({
      subjectKey: "desc:portrait",
      styleCollection: "shared",
      styleIndex: 4,
      runDir: "run-a",
      yIndex: 3,
    }),
  ];
  const drawn = drawNextBlindGroup(pool, { mode: "free" }, () => 0.1);
  assert.equal(drawn.exhausted, false);
  if (drawn.exhausted) return;
  assert.equal(drawn.group.candidates.length, 4);
  assert.equal(
    new Set(
      drawn.group.candidates.map((item) => item.candidate.style_key),
    ).size,
    4,
  );
});

test("题材自动轮换：避开上一组并优先本局出现次数最少", () => {
  const pool = [
    ...makeSubjectPool({
      subjectKey: "desc:a",
      styleCollection: "col-a",
      styleCount: 4,
    }),
    ...makeSubjectPool({
      subjectKey: "desc:b",
      styleCollection: "col-b",
      styleCount: 4,
    }),
    ...makeSubjectPool({
      subjectKey: "desc:c",
      styleCollection: "col-c",
      styleCount: 4,
    }),
  ];
  const context: BlindSamplerContext = {
    mode: "free",
    shownSubjectKeys: ["desc:a", "desc:b"],
    lastSubjectKey: "desc:b",
  };
  const drawn = drawNextBlindGroup(pool, context, () => 0.5);
  assert.equal(drawn.exhausted, false);
  if (drawn.exhausted) return;
  assert.equal(drawn.group.subject_key, "desc:c");

  const balanced = drawNextBlindGroup(
    pool,
    {
      mode: "free",
      shownSubjectKeys: ["desc:a", "desc:b", "desc:c"],
      lastSubjectKey: "desc:c",
    },
    () => 0.5,
  );
  assert.equal(balanced.exhausted, false);
  if (balanced.exhausted) return;
  assert.notEqual(balanced.group.subject_key, "desc:c");

  const singleSubjectPool = makeSubjectPool({
    subjectKey: "desc:only",
    styleCollection: "col-o",
    styleCount: 4,
  });
  const only = drawNextBlindGroup(
    singleSubjectPool,
    {
      mode: "free",
      shownSubjectKeys: ["desc:only"],
      lastSubjectKey: "desc:only",
    },
    () => 0.5,
  );
  assert.equal(only.exhausted, false);
  if (only.exhausted) return;
  assert.equal(only.group.subject_key, "desc:only");
});

test("自由探索优先出现次数少的模型，其次优先本局未出现的画师串", () => {
  const pooled = [
    ...makeSubjectPool({
      subjectKey: "desc:portrait",
      styleCollection: "run-a",
      styleCount: 4,
      runDir: "run-a",
    }),
    ...makeSubjectPool({
      subjectKey: "desc:portrait",
      styleCollection: "run-b",
      styleCount: 4,
      runDir: "run-b",
    }),
  ];
  const balanced = drawNextBlindGroup(
    pooled,
    {
      mode: "free",
      modelAppearances: { "run-a": 5, "run-b": 0 },
    },
    () => 0.5,
  );
  assert.equal(balanced.exhausted, false);
  if (balanced.exhausted) return;
  assert.ok(
    balanced.group.candidates.every(
      (item) => item.candidate.run_dir === "run-b",
    ),
  );

  const singleModelPool = makeSubjectPool({
    subjectKey: "desc:portrait",
    styleCollection: "col-a",
    styleCount: 8,
    runDir: "run-a",
  });
  const unseen = drawNextBlindGroup(
    singleModelPool,
    {
      mode: "free",
      shownStyleKeys: [
        "col-a:0",
        "col-a:1",
        "col-a:2",
        "col-a:3",
      ],
    },
    () => 0.5,
  );
  assert.equal(unseen.exhausted, false);
  if (unseen.exhausted) return;
  assert.deepEqual(
    unseen.group.candidates
      .map((item) => item.candidate.style_key)
      .sort(),
    ["col-a:4", "col-a:5", "col-a:6", "col-a:7"],
  );
});

test("指定单模型模式严格限定目标评测，自由模式忽略目标评测", () => {
  const pool = [
    ...makeSubjectPool({
      subjectKey: "desc:portrait",
      styleCollection: "col-a",
      styleCount: 4,
      runDir: "run-a",
    }),
    ...makeSubjectPool({
      subjectKey: "desc:portrait",
      styleCollection: "col-b",
      styleCount: 4,
      runDir: "run-b",
    }),
  ];
  const modelDraw = drawNextBlindGroup(
    pool,
    { mode: "model", targetRunDir: "run-b" },
    () => 0.5,
  );
  assert.equal(modelDraw.exhausted, false);
  if (modelDraw.exhausted) return;
  assert.ok(
    modelDraw.group.candidates.every(
      (item) => item.candidate.run_dir === "run-b",
    ),
  );

  const missingTarget = drawNextBlindGroup(
    pool,
    { mode: "model", targetRunDir: "run-c" },
    () => 0.5,
  );
  assert.equal(missingTarget.exhausted, true);

  const freeOnly = makeSubjectPool({
    subjectKey: "desc:portrait",
    styleCollection: "col-a",
    styleCount: 4,
    runDir: "run-a",
  });
  const freeDraw = drawNextBlindGroup(
    freeOnly,
    { mode: "free", targetRunDir: "run-b" },
    () => 0.5,
  );
  assert.equal(freeDraw.exhausted, false);
});

test("无法凑齐 4 个不同 style_key 的题材时耗尽，并支持快速判定", () => {
  const noDrawPool: BlindRawCellCandidate[] = [
    ...makeSubjectPool({
      subjectKey: "desc:portrait",
      styleCollection: "col-a",
      styleCount: 3,
      imagesPerStyle: 2,
    }),
  ];
  const drawn = drawNextBlindGroup(noDrawPool, { mode: "free" }, () => 0.5);
  assert.equal(drawn.exhausted, true);
  assert.equal(hasDrawableBlindGroup(noDrawPool), false);

  const drawablePool = [
    ...noDrawPool,
    ...makeSubjectPool({
      subjectKey: "desc:standing",
      styleCollection: "col-b",
      styleCount: 4,
      runDir: "run-b",
    }),
  ];
  assert.equal(hasDrawableBlindGroup(drawablePool), true);
  assert.equal(
    hasDrawableBlindGroup(drawablePool, {
      mode: "model",
      targetRunDir: "run-a",
    }),
    false,
  );
  assert.equal(
    hasDrawableBlindGroup(
      makeSubjectPool({
        subjectKey: "desc:standing",
        styleCollection: "col-b",
        styleCount: 4,
      }),
      { shownImageKeys: ["runs/run-a/sha256/aa/run-a-0-0-0:cache"] },
    ),
    true,
  );
});

function makeBlankCard(spec: {
  slotIndex: number;
  subjectKey: string;
  runDir: string;
  styleKey: string;
  yIndex?: number;
  xIndex?: number;
  cacheKey?: string;
}): BlindCandidateCard {
  const yIndex = spec.yIndex ?? 0;
  const xIndex = spec.xIndex ?? 0;
  return {
    slot_index: spec.slotIndex,
    slot_id: `slot-${spec.slotIndex}-${spec.cacheKey ?? "default"}`,
    subject_key: spec.subjectKey,
    combo_id: makeComboId(spec.runDir, spec.styleKey),
    stable_id: {
      run_dir: spec.runDir,
      y_index: yIndex,
      x_index: xIndex,
      batch_index: 0,
      cache_key:
        spec.cacheKey ?? `${spec.runDir}-x${xIndex}-${spec.slotIndex}-cache`,
    },
    image: {
      display_url: "https://cdn.example/display.webp",
      thumb_url: "https://cdn.example/thumb.webp",
      width: 512,
      height: 768,
      blurhash: null,
      is_private: false,
    },
  };
}

type SubmissionEntrySpec = {
  slot: number;
  runDir: string;
  styleKey: string;
  yIndex?: number;
  xIndex?: number;
  cacheKey?: string;
};

function makeSubmission(
  groupIndex: number,
  subjectKey: string,
  entries: SubmissionEntrySpec[],
  selected: number[],
  skipped = false,
): BlindGroupSubmission {
  return {
    group_index: groupIndex,
    subject_key: subjectKey,
    candidates: entries.map((entry) => ({
      slot_index: entry.slot,
      combo_id: makeComboId(entry.runDir, entry.styleKey),
      stable_id: {
        run_dir: entry.runDir,
        y_index: entry.yIndex ?? 0,
        x_index: entry.xIndex ?? 0,
        batch_index: 0,
        cache_key:
          entry.cacheKey ??
          `${entry.runDir}-slot${entry.slot}-x${entry.xIndex ?? 0}-cache`,
      },
    })),
    selected_slot_indexes: selected,
    ...(skipped ? { skipped: true } : {}),
  };
}

test("初始局状态与 0～4 张多选切换", () => {
  assert.deepEqual(createInitialBlindSession(), {
    mode: "free",
    target_run_dir: null,
    submissions: [],
    shown_image_keys: [],
    shown_style_keys: [],
    shown_subject_keys: [],
    last_subject_key: null,
    model_appearances: {},
  });
  const modelSession = createInitialBlindSession("model", "run-a");
  assert.equal(modelSession.mode, "model");
  assert.equal(modelSession.target_run_dir, "run-a");
  assert.equal(createInitialBlindSession("free", "run-a").target_run_dir, null);

  assert.deepEqual(toggleSlotSelection([], 2), [2]);
  assert.deepEqual(toggleSlotSelection([2], 2), []);
  assert.deepEqual(toggleSlotSelection([3, 0], 2), [0, 2, 3]);
  assert.deepEqual(toggleSlotSelection([1, 2], 1), [2]);
  assert.deepEqual(toggleSlotSelection([1, 1, 9], 0), [0, 1]);
  assert.deepEqual(toggleSlotSelection([1], -1), [1]);
  assert.deepEqual(toggleSlotSelection([1], 4), [1]);
  assert.deepEqual(toggleSlotSelection([1], 1.5), [1]);
});

test("提交一组完整支持 0～4 选并更新已展示状态", () => {
  const subjectKey = "desc:portrait";
  const group = {
    group_index: 0,
    subject_key: subjectKey,
    candidates: [
      makeBlankCard({
        slotIndex: 0,
        subjectKey,
        runDir: "run-a",
        styleKey: "col:0",
        yIndex: 0,
      }),
      makeBlankCard({
        slotIndex: 1,
        subjectKey,
        runDir: "run-b",
        styleKey: "col:1",
        yIndex: 1,
      }),
      makeBlankCard({
        slotIndex: 2,
        subjectKey,
        runDir: "run-a",
        styleKey: "col:2",
        yIndex: 2,
      }),
      makeBlankCard({
        slotIndex: 3,
        subjectKey,
        runDir: "run-b",
        styleKey: "col:3",
        yIndex: 3,
      }),
    ],
  };

  const initial = createInitialBlindSession();
  const zero = recordBlindGroupSubmission(initial, group, []);
  assert.equal(initial.submissions.length, 0);
  assert.equal(zero.submissions.length, 1);
  assert.deepEqual(zero.submissions[0]?.selected_slot_indexes, []);
  assert.equal(zero.submissions[0]?.skipped, false);
  assert.deepEqual(zero.shown_subject_keys, [subjectKey]);
  assert.equal(zero.last_subject_key, subjectKey);
  assert.equal(zero.shown_image_keys.length, 4);
  assert.deepEqual(
    [...zero.shown_style_keys].sort(),
    ["col:0", "col:1", "col:2", "col:3"],
  );
  assert.deepEqual(zero.model_appearances, { "run-a": 2, "run-b": 2 });

  const single = recordBlindGroupSubmission(initial, group, [2]);
  assert.deepEqual(single.submissions[0]?.selected_slot_indexes, [2]);

  const multiple = recordBlindGroupSubmission(initial, group, [3, 1, 1, 9, -1, 1.5]);
  assert.deepEqual(multiple.submissions[0]?.selected_slot_indexes, [1, 3]);

  const all = recordBlindGroupSubmission(initial, group, [3, 0, 2, 1]);
  assert.deepEqual(all.submissions[0]?.selected_slot_indexes, [0, 1, 2, 3]);

  const secondGroup = {
    group_index: 1,
    subject_key: "desc:standing",
    candidates: [
      makeBlankCard({
        slotIndex: 0,
        subjectKey: "desc:standing",
        runDir: "run-c",
        styleKey: "col:4",
        yIndex: 4,
      }),
    ],
  };
  const chained = recordBlindGroupSubmission(all, secondGroup, [0]);
  assert.equal(chained.submissions.length, 2);
  assert.deepEqual(chained.shown_subject_keys, [subjectKey, "desc:standing"]);
  assert.equal(chained.last_subject_key, "desc:standing");
  assert.equal(chained.model_appearances["run-c"], 1);
  assert.equal(chained.model_appearances["run-a"], 2);
});

test("零选中与全跳过不产生揭晓结果，空列表返回空结果", () => {
  assert.deepEqual(aggregateBlindResults([]), []);

  const noPick = makeSubmission(
    0,
    "desc:portrait",
    [
      { slot: 0, runDir: "run-a", styleKey: "col:0" },
      { slot: 1, runDir: "run-a", styleKey: "col:1" },
      { slot: 2, runDir: "run-a", styleKey: "col:2" },
      { slot: 3, runDir: "run-a", styleKey: "col:3" },
    ],
    [],
  );
  assert.deepEqual(aggregateBlindResults([noPick]), []);

  const skipped = makeSubmission(
    0,
    "desc:portrait",
    [
      { slot: 0, runDir: "run-a", styleKey: "col:0" },
      { slot: 1, runDir: "run-a", styleKey: "col:1" },
      { slot: 2, runDir: "run-a", styleKey: "col:2" },
      { slot: 3, runDir: "run-a", styleKey: "col:3" },
    ],
    [0, 1],
    true,
  );
  assert.deepEqual(aggregateBlindResults([skipped]), []);
});

test("单结果揭晓按画师串与具体评测模型组合聚合", () => {
  const submission = makeSubmission(
    0,
    "desc:portrait",
    [
      {
        slot: 0,
        runDir: "run-a",
        styleKey: "col:0",
        yIndex: 3,
        xIndex: 2,
        cacheKey: "picked-cache",
      },
      { slot: 1, runDir: "run-a", styleKey: "col:1", yIndex: 4 },
      { slot: 2, runDir: "run-a", styleKey: "col:2", yIndex: 5 },
      { slot: 3, runDir: "run-a", styleKey: "col:3", yIndex: 6 },
    ],
    [0],
  );
  const results = aggregateBlindResults([submission]);
  assert.equal(results.length, 1);
  const result = results[0];
  assert.ok(result);
  assert.deepEqual(result, {
    combo_id: makeComboId("run-a", "col:0"),
    run_dir: "run-a",
    style_key: "col:0",
    y_index: 3,
    selected_subject_keys: ["desc:portrait"],
    selected_subject_count: 1,
    selected_count: 1,
    shown_count: 1,
    selection_rate: 1,
    first_selected_order: 0,
    picked_images: [
      {
        run_dir: "run-a",
        y_index: 3,
        x_index: 2,
        batch_index: 0,
        cache_key: "picked-cache",
      },
    ],
  });
});

test("同一画师串在不同模型下作为独立组合；跳过组不计入展示与选中", () => {
  const sameStyle = makeSubmission(
    0,
    "desc:portrait",
    [
      { slot: 0, runDir: "run-a", styleKey: "col:0", yIndex: 0 },
      { slot: 1, runDir: "run-b", styleKey: "col:0", yIndex: 0 },
      { slot: 2, runDir: "run-a", styleKey: "col:1", yIndex: 1 },
      { slot: 3, runDir: "run-a", styleKey: "col:2", yIndex: 2 },
    ],
    [0, 1],
  );
  const results = aggregateBlindResults([sameStyle]);
  assert.equal(results.length, 2);
  assert.deepEqual(
    results.map((item) => item.combo_id).sort(),
    ["run-a::col:0", "run-b::col:0"],
  );
  assert.equal(
    results.find((item) => item.run_dir === "run-a")?.selected_count,
    1,
  );
  assert.equal(
    results.find((item) => item.run_dir === "run-b")?.selected_count,
    1,
  );

  const skippedGroup = makeSubmission(
    0,
    "desc:skipped",
    [
      { slot: 0, runDir: "run-a", styleKey: "col:9", yIndex: 9 },
      { slot: 1, runDir: "run-a", styleKey: "col:10", yIndex: 10 },
      { slot: 2, runDir: "run-a", styleKey: "col:11", yIndex: 11 },
      { slot: 3, runDir: "run-a", styleKey: "col:12", yIndex: 12 },
    ],
    [0],
    true,
  );
  const validGroup = makeSubmission(
    1,
    "desc:valid",
    [
      { slot: 0, runDir: "run-a", styleKey: "col:9", yIndex: 9 },
      { slot: 1, runDir: "run-a", styleKey: "col:10", yIndex: 10 },
      { slot: 2, runDir: "run-a", styleKey: "col:11", yIndex: 11 },
      { slot: 3, runDir: "run-a", styleKey: "col:12", yIndex: 12 },
    ],
    [0],
  );
  const validResults = aggregateBlindResults([skippedGroup, validGroup]);
  assert.equal(validResults.length, 1);
  assert.equal(validResults[0]?.shown_count, 1);
  assert.equal(validResults[0]?.selected_count, 1);
  assert.equal(validResults[0]?.selection_rate, 1);
  assert.deepEqual(validResults[0]?.selected_subject_keys, ["desc:valid"]);
});

test("四级稳定排序：选中题材数 > 选中率 > 累计次数 > 首次选中顺序", () => {
  // A 选中 2 个题材但选中率 2/3；B 只选中 1 个题材且选中率 1
  const aSubject1 = makeSubmission(
    0,
    "subj-1",
    [
      { slot: 0, runDir: "run-a", styleKey: "a:0", yIndex: 0 },
      { slot: 1, runDir: "run-a", styleKey: "f:1", yIndex: 1 },
      { slot: 2, runDir: "run-a", styleKey: "f:2", yIndex: 2 },
      { slot: 3, runDir: "run-a", styleKey: "f:3", yIndex: 3 },
    ],
    [0],
  );
  const aShownOnly = makeSubmission(
    1,
    "subj-1",
    [
      { slot: 0, runDir: "run-a", styleKey: "a:0", yIndex: 0, xIndex: 1 },
      { slot: 1, runDir: "run-a", styleKey: "f:4", yIndex: 4 },
      { slot: 2, runDir: "run-a", styleKey: "f:5", yIndex: 5 },
      { slot: 3, runDir: "run-a", styleKey: "f:6", yIndex: 6 },
    ],
    [],
  );
  const aSubject2 = makeSubmission(
    2,
    "subj-2",
    [
      { slot: 0, runDir: "run-a", styleKey: "a:0", yIndex: 0, xIndex: 2 },
      { slot: 1, runDir: "run-a", styleKey: "f:7", yIndex: 7 },
      { slot: 2, runDir: "run-a", styleKey: "f:8", yIndex: 8 },
      { slot: 3, runDir: "run-a", styleKey: "f:9", yIndex: 9 },
    ],
    [0],
  );
  const bSubmission = makeSubmission(
    3,
    "subj-3",
    [
      { slot: 0, runDir: "run-a", styleKey: "b:0", yIndex: 10 },
      { slot: 1, runDir: "run-a", styleKey: "g:1", yIndex: 11 },
      { slot: 2, runDir: "run-a", styleKey: "g:2", yIndex: 12 },
      { slot: 3, runDir: "run-a", styleKey: "g:3", yIndex: 13 },
    ],
    [0],
  );
  const firstOrder = aggregateBlindResults([
    aSubject1,
    aShownOnly,
    aSubject2,
    bSubmission,
  ]);
  assert.deepEqual(
    firstOrder.map((item) => item.combo_id),
    ["run-a::a:0", "run-a::b:0"],
  );
  assert.equal(firstOrder[0]?.selected_subject_count, 2);
  assert.equal(firstOrder[0]?.shown_count, 3);
  assert.equal(firstOrder[0]?.selected_count, 2);

  // 选中率优先：C 选中率 1/2，D 选中率 1
  const cShown = makeSubmission(
    0,
    "rate-subj",
    [
      { slot: 0, runDir: "run-a", styleKey: "c:0", yIndex: 0 },
      { slot: 1, runDir: "run-a", styleKey: "h:1", yIndex: 1 },
      { slot: 2, runDir: "run-a", styleKey: "h:2", yIndex: 2 },
      { slot: 3, runDir: "run-a", styleKey: "h:3", yIndex: 3 },
    ],
    [],
  );
  const cPicked = makeSubmission(
    1,
    "rate-subj",
    [
      { slot: 0, runDir: "run-a", styleKey: "c:0", yIndex: 0, xIndex: 1 },
      { slot: 1, runDir: "run-a", styleKey: "h:4", yIndex: 4 },
      { slot: 2, runDir: "run-a", styleKey: "h:5", yIndex: 5 },
      { slot: 3, runDir: "run-a", styleKey: "h:6", yIndex: 6 },
    ],
    [0],
  );
  const dPicked = makeSubmission(
    2,
    "rate-other",
    [
      { slot: 0, runDir: "run-a", styleKey: "d:0", yIndex: 7 },
      { slot: 1, runDir: "run-a", styleKey: "h:7", yIndex: 8 },
      { slot: 2, runDir: "run-a", styleKey: "h:8", yIndex: 9 },
      { slot: 3, runDir: "run-a", styleKey: "h:9", yIndex: 10 },
    ],
    [0],
  );
  const rateOrder = aggregateBlindResults([cShown, cPicked, dPicked]);
  assert.deepEqual(
    rateOrder.map((item) => item.combo_id),
    ["run-a::d:0", "run-a::c:0"],
  );

  // 累计次数优先：E 同题材选中 2 次，F 同题材选中 1 次，两者选中率均 1
  const eFirst = makeSubmission(
    0,
    "count-subj",
    [
      { slot: 0, runDir: "run-a", styleKey: "e:0", yIndex: 0 },
      { slot: 1, runDir: "run-a", styleKey: "i:1", yIndex: 1 },
      { slot: 2, runDir: "run-a", styleKey: "i:2", yIndex: 2 },
      { slot: 3, runDir: "run-a", styleKey: "i:3", yIndex: 3 },
    ],
    [0],
  );
  const eSecond = makeSubmission(
    1,
    "count-subj",
    [
      { slot: 0, runDir: "run-a", styleKey: "e:0", yIndex: 0, xIndex: 1 },
      { slot: 1, runDir: "run-a", styleKey: "i:4", yIndex: 4 },
      { slot: 2, runDir: "run-a", styleKey: "i:5", yIndex: 5 },
      { slot: 3, runDir: "run-a", styleKey: "i:6", yIndex: 6 },
    ],
    [0],
  );
  const fPicked = makeSubmission(
    2,
    "count-other",
    [
      { slot: 0, runDir: "run-a", styleKey: "f:0", yIndex: 7 },
      { slot: 1, runDir: "run-a", styleKey: "i:7", yIndex: 8 },
      { slot: 2, runDir: "run-a", styleKey: "i:8", yIndex: 9 },
      { slot: 3, runDir: "run-a", styleKey: "i:9", yIndex: 10 },
    ],
    [0],
  );
  const countOrder = aggregateBlindResults([eFirst, eSecond, fPicked]);
  assert.deepEqual(
    countOrder.map((item) => item.combo_id),
    ["run-a::e:0", "run-a::f:0"],
  );

  // 首次选中顺序：其余维度均相同，先选中的 G 排在 H 前
  const gPicked = makeSubmission(
    0,
    "first-subj",
    [
      { slot: 0, runDir: "run-a", styleKey: "g:0", yIndex: 0 },
      { slot: 1, runDir: "run-a", styleKey: "j:1", yIndex: 1 },
      { slot: 2, runDir: "run-a", styleKey: "j:2", yIndex: 2 },
      { slot: 3, runDir: "run-a", styleKey: "j:3", yIndex: 3 },
    ],
    [0],
  );
  const hPicked = makeSubmission(
    1,
    "second-subj",
    [
      { slot: 0, runDir: "run-a", styleKey: "h:0", yIndex: 4 },
      { slot: 1, runDir: "run-a", styleKey: "j:4", yIndex: 5 },
      { slot: 2, runDir: "run-a", styleKey: "j:5", yIndex: 6 },
      { slot: 3, runDir: "run-a", styleKey: "j:6", yIndex: 7 },
    ],
    [0],
  );
  const orderResults = aggregateBlindResults([gPicked, hPicked]);
  assert.deepEqual(
    orderResults.map((item) => item.combo_id),
    ["run-a::g:0", "run-a::h:0"],
  );
  assert.equal(orderResults[0]?.first_selected_order, 0);
  assert.equal(orderResults[1]?.first_selected_order, 1);
});

test("亲选图按稳定标识去重保序，不泄露来源字段的匿名候选卡片结构通过校验", () => {
  const duplicatePicked = makeSubmission(
    0,
    "subj-dedupe",
    [
      {
        slot: 0,
        runDir: "run-a",
        styleKey: "dedupe:0",
        yIndex: 0,
        xIndex: 0,
        cacheKey: "first-cache",
      },
      {
        slot: 1,
        runDir: "run-a",
        styleKey: "dedupe:0",
        yIndex: 0,
        xIndex: 1,
        cacheKey: "second-cache",
      },
      { slot: 2, runDir: "run-a", styleKey: "z:1", yIndex: 1 },
      { slot: 3, runDir: "run-a", styleKey: "z:2", yIndex: 2 },
    ],
    [1, 0, 1],
  );
  const again = makeSubmission(
    1,
    "subj-dedupe-2",
    [
      {
        slot: 0,
        runDir: "run-a",
        styleKey: "dedupe:0",
        yIndex: 0,
        xIndex: 0,
        cacheKey: "first-cache",
      },
      { slot: 1, runDir: "run-a", styleKey: "z:3", yIndex: 3 },
      { slot: 2, runDir: "run-a", styleKey: "z:4", yIndex: 4 },
      { slot: 3, runDir: "run-a", styleKey: "z:5", yIndex: 5 },
    ],
    [0],
  );
  const results = aggregateBlindResults([duplicatePicked, again]);
  assert.equal(results.length, 1);
  const result = results[0];
  assert.ok(result);
  assert.deepEqual(
    result.picked_images.map((item) => item.cache_key),
    ["first-cache", "second-cache"],
  );
  assert.equal(result.shown_count, 2);
  assert.equal(result.selected_count, 2);
  assert.equal(result.selection_rate, 1);

  const card = makeBlankCard({
    slotIndex: 0,
    subjectKey: "desc:portrait",
    runDir: "run-a",
    styleKey: "col:1",
    yIndex: 1,
    xIndex: 0,
    cacheKey: "cache-1",
  });
  assert.equal(isBlindCandidateCard(card), true);
  assert.deepEqual(
    Object.keys(card).sort(),
    ["combo_id", "image", "slot_id", "slot_index", "stable_id", "subject_key"],
  );
  assert.equal(
    isBlindCandidateCard({ ...card, model_name: "Model A" }),
    false,
  );
  assert.equal(
    isBlindCandidateCard({ ...card, artist_label: "Artist" }),
    false,
  );
  assert.equal(
    isBlindCandidateCard({
      ...card,
      image: { ...card.image, subject_label: { zh: "站立" } },
    }),
    false,
  );
});
