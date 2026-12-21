import {
  parseComboId,
  serializeStableImageId,
  type BlindGroup,
  type BlindGroupSubmission,
  type BlindRankedCombo,
  type BlindSessionState,
  type BlindTestMode,
  type StableImageId,
} from "./types";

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

export function createInitialBlindSession(
  mode: BlindTestMode = "free",
  targetRunDir: string | null = null,
): BlindSessionState {
  return {
    mode,
    target_run_dir: mode === "model" ? targetRunDir : null,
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

export function recordBlindGroupSubmission(
  state: BlindSessionState,
  group: BlindGroup,
  selectedSlotIndexes: number[],
  options?: { skipped?: boolean },
): BlindSessionState {
  const availableSlots = new Set(
    group.candidates.map((candidate) => candidate.slot_index),
  );
  const normalizedSelected = [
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
    skipped: options?.skipped === true,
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

export function aggregateBlindResults(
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
    if (submission.skipped === true) continue;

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

  const ranked: BlindRankedCombo[] = [];
  for (const acc of accumulators.values()) {
    if (acc.selectedCount <= 0) continue;
    const selectedSubjectKeys = [...acc.selectedSubjectKeys];
    ranked.push({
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

  ranked.sort((a, b) => {
    if (a.selected_subject_count !== b.selected_subject_count) {
      return b.selected_subject_count - a.selected_subject_count;
    }
    if (a.selection_rate !== b.selection_rate) {
      return b.selection_rate - a.selection_rate;
    }
    if (a.selected_count !== b.selected_count) {
      return b.selected_count - a.selected_count;
    }
    return a.first_selected_order - b.first_selected_order;
  });

  return ranked;
}
