import assert from "node:assert/strict";
import test from "node:test";

import {
  makeComboId,
  type BlindCandidateCard,
  type BlindGroup,
} from "../lib/blind-test/types";
import {
  aggregateBlindResults,
  applyDrawnGroup,
  applyExhaustedDraw,
  canRollbackPreviousGroup,
  commitCurrentGroup,
  countEffectiveSubmissions,
  createInitialBlindSession,
  createInitialPickingFlow,
  recomputeBlindSessionFromSubmissions,
  recordBlindGroupSubmission,
  rollbackToPreviousGroup,
  summarizeComboPreferences,
  togglePickingSlot,
} from "../lib/blind-test/session";

const SLOT_SPECS = [
  { runDir: "run-a", styleKey: "col:0", yIndex: 0 },
  { runDir: "run-b", styleKey: "col:1", yIndex: 1 },
  { runDir: "run-a", styleKey: "col:2", yIndex: 2 },
  { runDir: "run-b", styleKey: "col:3", yIndex: 3 },
] as const;

type SlotSpec = (typeof SLOT_SPECS)[number];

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
      display_url: `/mock-blind-assets/candidate-${groupIndex}-${slotIndex}.svg`,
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
  subjectKey = `desc:subject-${groupIndex}`,
  slotSpecs: readonly SlotSpec[] = SLOT_SPECS,
): BlindGroup {
  return {
    group_index: groupIndex,
    subject_key: subjectKey,
    candidates: slotSpecs.map((spec, slotIndex) =>
      makeCard(groupIndex, slotIndex, subjectKey, spec),
    ),
  };
}

function stableId(
  runDir: string,
  yIndex: number,
  xIndex: number,
  cacheKey: string,
) {
  return {
    run_dir: runDir,
    y_index: yIndex,
    x_index: xIndex,
    batch_index: 0,
    cache_key: cacheKey,
  };
}

test("都不喜欢：强制忽略勾选并四张各记未选，计入有效提交与曝光分母", () => {
  const initial = createInitialBlindSession();
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);

  const afterPick = recordBlindGroupSubmission(initial, group0, [0]);
  const afterDislikeAll = recordBlindGroupSubmission(
    afterPick,
    group1,
    [0, 2],
    { action: "dislike_all" },
  );

  assert.equal(afterDislikeAll.submissions.length, 2);
  assert.deepEqual(afterDislikeAll.submissions[1]?.selected_slot_indexes, []);
  assert.equal(afterDislikeAll.submissions[1]?.skipped, false);
  assert.equal(countEffectiveSubmissions(afterDislikeAll.submissions), 2);

  const summary = summarizeComboPreferences(afterDislikeAll.submissions);
  assert.equal(summary.length, 4);
  assert.ok(summary.every((entry) => entry.shown_count === 2));

  const col0 = summary.find(
    (entry) => entry.combo_id === makeComboId("run-a", "col:0"),
  );
  const col1 = summary.find(
    (entry) => entry.combo_id === makeComboId("run-b", "col:1"),
  );
  const col2 = summary.find(
    (entry) => entry.combo_id === makeComboId("run-a", "col:2"),
  );
  assert.ok(col0);
  assert.ok(col1);
  assert.ok(col2);
  assert.deepEqual(col0, {
    combo_id: makeComboId("run-a", "col:0"),
    run_dir: "run-a",
    style_key: "col:0",
    y_index: 0,
    selected_subject_keys: ["desc:subject-0"],
    selected_subject_count: 1,
    selected_count: 1,
    shown_count: 2,
    selection_rate: 0.5,
    first_selected_order: 0,
    picked_images: [stableId("run-a", 0, 0, "blind-g0-s0")],
  });
  assert.equal(col1.shown_count, 2);
  assert.equal(col1.selected_count, 0);
  assert.equal(col1.selection_rate, 0);
  assert.deepEqual(col1.selected_subject_keys, []);
  assert.deepEqual(col1.picked_images, []);
  assert.equal(col1.first_selected_order, Number.MAX_SAFE_INTEGER);
  assert.equal(col2.shown_count, 2);
  assert.equal(col2.selected_count, 0);
  assert.equal(col2.selection_rate, 0);
  assert.deepEqual(col2.selected_subject_keys, []);
  assert.deepEqual(col2.picked_images, []);

  const results = aggregateBlindResults(afterDislikeAll.submissions);
  assert.equal(results.length, 1);
  assert.equal(results[0]?.combo_id, makeComboId("run-a", "col:0"));
  assert.equal(results[0]?.shown_count, 2);
  assert.equal(results[0]?.selected_count, 1);
  assert.equal(results[0]?.selection_rate, 0.5);

  const onlyDislikeAll = recordBlindGroupSubmission(initial, group0, [1, 3], {
    action: "dislike_all",
  });
  assert.equal(countEffectiveSubmissions(onlyDislikeAll.submissions), 1);
  assert.deepEqual(onlyDislikeAll.submissions[0]?.selected_slot_indexes, []);
  assert.equal(onlyDislikeAll.submissions[0]?.skipped, false);
  const onlySummary = summarizeComboPreferences(onlyDislikeAll.submissions);
  assert.equal(onlySummary.length, 4);
  assert.ok(
    onlySummary.every(
      (entry) =>
        entry.shown_count === 1 &&
        entry.selected_count === 0 &&
        entry.selection_rate === 0 &&
        entry.picked_images.length === 0,
    ),
  );
  assert.deepEqual(aggregateBlindResults(onlyDislikeAll.submissions), []);
});

test("跳过整组：强制清空勾选、不计有效提交、不进曝光分母且不影响此前偏好", () => {
  const initial = createInitialBlindSession();
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  const group2 = makeGroup(2);

  const base = recordBlindGroupSubmission(initial, group0, [0]);
  const skippedByAction = recordBlindGroupSubmission(base, group1, [0, 1, 2], {
    action: "skip",
  });

  assert.equal(skippedByAction.submissions.length, 2);
  assert.deepEqual(skippedByAction.submissions[1]?.selected_slot_indexes, []);
  assert.equal(skippedByAction.submissions[1]?.skipped, true);
  assert.equal(countEffectiveSubmissions(skippedByAction.submissions), 1);
  assert.deepEqual(
    summarizeComboPreferences(skippedByAction.submissions),
    summarizeComboPreferences(base.submissions),
  );
  assert.deepEqual(
    aggregateBlindResults(skippedByAction.submissions),
    aggregateBlindResults(base.submissions),
  );

  const skippedByFlag = recordBlindGroupSubmission(base, group2, [2, 3], {
    skipped: true,
  });
  assert.deepEqual(skippedByFlag.submissions[1]?.selected_slot_indexes, []);
  assert.equal(skippedByFlag.submissions[1]?.skipped, true);
  assert.equal(countEffectiveSubmissions(skippedByFlag.submissions), 1);
  assert.deepEqual(
    summarizeComboPreferences(skippedByFlag.submissions),
    summarizeComboPreferences(base.submissions),
  );

  const onlySkipped = recordBlindGroupSubmission(initial, group0, [1, 3], {
    action: "skip",
  });
  assert.equal(onlySkipped.submissions.length, 1);
  assert.deepEqual(onlySkipped.submissions[0]?.selected_slot_indexes, []);
  assert.equal(onlySkipped.submissions[0]?.skipped, true);
  assert.equal(countEffectiveSubmissions(onlySkipped.submissions), 0);
  assert.deepEqual(summarizeComboPreferences(onlySkipped.submissions), []);
  assert.deepEqual(aggregateBlindResults(onlySkipped.submissions), []);

  const summary = summarizeComboPreferences(skippedByAction.submissions);
  const col0 = summary.find(
    (entry) => entry.combo_id === makeComboId("run-a", "col:0"),
  );
  const col2 = summary.find(
    (entry) => entry.combo_id === makeComboId("run-a", "col:2"),
  );
  assert.ok(col0);
  assert.ok(col2);
  assert.equal(col0.shown_count, 1);
  assert.equal(col0.selected_count, 1);
  assert.equal(col0.selection_rate, 1);
  assert.deepEqual(col0.picked_images, [stableId("run-a", 0, 0, "blind-g0-s0")]);
  assert.equal(col2.shown_count, 1);
  assert.equal(col2.selected_count, 0);
  assert.equal(col2.selection_rate, 0);
});

test("从完整历史重算会话派生状态会去重计数并保留基础模式", () => {
  const initial = createInitialBlindSession("model", "run-a");
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  const group2 = makeGroup(2);

  const state0 = recordBlindGroupSubmission(initial, group0, [0]);
  const state1 = recordBlindGroupSubmission(state0, group1, [0], {
    action: "skip",
  });

  const recomputed = recomputeBlindSessionFromSubmissions(
    initial,
    state1.submissions,
  );
  assert.equal(recomputed.mode, "model");
  assert.equal(recomputed.target_run_dir, "run-a");
  assert.deepEqual(recomputed.submissions, state1.submissions);
  assert.deepEqual(recomputed.shown_image_keys, state1.shown_image_keys);
  assert.deepEqual(recomputed.shown_style_keys, state1.shown_style_keys);
  assert.deepEqual(recomputed.shown_subject_keys, [
    "desc:subject-0",
    "desc:subject-1",
  ]);
  assert.equal(recomputed.last_subject_key, "desc:subject-1");
  assert.deepEqual(recomputed.model_appearances, { "run-a": 4, "run-b": 4 });

  const skippedGroup2 = recordBlindGroupSubmission(initial, group2, [0], {
    action: "skip",
  });
  const replaced = recomputeBlindSessionFromSubmissions(initial, [
    state1.submissions[0]!,
    skippedGroup2.submissions[0]!,
  ]);
  assert.deepEqual(replaced.shown_subject_keys, [
    "desc:subject-0",
    "desc:subject-2",
  ]);
  assert.equal(replaced.last_subject_key, "desc:subject-2");
  assert.deepEqual(replaced.model_appearances, { "run-a": 4, "run-b": 4 });
  assert.equal(replaced.shown_image_keys.length, 8);
  assert.equal(new Set(replaced.shown_image_keys).size, 8);
  assert.ok(
    replaced.shown_image_keys.includes("run-a:0:2:0:blind-g2-s0"),
  );
  assert.ok(
    !replaced.shown_image_keys.includes("run-a:0:1:0:blind-g1-s0"),
  );
  assert.deepEqual(replaced.shown_style_keys, [
    "col:0",
    "col:1",
    "col:2",
    "col:3",
  ]);

  const empty = recomputeBlindSessionFromSubmissions(initial, []);
  assert.deepEqual(empty.submissions, []);
  assert.deepEqual(empty.shown_image_keys, []);
  assert.deepEqual(empty.shown_style_keys, []);
  assert.deepEqual(empty.shown_subject_keys, []);
  assert.equal(empty.last_subject_key, null);
  assert.deepEqual(empty.model_appearances, {});
  assert.equal(empty.mode, "model");
  assert.equal(empty.target_run_dir, "run-a");
});

function toggleSlots(
  flow: ReturnType<typeof createInitialPickingFlow>,
  slots: number[],
) {
  return slots.reduce(
    (current, slotIndex) => togglePickingSlot(current, slotIndex),
    flow,
  );
}

test("最多回退一组：初始不可回退，提交后可回退，回退态下拒绝再次回退且无副作用", () => {
  const initialFlow = createInitialPickingFlow();
  const modelFlow = createInitialPickingFlow("model", "run-a");
  assert.equal(modelFlow.session.mode, "model");
  assert.equal(modelFlow.session.target_run_dir, "run-a");
  assert.equal(canRollbackPreviousGroup(initialFlow), false);
  assert.equal(rollbackToPreviousGroup(initialFlow), initialFlow);
  assert.equal(initialFlow.session.submissions.length, 0);
  assert.equal(initialFlow.current_group, null);
  assert.equal(initialFlow.exhausted, false);

  let flow = applyDrawnGroup(initialFlow, makeGroup(0));
  assert.equal(canRollbackPreviousGroup(flow), false);
  assert.equal(rollbackToPreviousGroup(flow), flow);
  flow = togglePickingSlot(flow, 0);
  assert.deepEqual(flow.selected_slots, [0]);

  const firstCommit = commitCurrentGroup(flow, "selected");
  assert.equal(firstCommit.needsDraw, true);
  assert.equal(firstCommit.nextGroupIndex, 1);
  assert.equal(firstCommit.nextFlow.current_group, null);
  assert.equal(firstCommit.nextFlow.selected_slots.length, 0);
  assert.equal(firstCommit.nextFlow.last_submitted_group?.group_index, 0);
  assert.equal(firstCommit.nextFlow.session.submissions.length, 1);
  flow = applyDrawnGroup(firstCommit.nextFlow, makeGroup(1));

  assert.equal(canRollbackPreviousGroup(flow), true);
  flow = togglePickingSlot(flow, 2);
  assert.deepEqual(flow.selected_slots, [2]);

  const rolledBack = rollbackToPreviousGroup(flow);
  assert.notEqual(rolledBack, flow);
  assert.equal(rolledBack.is_editing_previous, true);
  assert.equal(rolledBack.current_group?.group_index, 0);
  assert.deepEqual(rolledBack.selected_slots, [0]);
  assert.equal(rolledBack.exhausted, false);
  assert.deepEqual(rolledBack.stashed_next_group, makeGroup(1));
  assert.equal(rolledBack.stashed_exhausted, false);
  assert.equal(rolledBack.session.submissions.length, 1);
  assert.equal(canRollbackPreviousGroup(rolledBack), false);
  assert.equal(rollbackToPreviousGroup(rolledBack), rolledBack);
  assert.equal(rolledBack.session.submissions.length, 1);
  assert.deepEqual(rolledBack.session.submissions[0]?.selected_slot_indexes, [
    0,
  ]);
});

test("回退改选与多次回退同一组均原地替换并全量重算，不叠加旧记录", () => {
  let flow = createInitialPickingFlow();
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  flow = toggleSlots(applyDrawnGroup(flow, group0), [0]);
  let commit = commitCurrentGroup(flow, "selected");
  flow = applyDrawnGroup(commit.nextFlow, group1);

  flow = rollbackToPreviousGroup(flow);
  assert.equal(flow.is_editing_previous, true);
  flow = togglePickingSlot(flow, 0);
  flow = togglePickingSlot(flow, 2);
  assert.deepEqual(flow.selected_slots, [2]);

  commit = commitCurrentGroup(flow, "selected");
  assert.equal(commit.needsDraw, false);
  assert.equal(commit.nextGroupIndex, 1);
  assert.equal(commit.nextFlow.is_editing_previous, false);
  assert.equal(commit.nextFlow.current_group?.group_index, 1);
  assert.equal(commit.nextFlow.stashed_next_group, null);
  assert.equal(commit.nextFlow.stashed_exhausted, false);
  assert.deepEqual(commit.nextFlow.selected_slots, []);
  flow = commit.nextFlow;

  assert.equal(flow.session.submissions.length, 1);
  const submission0 = flow.session.submissions[0];
  assert.ok(submission0);
  assert.equal(submission0.group_index, 0);
  assert.deepEqual(submission0.selected_slot_indexes, [2]);
  assert.equal(submission0.skipped, false);
  assert.equal(countEffectiveSubmissions(flow.session.submissions), 1);
  assert.deepEqual(flow.session.shown_subject_keys, ["desc:subject-0"]);
  assert.equal(flow.session.shown_image_keys.length, 4);
  assert.deepEqual(flow.session.model_appearances, {
    "run-a": 2,
    "run-b": 2,
  });

  let summary = summarizeComboPreferences(flow.session.submissions);
  assert.equal(summary.length, 4);
  assert.ok(summary.every((entry) => entry.shown_count === 1));
  const col0AfterEdit = summary.find((entry) => entry.style_key === "col:0");
  const col2AfterEdit = summary.find((entry) => entry.style_key === "col:2");
  assert.ok(col0AfterEdit);
  assert.ok(col2AfterEdit);
  assert.equal(col0AfterEdit.selected_count, 0);
  assert.equal(col0AfterEdit.selection_rate, 0);
  assert.deepEqual(col0AfterEdit.selected_subject_keys, []);
  assert.deepEqual(col0AfterEdit.picked_images, []);

  let results = aggregateBlindResults(flow.session.submissions);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0], {
    combo_id: makeComboId("run-a", "col:2"),
    run_dir: "run-a",
    style_key: "col:2",
    y_index: 2,
    selected_subject_keys: ["desc:subject-0"],
    selected_subject_count: 1,
    selected_count: 1,
    shown_count: 1,
    selection_rate: 1,
    first_selected_order: 0,
    picked_images: [stableId("run-a", 2, 0, "blind-g0-s2")],
  });

  flow = rollbackToPreviousGroup(flow);
  assert.equal(flow.is_editing_previous, true);
  assert.equal(flow.current_group?.group_index, 0);
  assert.deepEqual(flow.selected_slots, [2]);
  assert.deepEqual(flow.stashed_next_group, group1);
  flow = toggleSlots(flow, [1, 3]);
  assert.deepEqual(flow.selected_slots, [1, 2, 3]);

  commit = commitCurrentGroup(flow, "selected");
  assert.equal(commit.needsDraw, false);
  flow = commit.nextFlow;
  assert.equal(flow.session.submissions.length, 1);
  assert.deepEqual(flow.session.submissions[0]?.selected_slot_indexes, [
    1, 2, 3,
  ]);
  assert.deepEqual(flow.session.shown_subject_keys, ["desc:subject-0"]);
  summary = summarizeComboPreferences(flow.session.submissions);
  assert.equal(summary.length, 4);
  assert.ok(summary.every((entry) => entry.shown_count === 1));
  const byStyle = new Map(summary.map((entry) => [entry.style_key, entry]));
  assert.equal(byStyle.get("col:0")?.selected_count, 0);
  assert.equal(byStyle.get("col:1")?.selected_count, 1);
  assert.equal(byStyle.get("col:2")?.selected_count, 1);
  assert.equal(byStyle.get("col:3")?.selected_count, 1);
  assert.deepEqual(byStyle.get("col:1")?.picked_images, [
    stableId("run-b", 1, 0, "blind-g0-s1"),
  ]);
  assert.deepEqual(byStyle.get("col:2")?.picked_images, [
    stableId("run-a", 2, 0, "blind-g0-s2"),
  ]);
  assert.deepEqual(byStyle.get("col:3")?.picked_images, [
    stableId("run-b", 3, 0, "blind-g0-s3"),
  ]);

  results = aggregateBlindResults(flow.session.submissions);
  assert.deepEqual(
    results.map((entry) => entry.style_key),
    ["col:1", "col:2", "col:3"],
  );
  assert.deepEqual(
    results.map((entry) => entry.first_selected_order),
    [0, 1, 2],
  );
});

test("回退改选为都不喜欢：旧选中贡献完全移除且不叠加", () => {
  let flow = createInitialPickingFlow();
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  flow = toggleSlots(applyDrawnGroup(flow, group0), [0]);
  let commit = commitCurrentGroup(flow, "selected");
  flow = applyDrawnGroup(commit.nextFlow, group1);

  flow = rollbackToPreviousGroup(flow);
  flow = togglePickingSlot(flow, 2);
  assert.deepEqual(flow.selected_slots, [0, 2]);
  commit = commitCurrentGroup(flow, "dislike_all");
  assert.equal(commit.needsDraw, false);
  flow = commit.nextFlow;

  assert.equal(flow.current_group?.group_index, 1);
  assert.equal(flow.is_editing_previous, false);
  assert.equal(flow.session.submissions.length, 1);
  assert.deepEqual(flow.session.submissions[0]?.selected_slot_indexes, []);
  assert.equal(flow.session.submissions[0]?.skipped, false);
  assert.equal(countEffectiveSubmissions(flow.session.submissions), 1);
  assert.equal(flow.session.shown_subject_keys.length, 1);
  const summary = summarizeComboPreferences(flow.session.submissions);
  assert.equal(summary.length, 4);
  assert.ok(
    summary.every(
      (entry) =>
        entry.shown_count === 1 &&
        entry.selected_count === 0 &&
        entry.selection_rate === 0 &&
        entry.selected_subject_keys.length === 0 &&
        entry.picked_images.length === 0,
    ),
  );
  assert.deepEqual(aggregateBlindResults(flow.session.submissions), []);
});

test("回退改选为跳过：被改组不再计入有效提交，保留更早偏好", () => {
  let flow = createInitialPickingFlow();
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  const group2 = makeGroup(2);
  flow = toggleSlots(applyDrawnGroup(flow, group0), [0]);
  let commit = commitCurrentGroup(flow, "selected");
  flow = applyDrawnGroup(commit.nextFlow, group1);
  flow = toggleSlots(flow, [1, 2]);
  commit = commitCurrentGroup(flow, "selected");
  flow = applyDrawnGroup(commit.nextFlow, group2);

  flow = rollbackToPreviousGroup(flow);
  assert.equal(flow.current_group?.group_index, 1);
  assert.deepEqual(flow.selected_slots, [1, 2]);
  commit = commitCurrentGroup(flow, "skip");
  assert.equal(commit.needsDraw, false);
  flow = commit.nextFlow;

  assert.equal(flow.current_group?.group_index, 2);
  assert.equal(flow.session.submissions.length, 2);
  assert.equal(flow.session.submissions[0]?.skipped, false);
  assert.deepEqual(flow.session.submissions[0]?.selected_slot_indexes, [0]);
  assert.equal(flow.session.submissions[1]?.skipped, true);
  assert.deepEqual(flow.session.submissions[1]?.selected_slot_indexes, []);
  assert.equal(countEffectiveSubmissions(flow.session.submissions), 1);
  assert.deepEqual(flow.session.shown_subject_keys, [
    "desc:subject-0",
    "desc:subject-1",
  ]);
  assert.equal(flow.session.shown_image_keys.length, 8);

  const summary = summarizeComboPreferences(flow.session.submissions);
  assert.equal(summary.length, 4);
  assert.ok(summary.every((entry) => entry.shown_count === 1));
  const byStyle = new Map(summary.map((entry) => [entry.style_key, entry]));
  assert.equal(byStyle.get("col:0")?.selected_count, 1);
  assert.equal(byStyle.get("col:0")?.selection_rate, 1);
  assert.deepEqual(byStyle.get("col:0")?.picked_images, [
    stableId("run-a", 0, 0, "blind-g0-s0"),
  ]);
  for (const styleKey of ["col:1", "col:2", "col:3"]) {
    assert.equal(byStyle.get(styleKey)?.selected_count, 0);
    assert.equal(byStyle.get(styleKey)?.selection_rate, 0);
    assert.deepEqual(byStyle.get(styleKey)?.picked_images, []);
  }
  const results = aggregateBlindResults(flow.session.submissions);
  assert.equal(results.length, 1);
  assert.equal(results[0]?.combo_id, makeComboId("run-a", "col:0"));
  assert.deepEqual(results[0]?.selected_subject_keys, ["desc:subject-0"]);
});

test("回退被跳过的上一组：恢复空选择后改选生效并替换跳过记录", () => {
  let flow = createInitialPickingFlow();
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  const group2 = makeGroup(2);
  flow = toggleSlots(applyDrawnGroup(flow, group0), [0]);
  let commit = commitCurrentGroup(flow, "selected");
  flow = applyDrawnGroup(commit.nextFlow, group1);
  flow = toggleSlots(flow, [0, 1]);
  commit = commitCurrentGroup(flow, "skip");
  flow = applyDrawnGroup(commit.nextFlow, group2);

  flow = rollbackToPreviousGroup(flow);
  assert.equal(flow.current_group?.group_index, 1);
  assert.deepEqual(flow.selected_slots, []);
  flow = toggleSlots(flow, [3]);
  commit = commitCurrentGroup(flow, "selected");
  assert.equal(commit.needsDraw, false);
  flow = commit.nextFlow;

  assert.equal(flow.current_group?.group_index, 2);
  assert.equal(flow.session.submissions.length, 2);
  assert.equal(flow.session.submissions[1]?.skipped, false);
  assert.deepEqual(flow.session.submissions[1]?.selected_slot_indexes, [3]);
  assert.equal(countEffectiveSubmissions(flow.session.submissions), 2);
  assert.deepEqual(flow.session.shown_subject_keys, [
    "desc:subject-0",
    "desc:subject-1",
  ]);

  const summary = summarizeComboPreferences(flow.session.submissions);
  assert.equal(summary.length, 4);
  assert.ok(summary.every((entry) => entry.shown_count === 2));
  const byStyle = new Map(summary.map((entry) => [entry.style_key, entry]));
  const col0 = byStyle.get("col:0");
  const col3 = byStyle.get("col:3");
  assert.ok(col0);
  assert.ok(col3);
  assert.equal(col0.selected_count, 1);
  assert.equal(col0.selection_rate, 0.5);
  assert.deepEqual(col0.selected_subject_keys, ["desc:subject-0"]);
  assert.deepEqual(col0.picked_images, [stableId("run-a", 0, 0, "blind-g0-s0")]);
  assert.equal(col3.selected_count, 1);
  assert.equal(col3.selection_rate, 0.5);
  assert.deepEqual(col3.selected_subject_keys, ["desc:subject-1"]);
  assert.deepEqual(col3.picked_images, [
    stableId("run-b", 3, 1, "blind-g1-s3"),
  ]);
  for (const styleKey of ["col:1", "col:2"]) {
    assert.equal(byStyle.get(styleKey)?.selected_count, 0);
    assert.equal(byStyle.get(styleKey)?.selection_rate, 0);
  }

  const results = aggregateBlindResults(flow.session.submissions);
  assert.deepEqual(
    results.map((entry) => entry.combo_id),
    [makeComboId("run-a", "col:0"), makeComboId("run-b", "col:3")],
  );
  assert.deepEqual(
    results.map((entry) => entry.first_selected_order),
    [0, 1],
  );
});

test("回退不改组已展示未提交的下一组，提交仅计一次且耗尽态可回退恢复", () => {
  let flow = createInitialPickingFlow();
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  const group1Snapshot = makeGroup(1);
  flow = toggleSlots(applyDrawnGroup(flow, group0), [0]);
  let commit = commitCurrentGroup(flow, "selected");
  flow = applyDrawnGroup(commit.nextFlow, group1);

  flow = rollbackToPreviousGroup(flow);
  assert.deepEqual(flow.stashed_next_group, group1Snapshot);
  flow = toggleSlots(flow, [0]);
  flow = togglePickingSlot(flow, 2);
  assert.deepEqual(flow.selected_slots, [2]);
  commit = commitCurrentGroup(flow, "selected");
  assert.equal(commit.needsDraw, false);
  flow = commit.nextFlow;

  assert.deepEqual(flow.current_group, group1Snapshot);
  assert.equal(flow.exhausted, false);
  assert.equal(flow.stashed_next_group, null);
  assert.equal(flow.stashed_exhausted, false);
  assert.deepEqual(flow.selected_slots, []);
  assert.equal(flow.session.submissions.length, 1);
  assert.deepEqual(flow.session.submissions[0]?.selected_slot_indexes, [2]);

  flow = toggleSlots(flow, [0]);
  commit = commitCurrentGroup(flow, "selected");
  assert.equal(commit.needsDraw, true);
  assert.equal(commit.nextGroupIndex, 2);
  flow = applyExhaustedDraw(commit.nextFlow);
  assert.equal(flow.exhausted, true);
  assert.equal(flow.current_group, null);
  assert.equal(flow.session.submissions.length, 2);
  assert.equal(countEffectiveSubmissions(flow.session.submissions), 2);
  assert.deepEqual(flow.session.submissions[1]?.selected_slot_indexes, [0]);

  let results = aggregateBlindResults(flow.session.submissions);
  assert.deepEqual(
    results.map((entry) => entry.combo_id),
    [makeComboId("run-a", "col:2"), makeComboId("run-a", "col:0")],
  );
  assert.deepEqual(
    results.map((entry) => entry.first_selected_order),
    [0, 1],
  );
  const col2 = results.find((entry) => entry.style_key === "col:2");
  const col0 = results.find((entry) => entry.style_key === "col:0");
  assert.ok(col2);
  assert.ok(col0);
  assert.equal(col2.shown_count, 2);
  assert.equal(col2.selected_count, 1);
  assert.equal(col2.selection_rate, 0.5);
  assert.deepEqual(col2.picked_images, [stableId("run-a", 2, 0, "blind-g0-s2")]);
  assert.equal(col0.shown_count, 2);
  assert.equal(col0.selected_count, 1);
  assert.equal(col0.selection_rate, 0.5);
  assert.deepEqual(col0.picked_images, [stableId("run-a", 0, 1, "blind-g1-s0")]);

  assert.equal(canRollbackPreviousGroup(flow), true);
  flow = rollbackToPreviousGroup(flow);
  assert.equal(flow.exhausted, false);
  assert.equal(flow.is_editing_previous, true);
  assert.equal(flow.current_group?.group_index, 1);
  assert.deepEqual(flow.selected_slots, [0]);
  assert.equal(flow.stashed_next_group, null);
  assert.equal(flow.stashed_exhausted, true);
  assert.equal(flow.session.submissions.length, 2);

  flow = togglePickingSlot(flow, 0);
  flow = togglePickingSlot(flow, 1);
  assert.deepEqual(flow.selected_slots, [1]);
  commit = commitCurrentGroup(flow, "selected");
  assert.equal(commit.needsDraw, false);
  flow = commit.nextFlow;

  assert.equal(flow.exhausted, true);
  assert.equal(flow.current_group, null);
  assert.equal(flow.is_editing_previous, false);
  assert.equal(flow.stashed_exhausted, false);
  assert.equal(flow.stashed_next_group, null);
  assert.equal(flow.session.submissions.length, 2);
  assert.deepEqual(flow.session.submissions[1]?.selected_slot_indexes, [1]);
  assert.equal(countEffectiveSubmissions(flow.session.submissions), 2);

  results = aggregateBlindResults(flow.session.submissions);
  assert.deepEqual(
    results.map((entry) => entry.combo_id),
    [makeComboId("run-a", "col:2"), makeComboId("run-b", "col:1")],
  );
  assert.deepEqual(
    results.map((entry) => entry.first_selected_order),
    [0, 1],
  );
  const col1 = results.find((entry) => entry.style_key === "col:1");
  assert.ok(col1);
  assert.equal(col1.shown_count, 2);
  assert.equal(col1.selected_count, 1);
  assert.equal(col1.selection_rate, 0.5);
  assert.deepEqual(col1.selected_subject_keys, ["desc:subject-1"]);
  assert.deepEqual(col1.picked_images, [stableId("run-b", 1, 1, "blind-g1-s1")]);
  assert.equal(results.some((entry) => entry.style_key === "col:0"), false);
});

test("连续多组中穿插零选中、都不喜欢与跳过不会重置此前偏好", () => {
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  const group2 = makeGroup(2);
  const group3 = makeGroup(3);
  const group4 = makeGroup(4);
  const initial = createInitialBlindSession();
  let state = recordBlindGroupSubmission(initial, group0, [0]);
  state = recordBlindGroupSubmission(state, group1, []);
  state = recordBlindGroupSubmission(state, group2, [0, 2], {
    action: "dislike_all",
  });
  state = recordBlindGroupSubmission(state, group3, [2], { action: "skip" });
  state = recordBlindGroupSubmission(state, group4, [0, 2]);

  assert.equal(state.submissions.length, 5);
  assert.equal(countEffectiveSubmissions(state.submissions), 4);
  const summary = summarizeComboPreferences(state.submissions);
  assert.equal(summary.length, 4);
  const byStyle = new Map(summary.map((entry) => [entry.style_key, entry]));
  assert.ok(summary.every((entry) => entry.shown_count === 4));

  const col0 = byStyle.get("col:0");
  const col1 = byStyle.get("col:1");
  const col2 = byStyle.get("col:2");
  const col3 = byStyle.get("col:3");
  assert.ok(col0);
  assert.ok(col1);
  assert.ok(col2);
  assert.ok(col3);
  assert.equal(col0.selected_count, 2);
  assert.equal(col0.selected_subject_count, 2);
  assert.deepEqual(col0.selected_subject_keys, [
    "desc:subject-0",
    "desc:subject-4",
  ]);
  assert.equal(col0.selection_rate, 0.5);
  assert.equal(col0.first_selected_order, 0);
  assert.deepEqual(col0.picked_images, [
    stableId("run-a", 0, 0, "blind-g0-s0"),
    stableId("run-a", 0, 4, "blind-g4-s0"),
  ]);

  assert.equal(col2.selected_count, 1);
  assert.equal(col2.selected_subject_count, 1);
  assert.deepEqual(col2.selected_subject_keys, ["desc:subject-4"]);
  assert.equal(col2.selection_rate, 0.25);
  assert.equal(col2.first_selected_order, 1);
  assert.deepEqual(col2.picked_images, [
    stableId("run-a", 2, 4, "blind-g4-s2"),
  ]);

  for (const entry of [col1, col3]) {
    assert.equal(entry.selected_count, 0);
    assert.equal(entry.selected_subject_count, 0);
    assert.equal(entry.selection_rate, 0);
    assert.deepEqual(entry.selected_subject_keys, []);
    assert.deepEqual(entry.picked_images, []);
  }

  const results = aggregateBlindResults(state.submissions);
  assert.deepEqual(
    results.map((entry) => entry.combo_id),
    [makeComboId("run-a", "col:0"), makeComboId("run-a", "col:2")],
  );
  assert.equal(results[0]?.selected_count, 2);
  assert.equal(results[0]?.shown_count, 4);
  assert.equal(results[0]?.selection_rate, 0.5);
  assert.equal(results[1]?.selected_count, 1);
  assert.equal(results[1]?.shown_count, 4);
  assert.equal(results[1]?.selection_rate, 0.25);
});

test("回退编辑态未重新提交时仍保留上一组原记录用于揭晓", () => {
  let flow = createInitialPickingFlow();
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  flow = toggleSlots(applyDrawnGroup(flow, group0), [0]);
  const commit = commitCurrentGroup(flow, "selected");
  flow = applyDrawnGroup(commit.nextFlow, group1);

  flow = rollbackToPreviousGroup(flow);
  flow = togglePickingSlot(flow, 0);
  flow = togglePickingSlot(flow, 2);
  assert.deepEqual(flow.selected_slots, [2]);
  assert.equal(flow.session.submissions.length, 1);
  assert.deepEqual(flow.session.submissions[0]?.selected_slot_indexes, [0]);

  const results = aggregateBlindResults(flow.session.submissions);
  assert.equal(results.length, 1);
  assert.equal(results[0]?.style_key, "col:0");
  assert.equal(countEffectiveSubmissions(flow.session.submissions), 1);
});
