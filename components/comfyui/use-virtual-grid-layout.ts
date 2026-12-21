"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";

import type {
  BlurhashCell,
  CachedRow,
  RunGridIndexData,
} from "./virtual-grid-types";
import type { RowCacheReader } from "./row-cache-lru";
import {
  getNonEmptyString,
  getPreferredAspectRatioFromCache,
  getXLabel,
} from "./virtual-grid-utils";
import {
  calculateCompactMatrixMetrics,
  calculateGalleryCardMetrics,
} from "./mobile-gallery-layout";

const CELL_MIN_WIDTH = 184;
const CELL_MAX_WIDTH = 400;
const LEFT_COLUMN_WIDTH = 220;
const COMPACT_LEFT_COLUMN_WIDTH = 96;
const CELL_PADDING_PX = 8;

// 单列视图常量：卡片最大宽 560 含边框与 p-2，左右各留 8px 外边距（px-2）。
const SINGLE_VIEW_FALLBACK_VIEWPORT_WIDTH = 374;
const SINGLE_CARD_OUTER_HORIZONTAL_PADDING = 16;
const SINGLE_IMAGE_MIN_WIDTH = 200;
const SINGLE_IMAGE_MAX_WIDTH = 528;
const SINGLE_IMAGE_MIN_HEIGHT = 220;
const SINGLE_IMAGE_MAX_HEIGHT = 480;
const SINGLE_CARD_HEADER_HEIGHT = 48;
const SINGLE_PROMPT_HEIGHT_LEGACY = 88;
const SINGLE_PROMPT_HEIGHT_MIXER = 168;
// 卡片纵向固定开销：外层 wrapper py-2(16) + 卡片 border(2) + p-2(16) + 2 段 gap-2(16)。
const SINGLE_CARD_CHROME_HEIGHT = 50;

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export {
  CELL_MIN_WIDTH,
  CELL_MAX_WIDTH,
  LEFT_COLUMN_WIDTH,
  COMPACT_LEFT_COLUMN_WIDTH,
};

// "gallery" 仅用于窄屏双列画廊；桌面宽屏保留 "single" / "matrix" 两种模式。
export type VirtualGridViewMode = "single" | "gallery" | "matrix";
export type MatrixImageSize = "sm" | "md" | "lg";

type UseVirtualGridLayoutOptions = {
  scrollElementRef: RefObject<HTMLDivElement | null>;
  grid: RunGridIndexData;
  blurhashMap: Map<string, BlurhashCell>;
  rowCacheRef: RefObject<RowCacheReader<number, CachedRow>>;
  rowCacheVersion: number;
  xHeaders?: { key: string; label: string }[];
  viewMode?: VirtualGridViewMode;
  hasMixerPromptParts?: boolean;
  isCompactMatrix?: boolean;
  matrixImageSize?: MatrixImageSize;
  onBeforeViewportWidthCommit?: (nextWidth: number) => void;
};

export function useVirtualGridLayout({
  scrollElementRef,
  grid,
  blurhashMap,
  rowCacheRef,
  rowCacheVersion,
  xHeaders: externalXHeaders,
  viewMode = "matrix",
  hasMixerPromptParts = false,
  isCompactMatrix = false,
  matrixImageSize = "md",
  onBeforeViewportWidthCommit,
}: UseVirtualGridLayoutOptions) {
  "use no memo";
  const [scrollViewportWidth, setScrollViewportWidth] = useState<number | null>(
    null,
  );

  const onBeforeViewportWidthCommitRef = useRef(onBeforeViewportWidthCommit);
  useEffect(() => {
    onBeforeViewportWidthCommitRef.current = onBeforeViewportWidthCommit;
  }, [onBeforeViewportWidthCommit]);

  // 跟踪最近一次已提交给布局计算的宽度，供 setScrollViewportWidthImmediate
  // 同步更新，避免工具栏过渡期间 debounce 到期后二次提交导致列宽突变。
  // null 表示尚未完成首次挂载同步测量。
  const lastWidthRef = useRef<number | null>(null);
  const pendingWidthRef = useRef<number | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const element = scrollElementRef.current;
    if (!element) {
      return;
    }

    const commitWidth = (width: number) => {
      setScrollViewportWidth((previousWidth) =>
        previousWidth === width ? previousWidth : width,
      );
    };

    const clearPendingWidthCommit = () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      pendingWidthRef.current = null;
    };

    // 首次挂载同步测量只提交初始宽度，不触发 onBeforeViewportWidthCommit。
    lastWidthRef.current = element.clientWidth;
    commitWidth(lastWidthRef.current);

    const update = () => {
      const nextWidth = element.clientWidth;
      if (nextWidth === lastWidthRef.current) {
        clearPendingWidthCommit();
        return;
      }
      if (pendingWidthRef.current === nextWidth && debounceTimerRef.current) {
        return;
      }
      pendingWidthRef.current = nextWidth;

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        pendingWidthRef.current = null;
        if (nextWidth === lastWidthRef.current) return;
        onBeforeViewportWidthCommitRef.current?.(nextWidth);
        lastWidthRef.current = nextWidth;
        commitWidth(nextWidth);
      }, 200);
    };

    const observer = new ResizeObserver(() => {
      update();
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
      clearPendingWidthCommit();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scrollElementRef is a stable ref
  }, []);

  // 绕过 debounce 立即提交目标宽度，供工具栏展开/收起时预计算使用。
  // 同步 lastWidthRef 防止过渡期间 ResizeObserver 的 update 误触发二次提交。
  const setScrollViewportWidthImmediate = useCallback((width: number) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingWidthRef.current = null;
    lastWidthRef.current = width;
    setScrollViewportWidth((previousWidth) =>
      previousWidth === width ? previousWidth : width,
    );
  }, []);

  // 视图模式/紧凑布局切换会立刻改变滚动区可用宽度（工具栏或列布局显隐）。
  // 已有宽度基线后，这类确定性变化必须在提交帧内同步宽度，否则会以旧宽度
  // 渲染若干帧并造成行高跳动；首次挂载仍由下方 effect 在布局稳定后测量。
  const prevLayoutModeRef = useRef({ viewMode, isCompactMatrix });
  useIsomorphicLayoutEffect(() => {
    const previous = prevLayoutModeRef.current;
    if (
      previous.viewMode === viewMode &&
      previous.isCompactMatrix === isCompactMatrix
    ) {
      return;
    }
    prevLayoutModeRef.current = { viewMode, isCompactMatrix };
    if (lastWidthRef.current === null) return;
    const element = scrollElementRef.current;
    if (!element) return;
    const width = element.clientWidth;
    if (width === lastWidthRef.current) return;
    setScrollViewportWidthImmediate(width);
  }, [
    isCompactMatrix,
    scrollElementRef,
    setScrollViewportWidthImmediate,
    viewMode,
  ]);

  const xHeaders = useMemo(() => {
    if (externalXHeaders) return externalXHeaders;
    return grid.x_columns.map((col, index) => {
      const label = getXLabel(col);
      const type = getNonEmptyString(col.type) ?? "x";
      return {
        key: `${index}:${type}:${label}`,
        label,
      };
    });
  }, [externalXHeaders, grid.x_columns]);

  const preferredAspectRatio = useMemo(() => {
    void rowCacheVersion;
    const fromCache = getPreferredAspectRatioFromCache(
      rowCacheRef.current.values(),
    );
    if (fromCache !== 1) return fromCache;

    for (const cell of blurhashMap.values()) {
      const w = cell.width;
      const h = cell.height;
      if (
        typeof w === "number" &&
        typeof h === "number" &&
        Number.isFinite(w) &&
        Number.isFinite(h) &&
        w > 0 &&
        h > 0
      ) {
        return h / w;
      }
    }
    return 1;
  }, [rowCacheVersion, blurhashMap, rowCacheRef]);

  const galleryMetrics = useMemo(
    () =>
      calculateGalleryCardMetrics(
        scrollViewportWidth ?? SINGLE_VIEW_FALLBACK_VIEWPORT_WIDTH,
        preferredAspectRatio,
      ),
    [preferredAspectRatio, scrollViewportWidth],
  );

  const compactMatrixMetrics = useMemo(
    () =>
      calculateCompactMatrixMetrics({
        viewportWidth:
          scrollViewportWidth ?? SINGLE_VIEW_FALLBACK_VIEWPORT_WIDTH,
        preferredAspectRatio,
        imageSize: matrixImageSize,
      }),
    [matrixImageSize, preferredAspectRatio, scrollViewportWidth],
  );

  const leftColumnWidth = isCompactMatrix
    ? COMPACT_LEFT_COLUMN_WIDTH
    : LEFT_COLUMN_WIDTH;

  const baseCellWidth = useMemo(() => {
    if (!scrollViewportWidth || scrollViewportWidth <= 0) {
      return CELL_MIN_WIDTH;
    }

    const xCount = Math.max(1, xHeaders.length);
    const available = scrollViewportWidth - leftColumnWidth;

    if (available <= 0) {
      return CELL_MIN_WIDTH;
    }

    return Math.min(
      CELL_MAX_WIDTH,
      Math.max(CELL_MIN_WIDTH, Math.floor(available / xCount)),
    );
  }, [scrollViewportWidth, xHeaders.length, leftColumnWidth]);

  const desktopCellWidth = useMemo(() => {
    if (matrixImageSize === "sm") {
      return Math.min(280, Math.max(120, Math.round(baseCellWidth * 0.7)));
    }
    if (matrixImageSize === "lg") {
      return Math.min(520, Math.max(240, Math.round(baseCellWidth * 1.3)));
    }
    return baseCellWidth;
  }, [baseCellWidth, matrixImageSize]);

  // 窄屏行头置顶矩阵：整行宽度给场景缩略图，按尺寸切换 3 列 / 2 列 / 约 1.4 列。
  const cellWidth = isCompactMatrix
    ? compactMatrixMetrics.columnWidth
    : desktopCellWidth;

  const matrixPreviewHeight = useMemo(() => {
    if (isCompactMatrix) {
      return compactMatrixMetrics.previewHeight;
    }
    const innerWidth = Math.max(1, cellWidth - CELL_PADDING_PX * 2);
    return Math.max(32, Math.round(innerWidth * preferredAspectRatio));
  }, [
    cellWidth,
    compactMatrixMetrics.previewHeight,
    isCompactMatrix,
    preferredAspectRatio,
  ]);

  const matrixRowHeight = useMemo(() => {
    if (isCompactMatrix) {
      return compactMatrixMetrics.rowHeight;
    }
    return CELL_PADDING_PX * 2 + matrixPreviewHeight;
  }, [
    compactMatrixMetrics.rowHeight,
    isCompactMatrix,
    matrixPreviewHeight,
  ]);

  const gridTemplateColumns = useMemo(() => {
    if (isCompactMatrix) {
      return xHeaders.length > 0
        ? `repeat(${xHeaders.length}, ${cellWidth}px)`
        : "";
    }
    return xHeaders.length > 0
      ? `${leftColumnWidth}px repeat(${xHeaders.length}, ${cellWidth}px)`
      : `${leftColumnWidth}px`;
  }, [cellWidth, isCompactMatrix, leftColumnWidth, xHeaders.length]);

  const matrixGridMinWidth = isCompactMatrix
    ? xHeaders.length * cellWidth
    : leftColumnWidth + xHeaders.length * cellWidth;

  const isSingleView = viewMode === "single";
  const isGalleryView = viewMode === "gallery";

  const singleImageWidth = useMemo(() => {
    const availableWidth =
      scrollViewportWidth && scrollViewportWidth > 0
        ? scrollViewportWidth
        : SINGLE_VIEW_FALLBACK_VIEWPORT_WIDTH;
    return Math.max(
      SINGLE_IMAGE_MIN_WIDTH,
      Math.min(
        SINGLE_IMAGE_MAX_WIDTH,
        availableWidth - SINGLE_CARD_OUTER_HORIZONTAL_PADDING,
      ),
    );
  }, [scrollViewportWidth]);

  const singlePromptHeight = hasMixerPromptParts
    ? SINGLE_PROMPT_HEIGHT_MIXER
    : SINGLE_PROMPT_HEIGHT_LEGACY;

  const singlePreviewHeight = useMemo(() => {
    return Math.max(
      SINGLE_IMAGE_MIN_HEIGHT,
      Math.min(
        SINGLE_IMAGE_MAX_HEIGHT,
        Math.round(singleImageWidth * preferredAspectRatio),
      ),
    );
  }, [preferredAspectRatio, singleImageWidth]);

  const singleRowHeight = useMemo(() => {
    return (
      SINGLE_CARD_CHROME_HEIGHT +
      SINGLE_CARD_HEADER_HEIGHT +
      singlePreviewHeight +
      singlePromptHeight
    );
  }, [singlePreviewHeight, singlePromptHeight]);

  const previewHeight = isGalleryView
    ? galleryMetrics.previewHeight
    : isSingleView
      ? singlePreviewHeight
      : matrixPreviewHeight;
  const rowHeight = isGalleryView
    ? galleryMetrics.rowHeight
    : isSingleView
      ? singleRowHeight
      : matrixRowHeight;
  const gridMinWidth =
    isSingleView || isGalleryView ? 0 : matrixGridMinWidth;

  return {
    scrollViewportWidth,
    setScrollViewportWidthImmediate,
    xHeaders,
    leftColumnWidth,
    cellWidth,
    previewHeight,
    rowHeight,
    gridTemplateColumns,
    gridMinWidth,
    singlePromptHeight,
    galleryCardWidth: galleryMetrics.cardWidth,
    compactMatrixMetrics,
  } as const;
}
