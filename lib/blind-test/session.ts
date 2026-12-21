import {
  parseComboId,
  serializeStableImageId,
  type BlindAnonymousSummary,
  type BlindGroup,
  type BlindGroupSubmission,
  type BlindGroupSubmissionAction,
  type BlindInviteConfig,
  type BlindPickingFlowState,
  type BlindRankedCombo,
  type BlindRelatedModelMatch,
  type BlindSessionState,
  type BlindSubmissionKind,
  type BlindTestMode,
  type BlindViewerVisibility,
  type StableImageId,
} from "./types";
import { isVisibilityNarrower, isVisibilityWider } from "./visibility";

export type { BlindPickingFlowState } from "./types";

function isSlotIndex(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 3
  );
}

function cloneStableImageId(id: StableImageId): StableImageId {
  return {
    run_dir: id.run_dir,
    y_index: id.y_index,
    x_index: id.x_index,
    batch_index: id.batch_index,
    cache_key: id.cache_key,
  };
}

export interface CreateBlindSessionOptions {
  excludeNsfwInSession?: boolean;
}

export function createInitialBlindSession(
  mode: BlindTestMode = "free",
  targetRunDir: string | null = null,
  options?: CreateBlindSessionOptions,
): BlindSessionState {
  const excludeNsfwField =
    options?.excludeNsfwInSession === undefined
      ? {}
      : { exclude_nsfw_in_session: options.excludeNsfwInSession };
  return {
    mode,
    target_run_dir: mode === "model" ? targetRunDir : null,
    ...excludeNsfwField,
    submissions: [],
    shown_image_keys: [],
    shown_style_keys: [],
    shown_subject_keys: [],
    last_subject_key: null,
    model_appearances: {},
  };
}

export function toggleSlotSelection(
  selected: number[],
  slotIndex: number,
): number[] {
  const valid = new Set(
    selected.filter((value): value is number => isSlotIndex(value)),
  );
  if (isSlotIndex(slotIndex)) {
    if (valid.has(slotIndex)) {
      valid.delete(slotIndex);
    } else {
      valid.add(slotIndex);
    }
  }
  return [...valid].sort((a, b) => a - b);
}

export interface RecordBlindGroupSubmissionOptions {
  skipped?: boolean;
  action?: BlindGroupSubmissionAction;
}

export function getSubmissionKind(
  submission: BlindGroupSubmission,
): BlindSubmissionKind {
  return submission.skipped === true ? "skipped" : "effective";
}

export function isEffectiveSubmission(
  submission: BlindGroupSubmission,
): boolean {
  return submission.skipped !== true && submission.incomplete !== true;
}

export function countEffectiveSubmissions(
  submissions: BlindGroupSubmission[],
): number {
  let count = 0;
  for (const submission of submissions) {
    if (isEffectiveSubmission(submission)) count += 1;
  }
  return count;
}

export function cloneSubmission(
  submission: BlindGroupSubmission,
): BlindGroupSubmission {
  const cloned: BlindGroupSubmission = {
    group_index: submission.group_index,
    subject_key: submission.subject_key,
    candidates: submission.candidates.map((candidate) => ({
      slot_index: candidate.slot_index,
      combo_id: candidate.combo_id,
      stable_id: cloneStableImageId(candidate.stable_id),
    })),
    selected_slot_indexes: [...submission.selected_slot_indexes],
  };
  if (submission.skipped !== undefined) {
    cloned.skipped = submission.skipped;
  }
  if (submission.incomplete !== undefined) {
    cloned.incomplete = submission.incomplete;
  }
  return cloned;
}

export function recordBlindGroupSubmission(
  state: BlindSessionState,
  group: BlindGroup,
  selectedSlotIndexes: number[],
  options?: RecordBlindGroupSubmissionOptions,
): BlindSessionState {
  const isSkipped =
    options?.skipped === true || options?.action === "skip";
  const isDislikeAll = !isSkipped && options?.action === "dislike_all";
  const availableSlots = new Set(
    group.candidates.map((candidate) => candidate.slot_index),
  );
  const normalizedSelected =
    isSkipped || isDislikeAll
      ? []
      : [
          ...new Set(
            selectedSlotIndexes.filter(
              (slotIndex) =>
                isSlotIndex(slotIndex) && availableSlots.has(slotIndex),
            ),
          ),
        ].sort((a, b) => a - b);

  const submission: BlindGroupSubmission = {
    group_index: group.group_index,
    subject_key: group.subject_key,
    candidates: group.candidates.map((candidate) => ({
      slot_index: candidate.slot_index,
      combo_id: candidate.combo_id,
      stable_id: cloneStableImageId(candidate.stable_id),
    })),
    selected_slot_indexes: normalizedSelected,
    skipped: isSkipped,
  };

  const shownImageKeys = [...state.shown_image_keys];
  const shownImageKeySet = new Set(shownImageKeys);
  const shownStyleKeys = [...state.shown_style_keys];
  const shownStyleKeySet = new Set(shownStyleKeys);
  const modelAppearances = { ...state.model_appearances };

  for (const candidate of group.candidates) {
    const imageKey = serializeStableImageId(candidate.stable_id);
    if (!shownImageKeySet.has(imageKey)) {
      shownImageKeySet.add(imageKey);
      shownImageKeys.push(imageKey);
    }
    const parsedCombo = parseComboId(candidate.combo_id);
    if (!parsedCombo) continue;
    if (!shownStyleKeySet.has(parsedCombo.styleKey)) {
      shownStyleKeySet.add(parsedCombo.styleKey);
      shownStyleKeys.push(parsedCombo.styleKey);
    }
    modelAppearances[parsedCombo.runDir] =
      (modelAppearances[parsedCombo.runDir] ?? 0) + 1;
  }

  return {
    ...state,
    submissions: [...state.submissions, submission],
    shown_image_keys: shownImageKeys,
    shown_style_keys: shownStyleKeys,
    shown_subject_keys: [...state.shown_subject_keys, group.subject_key],
    last_subject_key: group.subject_key,
    model_appearances: modelAppearances,
  };
}

export function recomputeBlindSessionFromSubmissions(
  base: BlindSessionState,
  submissions: BlindGroupSubmission[],
): BlindSessionState {
  const clonedSubmissions = submissions.map(cloneSubmission);
  const shownImageKeys: string[] = [];
  const shownImageKeySet = new Set<string>();
  const shownStyleKeys: string[] = [];
  const shownStyleKeySet = new Set<string>();
  const shownSubjectKeys: string[] = [];
  const modelAppearances: Record<string, number> = {};
  let lastSubjectKey: string | null = null;

  for (const submission of clonedSubmissions) {
    shownSubjectKeys.push(submission.subject_key);
    lastSubjectKey = submission.subject_key;
    for (const candidate of submission.candidates) {
      const imageKey = serializeStableImageId(candidate.stable_id);
      if (!shownImageKeySet.has(imageKey)) {
        shownImageKeySet.add(imageKey);
        shownImageKeys.push(imageKey);
      }
      const parsedCombo = parseComboId(candidate.combo_id);
      if (!parsedCombo) continue;
      if (!shownStyleKeySet.has(parsedCombo.styleKey)) {
        shownStyleKeySet.add(parsedCombo.styleKey);
        shownStyleKeys.push(parsedCombo.styleKey);
      }
      modelAppearances[parsedCombo.runDir] =
        (modelAppearances[parsedCombo.runDir] ?? 0) + 1;
    }
  }

  return {
    mode: base.mode,
    target_run_dir: base.target_run_dir,
    ...(base.exclude_nsfw_in_session !== undefined
      ? { exclude_nsfw_in_session: base.exclude_nsfw_in_session }
      : {}),
    submissions: clonedSubmissions,
    shown_image_keys: shownImageKeys,
    shown_style_keys: shownStyleKeys,
    shown_subject_keys: shownSubjectKeys,
    last_subject_key: lastSubjectKey,
    model_appearances: modelAppearances,
  };
}

export function createInitialPickingFlow(
  mode: BlindTestMode = "free",
  targetRunDir: string | null = null,
  options?: CreateBlindSessionOptions,
): BlindPickingFlowState {
  return {
    session: createInitialBlindSession(mode, targetRunDir, options),
    current_group: null,
    selected_slots: [],
    exhausted: false,
    last_submitted_group: null,
    is_editing_previous: false,
    stashed_next_group: null,
    stashed_exhausted: false,
    status: "picking",
    handled_invite_milestones: [],
  };
}

export const DEFAULT_BLIND_INVITE_CONFIG: Readonly<BlindInviteConfig> = {
  initial_invite_groups: 10,
  subsequent_invite_interval: 5,
};

function normalizePositiveInviteNumber(
  value: unknown,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.floor(value));
}

export function normalizeBlindInviteConfig(
  config?: Partial<BlindInviteConfig>,
): BlindInviteConfig {
  return {
    initial_invite_groups: normalizePositiveInviteNumber(
      config?.initial_invite_groups,
      DEFAULT_BLIND_INVITE_CONFIG.initial_invite_groups,
    ),
    subsequent_invite_interval: normalizePositiveInviteNumber(
      config?.subsequent_invite_interval,
      DEFAULT_BLIND_INVITE_CONFIG.subsequent_invite_interval,
    ),
  };
}

export function isBlindInviteMilestone(
  completedGroups: number,
  config?: Partial<BlindInviteConfig>,
): boolean {
  if (!Number.isInteger(completedGroups) || completedGroups < 1) return false;
  const normalized = normalizeBlindInviteConfig(config);
  if (completedGroups < normalized.initial_invite_groups) return false;
  return (
    (completedGroups - normalized.initial_invite_groups) %
      normalized.subsequent_invite_interval ===
    0
  );
}

export function getNextBlindInviteMilestone(
  completedGroups: number,
  config?: Partial<BlindInviteConfig>,
): number {
  const normalized = normalizeBlindInviteConfig(config);
  if (
    !Number.isFinite(completedGroups) ||
    completedGroups < normalized.initial_invite_groups
  ) {
    return normalized.initial_invite_groups;
  }
  const steps =
    Math.floor(
      (completedGroups - normalized.initial_invite_groups) /
        normalized.subsequent_invite_interval,
    ) + 1;
  return (
    normalized.initial_invite_groups +
    steps * normalized.subsequent_invite_interval
  );
}

export function shouldTriggerBlindInvite(
  flow: BlindPickingFlowState,
  options?: {
    isRollbackEdit?: boolean;
    inviteConfig?: Partial<BlindInviteConfig>;
  },
): { shouldInvite: boolean; milestone: number | null } {
  if (flow.status === "revealed") {
    return { shouldInvite: false, milestone: null };
  }
  if (options?.isRollbackEdit === true) {
    return { shouldInvite: false, milestone: null };
  }
  const completed = flow.session.submissions.length;
  if (
    isBlindInviteMilestone(completed, options?.inviteConfig) &&
    !flow.handled_invite_milestones.includes(completed)
  ) {
    return { shouldInvite: true, milestone: completed };
  }
  return { shouldInvite: false, milestone: null };
}

export function isBlindFlowRevealed(flow: BlindPickingFlowState): boolean {
  return flow.status === "revealed";
}

export function lockBlindFlowAsRevealed(
  flow: BlindPickingFlowState,
): BlindPickingFlowState {
  return {
    ...flow,
    status: "revealed",
    current_group: null,
    selected_slots: [],
    last_submitted_group: null,
    is_editing_previous: false,
    stashed_next_group: null,
    stashed_exhausted: false,
  };
}

export interface BlindVisibilityTransitionResult {
  nextFlow: BlindPickingFlowState;
  droppedCurrentGroup: boolean;
  droppedStashedNextGroup: boolean;
  clearedExhausted: boolean;
}

export function reconcileFlowForVisibilityChange(
  flow: BlindPickingFlowState,
  options: {
    previousVisibility: BlindViewerVisibility;
    nextVisibility: BlindViewerVisibility;
    currentGroupVisibility: BlindViewerVisibility | null;
    stashedGroupVisibility: BlindViewerVisibility | null;
  },
): BlindVisibilityTransitionResult {
  if (isBlindFlowRevealed(flow)) {
    return {
      nextFlow: flow,
      droppedCurrentGroup: false,
      droppedStashedNextGroup: false,
      clearedExhausted: false,
    };
  }

  const {
    previousVisibility,
    nextVisibility,
    currentGroupVisibility,
    stashedGroupVisibility,
  } = options;
  let nextFlow = flow;
  let droppedStashedNextGroup = false;
  let droppedCurrentGroup = false;
  let clearedExhausted = false;

  if (nextFlow.stashed_next_group !== null) {
    const narrowed =
      stashedGroupVisibility !== null &&
      isVisibilityNarrower(nextVisibility, stashedGroupVisibility);
    const exposesPrivateToPublic =
      nextVisibility === "public" &&
      nextFlow.stashed_next_group.candidates.some(
        (candidate) => candidate.image.is_private,
      );
    if (narrowed || exposesPrivateToPublic) {
      nextFlow = {
        ...nextFlow,
        stashed_next_group: null,
        stashed_exhausted: false,
      };
      droppedStashedNextGroup = true;
    }
  }

  if (!flow.is_editing_previous && nextFlow.current_group !== null) {
    const narrowed =
      currentGroupVisibility !== null &&
      isVisibilityNarrower(nextVisibility, currentGroupVisibility);
    const exposesPrivateToPublic =
      nextVisibility === "public" &&
      nextFlow.current_group.candidates.some(
        (candidate) => candidate.image.is_private,
      );
    if (narrowed || exposesPrivateToPublic) {
      nextFlow = {
        ...nextFlow,
        current_group: null,
        selected_slots: [],
      };
      droppedCurrentGroup = true;
    }
  }

  if (isVisibilityWider(nextVisibility, previousVisibility)) {
    if (nextFlow.exhausted === true) {
      nextFlow = { ...nextFlow, exhausted: false };
      clearedExhausted = true;
    }
    if (nextFlow.stashed_exhausted === true) {
      nextFlow = { ...nextFlow, stashed_exhausted: false };
    }
  }

  return {
    nextFlow,
    droppedCurrentGroup,
    droppedStashedNextGroup,
    clearedExhausted,
  };
}

export function computeBlindAnonymousSummary(
  submissions: BlindGroupSubmission[],
): BlindAnonymousSummary {
  const viewedImageKeys = new Set<string>();
  for (const submission of submissions) {
    for (const candidate of submission.candidates) {
      viewedImageKeys.add(serializeStableImageId(candidate.stable_id));
    }
  }
  const ranked = aggregateBlindResults(submissions);
  return {
    viewed_images_count: viewedImageKeys.size,
    selected_combo_count: ranked.length,
    repeated_combo_count: ranked.filter(
      (combo) => combo.selected_subject_count >= 2,
    ).length,
    completed_groups_count: submissions.length,
    effective_groups_count: countEffectiveSubmissions(submissions),
    has_selections: ranked.length > 0,
  };
}

export function applyDrawnGroup(
  flow: BlindPickingFlowState,
  group: BlindGroup,
): BlindPickingFlowState {
  if (isBlindFlowRevealed(flow)) return flow;
  return {
    ...flow,
    current_group: group,
    selected_slots: [],
    exhausted: false,
  };
}

export function applyExhaustedDraw(
  flow: BlindPickingFlowState,
): BlindPickingFlowState {
  if (isBlindFlowRevealed(flow)) return flow;
  return {
    ...flow,
    current_group: null,
    selected_slots: [],
    exhausted: true,
  };
}

export function togglePickingSlot(
  flow: BlindPickingFlowState,
  slotIndex: number,
): BlindPickingFlowState {
  if (isBlindFlowRevealed(flow)) return flow;
  return {
    ...flow,
    selected_slots: toggleSlotSelection(flow.selected_slots, slotIndex),
  };
}

export function canRollbackPreviousGroup(
  flow: BlindPickingFlowState,
): boolean {
  if (isBlindFlowRevealed(flow)) return false;
  return (
    flow.session.submissions.length > 0 &&
    flow.last_submitted_group !== null &&
    !flow.is_editing_previous
  );
}

export function rollbackToPreviousGroup(
  flow: BlindPickingFlowState,
): BlindPickingFlowState {
  if (isBlindFlowRevealed(flow)) return flow;
  if (!canRollbackPreviousGroup(flow)) return flow;
  const previousGroup = flow.last_submitted_group;
  const lastSubmission =
    flow.session.submissions[flow.session.submissions.length - 1];
  if (!previousGroup || !lastSubmission) return flow;

  return {
    ...flow,
    current_group: previousGroup,
    selected_slots:
      lastSubmission.skipped === true
        ? []
        : [...lastSubmission.selected_slot_indexes],
    exhausted: false,
    is_editing_previous: true,
    stashed_next_group: flow.current_group,
    stashed_exhausted: flow.exhausted === true,
  };
}

export interface CommitBlindGroupOptions {
  inviteConfig?: Partial<BlindInviteConfig>;
}

export interface CommitBlindGroupResult {
  nextFlow: BlindPickingFlowState;
  needsDraw: boolean;
  nextGroupIndex: number;
  shouldTriggerInvite: boolean;
  inviteMilestone: number | null;
}

function rejectCommit(
  flow: BlindPickingFlowState,
): CommitBlindGroupResult {
  return {
    nextFlow: flow,
    needsDraw: false,
    nextGroupIndex: flow.session.submissions.length,
    shouldTriggerInvite: false,
    inviteMilestone: null,
  };
}

function noInviteResult(
  nextFlow: BlindPickingFlowState,
  needsDraw: boolean,
  nextGroupIndex: number,
): CommitBlindGroupResult {
  return {
    nextFlow,
    needsDraw,
    nextGroupIndex,
    shouldTriggerInvite: false,
    inviteMilestone: null,
  };
}

export function commitCurrentGroup(
  flow: BlindPickingFlowState,
  action: BlindGroupSubmissionAction,
  options?: CommitBlindGroupOptions,
): CommitBlindGroupResult {
  if (isBlindFlowRevealed(flow)) return rejectCommit(flow);
  const currentGroup = flow.current_group;
  if (!currentGroup) {
    return rejectCommit(flow);
  }

  const isSkip = action === "skip";
  const submissionOptions: RecordBlindGroupSubmissionOptions = {
    action,
    skipped: isSkip,
  };

  if (!flow.is_editing_previous) {
    const nextSession = recordBlindGroupSubmission(
      flow.session,
      currentGroup,
      flow.selected_slots,
      submissionOptions,
    );
    const candidateNextFlow: BlindPickingFlowState = {
      ...flow,
      session: nextSession,
      current_group: null,
      selected_slots: [],
      exhausted: false,
      last_submitted_group: currentGroup,
      is_editing_previous: false,
      stashed_next_group: null,
      stashed_exhausted: false,
    };
    const invite = shouldTriggerBlindInvite(candidateNextFlow, {
      isRollbackEdit: false,
      inviteConfig: options?.inviteConfig,
    });
    if (!invite.shouldInvite || invite.milestone === null) {
      return noInviteResult(
        candidateNextFlow,
        true,
        nextSession.submissions.length,
      );
    }
    const handledMilestones = candidateNextFlow.handled_invite_milestones.includes(
      invite.milestone,
    )
      ? [...candidateNextFlow.handled_invite_milestones]
      : [...candidateNextFlow.handled_invite_milestones, invite.milestone].sort(
          (a, b) => a - b,
        );
    return {
      nextFlow: {
        ...candidateNextFlow,
        handled_invite_milestones: handledMilestones,
      },
      needsDraw: true,
      nextGroupIndex: nextSession.submissions.length,
      shouldTriggerInvite: true,
      inviteMilestone: invite.milestone,
    };
  }

  const submissions = flow.session.submissions;
  if (submissions.length === 0) {
    return rejectCommit(flow);
  }

  const withoutLast: BlindSessionState = {
    ...flow.session,
    submissions: submissions.slice(0, -1),
  };
  const replaced = recordBlindGroupSubmission(
    withoutLast,
    currentGroup,
    flow.selected_slots,
    submissionOptions,
  );
  const nextSession = recomputeBlindSessionFromSubmissions(
    flow.session,
    replaced.submissions,
  );
  const baseNextFlow: BlindPickingFlowState = {
    ...flow,
    session: nextSession,
    selected_slots: [],
    last_submitted_group: currentGroup,
    is_editing_previous: false,
  };

  if (flow.stashed_next_group !== null) {
    return noInviteResult(
      {
        ...baseNextFlow,
        current_group: flow.stashed_next_group,
        exhausted: false,
        stashed_next_group: null,
        stashed_exhausted: false,
      },
      false,
      nextSession.submissions.length,
    );
  }

  if (flow.stashed_exhausted === true) {
    return noInviteResult(
      {
        ...baseNextFlow,
        current_group: null,
        exhausted: true,
        stashed_next_group: null,
        stashed_exhausted: false,
      },
      false,
      nextSession.submissions.length,
    );
  }

  return noInviteResult(
    {
      ...baseNextFlow,
      current_group: null,
      exhausted: false,
      stashed_next_group: null,
      stashed_exhausted: false,
    },
    true,
    nextSession.submissions.length,
  );
}

type ComboAccumulator = {
  comboId: string;
  runDir: string;
  styleKey: string;
  yIndex: number;
  selectedSubjectKeys: Set<string>;
  selectedCount: number;
  shownCount: number;
  firstSelectedOrder: number | null;
  pickedImages: StableImageId[];
  pickedImageKeys: Set<string>;
};

export function summarizeComboPreferences(
  submissions: BlindGroupSubmission[],
): BlindRankedCombo[] {
  const accumulators = new Map<string, ComboAccumulator>();
  let nextSelectionOrder = 0;

  const getAccumulator = (
    comboId: string,
    runDir: string,
    styleKey: string,
    yIndex: number,
  ): ComboAccumulator => {
    const existing = accumulators.get(comboId);
    if (existing) return existing;
    const created: ComboAccumulator = {
      comboId,
      runDir,
      styleKey,
      yIndex,
      selectedSubjectKeys: new Set(),
      selectedCount: 0,
      shownCount: 0,
      firstSelectedOrder: null,
      pickedImages: [],
      pickedImageKeys: new Set(),
    };
    accumulators.set(comboId, created);
    return created;
  };

  for (const submission of submissions) {
    if (!isEffectiveSubmission(submission)) continue;

    const selectedSlots = new Set(submission.selected_slot_indexes);
    const comboOrderInSubmission: string[] = [];
    const shownComboSet = new Set<string>();
    const selectedCandidatesByCombo = new Map<
      string,
      { stableId: StableImageId }[]
    >();

    for (const candidate of submission.candidates) {
      const parsed = parseComboId(candidate.combo_id);
      if (!parsed) continue;
      const acc = getAccumulator(
        candidate.combo_id,
        parsed.runDir,
        parsed.styleKey,
        candidate.stable_id.y_index,
      );
      if (!shownComboSet.has(candidate.combo_id)) {
        shownComboSet.add(candidate.combo_id);
        comboOrderInSubmission.push(candidate.combo_id);
        acc.shownCount += 1;
      }
      if (selectedSlots.has(candidate.slot_index)) {
        const list = selectedCandidatesByCombo.get(candidate.combo_id);
        if (list) {
          list.push({ stableId: candidate.stable_id });
        } else {
          selectedCandidatesByCombo.set(candidate.combo_id, [
            { stableId: candidate.stable_id },
          ]);
        }
      }
    }

    for (const comboId of comboOrderInSubmission) {
      const selected = selectedCandidatesByCombo.get(comboId);
      if (!selected || selected.length === 0) continue;
      const acc = accumulators.get(comboId);
      if (!acc) continue;
      acc.selectedCount += 1;
      acc.selectedSubjectKeys.add(submission.subject_key);
      if (acc.firstSelectedOrder === null) {
        acc.firstSelectedOrder = nextSelectionOrder;
        nextSelectionOrder += 1;
      }
      for (const picked of selected) {
        const key = serializeStableImageId(picked.stableId);
        if (acc.pickedImageKeys.has(key)) continue;
        acc.pickedImageKeys.add(key);
        acc.pickedImages.push(cloneStableImageId(picked.stableId));
      }
    }
  }

  const summary: BlindRankedCombo[] = [];
  for (const acc of accumulators.values()) {
    const selectedSubjectKeys = [...acc.selectedSubjectKeys];
    summary.push({
      combo_id: acc.comboId,
      run_dir: acc.runDir,
      style_key: acc.styleKey,
      y_index: acc.yIndex,
      selected_subject_keys: selectedSubjectKeys,
      selected_subject_count: selectedSubjectKeys.length,
      selected_count: acc.selectedCount,
      shown_count: acc.shownCount,
      selection_rate:
        acc.shownCount > 0 ? acc.selectedCount / acc.shownCount : 0,
      first_selected_order: acc.firstSelectedOrder ?? Number.MAX_SAFE_INTEGER,
      picked_images: acc.pickedImages,
    });
  }

  return summary;
}

export function aggregateBlindResults(
  submissions: BlindGroupSubmission[],
): BlindRankedCombo[] {
  return summarizeComboPreferences(submissions)
    .filter((entry) => entry.selected_count > 0)
    .sort((a, b) => {
      if (a.selected_subject_count !== b.selected_subject_count) {
        return b.selected_subject_count - a.selected_subject_count;
      }
      // 交叉相乘比较选中率，避免等值分数（如 4/6 与 2/3）被浮点误差判成不等。
      const rateDiff =
        b.selected_count * a.shown_count - a.selected_count * b.shown_count;
      if (rateDiff !== 0) return rateDiff;
      if (a.selected_count !== b.selected_count) {
        return b.selected_count - a.selected_count;
      }
      return a.first_selected_order - b.first_selected_order;
    });
}

export function partitionBlindResults<T>(
  results: readonly T[],
  topLimit = 3,
): { topResults: T[]; remainingResults: T[] } {
  const limit = Number.isFinite(topLimit)
    ? Math.max(0, Math.floor(topLimit))
    : 0;
  return {
    topResults: results.slice(0, limit),
    remainingResults: results.slice(limit),
  };
}

export function computeSameStyleRelations<
  T extends {
    combo_id: string;
    style_key: string;
    run_dir: string;
    model_name?: string;
  },
>(results: readonly T[]): Record<string, BlindRelatedModelMatch[]> {
  const relations: Record<string, BlindRelatedModelMatch[]> = {};
  results.forEach((item, index) => {
    const matches: BlindRelatedModelMatch[] = [];
    results.forEach((other, otherIndex) => {
      if (
        otherIndex === index ||
        other.combo_id === item.combo_id ||
        other.style_key !== item.style_key
      ) {
        return;
      }
      matches.push({
        combo_id: other.combo_id,
        run_dir: other.run_dir,
        model_name: other.model_name ?? other.run_dir,
        rank: otherIndex + 1,
      });
    });
    relations[item.combo_id] = matches;
  });
  return relations;
}
