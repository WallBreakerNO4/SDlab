import assert from "node:assert/strict";
import test from "node:test";

import {
  makeComboId,
  serializeStableImageId,
  type BlindGroupSubmission,
  type BlindRawCellCandidate,
  type BlindRevealedSampleImage,
  type StableImageId,
} from "../lib/blind-test/types";
import {
  aggregateBlindResults,
  cloneSubmission,
  computeSameStyleRelations,
  countEffectiveSubmissions,
  partitionBlindResults,
  recomputeBlindSessionFromSubmissions,
  createInitialBlindSession,
} from "../lib/blind-test/session";
import {
  BLIND_RESULT_PRIMARY_IMAGE_LIMIT,
  assembleRevealedComboImages,
  extractYPromptPartsFromBootstrap,
  splitRevealedComboImages,
} from "../lib/blind-test/reveal-media";

type EntrySpec = {
  slot: number;
  runDir: string;
  styleKey: string;
  yIndex?: number;
  xIndex?: number;
};

function makeSubmission(
  groupIndex: number,
  subjectKey: string,
  entries: EntrySpec[],
  selected: number[],
  flags?: { skipped?: boolean; incomplete?: boolean },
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
        x_index: entry.xIndex ?? groupIndex,
        batch_index: 0,
        cache_key: `${entry.runDir}-g${groupIndex}-slot${entry.slot}-x${entry.xIndex ?? groupIndex}`,
      },
    })),
    selected_slot_indexes: selected,
    ...(flags?.skipped ? { skipped: true } : {}),
    ...(flags?.incomplete ? { incomplete: true } : {}),
  };
}

function fillerEntries(groupIndex: number, slotIndexes: number[]): EntrySpec[] {
  return slotIndexes.map((slot) => ({
    slot,
    runDir: "run-fill",
    styleKey: `fill:${groupIndex}-${slot}`,
    yIndex: 100 + groupIndex * 10 + slot,
  }));
}

test("优先级1：选中不同题材数更多优先于更高的单题材选中率", () => {
  const multSubj = { runDir: "run-a", styleKey: "multi:0", yIndex: 0 };
  const single = { runDir: "run-a", styleKey: "single:0", yIndex: 1 };

  const submissions: BlindGroupSubmission[] = [
    // A：4 次展示中 2 次选中，覆盖 2 个不同题材，选中率 2/4
    makeSubmission(
      0,
      "subj-a",
      [{ slot: 0, ...multSubj }, ...fillerEntries(0, [1, 2, 3])],
      [0],
    ),
    makeSubmission(
      1,
      "subj-b",
      [{ slot: 0, ...multSubj }, ...fillerEntries(1, [1, 2, 3])],
      [0],
    ),
    makeSubmission(
      2,
      "subj-a",
      [{ slot: 0, ...multSubj }, ...fillerEntries(2, [1, 2, 3])],
      [],
    ),
    makeSubmission(
      3,
      "subj-b",
      [{ slot: 0, ...multSubj }, ...fillerEntries(3, [1, 2, 3])],
      [],
    ),
    // B：1 次展示 1 次选中，仅 1 个题材，选中率 1/1
    makeSubmission(
      4,
      "subj-c",
      [{ slot: 0, ...single }, ...fillerEntries(4, [1, 2, 3])],
      [0],
    ),
  ];

  const results = aggregateBlindResults(submissions);
  assert.equal(results.length, 2);
  assert.equal(results[0]?.combo_id, makeComboId("run-a", "multi:0"));
  assert.equal(results[0]?.selected_subject_count, 2);
  assert.equal(results[0]?.selected_count, 2);
  assert.equal(results[0]?.shown_count, 4);
  assert.equal(results[0]?.selection_rate, 0.5);
  assert.equal(results[1]?.combo_id, makeComboId("run-a", "single:0"));
  assert.equal(results[1]?.selected_subject_count, 1);
  assert.equal(results[1]?.selection_rate, 1);
});

test("优先级2：题材数相同按选中率降序，跳过与未完整展示组不进分母也不产生选中", () => {
  const comboA = { runDir: "run-a", styleKey: "a:0", yIndex: 0 };
  const comboB = { runDir: "run-a", styleKey: "b:0", yIndex: 1 };

  const submissions: BlindGroupSubmission[] = [
    makeSubmission(0, "subj-a", [{ slot: 0, ...comboA }], [0]),
    makeSubmission(1, "subj-b", [{ slot: 0, ...comboA }], [0]),
    makeSubmission(2, "subj-c", [{ slot: 0, ...comboB }], [0]),
    makeSubmission(3, "subj-d", [{ slot: 0, ...comboB }], [0]),
    makeSubmission(4, "subj-e", [{ slot: 0, ...comboB }], []),
    // 以下两组即使记录了选中与更多题材，也必须完全排除
    makeSubmission(
      5,
      "subj-skipped",
      [
        { slot: 0, ...comboA },
        { slot: 1, ...comboB },
      ],
      [0, 1],
      { skipped: true },
    ),
    makeSubmission(
      6,
      "subj-incomplete",
      [
        { slot: 0, ...comboA },
        { slot: 1, ...comboB },
      ],
      [0, 1],
      { incomplete: true },
    ),
  ];

  assert.equal(countEffectiveSubmissions(submissions), 5);

  const results = aggregateBlindResults(submissions);
  assert.equal(results.length, 2);
  const a = results[0];
  const b = results[1];
  assert.ok(a);
  assert.ok(b);
  assert.equal(a.combo_id, makeComboId("run-a", "a:0"));
  assert.equal(a.shown_count, 2);
  assert.equal(a.selected_count, 2);
  assert.equal(a.selection_rate, 1);
  assert.deepEqual(a.selected_subject_keys, ["subj-a", "subj-b"]);
  assert.equal(b.combo_id, makeComboId("run-a", "b:0"));
  assert.equal(b.shown_count, 3);
  assert.equal(b.selected_count, 2);
  assert.deepEqual(b.selected_subject_keys, ["subj-c", "subj-d"]);
  assert.equal(b.selection_rate, 2 / 3);

  // clone / recompute 保留 incomplete 标记
  const cloned = cloneSubmission(submissions[6]!);
  assert.equal(cloned.incomplete, true);
  assert.equal(cloned.skipped, undefined);
  const recomputed = recomputeBlindSessionFromSubmissions(
    createInitialBlindSession(),
    submissions,
  );
  assert.equal(recomputed.submissions[6]?.incomplete, true);
  assert.equal(countEffectiveSubmissions(recomputed.submissions), 5);
});

test("优先级3：题材数与选中率严格相等（含等值分数）时累计选中次数多者优先", () => {
  const comboP = { runDir: "run-a", styleKey: "p:0", yIndex: 0 };
  const comboQ = { runDir: "run-a", styleKey: "q:0", yIndex: 1 };

  const pSubjects = ["p-a", "p-a", "p-b", "p-b", "p-a", "p-b"];
  const pSelected = [true, true, true, true, false, false];
  const submissions: BlindGroupSubmission[] = [];
  pSubjects.forEach((subject, index) => {
    submissions.push(
      makeSubmission(
        index,
        subject,
        [{ slot: 0, ...comboP }],
        pSelected[index] ? [0] : [],
      ),
    );
  });
  for (const [index, subject] of ["q-a", "q-b", "q-a"].entries()) {
    submissions.push(
      makeSubmission(
        10 + index,
        subject,
        [{ slot: 0, ...comboQ }],
        index < 2 ? [0] : [],
      ),
    );
  }

  const results = aggregateBlindResults(submissions);
  assert.equal(results.length, 2);
  const p = results[0];
  const q = results[1];
  assert.ok(p);
  assert.ok(q);
  assert.equal(p.selected_subject_count, 2);
  assert.equal(q.selected_subject_count, 2);
  assert.equal(p.selected_count, 4);
  assert.equal(p.shown_count, 6);
  assert.equal(q.selected_count, 2);
  assert.equal(q.shown_count, 3);
  // 4/6 与 2/3 严格等值，不因浮点误差改变比较结果
  assert.equal(p.selected_count * q.shown_count, q.selected_count * p.shown_count);
  assert.equal(p.combo_id, makeComboId("run-a", "p:0"));
  assert.equal(q.combo_id, makeComboId("run-a", "q:0"));

  // 2/4 与 1/2 等值分数：题材数、选中率相同，累计次数多者优先
  const comboR = { runDir: "run-a", styleKey: "r:0", yIndex: 2 };
  const comboS = { runDir: "run-a", styleKey: "s:0", yIndex: 3 };
  const halfSubmissions: BlindGroupSubmission[] = [
    makeSubmission(0, "same", [{ slot: 0, ...comboR }], [0]),
    makeSubmission(1, "same", [{ slot: 0, ...comboR }], [0]),
    makeSubmission(2, "same", [{ slot: 0, ...comboR }], []),
    makeSubmission(3, "same", [{ slot: 0, ...comboR }], []),
    makeSubmission(4, "same", [{ slot: 0, ...comboS }], [0]),
    makeSubmission(5, "same", [{ slot: 0, ...comboS }], []),
  ];
  const halfResults = aggregateBlindResults(halfSubmissions);
  assert.deepEqual(
    halfResults.map((item) => item.combo_id),
    [makeComboId("run-a", "r:0"), makeComboId("run-a", "s:0")],
  );
  assert.equal(halfResults[0]?.selection_rate, 0.5);
  assert.equal(halfResults[1]?.selection_rate, 0.5);
});

test("优先级4：前三项全相同按首次选中先后稳定升序", () => {
  const comboX = { runDir: "run-a", styleKey: "x:0", yIndex: 0 };
  const comboY = { runDir: "run-a", styleKey: "y:0", yIndex: 1 };
  const submissions = [
    makeSubmission(0, "same-subj", [{ slot: 0, ...comboX }], [0]),
    makeSubmission(1, "same-subj", [{ slot: 0, ...comboY }], [0]),
  ];
  const results = aggregateBlindResults(submissions);
  assert.deepEqual(
    results.map((item) => item.combo_id),
    [makeComboId("run-a", "x:0"), makeComboId("run-a", "y:0")],
  );
  assert.deepEqual(
    results.map((item) => item.first_selected_order),
    [0, 1],
  );
  assert.ok(
    results.every(
      (item) =>
        item.selected_subject_count === 1 &&
        item.selection_rate === 1 &&
        item.selected_count === 1,
    ),
  );
});

test("选中题材键保序去重，单次未选只增加展示分母不抹掉此前偏好", () => {
  const combo = { runDir: "run-a", styleKey: "keep:0", yIndex: 0 };
  const submissions = [
    makeSubmission(0, "subj-b", [{ slot: 0, ...combo }], [0]),
    makeSubmission(1, "subj-a", [{ slot: 0, ...combo }], [0]),
    makeSubmission(2, "subj-b", [{ slot: 0, ...combo }], []),
    makeSubmission(3, "subj-b", [{ slot: 0, ...combo }], [0]),
  ];
  const results = aggregateBlindResults(submissions);
  assert.equal(results.length, 1);
  const result = results[0];
  assert.ok(result);
  assert.deepEqual(result.selected_subject_keys, ["subj-b", "subj-a"]);
  assert.equal(result.selected_subject_count, 2);
  assert.equal(result.selected_count, 3);
  assert.equal(result.shown_count, 4);
  assert.equal(result.selection_rate, 0.75);
});

test("partitionBlindResults：不足三个全进 top，超过时前 N 进入且其余保序", () => {
  assert.deepEqual(partitionBlindResults([]), {
    topResults: [],
    remainingResults: [],
  });
  for (const count of [1, 2, 3]) {
    const results = Array.from({ length: count }, (_, index) => `r${index}`);
    const partitioned = partitionBlindResults(results);
    assert.deepEqual(partitioned.topResults, results);
    assert.deepEqual(partitioned.remainingResults, []);
  }
  const five = ["a", "b", "c", "d", "e"];
  assert.deepEqual(partitionBlindResults(five), {
    topResults: ["a", "b", "c"],
    remainingResults: ["d", "e"],
  });
  assert.deepEqual(partitionBlindResults(five, 2), {
    topResults: ["a", "b"],
    remainingResults: ["c", "d", "e"],
  });
  assert.deepEqual(partitionBlindResults(five, 0), {
    topResults: [],
    remainingResults: five,
  });
  assert.deepEqual(partitionBlindResults(five, -1), {
    topResults: [],
    remainingResults: five,
  });
  assert.deepEqual(partitionBlindResults(five, 2.9), {
    topResults: ["a", "b"],
    remainingResults: ["c", "d", "e"],
  });
});

test("同画师串跨模型独立排名，并按 style_key 关联其他模型", () => {
  const entries = (groupIndex: number): EntrySpec[] => [
    { slot: 0, runDir: "run-a", styleKey: "shared:0", yIndex: 0 },
    { slot: 1, runDir: "run-b", styleKey: "shared:0", yIndex: 0 },
    { slot: 2, runDir: "run-c", styleKey: "shared:0", yIndex: 0 },
    {
      slot: 3,
      runDir: "run-a",
      styleKey: `fill:${groupIndex}`,
      yIndex: 10 + groupIndex,
    },
  ];
  const submissions = [
    makeSubmission(0, "sub-a", entries(0), [0, 2]),
    makeSubmission(1, "sub-b", entries(1), [0, 1]),
    makeSubmission(2, "sub-c", entries(2), [1, 2]),
    makeSubmission(
      3,
      "sub-d",
      [
        { slot: 0, runDir: "run-a", styleKey: "solo:0", yIndex: 50 },
        ...fillerEntries(3, [1, 2, 3]),
      ],
      [0],
    ),
  ];

  const results = aggregateBlindResults(submissions);
  assert.equal(results.length, 4);
  const sharedResults = results.filter(
    (item) => item.style_key === "shared:0",
  );
  assert.equal(sharedResults.length, 3);
  assert.deepEqual(
    sharedResults.map((item) => item.combo_id),
    [
      makeComboId("run-a", "shared:0"),
      makeComboId("run-c", "shared:0"),
      makeComboId("run-b", "shared:0"),
    ],
  );

  const enriched = results.map((item, index) => ({
    ...item,
    model_name: `Model ${index + 1}`,
  }));
  const relations = computeSameStyleRelations(enriched);
  const rankByCombo = new Map(
    enriched.map((item, index) => [item.combo_id, index + 1]),
  );
  for (const sharedCombo of sharedResults) {
    const related = relations[sharedCombo.combo_id];
    assert.ok(related);
    assert.equal(related.length, 2);
    assert.deepEqual(
      related.map((item) => item.combo_id),
      sharedResults
        .filter((item) => item.combo_id !== sharedCombo.combo_id)
        .map((item) => item.combo_id),
    );
    for (const match of related) {
      assert.equal(match.rank, rankByCombo.get(match.combo_id));
      const source = enriched.find(
        (item) => item.combo_id === match.combo_id,
      );
      assert.ok(source);
      assert.equal(match.run_dir, source.run_dir);
      assert.equal(match.model_name, source.model_name);
      assert.notEqual(match.combo_id, sharedCombo.combo_id);
    }
  }
  assert.deepEqual(relations[makeComboId("run-a", "solo:0")], []);

  // 未提供 model_name 时回退 run_dir
  const fallbackRelations = computeSameStyleRelations(results);
  assert.deepEqual(
    fallbackRelations[makeComboId("run-a", "shared:0")]?.map(
      (item) => item.model_name,
    ),
    ["run-c", "run-b"],
  );
});

function makeRawCandidate(
  overrides: Partial<BlindRawCellCandidate> = {},
): BlindRawCellCandidate {
  const runDir = overrides.run_dir ?? "run-a";
  const xIndex = overrides.x_index ?? 0;
  const batchIndex = overrides.batch_index ?? 0;
  const id = `${runDir}-x${xIndex}-b${batchIndex}`;
  return {
    run_dir: runDir,
    model_name: "Model A",
    style_key: "col:0",
    y_index: 0,
    x_index: xIndex,
    batch_index: batchIndex,
    subject_key: "desc:portrait",
    subject_label: { zh: "肖像", en: "Portrait" },
    category: "normal",
    width: 512,
    height: 768,
    blurhash: null,
    thumb_webp: null,
    thumb_avif: null,
    display_webp: {
      bucket: "public",
      key: `runs/${runDir}/sha256/aa/${id}/display_webp.webp`,
      cache_key: `cache-${id}`,
    },
    display_avif: null,
    ...overrides,
  };
}

function cellKeyOf(candidate: {
  run_dir: string;
  y_index: number;
  x_index: number;
  batch_index: number;
}): string {
  return `${candidate.run_dir}:${candidate.y_index}:${candidate.x_index}:${candidate.batch_index}`;
}

function cellMap(
  candidates: BlindRawCellCandidate[],
): Map<string, BlindRawCellCandidate> {
  return new Map(
    candidates.map((candidate) => [cellKeyOf(candidate), candidate]),
  );
}

function buildTestImage(
  candidate: BlindRawCellCandidate,
): BlindRevealedSampleImage {
  return {
    stable_id: {
      run_dir: candidate.run_dir,
      y_index: candidate.y_index,
      x_index: candidate.x_index,
      batch_index: candidate.batch_index,
      cache_key: candidate.display_webp?.cache_key ?? "missing-cache",
    },
    display_url: `/mock/${candidate.run_dir}/${candidate.x_index}-${candidate.batch_index}.webp`,
    thumb_url: null,
    width: candidate.width,
    height: candidate.height,
    blurhash: candidate.blurhash,
    is_private: false,
  };
}

function pickedStableIdOf(
  candidate: BlindRawCellCandidate,
  cacheKey?: string,
): StableImageId {
  return {
    run_dir: candidate.run_dir,
    y_index: candidate.y_index,
    x_index: candidate.x_index,
    batch_index: candidate.batch_index,
    cache_key:
      cacheKey ??
      candidate.display_webp?.cache_key ??
      "missing-cache",
  };
}

test("揭晓样图组装：1 张亲选图 + 5 张样图 → 补足 2 张主展示与 3 张其余样图", () => {
  const pool = Array.from({ length: 6 }, (_, xIndex) =>
    makeRawCandidate({ x_index: xIndex }),
  );
  const otherStyle = makeRawCandidate({ x_index: 9, style_key: "col:1" });
  const all = [...pool, otherStyle];
  const combo = {
    run_dir: "run-a",
    style_key: "col:0",
    y_index: 0,
    picked_images: [pickedStableIdOf(pool[0]!)],
  };

  const assembled = assembleRevealedComboImages({
    combo,
    comboPool: all,
    candidatesByCell: cellMap(all),
    hasRunInfo: true,
    visibility: "public",
    buildImage: buildTestImage,
  });

  assert.equal(assembled.picked_images.length, 1);
  assert.equal(assembled.picked_images[0]?.unavailable, undefined);
  assert.equal(assembled.sample_images.length, 2);
  assert.equal(assembled.extra_sample_images.length, 3);
  assert.deepEqual(
    assembled.sample_images.map((image) => image.stable_id.x_index),
    [1, 2],
  );
  assert.deepEqual(
    assembled.extra_sample_images.map((image) => image.stable_id.x_index),
    [3, 4, 5],
  );
  const allStableIds = [
    ...assembled.picked_images,
    ...assembled.sample_images,
    ...assembled.extra_sample_images,
  ].map((image) => serializeStableImageId(image.stable_id));
  assert.equal(new Set(allStableIds).size, 6);
  assert.equal(
    BLIND_RESULT_PRIMARY_IMAGE_LIMIT,
    3,
  );
});

test("揭晓样图组装：3 张亲选图 + 2 张样图 → 主展示不再补图，其余进入 extra", () => {
  const pool = Array.from({ length: 5 }, (_, xIndex) =>
    makeRawCandidate({ x_index: xIndex }),
  );
  const combo = {
    run_dir: "run-a",
    style_key: "col:0",
    y_index: 0,
    picked_images: pool.slice(0, 3).map((candidate) => pickedStableIdOf(candidate)),
  };
  const assembled = assembleRevealedComboImages({
    combo,
    comboPool: pool,
    candidatesByCell: cellMap(pool),
    hasRunInfo: true,
    visibility: "public",
    buildImage: buildTestImage,
  });

  assert.equal(assembled.picked_images.length, 3);
  assert.ok(assembled.picked_images.every((image) => !image.unavailable));
  assert.deepEqual(assembled.sample_images, []);
  assert.deepEqual(
    assembled.extra_sample_images.map((image) => image.stable_id.x_index),
    [3, 4],
  );
});

test("揭晓样图组装：失效亲选图标记不可用且不用其他图冒充", () => {
  const pool = Array.from({ length: 5 }, (_, xIndex) =>
    makeRawCandidate({ x_index: xIndex }),
  );
  const stalePicked = pickedStableIdOf(pool[0]!, "stale-cache-key");
  const assembled = assembleRevealedComboImages({
    combo: {
      run_dir: "run-a",
      style_key: "col:0",
      y_index: 0,
      picked_images: [stalePicked],
    },
    comboPool: pool,
    candidatesByCell: cellMap(pool),
    hasRunInfo: true,
    visibility: "public",
    buildImage: buildTestImage,
  });

  assert.equal(assembled.picked_images.length, 1);
  assert.deepEqual(assembled.picked_images[0], {
    stable_id: stalePicked,
    display_url: null,
    thumb_url: null,
    width: null,
    height: null,
    blurhash: null,
    is_private: false,
    unavailable: true,
    unavailable_reason: "permission_or_not_found",
  });
  assert.deepEqual(
    assembled.sample_images.map((image) => image.stable_id.x_index),
    [1, 2],
  );
  assert.deepEqual(
    assembled.extra_sample_images.map((image) => image.stable_id.x_index),
    [3, 4],
  );
  const usedIndexes = [
    ...assembled.picked_images,
    ...assembled.sample_images,
    ...assembled.extra_sample_images,
  ].map((image) => image.stable_id.x_index);
  assert.equal(usedIndexes.includes(0), true);
  assert.equal(new Set(usedIndexes).size, 5);

  const missingCell = pickedStableIdOf(
    makeRawCandidate({ x_index: 99 }),
  );
  const withMissing = assembleRevealedComboImages({
    combo: {
      run_dir: "run-a",
      style_key: "col:0",
      y_index: 0,
      picked_images: [missingCell],
    },
    comboPool: pool,
    candidatesByCell: cellMap(pool),
    hasRunInfo: true,
    visibility: "public",
    buildImage: buildTestImage,
  });
  assert.equal(withMissing.picked_images[0]?.unavailable, true);
  assert.equal(withMissing.sample_images.length, 2);
});

test("揭晓样图组装：public 可见性过滤 advance/nsfw 与私有桶样图", () => {
  const picked = makeRawCandidate({ x_index: 0 });
  const visible = makeRawCandidate({ x_index: 1 });
  const advance = makeRawCandidate({ x_index: 2, category: "advance" });
  const nsfw = makeRawCandidate({ x_index: 3, category: "nsfw" });
  const privateBucket = makeRawCandidate({
    x_index: 4,
    display_webp: {
      bucket: "private",
      key: "runs/run-a/sha256/aa/private/display_webp.webp",
      cache_key: "cache-private",
    },
  });
  const pool = [picked, visible, advance, nsfw, privateBucket];
  const assembled = assembleRevealedComboImages({
    combo: {
      run_dir: "run-a",
      style_key: "col:0",
      y_index: 0,
      picked_images: [pickedStableIdOf(picked)],
    },
    comboPool: pool,
    candidatesByCell: cellMap(pool),
    hasRunInfo: true,
    visibility: "public",
    buildImage: buildTestImage,
  });

  assert.equal(assembled.picked_images.length, 1);
  assert.equal(assembled.picked_images[0]?.unavailable, undefined);
  assert.deepEqual(
    assembled.sample_images.map((image) => image.stable_id.x_index),
    [1],
  );
  assert.deepEqual(assembled.extra_sample_images, []);
});

test("结果卡片图片拆分：亲选优先、去重、主区最多 3 张其余进 extra", () => {
  const makeImage = (
    xIndex: number,
    cacheKey = `split-${xIndex}`,
  ): BlindRevealedSampleImage => ({
    stable_id: {
      run_dir: "run-a",
      y_index: 0,
      x_index: xIndex,
      batch_index: 0,
      cache_key: cacheKey,
    },
    display_url: `/mock/split-${xIndex}.webp`,
    thumb_url: null,
    width: 512,
    height: 768,
    blurhash: null,
    is_private: false,
  });

  const picked1 = makeImage(1, "picked-1");
  const picked2 = makeImage(2, "picked-2");
  const duplicatePicked = makeImage(2, "picked-2");
  const sample1 = makeImage(3, "sample-1");
  const extra1 = makeImage(4, "extra-1");
  const extra2 = makeImage(5, "extra-2");

  const split = splitRevealedComboImages({
    picked_images: [picked1, duplicatePicked, picked2],
    sample_images: [sample1, duplicatePicked],
    extra_sample_images: [extra1, sample1, extra2],
  });

  assert.deepEqual(
    split.primaryImages.map((entry) => ({
      kind: entry.kind,
      x: entry.image.stable_id.x_index,
    })),
    [
      { kind: "picked", x: 1 },
      { kind: "picked", x: 2 },
      { kind: "sample", x: 3 },
    ],
  );
  assert.deepEqual(
    split.extraImages.map((entry) => ({
      kind: entry.kind,
      x: entry.image.stable_id.x_index,
    })),
    [
      { kind: "sample", x: 4 },
      { kind: "sample", x: 5 },
    ],
  );

  const legacySplit = splitRevealedComboImages({
    picked_images: [picked1],
    sample_images: [sample1],
  });
  assert.equal(legacySplit.primaryImages.length, 2);
  assert.deepEqual(legacySplit.extraImages, []);

  const customLimit = splitRevealedComboImages(
    {
      picked_images: [picked1, picked2],
      sample_images: [sample1],
      extra_sample_images: [extra1],
    },
    2,
  );
  assert.deepEqual(
    customLimit.primaryImages.map((entry) => entry.image.stable_id.x_index),
    [1, 2],
  );
  assert.deepEqual(
    customLimit.extraImages.map((entry) => entry.image.stable_id.x_index),
    [3, 4],
  );
});

test("从 bootstrap 安全提取 Mixer y prompt parts（camel 与 snake 兼容，忽略空值/非法项）", () => {
  const camel = extractYPromptPartsFromBootstrap({
    yPromptParts: [
      { yIndex: 0, artist: "artist-a", commonPrompt: "1girl, smile" },
      { yIndex: 1, artist: null, commonPrompt: "scenery" },
      { yIndex: 2, artist: "only-artist", commonPrompt: null },
      { yIndex: 3, artist: "", commonPrompt: "   " },
      { yIndex: -1, artist: "bad-index", commonPrompt: "x" },
      { yIndex: 4.5, artist: "bad-index", commonPrompt: "x" },
      "not-a-record",
      { yIndex: 5, artist: 123, commonPrompt: "valid" },
    ],
  });
  assert.deepEqual(camel.get(0), {
    artist: "artist-a",
    common_prompt: "1girl, smile",
  });
  assert.deepEqual(camel.get(1), {
    artist: null,
    common_prompt: "scenery",
  });
  assert.deepEqual(camel.get(2), {
    artist: "only-artist",
    common_prompt: null,
  });
  assert.equal(camel.has(3), false);
  assert.equal(camel.has(-1), false);
  assert.equal(camel.has(4.5), false);
  assert.deepEqual(camel.get(5), {
    artist: null,
    common_prompt: "valid",
  });

  const snake = extractYPromptPartsFromBootstrap({
    y_prompt_parts: [
      { yIndex: 2, artist: "snake-artist", common_prompt: "snake-common" },
      { yIndex: 6, artist: null, common_prompt: "only-common" },
    ],
  });
  assert.deepEqual(snake.get(2), {
    artist: "snake-artist",
    common_prompt: "snake-common",
  });
  assert.deepEqual(snake.get(6), {
    artist: null,
    common_prompt: "only-common",
  });

  assert.equal(extractYPromptPartsFromBootstrap(null).size, 0);
  assert.equal(extractYPromptPartsFromBootstrap("bad").size, 0);
  assert.equal(extractYPromptPartsFromBootstrap({}).size, 0);
  assert.equal(
    extractYPromptPartsFromBootstrap({ yPromptParts: "bad" }).size,
    0,
  );
});
