import { isValidRunDir } from "../comfyui-types";
import {
  makeComboId,
  parseComboId,
  serializeStableImageId,
  type BlindCatalogModel,
  type BlindComboHistoryEntry,
  type BlindImageVariantRef,
  type BlindRawCellCandidate,
  type BlindSamplerSlotKind,
  type BlindTestMode,
} from "./types";

export type { BlindSamplerSlotKind } from "./types";

export const BLIND_GROUP_SIZE = 4;
export const BLIND_RECHECK_START_GROUP_INDEX = 5;
export const BLIND_RECHECK_TARGET_COUNT = 2;
export const BLIND_MAX_SUBJECTS_PER_COMBO = 3;
/** 同一组合相邻两次出现之间至少间隔的完整组数（上次第 g 组，最早第 g+3 组复选）。 */
export const BLIND_MIN_RECHECK_GROUP_GAP = 2;
export const BLIND_CROSS_MODEL_MIN_SELECTED_SUBJECTS = 2;
export const BLIND_MAX_CROSS_MODEL_SLOTS_PER_GROUP = 1;

const RECHECK_MIN_GROUP_DIFF = BLIND_MIN_RECHECK_GROUP_GAP + 1;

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
  comboHistory?: Record<string, BlindComboHistoryEntry>;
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

function getComboEntry(
  history: Record<string, BlindComboHistoryEntry>,
  comboId: string,
): BlindComboHistoryEntry | undefined {
  return Object.prototype.hasOwnProperty.call(history, comboId)
    ? history[comboId]
    : undefined;
}

function getShownSubjectSet(entry: BlindComboHistoryEntry): Set<string> {
  const shown = new Set<string>(entry.shown_subject_keys);
  for (const subjectKey of entry.selected_subject_keys) {
    shown.add(subjectKey);
  }
  return shown;
}

function getSelectedSubjectCount(entry: BlindComboHistoryEntry): number {
  return new Set(entry.selected_subject_keys).size;
}

function comboIdOfItem(item: BlindNormalizedCandidate): string {
  return makeComboId(item.candidate.run_dir, item.candidate.style_key);
}

function isComboBlockedForSubject(
  entry: BlindComboHistoryEntry | undefined,
  subjectKey: string,
): boolean {
  if (!entry) return false;
  const shownSubjects = getShownSubjectSet(entry);
  return (
    shownSubjects.size >= BLIND_MAX_SUBJECTS_PER_COMBO &&
    !shownSubjects.has(subjectKey)
  );
}

function isRecheckReady(
  entry: BlindComboHistoryEntry,
  groupIndex: number,
): boolean {
  return (
    groupIndex - entry.last_shown_group_index >= RECHECK_MIN_GROUP_DIFF
  );
}

function filterItemsForSubject(
  items: BlindNormalizedCandidate[],
  subjectKey: string,
  history: Record<string, BlindComboHistoryEntry>,
): BlindNormalizedCandidate[] {
  return items.filter(
    (item) =>
      !isComboBlockedForSubject(
        getComboEntry(history, comboIdOfItem(item)),
        subjectKey,
      ),
  );
}

export function hasDrawableBlindGroup(
  pool: BlindRawCellCandidate[],
  context: Partial<BlindSamplerContext> = {},
): boolean {
  const normalized = filterAndNormalize(pool, context);
  const history = context.comboHistory ?? {};
  const groups = groupBySubject(normalized);
  for (const [subjectKey, items] of groups) {
    const availableItems = filterItemsForSubject(
      items,
      subjectKey,
      history,
    );
    if (distinctStyleKeys(availableItems).size >= BLIND_GROUP_SIZE) {
      return true;
    }
  }
  return false;
}

export interface BlindReplaceSlotContext {
  groupIndex: number;
  slotIndex: number;
  subjectKey: string;
  keepStyleKeys: string[];
  excludedImageKeys: string[];
}

export type BlindSlotReplacement =
  | { replaced: false }
  | { replaced: true; candidate: BlindDrawnCandidate };

export function replaceBlindSlot(
  pool: BlindRawCellCandidate[],
  context: BlindSamplerContext,
  slotContext: BlindReplaceSlotContext,
  rng: () => number = Math.random,
): BlindSlotReplacement {
  const normalized = filterAndNormalize(pool, {
    mode: context.mode,
    targetRunDir: context.targetRunDir,
    shownImageKeys: [
      ...(context.shownImageKeys ?? []),
      ...slotContext.excludedImageKeys,
    ],
  });
  const history = context.comboHistory ?? {};
  const keepStyles = new Set(slotContext.keepStyleKeys);
  const eligible = filterItemsForSubject(
    normalized.filter(
      (item) =>
        item.candidate.subject_key === slotContext.subjectKey &&
        !keepStyles.has(item.candidate.style_key),
    ),
    slotContext.subjectKey,
    history,
  );
  if (eligible.length === 0) {
    return { replaced: false };
  }

  const modelAppearances = context.modelAppearances ?? {};
  const shownStyleKeys = collectShownStyleKeys(
    context.shownStyleKeys,
    history,
  );
  const shuffled = shuffle(eligible, rng);
  shuffled.sort((a, b) => {
    const aModel = modelAppearances[a.candidate.run_dir] ?? 0;
    const bModel = modelAppearances[b.candidate.run_dir] ?? 0;
    if (aModel !== bModel) return aModel - bModel;
    const aShown = shownStyleKeys.has(a.candidate.style_key) ? 1 : 0;
    const bShown = shownStyleKeys.has(b.candidate.style_key) ? 1 : 0;
    return aShown - bShown;
  });
  const picked = shuffled[0];
  if (!picked) {
    return { replaced: false };
  }
  const primaryCacheKey =
    getVariantCacheKeys(picked.candidate)[0] ?? picked.imageKey;
  return {
    replaced: true,
    candidate: {
      slot_index: slotContext.slotIndex,
      slot_id: `slot-${slotContext.groupIndex}-${slotContext.slotIndex}-r-${primaryCacheKey}`,
      candidate: picked.candidate,
    },
  };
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

interface BlindRecheckCandidate {
  entry: BlindComboHistoryEntry;
  subjectSetSize: number;
  lastShownGroupIndex: number;
  items: BlindNormalizedCandidate[];
}

interface BlindPickedCandidate {
  item: BlindNormalizedCandidate;
  kind: BlindSamplerSlotKind;
}

function collectRecheckCandidates(
  items: BlindNormalizedCandidate[],
  subjectKey: string,
  history: Record<string, BlindComboHistoryEntry>,
  groupIndex: number,
): { ready: BlindRecheckCandidate[]; cooling: BlindRecheckCandidate[] } {
  const byCombo = new Map<string, BlindRecheckCandidate>();
  for (const item of items) {
    const comboId = comboIdOfItem(item);
    const entry = getComboEntry(history, comboId);
    if (!entry) continue;
    if (getSelectedSubjectCount(entry) < 1) continue;
    const shownSubjects = getShownSubjectSet(entry);
    if (shownSubjects.size >= BLIND_MAX_SUBJECTS_PER_COMBO) continue;
    if (shownSubjects.has(subjectKey)) continue;
    let candidate = byCombo.get(comboId);
    if (!candidate) {
      candidate = {
        entry,
        subjectSetSize: shownSubjects.size,
        lastShownGroupIndex: entry.last_shown_group_index,
        items: [],
      };
      byCombo.set(comboId, candidate);
    }
    candidate.items.push(item);
  }

  const ready: BlindRecheckCandidate[] = [];
  const cooling: BlindRecheckCandidate[] = [];
  for (const candidate of byCombo.values()) {
    if (isRecheckReady(candidate.entry, groupIndex)) {
      ready.push(candidate);
    } else {
      cooling.push(candidate);
    }
  }
  return { ready, cooling };
}

function getEligibleCrossModelStyleKeys(
  history: Record<string, BlindComboHistoryEntry>,
): Set<string> {
  const styleKeys = new Set<string>();
  for (const [comboId, entry] of Object.entries(history)) {
    if (
      getSelectedSubjectCount(entry) <
      BLIND_CROSS_MODEL_MIN_SELECTED_SUBJECTS
    ) {
      continue;
    }
    const parsed = parseComboId(comboId);
    if (!parsed) continue;
    styleKeys.add(parsed.styleKey);
  }
  return styleKeys;
}

function collectCrossModelCandidates(
  items: BlindNormalizedCandidate[],
  history: Record<string, BlindComboHistoryEntry>,
  eligibleStyleKeys: Set<string>,
): BlindNormalizedCandidate[] {
  if (eligibleStyleKeys.size === 0) return [];
  return items.filter((item) => {
    if (!eligibleStyleKeys.has(item.candidate.style_key)) return false;
    return getComboEntry(history, comboIdOfItem(item)) === undefined;
  });
}

function collectShownStyleKeys(
  shownStyleKeys: Iterable<string> | undefined,
  history: Record<string, BlindComboHistoryEntry>,
): Set<string> {
  const result = new Set<string>(shownStyleKeys ?? []);
  for (const comboId of Object.keys(history)) {
    const parsed = parseComboId(comboId);
    if (parsed) result.add(parsed.styleKey);
  }
  return result;
}

function pickBalancedBlindCandidate(
  items: BlindNormalizedCandidate[],
  workingModelAppearances: Record<string, number>,
  rng: () => number,
): BlindNormalizedCandidate | null {
  if (items.length === 0) return null;
  const byModel = new Map<string, BlindNormalizedCandidate[]>();
  for (const item of items) {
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
  const chosenModel = leastSeenModels[pickRandomIndex(leastSeenModels.length, rng)];
  if (!chosenModel) return null;
  const modelCandidates = byModel.get(chosenModel) ?? [];
  return (
    modelCandidates[pickRandomIndex(modelCandidates.length, rng)] ?? null
  );
}

export function drawNextBlindGroup(
  pool: BlindRawCellCandidate[],
  context: BlindSamplerContext,
  rng: () => number = Math.random,
): BlindDrawSelection {
  const normalized = filterAndNormalize(pool, context);
  const history = context.comboHistory ?? {};
  const groups = groupBySubject(normalized);

  const subjects: BlindSubjectGroup<BlindNormalizedCandidate>[] = [];
  for (const [subjectKey, items] of groups) {
    const availableItems = filterItemsForSubject(items, subjectKey, history);
    if (distinctStyleKeys(availableItems).size >= BLIND_GROUP_SIZE) {
      subjects.push({ subjectKey, items: availableItems });
    }
  }
  if (subjects.length === 0) {
    return { exhausted: true };
  }

  const groupIndex = context.groupIndex ?? 0;
  const mode = context.mode ?? "free";
  const lastSubjectKey = context.lastSubjectKey ?? null;
  const nonLastSubjects = subjects.filter(
    (subject) => subject.subjectKey !== lastSubjectKey,
  );
  const baseSubjects =
    nonLastSubjects.length > 0 ? nonLastSubjects : subjects;

  const eligibleCrossStyleKeys = getEligibleCrossModelStyleKeys(history);
  let prioritySubjects = baseSubjects;
  if (groupIndex >= BLIND_RECHECK_START_GROUP_INDEX) {
    const subjectsWithReadyRecheck = baseSubjects.filter(
      (subject) =>
        collectRecheckCandidates(
          subject.items,
          subject.subjectKey,
          history,
          groupIndex,
        ).ready.length > 0,
    );
    if (subjectsWithReadyRecheck.length > 0) {
      prioritySubjects = subjectsWithReadyRecheck;
    }
  }
  if (prioritySubjects === baseSubjects && mode === "free") {
    const subjectsWithCrossModel = baseSubjects.filter(
      (subject) =>
        collectCrossModelCandidates(
          subject.items,
          history,
          eligibleCrossStyleKeys,
        ).length > 0,
    );
    if (subjectsWithCrossModel.length > 0) {
      prioritySubjects = subjectsWithCrossModel;
    }
  }

  const chosenSubject = selectNextBlindSubject(prioritySubjects, context, rng);
  if (!chosenSubject) {
    return { exhausted: true };
  }

  const workingModelAppearances: Record<string, number> = {
    ...(context.modelAppearances ?? {}),
  };
  const shownStyleKeys = collectShownStyleKeys(
    context.shownStyleKeys,
    history,
  );
  const usedStyleKeys = new Set<string>();
  const usedVariantKeys = new Set<string>();
  const picked: BlindPickedCandidate[] = [];
  let recheckCount = 0;
  let crossModelCount = 0;

  const addPicked = (
    item: BlindNormalizedCandidate,
    kind: BlindSamplerSlotKind,
  ): void => {
    picked.push({ item, kind });
    usedStyleKeys.add(item.candidate.style_key);
    for (const key of item.variantImageKeys) {
      usedVariantKeys.add(key);
    }
    workingModelAppearances[item.candidate.run_dir] =
      (workingModelAppearances[item.candidate.run_dir] ?? 0) + 1;
  };

  const itemAvailableInGroup = (item: BlindNormalizedCandidate): boolean =>
    !usedStyleKeys.has(item.candidate.style_key) &&
    item.variantImageKeys.every((key) => !usedVariantKeys.has(key));

  const tryPickRecheck = (candidate: BlindRecheckCandidate): boolean => {
    if (picked.length >= BLIND_GROUP_SIZE) return false;
    if (recheckCount >= BLIND_RECHECK_TARGET_COUNT) return false;
    const availableItems = candidate.items.filter(itemAvailableInGroup);
    const chosen =
      availableItems[pickRandomIndex(availableItems.length, rng)];
    if (!chosen) return false;
    addPicked(chosen, "recheck");
    recheckCount += 1;
    return true;
  };

  const recheckCandidates = collectRecheckCandidates(
    chosenSubject.items,
    chosenSubject.subjectKey,
    history,
    groupIndex,
  );
  if (groupIndex >= BLIND_RECHECK_START_GROUP_INDEX) {
    const shuffledReady = shuffle(recheckCandidates.ready, rng);
    shuffledReady.sort((a, b) => {
      if (a.subjectSetSize !== b.subjectSetSize) {
        return a.subjectSetSize - b.subjectSetSize;
      }
      return a.lastShownGroupIndex - b.lastShownGroupIndex;
    });
    for (const candidate of shuffledReady) {
      if (recheckCount >= BLIND_RECHECK_TARGET_COUNT) break;
      if (picked.length >= BLIND_GROUP_SIZE) break;
      tryPickRecheck(candidate);
    }
  }

  if (
    mode === "free" &&
    crossModelCount < BLIND_MAX_CROSS_MODEL_SLOTS_PER_GROUP &&
    picked.length < BLIND_GROUP_SIZE
  ) {
    const eligibleCrossModelItems = collectCrossModelCandidates(
      chosenSubject.items,
      history,
      eligibleCrossStyleKeys,
    ).filter(itemAvailableInGroup);
    const crossModelPick = pickBalancedBlindCandidate(
      eligibleCrossModelItems,
      workingModelAppearances,
      rng,
    );
    if (crossModelPick) {
      addPicked(crossModelPick, "cross_model");
      crossModelCount += 1;
    }
  }

  const getItemTier = (item: BlindNormalizedCandidate): 1 | 2 | 3 | 4 => {
    const styleKey = item.candidate.style_key;
    if (!shownStyleKeys.has(styleKey)) return 1;
    const entry = getComboEntry(history, comboIdOfItem(item));
    if (!entry) return 2;
    if (isRecheckReady(entry, groupIndex)) return 3;
    return 4;
  };

  const fillWithTiers = (maxTier: 1 | 2 | 3 | 4): void => {
    for (let tier = 1; tier <= maxTier; tier += 1) {
      while (picked.length < BLIND_GROUP_SIZE) {
        const tierItems = chosenSubject.items.filter(
          (item) =>
            itemAvailableInGroup(item) && getItemTier(item) === tier,
        );
        if (tierItems.length === 0) break;
        const chosen = pickBalancedBlindCandidate(
          tierItems,
          workingModelAppearances,
          rng,
        );
        if (!chosen) break;
        addPicked(chosen, "new");
      }
      if (picked.length >= BLIND_GROUP_SIZE) break;
    }
  };

  fillWithTiers(3);

  if (
    picked.length < BLIND_GROUP_SIZE &&
    groupIndex >= BLIND_RECHECK_START_GROUP_INDEX &&
    recheckCount < BLIND_RECHECK_TARGET_COUNT
  ) {
    const shuffledCooling = shuffle(recheckCandidates.cooling, rng);
    shuffledCooling.sort((a, b) => {
      if (a.lastShownGroupIndex !== b.lastShownGroupIndex) {
        return a.lastShownGroupIndex - b.lastShownGroupIndex;
      }
      return a.subjectSetSize - b.subjectSetSize;
    });
    for (const candidate of shuffledCooling) {
      if (recheckCount >= BLIND_RECHECK_TARGET_COUNT) break;
      if (picked.length >= BLIND_GROUP_SIZE) break;
      tryPickRecheck(candidate);
    }
  }

  if (picked.length < BLIND_GROUP_SIZE) {
    fillWithTiers(4);
  }
  if (picked.length < BLIND_GROUP_SIZE) {
    return { exhausted: true };
  }

  const shuffledPicked = shuffle(picked, rng);
  const candidates: BlindDrawnCandidate[] = shuffledPicked.map(
    (entry, slotIndex) => ({
      slot_index: slotIndex,
      slot_id: `slot-${groupIndex}-${slotIndex}-${entry.item.primaryCacheKey}`,
      candidate: entry.item.candidate,
      slot_kind: entry.kind,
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
