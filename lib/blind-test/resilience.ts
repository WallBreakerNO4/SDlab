import { deriveComboHistoryFromSubmissions } from "./draw-request";
import { parseComboId, serializeStableImageId } from "./types";
import type {
  BlindCandidateCard,
  BlindDrawRequest,
  BlindGroup,
  BlindSessionState,
} from "./types";

export const MAX_SINGLE_IMAGE_RETRIES = 2;
export const MAX_NEXT_GROUP_RETRY_ROUNDS = 1;
export const MAX_GROUP_REGROUP_ATTEMPTS = 2;

export type CandidateImageLoadStatus =
  | "loading"
  | "loaded"
  | "retrying"
  | "replacing"
  | "failed";

export interface CandidateSlotLoadState {
  slot_index: number;
  stable_key: string;
  status: CandidateImageLoadStatus;
  retry_count: number;
}

function isNonRewritableUrl(baseUrl: string): boolean {
  return /^(data|blob):/i.test(baseUrl);
}

export function buildRetryImageUrl(
  baseUrl: string,
  retryAttempt: number,
): string {
  if (
    !Number.isFinite(retryAttempt) ||
    retryAttempt <= 0 ||
    isNonRewritableUrl(baseUrl)
  ) {
    return baseUrl;
  }

  const hashIndex = baseUrl.indexOf("#");
  const withoutHash =
    hashIndex === -1 ? baseUrl : baseUrl.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : baseUrl.slice(hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  const path =
    queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  const query = queryIndex === -1 ? "" : withoutHash.slice(queryIndex + 1);
  const params = new URLSearchParams(query);
  params.set("_bt_retry", String(Math.floor(retryAttempt)));
  return `${path}?${params.toString()}${hash}`;
}

export function createGroupSlotLoadStates(
  group: BlindGroup,
  initialStatus: "loading" | "loaded" = "loading",
): Record<number, CandidateSlotLoadState> {
  const states: Record<number, CandidateSlotLoadState> = {};
  for (const candidate of group.candidates) {
    states[candidate.slot_index] = {
      slot_index: candidate.slot_index,
      stable_key: serializeStableImageId(candidate.stable_id),
      status: initialStatus,
      retry_count: 0,
    };
  }
  return states;
}

export function markSlotImageLoaded(
  states: Record<number, CandidateSlotLoadState>,
  slotIndex: number,
  stableKey: string,
): Record<number, CandidateSlotLoadState> {
  const current = states[slotIndex];
  if (!current || current.stable_key !== stableKey) return states;
  if (
    current.status === "replacing" ||
    current.status === "failed" ||
    current.status === "loaded"
  ) {
    return states;
  }
  return {
    ...states,
    [slotIndex]: {
      ...current,
      status: "loaded",
    },
  };
}

export function decideSlotImageError(
  states: Record<number, CandidateSlotLoadState>,
  slotIndex: number,
  stableKey: string,
  maxRetries: number = MAX_SINGLE_IMAGE_RETRIES,
): {
  action: "ignore" | "retry" | "replace";
  nextStates: Record<number, CandidateSlotLoadState>;
  retryAttempt: number;
} {
  const current = states[slotIndex];
  if (!current || current.stable_key !== stableKey) {
    return {
      action: "ignore",
      nextStates: states,
      retryAttempt: current?.retry_count ?? 0,
    };
  }
  if (
    current.status === "loaded" ||
    current.status === "replacing" ||
    current.status === "failed"
  ) {
    return {
      action: "ignore",
      nextStates: states,
      retryAttempt: current.retry_count,
    };
  }
  if (current.retry_count < maxRetries) {
    const retryAttempt = current.retry_count + 1;
    return {
      action: "retry",
      nextStates: {
        ...states,
        [slotIndex]: {
          ...current,
          status: "retrying",
          retry_count: retryAttempt,
        },
      },
      retryAttempt,
    };
  }
  return {
    action: "replace",
    nextStates: {
      ...states,
      [slotIndex]: {
        ...current,
        status: "replacing",
      },
    },
    retryAttempt: current.retry_count,
  };
}

export function markSlotImageFailed(
  states: Record<number, CandidateSlotLoadState>,
  slotIndex: number,
  stableKey: string,
): Record<number, CandidateSlotLoadState> {
  const current = states[slotIndex];
  if (!current || current.stable_key !== stableKey) return states;
  return {
    ...states,
    [slotIndex]: {
      ...current,
      status: "failed",
    },
  };
}

export function isGroupCompletelyDisplayed(
  group: BlindGroup | null,
  states: Record<number, CandidateSlotLoadState>,
): boolean {
  if (!group || group.candidates.length !== 4) return false;
  for (const candidate of group.candidates) {
    const state = states[candidate.slot_index];
    if (!state) return false;
    if (state.stable_key !== serializeStableImageId(candidate.stable_id)) {
      return false;
    }
    if (state.status !== "loaded") return false;
  }
  return true;
}

export function collectGroupImageKeys(group: BlindGroup): string[] {
  return group.candidates.map((candidate) =>
    serializeStableImageId(candidate.stable_id),
  );
}

export function buildPreloadDrawRequest(
  session: BlindSessionState,
  activeGroup: BlindGroup | null,
  nextGroupIndex: number,
  extraExcludedImageKeys: string[] = [],
  options?: { excludeNsfwInSession?: boolean },
): BlindDrawRequest {
  const shownImageKeys = [...session.shown_image_keys];
  const shownImageKeySet = new Set(shownImageKeys);
  const appendImageKey = (key: string) => {
    if (shownImageKeySet.has(key)) return;
    shownImageKeySet.add(key);
    shownImageKeys.push(key);
  };

  const shownStyleKeys = [...session.shown_style_keys];
  const shownStyleKeySet = new Set(shownStyleKeys);
  const appendStyleKey = (styleKey: string) => {
    if (shownStyleKeySet.has(styleKey)) return;
    shownStyleKeySet.add(styleKey);
    shownStyleKeys.push(styleKey);
  };

  const shownSubjectKeys = [...session.shown_subject_keys];
  const modelAppearances = { ...session.model_appearances };
  let lastSubjectKey = session.last_subject_key;

  if (activeGroup) {
    shownSubjectKeys.push(activeGroup.subject_key);
    lastSubjectKey = activeGroup.subject_key;
    for (const candidate of activeGroup.candidates) {
      appendImageKey(serializeStableImageId(candidate.stable_id));
      const parsed = parseComboId(candidate.combo_id);
      if (!parsed) continue;
      appendStyleKey(parsed.styleKey);
      modelAppearances[parsed.runDir] =
        (modelAppearances[parsed.runDir] ?? 0) + 1;
    }
  }

  for (const key of extraExcludedImageKeys) {
    appendImageKey(key);
  }

  const request: BlindDrawRequest = {
    mode: session.mode,
    target_run_dir: session.target_run_dir,
    shown_image_keys: shownImageKeys,
    shown_style_keys: shownStyleKeys,
    shown_subject_keys: shownSubjectKeys,
    last_subject_key: lastSubjectKey,
    model_appearances: modelAppearances,
    group_index: nextGroupIndex,
    combo_history: deriveComboHistoryFromSubmissions(session.submissions),
  };
  if (options?.excludeNsfwInSession !== undefined) {
    request.exclude_nsfw_in_session = options.excludeNsfwInSession;
  }
  return request;
}

export function applyReplacedCandidateToGroup(
  group: BlindGroup,
  slotIndex: number,
  replacement: BlindCandidateCard,
): BlindGroup {
  return {
    ...group,
    candidates: group.candidates.map((candidate) =>
      candidate.slot_index === slotIndex ? replacement : candidate,
    ),
  };
}

export function preserveSelectionAfterSlotReplace(
  selectedSlots: number[],
  replacedSlotIndex: number,
): number[] {
  return selectedSlots.filter((slotIndex) => slotIndex !== replacedSlotIndex);
}

export function buildReplaceSlotRequest(
  session: BlindSessionState,
  group: BlindGroup,
  slotIndex: number,
  extraExcludedImageKeys: string[] = [],
  options?: {
    excludeNsfwInSession?: boolean;
    extraKeepStyleKeys?: string[];
  },
): BlindDrawRequest {
  const keepStyleKeys: string[] = [];
  const keepStyleKeySet = new Set<string>();
  const excludedImageKeys: string[] = [];
  const excludedImageKeySet = new Set<string>();
  const appendExcludedImageKey = (key: string) => {
    if (excludedImageKeySet.has(key)) return;
    excludedImageKeySet.add(key);
    excludedImageKeys.push(key);
  };
  const appendKeepStyleKey = (styleKey: string) => {
    if (keepStyleKeySet.has(styleKey)) return;
    keepStyleKeySet.add(styleKey);
    keepStyleKeys.push(styleKey);
  };

  for (const candidate of group.candidates) {
    appendExcludedImageKey(serializeStableImageId(candidate.stable_id));
    if (candidate.slot_index === slotIndex) continue;
    const parsed = parseComboId(candidate.combo_id);
    if (!parsed) continue;
    appendKeepStyleKey(parsed.styleKey);
  }
  for (const styleKey of options?.extraKeepStyleKeys ?? []) {
    appendKeepStyleKey(styleKey);
  }
  for (const key of extraExcludedImageKeys) {
    appendExcludedImageKey(key);
  }

  const request: BlindDrawRequest = {
    mode: session.mode,
    target_run_dir: session.target_run_dir,
    shown_image_keys: [...session.shown_image_keys],
    shown_style_keys: [...session.shown_style_keys],
    shown_subject_keys: [...session.shown_subject_keys],
    last_subject_key: session.last_subject_key,
    model_appearances: { ...session.model_appearances },
    group_index: group.group_index,
    combo_history: deriveComboHistoryFromSubmissions(session.submissions),
    replace_slot: {
      group_index: group.group_index,
      slot_index: slotIndex,
      subject_key: group.subject_key,
      keep_style_keys: keepStyleKeys,
      excluded_image_keys: excludedImageKeys,
    },
  };
  if (options?.excludeNsfwInSession !== undefined) {
    request.exclude_nsfw_in_session = options.excludeNsfwInSession;
  }
  return request;
}

export function isReplacementConflictingWithGroup(
  candidate: BlindCandidateCard,
  group: BlindGroup,
  targetSlotIndex: number,
): boolean {
  const candidateImageKey = serializeStableImageId(candidate.stable_id);
  const parsedCandidate = parseComboId(candidate.combo_id);
  for (const existing of group.candidates) {
    if (existing.slot_index === targetSlotIndex) continue;
    if (serializeStableImageId(existing.stable_id) === candidateImageKey) {
      return true;
    }
    if (!parsedCandidate) continue;
    const parsedExisting = parseComboId(existing.combo_id);
    if (
      parsedExisting &&
      parsedExisting.styleKey === parsedCandidate.styleKey
    ) {
      return true;
    }
  }
  return false;
}

export function doesGroupConflictWithCandidates(
  nextGroup: BlindGroup,
  activeGroup: BlindGroup,
): boolean {
  const activeKeys = new Set(collectGroupImageKeys(activeGroup));
  return nextGroup.candidates.some((candidate) =>
    activeKeys.has(serializeStableImageId(candidate.stable_id)),
  );
}

export function decideNextGroupImageFailure(
  retryRound: number,
  regroupCount: number,
  maxRetryRounds: number = MAX_NEXT_GROUP_RETRY_ROUNDS,
  maxRegroupAttempts: number = MAX_GROUP_REGROUP_ATTEMPTS,
): "retry_same_group" | "regroup" | "network_error" {
  if (retryRound < maxRetryRounds) return "retry_same_group";
  if (regroupCount < maxRegroupAttempts) return "regroup";
  return "network_error";
}

export function resetSlotLoadStateForCandidate(
  states: Record<number, CandidateSlotLoadState>,
  candidate: BlindCandidateCard,
): Record<number, CandidateSlotLoadState> {
  return {
    ...states,
    [candidate.slot_index]: {
      slot_index: candidate.slot_index,
      stable_key: serializeStableImageId(candidate.stable_id),
      status: "loading",
      retry_count: 0,
    },
  };
}
