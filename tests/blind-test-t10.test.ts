import assert from "node:assert/strict";
import test from "node:test";

import {
  isBlindReplaceSlotRequest,
  makeComboId,
  serializeStableImageId,
  type BlindCandidateCard,
  type BlindGroup,
  type BlindRawCellCandidate,
  type BlindSessionState,
} from "../lib/blind-test/types";
import {
  drawNextBlindGroup,
  replaceBlindSlot,
} from "../lib/blind-test/sampler";
import {
  MAX_SINGLE_IMAGE_RETRIES,
  buildRetryImageUrl,
  createGroupSlotLoadStates,
  decideSlotImageError,
  markSlotImageFailed,
  markSlotImageLoaded,
  resetSlotLoadStateForCandidate,
  isGroupCompletelyDisplayed,
  buildPreloadDrawRequest,
  collectGroupImageKeys,
  applyReplacedCandidateToGroup,
  preserveSelectionAfterSlotReplace,
  isReplacementConflictingWithGroup,
  buildReplaceSlotRequest,
  doesGroupConflictWithCandidates,
  decideNextGroupImageFailure,
  MAX_NEXT_GROUP_RETRY_ROUNDS,
  MAX_GROUP_REGROUP_ATTEMPTS,
} from "../lib/blind-test/resilience";
import {
  aggregateBlindResults,
  computeBlindAnonymousSummary,
  createInitialBlindSession,
  recordBlindGroupSubmission,
  summarizeComboPreferences,
} from "../lib/blind-test/session";

const SLOT_SPECS = [
  { runDir: "run-a", styleKey: "col:0", yIndex: 0 },
  { runDir: "run-b", styleKey: "col:1", yIndex: 1 },
  { runDir: "run-a", styleKey: "col:2", yIndex: 2 },
  { runDir: "run-b", styleKey: "col:3", yIndex: 3 },
] as const;

interface SlotSpec {
  runDir: string;
  styleKey: string;
  yIndex: number;
}

function makeCard(
  groupIndex: number,
  slotIndex: number,
  subjectKey: string,
  spec: SlotSpec = SLOT_SPECS[slotIndex]!,
): BlindCandidateCard {
  return {
    slot_index: slotIndex,
    slot_id: `g${groupIndex}-slot-${slotIndex}`,
    subject_key: subjectKey,
    combo_id: makeComboId(spec.runDir, spec.styleKey),
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `blind-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/api/private-object?key=runs%2F${spec.runDir}%2Fdisplay.webp&grant=g${groupIndex}&proof=p${slotIndex}`,
      thumb_url: null,
      width: 600,
      height: 800,
      blurhash: null,
      is_private: true,
    },
  };
}

function makeGroup(
  groupIndex: number,
  subjectKey = `desc:subject-${groupIndex}`,
): BlindGroup {
  return {
    group_index: groupIndex,
    subject_key: subjectKey,
    candidates: SLOT_SPECS.map((spec, slotIndex) =>
      makeCard(groupIndex, slotIndex, subjectKey, spec),
    ),
  };
}

function stableKeyOf(card: BlindCandidateCard): string {
  return serializeStableImageId(card.stable_id);
}

test("单张图加载失败最多自动重试 2 次，第 3 次失败才触发更换候选，且重试 URL 保留私有代理参数", () => {
  assert.equal(MAX_SINGLE_IMAGE_RETRIES, 2);

  const base =
    "/api/private-object?key=runs%2Frun-a%2Fdisplay.webp&grant=g1&proof=p1#frag";
  const retried = buildRetryImageUrl(base, 1);
  const parsedRetried = new URL(retried, "http://example.test");
  assert.equal(parsedRetried.pathname, "/api/private-object");
  assert.equal(
    parsedRetried.searchParams.get("key"),
    "runs/run-a/display.webp",
  );
  assert.equal(parsedRetried.searchParams.get("grant"), "g1");
  assert.equal(parsedRetried.searchParams.get("proof"), "p1");
  assert.equal(parsedRetried.searchParams.get("_bt_retry"), "1");
  assert.equal(parsedRetried.hash, "#frag");

  const absolute = buildRetryImageUrl(
    "https://cdn.example.com/runs/a.webp?key=k&_bt_retry=1&grant=g",
    2,
  );
  const parsedAbsolute = new URL(absolute);
  assert.equal(parsedAbsolute.origin, "https://cdn.example.com");
  assert.equal(parsedAbsolute.pathname, "/runs/a.webp");
  assert.equal(parsedAbsolute.searchParams.get("key"), "k");
  assert.equal(parsedAbsolute.searchParams.get("grant"), "g");
  assert.equal(parsedAbsolute.searchParams.get("_bt_retry"), "2");
  assert.equal(parsedAbsolute.searchParams.getAll("_bt_retry").length, 1);

  assert.equal(buildRetryImageUrl(base, 0), base);
  assert.equal(buildRetryImageUrl(base, -1), base);
  const dataUrl = "data:image/png;base64,AAAA";
  assert.equal(buildRetryImageUrl(dataUrl, 2), dataUrl);
  const blobUrl = "blob:https://example.test/1234";
  assert.equal(buildRetryImageUrl(blobUrl, 2), blobUrl);

  const group = makeGroup(0);
  let states = createGroupSlotLoadStates(group);
  assert.equal(Object.keys(states).length, 4);
  assert.ok(
    Object.values(states).every(
      (state) => state.status === "loading" && state.retry_count === 0,
    ),
  );
  const loadedStates = createGroupSlotLoadStates(group, "loaded");
  assert.ok(
    Object.values(loadedStates).every((state) => state.status === "loaded"),
  );

  const slot0Key = stableKeyOf(group.candidates[0]!);
  const first = decideSlotImageError(states, 0, slot0Key);
  assert.equal(first.action, "retry");
  assert.equal(first.retryAttempt, 1);
  assert.equal(first.nextStates[0]?.status, "retrying");
  assert.equal(first.nextStates[0]?.retry_count, 1);
  assert.equal(states[0]?.retry_count, 0);
  states = first.nextStates;

  const second = decideSlotImageError(states, 0, slot0Key);
  assert.equal(second.action, "retry");
  assert.equal(second.retryAttempt, 2);
  assert.equal(second.nextStates[0]?.status, "retrying");
  assert.equal(second.nextStates[0]?.retry_count, 2);
  states = second.nextStates;

  const third = decideSlotImageError(states, 0, slot0Key);
  assert.equal(third.action, "replace");
  assert.equal(third.nextStates[0]?.status, "replacing");
  assert.equal(third.nextStates[0]?.retry_count, 2);
  states = third.nextStates;

  const stale = decideSlotImageError(
    states,
    0,
    stableKeyOf(makeCard(9, 0, "desc:other")),
  );
  assert.equal(stale.action, "ignore");
  assert.equal(stale.nextStates, states);

  const mismatch = decideSlotImageError(states, 1, "wrong-stable-key");
  assert.equal(mismatch.action, "ignore");
  assert.equal(mismatch.nextStates, states);

  const retryThenLoad = decideSlotImageError(
    createGroupSlotLoadStates(group),
    1,
    stableKeyOf(group.candidates[1]!),
  );
  assert.equal(retryThenLoad.action, "retry");
  const loadedAfterRetry = markSlotImageLoaded(
    retryThenLoad.nextStates,
    1,
    stableKeyOf(group.candidates[1]!),
  );
  assert.equal(loadedAfterRetry[1]?.status, "loaded");
  const lateError = decideSlotImageError(
    loadedAfterRetry,
    1,
    stableKeyOf(group.candidates[1]!),
  );
  assert.equal(lateError.action, "ignore");
  assert.equal(lateError.nextStates, loadedAfterRetry);

  const failed = markSlotImageFailed(
    createGroupSlotLoadStates(group),
    2,
    stableKeyOf(group.candidates[2]!),
  );
  assert.equal(failed[2]?.status, "failed");
  assert.equal(failed[2]?.retry_count, 0);
  assert.equal(
    decideSlotImageError(
      failed,
      2,
      stableKeyOf(group.candidates[2]!),
    ).action,
    "ignore",
  );

  const bothLoaded = markSlotImageLoaded(
    markSlotImageLoaded(
      createGroupSlotLoadStates(group),
      0,
      stableKeyOf(group.candidates[0]!),
    ),
    1,
    stableKeyOf(group.candidates[1]!),
  );
  const replacement = makeCard(1, 2, "desc:subject-0", {
    runDir: "run-c",
    styleKey: "col:9",
    yIndex: 9,
  });
  const reset = resetSlotLoadStateForCandidate(bothLoaded, replacement);
  assert.equal(reset[0]?.status, "loaded");
  assert.equal(reset[1]?.status, "loaded");
  assert.equal(reset[2]?.status, "loading");
  assert.equal(reset[2]?.retry_count, 0);
  assert.equal(reset[2]?.stable_key, stableKeyOf(replacement));
  assert.equal(reset[3]?.status, "loading");
  assert.deepEqual(reset[3], bothLoaded[3]);
});

test("只有 4 张图全部按当前稳定标识加载完成才算候选组完整展示", () => {
  const group = makeGroup(0);
  assert.equal(isGroupCompletelyDisplayed(null, {}), false);

  const loadingAll = createGroupSlotLoadStates(group);
  assert.equal(isGroupCompletelyDisplayed(group, loadingAll), false);

  const partiallyLoaded = createGroupSlotLoadStates(group, "loaded");
  for (const status of [
    "loading",
    "retrying",
    "replacing",
    "failed",
  ] as const) {
    partiallyLoaded[2] = {
      ...partiallyLoaded[2]!,
      status,
    };
    assert.equal(isGroupCompletelyDisplayed(group, partiallyLoaded), false);
  }

  const complete = createGroupSlotLoadStates(group, "loaded");
  assert.equal(isGroupCompletelyDisplayed(group, complete), true);

  const missingSlot = { ...complete };
  delete missingSlot[3];
  assert.equal(isGroupCompletelyDisplayed(group, missingSlot), false);

  const staleKey = {
    ...complete,
    1: {
      ...complete[1]!,
      stable_key: "run-a:0:0:0:stale",
    },
  };
  assert.equal(isGroupCompletelyDisplayed(group, staleKey), false);

  const threeCandidates = {
    ...group,
    candidates: group.candidates.slice(0, 3),
  };
  assert.equal(isGroupCompletelyDisplayed(threeCandidates, complete), false);
});

test("预加载下一组只读投影当前组且不产生提交记录，不污染偏好与选中率分母", () => {
  const initial = createInitialBlindSession();
  const group0 = makeGroup(0, "desc:portrait");
  const session = recordBlindGroupSubmission(initial, group0, [0]);
  const activeGroup: BlindGroup = {
    group_index: 1,
    subject_key: "desc:standing",
    candidates: [
      makeCard(1, 0, "desc:standing", {
        runDir: "run-a",
        styleKey: "col:4",
        yIndex: 4,
      }),
      makeCard(1, 1, "desc:standing", {
        runDir: "run-b",
        styleKey: "col:5",
        yIndex: 5,
      }),
      makeCard(1, 2, "desc:standing", {
        runDir: "run-a",
        styleKey: "col:6",
        yIndex: 6,
      }),
      makeCard(1, 3, "desc:standing", {
        runDir: "run-b",
        styleKey: "col:7",
        yIndex: 7,
      }),
    ],
  };
  const sessionSnapshot = structuredClone(session);

  const summaryBefore = computeBlindAnonymousSummary(session.submissions);
  const prefsBefore = summarizeComboPreferences(session.submissions);
  const resultsBefore = aggregateBlindResults(session.submissions);

  const request = buildPreloadDrawRequest(
    session,
    activeGroup,
    2,
    ["run-a:9:0:0:bad-image", "run-a:0:0:0:blind-g0-s0"],
  );

  assert.deepEqual(session, sessionSnapshot);
  assert.equal("submissions" in request, false);
  assert.equal(request.group_index, 2);
  assert.equal(request.mode, "free");
  assert.equal(request.target_run_dir, null);
  assert.equal(request.last_subject_key, "desc:standing");
  assert.deepEqual(request.shown_subject_keys, [
    "desc:portrait",
    "desc:standing",
  ]);
  assert.equal(request.model_appearances?.["run-a"], 4);
  assert.equal(request.model_appearances?.["run-b"], 4);
  for (const candidate of activeGroup.candidates) {
    assert.ok(
      request.shown_image_keys?.includes(stableKeyOf(candidate)),
    );
  }
  for (const styleKey of [
    "col:0",
    "col:1",
    "col:2",
    "col:3",
    "col:4",
    "col:5",
    "col:6",
    "col:7",
  ]) {
    assert.ok(request.shown_style_keys?.includes(styleKey));
  }
  assert.ok(request.shown_image_keys?.includes("run-a:9:0:0:bad-image"));
  assert.equal(
    new Set(request.shown_image_keys).size,
    request.shown_image_keys?.length,
  );

  assert.equal(session.submissions.length, 1);
  assert.deepEqual(
    computeBlindAnonymousSummary(session.submissions),
    summaryBefore,
  );
  assert.deepEqual(
    summarizeComboPreferences(session.submissions),
    prefsBefore,
  );
  assert.deepEqual(aggregateBlindResults(session.submissions), resultsBefore);
  assert.equal(summaryBefore.completed_groups_count, 1);
  assert.equal(summaryBefore.effective_groups_count, 1);
  assert.ok(
    prefsBefore.every(
      (entry) => entry.shown_count === 1 && entry.selection_rate <= 1,
    ),
  );

  const noActiveRequest = buildPreloadDrawRequest(session, null, 1, [
    "run-a:9:0:0:bad-image",
  ]);
  assert.equal(noActiveRequest.last_subject_key, "desc:portrait");
  assert.equal(noActiveRequest.group_index, 1);
  assert.deepEqual(noActiveRequest.shown_subject_keys, ["desc:portrait"]);
  assert.equal(noActiveRequest.model_appearances?.["run-a"], 2);
  assert.ok(
    noActiveRequest.shown_image_keys?.includes("run-a:9:0:0:bad-image"),
  );
  assert.deepEqual(session, sessionSnapshot);
});

function makeRawCandidate(options: {
  subjectKey: string;
  styleKey: string;
  runDir: string;
  yIndex: number;
  xIndex?: number;
}): BlindRawCellCandidate {
  const xIndex = options.xIndex ?? 0;
  const id = `${options.runDir}-${options.yIndex}-${xIndex}`;
  return {
    run_dir: options.runDir,
    model_name: `Model ${options.runDir}`,
    style_key: options.styleKey,
    y_index: options.yIndex,
    x_index: xIndex,
    batch_index: 0,
    subject_key: options.subjectKey,
    subject_label: { zh: options.subjectKey },
    category: "normal",
    width: 512,
    height: 768,
    blurhash: null,
    thumb_webp: {
      bucket: "public",
      key: `runs/${options.runDir}/sha256/aa/${id}/thumb_webp.webp`,
      cache_key: `thumb-${id}`,
    },
    thumb_avif: null,
    display_webp: {
      bucket: "public",
      key: `runs/${options.runDir}/sha256/aa/${id}/display_webp.webp`,
      cache_key: `display-${id}`,
    },
    display_avif: null,
  };
}

function rawStableKey(candidate: BlindRawCellCandidate): string {
  return serializeStableImageId({
    run_dir: candidate.run_dir,
    y_index: candidate.y_index,
    x_index: candidate.x_index,
    batch_index: candidate.batch_index,
    cache_key: candidate.display_webp?.cache_key ?? "",
  });
}

test("单槽替换严格同题材、排除保留画师串与坏图/已展示图，并沿用模型均衡和未出现画师串优先", () => {
  const keptStyle0 = makeRawCandidate({
    subjectKey: "desc:portrait",
    styleKey: "col:0",
    runDir: "run-x",
    yIndex: 0,
  });
  const keptStyle1 = makeRawCandidate({
    subjectKey: "desc:portrait",
    styleKey: "col:1",
    runDir: "run-x",
    yIndex: 1,
  });
  const keptStyle2 = makeRawCandidate({
    subjectKey: "desc:portrait",
    styleKey: "col:2",
    runDir: "run-x",
    yIndex: 2,
  });
  const higherModel = makeRawCandidate({
    subjectKey: "desc:portrait",
    styleKey: "col:4",
    runDir: "run-a",
    yIndex: 4,
  });
  const excludedByKey = makeRawCandidate({
    subjectKey: "desc:portrait",
    styleKey: "col:8",
    runDir: "run-d",
    yIndex: 8,
  });
  const excludedByShown = makeRawCandidate({
    subjectKey: "desc:portrait",
    styleKey: "col:9",
    runDir: "run-e",
    yIndex: 9,
  });
  const shownStyle = makeRawCandidate({
    subjectKey: "desc:portrait",
    styleKey: "col:6",
    runDir: "run-b",
    yIndex: 6,
  });
  const unseenStyle = makeRawCandidate({
    subjectKey: "desc:portrait",
    styleKey: "col:5",
    runDir: "run-b",
    yIndex: 5,
  });
  const otherSubject = makeRawCandidate({
    subjectKey: "desc:landscape",
    styleKey: "col:7",
    runDir: "run-c",
    yIndex: 7,
  });
  const pool: BlindRawCellCandidate[] = [
    keptStyle0,
    keptStyle1,
    keptStyle2,
    higherModel,
    excludedByKey,
    excludedByShown,
    shownStyle,
    unseenStyle,
    otherSubject,
  ];
  const context = {
    mode: "free" as const,
    shownImageKeys: [rawStableKey(excludedByShown)],
    shownStyleKeys: ["col:6"],
    modelAppearances: { "run-a": 1, "run-b": 0, "run-c": 0, "run-d": 0 },
  };

  const result = replaceBlindSlot(
    pool,
    context,
    {
      groupIndex: 2,
      slotIndex: 1,
      subjectKey: "desc:portrait",
      keepStyleKeys: ["col:0", "col:1", "col:2"],
      excludedImageKeys: [rawStableKey(excludedByKey)],
    },
    () => 0.5,
  );
  assert.equal(result.replaced, true);
  if (!result.replaced) return;
  assert.equal(result.candidate.slot_index, 1);
  assert.equal(
    result.candidate.slot_id,
    `slot-2-1-r-${unseenStyle.display_webp?.cache_key}`,
  );
  assert.equal(result.candidate.candidate.style_key, "col:5");
  assert.equal(result.candidate.candidate.run_dir, "run-b");
  assert.equal(result.candidate.candidate.subject_key, "desc:portrait");

  const modelMode = replaceBlindSlot(
    [higherModel, unseenStyle, otherSubject],
    { mode: "model", targetRunDir: "run-a" },
    {
      groupIndex: 0,
      slotIndex: 3,
      subjectKey: "desc:portrait",
      keepStyleKeys: ["col:0", "col:1", "col:2"],
      excludedImageKeys: [],
    },
    () => 0.5,
  );
  assert.equal(modelMode.replaced, true);
  if (modelMode.replaced) {
    assert.equal(modelMode.candidate.candidate.run_dir, "run-a");
    assert.equal(modelMode.candidate.candidate.style_key, "col:4");
    assert.equal(modelMode.candidate.slot_index, 3);
  }

  const none = replaceBlindSlot(
    [keptStyle0, keptStyle1, keptStyle2, otherSubject],
    context,
    {
      groupIndex: 0,
      slotIndex: 0,
      subjectKey: "desc:portrait",
      keepStyleKeys: ["col:0", "col:1", "col:2"],
      excludedImageKeys: [],
    },
    () => 0.5,
  );
  assert.deepEqual(none, { replaced: false });

  const allExcluded = replaceBlindSlot(
    [unseenStyle, shownStyle],
    context,
    {
      groupIndex: 0,
      slotIndex: 0,
      subjectKey: "desc:portrait",
      keepStyleKeys: [],
      excludedImageKeys: [rawStableKey(unseenStyle)],
    },
    () => 0.5,
  );
  assert.equal(allExcluded.replaced, true);
  if (allExcluded.replaced) {
    assert.equal(allExcluded.candidate.candidate.style_key, "col:6");
  }
  const exhausted = replaceBlindSlot(
    [unseenStyle],
    {
      mode: "free",
      shownImageKeys: [rawStableKey(unseenStyle)],
    },
    {
      groupIndex: 0,
      slotIndex: 0,
      subjectKey: "desc:portrait",
      keepStyleKeys: [],
      excludedImageKeys: [],
    },
    () => 0.5,
  );
  assert.deepEqual(exhausted, { replaced: false });
});

function drawnGroupToBlindGroup(drawn: {
  group_index: number;
  subject_key: string;
  candidates: {
    slot_index: number;
    slot_id: string;
    candidate: BlindRawCellCandidate;
  }[];
}): BlindGroup {
  return {
    group_index: drawn.group_index,
    subject_key: drawn.subject_key,
    candidates: drawn.candidates.map((item) => ({
      slot_index: item.slot_index,
      slot_id: item.slot_id,
      subject_key: drawn.subject_key,
      combo_id: makeComboId(
        item.candidate.run_dir,
        item.candidate.style_key,
      ),
      stable_id: {
        run_dir: item.candidate.run_dir,
        y_index: item.candidate.y_index,
        x_index: item.candidate.x_index,
        batch_index: item.candidate.batch_index,
        cache_key: item.candidate.display_webp?.cache_key ?? "",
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

test("预加载请求投影当前组图片后下一组不会重复抽中当前组图片", () => {
  const pool: BlindRawCellCandidate[] = [];
  for (let styleIndex = 0; styleIndex < 8; styleIndex += 1) {
    pool.push(
      makeRawCandidate({
        subjectKey: "desc:portrait",
        styleKey: `col:${styleIndex}`,
        runDir: "run-a",
        yIndex: styleIndex,
      }),
    );
  }
  const rng = () => 0.5;
  const first = drawNextBlindGroup(
    pool,
    { mode: "free", groupIndex: 0 },
    rng,
  );
  assert.equal(first.exhausted, false);
  if (first.exhausted) return;
  const activeGroup = drawnGroupToBlindGroup(first.group);
  const session = createInitialBlindSession();
  const request = buildPreloadDrawRequest(session, activeGroup, 1);
  const second = drawNextBlindGroup(
    pool,
    {
      mode: request.mode ?? "free",
      targetRunDir: request.target_run_dir,
      shownImageKeys: request.shown_image_keys,
      shownStyleKeys: request.shown_style_keys,
      shownSubjectKeys: request.shown_subject_keys,
      lastSubjectKey: request.last_subject_key,
      modelAppearances: request.model_appearances,
      groupIndex: request.group_index,
    },
    rng,
  );
  assert.equal(second.exhausted, false);
  if (second.exhausted) return;
  const activeKeys = new Set(collectGroupImageKeys(activeGroup));
  const secondKeys = second.group.candidates.map((item) =>
    serializeStableImageId({
      run_dir: item.candidate.run_dir,
      y_index: item.candidate.y_index,
      x_index: item.candidate.x_index,
      batch_index: item.candidate.batch_index,
      cache_key: item.candidate.display_webp?.cache_key ?? "",
    }),
  );
  assert.ok(secondKeys.every((key) => !activeKeys.has(key)));
  assert.equal(new Set(secondKeys).size, 4);
});

test("单槽替换仅更新目标槽位并保留其余槽位对象、勾选和加载态", () => {
  const group = makeGroup(0, "desc:portrait");
  const replacement = makeCard(0, 1, "desc:portrait", {
    runDir: "run-c",
    styleKey: "col:9",
    yIndex: 9,
  });
  const replacedGroup = applyReplacedCandidateToGroup(group, 1, replacement);
  assert.notEqual(replacedGroup, group);
  assert.equal(replacedGroup.group_index, group.group_index);
  assert.equal(replacedGroup.subject_key, group.subject_key);
  assert.equal(replacedGroup.candidates.length, 4);
  assert.equal(replacedGroup.candidates[1], replacement);
  assert.equal(replacedGroup.candidates[0], group.candidates[0]);
  assert.equal(replacedGroup.candidates[2], group.candidates[2]);
  assert.equal(replacedGroup.candidates[3], group.candidates[3]);
  assert.equal(group.candidates[1]?.combo_id, "run-b::col:1");
  assert.deepEqual(
    replacedGroup.candidates.map((candidate) => candidate.slot_index),
    [0, 1, 2, 3],
  );

  const originalSelection = [0, 1, 3];
  const nextSelection = preserveSelectionAfterSlotReplace(originalSelection, 1);
  assert.deepEqual(nextSelection, [0, 3]);
  assert.deepEqual(originalSelection, [0, 1, 3]);
  assert.deepEqual(preserveSelectionAfterSlotReplace([0, 2], 1), [0, 2]);

  const session: BlindSessionState = {
    mode: "model",
    target_run_dir: "run-a",
    submissions: [],
    shown_image_keys: ["run-old:0:0:0:old"],
    shown_style_keys: ["old:0"],
    shown_subject_keys: ["desc:old"],
    last_subject_key: "desc:old",
    model_appearances: { "run-a": 2, "run-b": 1 },
  };
  const request = buildReplaceSlotRequest(
    session,
    group,
    1,
    ["extra-bad-key", stableKeyOf(group.candidates[0]!)],
  );
  assert.equal(request.mode, "model");
  assert.equal(request.target_run_dir, "run-a");
  assert.equal(request.group_index, 0);
  assert.deepEqual(request.shown_image_keys, session.shown_image_keys);
  assert.deepEqual(request.shown_style_keys, session.shown_style_keys);
  assert.deepEqual(request.shown_subject_keys, session.shown_subject_keys);
  assert.equal(request.last_subject_key, "desc:old");
  assert.deepEqual(request.model_appearances, session.model_appearances);
  assert.ok(request.replace_slot);
  assert.equal(request.replace_slot?.group_index, 0);
  assert.equal(request.replace_slot?.slot_index, 1);
  assert.equal(request.replace_slot?.subject_key, "desc:portrait");
  assert.deepEqual(request.replace_slot?.keep_style_keys, [
    "col:0",
    "col:2",
    "col:3",
  ]);
  const excluded = request.replace_slot?.excluded_image_keys ?? [];
  assert.equal(new Set(excluded).size, excluded.length);
  assert.equal(excluded.length, 5);
  for (const candidate of group.candidates) {
    assert.ok(excluded.includes(stableKeyOf(candidate)));
  }
  assert.ok(excluded.includes("extra-bad-key"));

  request.shown_image_keys?.push("mutated");
  request.model_appearances!["run-a"] = 99;
  request.replace_slot?.keep_style_keys.push("col:99");
  request.replace_slot?.excluded_image_keys.push("mutated");
  assert.deepEqual(session.shown_image_keys, ["run-old:0:0:0:old"]);
  assert.equal(session.model_appearances["run-a"], 2);
  assert.deepEqual(request.shown_style_keys, session.shown_style_keys);
});

test("下一组加载失败先重试原候选组，仍失败再重组，达到上限交给网络异常", () => {
  assert.equal(MAX_NEXT_GROUP_RETRY_ROUNDS, 1);
  assert.equal(MAX_GROUP_REGROUP_ATTEMPTS, 2);
  assert.equal(decideNextGroupImageFailure(0, 0), "retry_same_group");
  assert.equal(decideNextGroupImageFailure(1, 0), "regroup");
  assert.equal(decideNextGroupImageFailure(1, 1), "regroup");
  assert.equal(decideNextGroupImageFailure(1, 2), "network_error");
  assert.equal(decideNextGroupImageFailure(1, 3), "network_error");
  assert.equal(decideNextGroupImageFailure(0, 0, 0, 0), "network_error");
  assert.equal(decideNextGroupImageFailure(0, 0, 2, 1), "retry_same_group");
  assert.equal(decideNextGroupImageFailure(2, 0, 2, 1), "regroup");

  const active = makeGroup(0, "desc:portrait");
  const cleanNext = makeGroup(1, "desc:landscape");
  assert.equal(doesGroupConflictWithCandidates(cleanNext, active), false);

  const conflictingNext: BlindGroup = {
    ...makeGroup(2, "desc:landscape"),
    candidates: [
      {
        ...makeCard(2, 0, "desc:landscape"),
        stable_id: { ...active.candidates[2]!.stable_id },
      },
      ...makeGroup(2, "desc:landscape").candidates.slice(1),
    ],
  };
  assert.equal(doesGroupConflictWithCandidates(conflictingNext, active), true);
});

test("当前题材不足 4 个不同画师串时自动跳到其他可用题材，全部不足则耗尽", () => {
  const pool: BlindRawCellCandidate[] = [
    makeRawCandidate({
      subjectKey: "desc:a",
      styleKey: "col:0",
      runDir: "run-a",
      yIndex: 0,
    }),
    makeRawCandidate({
      subjectKey: "desc:a",
      styleKey: "col:1",
      runDir: "run-a",
      yIndex: 1,
    }),
    makeRawCandidate({
      subjectKey: "desc:a",
      styleKey: "col:2",
      runDir: "run-a",
      yIndex: 2,
    }),
    makeRawCandidate({
      subjectKey: "desc:a",
      styleKey: "col:3",
      runDir: "run-a",
      yIndex: 3,
    }),
    makeRawCandidate({
      subjectKey: "desc:b",
      styleKey: "col:4",
      runDir: "run-b",
      yIndex: 4,
    }),
    makeRawCandidate({
      subjectKey: "desc:b",
      styleKey: "col:5",
      runDir: "run-b",
      yIndex: 5,
    }),
    makeRawCandidate({
      subjectKey: "desc:b",
      styleKey: "col:6",
      runDir: "run-c",
      yIndex: 6,
    }),
    makeRawCandidate({
      subjectKey: "desc:b",
      styleKey: "col:7",
      runDir: "run-c",
      yIndex: 7,
    }),
    makeRawCandidate({
      subjectKey: "desc:b",
      styleKey: "col:8",
      runDir: "run-c",
      yIndex: 8,
    }),
    makeRawCandidate({
      subjectKey: "desc:b",
      styleKey: "col:9",
      runDir: "run-c",
      yIndex: 9,
    }),
  ];
  const excludedKey = rawStableKey(pool[2]!);
  const context = {
    mode: "free" as const,
    shownImageKeys: [excludedKey],
    shownSubjectKeys: ["desc:b"],
    lastSubjectKey: "desc:b",
    modelAppearances: { "run-a": 0, "run-b": 5, "run-c": 0 },
  };
  const drawn = drawNextBlindGroup(pool, context, () => 0.5);
  assert.equal(drawn.exhausted, false);
  if (drawn.exhausted) return;
  assert.equal(drawn.group.subject_key, "desc:b");
  assert.equal(drawn.group.candidates.length, 4);
  assert.equal(
    new Set(drawn.group.candidates.map((item) => item.candidate.style_key))
      .size,
    4,
  );
  assert.ok(
    drawn.group.candidates.every(
      (item) => item.candidate.run_dir === "run-c",
    ),
  );
  assert.deepEqual(
    drawn.group.candidates
      .map((item) => item.candidate.style_key)
      .sort(),
    ["col:6", "col:7", "col:8", "col:9"],
  );

  const exhaustedPool: BlindRawCellCandidate[] = [
    ...pool.slice(0, 4),
    makeRawCandidate({
      subjectKey: "desc:c",
      styleKey: "col:10",
      runDir: "run-a",
      yIndex: 10,
    }),
    makeRawCandidate({
      subjectKey: "desc:c",
      styleKey: "col:11",
      runDir: "run-a",
      yIndex: 11,
    }),
    makeRawCandidate({
      subjectKey: "desc:c",
      styleKey: "col:12",
      runDir: "run-a",
      yIndex: 12,
    }),
  ];
  const exhausted = drawNextBlindGroup(
    exhaustedPool,
    { mode: "free", shownImageKeys: [excludedKey] },
    () => 0.5,
  );
  assert.deepEqual(exhausted, { exhausted: true });
});

test("replace_slot 请求契约严格校验槽位、题材、保留画师串与排除图片标识", () => {
  const validStableKey = serializeStableImageId({
    run_dir: "run-a",
    y_index: 0,
    x_index: 0,
    batch_index: 0,
    cache_key: "cache-1",
  });
  const valid = {
    group_index: 0,
    slot_index: 3,
    subject_key: "desc:portrait",
    keep_style_keys: ["col:0", "col:1", "col:2"],
    excluded_image_keys: [validStableKey],
  };
  assert.equal(isBlindReplaceSlotRequest(valid), true);
  assert.equal(
    isBlindReplaceSlotRequest({
      ...valid,
      group_index: 42,
      slot_index: 0,
      keep_style_keys: [],
      excluded_image_keys: [],
    }),
    true,
  );

  for (const invalid of [
    null,
    "replace-slot",
    [],
    { ...valid, group_index: -1 },
    { ...valid, group_index: 1.5 },
    { ...valid, slot_index: -1 },
    { ...valid, slot_index: 4 },
    { ...valid, slot_index: 1.5 },
    { ...valid, subject_key: "" },
    { ...valid, subject_key: "x".repeat(501) },
    { ...valid, subject_key: 123 },
    { ...valid, keep_style_keys: "col:0" },
    { ...valid, keep_style_keys: ["bad-style-key"] },
    { ...valid, keep_style_keys: Array.from({ length: 11 }, (_, i) => `col:${i}`) },
    { ...valid, excluded_image_keys: "not-array" },
    { ...valid, excluded_image_keys: ["not-a-stable-id"] },
    { ...valid, excluded_image_keys: [`${validStableKey}:extra`] },
    { ...valid, excluded_image_keys: Array.from({ length: 10001 }, () => validStableKey) },
  ]) {
    assert.equal(isBlindReplaceSlotRequest(invalid), false);
  }
});

test("替换候选应用前冲突检测识别同图与同画师串，忽略目标槽位自身", () => {
  const group = makeGroup(0);

  // 同 stable_id（不同画师串）——与槽位 2 冲突
  const sameImage = makeCard(0, 1, "desc:subject-0", {
    runDir: "run-c",
    styleKey: "col:9",
    yIndex: 9,
  });
  sameImage.stable_id = { ...group.candidates[2]!.stable_id };
  assert.equal(isReplacementConflictingWithGroup(sameImage, group, 1), true);

  // 同 style_key、不同模型（run-c 与槽位 0 的 run-a 共用 col:0）
  const sameStyleDifferentModel = makeCard(0, 1, "desc:subject-0", {
    runDir: "run-c",
    styleKey: "col:0",
    yIndex: 9,
  });
  assert.equal(
    isReplacementConflictingWithGroup(sameStyleDifferentModel, group, 1),
    true,
  );

  // 同 style_key、同模型不同图片（与槽位 2 共用 run-a::col:2）
  const sameStyleDifferentX = makeCard(0, 1, "desc:subject-0", {
    runDir: "run-a",
    styleKey: "col:2",
    yIndex: 2,
  });
  assert.equal(
    isReplacementConflictingWithGroup(sameStyleDifferentX, group, 1),
    true,
  );

  // 与目标槽位自身的 stable_id / style_key 相同不构成冲突
  const sameAsTarget = makeCard(0, 1, "desc:subject-0", SLOT_SPECS[1]!);
  assert.equal(isReplacementConflictingWithGroup(sameAsTarget, group, 1), false);

  // 合法新候选（新图 + 新画师串）不冲突
  const valid = makeCard(0, 1, "desc:subject-0", {
    runDir: "run-c",
    styleKey: "col:9",
    yIndex: 9,
  });
  assert.equal(isReplacementConflictingWithGroup(valid, group, 1), false);
});

test("预加载与单槽替换请求透传真实提交的组合历史与 NSFW 过滤", () => {
  const session = createInitialBlindSession();
  const submittedGroup = makeGroup(0, "desc:portrait");
  const withSubmission = recordBlindGroupSubmission(
    session,
    submittedGroup,
    [0],
  );
  const activeGroup = makeGroup(1, "desc:standing");
  const preload = buildPreloadDrawRequest(
    withSubmission,
    activeGroup,
    2,
    ["run-a:9:0:0:bad"],
    { excludeNsfwInSession: true },
  );

  assert.equal(preload.exclude_nsfw_in_session, true);
  assert.deepEqual(preload.combo_history, {
    "run-a::col:0": {
      shown_subject_keys: ["desc:portrait"],
      selected_subject_keys: ["desc:portrait"],
      last_shown_group_index: 0,
    },
    "run-b::col:1": {
      shown_subject_keys: ["desc:portrait"],
      selected_subject_keys: [],
      last_shown_group_index: 0,
    },
    "run-a::col:2": {
      shown_subject_keys: ["desc:portrait"],
      selected_subject_keys: [],
      last_shown_group_index: 0,
    },
    "run-b::col:3": {
      shown_subject_keys: ["desc:portrait"],
      selected_subject_keys: [],
      last_shown_group_index: 0,
    },
  });
  // 未提交的 activeGroup 不进入 combo_history
  assert.equal(
    Object.values(preload.combo_history ?? {}).some((entry) =>
      entry.shown_subject_keys.includes("desc:standing"),
    ),
    false,
  );

  const replace = buildReplaceSlotRequest(
    withSubmission,
    activeGroup,
    1,
    ["run-a:9:0:0:bad"],
    {
      excludeNsfwInSession: true,
      extraKeepStyleKeys: ["col:9"],
    },
  );
  assert.equal(replace.exclude_nsfw_in_session, true);
  assert.deepEqual(replace.combo_history, preload.combo_history);
  assert.ok(replace.replace_slot?.keep_style_keys.includes("col:9"));
  assert.ok(replace.replace_slot?.keep_style_keys.includes("col:0"));
  assert.ok(replace.replace_slot?.keep_style_keys.includes("col:2"));
  assert.ok(replace.replace_slot?.keep_style_keys.includes("col:3"));
});
