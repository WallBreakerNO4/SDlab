export const GALLERY_COLUMN_COUNT = 2;
// 双列画廊横向固定开销：px-1 左右 8px + gap-1 4px。
export const GALLERY_HORIZONTAL_OVERHEAD_PX = 12;
export const GALLERY_INFO_BAR_HEIGHT = 28;
// 每行纵向固定开销：卡片上下边框 2px + 行容器 py-0.5 共 4px。
export const GALLERY_ROW_CHROME_HEIGHT = 6;
export const GALLERY_PREVIEW_MIN_HEIGHT = 140;
export const GALLERY_PREVIEW_MAX_HEIGHT = 275;

export const COMPACT_MATRIX_ROW_HEADER_HEIGHT = 28;
export const COMPACT_MATRIX_CELL_PADDING_PX = 2;
export const COMPACT_MATRIX_SCENE_HEADER_HEIGHT = 26;

export type CompactMatrixImageSize = "sm" | "md" | "lg";

export type GalleryCardMetrics = {
  cardWidth: number;
  imageWidth: number;
  previewHeight: number;
  infoBarHeight: number;
  rowHeight: number;
};

export type CompactMatrixMetrics = {
  columnWidth: number;
  imageWidth: number;
  previewHeight: number;
  rowHeaderHeight: number;
  sceneHeaderHeight: number;
  rowHeight: number;
  fullColumns: number;
};

function normalizeViewportWidth(viewportWidth: number): number {
  return Number.isFinite(viewportWidth) && viewportWidth > 0
    ? viewportWidth
    : 374;
}

function normalizeAspectRatio(preferredAspectRatio: number): number {
  return Number.isFinite(preferredAspectRatio) && preferredAspectRatio > 0
    ? preferredAspectRatio
    : 1;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * 双列画廊：每张卡片宽约 (视口宽 - 12) / 2，预览高度按首选宽高比计算并钳制在 140–275px。
 */
export function calculateGalleryCardMetrics(
  viewportWidth: number,
  preferredAspectRatio: number,
): GalleryCardMetrics {
  const width = normalizeViewportWidth(viewportWidth);
  const ratio = normalizeAspectRatio(preferredAspectRatio);
  const cardWidth = Math.max(
    80,
    Math.floor((width - GALLERY_HORIZONTAL_OVERHEAD_PX) / GALLERY_COLUMN_COUNT),
  );
  const previewHeight = clamp(
    Math.round(cardWidth * ratio),
    GALLERY_PREVIEW_MIN_HEIGHT,
    GALLERY_PREVIEW_MAX_HEIGHT,
  );
  return {
    cardWidth,
    imageWidth: cardWidth,
    previewHeight,
    infoBarHeight: GALLERY_INFO_BAR_HEIGHT,
    rowHeight:
      previewHeight + GALLERY_INFO_BAR_HEIGHT + GALLERY_ROW_CHROME_HEIGHT,
  };
}

/**
 * 窄屏行头置顶紧凑矩阵：无左侧窄栏，按图片尺寸切换 3 列（sm）/ 2 列（md）/ 约 1.4 列（lg）。
 */
export function calculateCompactMatrixMetrics({
  viewportWidth,
  preferredAspectRatio,
  imageSize,
}: {
  viewportWidth: number;
  preferredAspectRatio: number;
  imageSize: CompactMatrixImageSize;
}): CompactMatrixMetrics {
  const width = normalizeViewportWidth(viewportWidth);
  const ratio = normalizeAspectRatio(preferredAspectRatio);
  let columnWidth: number;
  if (imageSize === "sm") {
    columnWidth = Math.max(96, Math.floor(width / 3));
  } else if (imageSize === "md") {
    columnWidth = Math.max(140, Math.floor(width / 2));
  } else {
    columnWidth = Math.min(520, Math.max(240, Math.round(width * 0.67)));
  }
  const imageWidth = Math.max(
    1,
    columnWidth - COMPACT_MATRIX_CELL_PADDING_PX * 2,
  );
  const previewHeight = Math.max(32, Math.round(imageWidth * ratio));
  return {
    columnWidth,
    imageWidth,
    previewHeight,
    rowHeaderHeight: COMPACT_MATRIX_ROW_HEADER_HEIGHT,
    sceneHeaderHeight: COMPACT_MATRIX_SCENE_HEADER_HEIGHT,
    rowHeight:
      COMPACT_MATRIX_ROW_HEADER_HEIGHT +
      COMPACT_MATRIX_CELL_PADDING_PX * 2 +
      previewHeight,
    fullColumns: width / columnWidth,
  };
}

export function isGalleryViewMode(viewMode: string): boolean {
  return viewMode === "gallery";
}

/** 虚拟行数量：画廊每虚拟行放 2 个条目，其余模式 1:1。 */
export function getVirtualRowCount(itemCount: number, viewMode: string): number {
  if (!Number.isFinite(itemCount) || itemCount <= 0) return 0;
  const count = Math.floor(itemCount);
  return isGalleryViewMode(viewMode)
    ? Math.ceil(count / GALLERY_COLUMN_COUNT)
    : count;
}

export function getPairIndexForListIndex(listIndex: number): number {
  return Math.floor(Math.max(0, Math.floor(listIndex)) / GALLERY_COLUMN_COUNT);
}

/** 返回某个虚拟行包含的 listIndex 列表（画廊最多 2 个，其余模式最多 1 个）。 */
export function getListIndexesForVirtualRow(
  virtualRowIndex: number,
  itemCount: number,
  viewMode: string,
): number[] {
  if (
    !Number.isFinite(virtualRowIndex) ||
    virtualRowIndex < 0 ||
    !Number.isFinite(itemCount) ||
    itemCount <= 0
  ) {
    return [];
  }
  const rowIndex = Math.floor(virtualRowIndex);
  if (!isGalleryViewMode(viewMode)) {
    return rowIndex < itemCount ? [rowIndex] : [];
  }
  const first = rowIndex * GALLERY_COLUMN_COUNT;
  const indexes: number[] = [];
  for (let offset = 0; offset < GALLERY_COLUMN_COUNT; offset += 1) {
    const listIndex = first + offset;
    if (listIndex < itemCount) indexes.push(listIndex);
  }
  return indexes;
}

export function getVirtualRowIndexForListIndex(
  listIndex: number,
  viewMode: string,
): number {
  const safeIndex = Math.max(0, Math.floor(listIndex));
  return isGalleryViewMode(viewMode)
    ? getPairIndexForListIndex(safeIndex)
    : safeIndex;
}

export function lineNumberToVirtualRowIndex(
  lineNumber: number,
  viewMode: string,
): number {
  return getVirtualRowIndexForListIndex(Math.max(0, lineNumber - 1), viewMode);
}

/** 把当前可视虚拟行展开为对应的 y_index 列表（供按需拉取 row manifest 与 LRU 保护）。 */
export function expandVirtualRowIndexesToYIndexes(
  yIndexes: readonly number[],
  virtualRowIndexes: readonly number[],
  viewMode: string,
): number[] {
  const result: number[] = [];
  const seen = new Set<number>();
  for (const virtualRowIndex of virtualRowIndexes) {
    const listIndexes = getListIndexesForVirtualRow(
      virtualRowIndex,
      yIndexes.length,
      viewMode,
    );
    for (const listIndex of listIndexes) {
      const yIndex = yIndexes[listIndex];
      if (typeof yIndex !== "number" || seen.has(yIndex)) continue;
      seen.add(yIndex);
      result.push(yIndex);
    }
  }
  return result;
}
