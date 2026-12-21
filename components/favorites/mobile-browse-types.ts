import {
  isInProgressModel,
  type ComparisonSlide,
  type StyleComparisonModel,
  type StyleComparisonSliceResponse,
} from "@/lib/style-comparison";
import {
  buildVisibleComparisonXColumns,
  getSceneColumnDescription,
  wrapSlideIndex,
  type ComparisonSyncMode,
  type SceneDescriptionColumn,
} from "./comparison-matrix-utils";

export type FavoritesMobileBrowseMode = "single" | "pair" | "multi" | "matrix";

export const FAVORITES_MOBILE_BREAKPOINT_PX = 768;

export const FAVORITES_MOBILE_SELECTED_MODEL_STORAGE_KEY =
  "sdlab:favorites:mobile-selected-model";

export const FAVORITES_MOBILE_PAIR_MODELS_STORAGE_KEY =
  "sdlab:favorites:mobile-pair-models";

export type FavoritesMobilePairRunDirs = readonly [
  string | null,
  string | null,
];

export interface FavoritesMobileModeItem {
  mode: FavoritesMobileBrowseMode;
  available: boolean;
}

export const FAVORITES_MOBILE_MODE_ITEMS: readonly FavoritesMobileModeItem[] = [
  { mode: "single", available: true },
  { mode: "pair", available: true },
  { mode: "matrix", available: true },
] as const;

export function isFavoritesMobileWidth(width: number): boolean {
  return width > 0 && width < FAVORITES_MOBILE_BREAKPOINT_PX;
}

export function resolveSelectedSingleModelRunDir(
  completeModels: readonly StyleComparisonModel[],
  preferredRunDir: string | null | undefined,
): string | null {
  const eligible = completeModels.filter((model) => !isInProgressModel(model));
  if (eligible.length === 0) return null;
  if (
    preferredRunDir !== null &&
    preferredRunDir !== undefined &&
    eligible.some((model) => model.run_dir === preferredRunDir)
  ) {
    return preferredRunDir;
  }
  return eligible[0].run_dir;
}

export function resolveSelectedPairModelRunDirs(
  completeModels: readonly StyleComparisonModel[],
  preferredPair: FavoritesMobilePairRunDirs | null | undefined,
): [string | null, string | null] {
  const eligible = completeModels.filter((model) => !isInProgressModel(model));
  if (eligible.length === 0) return [null, null];
  if (eligible.length === 1) return [eligible[0].run_dir, null];

  const preferredLeft = preferredPair?.[0] ?? null;
  const preferredRight = preferredPair?.[1] ?? null;
  const isEligible = (runDir: string | null): runDir is string =>
    runDir !== null && eligible.some((model) => model.run_dir === runDir);

  const left = isEligible(preferredLeft)
    ? preferredLeft
    : (eligible.find((model) => model.run_dir !== preferredRight)?.run_dir ??
      eligible[0].run_dir);
  const right =
    isEligible(preferredRight) && preferredRight !== left
      ? preferredRight
      : (eligible.find((model) => model.run_dir !== left)?.run_dir ?? null);
  return [left, right];
}

export function selectPairModelRunDir(
  completeModels: readonly StyleComparisonModel[],
  currentPair: FavoritesMobilePairRunDirs | null | undefined,
  slot: 0 | 1,
  nextRunDir: string,
): [string | null, string | null] {
  const resolved = resolveSelectedPairModelRunDirs(completeModels, currentPair);
  const eligible = completeModels.filter((model) => !isInProgressModel(model));
  if (!eligible.some((model) => model.run_dir === nextRunDir)) return resolved;

  if (slot === 0) {
    if (nextRunDir === resolved[1]) {
      return resolveSelectedPairModelRunDirs(completeModels, [
        nextRunDir,
        resolved[0],
      ]);
    }
    return resolveSelectedPairModelRunDirs(completeModels, [
      nextRunDir,
      resolved[1],
    ]);
  }
  if (nextRunDir === resolved[0]) {
    return resolveSelectedPairModelRunDirs(completeModels, [
      resolved[1],
      nextRunDir,
    ]);
  }
  return resolveSelectedPairModelRunDirs(completeModels, [
    resolved[0],
    nextRunDir,
  ]);
}

export function swapPairModelRunDirs(
  completeModels: readonly StyleComparisonModel[],
  currentPair: FavoritesMobilePairRunDirs | null | undefined,
): [string | null, string | null] {
  const [left, right] = resolveSelectedPairModelRunDirs(
    completeModels,
    currentPair,
  );
  if (left !== null && right !== null) return [right, left];
  return [left, right];
}

export function getActiveMobileModels(
  mode: FavoritesMobileBrowseMode,
  completeModels: readonly StyleComparisonModel[],
  visibleModels: readonly StyleComparisonModel[],
  selectedRunDir: string | null,
  selectedPairRunDirs?: FavoritesMobilePairRunDirs | null,
): StyleComparisonModel[] {
  if (mode === "single") {
    const runDir = resolveSelectedSingleModelRunDir(
      completeModels,
      selectedRunDir,
    );
    if (runDir === null) return [];
    const model = completeModels.find(
      (item) => !isInProgressModel(item) && item.run_dir === runDir,
    );
    return model ? [model] : [];
  }
  if (mode === "pair" && selectedPairRunDirs !== undefined) {
    const [leftRunDir, rightRunDir] = resolveSelectedPairModelRunDirs(
      completeModels,
      selectedPairRunDirs,
    );
    return [leftRunDir, rightRunDir]
      .filter((runDir): runDir is string => runDir !== null)
      .map((runDir) =>
        completeModels.find(
          (item) => !isInProgressModel(item) && item.run_dir === runDir,
        ),
      )
      .filter((model): model is StyleComparisonModel => model !== undefined);
  }
  return visibleModels.filter((model) => !isInProgressModel(model));
}

/** 内部 `y_index` 为 0-based，界面锚点统一转为 1-based 行号。 */
export function formatFavoriteModelJumpHash(yIndex: number): string {
  return `#${yIndex + 1}`;
}

export function buildFavoriteModelJumpHref(
  runDir: string,
  yIndex: number,
): string {
  return `/models/${encodeURIComponent(runDir)}${formatFavoriteModelJumpHash(yIndex)}`;
}

/** 以 `style_key|run_dir` 作为单元格的覆盖与幻灯片索引键。 */
export function makeComparisonCellKey(styleKey: string, runDir: string): string {
  return `${styleKey}|${runDir}`;
}

export interface ComparisonSyncIndexState {
  allIndex: number;
  columnDefaultIndex: number;
  columnIndexes: ReadonlyMap<string, number>;
  cellDefaultIndex: number;
  cellColumnDefaults: ReadonlyMap<string, number>;
  slideIndexes: ReadonlyMap<string, number>;
}

export function createInitialComparisonSyncIndexState(): ComparisonSyncIndexState {
  return {
    allIndex: 0,
    columnDefaultIndex: 0,
    columnIndexes: new Map(),
    cellDefaultIndex: 0,
    cellColumnDefaults: new Map(),
    slideIndexes: new Map(),
  };
}

export function resolveComparisonSyncRawIndex(
  state: ComparisonSyncIndexState,
  syncMode: ComparisonSyncMode,
  cellKey: string,
  runDir: string,
): number {
  if (syncMode === "all") return state.allIndex;
  if (syncMode === "column") {
    return state.columnIndexes.get(runDir) ?? state.columnDefaultIndex;
  }
  return (
    state.slideIndexes.get(cellKey) ??
    state.cellColumnDefaults.get(runDir) ??
    state.cellDefaultIndex
  );
}

export function shiftComparisonSyncIndexState(
  state: ComparisonSyncIndexState,
  syncMode: ComparisonSyncMode,
  cellKey: string,
  runDir: string,
  delta: number,
): ComparisonSyncIndexState {
  if (syncMode === "all") {
    return { ...state, allIndex: state.allIndex + delta };
  }
  if (syncMode === "column") {
    const nextColumnIndexes = new Map(state.columnIndexes);
    nextColumnIndexes.set(
      runDir,
      (state.columnIndexes.get(runDir) ?? state.columnDefaultIndex) + delta,
    );
    return { ...state, columnIndexes: nextColumnIndexes };
  }
  const nextSlideIndexes = new Map(state.slideIndexes);
  nextSlideIndexes.set(
    cellKey,
    resolveComparisonSyncRawIndex(state, "cell", cellKey, runDir) + delta,
  );
  return { ...state, slideIndexes: nextSlideIndexes };
}

export interface ComparisonSyncTransitionAnchor {
  firstStyleKey: string | null;
  firstRunDir: string | null;
  allRunDirs: readonly string[];
}

export function transitionComparisonSyncIndexState(
  state: ComparisonSyncIndexState,
  fromMode: ComparisonSyncMode,
  toMode: ComparisonSyncMode,
  anchor: ComparisonSyncTransitionAnchor,
): ComparisonSyncIndexState {
  if (fromMode === toMode) return state;
  if (fromMode === "all" && toMode === "column") {
    return {
      ...state,
      columnDefaultIndex: state.allIndex,
      columnIndexes: new Map(),
    };
  }
  if (fromMode === "all" && toMode === "cell") {
    return {
      ...state,
      cellDefaultIndex: state.allIndex,
      cellColumnDefaults: new Map(),
      slideIndexes: new Map(),
    };
  }
  if (fromMode === "column" && toMode === "cell") {
    return {
      ...state,
      cellDefaultIndex: state.columnDefaultIndex,
      cellColumnDefaults: new Map(state.columnIndexes),
      slideIndexes: new Map(),
    };
  }
  if (fromMode === "column" && toMode === "all") {
    return {
      ...state,
      allIndex: anchor.firstRunDir
        ? resolveComparisonSyncRawIndex(
            state,
            "column",
            "",
            anchor.firstRunDir,
          )
        : state.columnDefaultIndex,
    };
  }
  if (fromMode === "cell" && toMode === "column") {
    const columnIndexes = new Map(state.cellColumnDefaults);
    if (anchor.firstStyleKey !== null) {
      for (const runDir of anchor.allRunDirs) {
        const cellKey = makeComparisonCellKey(anchor.firstStyleKey, runDir);
        columnIndexes.set(
          runDir,
          resolveComparisonSyncRawIndex(state, "cell", cellKey, runDir),
        );
      }
    }
    return {
      ...state,
      columnDefaultIndex: state.cellDefaultIndex,
      columnIndexes,
    };
  }
  const allIndex =
    anchor.firstStyleKey && anchor.firstRunDir
      ? resolveComparisonSyncRawIndex(
          state,
          "cell",
          makeComparisonCellKey(anchor.firstStyleKey, anchor.firstRunDir),
          anchor.firstRunDir,
        )
      : state.cellDefaultIndex;
  return { ...state, allIndex };
}

export interface ComparisonRowPayloadLike {
  cells: readonly { x_index: number }[];
}

export type ComparisonReadyRowsInput =
  | readonly (ComparisonRowPayloadLike | null | undefined)[]
  | ReadonlyMap<
      string,
      readonly (ComparisonRowPayloadLike | null | undefined)[]
    >;

type ReadyRowStateLike = {
  status: string;
  row?: ComparisonRowPayloadLike | null;
};

function isReadyRowsMap(
  input: ComparisonReadyRowsInput,
): input is ReadonlyMap<
  string,
  readonly (ComparisonRowPayloadLike | null | undefined)[]
> {
  return (
    typeof (input as { get?: unknown }).get === "function" &&
    typeof (input as { has?: unknown }).has === "function"
  );
}

function addRowCellXIndexes(
  indexes: Set<number>,
  rows: readonly (ComparisonRowPayloadLike | null | undefined)[] | undefined,
): void {
  for (const row of rows ?? []) {
    if (!row) continue;
    for (const cell of row.cells) {
      indexes.add(cell.x_index);
    }
  }
}

/**
 * 从按 `${rowVariantKey}|${styleKey}|${runDir}` 键存放的 row 状态中，
 * 只聚合当前 variant 下状态为 ready 的行，并按 runDir 分组。
 */
export function collectReadyRowsByRunDir<T extends ReadyRowStateLike>(
  rows: ReadonlyMap<string, T>,
  rowVariantKey: string,
  runDirs?: readonly string[],
): Map<string, ComparisonRowPayloadLike[]> {
  const prefix = `${rowVariantKey}|`;
  const runDirSet = runDirs ? new Set(runDirs) : null;
  const result = new Map<string, ComparisonRowPayloadLike[]>();
  for (const [key, state] of rows) {
    if (!key.startsWith(prefix)) continue;
    const row = state.row;
    if (state.status !== "ready" || !row) continue;
    const cellKey = key.slice(prefix.length);
    const separator = cellKey.lastIndexOf("|");
    if (separator <= 0) continue;
    const runDir = cellKey.slice(separator + 1);
    if (runDirSet && !runDirSet.has(runDir)) continue;
    const list = result.get(runDir);
    if (list) {
      list.push(row);
    } else {
      result.set(runDir, [row]);
    }
  }
  return result;
}

export function collectComparisonSceneXIndexes(
  models: readonly (StyleComparisonModel | null | undefined)[],
  showNsfw: boolean,
  readyRows?: ComparisonReadyRowsInput,
): number[] {
  const indexes = new Set<number>();
  let readyRowsByRunDir: ReadonlyMap<
    string,
    readonly (ComparisonRowPayloadLike | null | undefined)[]
  > | null = null;
  let flatReadyRows: readonly (ComparisonRowPayloadLike | null | undefined)[] | null =
    null;
  if (readyRows) {
    if (isReadyRowsMap(readyRows)) {
      readyRowsByRunDir = readyRows;
    } else {
      flatReadyRows = readyRows;
    }
  }
  let hasLegacyModel = false;
  let hasAnyModel = false;

  for (const model of models) {
    if (!model) continue;
    hasAnyModel = true;
    if (model.x_columns.length > 0) {
      // 已声明列模型只认经 showNsfw 过滤后的声明列；即使过滤后为空，
      // 也绝不从 ready rows 补回任何 x_index（防止 NSFW 列泄漏）。
      for (const column of buildVisibleComparisonXColumns(
        model.x_columns,
        showNsfw,
      )) {
        indexes.add(column.x_index);
      }
      continue;
    }
    hasLegacyModel = true;
    if (readyRowsByRunDir) {
      addRowCellXIndexes(indexes, readyRowsByRunDir.get(model.run_dir));
    }
  }

  if (flatReadyRows && (hasLegacyModel || !hasAnyModel)) {
    addRowCellXIndexes(indexes, flatReadyRows);
  }

  return [...indexes].sort((a, b) => a - b);
}

/**
 * 精确查找目标场景 x_index 的描述：
 * - 目标为 null 时返回空串；
 * - 先在主列集合中精确匹配；
 * - 否则在对比模型的可见声明列中精确匹配共享目标；
 * - 仍找不到时返回空串，绝不回退到该模型第一列。
 */
export function getExactComparisonSceneDescription(
  primaryColumns: readonly SceneDescriptionColumn[],
  fallbackModels: readonly (StyleComparisonModel | null | undefined)[],
  targetXIndex: number | null,
  showNsfw: boolean,
  locale: string,
): string {
  if (targetXIndex === null) return "";
  if (primaryColumns.some((column) => column.x_index === targetXIndex)) {
    return getSceneColumnDescription(primaryColumns, targetXIndex, locale);
  }
  for (const model of fallbackModels) {
    if (!model) continue;
    const columns = buildVisibleComparisonXColumns(
      model.x_columns,
      showNsfw,
    );
    if (columns.some((column) => column.x_index === targetXIndex)) {
      return getSceneColumnDescription(columns, targetXIndex, locale);
    }
  }
  return "";
}

export interface SceneAlignedSlide {
  targetXIndex: number | null;
  scenePosition: number;
  totalScenes: number;
  slide: ComparisonSlide | null;
  flatSlideIndex: number;
  sceneBatchCount: number;
  batchIndexInScene: number;
}

export function resolveSceneAlignedSlide(
  slides: readonly ComparisonSlide[],
  sceneXIndexes: readonly number[],
  rawSceneIndex: number,
  batchOffset = 0,
): SceneAlignedSlide {
  let effectiveSceneXIndexes = [...new Set(sceneXIndexes)].sort(
    (a, b) => a - b,
  );
  if (effectiveSceneXIndexes.length === 0) {
    effectiveSceneXIndexes = [...new Set(slides.map((slide) => slide.xIndex))].sort(
      (a, b) => a - b,
    );
  }
  if (effectiveSceneXIndexes.length === 0) {
    return {
      targetXIndex: null,
      scenePosition: 0,
      totalScenes: 0,
      slide: null,
      flatSlideIndex: 0,
      sceneBatchCount: 0,
      batchIndexInScene: 0,
    };
  }
  const scenePosition = wrapSlideIndex(
    rawSceneIndex,
    effectiveSceneXIndexes.length,
  );
  const targetXIndex = effectiveSceneXIndexes[scenePosition];
  const sceneSlides = slides
    .filter((slide) => slide.xIndex === targetXIndex)
    .slice()
    .sort((a, b) => a.batchIndex - b.batchIndex);
  if (sceneSlides.length === 0) {
    return {
      targetXIndex,
      scenePosition,
      totalScenes: effectiveSceneXIndexes.length,
      slide: null,
      flatSlideIndex: 0,
      sceneBatchCount: 0,
      batchIndexInScene: 0,
    };
  }
  const batchIndexInScene = wrapSlideIndex(batchOffset, sceneSlides.length);
  const matched = sceneSlides[batchIndexInScene];
  const flatSlideIndex = slides.indexOf(matched);
  return {
    targetXIndex,
    scenePosition,
    totalScenes: effectiveSceneXIndexes.length,
    slide: matched,
    flatSlideIndex: flatSlideIndex >= 0 ? flatSlideIndex : 0,
    sceneBatchCount: sceneSlides.length,
    batchIndexInScene,
  };
}

/**
 * 按窗口合并两次 slice 响应：
 * - `access` 按 `run_dir` 合并，本次请求返回的模型覆盖旧值；
 * - `placements` 仅更新本次 `requestedStyleKeys × requestedRunDirs` 窗口，
 *   其他 `styleKey` 或其他模型的既有 placement 保持原样。
 */
export function mergeComparisonSliceWindow(
  previous: StyleComparisonSliceResponse | null,
  incoming: StyleComparisonSliceResponse,
  requestedStyleKeys: readonly string[],
  requestedRunDirs: readonly string[],
): StyleComparisonSliceResponse {
  if (!previous) return incoming;
  const requestedRunDirSet = new Set(requestedRunDirs);
  const access = [
    ...previous.access.filter(
      (item) => !requestedRunDirSet.has(item.run_dir),
    ),
    ...incoming.access,
  ];
  const placements: StyleComparisonSliceResponse["placements"] = {
    ...previous.placements,
  };
  for (const styleKey of requestedStyleKeys) {
    const kept = (previous.placements[styleKey] ?? []).filter(
      (placement) => !requestedRunDirSet.has(placement.run_dir),
    );
    const merged = [...(incoming.placements[styleKey] ?? []), ...kept];
    if (merged.length > 0) {
      placements[styleKey] = merged;
    } else {
      delete placements[styleKey];
    }
  }
  return { access, placements };
}

/** 把本次 `requestedStyleKeys × requestedRunDirs` 的单元格记为已被 slice 覆盖。 */
export function mergeCoveredComparisonCells(
  previous: ReadonlySet<string> | null,
  requestedStyleKeys: readonly string[],
  requestedRunDirs: readonly string[],
): Set<string> {
  const next = new Set(previous ?? []);
  for (const styleKey of requestedStyleKeys) {
    for (const runDir of requestedRunDirs) {
      next.add(makeComparisonCellKey(styleKey, runDir));
    }
  }
  return next;
}

export function readStoredMobileSelectedModel(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(
      FAVORITES_MOBILE_SELECTED_MODEL_STORAGE_KEY,
    );
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredMobileSelectedModel(runDir: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!runDir) {
      window.localStorage.removeItem(
        FAVORITES_MOBILE_SELECTED_MODEL_STORAGE_KEY,
      );
      return;
    }
    window.localStorage.setItem(
      FAVORITES_MOBILE_SELECTED_MODEL_STORAGE_KEY,
      runDir,
    );
  } catch {
    /* storage unavailable */
  }
}

function isValidStoredPairRunDir(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.length > 0);
}

export function readStoredMobilePairModels(): [string | null, string | null] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(
      FAVORITES_MOBILE_PAIR_MODELS_STORAGE_KEY,
    );
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [left, right] = parsed;
    if (
      !isValidStoredPairRunDir(left) ||
      !isValidStoredPairRunDir(right)
    ) {
      return null;
    }
    return [left, right];
  } catch {
    return null;
  }
}

export function writeStoredMobilePairModels(
  pair: FavoritesMobilePairRunDirs | null,
): void {
  if (typeof window === "undefined") return;
  try {
    if (!pair) {
      window.localStorage.removeItem(
        FAVORITES_MOBILE_PAIR_MODELS_STORAGE_KEY,
      );
      return;
    }
    window.localStorage.setItem(
      FAVORITES_MOBILE_PAIR_MODELS_STORAGE_KEY,
      JSON.stringify([pair[0], pair[1]]),
    );
  } catch {
    /* storage unavailable */
  }
}
