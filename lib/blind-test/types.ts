import { isValidRunDir } from "../comfyui-types";
import { isStyleKey } from "../style-favorites";

export type BlindTestMode = "free" | "model";

export type BlindSamplerSlotKind = "new" | "recheck" | "cross_model";

export interface BlindComboHistoryEntry {
  /** 本局中该组合已展示过的所有不同题材（含有效提交与跳过） */
  shown_subject_keys: string[];
  /** 本局中该组合被有效选中的所有不同题材（仅有效提交中选中计入） */
  selected_subject_keys: string[];
  /** 本局中该组合最后一次出现的 0-based 组号（含有效提交与跳过） */
  last_shown_group_index: number;
}

export type BlindSessionStatus = "picking" | "revealed";

export type BlindSummaryReason = "invite" | "manual" | "exhausted";

export interface BlindInviteConfig {
  initial_invite_groups: number;
  subsequent_invite_interval: number;
}

export interface BlindAnonymousSummary {
  viewed_images_count: number;
  selected_combo_count: number;
  repeated_combo_count: number;
  completed_groups_count: number;
  effective_groups_count: number;
  has_selections: boolean;
}

export type BlindViewerVisibility = "public" | "auth_sfw" | "auth_nsfw";

export type BlindImageCategory = "normal" | "advance" | "nsfw";

export type BlindVariantBucket = "public" | "private";

export interface BlindSubjectLabel {
  zh?: string | null;
  en?: string | null;
}

/**
 * 盲测图片的稳定匿名标识。
 * 只保存定位所需字段，绝不包含 grant、proof 或签名 URL。
 */
export interface StableImageId {
  run_dir: string;
  y_index: number;
  x_index: number;
  batch_index: number;
  cache_key: string;
}

export interface BlindImageVariantRef {
  bucket: BlindVariantBucket;
  key: string;
  cache_key: string;
}

export interface BlindRawCellCandidate {
  run_dir: string;
  model_name: string;
  style_key: string;
  y_index: number;
  x_index: number;
  batch_index: number;
  subject_key: string;
  subject_label: BlindSubjectLabel | null;
  category: BlindImageCategory;
  width: number | null;
  height: number | null;
  blurhash: string | null;
  thumb_webp?: BlindImageVariantRef | null;
  thumb_avif?: BlindImageVariantRef | null;
  display_webp?: BlindImageVariantRef | null;
  display_avif?: BlindImageVariantRef | null;
}

export interface BlindCandidateImage {
  display_url: string;
  thumb_url: string | null;
  width: number | null;
  height: number | null;
  blurhash: string | null;
  is_private: boolean;
}

/** 揭晓前的匿名候选：绝不含模型名、画师串、prompt 或题材文案。 */
export interface BlindCandidateCard {
  slot_index: number;
  slot_id: string;
  subject_key: string;
  combo_id: string;
  stable_id: StableImageId;
  image: BlindCandidateImage;
}

export interface BlindGroup {
  group_index: number;
  subject_key: string;
  candidates: BlindCandidateCard[];
}

export type BlindSubmissionKind = "effective" | "skipped";

export type BlindGroupSubmissionAction = "selected" | "dislike_all" | "skip";

export interface BlindGroupSubmission {
  group_index: number;
  subject_key: string;
  candidates: {
    slot_index: number;
    combo_id: string;
    stable_id: StableImageId;
  }[];
  selected_slot_indexes: number[];
  skipped?: boolean;
  incomplete?: boolean;
}

export interface BlindRankedCombo {
  combo_id: string;
  run_dir: string;
  style_key: string;
  y_index: number;
  selected_subject_keys: string[];
  selected_subject_count: number;
  selected_count: number;
  shown_count: number;
  selection_rate: number;
  first_selected_order: number;
  picked_images: StableImageId[];
}

export interface BlindSessionState {
  mode: BlindTestMode;
  target_run_dir: string | null;
  exclude_nsfw_in_session?: boolean;
  submissions: BlindGroupSubmission[];
  shown_image_keys: string[];
  shown_style_keys: string[];
  shown_subject_keys: string[];
  last_subject_key: string | null;
  model_appearances: Record<string, number>;
}

export interface BlindPickingFlowState {
  session: BlindSessionState;
  current_group: BlindGroup | null;
  selected_slots: number[];
  exhausted: boolean;
  last_submitted_group: BlindGroup | null;
  is_editing_previous: boolean;
  stashed_next_group: BlindGroup | null;
  stashed_exhausted: boolean;
  status: BlindSessionStatus;
  handled_invite_milestones: number[];
}

export interface BlindCatalogModel {
  run_dir: string;
  name: string;
  published_at: string | null;
}

export interface BlindCatalogResponse {
  viewer_variant: BlindViewerVisibility;
  is_authenticated: boolean;
  global_show_nsfw: boolean;
  nsfw_enabled: boolean;
  models: BlindCatalogModel[];
  can_start: boolean;
}

export interface BlindReplaceSlotRequest {
  group_index: number;
  slot_index: number;
  subject_key: string;
  keep_style_keys: string[];
  excluded_image_keys: string[];
}

export interface BlindDrawRequest {
  mode?: BlindTestMode;
  target_run_dir?: string | null;
  exclude_nsfw_in_session?: boolean;
  shown_image_keys?: string[];
  shown_style_keys?: string[];
  shown_subject_keys?: string[];
  last_subject_key?: string | null;
  model_appearances?: Record<string, number>;
  group_index?: number;
  combo_history?: Record<string, BlindComboHistoryEntry>;
  replace_slot?: BlindReplaceSlotRequest;
}

export type BlindDrawResponse =
  | { exhausted: true; viewer_variant: BlindViewerVisibility }
  | {
      exhausted: false;
      viewer_variant: BlindViewerVisibility;
      group: BlindGroup;
    };

export type BlindImageUnavailableReason = "permission_or_not_found";

export type BlindReplaceSlotResponse =
  | {
      replaced: true;
      viewer_variant: BlindViewerVisibility;
      candidate: BlindCandidateCard;
    }
  | {
      replaced: false;
      exhausted: true;
      viewer_variant: BlindViewerVisibility;
    };

export interface BlindRevealedSampleImage {
  stable_id: StableImageId;
  display_url: string | null;
  thumb_url: string | null;
  width: number | null;
  height: number | null;
  blurhash: string | null;
  is_private: boolean;
  unavailable?: boolean;
  unavailable_reason?: BlindImageUnavailableReason;
}

export interface BlindYPromptParts {
  artist: string | null;
  common_prompt: string | null;
}

export interface BlindRelatedModelMatch {
  combo_id: string;
  run_dir: string;
  model_name: string;
  rank: number;
}

export interface BlindRevealedCombo {
  combo_id: string;
  run_dir: string;
  model_name: string;
  style_key: string;
  y_index: number;
  artist_label: string;
  y_prompt_parts?: BlindYPromptParts | null;
  selected_subject_count: number;
  selected_subject_labels: BlindSubjectLabel[];
  selected_count: number;
  shown_count: number;
  selection_rate: number;
  picked_images: BlindRevealedSampleImage[];
  sample_images: BlindRevealedSampleImage[];
  extra_sample_images?: BlindRevealedSampleImage[];
}

export interface BlindRevealRequest {
  combos: BlindRankedCombo[];
  exclude_nsfw_in_session?: boolean;
}

export interface BlindRevealResponse {
  viewer_variant: BlindViewerVisibility;
  results: BlindRevealedCombo[];
}

export interface BlindResolveRequest {
  images: StableImageId[];
  exclude_nsfw_in_session?: boolean;
}

export type BlindResolvedImageItem =
  | {
      status: "available";
      stable_id: StableImageId;
      image: BlindCandidateImage;
    }
  | {
      status: "unavailable";
      stable_id: StableImageId;
      reason: BlindImageUnavailableReason;
    };

export interface BlindResolveResponse {
  viewer_variant: BlindViewerVisibility;
  items: BlindResolvedImageItem[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

const STABLE_ID_ALLOWED_KEYS = new Set([
  "run_dir",
  "y_index",
  "x_index",
  "batch_index",
  "cache_key",
]);

const STABLE_ID_FORBIDDEN_KEYS = [
  "grant",
  "proof",
  "signed_url",
  "display_url",
  "thumb_url",
  "url",
  "signature",
  "token",
] as const;

const CANDIDATE_CARD_ALLOWED_KEYS = new Set([
  "slot_index",
  "slot_id",
  "subject_key",
  "combo_id",
  "stable_id",
  "image",
]);

const CANDIDATE_IMAGE_ALLOWED_KEYS = new Set([
  "display_url",
  "thumb_url",
  "width",
  "height",
  "blurhash",
  "is_private",
]);

const ANONYMOUS_SUMMARY_ALLOWED_KEYS = new Set([
  "viewed_images_count",
  "selected_combo_count",
  "repeated_combo_count",
  "completed_groups_count",
  "effective_groups_count",
  "has_selections",
]);

export function serializeStableImageId(id: StableImageId): string {
  return `${id.run_dir}:${id.y_index}:${id.x_index}:${id.batch_index}:${id.cache_key}`;
}

/** 校验匿名摘要白名单结构：任何来源识别字段或未知字段都视为泄漏。 */
export function isBlindAnonymousSummary(
  value: unknown,
): value is BlindAnonymousSummary {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  if (
    keys.length !== ANONYMOUS_SUMMARY_ALLOWED_KEYS.size ||
    keys.some((key) => !ANONYMOUS_SUMMARY_ALLOWED_KEYS.has(key))
  ) {
    return false;
  }
  return (
    isNonNegativeInteger(value.viewed_images_count) &&
    isNonNegativeInteger(value.selected_combo_count) &&
    isNonNegativeInteger(value.repeated_combo_count) &&
    isNonNegativeInteger(value.completed_groups_count) &&
    isNonNegativeInteger(value.effective_groups_count) &&
    typeof value.has_selections === "boolean"
  );
}

export function isStableImageId(value: unknown): value is StableImageId {
  if (!isRecord(value)) return false;
  for (const key of STABLE_ID_FORBIDDEN_KEYS) {
    if (Object.prototype.hasOwnProperty.call(value, key)) return false;
  }
  if (
    Object.keys(value).some((key) => !STABLE_ID_ALLOWED_KEYS.has(key))
  ) {
    return false;
  }
  return (
    typeof value.run_dir === "string" &&
    isValidRunDir(value.run_dir) &&
    isNonNegativeInteger(value.y_index) &&
    isNonNegativeInteger(value.x_index) &&
    isNonNegativeInteger(value.batch_index) &&
    typeof value.cache_key === "string" &&
    value.cache_key.length > 0 &&
    !value.cache_key.includes(":")
  );
}

export function parseStableImageId(raw: string): StableImageId | null {
  if (typeof raw !== "string") return null;
  const parts = raw.split(":");
  if (parts.length !== 5) return null;
  const [runDir, yRaw, xRaw, batchRaw, cacheKey] = parts;
  if (!/^\d+$/.test(yRaw) || !/^\d+$/.test(xRaw) || !/^\d+$/.test(batchRaw)) {
    return null;
  }
  const candidate: StableImageId = {
    run_dir: runDir,
    y_index: Number(yRaw),
    x_index: Number(xRaw),
    batch_index: Number(batchRaw),
    cache_key: cacheKey,
  };
  return isStableImageId(candidate) ? candidate : null;
}

export function makeComboId(runDir: string, styleKey: string): string {
  return `${runDir}::${styleKey}`;
}

export function parseComboId(
  comboId: string,
): { runDir: string; styleKey: string } | null {
  if (typeof comboId !== "string") return null;
  const separator = comboId.indexOf("::");
  if (separator <= 0) return null;
  const runDir = comboId.slice(0, separator);
  const styleKey = comboId.slice(separator + 2);
  if (comboId.indexOf("::", separator + 2) !== -1) return null;
  if (!isValidRunDir(runDir) || !isStyleKey(styleKey)) return null;
  return { runDir, styleKey };
}

/** 校验匿名候选卡片结构：任何来源识别字段或未知字段都视为泄漏。 */
export function isBlindCandidateCard(
  value: unknown,
): value is BlindCandidateCard {
  if (!isRecord(value)) return false;
  if (
    Object.keys(value).some((key) => !CANDIDATE_CARD_ALLOWED_KEYS.has(key))
  ) {
    return false;
  }
  if (
    !isNonNegativeInteger(value.slot_index) ||
    value.slot_index > 3 ||
    typeof value.slot_id !== "string" ||
    value.slot_id.length === 0 ||
    typeof value.subject_key !== "string" ||
    value.subject_key.length === 0 ||
    typeof value.combo_id !== "string" ||
    !parseComboId(value.combo_id) ||
    !isStableImageId(value.stable_id)
  ) {
    return false;
  }
  return isBlindCandidateImageValue(value.image);
}

function isBlindCandidateImageValue(
  value: unknown,
): value is BlindCandidateImage {
  if (!isRecord(value)) return false;
  if (
    Object.keys(value).some((key) => !CANDIDATE_IMAGE_ALLOWED_KEYS.has(key))
  ) {
    return false;
  }
  return (
    typeof value.display_url === "string" &&
    value.display_url.length > 0 &&
    (value.thumb_url === null || typeof value.thumb_url === "string") &&
    (value.width === null ||
      (typeof value.width === "number" &&
        Number.isFinite(value.width) &&
        value.width >= 0)) &&
    (value.height === null ||
      (typeof value.height === "number" &&
        Number.isFinite(value.height) &&
        value.height >= 0)) &&
    (value.blurhash === null || typeof value.blurhash === "string") &&
    typeof value.is_private === "boolean"
  );
}

const RESOLVED_ITEM_AVAILABLE_ALLOWED_KEYS = new Set([
  "status",
  "stable_id",
  "image",
]);

const RESOLVED_ITEM_UNAVAILABLE_ALLOWED_KEYS = new Set([
  "status",
  "stable_id",
  "reason",
]);

const RESOLVE_REQUEST_ALLOWED_KEYS = new Set([
  "images",
  "exclude_nsfw_in_session",
]);

function isBlindViewerVisibility(
  value: unknown,
): value is BlindViewerVisibility {
  return (
    value === "public" || value === "auth_sfw" || value === "auth_nsfw"
  );
}

export function isBlindResolvedImageItem(
  value: unknown,
): value is BlindResolvedImageItem {
  if (!isRecord(value)) return false;
  if (value.status === "available") {
    const keys = Object.keys(value);
    if (
      keys.length !== RESOLVED_ITEM_AVAILABLE_ALLOWED_KEYS.size ||
      keys.some((key) => !RESOLVED_ITEM_AVAILABLE_ALLOWED_KEYS.has(key))
    ) {
      return false;
    }
    return (
      isStableImageId(value.stable_id) &&
      isBlindCandidateImageValue(value.image)
    );
  }
  if (value.status === "unavailable") {
    const keys = Object.keys(value);
    if (
      keys.length !== RESOLVED_ITEM_UNAVAILABLE_ALLOWED_KEYS.size ||
      keys.some((key) => !RESOLVED_ITEM_UNAVAILABLE_ALLOWED_KEYS.has(key))
    ) {
      return false;
    }
    return (
      isStableImageId(value.stable_id) &&
      value.reason === "permission_or_not_found"
    );
  }
  return false;
}

export function isBlindResolveResponse(
  value: unknown,
): value is BlindResolveResponse {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  if (
    keys.length !== 2 ||
    keys.some((key) => key !== "viewer_variant" && key !== "items")
  ) {
    return false;
  }
  return (
    isBlindViewerVisibility(value.viewer_variant) &&
    Array.isArray(value.items) &&
    value.items.every(isBlindResolvedImageItem)
  );
}

export function parseBlindResolveRequest(
  value: unknown,
  maxImages = 100,
): BlindResolveRequest | null {
  if (!isRecord(value)) return null;
  if (
    Object.keys(value).some((key) => !RESOLVE_REQUEST_ALLOWED_KEYS.has(key))
  ) {
    return null;
  }
  if (!Array.isArray(value.images) || value.images.length > maxImages) {
    return null;
  }
  const images: StableImageId[] = [];
  for (const raw of value.images) {
    if (!isStableImageId(raw)) return null;
    images.push({ ...raw });
  }
  const parsed: BlindResolveRequest = { images };
  if (value.exclude_nsfw_in_session !== undefined) {
    if (typeof value.exclude_nsfw_in_session !== "boolean") return null;
    parsed.exclude_nsfw_in_session = value.exclude_nsfw_in_session;
  }
  return parsed;
}

export interface BlindResolvedCandidateSelection {
  display: BlindImageVariantRef;
  thumb: BlindImageVariantRef | null;
  isPrivate: boolean;
}

export interface BlindResolvedCandidateContext {
  candidate: BlindRawCellCandidate | null | undefined;
  hasRunInfo: boolean;
  selected: BlindResolvedCandidateSelection | null;
}

export function resolveBlindResolvedImageItem(
  stableId: StableImageId,
  context: BlindResolvedCandidateContext,
  buildUrl: (
    candidate: BlindRawCellCandidate,
    ref: BlindImageVariantRef,
  ) => string,
): BlindResolvedImageItem {
  const { candidate, hasRunInfo, selected } = context;
  if (
    !hasRunInfo ||
    !candidate ||
    !selected ||
    candidate.run_dir !== stableId.run_dir ||
    candidate.y_index !== stableId.y_index ||
    candidate.x_index !== stableId.x_index ||
    candidate.batch_index !== stableId.batch_index ||
    selected.display.cache_key !== stableId.cache_key
  ) {
    return {
      status: "unavailable",
      stable_id: { ...stableId },
      reason: "permission_or_not_found",
    };
  }

  const item: BlindResolvedImageItem = {
    status: "available",
    stable_id: { ...stableId },
    image: {
      display_url: buildUrl(candidate, selected.display),
      thumb_url: selected.thumb
        ? buildUrl(candidate, selected.thumb)
        : null,
      width: candidate.width,
      height: candidate.height,
      blurhash: candidate.blurhash,
      is_private: selected.isPrivate,
    },
  };
  if (!isBlindResolvedImageItem(item)) {
    throw new Error("Invalid resolved blind image item");
  }
  return item;
}

const MAX_REPLACE_SLOT_STRING_LENGTH = 500;
const MAX_REPLACE_SLOT_KEEP_STYLE_KEYS = 10;
const MAX_REPLACE_SLOT_LIST_ITEMS = 10000;

/** 校验单槽替换请求结构，供 draw route 与客户端契约共用。 */
export function isBlindReplaceSlotRequest(
  value: unknown,
): value is BlindReplaceSlotRequest {
  if (!isRecord(value)) return false;
  if (
    !isNonNegativeInteger(value.group_index) ||
    typeof value.slot_index !== "number" ||
    !Number.isInteger(value.slot_index) ||
    value.slot_index < 0 ||
    value.slot_index > 3 ||
    typeof value.subject_key !== "string" ||
    value.subject_key.length === 0 ||
    value.subject_key.length > MAX_REPLACE_SLOT_STRING_LENGTH
  ) {
    return false;
  }
  if (
    !Array.isArray(value.keep_style_keys) ||
    value.keep_style_keys.length > MAX_REPLACE_SLOT_KEEP_STYLE_KEYS
  ) {
    return false;
  }
  for (const styleKey of value.keep_style_keys) {
    if (
      typeof styleKey !== "string" ||
      styleKey.length > MAX_REPLACE_SLOT_STRING_LENGTH ||
      !isStyleKey(styleKey)
    ) {
      return false;
    }
  }
  if (
    !Array.isArray(value.excluded_image_keys) ||
    value.excluded_image_keys.length > MAX_REPLACE_SLOT_LIST_ITEMS
  ) {
    return false;
  }
  for (const imageKey of value.excluded_image_keys) {
    if (
      typeof imageKey !== "string" ||
      imageKey.length > MAX_REPLACE_SLOT_STRING_LENGTH ||
      parseStableImageId(imageKey) === null
    ) {
      return false;
    }
  }
  return true;
}
