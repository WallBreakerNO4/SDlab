import assert from "node:assert/strict";
import test from "node:test";

import {
  buildBlindDrawRequest,
  deriveComboHistoryFromSubmissions,
  parseBlindDrawRequest,
} from "../lib/blind-test/draw-request";
import {
  BLIND_MAX_SUBJECTS_PER_COMBO,
  BLIND_RECHECK_START_GROUP_INDEX,
  BLIND_RECHECK_TARGET_COUNT,
  drawNextBlindGroup,
  hasDrawableBlindGroup,
  type BlindDrawSelection,
  type BlindSamplerContext,
} from "../lib/blind-test/sampler";
import {
  aggregateBlindResults,
  createInitialBlindSession,
  recomputeBlindSessionFromSubmissions,
  recordBlindGroupSubmission,
} from "../lib/blind-test/session";
import {
  makeComboId,
  serializeStableImageId,
  type BlindComboHistoryEntry,
  type BlindGroup,
  type BlindGroupSubmission,
  type BlindRawCellCandidate,
  type BlindSamplerSlotKind,
  type BlindTestMode,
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
  const subjectSegment = options.subjectKey.replace(/[^a-zA-Z0-9]+/g, "-");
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

function makeComboHistoryEntry(
  shownSubjectKeys: string[],
  selectedSubjectKeys: string[],
  lastShownGroupIndex: number,
): BlindComboHistoryEntry {
  return {
    shown_subject_keys: [...shownSubjectKeys],
    selected_subject_keys: [...selectedSubjectKeys],
    last_shown_group_index: lastShownGroupIndex,
  };
}

interface T05State {
  mode: BlindTestMode;
  targetRunDir: string | null;
  shownImageKeys: string[];
  shownStyleKeys: string[];
  shownSubjectKeys: string[];
  lastSubjectKey: string | null;
  modelAppearances: Record<string, number>;
  comboHistory: Record<string, BlindComboHistoryEntry>;
}

function createState(overrides: Partial<T05State> = {}): T05State {
  return {
    mode: "free",
    targetRunDir: null,
    shownImageKeys: [],
    shownStyleKeys: [],
    shownSubjectKeys: [],
    lastSubjectKey: null,
    modelAppearances: {},
    comboHistory: {},
    ...overrides,
  };
}

function cloneHistory(
  history: Record<string, BlindComboHistoryEntry>,
): Record<string, BlindComboHistoryEntry> {
  const cloned: Record<string, BlindComboHistoryEntry> = {};
  for (const [comboId, entry] of Object.entries(history)) {
    cloned[comboId] = makeComboHistoryEntry(
      entry.shown_subject_keys,
      entry.selected_subject_keys,
      entry.last_shown_group_index,
    );
  }
  return cloned;
}

function contextFromState(
  state: T05State,
  groupIndex: number,
): BlindSamplerContext {
  return {
    mode: state.mode,
    targetRunDir: state.targetRunDir,
    shownImageKeys: [...state.shownImageKeys],
    shownStyleKeys: [...state.shownStyleKeys],
    shownSubjectKeys: [...state.shownSubjectKeys],
    lastSubjectKey: state.lastSubjectKey,
    modelAppearances: { ...state.modelAppearances },
    groupIndex,
    comboHistory: cloneHistory(state.comboHistory),
  };
}

function recordDrawnGroup(
  state: T05State,
  drawn: Extract<BlindDrawSelection, { exhausted: false }>,
  options: { selectedSlotIndexes?: number[]; skipped?: boolean } = {},
): void {
  const group = drawn.group;
  const selectedSlotIndexes = new Set(options.selectedSlotIndexes ?? []);
  const skipped = options.skipped === true;
  state.shownSubjectKeys.push(group.subject_key);
  state.lastSubjectKey = group.subject_key;

  for (const item of group.candidates) {
    const candidate = item.candidate;
    const stableKey = stableKeyOf(candidate);
    if (!state.shownImageKeys.includes(stableKey)) {
      state.shownImageKeys.push(stableKey);
    }
    if (!state.shownStyleKeys.includes(candidate.style_key)) {
      state.shownStyleKeys.push(candidate.style_key);
    }
    state.modelAppearances[candidate.run_dir] =
      (state.modelAppearances[candidate.run_dir] ?? 0) + 1;

    const comboId = makeComboId(candidate.run_dir, candidate.style_key);
    const entry =
      state.comboHistory[comboId] ??
      makeComboHistoryEntry([], [], group.group_index);
    if (!entry.shown_subject_keys.includes(group.subject_key)) {
      entry.shown_subject_keys.push(group.subject_key);
    }
    if (
      !skipped &&
      selectedSlotIndexes.has(item.slot_index) &&
      !entry.selected_subject_keys.includes(group.subject_key)
    ) {
      entry.selected_subject_keys.push(group.subject_key);
    }
    entry.last_shown_group_index = Math.max(
      entry.last_shown_group_index,
      group.group_index,
    );
    state.comboHistory[comboId] = entry;
  }
}

function selectedSlotForStyle(
  drawn: Extract<BlindDrawSelection, { exhausted: false }>,
  styleKey: string,
): number | null {
  const item = drawn.group.candidates.find(
    (candidate) => candidate.candidate.style_key === styleKey,
  );
  return item ? item.slot_index : null;
}

function slotKindsOf(
  drawn: Extract<BlindDrawSelection, { exhausted: false }>,
): BlindSamplerSlotKind[] {
  return drawn.group.candidates.map(
    (item) => item.slot_kind ?? "new",
  ) as BlindSamplerSlotKind[];
}

function makeSubmission(options: {
  groupIndex: number;
  subjectKey: string;
  comboIds: string[];
  selectedSlotIndexes: number[];
  skipped?: boolean;
}): BlindGroupSubmission {
  return {
    group_index: options.groupIndex,
    subject_key: options.subjectKey,
    candidates: options.comboIds.map((comboId, slotIndex) => ({
      slot_index: slotIndex,
      combo_id: comboId,
      stable_id: {
        run_dir: "run-a",
        y_index: slotIndex,
        x_index: 0,
        batch_index: 0,
        cache_key: `cache-${options.groupIndex}-${slotIndex}`,
      },
    })),
    selected_slot_indexes: [...options.selectedSlotIndexes],
    ...(options.skipped !== undefined ? { skipped: options.skipped } : {}),
  };
}

function makeBlindGroup(options: {
  groupIndex: number;
  subjectKey: string;
  candidates: BlindRawCellCandidate[];
}): BlindGroup {
  return {
    group_index: options.groupIndex,
    subject_key: options.subjectKey,
    candidates: options.candidates.map((candidate, slotIndex) => ({
      slot_index: slotIndex,
      slot_id: `slot-${options.groupIndex}-${slotIndex}`,
      subject_key: options.subjectKey,
      combo_id: makeComboId(candidate.run_dir, candidate.style_key),
      stable_id: {
        run_dir: candidate.run_dir,
        y_index: candidate.y_index,
        x_index: candidate.x_index,
        batch_index: candidate.batch_index,
        cache_key: candidate.display_webp?.cache_key ?? "cache",
      },
      image: {
        display_url: "https://cdn.example/display.webp",
        thumb_url: null,
        width: 512,
        height: 768,
        blurhash: null,
        is_private: false,
      },
    })),
  };
}

const SUBJECTS_ABCD = ["desc:a", "desc:b", "desc:c", "desc:d"] as const;

function makeFourSubjectPool(options: {
  subjects?: readonly string[];
  styleCount?: number;
  imagesPerStyle?: number;
  styleCollection?: string;
  runDir?: string;
} = {}): BlindRawCellCandidate[] {
  const subjects = options.subjects ?? SUBJECTS_ABCD;
  const styleCount = options.styleCount ?? 8;
  const imagesPerStyle = options.imagesPerStyle ?? 2;
  const styleCollection = options.styleCollection ?? "s";
  const runDir = options.runDir ?? "run-a";
  return subjects.flatMap((subjectKey) =>
    makeSubjectPool({
      runDir,
      subjectKey,
      styleCollection,
      styleCount,
      imagesPerStyle,
    }),
  );
}

test("T05 前 5 组（groupIndex 0..4）全部为 new 槽位，即使已有可复选组合", () => {
  const pool = makeFourSubjectPool();
  const state = createState({
    shownSubjectKeys: ["desc:a", "desc:b"],
    shownStyleKeys: ["s:0", "s:1"],
    lastSubjectKey: "desc:b",
    modelAppearances: { "run-a": 8 },
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:seed-a"],
        ["desc:seed-a"],
        0,
      ),
      [makeComboId("run-a", "s:1")]: makeComboHistoryEntry(
        ["desc:seed-b"],
        ["desc:seed-b"],
        1,
      ),
    },
  });

  for (let groupIndex = 0; groupIndex < BLIND_RECHECK_START_GROUP_INDEX; groupIndex += 1) {
    const drawn = drawNextBlindGroup(
      pool,
      contextFromState(state, groupIndex),
      makeLcg(100 + groupIndex),
    );
    assert.equal(drawn.exhausted, false, `groupIndex=${groupIndex} 应可抽题`);
    if (drawn.exhausted) return;
    assert.equal(drawn.group.group_index, groupIndex);
    assert.equal(drawn.group.candidates.length, 4);
    assert.deepEqual(
      slotKindsOf(drawn),
      ["new", "new", "new", "new"],
      `groupIndex=${groupIndex} 前 5 组不得出现 recheck`,
    );
    assert.equal(
      new Set(
        drawn.group.candidates.map((item) => item.candidate.style_key),
      ).size,
      4,
    );
  }
});

test("T05 第 6 组起最多安排 2 个 recheck，复选不足时用新候选补齐", () => {
  const pool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:target",
    styleCollection: "s",
    styleCount: 8,
    imagesPerStyle: 2,
  });
  const baseState = createState({
    shownSubjectKeys: ["desc:target"],
    lastSubjectKey: "desc:target",
    shownStyleKeys: ["s:0", "s:1", "s:2"],
  });

  const singleRecheckState: T05State = {
    ...baseState,
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:seed"],
        ["desc:seed"],
        0,
      ),
    },
  };
  const oneRecheck = drawNextBlindGroup(
    pool,
    contextFromState(singleRecheckState, BLIND_RECHECK_START_GROUP_INDEX),
    makeLcg(11),
  );
  assert.equal(oneRecheck.exhausted, false);
  if (oneRecheck.exhausted) return;
  const oneRecheckCandidates = oneRecheck.group.candidates;
  assert.equal(oneRecheckCandidates.length, 4);
  const singleRecheckSlots = oneRecheckCandidates.filter(
    (item) => item.slot_kind === "recheck",
  );
  assert.equal(singleRecheckSlots.length, 1);
  assert.equal(singleRecheckSlots[0]?.candidate.style_key, "s:0");
  assert.equal(
    oneRecheckCandidates.filter((item) => item.slot_kind === "new").length,
    3,
    "复选不足 2 个时由新候选补齐至 4 张",
  );

  const threeRecheckState: T05State = {
    ...baseState,
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:seed"],
        ["desc:seed"],
        0,
      ),
      [makeComboId("run-a", "s:1")]: makeComboHistoryEntry(
        ["desc:seed"],
        ["desc:seed"],
        1,
      ),
      [makeComboId("run-a", "s:2")]: makeComboHistoryEntry(
        ["desc:seed"],
        ["desc:seed"],
        2,
      ),
    },
  };
  const capped = drawNextBlindGroup(
    pool,
    contextFromState(threeRecheckState, BLIND_RECHECK_START_GROUP_INDEX),
    makeLcg(12),
  );
  assert.equal(capped.exhausted, false);
  if (capped.exhausted) return;
  const cappedRechecks = capped.group.candidates.filter(
    (item) => item.slot_kind === "recheck",
  );
  assert.equal(cappedRechecks.length, BLIND_RECHECK_TARGET_COUNT);
  assert.equal(
    capped.group.candidates.length - cappedRechecks.length,
    2,
    "剩余空位由新候选补齐",
  );
  assert.equal(
    new Set(cappedRechecks.map((item) => item.candidate.style_key)).size,
    2,
  );
});

test("T05 跳过整组不产生复选资格；回退取消唯一选中后自动移出复选池", () => {
  const skippedHistory = deriveComboHistoryFromSubmissions([
    makeSubmission({
      groupIndex: 0,
      subjectKey: "desc:seed",
      comboIds: [makeComboId("run-a", "s:0")],
      selectedSlotIndexes: [0],
      skipped: true,
    }),
  ]);
  assert.deepEqual(
    skippedHistory[makeComboId("run-a", "s:0")]?.selected_subject_keys,
    [],
  );
  assert.deepEqual(
    skippedHistory[makeComboId("run-a", "s:0")]?.shown_subject_keys,
    ["desc:seed"],
  );

  const pool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:target",
    styleCollection: "s",
    styleCount: 8,
    imagesPerStyle: 2,
  });
  const skippedState = createState({
    shownSubjectKeys: ["desc:seed"],
    lastSubjectKey: "desc:seed",
    shownStyleKeys: ["s:0"],
    comboHistory: skippedHistory,
  });
  const afterSkip = drawNextBlindGroup(
    pool,
    contextFromState(skippedState, BLIND_RECHECK_START_GROUP_INDEX),
    makeLcg(13),
  );
  assert.equal(afterSkip.exhausted, false);
  if (afterSkip.exhausted) return;
  assert.equal(
    afterSkip.group.candidates.some((item) => item.slot_kind === "recheck"),
    false,
    "跳过整组展示过的组合不得进入复选池",
  );

  const baseSession = createInitialBlindSession("free", null);
  const group0 = makeBlindGroup({
    groupIndex: 0,
    subjectKey: "desc:seed",
    candidates: [makeCandidate({
      runDir: "run-a",
      styleCollection: "s",
      styleIndex: 0,
      subjectKey: "desc:seed",
    })],
  });
  const selectedSession = recordBlindGroupSubmission(
    baseSession,
    group0,
    [0],
  );
  const cancelledSubmission: BlindGroupSubmission = {
    ...selectedSession.submissions[0]!,
    selected_slot_indexes: [],
  };
  const cancelledSession = recomputeBlindSessionFromSubmissions(
    baseSession,
    [cancelledSubmission],
  );
  const cancelledRequest = buildBlindDrawRequest(cancelledSession, 5);
  assert.deepEqual(
    cancelledRequest.combo_history?.[makeComboId("run-a", "s:0")]
      ?.selected_subject_keys,
    [],
    "回退取消唯一选中后历史派生应清空选中题材",
  );
  const cancelledState = createState({
    shownImageKeys: [...cancelledSession.shown_image_keys],
    shownStyleKeys: [...cancelledSession.shown_style_keys],
    shownSubjectKeys: [...cancelledSession.shown_subject_keys],
    lastSubjectKey: cancelledSession.last_subject_key,
    modelAppearances: { ...cancelledSession.model_appearances },
    comboHistory: cancelledRequest.combo_history ?? {},
  });
  const afterCancel = drawNextBlindGroup(
    pool,
    contextFromState(cancelledState, BLIND_RECHECK_START_GROUP_INDEX),
    makeLcg(14),
  );
  assert.equal(afterCancel.exhausted, false);
  if (afterCancel.exhausted) return;
  assert.equal(
    afterCancel.group.candidates.some((item) => item.slot_kind === "recheck"),
    false,
    "取消唯一选中后该组合应自动失去复选资格",
  );
});

test("T05 复选只换用该组合本局未展示过的题材（含未选中与跳过展示）", () => {
  const twoSubjectPool = makeFourSubjectPool({
    subjects: ["desc:a", "desc:b"],
    styleCount: 6,
    imagesPerStyle: 2,
  });

  const shownUnselectedState = createState({
    shownSubjectKeys: ["desc:a", "desc:b"],
    shownStyleKeys: ["s:0"],
    lastSubjectKey: "desc:b",
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:a", "desc:b"],
        ["desc:a"],
        0,
      ),
    },
  });
  for (const groupIndex of [5, 6]) {
    const drawn = drawNextBlindGroup(
      twoSubjectPool,
      contextFromState(shownUnselectedState, groupIndex),
      makeLcg(21 + groupIndex),
    );
    assert.equal(drawn.exhausted, false);
    if (drawn.exhausted) return;
    assert.equal(
      drawn.group.candidates.some(
        (item) =>
          item.slot_kind === "recheck" &&
          item.candidate.style_key === "s:0",
      ),
      false,
      "有效提交过但未选中的题材不得作为复选题材",
    );
  }

  const skippedSubjectHistory = deriveComboHistoryFromSubmissions([
    makeSubmission({
      groupIndex: 0,
      subjectKey: "desc:a",
      comboIds: [makeComboId("run-a", "s:0")],
      selectedSlotIndexes: [0],
    }),
    makeSubmission({
      groupIndex: 1,
      subjectKey: "desc:b",
      comboIds: [makeComboId("run-a", "s:0")],
      selectedSlotIndexes: [],
      skipped: true,
    }),
  ]);
  assert.deepEqual(
    skippedSubjectHistory[makeComboId("run-a", "s:0")]
      ?.shown_subject_keys,
    ["desc:a", "desc:b"],
  );
  const skippedState = createState({
    shownSubjectKeys: ["desc:a", "desc:b"],
    shownStyleKeys: ["s:0"],
    lastSubjectKey: "desc:b",
    comboHistory: skippedSubjectHistory,
  });
  const skippedDraw = drawNextBlindGroup(
    twoSubjectPool,
    contextFromState(skippedState, 5),
    makeLcg(29),
  );
  assert.equal(skippedDraw.exhausted, false);
  if (skippedDraw.exhausted) return;
  assert.equal(
    skippedDraw.group.candidates.some(
      (item) =>
        item.slot_kind === "recheck" && item.candidate.style_key === "s:0",
    ),
    false,
    "跳过整组展示过的题材不得作为复选题材",
  );

  const threeSubjectPool = makeFourSubjectPool({
    subjects: ["desc:a", "desc:b", "desc:c"],
    styleCount: 6,
    imagesPerStyle: 2,
  });
  const unseenState = createState({
    shownSubjectKeys: ["desc:a", "desc:b"],
    shownStyleKeys: ["s:0"],
    lastSubjectKey: "desc:b",
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:a", "desc:b"],
        ["desc:a"],
        0,
      ),
    },
  });
  const unseenDraw = drawNextBlindGroup(
    threeSubjectPool,
    contextFromState(unseenState, 5),
    makeLcg(31),
  );
  assert.equal(unseenDraw.exhausted, false);
  if (unseenDraw.exhausted) return;
  assert.equal(
    unseenDraw.group.subject_key,
    "desc:c",
    "应优先在含合格复选候选的未展示题材中出题",
  );
  const unseenRecheck = unseenDraw.group.candidates.find(
    (item) => item.slot_kind === "recheck",
  );
  assert.ok(unseenRecheck);
  assert.equal(unseenRecheck?.candidate.style_key, "s:0");
  assert.equal(unseenRecheck?.candidate.subject_key, "desc:c");
});

test("T05 同一组合一局内最多在 3 个不同题材展示，且 hasDrawable 保持一致", () => {
  const pool = makeFourSubjectPool({
    subjects: ["desc:a", "desc:b", "desc:c", "desc:d"],
    styleCount: 6,
    imagesPerStyle: 2,
  });
  const state = createState({
    shownSubjectKeys: ["desc:a", "desc:b"],
    shownStyleKeys: ["s:0"],
    lastSubjectKey: "desc:b",
    modelAppearances: { "run-a": 8 },
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:a", "desc:b"],
        ["desc:a", "desc:b"],
        0,
      ),
    },
  });

  const thirdSubjectDraw = drawNextBlindGroup(
    pool,
    contextFromState(state, 5),
    makeLcg(41),
  );
  assert.equal(thirdSubjectDraw.exhausted, false);
  if (thirdSubjectDraw.exhausted) return;
  const thirdSubject = thirdSubjectDraw.group.subject_key;
  assert.ok(
    thirdSubject === "desc:c" || thirdSubject === "desc:d",
    "第三题材应从尚未展示过的题材中选",
  );
  const fourthSubject = thirdSubject === "desc:c" ? "desc:d" : "desc:c";
  const thirdRecheckSlot =
    selectedSlotForStyle(thirdSubjectDraw, "s:0");
  assert.notEqual(thirdRecheckSlot, null);
  assert.equal(
    thirdSubjectDraw.group.candidates.find(
      (item) => item.candidate.style_key === "s:0",
    )?.slot_kind,
    "recheck",
  );
  recordDrawnGroup(state, thirdSubjectDraw, {
    selectedSlotIndexes: thirdRecheckSlot !== null ? [thirdRecheckSlot] : [],
  });

  const fourthSubjectDraw = drawNextBlindGroup(
    pool,
    contextFromState(state, 6),
    makeLcg(42),
  );
  assert.equal(fourthSubjectDraw.exhausted, false);
  if (fourthSubjectDraw.exhausted) return;
  assert.equal(
    fourthSubjectDraw.group.subject_key,
    fourthSubject,
    "第四题材应轮到另一个尚未展示过的题材",
  );
  assert.equal(
    fourthSubjectDraw.group.candidates.some(
      (item) => item.candidate.style_key === "s:0",
    ),
    false,
    "组合已展示 3 个题材后，第 4 个题材不得再出现",
  );
  assert.equal(
    fourthSubjectDraw.group.candidates.some(
      (item) => item.slot_kind === "recheck" && item.candidate.style_key === "s:0",
    ),
    false,
  );

  const historyAtCap = cloneHistory(state.comboHistory);
  assert.equal(
    historyAtCap[makeComboId("run-a", "s:0")]?.shown_subject_keys.length,
    BLIND_MAX_SUBJECTS_PER_COMBO,
  );
  const explicitCapHistory = {
    [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
      ["desc:a", "desc:b", "desc:c"],
      ["desc:a", "desc:b", "desc:c"],
      6,
    ),
  };

  const onlyFourthSubjectPool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:d",
    styleCollection: "s",
    styleCount: 6,
    imagesPerStyle: 2,
  });
  const cappedState = createState({
    shownStyleKeys: ["s:0"],
    lastSubjectKey: "desc:c",
    comboHistory: explicitCapHistory,
  });
  const cappedDraw = drawNextBlindGroup(
    onlyFourthSubjectPool,
    contextFromState(cappedState, 7),
    makeLcg(43),
  );
  assert.equal(cappedDraw.exhausted, false);
  if (cappedDraw.exhausted) return;
  assert.equal(
    cappedDraw.group.candidates.some(
      (item) => item.candidate.style_key === "s:0",
    ),
    false,
  );

  const threeOtherStylesPool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:d",
    styleCollection: "limit",
    styleCount: 3,
    imagesPerStyle: 2,
  });
  const blockedPool = [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:d",
      styleCollection: "s",
      styleCount: 1,
      imagesPerStyle: 2,
    }),
    ...threeOtherStylesPool,
  ];
  assert.equal(
    hasDrawableBlindGroup(blockedPool, {
      mode: "free",
      comboHistory: explicitCapHistory,
    }),
    false,
    "第 4 个题材仅剩被 3 题材上限过滤掉的组合与 3 个其他画师串时不可抽",
  );
  assert.equal(
    drawNextBlindGroup(
      blockedPool,
      {
        mode: "free",
        comboHistory: explicitCapHistory,
        shownStyleKeys: ["s:0"],
      },
      makeLcg(44),
    ).exhausted,
    true,
  );

  const twoSubjectPool = makeFourSubjectPool({
    subjects: ["desc:a", "desc:b"],
    styleCount: 4,
    imagesPerStyle: 2,
  });
  const twoSubjectState = createState({
    shownSubjectKeys: ["desc:a", "desc:b"],
    shownStyleKeys: ["s:0", "s:1", "s:2", "s:3"],
    lastSubjectKey: "desc:b",
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:a", "desc:b"],
        ["desc:a", "desc:b"],
        0,
      ),
    },
  });
  assert.equal(
    hasDrawableBlindGroup(twoSubjectPool, {
      mode: "free",
      comboHistory: twoSubjectState.comboHistory,
      shownStyleKeys: twoSubjectState.shownStyleKeys,
    }),
    true,
    "仅 2 个题材可用时组合停在 2 个题材，不应被 3 题材上限误伤",
  );
  const twoSubjectDraw = drawNextBlindGroup(
    twoSubjectPool,
    contextFromState(twoSubjectState, 5),
    makeLcg(45),
  );
  assert.equal(twoSubjectDraw.exhausted, false);
  if (twoSubjectDraw.exhausted) return;
  assert.ok(
    twoSubjectDraw.group.subject_key === "desc:a" ||
      twoSubjectDraw.group.subject_key === "desc:b",
  );
  assert.equal(twoSubjectDraw.group.candidates.length, 4);
});

test("T05 复选优先验证更不充分的组合，并遵守同题材冷却期", () => {
  const pool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:target",
    styleCollection: "s",
    styleCount: 8,
    imagesPerStyle: 2,
  });
  const priorityState = createState({
    shownSubjectKeys: ["desc:target"],
    lastSubjectKey: "desc:target",
    shownStyleKeys: ["s:0", "s:1", "s:2", "s:3"],
    modelAppearances: { "run-a": 8 },
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:x1", "desc:x2"],
        ["desc:x1", "desc:x2"],
        0,
      ),
      [makeComboId("run-a", "s:1")]: makeComboHistoryEntry(
        ["desc:x1"],
        ["desc:x1"],
        0,
      ),
      [makeComboId("run-a", "s:2")]: makeComboHistoryEntry(
        ["desc:x1"],
        ["desc:x1"],
        1,
      ),
      [makeComboId("run-a", "s:3")]: makeComboHistoryEntry(
        ["desc:x1"],
        ["desc:x1"],
        2,
      ),
    },
  });
  const priorityDraw = drawNextBlindGroup(
    pool,
    contextFromState(priorityState, BLIND_RECHECK_START_GROUP_INDEX),
    makeLcg(51),
  );
  assert.equal(priorityDraw.exhausted, false);
  if (priorityDraw.exhausted) return;
  const priorityRecheckStyles = priorityDraw.group.candidates
    .filter((item) => item.slot_kind === "recheck")
    .map((item) => item.candidate.style_key)
    .sort();
  assert.deepEqual(
    priorityRecheckStyles,
    ["s:1", "s:2"],
    "应先选已展示 1 题材的组合，再按 last_shown_group_index 升序",
  );

  const cooldownState = createState({
    shownSubjectKeys: ["desc:seed"],
    lastSubjectKey: "desc:seed",
    shownStyleKeys: ["s:0"],
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:seed"],
        ["desc:seed"],
        3,
      ),
    },
  });
  for (const groupIndex of [4, 5]) {
    const coolingDraw = drawNextBlindGroup(
      pool,
      contextFromState(cooldownState, groupIndex),
      makeLcg(52 + groupIndex),
    );
    assert.equal(coolingDraw.exhausted, false);
    if (coolingDraw.exhausted) return;
    assert.equal(
      coolingDraw.group.candidates.some(
        (item) => item.slot_kind === "recheck",
      ),
      false,
      `上次在第 3 组展示，groupIndex=${groupIndex} 仍在冷却期，新候选足够时不得提前复选`,
    );
    assert.equal(
      coolingDraw.group.candidates.some(
        (item) =>
          item.slot_kind === "recheck" &&
          item.candidate.style_key === "s:0",
      ),
      false,
    );
  }
  const readyDraw = drawNextBlindGroup(
    pool,
    contextFromState(cooldownState, 6),
    makeLcg(58),
  );
  assert.equal(readyDraw.exhausted, false);
  if (readyDraw.exhausted) return;
  const readyRecheck = readyDraw.group.candidates.find(
    (item) => item.slot_kind === "recheck",
  );
  assert.ok(readyRecheck, "上次在第 3 组，groupIndex=6 起解禁复选");
  assert.equal(readyRecheck?.candidate.style_key, "s:0");

  const tinyPool = makeSubjectPool({
    runDir: "run-a",
    subjectKey: "desc:target",
    styleCollection: "s",
    styleCount: 4,
    imagesPerStyle: 1,
  });
  const fallbackState = createState({
    shownSubjectKeys: ["desc:seed"],
    lastSubjectKey: "desc:seed",
    shownStyleKeys: ["s:0", "s:1", "s:2", "s:3"],
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:seed"],
        ["desc:seed"],
        4,
      ),
      [makeComboId("run-a", "s:1")]: makeComboHistoryEntry(
        ["desc:seed"],
        [],
        4,
      ),
      [makeComboId("run-a", "s:2")]: makeComboHistoryEntry(
        ["desc:seed"],
        [],
        4,
      ),
      [makeComboId("run-a", "s:3")]: makeComboHistoryEntry(
        ["desc:seed"],
        [],
        4,
      ),
    },
  });
  const fallbackDraw = drawNextBlindGroup(
    tinyPool,
    contextFromState(fallbackState, 5),
    makeLcg(59),
  );
  assert.equal(fallbackDraw.exhausted, false);
  if (fallbackDraw.exhausted) return;
  assert.equal(fallbackDraw.group.candidates.length, 4);
  assert.ok(
    fallbackDraw.group.candidates.some(
      (item) =>
        item.slot_kind === "recheck" &&
        item.candidate.style_key === "s:0",
    ),
    "新候选无法凑满 4 张时才兜底使用冷却期内复选候选",
  );
});

test("T05 自由探索仅在组合被 2 个不同题材选中后触发跨模型探索", () => {
  const pool = [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:target",
      styleCollection: "s",
      styleCount: 8,
      imagesPerStyle: 2,
    }),
    ...makeSubjectPool({
      runDir: "run-b",
      subjectKey: "desc:target",
      styleCollection: "s",
      styleCount: 8,
      imagesPerStyle: 2,
    }),
    ...makeSubjectPool({
      runDir: "run-c",
      subjectKey: "desc:target",
      styleCollection: "s",
      styleCount: 8,
      imagesPerStyle: 2,
    }),
    ...makeSubjectPool({
      runDir: "run-d",
      subjectKey: "desc:target",
      styleCollection: "s",
      styleCount: 8,
      imagesPerStyle: 2,
    }),
  ];

  const oneSubjectState = createState({
    shownSubjectKeys: ["desc:target"],
    lastSubjectKey: "desc:target",
    shownStyleKeys: ["s:0"],
    modelAppearances: { "run-a": 10, "run-b": 0, "run-c": 2, "run-d": 2 },
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:seed-a"],
        ["desc:seed-a"],
        1,
      ),
    },
  });
  const oneSubjectDraw = drawNextBlindGroup(
    pool,
    contextFromState(oneSubjectState, 2),
    makeLcg(61),
  );
  assert.equal(oneSubjectDraw.exhausted, false);
  if (oneSubjectDraw.exhausted) return;
  assert.equal(
    oneSubjectDraw.group.candidates.some(
      (item) => item.slot_kind === "cross_model",
    ),
    false,
    "仅在 1 个题材被选中的组合不得触发跨模型探索",
  );

  const twoSubjectState = createState({
    shownSubjectKeys: ["desc:target"],
    lastSubjectKey: "desc:target",
    shownStyleKeys: ["s:0"],
    modelAppearances: { "run-a": 10, "run-b": 0, "run-c": 2, "run-d": 2 },
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:seed-a", "desc:seed-b"],
        ["desc:seed-a", "desc:seed-b"],
        1,
      ),
    },
  });
  const twoSubjectDraw = drawNextBlindGroup(
    pool,
    contextFromState(twoSubjectState, 2),
    makeLcg(62),
  );
  assert.equal(twoSubjectDraw.exhausted, false);
  if (twoSubjectDraw.exhausted) return;
  const crossSlots = twoSubjectDraw.group.candidates.filter(
    (item) => item.slot_kind === "cross_model",
  );
  assert.equal(crossSlots.length, 1);
  assert.equal(crossSlots[0]?.candidate.style_key, "s:0");
  assert.equal(
    crossSlots[0]?.candidate.run_dir,
    "run-b",
    "目标模型应按出场次数最少优先选择 run-b，而非本局已出现过的组合模型 run-a",
  );
  assert.equal(twoSubjectDraw.group.candidates.length, 4);
  assert.equal(
    new Set(
      twoSubjectDraw.group.candidates.map((item) => item.candidate.style_key),
    ).size,
    4,
  );

  const balancedOtherState: T05State = {
    ...twoSubjectState,
    modelAppearances: { "run-a": 10, "run-b": 5, "run-c": 0, "run-d": 5 },
  };
  const balancedOther = drawNextBlindGroup(
    pool,
    contextFromState(balancedOtherState, 2),
    makeLcg(63),
  );
  assert.equal(balancedOther.exhausted, false);
  if (balancedOther.exhausted) return;
  const balancedCross = balancedOther.group.candidates.find(
    (item) => item.slot_kind === "cross_model",
  );
  assert.equal(balancedCross?.candidate.run_dir, "run-c");

  const runBStyleZeroImages = pool
    .filter(
      (candidate) =>
        candidate.run_dir === "run-b" &&
        candidate.subject_key === "desc:target" &&
        candidate.style_key === "s:0",
    )
    .map(stableKeyOf);
  assert.ok(runBStyleZeroImages.length > 0);
  const shownRunBImageState: T05State = {
    ...twoSubjectState,
    modelAppearances: { "run-a": 10, "run-b": 0, "run-c": 2, "run-d": 2 },
    shownImageKeys: runBStyleZeroImages,
  };
  const withoutShownImage = drawNextBlindGroup(
    pool,
    contextFromState(shownRunBImageState, 2),
    makeLcg(64),
  );
  assert.equal(withoutShownImage.exhausted, false);
  if (withoutShownImage.exhausted) return;
  const withoutShownImageCross = withoutShownImage.group.candidates.find(
    (item) => item.slot_kind === "cross_model",
  );
  assert.ok(withoutShownImageCross);
  assert.notEqual(
    withoutShownImageCross?.candidate.run_dir,
    "run-b",
    "当前题材该组合无未展示图片时不得作为目标模型",
  );

  const alreadySeenComboState: T05State = {
    ...twoSubjectState,
    modelAppearances: { "run-a": 10, "run-b": 0, "run-c": 2, "run-d": 2 },
    comboHistory: {
      ...twoSubjectState.comboHistory,
      [makeComboId("run-b", "s:0")]: makeComboHistoryEntry(
        ["desc:seed-skip"],
        [],
        1,
      ),
    },
  };
  const alreadySeenComboDraw = drawNextBlindGroup(
    pool,
    contextFromState(alreadySeenComboState, 2),
    makeLcg(66),
  );
  assert.equal(alreadySeenComboDraw.exhausted, false);
  if (alreadySeenComboDraw.exhausted) return;
  const alreadySeenComboCross = alreadySeenComboDraw.group.candidates.find(
    (item) => item.slot_kind === "cross_model",
  );
  assert.ok(alreadySeenComboCross);
  assert.notEqual(
    alreadySeenComboCross?.candidate.run_dir,
    "run-b",
    "本局已出现过（含跳过整组）的组合不得作为跨模型探索目标",
  );

  const multiQualifiedState: T05State = {
    ...twoSubjectState,
    shownStyleKeys: ["s:0", "s:1"],
    comboHistory: {
      ...twoSubjectState.comboHistory,
      [makeComboId("run-a", "s:1")]: makeComboHistoryEntry(
        ["desc:seed-a", "desc:seed-b"],
        ["desc:seed-a", "desc:seed-b"],
        1,
      ),
    },
  };
  const multiQualified = drawNextBlindGroup(
    pool,
    contextFromState(multiQualifiedState, 2),
    makeLcg(65),
  );
  assert.equal(multiQualified.exhausted, false);
  if (multiQualified.exhausted) return;
  assert.equal(
    multiQualified.group.candidates.filter(
      (item) => item.slot_kind === "cross_model",
    ).length,
    1,
    "即便多个画师串都具备跨模型资格，每组最多 1 个 cross_model 槽位",
  );
});

test("T05 不同模型下同一画师串的偏好、复选与排名完全独立", () => {
  const comboA = makeComboId("run-a", "s:0");
  const comboB = makeComboId("run-b", "s:0");
  const submissions: BlindGroupSubmission[] = [
    makeSubmission({
      groupIndex: 0,
      subjectKey: "desc:a",
      comboIds: [comboA, comboB],
      selectedSlotIndexes: [0],
    }),
    makeSubmission({
      groupIndex: 1,
      subjectKey: "desc:b",
      comboIds: [comboA, comboB],
      selectedSlotIndexes: [1],
    }),
    makeSubmission({
      groupIndex: 2,
      subjectKey: "desc:c",
      comboIds: [comboA, comboB],
      selectedSlotIndexes: [0],
    }),
  ];
  const history = deriveComboHistoryFromSubmissions(submissions);
  assert.deepEqual(history[comboA], {
    shown_subject_keys: ["desc:a", "desc:b", "desc:c"],
    selected_subject_keys: ["desc:a", "desc:c"],
    last_shown_group_index: 2,
  });
  assert.deepEqual(history[comboB], {
    shown_subject_keys: ["desc:a", "desc:b", "desc:c"],
    selected_subject_keys: ["desc:b"],
    last_shown_group_index: 2,
  });

  const ranked = aggregateBlindResults(submissions);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0]?.combo_id, comboA);
  assert.equal(ranked[0]?.selected_subject_count, 2);
  assert.deepEqual(ranked[0]?.selected_subject_keys, ["desc:a", "desc:c"]);
  assert.equal(ranked[0]?.selected_count, 2);
  assert.equal(ranked[0]?.shown_count, 3);
  assert.equal(ranked[1]?.combo_id, comboB);
  assert.equal(ranked[1]?.selected_subject_count, 1);
  assert.deepEqual(ranked[1]?.selected_subject_keys, ["desc:b"]);
  assert.equal(ranked[1]?.selected_count, 1);
  assert.equal(ranked[1]?.shown_count, 3);

  const pool = [
    ...makeSubjectPool({
      runDir: "run-a",
      subjectKey: "desc:target",
      styleCollection: "s",
      styleCount: 6,
      imagesPerStyle: 2,
    }),
    ...makeSubjectPool({
      runDir: "run-b",
      subjectKey: "desc:target",
      styleCollection: "s",
      styleCount: 6,
      imagesPerStyle: 2,
    }),
  ];
  const independentRecheckState = createState({
    shownSubjectKeys: ["desc:target"],
    lastSubjectKey: "desc:target",
    shownStyleKeys: ["s:0"],
    comboHistory: {
      [makeComboId("run-a", "s:0")]: makeComboHistoryEntry(
        ["desc:x1", "desc:x2"],
        ["desc:x1", "desc:x2"],
        0,
      ),
      [makeComboId("run-b", "s:0")]: makeComboHistoryEntry(
        ["desc:x1"],
        ["desc:x1"],
        0,
      ),
    },
  });
  const recheckDraw = drawNextBlindGroup(
    pool,
    contextFromState(independentRecheckState, 5),
    makeLcg(71),
  );
  assert.equal(recheckDraw.exhausted, false);
  if (recheckDraw.exhausted) return;
  const rechecks = recheckDraw.group.candidates.filter(
    (item) => item.slot_kind === "recheck",
  );
  assert.equal(rechecks.length, 1);
  assert.equal(
    makeComboId(
      rechecks[0]!.candidate.run_dir,
      rechecks[0]!.candidate.style_key,
    ),
    makeComboId("run-b", "s:0"),
    "run-b 只展示了 1 个题材，应优先于已展示 2 题材的 run-a 复选",
  );
});

test("T05 指定单模型模式绝不触发跨模型探索且候选严格属于目标模型", () => {
  const pool = [
    ...makeSubjectPool({
      runDir: "run-target",
      subjectKey: "desc:target",
      styleCollection: "s",
      styleCount: 8,
      imagesPerStyle: 2,
    }),
    ...makeSubjectPool({
      runDir: "run-other",
      subjectKey: "desc:target",
      styleCollection: "s",
      styleCount: 8,
      imagesPerStyle: 2,
    }),
  ];
  const comboHistory = {
    [makeComboId("run-target", "s:0")]: makeComboHistoryEntry(
      ["desc:seed-a", "desc:seed-b"],
      ["desc:seed-a", "desc:seed-b"],
      0,
    ),
  };
  const state = createState({
    shownSubjectKeys: ["desc:target"],
    lastSubjectKey: "desc:target",
    shownStyleKeys: ["s:0"],
    comboHistory,
  });

  const freeDraw = drawNextBlindGroup(
    pool,
    { ...contextFromState(state, 2), mode: "free" },
    makeLcg(81),
  );
  assert.equal(freeDraw.exhausted, false);
  if (freeDraw.exhausted) return;
  const freeCross = freeDraw.group.candidates.find(
    (item) => item.slot_kind === "cross_model",
  );
  assert.equal(
    freeCross?.candidate.run_dir,
    "run-other",
    "自由探索下同一画师串应有机会探索另一模型",
  );

  for (const groupIndex of [2, BLIND_RECHECK_START_GROUP_INDEX]) {
    const modelDraw = drawNextBlindGroup(
      pool,
      {
        ...contextFromState(state, groupIndex),
        mode: "model",
        targetRunDir: "run-target",
      },
      makeLcg(82 + groupIndex),
    );
    assert.equal(modelDraw.exhausted, false);
    if (modelDraw.exhausted) return;
    assert.equal(
      modelDraw.group.candidates.some(
        (item) => item.slot_kind === "cross_model",
      ),
      false,
      "指定单模型模式绝不触发跨模型探索",
    );
    for (const item of modelDraw.group.candidates) {
      assert.equal(item.candidate.run_dir, "run-target");
    }
  }
});

test("T05 请求派生与构建：combo_history 实时反映提交与回退改选", () => {
  const combo0 = makeComboId("run-a", "s:0");
  const combo1 = makeComboId("run-a", "s:1");
  const history = deriveComboHistoryFromSubmissions([
    makeSubmission({
      groupIndex: 0,
      subjectKey: "desc:a",
      comboIds: [combo0, combo1],
      selectedSlotIndexes: [0],
    }),
    makeSubmission({
      groupIndex: 1,
      subjectKey: "desc:b",
      comboIds: [combo0, combo1],
      selectedSlotIndexes: [0, 1],
      skipped: true,
    }),
    makeSubmission({
      groupIndex: 2,
      subjectKey: "desc:a",
      comboIds: [combo0],
      selectedSlotIndexes: [0],
    }),
    makeSubmission({
      groupIndex: 0,
      subjectKey: "desc:c",
      comboIds: [combo0],
      selectedSlotIndexes: [0],
      skipped: true,
    }),
  ]);
  assert.deepEqual(history[combo0], {
    shown_subject_keys: ["desc:a", "desc:b", "desc:c"],
    selected_subject_keys: ["desc:a"],
    last_shown_group_index: 2,
  });
  assert.deepEqual(history[combo1], {
    shown_subject_keys: ["desc:a", "desc:b"],
    selected_subject_keys: [],
    last_shown_group_index: 1,
  });

  const baseSession = createInitialBlindSession("free", null);
  const s0Candidate = makeCandidate({
    runDir: "run-a",
    styleCollection: "s",
    styleIndex: 0,
    subjectKey: "desc:a",
  });
  const s1Candidate = makeCandidate({
    runDir: "run-a",
    styleCollection: "s",
    styleIndex: 1,
    subjectKey: "desc:b",
  });
  const group0 = makeBlindGroup({
    groupIndex: 0,
    subjectKey: "desc:a",
    candidates: [s0Candidate, s1Candidate],
  });
  const group1 = makeBlindGroup({
    groupIndex: 1,
    subjectKey: "desc:b",
    candidates: [s0Candidate, s1Candidate],
  });
  let session = recordBlindGroupSubmission(baseSession, group0, [0]);
  session = recordBlindGroupSubmission(session, group1, [0]);
  const request = buildBlindDrawRequest(session, 2);
  assert.equal(request.mode, "free");
  assert.equal(request.target_run_dir, null);
  assert.deepEqual(request.shown_image_keys, session.shown_image_keys);
  assert.deepEqual(request.shown_style_keys, session.shown_style_keys);
  assert.deepEqual(request.shown_subject_keys, session.shown_subject_keys);
  assert.equal(request.last_subject_key, "desc:b");
  assert.deepEqual(request.model_appearances, session.model_appearances);
  assert.equal(request.group_index, 2);
  assert.deepEqual(request.combo_history?.[combo0], {
    shown_subject_keys: ["desc:a", "desc:b"],
    selected_subject_keys: ["desc:a", "desc:b"],
    last_shown_group_index: 1,
  });
  assert.deepEqual(request.combo_history?.[combo1], {
    shown_subject_keys: ["desc:a", "desc:b"],
    selected_subject_keys: [],
    last_shown_group_index: 1,
  });
  assert.equal("exclude_nsfw_in_session" in request, false);
  assert.deepEqual(parseBlindDrawRequest(request), request);
  assert.equal(
    buildBlindDrawRequest(session, 3, { excludeNsfwInSession: true })
      .exclude_nsfw_in_session,
    true,
  );
  assert.equal(
    buildBlindDrawRequest(session, 3, { excludeNsfwInSession: false })
      .exclude_nsfw_in_session,
    false,
  );

  const editedLastSubmission: BlindGroupSubmission = {
    ...session.submissions[1]!,
    selected_slot_indexes: [],
  };
  const recomputed = recomputeBlindSessionFromSubmissions(baseSession, [
    session.submissions[0]!,
    editedLastSubmission,
  ]);
  const recomputedRequest = buildBlindDrawRequest(recomputed, 2);
  assert.deepEqual(recomputedRequest.combo_history?.[combo0], {
    shown_subject_keys: ["desc:a", "desc:b"],
    selected_subject_keys: ["desc:a"],
    last_shown_group_index: 1,
  });
});

test("T05 parseBlindDrawRequest 严格校验 combo_history 并拒绝非法结构", () => {
  const validHistory = {
    [makeComboId("run-a", "s:0")]: {
      shown_subject_keys: ["desc:a"],
      selected_subject_keys: ["desc:a"],
      last_shown_group_index: 0,
    },
    [makeComboId("run-b", "s:1")]: {
      shown_subject_keys: [],
      selected_subject_keys: [],
      last_shown_group_index: 5,
    },
  };
  const validPayload = {
    mode: "free",
    combo_history: validHistory,
  };
  assert.deepEqual(parseBlindDrawRequest(validPayload), validPayload);
  assert.deepEqual(
    parseBlindDrawRequest({ mode: "free", combo_history: {} }),
    { mode: "free", combo_history: {} },
  );

  const invalidEntries: unknown[] = [
    null,
    [],
    "none",
    123,
  ];
  for (const comboHistory of invalidEntries) {
    assert.equal(
      parseBlindDrawRequest({ mode: "free", combo_history: comboHistory }),
      null,
      `combo_history=${JSON.stringify(comboHistory)} 应被拒绝`,
    );
  }

  const validEntry = {
    shown_subject_keys: ["desc:a"],
    selected_subject_keys: ["desc:a"],
    last_shown_group_index: 0,
  };
  const invalidKeys = [
    "not-a-combo",
    "run-a::bad-style",
    "run-a::s:0::extra",
    "../run-a::s:0",
    "",
  ];
  for (const key of invalidKeys) {
    assert.equal(
      parseBlindDrawRequest({
        mode: "free",
        combo_history: { [key]: validEntry },
      }),
      null,
      `非法 combo key ${JSON.stringify(key)} 应被拒绝`,
    );
  }

  const invalidValues: unknown[] = [
    null,
    [],
    "entry",
    {},
    { ...validEntry, shown_subject_keys: "desc:a" },
    { ...validEntry, shown_subject_keys: [""] },
    { ...validEntry, shown_subject_keys: ["desc:a", 1] },
    { ...validEntry, shown_subject_keys: ["x".repeat(501)] },
    { ...validEntry, selected_subject_keys: "desc:a" },
    { ...validEntry, selected_subject_keys: [""] },
    { ...validEntry, selected_subject_keys: [null] },
    { ...validEntry, selected_subject_keys: ["x".repeat(501)] },
    { ...validEntry, last_shown_group_index: -1 },
    { ...validEntry, last_shown_group_index: 1.5 },
    { ...validEntry, last_shown_group_index: "0" },
    { ...validEntry, last_shown_group_index: null },
    {
      shown_subject_keys: ["desc:a"],
      selected_subject_keys: ["desc:a"],
    },
  ];
  for (const value of invalidValues) {
    assert.equal(
      parseBlindDrawRequest({
        mode: "free",
        combo_history: { [makeComboId("run-a", "s:0")]: value },
      }),
      null,
      `非法 combo_history 条目 ${JSON.stringify(value)} 应被拒绝`,
    );
  }

  const tooManyEntries: Record<string, unknown> = {};
  for (let index = 0; index <= 10000; index += 1) {
    tooManyEntries[makeComboId("run-a", `s:${index}`)] = validEntry;
  }
  assert.equal(
    parseBlindDrawRequest({
      mode: "free",
      combo_history: tooManyEntries,
    }),
    null,
    "combo_history 条目数超过 10000 应被拒绝",
  );
});
