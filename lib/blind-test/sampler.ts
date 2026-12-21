import {
  serializeStableImageId,
  type BlindImageVariantRef,
  type BlindRawCellCandidate,
  type BlindTestMode,
} from "./types";

export const BLIND_GROUP_SIZE = 4;

export interface BlindSamplerContext {
  mode: BlindTestMode;
  targetRunDir?: string | null;
  shownImageKeys?: string[];
  shownStyleKeys?: string[];
  shownSubjectKeys?: string[];
  lastSubjectKey?: string | null;
  modelAppearances?: Record<string, number>;
  groupIndex?: number;
}

export interface BlindDrawnCandidate {
  slot_index: number;
  slot_id: string;
  candidate: BlindRawCellCandidate;
}

export interface BlindDrawnGroup {
  group_index: number;
  subject_key: string;
  candidates: BlindDrawnCandidate[];
}

export type BlindDrawSelection =
  | { exhausted: true }
  | { exhausted: false; group: BlindDrawnGroup };

function isUsableVariantRef(value: unknown): value is BlindImageVariantRef {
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

/** 与 visibility.selectVisibleImageVariants 的展示优先级保持一致。 */
function getVariantCacheKeys(
  candidate: BlindRawCellCandidate,
): string[] {
  const refs: unknown[] = [
    candidate.display_webp,
    candidate.display_avif,
    candidate.thumb_webp,
    candidate.thumb_avif,
  ];
  const keys: string[] = [];
  for (const ref of refs) {
    if (!isUsableVariantRef(ref)) continue;
    if (!keys.includes(ref.cache_key)) keys.push(ref.cache_key);
  }
  return keys;
}

function candidateImageKey(
  candidate: BlindRawCellCandidate,
  primaryCacheKey: string,
): string {
  return serializeStableImageId({
    run_dir: candidate.run_dir,
    y_index: candidate.y_index,
    x_index: candidate.x_index,
    batch_index: candidate.batch_index,
    cache_key: primaryCacheKey,
  });
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const raw = rng();
    const ratio = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1) : 0;
    const j = Math.min(Math.floor(ratio * (i + 1)), i);
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

type NormalizedCandidate = {
  candidate: BlindRawCellCandidate;
  imageKey: string;
};

function filterAndNormalize(
  pool: BlindRawCellCandidate[],
  context: Partial<BlindSamplerContext>,
): NormalizedCandidate[] {
  const mode = context.mode ?? "free";
  const targetRunDir =
    mode === "model" ? (context.targetRunDir ?? null) : null;
  const shownImageKeys = new Set(context.shownImageKeys ?? []);
  const result: NormalizedCandidate[] = [];

  for (const candidate of pool) {
    if (targetRunDir && candidate.run_dir !== targetRunDir) continue;
    const cacheKeys = getVariantCacheKeys(candidate);
    if (cacheKeys.length === 0) continue;
    const primaryCacheKey = cacheKeys[0];
    const imageKey = candidateImageKey(candidate, primaryCacheKey);
    const alreadyShown = cacheKeys.some((cacheKey) =>
      shownImageKeys.has(candidateImageKey(candidate, cacheKey)),
    );
    if (alreadyShown) continue;
    result.push({ candidate, imageKey });
  }
  return result;
}

function groupBySubject(
  normalized: NormalizedCandidate[],
): Map<string, NormalizedCandidate[]> {
  const groups = new Map<string, NormalizedCandidate[]>();
  for (const item of normalized) {
    const subjectKey = item.candidate.subject_key;
    const existing = groups.get(subjectKey);
    if (existing) {
      existing.push(item);
    } else {
      groups.set(subjectKey, [item]);
    }
  }
  return groups;
}

function distinctStyleKeys(items: NormalizedCandidate[]): Set<string> {
  const styleKeys = new Set<string>();
  for (const item of items) {
    styleKeys.add(item.candidate.style_key);
  }
  return styleKeys;
}

export function hasDrawableBlindGroup(
  pool: BlindRawCellCandidate[],
  context: Partial<BlindSamplerContext> = {},
): boolean {
  const normalized = filterAndNormalize(pool, context);
  const groups = groupBySubject(normalized);
  for (const items of groups.values()) {
    if (distinctStyleKeys(items).size >= BLIND_GROUP_SIZE) {
      return true;
    }
  }
  return false;
}

export function drawNextBlindGroup(
  pool: BlindRawCellCandidate[],
  context: BlindSamplerContext,
  rng: () => number = Math.random,
): BlindDrawSelection {
  const normalized = filterAndNormalize(pool, context);
  const groups = groupBySubject(normalized);

  const subjects: { subjectKey: string; items: NormalizedCandidate[] }[] = [];
  for (const [subjectKey, items] of groups) {
    if (distinctStyleKeys(items).size >= BLIND_GROUP_SIZE) {
      subjects.push({ subjectKey, items });
    }
  }
  if (subjects.length === 0) {
    return { exhausted: true };
  }

  const subjectCounts = new Map<string, number>();
  for (const shown of context.shownSubjectKeys ?? []) {
    subjectCounts.set(shown, (subjectCounts.get(shown) ?? 0) + 1);
  }
  const lastSubjectKey = context.lastSubjectKey ?? null;
  const shuffledSubjects = shuffle(subjects, rng);
  shuffledSubjects.sort((a, b) => {
    const aIsLast = a.subjectKey === lastSubjectKey ? 1 : 0;
    const bIsLast = b.subjectKey === lastSubjectKey ? 1 : 0;
    if (aIsLast !== bIsLast) return aIsLast - bIsLast;
    const aCount = subjectCounts.get(a.subjectKey) ?? 0;
    const bCount = subjectCounts.get(b.subjectKey) ?? 0;
    return aCount - bCount;
  });

  const chosenSubject = shuffledSubjects[0];
  const modelAppearances = context.modelAppearances ?? {};
  const shownStyleKeys = new Set(context.shownStyleKeys ?? []);

  const shuffledCandidates = shuffle(chosenSubject.items, rng);
  shuffledCandidates.sort((a, b) => {
    const aModel = modelAppearances[a.candidate.run_dir] ?? 0;
    const bModel = modelAppearances[b.candidate.run_dir] ?? 0;
    if (aModel !== bModel) return aModel - bModel;
    const aShown = shownStyleKeys.has(a.candidate.style_key) ? 1 : 0;
    const bShown = shownStyleKeys.has(b.candidate.style_key) ? 1 : 0;
    return aShown - bShown;
  });

  const picked: NormalizedCandidate[] = [];
  const usedStyles = new Set<string>();
  for (const item of shuffledCandidates) {
    if (picked.length >= BLIND_GROUP_SIZE) break;
    if (usedStyles.has(item.candidate.style_key)) continue;
    usedStyles.add(item.candidate.style_key);
    picked.push(item);
  }
  if (picked.length < BLIND_GROUP_SIZE) {
    return { exhausted: true };
  }

  const groupIndex = context.groupIndex ?? 0;
  const shuffledPicked = shuffle(picked, rng);
  const candidates: BlindDrawnCandidate[] = shuffledPicked.map(
    (item, slotIndex) => ({
      slot_index: slotIndex,
      slot_id: `slot-${groupIndex}-${slotIndex}-${getVariantCacheKeys(item.candidate)[0] ?? item.imageKey}`,
      candidate: item.candidate,
    }),
  );

  return {
    exhausted: false,
    group: {
      group_index: groupIndex,
      subject_key: chosenSubject.subjectKey,
      candidates,
    },
  };
}
