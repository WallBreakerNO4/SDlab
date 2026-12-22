import { isValidRunDir } from "../comfyui-types";
import {
  isStableImageId,
  parseComboId,
  type BlindGroup,
  type BlindGroupSubmission,
  type BlindPickingFlowState,
  type BlindRankedCombo,
  type BlindSessionState,
  type BlindTestMode,
  type StableImageId,
} from "./types";

export const BLIND_STORAGE_VERSION = 1 as const;

export const BLIND_STORAGE_KEY_PREFIX = "sdlab:blind-test:v1";

export const BLIND_IN_PROGRESS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const BLIND_LAST_REVEALED_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const BLIND_PENDING_FAVORITE_TTL_MS = 15 * 60 * 1000;
export const BLIND_GUEST_HANDOFF_TTL_MS = 15 * 60 * 1000;

const PROBE_KEY = `${BLIND_STORAGE_KEY_PREFIX}:__probe__`;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type BlindStorageOptions = {
  storage?: StorageLike | null;
  now?: () => number;
  getStorage?: () => StorageLike | null;
};

export type BlindStorageIdentity =
  | { type: "guest" }
  | { type: "user"; userId: string };

export interface PersistedBlindCandidate {
  slot_index: number;
  slot_id: string;
  subject_key: string;
  combo_id: string;
  stable_id: StableImageId;
}

export interface PersistedBlindGroup {
  group_index: number;
  subject_key: string;
  candidates: PersistedBlindCandidate[];
}

export interface PersistedBlindInProgressSession {
  version: 1;
  session_id: string;
  created_at: number;
  updated_at: number;
  exclude_nsfw_in_session: boolean;
  session: BlindSessionState;
  current_group: PersistedBlindGroup | null;
  selected_slots: number[];
  exhausted: boolean;
  last_submitted_group: PersistedBlindGroup | null;
  is_editing_previous: boolean;
  stashed_next_group: PersistedBlindGroup | null;
  stashed_exhausted: boolean;
  handled_invite_milestones: number[];
}

export interface PersistedBlindRevealedResult {
  version: 1;
  session_id: string;
  revealed_at: number;
  mode: BlindTestMode;
  target_run_dir: string | null;
  exclude_nsfw_in_session: boolean;
  completed_groups_count: number;
  effective_groups_count: number;
  viewed_images_count: number;
  combos: BlindRankedCombo[];
}

export interface PendingFavoriteIntent {
  version: 1;
  style_key: string;
  label: string;
  action: "favorite" | "favorite_and_compare";
  created_at: number;
  expires_at?: number;
}

export interface GuestRevealHandoff {
  version: 1;
  created_at: number;
  result: PersistedBlindRevealedResult;
}

export interface BlindStorageWriteResult<T> {
  ok: boolean;
  storageAvailable: boolean;
  record: T;
}

export interface BlindStorageLoadResult<T> {
  record: T | null;
  expired: boolean;
  storageAvailable: boolean;
}

export interface BlindStorageMutationResult {
  ok: boolean;
  storageAvailable: boolean;
}

export interface BlindStorageSnapshot {
  storageAvailable: boolean;
  inProgress: PersistedBlindInProgressSession | null;
  lastRevealed: PersistedBlindRevealedResult | null;
}

export interface CreatePersistedInProgressParams {
  sessionId: string;
  createdAt?: number;
  updatedAt?: number;
  excludeNsfwInSession?: boolean;
  flow: BlindPickingFlowState;
}

export interface CreatePersistedRevealedParams {
  sessionId: string;
  revealedAt?: number;
  mode: BlindTestMode;
  targetRunDir: string | null;
  excludeNsfwInSession?: boolean;
  completedGroupsCount: number;
  effectiveGroupsCount: number;
  viewedImagesCount: number;
  combos: BlindRankedCombo[];
}

export type SaveLastRevealedOptions = BlindStorageOptions & {
  clearInProgress?: boolean;
};

export function resolveBlindStorageIdentity(
  userId: string | null | undefined,
): BlindStorageIdentity {
  if (typeof userId === "string") {
    const trimmed = userId.trim();
    if (trimmed.length > 0) {
      return { type: "user", userId: trimmed };
    }
  }
  return { type: "guest" };
}

export function getBlindStorageIdentitySegment(
  identity: BlindStorageIdentity,
): string {
  if (identity.type === "user") {
    return `user:${encodeURIComponent(identity.userId)}`;
  }
  return "guest";
}

export function getInProgressStorageKey(
  identity: BlindStorageIdentity,
): string {
  return `${BLIND_STORAGE_KEY_PREFIX}:${getBlindStorageIdentitySegment(identity)}:in-progress`;
}

export function getLastRevealedStorageKey(
  identity: BlindStorageIdentity,
): string {
  return `${BLIND_STORAGE_KEY_PREFIX}:${getBlindStorageIdentitySegment(identity)}:last-revealed`;
}

export function getPendingFavoriteStorageKey(
  identity: BlindStorageIdentity,
): string {
  return `${BLIND_STORAGE_KEY_PREFIX}:${getBlindStorageIdentitySegment(identity)}:pending-favorite`;
}

export function getGuestRevealHandoffStorageKey(): string {
  return `${BLIND_STORAGE_KEY_PREFIX}:guest-reveal-handoff`;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== "undefined") {
      return window.localStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

function resolveStorage(options?: BlindStorageOptions): StorageLike | null {
  if (options?.storage !== undefined) {
    return options.storage;
  }
  if (options?.getStorage) {
    try {
      return options.getStorage() ?? null;
    } catch {
      return null;
    }
  }
  return getDefaultStorage();
}

function probeStorage(storage: StorageLike): boolean {
  try {
    storage.setItem(PROBE_KEY, "ok");
    if (storage.getItem(PROBE_KEY) !== "ok") {
      try {
        storage.removeItem(PROBE_KEY);
      } catch {
        // 清理失败不影响“不可用”结论
      }
      return false;
    }
    storage.removeItem(PROBE_KEY);
    return true;
  } catch {
    try {
      storage.removeItem(PROBE_KEY);
    } catch {
      // 清理失败不影响“不可用”结论
    }
    return false;
  }
}

export function probeBlindStorageAvailability(
  options?: BlindStorageOptions,
): { available: boolean } {
  const storage = resolveStorage(options);
  if (!storage) return { available: false };
  return { available: probeStorage(storage) };
}

const FORBIDDEN_VALUE_FRAGMENTS = [
  "/api/private-object",
  "grant=",
  "proof=",
  "signature=",
  "token=",
] as const;

const FORBIDDEN_KEY_NAMES = [
  "grant",
  "proof",
  "display_url",
  "thumb_url",
  "image_url",
  "signed_url",
  "signature",
  "token",
] as const;

export function containsForbiddenPrivateCredentials(
  serialized: string,
): boolean {
  if (typeof serialized !== "string") return false;
  for (const fragment of FORBIDDEN_VALUE_FRAGMENTS) {
    if (serialized.includes(fragment)) return true;
  }
  for (const key of FORBIDDEN_KEY_NAMES) {
    if (serialized.includes(`"${key}"`)) return true;
  }
  return false;
}

function getUsableStorage(options?: BlindStorageOptions): StorageLike | null {
  const storage = resolveStorage(options);
  if (!storage) return null;
  return probeStorage(storage) ? storage : null;
}

function safeRemove(storage: StorageLike, key: string): boolean {
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function getNow(options?: BlindStorageOptions): number {
  try {
    const source = options?.now ?? Date.now;
    const value = source();
    return typeof value === "number" && Number.isFinite(value)
      ? value
      : Date.now();
  } catch {
    return Date.now();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isSlotIndex(value: unknown): value is number {
  return isNonNegativeInteger(value) && value <= 3;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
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

export function stripBlindGroupForStorage(
  group: BlindGroup | PersistedBlindGroup | null,
): PersistedBlindGroup | null {
  if (!group) return null;
  return {
    group_index: group.group_index,
    subject_key: group.subject_key,
    candidates: group.candidates.map((candidate) => ({
      slot_index: candidate.slot_index,
      slot_id: candidate.slot_id,
      subject_key: candidate.subject_key,
      combo_id: candidate.combo_id,
      stable_id: cloneStableImageId(candidate.stable_id),
    })),
  };
}

function sanitizeSessionState(session: BlindSessionState): BlindSessionState {
  return {
    mode: session.mode,
    target_run_dir: session.target_run_dir,
    submissions: session.submissions.map((submission) => {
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
      return cloned;
    }),
    shown_image_keys: [...session.shown_image_keys],
    shown_style_keys: [...session.shown_style_keys],
    shown_subject_keys: [...session.shown_subject_keys],
    last_subject_key: session.last_subject_key,
    model_appearances: { ...session.model_appearances },
  };
}

function sanitizeInProgressRecord(
  record: PersistedBlindInProgressSession,
): PersistedBlindInProgressSession {
  return {
    version: BLIND_STORAGE_VERSION,
    session_id: record.session_id,
    created_at: record.created_at,
    updated_at: record.updated_at,
    exclude_nsfw_in_session: record.exclude_nsfw_in_session,
    session: sanitizeSessionState(record.session),
    current_group: stripBlindGroupForStorage(record.current_group),
    selected_slots: [...record.selected_slots],
    exhausted: record.exhausted,
    last_submitted_group: stripBlindGroupForStorage(record.last_submitted_group),
    is_editing_previous: record.is_editing_previous,
    stashed_next_group: stripBlindGroupForStorage(record.stashed_next_group),
    stashed_exhausted: record.stashed_exhausted,
    handled_invite_milestones: [...record.handled_invite_milestones],
  };
}

export function createPersistedInProgressFromFlow(
  params: CreatePersistedInProgressParams,
  now: () => number = () => Date.now(),
): PersistedBlindInProgressSession {
  let current: number;
  try {
    current = now();
  } catch {
    current = Date.now();
  }
  return sanitizeInProgressRecord({
    version: BLIND_STORAGE_VERSION,
    session_id: params.sessionId,
    created_at: params.createdAt ?? current,
    updated_at: params.updatedAt ?? current,
    exclude_nsfw_in_session: params.excludeNsfwInSession ?? false,
    session: params.flow.session,
    current_group: params.flow.current_group,
    selected_slots: [...params.flow.selected_slots],
    exhausted: params.flow.exhausted,
    last_submitted_group: params.flow.last_submitted_group,
    is_editing_previous: params.flow.is_editing_previous,
    stashed_next_group: params.flow.stashed_next_group,
    stashed_exhausted: params.flow.stashed_exhausted,
    handled_invite_milestones: [...params.flow.handled_invite_milestones],
  });
}

function isValidPersistedGroup(value: unknown): value is PersistedBlindGroup {
  if (!isRecord(value)) return false;
  if (!isNonNegativeInteger(value.group_index)) return false;
  if (!isNonEmptyString(value.subject_key)) return false;
  if (!Array.isArray(value.candidates)) return false;
  return value.candidates.every((candidate) => {
    if (!isRecord(candidate)) return false;
    return (
      isSlotIndex(candidate.slot_index) &&
      isNonEmptyString(candidate.slot_id) &&
      isNonEmptyString(candidate.subject_key) &&
      typeof candidate.combo_id === "string" &&
      parseComboId(candidate.combo_id) !== null &&
      isStableImageId(candidate.stable_id)
    );
  });
}

function isValidSubmission(value: unknown): value is BlindGroupSubmission {
  if (!isRecord(value)) return false;
  if (!isNonNegativeInteger(value.group_index)) return false;
  if (!isNonEmptyString(value.subject_key)) return false;
  if (!Array.isArray(value.candidates)) return false;
  if (
    !value.candidates.every(
      (candidate) =>
        isRecord(candidate) &&
        isSlotIndex(candidate.slot_index) &&
        typeof candidate.combo_id === "string" &&
        parseComboId(candidate.combo_id) !== null &&
        isStableImageId(candidate.stable_id),
    )
  ) {
    return false;
  }
  if (
    !Array.isArray(value.selected_slot_indexes) ||
    !value.selected_slot_indexes.every(isSlotIndex)
  ) {
    return false;
  }
  return value.skipped === undefined || typeof value.skipped === "boolean";
}

function isValidSessionState(value: unknown): value is BlindSessionState {
  if (!isRecord(value)) return false;
  if (value.mode !== "free" && value.mode !== "model") return false;
  if (
    value.target_run_dir !== null &&
    !(
      typeof value.target_run_dir === "string" &&
      isValidRunDir(value.target_run_dir)
    )
  ) {
    return false;
  }
  if (
    !Array.isArray(value.submissions) ||
    !value.submissions.every(isValidSubmission)
  ) {
    return false;
  }
  if (
    !isStringArray(value.shown_image_keys) ||
    !isStringArray(value.shown_style_keys) ||
    !isStringArray(value.shown_subject_keys)
  ) {
    return false;
  }
  if (
    value.last_subject_key !== null &&
    typeof value.last_subject_key !== "string"
  ) {
    return false;
  }
  if (!isRecord(value.model_appearances)) return false;
  return Object.values(value.model_appearances).every(isNonNegativeInteger);
}

function isValidInProgressRecord(
  value: unknown,
): value is PersistedBlindInProgressSession {
  if (!isRecord(value)) return false;
  if (value.version !== BLIND_STORAGE_VERSION) return false;
  if (!isNonEmptyString(value.session_id)) return false;
  if (!isFiniteNumber(value.created_at) || !isFiniteNumber(value.updated_at)) {
    return false;
  }
  if (typeof value.exclude_nsfw_in_session !== "boolean") return false;
  if (!isValidSessionState(value.session)) return false;
  if (
    value.current_group !== null &&
    !isValidPersistedGroup(value.current_group)
  ) {
    return false;
  }
  if (
    !Array.isArray(value.selected_slots) ||
    !value.selected_slots.every(isSlotIndex)
  ) {
    return false;
  }
  if (typeof value.exhausted !== "boolean") return false;
  if (
    value.last_submitted_group !== null &&
    !isValidPersistedGroup(value.last_submitted_group)
  ) {
    return false;
  }
  if (typeof value.is_editing_previous !== "boolean") return false;
  if (
    value.stashed_next_group !== null &&
    !isValidPersistedGroup(value.stashed_next_group)
  ) {
    return false;
  }
  if (typeof value.stashed_exhausted !== "boolean") return false;
  return (
    Array.isArray(value.handled_invite_milestones) &&
    value.handled_invite_milestones.every(isNonNegativeInteger)
  );
}

function readInProgress(
  storage: StorageLike,
  identity: BlindStorageIdentity,
  nowMs: number,
): BlindStorageLoadResult<PersistedBlindInProgressSession> {
  const key = getInProgressStorageKey(identity);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { record: null, expired: false, storageAvailable: false };
  }
  if (raw === null || raw === undefined) {
    return { record: null, expired: false, storageAvailable: true };
  }
  if (
    typeof raw !== "string" ||
    containsForbiddenPrivateCredentials(raw)
  ) {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  if (!isValidInProgressRecord(parsed)) {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  const record = sanitizeInProgressRecord(parsed);
  if (nowMs - record.updated_at >= BLIND_IN_PROGRESS_TTL_MS) {
    safeRemove(storage, key);
    return { record: null, expired: true, storageAvailable: true };
  }
  return {
    record,
    expired: false,
    storageAvailable: true,
  };
}

export function saveInProgressSession(
  identity: BlindStorageIdentity,
  record: PersistedBlindInProgressSession,
  options?: BlindStorageOptions,
): BlindStorageWriteResult<PersistedBlindInProgressSession> {
  const sanitized = sanitizeInProgressRecord(record);
  const storage = getUsableStorage(options);
  if (!storage) {
    return { ok: false, storageAvailable: false, record: sanitized };
  }
  let json: string;
  try {
    json = JSON.stringify(sanitized);
  } catch {
    return { ok: false, storageAvailable: true, record: sanitized };
  }
  if (containsForbiddenPrivateCredentials(json)) {
    return { ok: false, storageAvailable: true, record: sanitized };
  }
  try {
    storage.setItem(getInProgressStorageKey(identity), json);
    return { ok: true, storageAvailable: true, record: sanitized };
  } catch {
    return { ok: false, storageAvailable: false, record: sanitized };
  }
}

export function loadInProgressSession(
  identity: BlindStorageIdentity,
  options?: BlindStorageOptions,
): BlindStorageLoadResult<PersistedBlindInProgressSession> {
  const storage = getUsableStorage(options);
  if (!storage) {
    return { record: null, expired: false, storageAvailable: false };
  }
  return readInProgress(storage, identity, getNow(options));
}

function sanitizeRankedCombo(combo: BlindRankedCombo): BlindRankedCombo {
  return {
    combo_id: combo.combo_id,
    run_dir: combo.run_dir,
    style_key: combo.style_key,
    y_index: combo.y_index,
    selected_subject_keys: [...combo.selected_subject_keys],
    selected_subject_count: combo.selected_subject_count,
    selected_count: combo.selected_count,
    shown_count: combo.shown_count,
    selection_rate: combo.selection_rate,
    first_selected_order: combo.first_selected_order,
    picked_images: combo.picked_images.map(cloneStableImageId),
  };
}

function sanitizeRevealedResult(
  record: PersistedBlindRevealedResult,
): PersistedBlindRevealedResult {
  return {
    version: BLIND_STORAGE_VERSION,
    session_id: record.session_id,
    revealed_at: record.revealed_at,
    mode: record.mode,
    target_run_dir: record.target_run_dir,
    exclude_nsfw_in_session: record.exclude_nsfw_in_session,
    completed_groups_count: record.completed_groups_count,
    effective_groups_count: record.effective_groups_count,
    viewed_images_count: record.viewed_images_count,
    combos: record.combos.map(sanitizeRankedCombo),
  };
}

export function createPersistedRevealedResult(
  params: CreatePersistedRevealedParams,
  now: () => number = () => Date.now(),
): PersistedBlindRevealedResult {
  let current: number;
  try {
    current = now();
  } catch {
    current = Date.now();
  }
  return sanitizeRevealedResult({
    version: BLIND_STORAGE_VERSION,
    session_id: params.sessionId,
    revealed_at: params.revealedAt ?? current,
    mode: params.mode,
    target_run_dir: params.targetRunDir,
    exclude_nsfw_in_session: params.excludeNsfwInSession ?? false,
    completed_groups_count: params.completedGroupsCount,
    effective_groups_count: params.effectiveGroupsCount,
    viewed_images_count: params.viewedImagesCount,
    combos: params.combos,
  });
}

function isValidRankedCombo(value: unknown): value is BlindRankedCombo {
  if (!isRecord(value)) return false;
  if (
    typeof value.combo_id !== "string" ||
    parseComboId(value.combo_id) === null
  ) {
    return false;
  }
  if (typeof value.run_dir !== "string" || !isValidRunDir(value.run_dir)) {
    return false;
  }
  if (!isNonEmptyString(value.style_key)) return false;
  if (!isNonNegativeInteger(value.y_index)) return false;
  if (!isStringArray(value.selected_subject_keys)) return false;
  if (
    !isNonNegativeInteger(value.selected_subject_count) ||
    !isNonNegativeInteger(value.selected_count) ||
    !isNonNegativeInteger(value.shown_count)
  ) {
    return false;
  }
  if (!isFiniteNumber(value.selection_rate) || value.selection_rate < 0) {
    return false;
  }
  if (
    !isFiniteNumber(value.first_selected_order) ||
    value.first_selected_order < 0
  ) {
    return false;
  }
  return (
    Array.isArray(value.picked_images) &&
    value.picked_images.every(isStableImageId)
  );
}

function isValidRevealedResult(
  value: unknown,
): value is PersistedBlindRevealedResult {
  if (!isRecord(value)) return false;
  if (value.version !== BLIND_STORAGE_VERSION) return false;
  if (!isNonEmptyString(value.session_id)) return false;
  if (!isFiniteNumber(value.revealed_at)) return false;
  if (value.mode !== "free" && value.mode !== "model") return false;
  if (
    value.target_run_dir !== null &&
    !(
      typeof value.target_run_dir === "string" &&
      isValidRunDir(value.target_run_dir)
    )
  ) {
    return false;
  }
  if (typeof value.exclude_nsfw_in_session !== "boolean") return false;
  if (
    !isNonNegativeInteger(value.completed_groups_count) ||
    !isNonNegativeInteger(value.effective_groups_count) ||
    !isNonNegativeInteger(value.viewed_images_count)
  ) {
    return false;
  }
  return (
    Array.isArray(value.combos) && value.combos.every(isValidRankedCombo)
  );
}

function readRevealed(
  storage: StorageLike,
  identity: BlindStorageIdentity,
  nowMs: number,
): BlindStorageLoadResult<PersistedBlindRevealedResult> {
  const key = getLastRevealedStorageKey(identity);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { record: null, expired: false, storageAvailable: false };
  }
  if (raw === null || raw === undefined) {
    return { record: null, expired: false, storageAvailable: true };
  }
  if (
    typeof raw !== "string" ||
    containsForbiddenPrivateCredentials(raw)
  ) {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  if (!isValidRevealedResult(parsed)) {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  const record = sanitizeRevealedResult(parsed);
  if (nowMs - record.revealed_at >= BLIND_LAST_REVEALED_TTL_MS) {
    safeRemove(storage, key);
    return { record: null, expired: true, storageAvailable: true };
  }
  return { record, expired: false, storageAvailable: true };
}

export function saveLastRevealedResult(
  identity: BlindStorageIdentity,
  record: PersistedBlindRevealedResult,
  options?: SaveLastRevealedOptions,
): BlindStorageWriteResult<PersistedBlindRevealedResult> {
  const sanitized = sanitizeRevealedResult(record);
  const storage = getUsableStorage(options);
  if (!storage) {
    return { ok: false, storageAvailable: false, record: sanitized };
  }
  let json: string;
  try {
    json = JSON.stringify(sanitized);
  } catch {
    return { ok: false, storageAvailable: true, record: sanitized };
  }
  if (containsForbiddenPrivateCredentials(json)) {
    return { ok: false, storageAvailable: true, record: sanitized };
  }
  try {
    storage.setItem(getLastRevealedStorageKey(identity), json);
  } catch {
    return { ok: false, storageAvailable: false, record: sanitized };
  }
  if (options?.clearInProgress !== false) {
    safeRemove(storage, getInProgressStorageKey(identity));
  }
  return { ok: true, storageAvailable: true, record: sanitized };
}

export function loadLastRevealedResult(
  identity: BlindStorageIdentity,
  options?: BlindStorageOptions,
): BlindStorageLoadResult<PersistedBlindRevealedResult> {
  const storage = getUsableStorage(options);
  if (!storage) {
    return { record: null, expired: false, storageAvailable: false };
  }
  return readRevealed(storage, identity, getNow(options));
}

export function loadBlindStorageSnapshot(
  identity: BlindStorageIdentity,
  options?: BlindStorageOptions,
): BlindStorageSnapshot {
  const storage = getUsableStorage(options);
  if (!storage) {
    return { storageAvailable: false, inProgress: null, lastRevealed: null };
  }
  const nowMs = getNow(options);
  const inProgress = readInProgress(storage, identity, nowMs);
  const lastRevealed = readRevealed(storage, identity, nowMs);
  return {
    storageAvailable:
      inProgress.storageAvailable && lastRevealed.storageAvailable,
    inProgress: inProgress.record,
    lastRevealed: lastRevealed.record,
  };
}

export function deleteInProgressSession(
  identity: BlindStorageIdentity,
  options?: BlindStorageOptions,
): BlindStorageMutationResult {
  const storage = getUsableStorage(options);
  if (!storage) return { ok: false, storageAvailable: false };
  const removed = safeRemove(storage, getInProgressStorageKey(identity));
  return { ok: removed, storageAvailable: removed };
}

export function deleteLastRevealedResult(
  identity: BlindStorageIdentity,
  options?: BlindStorageOptions,
): BlindStorageMutationResult {
  const storage = getUsableStorage(options);
  if (!storage) return { ok: false, storageAvailable: false };
  const removed = safeRemove(storage, getLastRevealedStorageKey(identity));
  return { ok: removed, storageAvailable: removed };
}

export function clearBlindStorageForIdentity(
  identity: BlindStorageIdentity,
  options?: BlindStorageOptions,
): BlindStorageMutationResult {
  const storage = getUsableStorage(options);
  if (!storage) return { ok: false, storageAvailable: false };
  const keys = [
    getInProgressStorageKey(identity),
    getLastRevealedStorageKey(identity),
    getPendingFavoriteStorageKey(identity),
  ];
  if (identity.type === "guest") {
    keys.push(getGuestRevealHandoffStorageKey());
  }
  let ok = true;
  for (const key of keys) {
    if (!safeRemove(storage, key)) ok = false;
  }
  return { ok, storageAvailable: ok };
}

function sanitizePendingFavoriteIntent(
  intent: PendingFavoriteIntent,
): PendingFavoriteIntent {
  const sanitized: PendingFavoriteIntent = {
    version: BLIND_STORAGE_VERSION,
    style_key: intent.style_key,
    label: intent.label,
    action: intent.action,
    created_at: intent.created_at,
  };
  if (isFiniteNumber(intent.expires_at)) {
    sanitized.expires_at = intent.expires_at;
  }
  return sanitized;
}

function isValidPendingFavoriteIntent(
  value: unknown,
): value is PendingFavoriteIntent {
  if (!isRecord(value)) return false;
  if (value.version !== BLIND_STORAGE_VERSION) return false;
  if (!isNonEmptyString(value.style_key)) return false;
  if (typeof value.label !== "string") return false;
  if (
    value.action !== "favorite" &&
    value.action !== "favorite_and_compare"
  ) {
    return false;
  }
  if (!isFiniteNumber(value.created_at)) return false;
  return value.expires_at === undefined || isFiniteNumber(value.expires_at);
}

export function savePendingFavoriteIntent(
  identity: BlindStorageIdentity,
  intent: PendingFavoriteIntent,
  options?: BlindStorageOptions,
): BlindStorageMutationResult {
  const sanitized = sanitizePendingFavoriteIntent(intent);
  const storage = getUsableStorage(options);
  if (!storage) return { ok: false, storageAvailable: false };
  let json: string;
  try {
    json = JSON.stringify(sanitized);
  } catch {
    return { ok: false, storageAvailable: true };
  }
  if (containsForbiddenPrivateCredentials(json)) {
    return { ok: false, storageAvailable: true };
  }
  try {
    storage.setItem(getPendingFavoriteStorageKey(identity), json);
    return { ok: true, storageAvailable: true };
  } catch {
    return { ok: false, storageAvailable: false };
  }
}

export function loadPendingFavoriteIntent(
  identity: BlindStorageIdentity,
  options?: BlindStorageOptions,
): BlindStorageLoadResult<PendingFavoriteIntent> {
  const storage = getUsableStorage(options);
  if (!storage) {
    return { record: null, expired: false, storageAvailable: false };
  }
  const key = getPendingFavoriteStorageKey(identity);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { record: null, expired: false, storageAvailable: false };
  }
  if (raw === null || raw === undefined) {
    return { record: null, expired: false, storageAvailable: true };
  }
  if (typeof raw !== "string" || containsForbiddenPrivateCredentials(raw)) {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  if (!isValidPendingFavoriteIntent(parsed)) {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  const record = sanitizePendingFavoriteIntent(parsed);
  const nowMs = getNow(options);
  if (
    nowMs - record.created_at >= BLIND_PENDING_FAVORITE_TTL_MS ||
    (record.expires_at !== undefined && nowMs >= record.expires_at)
  ) {
    safeRemove(storage, key);
    return { record: null, expired: true, storageAvailable: true };
  }
  return { record, expired: false, storageAvailable: true };
}

export function clearPendingFavoriteIntent(
  identity: BlindStorageIdentity,
  options?: BlindStorageOptions,
): BlindStorageMutationResult {
  const storage = getUsableStorage(options);
  if (!storage) return { ok: false, storageAvailable: false };
  const removed = safeRemove(storage, getPendingFavoriteStorageKey(identity));
  return { ok: removed, storageAvailable: removed };
}

function sanitizeGuestRevealHandoff(
  handoff: GuestRevealHandoff,
): GuestRevealHandoff {
  return {
    version: BLIND_STORAGE_VERSION,
    created_at: handoff.created_at,
    result: sanitizeRevealedResult(handoff.result),
  };
}

function isValidGuestRevealHandoff(
  value: unknown,
): value is GuestRevealHandoff {
  if (!isRecord(value)) return false;
  if (value.version !== BLIND_STORAGE_VERSION) return false;
  if (!isFiniteNumber(value.created_at)) return false;
  return isValidRevealedResult(value.result);
}

export function saveGuestRevealHandoff(
  handoff: GuestRevealHandoff,
  options?: BlindStorageOptions,
): BlindStorageMutationResult {
  const sanitized = sanitizeGuestRevealHandoff(handoff);
  const storage = getUsableStorage(options);
  if (!storage) return { ok: false, storageAvailable: false };
  let json: string;
  try {
    json = JSON.stringify(sanitized);
  } catch {
    return { ok: false, storageAvailable: true };
  }
  if (containsForbiddenPrivateCredentials(json)) {
    return { ok: false, storageAvailable: true };
  }
  try {
    storage.setItem(getGuestRevealHandoffStorageKey(), json);
    return { ok: true, storageAvailable: true };
  } catch {
    return { ok: false, storageAvailable: false };
  }
}

export function consumeGuestRevealHandoff(
  options?: BlindStorageOptions,
): BlindStorageLoadResult<GuestRevealHandoff> {
  const storage = getUsableStorage(options);
  if (!storage) {
    return { record: null, expired: false, storageAvailable: false };
  }
  const key = getGuestRevealHandoffStorageKey();
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { record: null, expired: false, storageAvailable: false };
  }
  if (raw === null || raw === undefined) {
    return { record: null, expired: false, storageAvailable: true };
  }
  if (typeof raw !== "string" || containsForbiddenPrivateCredentials(raw)) {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  if (!isValidGuestRevealHandoff(parsed)) {
    safeRemove(storage, key);
    return { record: null, expired: false, storageAvailable: true };
  }
  const record = sanitizeGuestRevealHandoff(parsed);
  if (getNow(options) - record.created_at >= BLIND_GUEST_HANDOFF_TTL_MS) {
    safeRemove(storage, key);
    return { record: null, expired: true, storageAvailable: true };
  }
  const removed = safeRemove(storage, key);
  if (!removed) {
    return { record: null, expired: false, storageAvailable: false };
  }
  return { record, expired: false, storageAvailable: true };
}

export function clearGuestRevealHandoff(
  options?: BlindStorageOptions,
): BlindStorageMutationResult {
  const storage = getUsableStorage(options);
  if (!storage) return { ok: false, storageAvailable: false };
  const removed = safeRemove(storage, getGuestRevealHandoffStorageKey());
  return { ok: removed, storageAvailable: removed };
}
