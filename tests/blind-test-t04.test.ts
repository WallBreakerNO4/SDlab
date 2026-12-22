import assert from "node:assert/strict";
import test from "node:test";

import {
  drawNextBlindGroup,
  hasDrawableBlindGroup,
  listDrawableCatalogModels,
  type BlindDrawSelection,
  type BlindSamplerContext,
} from "../lib/blind-test/sampler";
import { parseBlindDrawRequest } from "../lib/blind-test/draw-request";
import {
  isBlindCandidateCard,
  makeComboId,
  serializeStableImageId,
  type BlindCandidateCard,
  type BlindRawCellCandidate,
} from "../lib/blind-test/types";

function makeCandidate(options: {
  runDir: string;
  styleCollection: string;
  styleIndex: number;
  subjectKey: string;
  xIndex?: number;
  batchIndex?: number;
}): BlindRawCellCandidate {
  const runDir = options.runDir;
  const styleIndex = options.styleIndex;
  const xIndex = options.xIndex ?? 0;
  const batchIndex = options.batchIndex ?? 0;
  const subjectSegment = options.subjectKey.replace(
    /[^a-zA-Z0-9]+/g,
    "-",
  );
  const id = `${runDir}-${subjectSegment}-${options.styleCollection}-${styleIndex}-${xIndex}-${batchIndex}`;
  return {
    run_dir: runDir,
    model_name: `Model ${runDir}`,
    style_key: `${options.styleCollection}:${styleIndex}`,
    y_index: styleIndex,
    x_index: xIndex,
    batch_index: batchIndex,
    subject_key: options.subjectKey,
    subject_label: { zh: options.subjectKey, en: options.subjectKey },
    category: "normal",
    width: 512,
    height: 768,
    blurhash: null,
    display_webp: {
      bucket: "public",
      key: `runs/${runDir}/sha256/aa/${id}/display_webp.webp`,
      cache_key: `display-${id}`,
    },
    display_avif: null,
    thumb_webp: {
      bucket: "public",
      key: `runs/${runDir}/sha256/aa/${id}/thumb_webp.webp`,
      cache_key: `thumb-${id}`,
    },
    thumb_avif: null,
  };
}

function makeSubjectPool(options: {
  runDir: string;
  subjectKey: string;
  styleCollection: string;
  styleCount: number;
  imagesPerStyle?: number;
}): BlindRawCellCandidate[] {
  const imagesPerStyle = options.imagesPerStyle ?? 1;
  const pool: BlindRawCellCandidate[] = [];
  for (let styleIndex = 0; styleIndex < options.styleCount; styleIndex += 1) {
    for (let xIndex = 0; xIndex < imagesPerStyle; xIndex += 1) {
      pool.push(
        makeCandidate({
          runDir: options.runDir,
          styleCollection: options.styleCollection,
          styleIndex,
          subjectKey: options.subjectKey,
          xIndex,
        }),
      );
    }
  }
  return pool;
}

function makeLcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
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

interface DrawSessionSnapshot {
  shownImageKeys: string[];
  shownStyleKeys: string[];
  shownSubjectKeys: string[];
  lastSubjectKey: string | null;
  modelAppearances: Record<string, number>;
}

function createSessionSnapshot(): DrawSessionSnapshot {
  return {
    shownImageKeys: [],
    shownStyleKeys: [],
    shownSubjectKeys: [],
    lastSubjectKey: null,
    modelAppearances: {},
  };
}

function contextFromState(
  state: DrawSessionSnapshot,
  groupIndex = 0,
): BlindSamplerContext {
  return {
    mode: "free",
    shownImageKeys: [...state.shownImageKeys],
    shownStyleKeys: [...state.shownStyleKeys],
    shownSubjectKeys: [...state.shownSubjectKeys],
    lastSubjectKey: state.lastSubjectKey,
    modelAppearances: { ...state.modelAppearances },
    groupIndex,
  };
}

function commitDrawn(
  state: DrawSessionSnapshot,
  drawn: Extract<BlindDrawSelection, { exhausted: false }>,
): void {
  const group = drawn.group;
  state.shownSubjectKeys.push(group.subject_key);
  state.lastSubjectKey = group.subject_key;
  for (const item of group.candidates) {
    const candidate = item.candidate;
    const key = stableKeyOf(candidate);
    if (!state.shownImageKeys.includes(key)) {
      state.shownImageKeys.push(key);
    }
    if (!state.shownStyleKeys.includes(candidate.style_key)) {
      state.shownStyleKeys.push(candidate.style_key);
    }
    state.modelAppearances[candidate.run_dir] =
      (state.modelAppearances[candidate.run_dir] ?? 0) + 1;
  }
}

test("自由探索逐槽均衡模型：组内动态递增出场次数，不因静态次数集中单模型", () => {
  const pool = [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:portrait",
      styleCollection: "a",
      styleCount: 6,
    }),
    ...makeSubjectPool({
      runDir: "run-b",
      subjectKey: "desc:portrait",
      styleCollection: "b",
      styleCount: 6,
    }),
    ...makeSubjectPool({
      runDir: "run-c",
      subjectKey: "desc:portrait",
      styleCollection: "c",
      styleCount: 6,
    }),
  ];

  const drawn = drawNextBlindGroup(
    pool,
    {
      mode: "free",
      modelAppearances: { "run-a": 0, "run-b": 1, "run-c": 1 },
    },
    makeLcg(7),
  );

  assert.equal(drawn.exhausted, false);
  if (drawn.exhausted) return;
  const groupDirs = drawn.group.candidates.map(
    (item) => item.candidate.run_dir,
  );
  assert.equal(new Set(groupDirs).size, 3, "同组应允许并混合多个模型");
  const finalAppearances: Record<string, number> = {
    "run-a": 0,
    "run-b": 1,
    "run-c": 1,
  };
  for (const runDir of groupDirs) {
    finalAppearances[runDir] = (finalAppearances[runDir] ?? 0) + 1;
  }
  assert.deepEqual(
    Object.values(finalAppearances),
    [2, 2, 2],
    "逐槽递增后三模型出场次数应均衡",
  );
  assert.equal(
    groupDirs.filter((runDir) => runDir === "run-a").length,
    2,
    "静态低次数模型不应垄断整组",
  );
});

test("题材轮换：出现次数相同时最久未出现优先（LRU）", () => {
  const pool = [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:a",
      styleCollection: "s-a",
      styleCount: 4,
    }),
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:c",
      styleCollection: "s-c",
      styleCount: 4,
    }),
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:b",
      styleCollection: "s-b",
      styleCount: 4,
    }),
  ];

  const drawn = drawNextBlindGroup(
    pool,
    {
      mode: "free",
      shownSubjectKeys: ["desc:a", "desc:b", "desc:c", "desc:a"],
      lastSubjectKey: "desc:a",
    },
    () => 0,
  );

  assert.equal(drawn.exhausted, false);
  if (drawn.exhausted) return;
  assert.equal(drawn.group.subject_key, "desc:b");
});

test("指定单模型模式缺少或非法目标评测时安全耗尽，绝不退化为自由探索", () => {
  const pool = [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:portrait",
      styleCollection: "a",
      styleCount: 4,
    }),
    ...makeSubjectPool({
      runDir: "run-b",
      subjectKey: "desc:portrait",
      styleCollection: "b",
      styleCount: 4,
    }),
  ];

  const invalidTargets: Array<string | null | undefined> = [
    undefined,
    null,
    "",
    "BadRun",
    "../run-a",
  ];
  for (const targetRunDir of invalidTargets) {
    const context: BlindSamplerContext = { mode: "model" };
    if (targetRunDir !== undefined) context.targetRunDir = targetRunDir;
    assert.equal(
      hasDrawableBlindGroup(pool, context),
      false,
      `非法目标评测 ${String(targetRunDir)} 不应存在可抽候选`,
    );
    const drawn = drawNextBlindGroup(pool, context, () => 0.5);
    assert.equal(
      drawn.exhausted,
      true,
      `非法目标评测 ${String(targetRunDir)} 应安全耗尽`,
    );
  }

  const valid = drawNextBlindGroup(
    pool,
    { mode: "model", targetRunDir: "run-b" },
    () => 0.5,
  );
  assert.equal(valid.exhausted, false);
});

test("抽取请求校验：指定模型必须提供合法目标评测，自由探索允许缺省或合法目标", () => {
  const modelValid = parseBlindDrawRequest({
    mode: "model",
    target_run_dir: "run-b",
    group_index: 2,
  });
  assert.deepEqual(modelValid, {
    mode: "model",
    target_run_dir: "run-b",
    group_index: 2,
  });

  for (const targetRunDir of [
    undefined,
    null,
    "",
    "BadRun",
    "../run-b",
    123,
  ]) {
    const payload: Record<string, unknown> = { mode: "model" };
    if (targetRunDir !== undefined) {
      payload.target_run_dir = targetRunDir;
    }
    assert.equal(
      parseBlindDrawRequest(payload),
      null,
      `model 模式必须拒绝非法目标评测 ${String(targetRunDir)}`,
    );
  }

  assert.deepEqual(parseBlindDrawRequest({ mode: "free" }), { mode: "free" });
  assert.deepEqual(
    parseBlindDrawRequest({ mode: "free", target_run_dir: null }),
    { mode: "free", target_run_dir: null },
  );
  assert.deepEqual(
    parseBlindDrawRequest({ target_run_dir: "run-a" }),
    { target_run_dir: "run-a" },
  );
  assert.equal(parseBlindDrawRequest({ mode: "other" }), null);
  assert.equal(parseBlindDrawRequest(null), null);
  assert.equal(parseBlindDrawRequest({ mode: "free", group_index: -1 }), null);
});

test("目录模型列表只返回当前可见池内可开局模型，并按发布时间降序", () => {
  const hiddenOnly = makeCandidate({
    runDir: "run-hidden",
    styleCollection: "h",
    styleIndex: 0,
    subjectKey: "desc:portrait",
  });
  hiddenOnly.display_webp = null;
  hiddenOnly.thumb_webp = null;

  const pool: BlindRawCellCandidate[] = [
    ...makeSubjectPool({
      runDir: "run-ok",
      subjectKey: "desc:portrait",
      styleCollection: "ok",
      styleCount: 4,
    }),
    ...makeSubjectPool({
      runDir: "run-rich",
      subjectKey: "desc:portrait",
      styleCollection: "rich",
      styleCount: 6,
    }),
    ...makeSubjectPool({
      runDir: "run-short",
      subjectKey: "desc:portrait",
      styleCollection: "short",
      styleCount: 3,
      imagesPerStyle: 3,
    }),
    ...makeSubjectPool({
      runDir: "run-name-missing",
      subjectKey: "desc:portrait",
      styleCollection: "missing",
      styleCount: 4,
    }),
    hiddenOnly,
    ...makeSubjectPool({
      runDir: "run-hidden",
      subjectKey: "desc:portrait",
      styleCollection: "h",
      styleCount: 3,
    }),
  ];

  const runs = new Map([
    [
      "run-ok",
      {
        runDir: "run-ok",
        name: "Model OK",
        publishedAt: "2026-01-01T00:00:00Z",
      },
    ],
    [
      "run-rich",
      {
        runDir: "run-rich",
        name: "Model Rich",
        publishedAt: "2026-03-01T00:00:00Z",
      },
    ],
    [
      "run-short",
      {
        runDir: "run-short",
        name: "Model Short",
        publishedAt: "2026-04-01T00:00:00Z",
      },
    ],
    [
      "run-name-missing",
      {
        runDir: "run-name-missing",
        name: "",
        publishedAt: null,
      },
    ],
    [
      "run-hidden",
      {
        runDir: "run-hidden",
        name: "Model Hidden",
        publishedAt: "2026-05-01T00:00:00Z",
      },
    ],
    [
      "run-ghost",
      {
        runDir: "run-ghost",
        name: "Model Ghost",
        publishedAt: "2026-06-01T00:00:00Z",
      },
    ],
  ]);

  assert.deepEqual(listDrawableCatalogModels(pool, runs), [
    {
      run_dir: "run-rich",
      name: "Model Rich",
      published_at: "2026-03-01T00:00:00Z",
    },
    {
      run_dir: "run-ok",
      name: "Model OK",
      published_at: "2026-01-01T00:00:00Z",
    },
    {
      run_dir: "run-name-missing",
      name: "run-name-missing",
      published_at: null,
    },
  ]);
});

test("自由探索多组连抽：候选量 40 比 6 悬殊时小池模型不被淹没且组内混合", () => {
  const pool = [
    ...makeSubjectPool({
      runDir: "run-large",
      subjectKey: "desc:portrait",
      styleCollection: "large",
      styleCount: 10,
      imagesPerStyle: 4,
    }),
    ...makeSubjectPool({
      runDir: "run-small",
      subjectKey: "desc:portrait",
      styleCollection: "small",
      styleCount: 6,
      imagesPerStyle: 1,
    }),
  ];
  const rng = makeLcg(2026);
  const state = createSessionSnapshot();
  const groups: Array<
    Extract<BlindDrawSelection, { exhausted: false }>["group"]
  > = [];

  for (let index = 0; index < 3; index += 1) {
    const drawn = drawNextBlindGroup(
      pool,
      contextFromState(state, index),
      rng,
    );
    assert.equal(drawn.exhausted, false);
    if (drawn.exhausted) return;
    groups.push(drawn.group);
    commitDrawn(state, drawn);
  }

  assert.equal(state.modelAppearances["run-large"], 6);
  assert.equal(state.modelAppearances["run-small"], 6);
  for (const group of groups) {
    const dirs = new Set(
      group.candidates.map((item) => item.candidate.run_dir),
    );
    assert.deepEqual([...dirs].sort(), ["run-large", "run-small"]);
    assert.equal(
      new Set(group.candidates.map((item) => item.candidate.style_key))
        .size,
      4,
    );
    assert.ok(
      group.candidates.every((item) => item.slot_kind === "new"),
      "T04 默认槽位类型应为 new",
    );
  }
  assert.equal(new Set(state.shownImageKeys).size, 12);
});

test("自由探索：同等出场次数下不同 rng 产生不同随机顺序", () => {
  const pool = [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:portrait",
      styleCollection: "a",
      styleCount: 6,
    }),
    ...makeSubjectPool({
      runDir: "run-b",
      subjectKey: "desc:portrait",
      styleCollection: "b",
      styleCount: 6,
    }),
  ];
  const context: BlindSamplerContext = {
    mode: "free",
    modelAppearances: { "run-a": 0, "run-b": 0 },
  };
  const first = drawNextBlindGroup(pool, context, () => 0);
  const second = drawNextBlindGroup(pool, context, () => 0.999);
  assert.equal(first.exhausted, false);
  assert.equal(second.exhausted, false);
  if (first.exhausted || second.exhausted) return;

  const sequenceOf = (drawn: Extract<
    BlindDrawSelection,
    { exhausted: false }
  >) =>
    drawn.group.candidates.map(
      (item) => `${item.candidate.run_dir}:${item.candidate.style_key}`,
    );
  assert.notDeepEqual(sequenceOf(first), sequenceOf(second));

  for (const drawn of [first, second]) {
    const dirs = drawn.group.candidates.map(
      (item) => item.candidate.run_dir,
    );
    assert.equal(
      dirs.filter((runDir) => runDir === "run-a").length,
      2,
    );
    assert.equal(
      dirs.filter((runDir) => runDir === "run-b").length,
      2,
    );
  }
});

test("自由探索多组：同组不重复 style_key，局内跨组不重复 stable_id（跨模型共享风格）", () => {
  const pool = [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:portrait",
      styleCollection: "shared",
      styleCount: 10,
    }),
    ...makeSubjectPool({
      runDir: "run-b",
      subjectKey: "desc:portrait",
      styleCollection: "shared",
      styleCount: 10,
    }),
  ];
  const rng = makeLcg(31415);
  const state = createSessionSnapshot();
  const allStableKeys: string[] = [];
  let groupCount = 0;

  for (let index = 0; index < 10; index += 1) {
    const drawn = drawNextBlindGroup(
      pool,
      contextFromState(state, index),
      rng,
    );
    if (drawn.exhausted) break;
    groupCount += 1;
    const styleKeys = drawn.group.candidates.map(
      (item) => item.candidate.style_key,
    );
    assert.equal(
      new Set(styleKeys).size,
      4,
      "同组画师串即使在多模型下也必须互不重复",
    );
    const stableKeys = drawn.group.candidates.map((item) =>
      stableKeyOf(item.candidate),
    );
    for (const key of stableKeys) {
      assert.ok(
        !allStableKeys.includes(key),
        "同一局跨组不得重复展示完全相同的图片",
      );
      allStableKeys.push(key);
    }
    commitDrawn(state, drawn);
  }

  assert.ok(groupCount >= 3);
  assert.equal(new Set(allStableKeys).size, allStableKeys.length);
});

test("自由探索非复选优先本局未出现画师串，不足时回退到已出现画师串的新图", () => {
  const singleImagePool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:portrait",
    styleCollection: "s",
    styleCount: 6,
  });
  const partial = drawNextBlindGroup(
    singleImagePool,
    {
      mode: "free",
      shownStyleKeys: ["s:0", "s:1", "s:2"],
    },
    makeLcg(99),
  );
  assert.equal(partial.exhausted, false);
  if (partial.exhausted) return;
  const partialStyles = partial.group.candidates.map(
    (item) => item.candidate.style_key,
  );
  assert.equal(new Set(partialStyles).size, 4);
  for (const unseen of ["s:3", "s:4", "s:5"]) {
    assert.ok(
      partialStyles.includes(unseen),
      `未出现画师串 ${unseen} 应被优先抽取`,
    );
  }
  assert.equal(
    partialStyles.filter((styleKey) =>
      ["s:0", "s:1", "s:2"].includes(styleKey),
    ).length,
    1,
    "未出现画师串不足 4 张时才回退 1 张已出现画师串",
  );

  const multiImagePool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:portrait",
    styleCollection: "m",
    styleCount: 4,
    imagesPerStyle: 2,
  });
  const shownImageKeys = multiImagePool
    .filter((candidate) => candidate.x_index === 0)
    .map(stableKeyOf);
  const fallback = drawNextBlindGroup(
    multiImagePool,
    {
      mode: "free",
      shownStyleKeys: ["m:0", "m:1", "m:2", "m:3"],
      shownImageKeys,
    },
    makeLcg(11),
  );
  assert.equal(fallback.exhausted, false);
  if (fallback.exhausted) return;
  assert.equal(fallback.group.candidates.length, 4);
  assert.deepEqual(
    fallback.group.candidates
      .map((item) => item.candidate.style_key)
      .sort(),
    ["m:0", "m:1", "m:2", "m:3"],
  );
  for (const item of fallback.group.candidates) {
    assert.equal(item.candidate.x_index, 1);
    assert.ok(!shownImageKeys.includes(stableKeyOf(item.candidate)));
  }
});

test("单一题材可连续抽完整局：先新画师串后回退新图，用尽耗尽", () => {
  const pool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:only",
    styleCollection: "o",
    styleCount: 4,
    imagesPerStyle: 2,
  });
  const rng = makeLcg(17);
  const state = createSessionSnapshot();

  const first = drawNextBlindGroup(pool, contextFromState(state, 0), rng);
  assert.equal(first.exhausted, false);
  if (first.exhausted) return;
  assert.equal(first.group.subject_key, "desc:only");
  commitDrawn(state, first);

  const second = drawNextBlindGroup(pool, contextFromState(state, 1), rng);
  assert.equal(second.exhausted, false);
  if (second.exhausted) return;
  assert.equal(second.group.subject_key, "desc:only");
  commitDrawn(state, second);

  assert.equal(new Set(state.shownImageKeys).size, 8);
  assert.equal(
    new Set(
      first.group.candidates.map((item) => item.candidate.style_key),
    ).size,
    4,
  );
  assert.equal(
    new Set(
      second.group.candidates.map((item) => item.candidate.style_key),
    ).size,
    4,
  );

  const exhausted = drawNextBlindGroup(
    pool,
    contextFromState(state, 2),
    rng,
  );
  assert.equal(exhausted.exhausted, true);
});

test("题材轮换跨组连续：不连续重复，优先未出现与最久未出现，并兼容 recentSubjectKeys", () => {
  const makePool = () => [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:a",
      styleCollection: "a",
      styleCount: 8,
    }),
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:b",
      styleCollection: "b",
      styleCount: 8,
    }),
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:c",
      styleCollection: "c",
      styleCount: 8,
    }),
  ];
  const rng = makeLcg(42);
  const state = createSessionSnapshot();
  const subjects: string[] = [];
  const pool = makePool();

  for (let index = 0; index < 5; index += 1) {
    const drawn = drawNextBlindGroup(
      pool,
      contextFromState(state, index),
      rng,
    );
    assert.equal(drawn.exhausted, false);
    if (drawn.exhausted) return;
    subjects.push(drawn.group.subject_key);
    commitDrawn(state, drawn);
  }

  assert.equal(new Set(subjects.slice(0, 3)).size, 3);
  for (let index = 1; index < subjects.length; index += 1) {
    assert.notEqual(subjects[index], subjects[index - 1]);
  }
  assert.equal(subjects[3], subjects[0]);
  assert.equal(subjects[4], subjects[1]);

  const twoSubjectPool = [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:x",
      styleCollection: "x",
      styleCount: 8,
    }),
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:y",
      styleCollection: "y",
      styleCount: 8,
    }),
  ];
  const twoState = createSessionSnapshot();
  const twoSubjects: string[] = [];
  for (let index = 0; index < 4; index += 1) {
    const drawn = drawNextBlindGroup(
      twoSubjectPool,
      contextFromState(twoState, index),
      rng,
    );
    assert.equal(drawn.exhausted, false);
    if (drawn.exhausted) return;
    twoSubjects.push(drawn.group.subject_key);
    commitDrawn(twoState, drawn);
  }
  assert.notEqual(twoSubjects[0], twoSubjects[1]);
  assert.equal(twoSubjects[2], twoSubjects[0]);
  assert.equal(twoSubjects[3], twoSubjects[1]);

  const recent = drawNextBlindGroup(
    makePool(),
    {
      mode: "free",
      recentSubjectKeys: ["desc:a", "desc:b"],
    },
    makeLcg(5),
  );
  assert.equal(recent.exhausted, false);
  if (recent.exhausted) return;
  assert.equal(recent.group.subject_key, "desc:c");
});

test("指定单模型模式连续多组抽题 100% 来自目标模型，绝不混入其他模型", () => {
  const pool = [
    ...makeSubjectPool({
      runDir: "run-target",
      subjectKey: "desc:portrait",
      styleCollection: "target",
      styleCount: 12,
    }),
    ...makeSubjectPool({
      runDir: "run-other",
      subjectKey: "desc:portrait",
      styleCollection: "other",
      styleCount: 12,
    }),
  ];
  const state = createSessionSnapshot();
  const rng = makeLcg(77);

  for (let index = 0; index < 3; index += 1) {
    const drawn = drawNextBlindGroup(
      pool,
      {
        ...contextFromState(state, index),
        mode: "model",
        targetRunDir: "run-target",
      },
      rng,
    );
    assert.equal(drawn.exhausted, false);
    if (drawn.exhausted) return;
    for (const item of drawn.group.candidates) {
      assert.equal(item.candidate.run_dir, "run-target");
      assert.equal(item.slot_kind, "new");
    }
    commitDrawn(state, drawn);
  }

  assert.equal(state.shownImageKeys.length, 12);
  const exhausted = drawNextBlindGroup(
    pool,
    {
      ...contextFromState(state, 3),
      mode: "model",
      targetRunDir: "run-target",
    },
    rng,
  );
  assert.equal(exhausted.exhausted, true);
});

test("服务端槽位类型 slot_kind 只留在抽取候选，不进入匿名卡片白名单", () => {
  const pool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:portrait",
    styleCollection: "a",
    styleCount: 4,
  });
  const drawn = drawNextBlindGroup(pool, { mode: "free" }, () => 0.5);
  assert.equal(drawn.exhausted, false);
  if (drawn.exhausted) return;
  const item = drawn.group.candidates[0];
  assert.ok(item);
  assert.equal(item.slot_kind, "new");

  const card: BlindCandidateCard = {
    slot_index: item.slot_index,
    slot_id: item.slot_id,
    subject_key: drawn.group.subject_key,
    combo_id: makeComboId(
      item.candidate.run_dir,
      item.candidate.style_key,
    ),
    stable_id: {
      run_dir: item.candidate.run_dir,
      y_index: item.candidate.y_index,
      x_index: item.candidate.x_index,
      batch_index: item.candidate.batch_index,
      cache_key: item.candidate.display_webp?.cache_key ?? "cache",
    },
    image: {
      display_url: "https://cdn.example/display.webp",
      thumb_url: null,
      width: 512,
      height: 768,
      blurhash: null,
      is_private: false,
    },
  };
  assert.equal(isBlindCandidateCard(card), true);
  assert.equal(
    isBlindCandidateCard({ ...card, slot_kind: item.slot_kind }),
    false,
  );
});
