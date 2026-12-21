import {
  isValidRunDir,
  normalizeEvaluationStatus,
} from "../comfyui-types";
import { isStyleKey } from "../style-favorites";
import type {
  BlindImageCategory,
  BlindImageVariantRef,
  BlindRawCellCandidate,
  BlindSubjectLabel,
  BlindVariantBucket,
  BlindViewerVisibility,
} from "./types";

export function resolveBlindVisibility(options: {
  isAuthenticated: boolean;
  globalShowNsfw: boolean;
  nsfwEnabled: boolean;
  excludeNsfwInSession?: boolean;
}): BlindViewerVisibility {
  const {
    isAuthenticated,
    globalShowNsfw,
    nsfwEnabled,
    excludeNsfwInSession = false,
  } = options;
  if (!isAuthenticated) return "public";
  if (nsfwEnabled && globalShowNsfw && !excludeNsfwInSession) {
    return "auth_nsfw";
  }
  return "auth_sfw";
}

export function shouldShowSessionNsfwToggle(options: {
  isAuthenticated: boolean;
  globalShowNsfw: boolean;
  nsfwEnabled: boolean;
}): boolean {
  return (
    options.isAuthenticated === true &&
    options.globalShowNsfw === true &&
    options.nsfwEnabled === true
  );
}

export function getBlindVisibilityRank(
  visibility: BlindViewerVisibility,
): number {
  if (visibility === "public") return 0;
  if (visibility === "auth_sfw") return 1;
  return 2;
}

export function isVisibilityNarrower(
  next: BlindViewerVisibility,
  previous: BlindViewerVisibility,
): boolean {
  return getBlindVisibilityRank(next) < getBlindVisibilityRank(previous);
}

export function isVisibilityWider(
  next: BlindViewerVisibility,
  previous: BlindViewerVisibility,
): boolean {
  return getBlindVisibilityRank(next) > getBlindVisibilityRank(previous);
}

export function parseExcludeNsfwQueryParam(
  input: string | URL | URLSearchParams,
): boolean {
  let params: URLSearchParams;
  if (input instanceof URLSearchParams) {
    params = input;
  } else if (input instanceof URL) {
    params = input.searchParams;
  } else if (typeof input === "string") {
    try {
      params = new URL(input, "http://localhost").searchParams;
    } catch {
      params = new URLSearchParams(input);
    }
  } else {
    params = new URLSearchParams(String(input));
  }
  const raw = params.get("excludeNsfw");
  if (raw === null) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}

export function isRunEligibleForBlindTest(options: {
  hasViewIndex: boolean;
  status: unknown;
}): boolean {
  return (
    options.hasViewIndex === true &&
    normalizeEvaluationStatus(options.status) !== "in_progress"
  );
}

function cleanLabelPart(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().replace(/\s+/g, " ");
  return cleaned.length > 0 ? cleaned : null;
}

export function normalizeSubjectKey(
  xColumn:
    | { type?: string | null; description?: BlindSubjectLabel | null }
    | null
    | undefined,
  xIndex: number,
): { subjectKey: string; subjectLabel: BlindSubjectLabel | null } {
  const zh = cleanLabelPart(xColumn?.description?.zh);
  const en = cleanLabelPart(xColumn?.description?.en);
  if (zh === null && en === null) {
    return { subjectKey: `x:${xIndex}`, subjectLabel: null };
  }
  const normalized = (zh ?? en ?? "").toLowerCase();
  return {
    subjectKey: `desc:${normalized}`,
    subjectLabel: { zh, en },
  };
}

function isValidVariantRef(value: unknown): value is BlindImageVariantRef {
  if (typeof value !== "object" || value === null) return false;
  const ref = value as Partial<BlindImageVariantRef>;
  return (
    (ref.bucket === "public" || ref.bucket === "private") &&
    typeof ref.key === "string" &&
    ref.key.startsWith("runs/") &&
    typeof ref.cache_key === "string" &&
    ref.cache_key.length > 0
  );
}

function isVariantAllowed(
  ref: BlindImageVariantRef,
  visibility: BlindViewerVisibility,
): boolean {
  if (visibility === "public") {
    return ref.bucket === "public";
  }
  return true;
}

function isCategoryAllowed(
  category: BlindImageCategory,
  visibility: BlindViewerVisibility,
): boolean {
  if (visibility === "public") return category === "normal";
  if (visibility === "auth_sfw") {
    return category === "normal" || category === "advance";
  }
  return (
    category === "normal" || category === "advance" || category === "nsfw"
  );
}

function pickAllowedVariant(
  refs: unknown[],
  visibility: BlindViewerVisibility,
): BlindImageVariantRef | null {
  for (const ref of refs) {
    if (!isValidVariantRef(ref)) continue;
    if (!isVariantAllowed(ref, visibility)) continue;
    return {
      bucket: ref.bucket as BlindVariantBucket,
      key: ref.key,
      cache_key: ref.cache_key,
    };
  }
  return null;
}

export function selectVisibleImageVariants(
  candidate: BlindRawCellCandidate,
  visibility: BlindViewerVisibility,
): {
  display: BlindImageVariantRef;
  thumb: BlindImageVariantRef | null;
  isPrivate: boolean;
} | null {
  if (!isCategoryAllowed(candidate.category, visibility)) {
    return null;
  }

  const thumb = pickAllowedVariant(
    [candidate.thumb_webp, candidate.thumb_avif],
    visibility,
  );
  const display =
    pickAllowedVariant(
      [candidate.display_webp, candidate.display_avif],
      visibility,
    ) ?? thumb;
  if (!display) {
    return null;
  }

  return {
    display,
    thumb,
    isPrivate:
      display.bucket === "private" || thumb?.bucket === "private",
  };
}

export function isCandidateEligible(
  candidate: BlindRawCellCandidate,
  visibility: BlindViewerVisibility,
): boolean {
  if (!isValidRunDir(candidate.run_dir)) return false;
  if (!isStyleKey(candidate.style_key)) return false;
  if (
    typeof candidate.y_index !== "number" ||
    !Number.isInteger(candidate.y_index) ||
    candidate.y_index < 0
  ) {
    return false;
  }
  return selectVisibleImageVariants(candidate, visibility) !== null;
}

export function filterEligiblePool(
  candidates: BlindRawCellCandidate[],
  visibility: BlindViewerVisibility,
): BlindRawCellCandidate[] {
  return candidates.filter((candidate) =>
    isCandidateEligible(candidate, visibility),
  );
}
