import { isValidRunDir } from "../comfyui-types";
import { isStyleKey } from "../style-favorites";
import {
  isBlindReplaceSlotRequest,
  parseComboId,
  parseStableImageId,
  type BlindComboHistoryEntry,
  type BlindDrawRequest,
  type BlindGroupSubmission,
  type BlindSessionState,
  type BlindTestMode,
} from "./types";

const MAX_LIST_ITEMS = 10000;
const MAX_STRING_LENGTH = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isInteger(value) && value >= 0
  );
}

function parseStringArray(
  value: unknown,
  validator: (item: string) => boolean,
): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_LIST_ITEMS) return null;
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length > MAX_STRING_LENGTH) {
      return null;
    }
    if (!validator(item)) return null;
    result.push(item);
  }
  return result;
}

function parseSubjectKeyArray(value: unknown): string[] | null {
  return parseStringArray(value, (item) => item.length > 0);
}

function parseComboHistory(
  value: unknown,
): Record<string, BlindComboHistoryEntry> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_LIST_ITEMS) return null;
  const history: Record<string, BlindComboHistoryEntry> = {};
  for (const [comboId, rawEntry] of entries) {
    if (parseComboId(comboId) === null) return null;
    if (!isRecord(rawEntry)) return null;
    const shownSubjectKeys = parseSubjectKeyArray(
      rawEntry.shown_subject_keys,
    );
    if (!shownSubjectKeys) return null;
    const selectedSubjectKeys = parseSubjectKeyArray(
      rawEntry.selected_subject_keys,
    );
    if (!selectedSubjectKeys) return null;
    if (!isNonNegativeInteger(rawEntry.last_shown_group_index)) return null;
    history[comboId] = {
      shown_subject_keys: shownSubjectKeys,
      selected_subject_keys: selectedSubjectKeys,
      last_shown_group_index: rawEntry.last_shown_group_index,
    };
  }
  return history;
}

export function deriveComboHistoryFromSubmissions(
  submissions: BlindGroupSubmission[],
): Record<string, BlindComboHistoryEntry> {
  const history: Record<string, BlindComboHistoryEntry> = {};
  for (const submission of submissions) {
    const skipped = submission.skipped === true;
    const selectedSlots = new Set(submission.selected_slot_indexes);
    for (const candidate of submission.candidates) {
      const comboId = candidate.combo_id;
      if (parseComboId(comboId) === null) continue;
      let entry = history[comboId];
      if (!entry) {
        entry = {
          shown_subject_keys: [],
          selected_subject_keys: [],
          last_shown_group_index: submission.group_index,
        };
        history[comboId] = entry;
      }
      if (!entry.shown_subject_keys.includes(submission.subject_key)) {
        entry.shown_subject_keys.push(submission.subject_key);
      }
      if (
        !skipped &&
        selectedSlots.has(candidate.slot_index) &&
        !entry.selected_subject_keys.includes(submission.subject_key)
      ) {
        entry.selected_subject_keys.push(submission.subject_key);
      }
      entry.last_shown_group_index = Math.max(
        entry.last_shown_group_index,
        submission.group_index,
      );
    }
  }
  return history;
}

export function buildBlindDrawRequest(
  state: BlindSessionState,
  groupIndex: number,
  options?: { excludeNsfwInSession?: boolean },
): BlindDrawRequest {
  const request: BlindDrawRequest = {
    mode: state.mode,
    target_run_dir: state.target_run_dir,
    shown_image_keys: [...state.shown_image_keys],
    shown_style_keys: [...state.shown_style_keys],
    shown_subject_keys: [...state.shown_subject_keys],
    last_subject_key: state.last_subject_key,
    model_appearances: { ...state.model_appearances },
    group_index: groupIndex,
    combo_history: deriveComboHistoryFromSubmissions(state.submissions),
  };
  if (options?.excludeNsfwInSession !== undefined) {
    request.exclude_nsfw_in_session = options.excludeNsfwInSession;
  }
  return request;
}

export function parseBlindDrawRequest(
  value: unknown,
): BlindDrawRequest | null {
  if (!isRecord(value)) return null;
  const parsed: BlindDrawRequest = {};

  if (value.mode !== undefined) {
    if (value.mode !== "free" && value.mode !== "model") return null;
    parsed.mode = value.mode as BlindTestMode;
  }

  if (value.target_run_dir !== undefined) {
    if (value.target_run_dir !== null) {
      if (
        typeof value.target_run_dir !== "string" ||
        !isValidRunDir(value.target_run_dir)
      ) {
        return null;
      }
    }
    parsed.target_run_dir =
      value.target_run_dir === null ? null : value.target_run_dir;
  }

  if (parsed.mode === "model") {
    if (
      typeof parsed.target_run_dir !== "string" ||
      !isValidRunDir(parsed.target_run_dir)
    ) {
      return null;
    }
  }

  if (value.exclude_nsfw_in_session !== undefined) {
    if (typeof value.exclude_nsfw_in_session !== "boolean") return null;
    parsed.exclude_nsfw_in_session = value.exclude_nsfw_in_session;
  }

  if (value.shown_image_keys !== undefined) {
    const keys = parseStringArray(
      value.shown_image_keys,
      (item) => parseStableImageId(item) !== null,
    );
    if (!keys) return null;
    parsed.shown_image_keys = keys;
  }

  if (value.shown_style_keys !== undefined) {
    const keys = parseStringArray(value.shown_style_keys, isStyleKey);
    if (!keys) return null;
    parsed.shown_style_keys = keys;
  }

  if (value.shown_subject_keys !== undefined) {
    const keys = parseStringArray(
      value.shown_subject_keys,
      (item) => item.length > 0,
    );
    if (!keys) return null;
    parsed.shown_subject_keys = keys;
  }

  if (value.last_subject_key !== undefined) {
    if (value.last_subject_key !== null) {
      if (
        typeof value.last_subject_key !== "string" ||
        value.last_subject_key.length === 0 ||
        value.last_subject_key.length > MAX_STRING_LENGTH
      ) {
        return null;
      }
    }
    parsed.last_subject_key =
      value.last_subject_key === null ? null : value.last_subject_key;
  }

  if (value.model_appearances !== undefined) {
    if (!isRecord(value.model_appearances)) return null;
    const entries = Object.entries(value.model_appearances);
    if (entries.length > MAX_LIST_ITEMS) return null;
    const appearances: Record<string, number> = {};
    for (const [runDir, count] of entries) {
      if (!isValidRunDir(runDir) || !isNonNegativeInteger(count)) {
        return null;
      }
      appearances[runDir] = count;
    }
    parsed.model_appearances = appearances;
  }

  if (value.group_index !== undefined) {
    if (!isNonNegativeInteger(value.group_index)) return null;
    parsed.group_index = value.group_index;
  }

  if (value.combo_history !== undefined) {
    const comboHistory = parseComboHistory(value.combo_history);
    if (!comboHistory) return null;
    parsed.combo_history = comboHistory;
  }

  if (value.replace_slot !== undefined) {
    if (!isBlindReplaceSlotRequest(value.replace_slot)) return null;
    parsed.replace_slot = {
      group_index: value.replace_slot.group_index,
      slot_index: value.replace_slot.slot_index,
      subject_key: value.replace_slot.subject_key,
      keep_style_keys: [...value.replace_slot.keep_style_keys],
      excluded_image_keys: [...value.replace_slot.excluded_image_keys],
    };
  }

  return parsed;
}
