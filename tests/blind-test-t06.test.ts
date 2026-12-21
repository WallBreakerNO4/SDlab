import assert from "node:assert/strict";
import test from "node:test";

import {
  isBlindAnonymousSummary,
  makeComboId,
  type BlindCandidateCard,
  type BlindGroup,
  type BlindInviteConfig,
} from "../lib/blind-test/types";
import type { CommitBlindGroupOptions } from "../lib/blind-test/session";
import {
  DEFAULT_BLIND_INVITE_CONFIG,
  applyDrawnGroup,
  applyExhaustedDraw,
  canRollbackPreviousGroup,
  commitCurrentGroup,
  computeBlindAnonymousSummary,
  createInitialBlindSession,
  createInitialPickingFlow,
  getNextBlindInviteMilestone,
  isBlindFlowRevealed,
  isBlindInviteMilestone,
  lockBlindFlowAsRevealed,
  normalizeBlindInviteConfig,
  recomputeBlindSessionFromSubmissions,
  recordBlindGroupSubmission,
  rollbackToPreviousGroup,
  shouldTriggerBlindInvite,
  togglePickingSlot,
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

function toggleSlots(
  flow: ReturnType<typeof createInitialPickingFlow>,
  slots: number[],
) {
  return slots.reduce(
    (current, slotIndex) => togglePickingSlot(current, slotIndex),
    flow,
  );
}

function runCommittedGroups(
  count: number,
  options?: { inviteConfig?: Partial<BlindInviteConfig> },
) {
  let flow = createInitialPickingFlow();
  const inviteResults: Array<{
    completed: number;
    shouldInvite: boolean;
    milestone: number | null;
  }> = [];
  const commitOptions: CommitBlindGroupOptions | undefined = options?.inviteConfig
    ? { inviteConfig: options.inviteConfig }
    : undefined;
  for (let groupIndex = 0; groupIndex < count; groupIndex += 1) {
    flow = toggleSlots(applyDrawnGroup(flow, makeGroup(groupIndex)), [0]);
    const commit = commitCurrentGroup(flow, "selected", commitOptions);
    inviteResults.push({
      completed: groupIndex + 1,
      shouldInvite: commit.shouldTriggerInvite,
      milestone: commit.inviteMilestone,
    });
    flow = commit.nextFlow;
  }
  return { flow, inviteResults };
}

test("阶段邀请节奏：默认第 10、15、20 组触发，1～9 与 11～14 不触发", () => {
  assert.deepEqual({ ...DEFAULT_BLIND_INVITE_CONFIG }, {
    initial_invite_groups: 10,
    subsequent_invite_interval: 5,
  });

  for (let completed = 0; completed <= 9; completed += 1) {
    assert.equal(isBlindInviteMilestone(completed), false);
  }
  assert.equal(isBlindInviteMilestone(10), true);
  for (let completed = 11; completed <= 14; completed += 1) {
    assert.equal(isBlindInviteMilestone(completed), false);
  }
  assert.equal(isBlindInviteMilestone(15), true);
  assert.equal(isBlindInviteMilestone(16), false);
  assert.equal(isBlindInviteMilestone(20), true);

  assert.equal(getNextBlindInviteMilestone(0), 10);
  assert.equal(getNextBlindInviteMilestone(9), 10);
  assert.equal(getNextBlindInviteMilestone(10), 15);
  assert.equal(getNextBlindInviteMilestone(14), 15);
  assert.equal(getNextBlindInviteMilestone(15), 20);

  const { flow, inviteResults } = runCommittedGroups(20);
  for (const result of inviteResults) {
    const expected =
      result.completed === 10 ||
      result.completed === 15 ||
      result.completed === 20;
    assert.equal(
      result.shouldInvite,
      expected,
      `第 ${result.completed} 组邀请判定`,
    );
    assert.equal(result.milestone, expected ? result.completed : null);
  }
  assert.deepEqual(flow.handled_invite_milestones, [10, 15, 20]);
  assert.equal(flow.status, "picking");
});

test("阶段邀请支持自定义可调配置（initial=4, interval=3 → 4,7,10）", () => {
  const config = { initial_invite_groups: 4, subsequent_invite_interval: 3 };
  assert.equal(isBlindInviteMilestone(3, config), false);
  assert.equal(isBlindInviteMilestone(4, config), true);
  assert.equal(isBlindInviteMilestone(5, config), false);
  assert.equal(isBlindInviteMilestone(7, config), true);
  assert.equal(isBlindInviteMilestone(10, config), true);
  assert.equal(getNextBlindInviteMilestone(0, config), 4);
  assert.equal(getNextBlindInviteMilestone(4, config), 7);
  assert.equal(getNextBlindInviteMilestone(8, config), 10);

  const { flow, inviteResults } = runCommittedGroups(10, {
    inviteConfig: config,
  });
  const invitedAt = inviteResults
    .filter((result) => result.shouldInvite)
    .map((result) => result.milestone);
  assert.deepEqual(invitedAt, [4, 7, 10]);
  assert.deepEqual(flow.handled_invite_milestones, [4, 7, 10]);

  assert.deepEqual(
    normalizeBlindInviteConfig({
      initial_invite_groups: 0,
      subsequent_invite_interval: -2,
    }),
    { initial_invite_groups: 1, subsequent_invite_interval: 1 },
  );
  assert.deepEqual(
    normalizeBlindInviteConfig({
      initial_invite_groups: 6.9,
      subsequent_invite_interval: 2.2,
    }),
    { initial_invite_groups: 6, subsequent_invite_interval: 2 },
  );
  assert.deepEqual(normalizeBlindInviteConfig(), {
    initial_invite_groups: 10,
    subsequent_invite_interval: 5,
  });
});

test("第 10 组触发邀请后回退修改第 10 组不重复触发，后续第 15 组仍正常触发", () => {
  const { flow: afterTen, inviteResults } = runCommittedGroups(10);
  assert.equal(inviteResults[9]?.shouldInvite, true);
  assert.equal(inviteResults[9]?.milestone, 10);
  assert.deepEqual(afterTen.handled_invite_milestones, [10]);

  let flow = applyDrawnGroup(afterTen, makeGroup(10));
  flow = togglePickingSlot(flow, 0);
  assert.equal(canRollbackPreviousGroup(flow), true);

  flow = rollbackToPreviousGroup(flow);
  assert.equal(flow.is_editing_previous, true);
  assert.equal(flow.current_group?.group_index, 9);

  flow = togglePickingSlot(flow, 0);
  flow = togglePickingSlot(flow, 2);
  assert.deepEqual(flow.selected_slots, [2]);

  const rollbackCommit = commitCurrentGroup(flow, "selected");
  assert.equal(rollbackCommit.shouldTriggerInvite, false);
  assert.equal(rollbackCommit.inviteMilestone, null);
  assert.equal(rollbackCommit.nextFlow.is_editing_previous, false);
  assert.equal(rollbackCommit.nextFlow.session.submissions.length, 10);
  assert.deepEqual(rollbackCommit.nextFlow.handled_invite_milestones, [10]);
  assert.equal(rollbackCommit.nextFlow.current_group?.group_index, 10);
  flow = rollbackCommit.nextFlow;

  const eleventhCommit = commitCurrentGroup(flow, "selected");
  assert.equal(eleventhCommit.shouldTriggerInvite, false);
  assert.equal(eleventhCommit.inviteMilestone, null);
  assert.equal(eleventhCommit.nextFlow.session.submissions.length, 11);
  flow = eleventhCommit.nextFlow;
  assert.equal(canRollbackPreviousGroup(flow), true);

  const middleInvites: Array<number | null> = [];
  for (let groupIndex = 11; groupIndex < 14; groupIndex += 1) {
    flow = toggleSlots(applyDrawnGroup(flow, makeGroup(groupIndex)), [0]);
    const commit = commitCurrentGroup(flow, "selected");
    middleInvites.push(commit.inviteMilestone);
    assert.equal(commit.shouldTriggerInvite, false);
    flow = commit.nextFlow;
  }
  assert.deepEqual(middleInvites, [null, null, null]);

  flow = toggleSlots(applyDrawnGroup(flow, makeGroup(14)), [0]);
  const fifteenthCommit = commitCurrentGroup(flow, "selected");
  assert.equal(fifteenthCommit.shouldTriggerInvite, true);
  assert.equal(fifteenthCommit.inviteMilestone, 15);
  assert.deepEqual(fifteenthCommit.nextFlow.handled_invite_milestones, [10, 15]);

  flow = fifteenthCommit.nextFlow;
  assert.deepEqual(
    shouldTriggerBlindInvite(flow),
    { shouldInvite: false, milestone: null },
  );
});

test("shouldTriggerBlindInvite 对已处理里程碑、回退编辑与揭晓态均不触发", () => {
  const { flow: afterTen } = runCommittedGroups(10);
  assert.deepEqual(shouldTriggerBlindInvite(afterTen), {
    shouldInvite: false,
    milestone: null,
  });

  const freshTen = {
    ...afterTen,
    handled_invite_milestones: [],
  };
  assert.deepEqual(shouldTriggerBlindInvite(freshTen), {
    shouldInvite: true,
    milestone: 10,
  });
  assert.deepEqual(
    shouldTriggerBlindInvite(freshTen, { isRollbackEdit: true }),
    { shouldInvite: false, milestone: null },
  );

  const revealed = lockBlindFlowAsRevealed(freshTen);
  assert.deepEqual(shouldTriggerBlindInvite(revealed), {
    shouldInvite: false,
    milestone: null,
  });
});

test("匿名摘要：看过的唯一图片数含跳过整组、回退替换不重复累加且未提交组不计入", () => {
  const initial = createInitialBlindSession();
  const group0 = makeGroup(0);
  const group1 = makeGroup(1);
  const group2 = makeGroup(2);

  const state0 = recordBlindGroupSubmission(initial, group0, [0]);
  const state1 = recordBlindGroupSubmission(state0, group1, [], {
    action: "skip",
  });
  const state2 = recordBlindGroupSubmission(state1, group2, [1]);

  const summary = computeBlindAnonymousSummary(state2.submissions);
  assert.deepEqual(summary, {
    viewed_images_count: 12,
    selected_combo_count: 2,
    repeated_combo_count: 0,
    completed_groups_count: 3,
    effective_groups_count: 2,
    has_selections: true,
  });

  const uncommittedFirst = computeBlindAnonymousSummary(state0.submissions);
  assert.deepEqual(uncommittedFirst, {
    viewed_images_count: 4,
    selected_combo_count: 1,
    repeated_combo_count: 0,
    completed_groups_count: 1,
    effective_groups_count: 1,
    has_selections: true,
  });

  const replacedGroup2 = recordBlindGroupSubmission(
    createInitialBlindSession(),
    group2,
    [2],
  );
  const recomputed = recomputeBlindSessionFromSubmissions(initial, [
    state2.submissions[0]!,
    state2.submissions[1]!,
    replacedGroup2.submissions[0]!,
  ]);
  assert.deepEqual(computeBlindAnonymousSummary(recomputed.submissions), {
    viewed_images_count: 12,
    selected_combo_count: 2,
    repeated_combo_count: 0,
    completed_groups_count: 3,
    effective_groups_count: 2,
    has_selections: true,
  });

  const skippedOnly = recordBlindGroupSubmission(initial, group0, [0, 1], {
    action: "skip",
  });
  assert.deepEqual(computeBlindAnonymousSummary(skippedOnly.submissions), {
    viewed_images_count: 4,
    selected_combo_count: 0,
    repeated_combo_count: 0,
    completed_groups_count: 1,
    effective_groups_count: 0,
    has_selections: false,
  });

  assert.deepEqual(computeBlindAnonymousSummary([]), {
    viewed_images_count: 0,
    selected_combo_count: 0,
    repeated_combo_count: 0,
    completed_groups_count: 0,
    effective_groups_count: 0,
    has_selections: false,
  });
});

test("匿名摘要：零选中（都不喜欢/不勾选/跳过）has_selections 为 false", () => {
  const initial = createInitialBlindSession();
  let state = recordBlindGroupSubmission(initial, makeGroup(0), [1], {
    action: "dislike_all",
  });
  state = recordBlindGroupSubmission(state, makeGroup(1), []);
  state = recordBlindGroupSubmission(state, makeGroup(2), [2], {
    action: "skip",
  });

  const summary = computeBlindAnonymousSummary(state.submissions);
  assert.equal(summary.selected_combo_count, 0);
  assert.equal(summary.repeated_combo_count, 0);
  assert.equal(summary.has_selections, false);
  assert.equal(summary.completed_groups_count, 3);
  assert.equal(summary.effective_groups_count, 2);
  assert.equal(summary.viewed_images_count, 12);
});

test("匿名摘要：反复选中按不同题材组合计一次，同题材多次/三题材均只计一次", () => {
  const initial = createInitialBlindSession();
  const sameSubjectGroup0 = makeGroup(0, "desc:sub-a");
  const sameSubjectGroup1 = makeGroup(1, "desc:sub-a");
  let state = recordBlindGroupSubmission(initial, sameSubjectGroup0, [0]);
  state = recordBlindGroupSubmission(state, sameSubjectGroup1, [0]);

  const sameSubjectSummary = computeBlindAnonymousSummary(state.submissions);
  assert.equal(sameSubjectSummary.selected_combo_count, 1);
  assert.equal(sameSubjectSummary.repeated_combo_count, 0);

  state = recordBlindGroupSubmission(state, makeGroup(2, "desc:sub-b"), [0]);
  const twoSubjectsSummary = computeBlindAnonymousSummary(state.submissions);
  assert.equal(twoSubjectsSummary.selected_combo_count, 1);
  assert.equal(twoSubjectsSummary.repeated_combo_count, 1);

  state = recordBlindGroupSubmission(state, makeGroup(3, "desc:sub-c"), [0]);
  const threeSubjectsSummary = computeBlindAnonymousSummary(state.submissions);
  assert.equal(threeSubjectsSummary.selected_combo_count, 1);
  assert.equal(threeSubjectsSummary.repeated_combo_count, 1);
  assert.equal(threeSubjectsSummary.has_selections, true);
});

test("匿名摘要：同画师串跨两个不同模型是不同组合，各选 1 题材不算反复选中", () => {
  const initial = createInitialBlindSession();
  const modelASpec = [
    { runDir: "run-a", styleKey: "col:0", yIndex: 0 },
  ] as const;
  const modelBSpec = [
    { runDir: "run-b", styleKey: "col:0", yIndex: 0 },
  ] as const;

  let state = recordBlindGroupSubmission(
    initial,
    makeGroup(0, "desc:sub-a", modelASpec),
    [0],
  );
  state = recordBlindGroupSubmission(
    state,
    makeGroup(1, "desc:sub-b", modelBSpec),
    [0],
  );

  const summary = computeBlindAnonymousSummary(state.submissions);
  assert.equal(summary.selected_combo_count, 2);
  assert.equal(summary.repeated_combo_count, 0);
  assert.equal(summary.has_selections, true);

  state = recordBlindGroupSubmission(
    state,
    makeGroup(2, "desc:sub-c", modelASpec),
    [0],
  );
  const withRepeat = computeBlindAnonymousSummary(state.submissions);
  assert.equal(withRepeat.selected_combo_count, 2);
  assert.equal(withRepeat.repeated_combo_count, 1);
});

test("匿名摘要：回退取消第二题材选中后反复选中数随之减少", () => {
  let flow = createInitialPickingFlow();
  flow = toggleSlots(
    applyDrawnGroup(flow, makeGroup(0, "desc:sub-a")),
    [0],
  );
  flow = commitCurrentGroup(flow, "selected").nextFlow;

  flow = toggleSlots(
    applyDrawnGroup(flow, makeGroup(1, "desc:sub-b")),
    [0],
  );
  flow = commitCurrentGroup(flow, "selected").nextFlow;

  const beforeRollback = computeBlindAnonymousSummary(flow.session.submissions);
  assert.equal(beforeRollback.selected_combo_count, 1);
  assert.equal(beforeRollback.repeated_combo_count, 1);
  assert.equal(beforeRollback.viewed_images_count, 8);

  flow = applyDrawnGroup(flow, makeGroup(2, "desc:sub-c"));
  flow = rollbackToPreviousGroup(flow);
  assert.equal(flow.current_group?.group_index, 1);
  flow = togglePickingSlot(flow, 0);
  flow = togglePickingSlot(flow, 2);
  assert.deepEqual(flow.selected_slots, [2]);
  const rollbackCommit = commitCurrentGroup(flow, "selected");
  assert.equal(rollbackCommit.shouldTriggerInvite, false);
  flow = rollbackCommit.nextFlow;

  const afterRollback = computeBlindAnonymousSummary(flow.session.submissions);
  assert.equal(afterRollback.completed_groups_count, 2);
  assert.equal(afterRollback.effective_groups_count, 2);
  assert.equal(afterRollback.viewed_images_count, 8);
  assert.equal(afterRollback.selected_combo_count, 2);
  assert.equal(afterRollback.repeated_combo_count, 0);
  assert.equal(afterRollback.has_selections, true);
});

test("匿名摘要白名单守卫与 JSON 序列化不泄漏来源识别字段", () => {
  const valid = {
    viewed_images_count: 12,
    selected_combo_count: 2,
    repeated_combo_count: 1,
    completed_groups_count: 3,
    effective_groups_count: 2,
    has_selections: true,
  };
  assert.equal(isBlindAnonymousSummary(valid), true);
  assert.equal(
    isBlindAnonymousSummary({ ...valid, has_selections: false }),
    true,
  );

  assert.equal(isBlindAnonymousSummary(null), false);
  assert.equal(isBlindAnonymousSummary("summary"), false);
  assert.equal(isBlindAnonymousSummary([]), false);
  assert.equal(
    isBlindAnonymousSummary({
      viewed_images_count: 12,
      selected_combo_count: 2,
      repeated_combo_count: 1,
      completed_groups_count: 3,
      effective_groups_count: 2,
    }),
    false,
  );
  for (const extraKey of [
    "model_name",
    "run_dir",
    "style_key",
    "artist_label",
    "combo_id",
    "unknown",
  ]) {
    assert.equal(
      isBlindAnonymousSummary({ ...valid, [extraKey]: "leak" }),
      false,
      `应拒绝额外键 ${extraKey}`,
    );
  }
  for (const badCount of [-1, 1.5, "3", null, undefined, Number.NaN]) {
    assert.equal(
      isBlindAnonymousSummary({ ...valid, viewed_images_count: badCount }),
      false,
    );
  }
  assert.equal(
    isBlindAnonymousSummary({ ...valid, has_selections: "true" }),
    false,
  );

  let state = recordBlindGroupSubmission(
    createInitialBlindSession(),
    makeGroup(0, "desc:sub-a"),
    [0],
  );
  state = recordBlindGroupSubmission(state, makeGroup(1, "desc:sub-b"), [0]);
  const summary = computeBlindAnonymousSummary(state.submissions);
  assert.equal(isBlindAnonymousSummary(summary), true);
  assert.deepEqual(Object.keys(summary).sort(), [
    "completed_groups_count",
    "effective_groups_count",
    "has_selections",
    "repeated_combo_count",
    "selected_combo_count",
    "viewed_images_count",
  ]);
  const serialized = JSON.stringify(summary);
  for (const forbidden of [
    "model_name",
    "run_dir",
    "style_key",
    "artist_label",
    "combo_id",
    "run-a",
    "run-b",
    "col:0",
    "blind-g",
  ]) {
    assert.equal(
      serialized.includes(forbidden),
      false,
      `摘要 JSON 不应包含 ${forbidden}`,
    );
  }
});

test("正式揭晓后锁定对局：状态清空且所有变更入口拒绝修改", () => {
  const initial = createInitialPickingFlow();
  assert.equal(initial.status, "picking");
  assert.deepEqual(initial.handled_invite_milestones, []);
  assert.equal(isBlindFlowRevealed(initial), false);

  const { flow } = runCommittedGroups(10);
  const locked = lockBlindFlowAsRevealed(flow);
  assert.notEqual(locked, flow);
  assert.equal(isBlindFlowRevealed(locked), true);
  assert.equal(locked.status, "revealed");
  assert.equal(locked.current_group, null);
  assert.deepEqual(locked.selected_slots, []);
  assert.equal(locked.last_submitted_group, null);
  assert.equal(locked.is_editing_previous, false);
  assert.equal(locked.stashed_next_group, null);
  assert.equal(locked.stashed_exhausted, false);
  assert.deepEqual(locked.session.submissions, flow.session.submissions);
  assert.deepEqual(locked.handled_invite_milestones, [10]);

  assert.equal(canRollbackPreviousGroup(locked), false);
  assert.equal(rollbackToPreviousGroup(locked), locked);

  const toggled = togglePickingSlot(locked, 1);
  assert.equal(toggled, locked);
  assert.deepEqual(toggled.selected_slots, []);

  const drawn = applyDrawnGroup(locked, makeGroup(20));
  assert.equal(drawn, locked);
  assert.equal(drawn.current_group, null);

  const exhausted = applyExhaustedDraw(locked);
  assert.equal(exhausted, locked);
  assert.equal(exhausted.exhausted, false);

  const forcedWithGroup = { ...locked, current_group: makeGroup(20) };
  const commit = commitCurrentGroup(forcedWithGroup, "selected");
  assert.equal(commit.nextFlow, forcedWithGroup);
  assert.equal(commit.needsDraw, false);
  assert.equal(commit.nextGroupIndex, 10);
  assert.equal(commit.shouldTriggerInvite, false);
  assert.equal(commit.inviteMilestone, null);
  assert.deepEqual(commit.nextFlow.session.submissions, flow.session.submissions);
});
