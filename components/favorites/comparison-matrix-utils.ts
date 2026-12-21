export type HorizontalModelWindowInput = {
  scrollLeft: number;
  viewportWidth: number;
  promptColumnWidth: number;
  modelColumnWidth: number;
  modelCount: number;
  overscan?: number;
};

export type HorizontalModelWindow = {
  startIndex: number;
  endIndex: number;
};

type ComparisonBlurhashTuple = readonly [
  xIndex: number,
  batchIndex: number,
  blurhash: string,
];

type ComparisonBlurhashPlacement = {
  run_dir: string;
  y_index: number;
  blurhashes?: readonly ComparisonBlurhashTuple[];
};

export type ComparisonBlurhashLookup = {
  byImage: ReadonlyMap<string, string>;
  firstByPlacement: ReadonlyMap<string, string>;
  firstByX: ReadonlyMap<string, string>;
};

export function getVariantBoundValue<T>(
  snapshot: { variantKey: string; data: T } | null,
  activeVariantKey: string,
): T | null {
  return snapshot?.variantKey === activeVariantKey ? snapshot.data : null;
}

function placementKey(runDir: string, yIndex: number): string {
  return `${runDir}\u0000${yIndex}`;
}

function xKey(runDir: string, yIndex: number, xIndex: number): string {
  return `${placementKey(runDir, yIndex)}\u0000${xIndex}`;
}

function imageKey(
  runDir: string,
  yIndex: number,
  xIndex: number,
  batchIndex: number,
): string {
  return `${xKey(runDir, yIndex, xIndex)}\u0000${batchIndex}`;
}

export function buildComparisonBlurhashLookup(
  placements: Readonly<
    Record<string, readonly ComparisonBlurhashPlacement[]>
  > | null,
): ComparisonBlurhashLookup {
  const byImage = new Map<string, string>();
  const firstByPlacement = new Map<string, string>();
  const firstByX = new Map<string, string>();

  for (const stylePlacements of Object.values(placements ?? {})) {
    for (const placement of stylePlacements) {
      const placementLookupKey = placementKey(
        placement.run_dir,
        placement.y_index,
      );
      for (const [xIndex, batchIndex, blurhash] of placement.blurhashes ?? []) {
        const imageLookupKey = imageKey(
          placement.run_dir,
          placement.y_index,
          xIndex,
          batchIndex,
        );
        if (!byImage.has(imageLookupKey)) {
          byImage.set(imageLookupKey, blurhash);
        }
        if (!firstByPlacement.has(placementLookupKey)) {
          firstByPlacement.set(placementLookupKey, blurhash);
        }
        const columnLookupKey = xKey(
          placement.run_dir,
          placement.y_index,
          xIndex,
        );
        if (!firstByX.has(columnLookupKey)) {
          firstByX.set(columnLookupKey, blurhash);
        }
      }
    }
  }

  return { byImage, firstByPlacement, firstByX };
}

export function getComparisonBlurhash(
  lookup: ComparisonBlurhashLookup,
  runDir: string,
  yIndex: number,
  xIndex: number,
  batchIndex: number,
  rowBlurhash: string | null,
): string | null {
  return (
    rowBlurhash ??
    lookup.byImage.get(imageKey(runDir, yIndex, xIndex, batchIndex)) ??
    null
  );
}

export function getComparisonPlaceholderBlurhash(
  lookup: ComparisonBlurhashLookup,
  runDir: string,
  yIndex: number,
  xIndex?: number,
): string | null {
  const key = placementKey(runDir, yIndex);
  return (
    (xIndex === undefined
      ? lookup.firstByPlacement.get(key)
      : lookup.firstByX.get(xKey(runDir, yIndex, xIndex))) ?? null
  );
}

export function resolveSlideBlurhash(
  lookup: ComparisonBlurhashLookup,
  runDir: string,
  yIndex: number,
  xIndex: number,
  batchIndex: number,
  rowBlurhash: string | null,
): string | null {
  return getComparisonBlurhash(
    lookup,
    runDir,
    yIndex,
    xIndex,
    batchIndex,
    rowBlurhash,
  );
}

export function resolvePlaceholderBlurhash(
  lookup: ComparisonBlurhashLookup,
  runDir: string,
  yIndex: number,
  xIndex?: number,
): string | null {
  return getComparisonPlaceholderBlurhash(lookup, runDir, yIndex, xIndex);
}

export function getHorizontalModelWindow({
  scrollLeft,
  viewportWidth,
  promptColumnWidth,
  modelColumnWidth,
  modelCount,
  overscan = 1,
}: HorizontalModelWindowInput): HorizontalModelWindow {
  if (modelCount <= 0 || modelColumnWidth <= 0 || viewportWidth <= 0) {
    return { startIndex: 0, endIndex: 0 };
  }

  const safeScrollLeft = Math.max(0, scrollLeft);
  const safeOverscan = Math.max(0, Math.floor(overscan));
  const firstVisible = Math.floor(safeScrollLeft / modelColumnWidth);
  const usableWidth = Math.max(0, viewportWidth - promptColumnWidth);
  const visibleEnd = Math.ceil(
    (safeScrollLeft + usableWidth) / modelColumnWidth,
  );
  const startIndex = Math.max(0, firstVisible - safeOverscan);
  const endIndex = Math.min(modelCount, visibleEnd + safeOverscan);

  return { startIndex, endIndex };
}

export function getShiftWheelDelta({
  shiftKey,
  deltaX,
  deltaY,
}: {
  shiftKey: boolean;
  deltaX: number;
  deltaY: number;
}): number | null {
  if (!shiftKey || deltaY === 0 || Math.abs(deltaX) >= Math.abs(deltaY)) {
    return null;
  }
  return deltaY;
}

export type ComparisonSyncMode = "cell" | "column" | "all";

export function isComparisonSyncMode(
  value: unknown,
): value is ComparisonSyncMode {
  return value === "cell" || value === "column" || value === "all";
}

export function resolveComparisonSyncMode(value: unknown): ComparisonSyncMode {
  return isComparisonSyncMode(value) ? value : "all";
}

export function getComparisonSyncModePersistenceValue(
  syncMode: ComparisonSyncMode,
  hydrated: boolean,
): ComparisonSyncMode | null {
  return hydrated ? syncMode : null;
}

export function getComparisonSyncModeToggleValue(
  syncMode: ComparisonSyncMode,
  hydrated: boolean,
): ComparisonSyncMode | "" {
  return hydrated ? syncMode : "";
}

/** 把可能越界或为负的索引折叠进 [0, length) 区间,实现首尾循环。 */
export function wrapSlideIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return ((index % length) + length) % length;
}

export type SceneDescriptionColumn = {
  x_index: number;
  type: string | null;
  description: { zh?: string | null; en?: string | null } | null;
};

export function buildVisibleComparisonXColumns(
  columns: readonly SceneDescriptionColumn[],
  showNsfw: boolean,
): SceneDescriptionColumn[] {
  return columns
    .filter((column) => showNsfw || column.type !== "nsfw")
    .map((column, xIndex) => ({ ...column, x_index: xIndex }));
}

/**
 * 解析某列模型当前场景的文字描述;xIndex 为 null 时退回第一个场景,
 * 语言缺失时按 当前 locale → zh → en → type 顺序兜底。
 */
export function getSceneColumnDescription(
  columns: readonly SceneDescriptionColumn[],
  xIndex: number | null,
  locale: string,
): string {
  const column =
    (xIndex === null
      ? undefined
      : columns.find((item) => item.x_index === xIndex)) ?? columns[0];
  const description = column?.description;
  if (!description) return column?.type ?? "";
  const localized =
    (locale === "en" ? description.en : description.zh) ??
    description.zh ??
    description.en;
  return typeof localized === "string" ? localized : (column?.type ?? "");
}
