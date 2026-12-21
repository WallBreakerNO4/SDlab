import { isValidRunDir } from "../comfyui-types";
import {
  serializeStableImageId,
  type BlindCatalogModel,
  type BlindImageVariantRef,
  type BlindRawCellCandidate,
  type BlindTestMode,
} from "./types";

export const BLIND_GROUP_SIZE = 4;

export type BlindSamplerSlotKind = "new" | "recheck" | "cross_model";

export interface BlindSamplerContext {
  mode: BlindTestMode;
  targetRunDir?: string | null;
  shownImageKeys?: string[];
  shownStyleKeys?: string[];
  shownSubjectKeys?: string[];
  recentSubjectKeys?: string[];
  lastSubjectKey?: string | null;
  modelAppearances?: Record<string, number>;
  groupIndex?: number;
  /** pickBalancedNewCandidates 可选：本次抽取数量，默认 BLIND_GROUP_SIZE。 */
  count?: number;
  /** pickBalancedNewCandidates 可选：已占用画师串，抽取时视为已使用。 */
  excludeStyleKeys?: Iterable<string>;
}

export interface BlindDrawnCandidate {
  slot_index: number;
  slot_id: string;
  candidate: BlindRawCellCandidate;
  slot_kind?: BlindSamplerSlotKind;
}

export interface BlindDrawnGroup {
  group_index: number;
  subject_key: string;
  candidates: BlindDrawnCandidate[];
}

export type BlindDrawSelection =
  | { exhausted: true }
  | { exhausted: false; group: BlindDrawnGroup };

export interface BlindNormalizedCandidate {
  candidate: BlindRawCellCandidate;
  imageKey: string;
  primaryCacheKey: string;
  variantImageKeys: string[];
}

export interface BlindSubjectGroup<T> {
  subjectKey: string;
  items: T[];
}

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
  cacheKey: string,
): string {
  return serializeStableImageId({
    run_dir: candidate.run_dir,
    y_index: candidate.y_index,
    x_index: candidate.x_index,
    batch_index: candidate.batch_index,
    cache_key: cacheKey,
  });
}

function clampRngRatio(raw: number): number {
  return Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1) : 0;
}

function pickRandomIndex(length: number, rng: () => number): number {
  if (length <= 0) return -1;
  const ratio = clampRngRatio(rng());
  return Math.min(Math.floor(ratio * length), length - 1);
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const ratio = clampRngRatio(rng());
    const j = Math.min(Math.floor(ratio * (i + 1)), i);
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

function normalizeCandidate(
  candidate: BlindRawCellCandidate,
): BlindNormalizedCandidate | null {
  const cacheKeys = getVariantCacheKeys(candidate);
  const primaryCacheKey = cacheKeys[0];
  if (!primaryCacheKey) return null;
  const variantImageKeys = cacheKeys.map((cacheKey) =>
    candidateImageKey(candidate, cacheKey),
  );
  return {
    candidate,
    imageKey: candidateImageKey(candidate, primaryCacheKey),
    primaryCacheKey,
    variantImageKeys,
  };
}

function filterAndNormalize(
  pool: BlindRawCellCandidate[],
  context: Partial<BlindSamplerContext>,
): BlindNormalizedCandidate[] {
  const mode = context.mode ?? "free";
  let targetRunDir: string | null = null;
  if (mode === "model") {
    const rawTargetRunDir = context.targetRunDir;
    if (
      typeof rawTargetRunDir !== "string" ||
      !isValidRunDir(rawTargetRunDir)
    ) {
      return [];
    }
    targetRunDir = rawTargetRunDir;
  }
  const shownImageKeys = new Set(context.shownImageKeys ?? []);
  const result: BlindNormalizedCandidate[] = [];

  for (const candidate of pool) {
    if (targetRunDir && candidate.run_dir !== targetRunDir) continue;
    const normalized = normalizeCandidate(candidate);
    if (!normalized) continue;
    const alreadyShown = normalized.variantImageKeys.some((imageKey) =>
      shownImageKeys.has(imageKey),
    );
    if (alreadyShown) continue;
    result.push(normalized);
  }
  return result;
}

function groupBySubject(
  normalized: BlindNormalizedCandidate[],
): Map<string, BlindNormalizedCandidate[]> {
  const groups = new Map<string, BlindNormalizedCandidate[]>();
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

function distinctStyleKeys(items: BlindNormalizedCandidate[]): Set<string> {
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

export function selectNextBlindSubject<T>(
  subjects: BlindSubjectGroup<T>[],
  context: Pick<
    BlindSamplerContext,
    "shownSubjectKeys" | "recentSubjectKeys" | "lastSubjectKey"
  > = {},
  rng: () => number = Math.random,
): BlindSubjectGroup<T> | null {
  if (subjects.length === 0) return null;
  const history =
    context.shownSubjectKeys ?? context.recentSubjectKeys ?? [];
  const subjectCounts = new Map<string, number>();
  for (const shown of history) {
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
    if (aCount !== bCount) return aCount - bCount;
    const aLastIndex = history.lastIndexOf(a.subjectKey);
    const bLastIndex = history.lastIndexOf(b.subjectKey);
    return aLastIndex - bLastIndex;
  });
  return shuffledSubjects[0] ?? null;
}

interface PickBalancedOptions {
  shownStyleKeys?: Iterable<string>;
  excludeStyleKeys?: Iterable<string>;
  modelAppearances?: Record<string, number>;
  groupSize?: number;
}

function pickBalancedNormalizedCandidates(
  items: BlindNormalizedCandidate[],
  options: PickBalancedOptions,
  rng: () => number,
): BlindNormalizedCandidate[] {
  const groupSize = options.groupSize ?? BLIND_GROUP_SIZE;
  const shownStyleKeys = new Set(options.shownStyleKeys ?? []);
  const workingModelAppearances: Record<string, number> = {
    ...(options.modelAppearances ?? {}),
  };
  const usedStyleKeys = new Set<string>(options.excludeStyleKeys ?? []);
  const usedVariantKeys = new Set<string>();
  const picked: BlindNormalizedCandidate[] = [];

  while (picked.length < groupSize) {
    const available = items.filter(
      (item) =>
        !usedStyleKeys.has(item.candidate.style_key) &&
        item.variantImageKeys.every((key) => !usedVariantKeys.has(key)),
    );
    if (available.length === 0) break;

    const unseen = available.filter(
      (item) => !shownStyleKeys.has(item.candidate.style_key),
    );
    const candidatePool = unseen.length > 0 ? unseen : available;

    const byModel = new Map<string, BlindNormalizedCandidate[]>();
    for (const item of candidatePool) {
      const runDir = item.candidate.run_dir;
      const existing = byModel.get(runDir);
      if (existing) {
        existing.push(item);
      } else {
        byModel.set(runDir, [item]);
      }
    }
    const models = [...byModel.keys()];
    const minAppearances = Math.min(
      ...models.map((runDir) => workingModelAppearances[runDir] ?? 0),
    );
    const leastSeenModels = models.filter(
      (runDir) => (workingModelAppearances[runDir] ?? 0) === minAppearances,
    );
    const modelIndex = pickRandomIndex(leastSeenModels.length, rng);
    const chosenModel = leastSeenModels[modelIndex];
    const modelCandidates = byModel.get(chosenModel) ?? [];
    const candidateIndex = pickRandomIndex(modelCandidates.length, rng);
    const chosen = modelCandidates[candidateIndex];
    if (!chosen) break;

    picked.push(chosen);
    usedStyleKeys.add(chosen.candidate.style_key);
    for (const key of chosen.variantImageKeys) {
      usedVariantKeys.add(key);
    }
    workingModelAppearances[chosenModel] =
      (workingModelAppearances[chosenModel] ?? 0) + 1;
  }

  return picked;
}

export function pickBalancedNewCandidates(
  pool: BlindRawCellCandidate[],
  context: Partial<BlindSamplerContext> = {},
  rng: () => number = Math.random,
): BlindRawCellCandidate[] {
  const normalized = filterAndNormalize(pool, context);
  return pickBalancedNormalizedCandidates(
    normalized,
    {
      shownStyleKeys: context.shownStyleKeys ?? [],
      excludeStyleKeys: context.excludeStyleKeys ?? [],
      modelAppearances: context.modelAppearances ?? {},
      groupSize: context.count ?? BLIND_GROUP_SIZE,
    },
    rng,
  ).map((item) => item.candidate);
}

export interface BlindCatalogRunInfo {
  runDir?: string;
  run_dir?: string;
  name?: string | null;
  publishedAt?: string | null;
  published_at?: string | null;
}

export type BlindCatalogRunSource =
  | ReadonlyMap<string, BlindCatalogRunInfo>
  | Iterable<BlindCatalogRunInfo>
  | Record<string, BlindCatalogRunInfo>;

function collectCatalogRunInfos(
  runs: BlindCatalogRunSource,
): Array<{ key: string | null; info: BlindCatalogRunInfo }> {
  if (runs instanceof Map) {
    return [...runs.entries()].map(([key, info]) => ({ key, info }));
  }
  if (
    typeof runs === "object" &&
    runs !== null &&
    Symbol.iterator in runs
  ) {
    return [...(runs as Iterable<BlindCatalogRunInfo>)].map((info) => ({
      key: null,
      info,
    }));
  }
  if (typeof runs === "object" && runs !== null) {
    return Object.entries(runs).map(([key, info]) => ({ key, info }));
  }
  return [];
}

export function listDrawableCatalogModels(
  pool: BlindRawCellCandidate[],
  runs: BlindCatalogRunSource,
): BlindCatalogModel[] {
  const seen = new Set<string>();
  const models: BlindCatalogModel[] = [];

  for (const { key, info } of collectCatalogRunInfos(runs)) {
    if (typeof info !== "object" || info === null) continue;
    const runDir =
      typeof info.runDir === "string"
        ? info.runDir
        : typeof info.run_dir === "string"
          ? info.run_dir
          : key;
    if (typeof runDir !== "string" || !isValidRunDir(runDir)) continue;
    if (seen.has(runDir)) continue;
    seen.add(runDir);
    const rawName = typeof info.name === "string" ? info.name : "";
    const publishedRaw =
      info.publishedAt !== undefined
        ? info.publishedAt
        : info.published_at;
    const publishedAt =
      typeof publishedRaw === "string" && publishedRaw.trim().length > 0
        ? publishedRaw
        : null;
    if (
      !hasDrawableBlindGroup(pool, {
        mode: "model",
        targetRunDir: runDir,
      })
    ) {
      continue;
    }
    models.push({
      run_dir: runDir,
      name: rawName.trim().length > 0 ? rawName : runDir,
      published_at: publishedAt,
    });
  }

  models.sort((a, b) => {
    if (a.published_at && b.published_at) {
      if (a.published_at !== b.published_at) {
        return a.published_at < b.published_at ? 1 : -1;
      }
    } else if (a.published_at) {
      return -1;
    } else if (b.published_at) {
      return 1;
    }
    return a.run_dir.localeCompare(b.run_dir);
  });
  return models;
}

export function drawNextBlindGroup(
  pool: BlindRawCellCandidate[],
  context: BlindSamplerContext,
  rng: () => number = Math.random,
): BlindDrawSelection {
  const normalized = filterAndNormalize(pool, context);
  const groups = groupBySubject(normalized);

  const subjects: BlindSubjectGroup<BlindNormalizedCandidate>[] = [];
  for (const [subjectKey, items] of groups) {
    if (distinctStyleKeys(items).size >= BLIND_GROUP_SIZE) {
      subjects.push({ subjectKey, items });
    }
  }
  const chosenSubject = selectNextBlindSubject(subjects, context, rng);
  if (!chosenSubject) {
    return { exhausted: true };
  }

  const shownStyleKeys = new Set(context.shownStyleKeys ?? []);
  const picked = pickBalancedNormalizedCandidates(
    chosenSubject.items,
    {
      shownStyleKeys,
      modelAppearances: context.modelAppearances ?? {},
      groupSize: BLIND_GROUP_SIZE,
    },
    rng,
  );
  if (picked.length < BLIND_GROUP_SIZE) {
    return { exhausted: true };
  }

  const groupIndex = context.groupIndex ?? 0;
  const shuffledPicked = shuffle(picked, rng);
  const candidates: BlindDrawnCandidate[] = shuffledPicked.map(
    (item, slotIndex) => ({
      slot_index: slotIndex,
      slot_id: `slot-${groupIndex}-${slotIndex}-${item.primaryCacheKey}`,
      candidate: item.candidate,
      slot_kind: "new",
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
