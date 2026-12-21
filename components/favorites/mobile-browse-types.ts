import {
  isInProgressModel,
  type StyleComparisonModel,
  type StyleComparisonSliceResponse,
} from "@/lib/style-comparison";

export type FavoritesMobileBrowseMode = "single" | "pair" | "multi" | "matrix";

export const FAVORITES_MOBILE_BREAKPOINT_PX = 768;

export const FAVORITES_MOBILE_SELECTED_MODEL_STORAGE_KEY =
  "sdlab:favorites:mobile-selected-model";

export interface FavoritesMobileModeItem {
  mode: FavoritesMobileBrowseMode;
  available: boolean;
}

export const FAVORITES_MOBILE_MODE_ITEMS: readonly FavoritesMobileModeItem[] = [
  { mode: "single", available: true },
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

export function getActiveMobileModels(
  mode: FavoritesMobileBrowseMode,
  completeModels: readonly StyleComparisonModel[],
  visibleModels: readonly StyleComparisonModel[],
  selectedRunDir: string | null,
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
