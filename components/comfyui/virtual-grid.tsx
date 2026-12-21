"use client";

import { useLocale, useTranslations } from "next-intl";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { AuthLoginDialog } from "@/components/auth-login-dialog";
import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import {
  useModelDetailViewController,
  type ModelDetailBrowseSnapshot,
  type ModelDetailNavigationHandle,
  type ModelDetailNavigationSource,
  type WidthBucketChangeInfo,
} from "@/app/models/[runDir]/use-model-detail-view";
import { cn } from "@/lib/utils";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Search01Icon,
  ArrowUp01Icon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowMoveUpRightIcon,
  Cancel01Icon,
  Settings02Icon,
  LayoutThreeColumnIcon,
} from "@hugeicons/core-free-icons";

import {
  ArtistPromptDialog,
  type ArtistPromptDialogTarget,
} from "./artist-prompt-dialog";
import { copyTextToClipboard } from "./clipboard-utils";
import { MobileGalleryCard } from "./mobile-gallery-card";
import { SingleColumnArtistCard } from "./single-column-artist-card";
import { VirtualGridPreviewCell } from "./virtual-grid-preview-cell";
import {
  expandVirtualRowIndexesToYIndexes,
  getListIndexesForVirtualRow,
  getVirtualRowCount,
  getVirtualRowIndexForListIndex,
  isGalleryViewMode,
} from "./mobile-gallery-layout";
import {
  VirtualGridRowLabel,
  resolveLegacyRowLabel,
  type PromptPartKind,
} from "./virtual-grid-row-label";
import { VirtualGridCellDialog } from "./virtual-grid-cell-dialog";
import {
  GridFavoritesPanel,
  type GridFavoritesPanelRow,
} from "./grid-favorites-panel";
import {
  MobileToolsBar,
} from "./mobile-tools-bar";
import {
  MobileToolsDrawer,
  type MobileDrawerCloseReason,
  type MobileDrawerPanel,
} from "./mobile-tools-drawer";
import {
  useFocusRestore,
  restoreFocusOrigin,
  type FocusOriginHandle,
} from "./use-grid-focus-restore";
import {
  useVirtualGridLayout,
  type MatrixImageSize,
  type VirtualGridViewMode,
} from "./use-virtual-grid-layout";
import {
  MAX_PREFETCH_QUEUE_BUDGET,
  planViewportRowRequests,
  ROW_PREFETCH_WINDOW,
} from "./row-cache-lru";
import { useSceneRequestGuard } from "./use-scene-request-guard";
import { useVirtualGridRows } from "./use-virtual-grid-rows";
import { useVirtualGridScroll } from "./use-virtual-grid-scroll";
import {
  buildScrollAnchor,
  clampRowOffsetRatio,
  getPreferredVariantCacheKey,
  getLocalizedXLabel,
  getNonEmptyString,
  normalizePromptPart,
  normalizeScrollLeft,
  parseLineNumberFromHash,
  parseSceneIndexFromSearch,
  resolveLineNumberFromYIndex,
  resolveListIndexFromLineNumber,
  resolveScrollOffsetFromAnchor,
  saveScrollAnchor,
} from "./virtual-grid-utils";
import { clearPrivateObjectUrlCache } from "./use-renderable-variant-source";
import { useColumnVisibility } from "./use-column-visibility";
import type {
  ViewerMediaState,
  ViewerNavigationAxis,
} from "@/components/viewer";
import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";
import { useStyleFavorites } from "@/app/models/[runDir]/use-style-favorites";
import type { EvaluationStatus } from "@/lib/comfyui-types";
import {
  parseStyleItemsResponse,
  type StyleKey,
} from "@/lib/style-favorites";
import type {
  BlurhashCell,
  CachedRow,
  RowCell,
  RunGridIndexData,
  RunGridYPromptParts,
  SavedScrollAnchor,
  SelectedCellPreview,
} from "./virtual-grid-types";

export type {
  BlurhashCell,
  RunGridIndexData,
  RunGridYPromptParts,
  RunGridXColumn,
  VariantSources,
} from "./virtual-grid-types";

type VirtualGridProps = {
  runDir: string;
  grid: RunGridIndexData;
  blurhashMap: Map<string, BlurhashCell>;
  showNsfw: boolean;
  evaluationStatus: EvaluationStatus;
  currentView: { release_id: string } | null;
  viewAccess: RunViewAccess | null;
  onRefreshViewAccess: () => Promise<RunViewAccess | null>;
  onRegisterNavigationHandle?: (
    handle: ModelDetailNavigationHandle | null,
  ) => void;
};

type PendingRestoreSession = {
  anchor: SavedScrollAnchor;
  token: number;
  scrollLeft: number | null;
};

type PendingNavigationTarget = {
  token: number;
  lineNumber: number;
  listIndex: number;
  yIndex: number;
  source: ModelDetailNavigationSource;
  highlight: boolean;
  awaitingRowReady: boolean;
  rowOffsetRatio: number;
  scrollLeft: number | null;
};

type NavigateToLineOptions = {
  sceneIndex?: number | null;
  source?: ModelDetailNavigationSource;
  highlight?: boolean;
  syncUrl?: boolean;
  closeMobileDrawer?: boolean;
  rowOffsetRatio?: number;
  scrollLeft?: number | null;
};

type HighlightedRowState = {
  yIndex: number;
  ready: boolean;
  source: ModelDetailNavigationSource;
};

type ViewerCoord = {
  xIndex: number;
  yIndex: number;
  yListIndex: number;
};

type ViewerEntryScroll = {
  scrollTop: number;
  scrollLeft: number;
  rowHeight: number;
};

type ViewerDerivedState = {
  cell: SelectedCellPreview | null;
  mediaState: ViewerMediaState;
  blurhash: string | null;
  sceneLabel: string;
  artistLabel: string;
};

const DEV_IMAGE_DOM_CAP_NOTE = 300;
const SCROLL_OFFSET_EPSILON = 1;
const MAX_LOADED_THUMB_KEYS = 500;
const GALLERY_FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

// 工具栏展开/收起的目标宽度，对应 toolsPanel 的 w-96 / w-10。
const TOOLS_WIDTH_OPEN = 384;
const TOOLS_WIDTH_CLOSED = 40;

const TOOLBAR_TOGGLE_BUTTON_CLASS =
  "min-h-[44px] min-w-[44px] rounded-sm border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1";
const TOOLBAR_ICON_BUTTON_CLASS =
  "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-sm border border-border/50 bg-background text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-40";
const TOOLBAR_BUTTON_ACTIVE_CLASS =
  "border-primary/50 bg-primary/10 text-foreground";
const TOOLBAR_BUTTON_INACTIVE_CLASS =
  "border-border/50 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground";

function buildSelectedCellPreview(
  cell: RowCell,
  xIndex: number,
  yIndex: number,
  xLabel: string,
  yLabel: string,
  preloadedBlurhash: string | null,
  promptById: ReadonlyMap<number, string>,
  loadedThumbKeys: Set<string>,
): SelectedCellPreview {
  const items = cell.items.map((item) => {
    const thumbKey = getPreferredVariantCacheKey(item.thumb);
    const itemPromptId = item.meta?.prompt_id;
    const itemPrompt =
      typeof itemPromptId === "number"
        ? promptById.get(itemPromptId)
        : undefined;

    return {
      batchIndex: item.batch_index,
      width: item.width,
      height: item.height,
      thumb: item.thumb,
      display: item.display,
      privateProof: item.private_key_proof ?? null,
      thumbLoaded: thumbKey ? loadedThumbKeys.has(thumbKey) : false,
      blurhash: preloadedBlurhash,
      positivePrompt:
        itemPrompt ?? item.meta?.positive_prompt ?? undefined,
      seed: item.meta?.seed ?? null,
      promptHash: item.meta?.prompt_hash ?? null,
    };
  });

  const representative =
    cell.items.find((item) => item.display || item.thumb)?.meta ??
    cell.items[0]?.meta ??
    null;
  const representativePromptId = representative?.prompt_id;
  const positivePrompt =
    typeof representativePromptId === "number"
      ? promptById.get(representativePromptId)
      : undefined;
  const seed = representative?.seed ?? null;
  const promptHash = representative?.prompt_hash ?? null;

  return {
    xIndex,
    yIndex,
    xLabel,
    yLabel,
    seed,
    promptHash,
    positivePrompt: positivePrompt ?? representative?.positive_prompt ?? "",
    items,
  };
}

function isUsableFocusFallback(
  element: HTMLElement | null,
): element is HTMLElement {
  if (!element || !element.isConnected) return false;
  if (
    (element instanceof HTMLButtonElement ||
      element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement) &&
    element.disabled
  ) {
    return false;
  }
  return element.getClientRects().length > 0;
}

/** 收藏 label 快照：优先拼接 trim 后的非空 Mixer 分区，再回退到 Legacy 行标签。 */
function buildFavoriteLabelSnapshot({
  artistPrompt,
  commonPrompt,
  legacyPrompt,
}: {
  artistPrompt?: string | null;
  commonPrompt?: string | null;
  legacyPrompt: string;
}): string {
  const parts = [artistPrompt, commonPrompt]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => value.length > 0);
  if (parts.length > 0) return parts.join(" ");
  return legacyPrompt.trim();
}

export function VirtualGrid(props: VirtualGridProps) {
  "use no memo";

  const { user } = useAuth();
  // 收藏状态按用户隔离：切换登录用户/退出登录时整体重置
  // （参考 UserPreferencesProvider 的 key 重置模式），避免闪现上一用户的收藏态
  return <VirtualGridContent key={user?.id ?? "anonymous"} {...props} />;
}

function VirtualGridContent({
  runDir,
  grid,
  blurhashMap,
  showNsfw,
  evaluationStatus,
  currentView,
  viewAccess,
  onRefreshViewAccess,
  onRegisterNavigationHandle,
}: VirtualGridProps) {
  "use no memo";

  const t = useTranslations("virtualGrid");
  const locale = useLocale();
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollElementRef = useRef<HTMLDivElement | null>(null);
  const toolsPanelRef = useRef<HTMLDivElement | null>(null);
  const scrollAnchorCaptureRef = useRef<() => void>(() => {});
  const loadedThumbKeysRef = useRef(new Set<string>());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedCell, setSelectedCell] = useState<SelectedCellPreview | null>(
    null,
  );
  const [viewerCoord, setViewerCoord] = useState<ViewerCoord | null>(null);
  const [viewerAxis, setViewerAxis] =
    useState<ViewerNavigationAxis>("scene");
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [mobileDrawerPanel, setMobileDrawerPanel] =
    useState<MobileDrawerPanel | null>(null);
  const [highlightedRow, setHighlightedRow] =
    useState<HighlightedRowState | null>(null);
  const [navigationRevision, setNavigationRevision] = useState(0);
  const [restoreRevision, setRestoreRevision] = useState(0);
  const mobileDrawerFocusOriginRef = useRef<FocusOriginHandle | null>(null);
  const lastOpenedPanelRef = useRef<MobileDrawerPanel>("tools");
  const mobileTriggerRefs = useRef<
    Partial<Record<MobileDrawerPanel, HTMLButtonElement | null>>
  >({});
  const cellDialogFocusOriginRef = useRef<FocusOriginHandle | null>(null);
  const viewerEntrySnapshotRef = useRef<ModelDetailBrowseSnapshot | null>(null);
  const viewerEntryScrollRef = useRef<ViewerEntryScroll | null>(null);
  const viewerEntryCellRef = useRef<{ xIndex: number; yIndex: number } | null>(
    null,
  );
  const pendingNavigationRef = useRef<PendingNavigationTarget | null>(null);
  const navigateToLineRef = useRef<
    (lineNumber: number, options?: NavigateToLineOptions) => boolean
  >(() => false);
  const [matrixImageSize, setMatrixImageSize] =
    useState<MatrixImageSize>("md");
  const [expandedPromptRows, setExpandedPromptRows] = useState<Set<number>>(
    () => new Set(),
  );
  const [fullPromptTarget, setFullPromptTarget] =
    useState<ArtistPromptDialogTarget | null>(null);
  const { user } = useAuth();
  const isAuthenticated = Boolean(user);
  const { captureFocus, scheduleRestoreFocus, cancelScheduledRestore } =
    useFocusRestore();
  const setScrollViewportWidthImmediateRef = useRef<(width: number) => void>(
    () => {},
  );
  const handleBeforeWidthBucketChange = useCallback(
    (info: WidthBucketChangeInfo) => {
      const nextToolsWidth =
        info.nextBucket === "narrow"
          ? 0
          : info.nextToolsOpen
            ? TOOLS_WIDTH_OPEN
            : TOOLS_WIDTH_CLOSED;
      const scrollElement = scrollElementRef.current;
      // 与 useVirtualGridLayout 测量的 scrollElement.clientWidth 口径对齐：
      // 滚动区 border-box 宽扣除纵向滚动条宽度，避免 debounce 到期后二次提交。
      const scrollbarWidth = scrollElement
        ? Math.max(0, scrollElement.offsetWidth - scrollElement.clientWidth)
        : 0;
      const targetScrollWidth = Math.max(
        0,
        Math.round(info.nextContainerWidth) -
          2 -
          nextToolsWidth -
          scrollbarWidth,
      );
      if (scrollElement && scrollElement.scrollTop > 0) {
        scrollAnchorCaptureRef.current();
      }
      setScrollViewportWidthImmediateRef.current(targetScrollWidth);
    },
    [],
  );
  const {
    widthBucket,
    isNarrow,
    viewMode,
    setViewMode,
    activeXIndex,
    setActiveXIndex,
    toolsOpen,
    setToolsOpen,
  } = useModelDetailViewController({
    containerRef: gridContainerRef,
    xCount: grid.x_columns.length,
    onBeforeWidthBucketChange: handleBeforeWidthBucketChange,
  });

  const { sceneEpoch } = useSceneRequestGuard(
    activeXIndex,
    `${runDir}:${currentView?.release_id ?? ""}:${viewMode}`,
  );

  const isMobileDrawerOpen = isNarrow && mobileDrawerPanel !== null;

  const closeMobileDrawer = useCallback(
    (
      reason: MobileDrawerCloseReason,
      options?: { skipFocusRestore?: boolean },
    ) => {
      setMobileDrawerPanel(null);
      const closingPanel = lastOpenedPanelRef.current;
      const focusOrigin = mobileDrawerFocusOriginRef.current;
      mobileDrawerFocusOriginRef.current = null;
      if (options?.skipFocusRestore) {
        cancelScheduledRestore();
        return;
      }
      const triggerFallback =
        mobileTriggerRefs.current[closingPanel] ??
        mobileTriggerRefs.current.tools ??
        null;
      const resolveFallback = (): HTMLElement | null => {
        if (isUsableFocusFallback(triggerFallback)) {
          return triggerFallback;
        }
        // 选择结果关闭抽屉时触发按钮可能不可用，允许回退到已定位的目标行或滚动容器
        if (reason !== "select") {
          return null;
        }
        const scrollElement = scrollElementRef.current;
        const highlightedRowElement =
          scrollElement?.querySelector<HTMLElement>(
            '[data-testid="run-grid-row"][data-highlighted="true"]',
          ) ?? null;
        if (isUsableFocusFallback(highlightedRowElement)) {
          return highlightedRowElement;
        }
        return isUsableFocusFallback(scrollElement) ? scrollElement : null;
      };
      scheduleRestoreFocus(focusOrigin, resolveFallback);
    },
    [cancelScheduledRestore, scheduleRestoreFocus],
  );

  const handleOpenMobilePanel = useCallback(
    (panel: MobileDrawerPanel, triggerElement: HTMLButtonElement | null) => {
      mobileDrawerFocusOriginRef.current = captureFocus(triggerElement);
      lastOpenedPanelRef.current = panel;
      setMobileDrawerPanel(panel);
    },
    [captureFocus],
  );

  const handleSelectMobilePanel = useCallback((panel: MobileDrawerPanel) => {
    setMobileDrawerPanel(panel);
  }, []);

  const mobileTriggerRefCallbacks = useMemo(
    () => ({
      scene: (element: HTMLButtonElement | null) => {
        mobileTriggerRefs.current.scene = element;
      },
      search: (element: HTMLButtonElement | null) => {
        mobileTriggerRefs.current.search = element;
      },
      favorites: (element: HTMLButtonElement | null) => {
        mobileTriggerRefs.current.favorites = element;
      },
      tools: (element: HTMLButtonElement | null) => {
        mobileTriggerRefs.current.tools = element;
      },
    }),
    [],
  );
  const getMobileTriggerRef = useCallback(
    (panel: MobileDrawerPanel) => mobileTriggerRefCallbacks[panel],
    [mobileTriggerRefCallbacks],
  );

  useEffect(() => {
    if (widthBucket === "wide" && mobileDrawerPanel !== null) {
      mobileDrawerFocusOriginRef.current = null;
      setMobileDrawerPanel(null);
    }
  }, [mobileDrawerPanel, widthBucket]);

  const {
    favorites: styleFavorites,
    favoriteKeys,
    toggle: toggleStyleFavorite,
  } = useStyleFavorites();

  // style-items 映射（y_index → style_key）：bootstrap ready（即网格挂载）后
  // 惰性拉取，不限登录态。拉取失败/响应形态不符 → 静默降级为 null
  // （星标不渲染），不重试、不阻塞网格。
  const [styleKeyByYIndex, setStyleKeyByYIndex] = useState<ReadonlyMap<
    number,
    StyleKey
  > | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/comfyui/run/${encodeURIComponent(runDir)}/style-items`,
          { cache: "no-store" },
        );
        if (!res.ok) return;
        const items = parseStyleItemsResponse(await res.json());
        if (!items || cancelled) return;
        const map = new Map<number, StyleKey>();
        for (const item of items) {
          map.set(item.y_index, item.style_key);
        }
        if (!cancelled) setStyleKeyByYIndex(map);
      } catch {
        // 静默降级：星标不渲染，其余一切如常
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [runDir]);

  // 星标点击：未登录 → 沿用网格既有按需登录弹窗；已登录 → 乐观 toggle
  const handleToggleFavorite = useCallback(
    (styleKey: StyleKey, label: string) => {
      if (!user) {
        setLoginDialogOpen(true);
        return;
      }
      void toggleStyleFavorite(styleKey, label);
    },
    [user, toggleStyleFavorite],
  );

  const handleToggleFavoriteFromDialog = useCallback(() => {
    const target = fullPromptTarget;
    if (!target || !target.styleKey) return;
    const label = buildFavoriteLabelSnapshot({
      artistPrompt: target.artistPrompt,
      commonPrompt: target.commonPrompt,
      legacyPrompt: target.legacyPrompt,
    });
    if (!user) {
      setFullPromptTarget(null);
      setLoginDialogOpen(true);
      return;
    }
    handleToggleFavorite(target.styleKey, label);
  }, [fullPromptTarget, handleToggleFavorite, user]);

  const handleOpenFullPrompt = useCallback(
    ({
      listIndex,
      yIndex,
      cachedRow,
      preloadedYLabel,
      yLabel,
      promptParts,
    }: {
      listIndex: number;
      yIndex: number;
      cachedRow: CachedRow | undefined;
      preloadedYLabel: string;
      yLabel: string;
      promptParts: RunGridYPromptParts | undefined;
    }) => {
      setFullPromptTarget({
        lineNumber: listIndex + 1,
        legacyPrompt: resolveLegacyRowLabel({
          cachedRow,
          preloadedYLabel,
          yLabel,
          loadFailedLabel: t("loadFailed"),
        }),
        artistPrompt: normalizePromptPart(promptParts?.artist),
        commonPrompt: normalizePromptPart(promptParts?.commonPrompt),
        styleKey: styleKeyByYIndex?.get(yIndex) ?? null,
      });
    },
    [styleKeyByYIndex, t],
  );
  // VirtualGrid 卸载时清理所有缓存的私有图片 objectURL，防止内存泄漏
  useEffect(() => {
    return () => {
      clearPrivateObjectUrlCache();
    };
  }, []);

  const pendingRestoreRef = useRef<PendingRestoreSession | null>(null);
  const restoreSessionTokenRef = useRef(0);
  const suppressScrollAnchorPersistRef = useRef(false);

  // 兜底跨桶恢复后或滚动条宽度差异导致的晚到宽度提交：在提交新视口宽度前
  // 按当前旧行高捕获锚点，由随后触发的恢复 effect 重新钉住逻辑行。
  const handleBeforeViewportWidthCommit = useCallback(() => {
    const scrollElement = scrollElementRef.current;
    if (!scrollElement || scrollElement.scrollTop <= 0) return;
    if (pendingRestoreRef.current !== null) return;
    scrollAnchorCaptureRef.current();
  }, []);

  const [jumpInputValue, setJumpInputValue] = useState("");
  const jumpInputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeMatchIndex, setActiveMatchIndex] = useState(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const {
    rowCacheRef,
    rowCacheVersion,
    requestRow,
    retryRow,
    syncViewportRows,
    isRowRetrying,
  } = useVirtualGridRows({
    runDir,
    showNsfw,
    releaseId: currentView?.release_id ?? null,
    viewAccess,
    onRefreshViewAccess,
  });

  const { hiddenColumns, toggleColumn, showAll, hideAll } = useColumnVisibility(
    { runDir, totalColumns: grid.x_columns.length },
  );

  const allXColumns = useMemo(() => {
    return grid.x_columns.map((col, originalIndex) => {
      const label =
        getLocalizedXLabel(col, locale) ||
        t("columnLabel", { index: originalIndex + 1 });
      const type = getNonEmptyString(col.type) ?? "x";
      return {
        originalIndex,
        key: `${originalIndex}:${type}`,
        label,
        type,
      };
    });
  }, [grid.x_columns, locale, t]);

  const visibleXColumns = useMemo(() => {
    return allXColumns.filter((col) => !hiddenColumns.has(col.originalIndex));
  }, [allXColumns, hiddenColumns]);

  const hasMixerPromptParts = (grid.y_prompt_parts?.length ?? 0) > 0;
  const isCompactMatrix = viewMode === "matrix" && isNarrow;

  const layout = useVirtualGridLayout({
    scrollElementRef,
    grid,
    blurhashMap,
    rowCacheRef,
    rowCacheVersion,
    viewMode,
    hasMixerPromptParts,
    isCompactMatrix,
    matrixImageSize,
    onBeforeViewportWidthCommit: handleBeforeViewportWidthCommit,
    xHeaders: visibleXColumns.map((col) => ({
      key: col.key,
      label: col.label,
    })),
  });
  const {
    rowHeight,
    gridTemplateColumns,
    gridMinWidth,
    scrollViewportWidth,
    setScrollViewportWidthImmediate,
    previewHeight,
    singlePromptHeight,
  } = layout;
  useEffect(() => {
    setScrollViewportWidthImmediateRef.current = setScrollViewportWidthImmediate;
  }, [setScrollViewportWidthImmediate]);

  const isGalleryMode = isGalleryViewMode(viewMode);
  const virtualRowCount = getVirtualRowCount(
    grid.y_indexes.length,
    viewMode,
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: virtualRowCount,
    getScrollElement: () => scrollElementRef.current,
    estimateSize: () => rowHeight,
    overscan: ROW_PREFETCH_WINDOW,
  });

  const prevRowHeightRef = useRef(rowHeight);

  // 待完成的导航对齐与异步行加载引起的行高漂移恢复。
  // 该 layout effect 声明在 useVirtualGridScroll 的首次恢复之前：初始宽度提交时
  // 若 rowHeight 发生变化，不会把尚未发生的滚动恢复误判为行高漂移。
  useLayoutEffect(() => {
    const scrollElement = scrollElementRef.current;
    const previousRowHeight = prevRowHeightRef.current;
    prevRowHeightRef.current = rowHeight;
    if (previousRowHeight !== rowHeight) {
      // 先按新行高刷新虚化器总高度缓存，后续布局 effect 的锚点/深链定位
      // 才不会按旧估算高度截断 scrollToOffset。
      rowVirtualizer.measure();
    }

    const pendingNavigation = pendingNavigationRef.current;
    if (pendingNavigation) {
      const cachedRow = rowCacheRef.current.get(pendingNavigation.yIndex);

      if (cachedRow?.status === "ready" || cachedRow?.status === "error") {
        const isRowReady = cachedRow.status === "ready";
        if (isRowReady) {
          setHighlightedRow(
            pendingNavigation.highlight
              ? {
                  yIndex: pendingNavigation.yIndex,
                  ready: true,
                  source: pendingNavigation.source,
                }
              : null,
          );
        } else {
          setHighlightedRow(null);
        }

        const target = pendingNavigation;
        const token = restoreSessionTokenRef.current;
        suppressScrollAnchorPersistRef.current = true;
        let cancelled = false;
        let resizeObserver: ResizeObserver | null = null;
        let initialFrameId: number | null = null;
        let releaseFrameId: number | null = null;

        const stopWaiting = () => {
          resizeObserver?.disconnect();
          resizeObserver = null;
        };

        const releasePersistSuppression = () => {
          releaseFrameId = window.requestAnimationFrame(() => {
            if (
              cancelled ||
              restoreSessionTokenRef.current !== token ||
              pendingNavigationRef.current !== null
            ) {
              return;
            }
            suppressScrollAnchorPersistRef.current = false;
            saveScrollAnchor(runDir, {
              version: 1,
              yIndex: target.yIndex,
              rowOffsetRatio: 0,
            });
          });
        };

        const alignWhenScrollRangeIsReady = () => {
          if (cancelled) return;
          if (pendingNavigationRef.current !== target) {
            stopWaiting();
            return;
          }
          const element = scrollElementRef.current;
          if (!element) {
            pendingNavigationRef.current = null;
            stopWaiting();
            releasePersistSuppression();
            return;
          }

          rowVirtualizer.measure();
          const targetVirtualRowIndex = getVirtualRowIndexForListIndex(
            target.listIndex,
            viewMode,
          );
          const rawTargetOffset = Math.max(
            0,
            targetVirtualRowIndex * rowHeight +
              target.rowOffsetRatio * rowHeight,
          );
          const currentMaxOffset = Math.max(
            0,
            element.scrollHeight - element.clientHeight,
          );
          const expectedMaxOffset = Math.max(
            0,
            virtualRowCount * rowHeight - element.clientHeight,
          );
          const isWaitingForDomScrollRange =
            rawTargetOffset <= expectedMaxOffset + SCROLL_OFFSET_EPSILON &&
            rawTargetOffset > currentMaxOffset + SCROLL_OFFSET_EPSILON;
          if (isWaitingForDomScrollRange) {
            return;
          }

          pendingNavigationRef.current = null;
          stopWaiting();
          const effectiveMaxOffset = Math.max(
            currentMaxOffset,
            expectedMaxOffset,
          );
          const targetOffset = Math.min(rawTargetOffset, effectiveMaxOffset);
          rowVirtualizer.scrollToOffset(targetOffset, { align: "start" });
          if (target.scrollLeft !== null) {
            element.scrollLeft = target.scrollLeft;
          }
          releasePersistSuppression();
        };

        resizeObserver = new ResizeObserver(alignWhenScrollRangeIsReady);
        if (scrollElement) {
          resizeObserver.observe(scrollElement);
          const scrollContent = scrollElement.firstElementChild;
          if (scrollContent instanceof HTMLElement) {
            resizeObserver.observe(scrollContent);
          }
        }
        initialFrameId = window.requestAnimationFrame(
          alignWhenScrollRangeIsReady,
        );

        return () => {
          cancelled = true;
          stopWaiting();
          if (initialFrameId !== null) {
            window.cancelAnimationFrame(initialFrameId);
          }
          if (releaseFrameId !== null) {
            window.cancelAnimationFrame(releaseFrameId);
          }
        };
      }

      if (previousRowHeight !== rowHeight) {
        rowVirtualizer.measure();
        const element = scrollElementRef.current;
        const pendingVirtualRowIndex = getVirtualRowIndexForListIndex(
          pendingNavigation.listIndex,
          viewMode,
        );
        const rawTargetOffset = Math.max(
          0,
          pendingVirtualRowIndex * rowHeight +
            pendingNavigation.rowOffsetRatio * rowHeight,
        );
        if (element) {
          const currentMaxOffset = Math.max(
            0,
            element.scrollHeight - element.clientHeight,
          );
          const expectedMaxOffset = Math.max(
            0,
            virtualRowCount * rowHeight - element.clientHeight,
          );
          const effectiveMaxOffset = Math.max(
            currentMaxOffset,
            expectedMaxOffset,
          );
          rowVirtualizer.scrollToOffset(
            Math.min(rawTargetOffset, effectiveMaxOffset),
            { align: "start" },
          );
          if (pendingNavigation.scrollLeft !== null) {
            element.scrollLeft = pendingNavigation.scrollLeft;
          }
        } else {
          rowVirtualizer.scrollToOffset(rawTargetOffset, { align: "start" });
        }
      }
      return;
    }

    if (
      !pendingRestoreRef.current &&
      previousRowHeight !== rowHeight &&
      scrollElement &&
      scrollElement.scrollTop > 0
    ) {
      const anchor = buildScrollAnchor(
        scrollElement.scrollTop,
        grid.y_indexes,
        previousRowHeight,
        viewMode,
      );
      if (anchor) {
        const token = restoreSessionTokenRef.current + 1;
        restoreSessionTokenRef.current = token;
        pendingRestoreRef.current = { anchor, token, scrollLeft: null };
        suppressScrollAnchorPersistRef.current = true;
      }
    }
  }, [
    grid.y_indexes,
    navigationRevision,
    rowCacheRef,
    rowCacheVersion,
    rowHeight,
    rowVirtualizer,
    runDir,
    scrollElementRef,
    viewMode,
    virtualRowCount,
  ]);

  // 在 useVirtualGridScroll 的首次深链恢复（layout effect）之前挂上最新入口，
  // 避免在 render 期直接写 ref。
  useLayoutEffect(() => {
    navigateToLineRef.current = navigateToLine;
  });

  const { scrollToLineNumber, syncUrlHashWithLineNumber, syncUrlSceneIndex } =
    useVirtualGridScroll({
      scrollElementRef,
      rowVirtualizer,
      gridYIndexes: grid.y_indexes,
      rowHeight,
      runDir,
      scrollViewportWidth,
      viewMode,
      suppressPersistRef: suppressScrollAnchorPersistRef,
      onHashLineNavigate: (lineNumber, isInitial) => {
        void isInitial;
        void navigateToLineRef.current(lineNumber, {
          source: "hash",
          highlight: true,
          syncUrl: false,
        });
      },
    });

  const yPromptPartsByIndex = useMemo(() => {
    const result = new Map<
      number,
      NonNullable<RunGridIndexData["y_prompt_parts"]>[number]
    >();
    for (const promptParts of grid.y_prompt_parts ?? []) {
      result.set(promptParts.yIndex, promptParts);
    }
    return result;
  }, [grid.y_prompt_parts]);

  const promptByIdMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const prompt of grid.prompts) {
      map.set(prompt.id, prompt.positive_prompt);
    }
    return map;
  }, [grid.prompts]);

  const viewerDerived = useMemo<ViewerDerivedState>(() => {
    // rowCacheVersion 是 ref 行缓存的刷新信号；随行加载完成触发重新派生。
    void rowCacheVersion;
    void grid.y_indexes;
    if (!dialogOpen || !viewerCoord) {
      return {
        cell: null,
        mediaState: "loading",
        blurhash: null,
        sceneLabel: "",
        artistLabel: "",
      };
    }

    const { xIndex, yIndex, yListIndex } = viewerCoord;
    const preloadedCell = blurhashMap.get(`${xIndex}:${yIndex}`);
    const effectiveCategory = preloadedCell?.category ?? null;
    const effectiveBlurhash = preloadedCell?.blurhash ?? null;
    const sceneLabel =
      allXColumns[xIndex]?.label || t("columnLabel", { index: xIndex + 1 });
    const promptParts = yPromptPartsByIndex.get(yIndex);
    const fallbackYLabel = grid.y_labels?.[yListIndex] ?? "";
    const rowEntry = rowCacheRef.current.get(yIndex);
    const artistLabel = promptParts
      ? [promptParts.artist, promptParts.commonPrompt]
          .filter((part): part is string => Boolean(part))
          .join(" · ")
      : rowEntry && rowEntry.status === "ready"
        ? (rowEntry.yValue ?? fallbackYLabel)
        : fallbackYLabel;

    if (
      !isAuthenticated &&
      effectiveCategory !== null &&
      effectiveCategory !== "normal"
    ) {
      return {
        cell: null,
        mediaState: "locked",
        blurhash: effectiveBlurhash,
        sceneLabel,
        artistLabel,
      };
    }

    if (rowEntry === undefined) {
      return {
        cell: null,
        mediaState: "loading",
        blurhash: effectiveBlurhash,
        sceneLabel,
        artistLabel,
      };
    }

    if (rowEntry.status === "error") {
      return {
        cell: null,
        mediaState: "error",
        blurhash: effectiveBlurhash,
        sceneLabel,
        artistLabel,
      };
    }

    const rowCell = rowEntry.cellsByX.get(xIndex);
    if (!rowCell || rowCell.items.length === 0) {
      return {
        cell: null,
        mediaState: evaluationStatus === "in_progress" ? "pending" : "empty",
        blurhash: effectiveBlurhash,
        sceneLabel,
        artistLabel,
      };
    }

    return {
      cell: buildSelectedCellPreview(
        rowCell,
        xIndex,
        yIndex,
        sceneLabel,
        artistLabel,
        effectiveBlurhash,
        promptByIdMap,
        loadedThumbKeysRef.current,
      ),
      mediaState: "ready",
      blurhash: effectiveBlurhash,
      sceneLabel,
      artistLabel,
    };
  }, [
    allXColumns,
    blurhashMap,
    dialogOpen,
    evaluationStatus,
    grid.y_indexes,
    grid.y_labels,
    isAuthenticated,
    promptByIdMap,
    rowCacheRef,
    rowCacheVersion,
    t,
    viewerCoord,
    yPromptPartsByIndex,
  ]);

  const handleViewerAxisChange = useCallback(
    (nextAxis: ViewerNavigationAxis) => {
      setViewerAxis(nextAxis);
    },
    [],
  );

  const handleViewerStepScene = useCallback(
    (delta: -1 | 1) => {
      if (!viewerCoord || allXColumns.length === 0) return;
      const nextXIndex = Math.min(
        Math.max(0, viewerCoord.xIndex + delta),
        allXColumns.length - 1,
      );
      if (nextXIndex === viewerCoord.xIndex) return;
      setViewerCoord({ ...viewerCoord, xIndex: nextXIndex });
    },
    [allXColumns.length, viewerCoord],
  );

  const handleViewerStepArtist = useCallback(
    (delta: -1 | 1) => {
      if (!viewerCoord || grid.y_indexes.length === 0) return;
      const nextYListIndex = Math.min(
        Math.max(0, viewerCoord.yListIndex + delta),
        grid.y_indexes.length - 1,
      );
      if (nextYListIndex === viewerCoord.yListIndex) return;
      const nextYIndex = grid.y_indexes[nextYListIndex];
      if (typeof nextYIndex !== "number") return;
      if (rowCacheRef.current.get(nextYIndex) === undefined) {
        void requestRow(nextYIndex, { priority: "high" });
      }
      setViewerCoord({
        xIndex: viewerCoord.xIndex,
        yIndex: nextYIndex,
        yListIndex: nextYListIndex,
      });
    },
    [grid.y_indexes, requestRow, rowCacheRef, viewerCoord],
  );

  useEffect(() => {
    if (!dialogOpen || !viewerCoord) return;
    if (rowCacheRef.current.get(viewerCoord.yIndex) === undefined) {
      void requestRow(viewerCoord.yIndex, { priority: "high" });
    }
  }, [dialogOpen, requestRow, rowCacheRef, rowCacheVersion, viewerCoord]);

  // 收藏面板数据：收藏 × style-items 客户端 join（favorites.style_key →
  // style-items Map → y_index → 网格行），label 取当前评测的网格行标签
  // （与行标签星标快照同一拼接规则），不用收藏快照。
  // 防御性过滤：style_key 不在当前评测的 style-items / 网格行内的项跳过。
  const favoritePanelRows = useMemo<GridFavoritesPanelRow[]>(() => {
    if (!styleKeyByYIndex || styleFavorites.length === 0) return [];
    const yIndexByStyleKey = new Map<StyleKey, number>();
    for (const [yIndex, styleKey] of styleKeyByYIndex) {
      yIndexByStyleKey.set(styleKey, yIndex);
    }
    const rowIndexByYIndex = new Map<number, number>();
    grid.y_indexes.forEach((yIndex, rowIndex) => {
      rowIndexByYIndex.set(yIndex, rowIndex);
    });
    const rows: GridFavoritesPanelRow[] = [];
    for (const entry of styleFavorites) {
      const yIndex = yIndexByStyleKey.get(entry.style_key);
      if (yIndex === undefined) continue;
      const rowIndex = rowIndexByYIndex.get(yIndex);
      if (rowIndex === undefined) continue;
      const promptParts = yPromptPartsByIndex.get(yIndex);
      const promptLabel = promptParts
        ? buildFavoriteLabelSnapshot({
            artistPrompt: promptParts.artist,
            commonPrompt: promptParts.commonPrompt,
            legacyPrompt: "",
          })
        : "";
      const currentLabel =
        promptLabel || (grid.y_labels?.[rowIndex] ?? "") || entry.label;
      rows.push({
        styleKey: entry.style_key,
        lineNumber: rowIndex + 1,
        label: currentLabel || entry.label,
      });
    }
    // 按行号升序
    rows.sort((a, b) => a.lineNumber - b.lineNumber);
    return rows;
  }, [
    styleFavorites,
    styleKeyByYIndex,
    grid.y_indexes,
    grid.y_labels,
    yPromptPartsByIndex,
  ]);

  const updateSceneAndUrl = useCallback(
    (
      nextIndex: number,
      options?: { syncUrl?: boolean; closeDrawer?: boolean },
    ) => {
      if (allXColumns.length === 0) return;
      const clamped = Math.min(
        Math.max(0, Math.floor(nextIndex)),
        allXColumns.length - 1,
      );
      setActiveXIndex(clamped);
      if (options?.syncUrl !== false) {
        syncUrlSceneIndex(clamped);
      }
      if (options?.closeDrawer) {
        closeMobileDrawer("select");
      }
    },
    [
      allXColumns.length,
      closeMobileDrawer,
      setActiveXIndex,
      syncUrlSceneIndex,
    ],
  );

  const handleSelectScene = useCallback(
    (nextIndex: number, options?: { closeDrawer?: boolean }) => {
      updateSceneAndUrl(nextIndex, {
        syncUrl: true,
        closeDrawer: options?.closeDrawer,
      });
    },
    [updateSceneAndUrl],
  );

  const setSceneIndex = useCallback(
    (sceneIndex: number, options?: { syncUrl?: boolean }) => {
      updateSceneAndUrl(sceneIndex, { syncUrl: options?.syncUrl });
    },
    [updateSceneAndUrl],
  );

  const navigateToLine = useCallback(
    (lineNumber: number, options?: NavigateToLineOptions): boolean => {
      const listIndex = resolveListIndexFromLineNumber(
        lineNumber,
        grid.y_indexes.length,
      );
      if (listIndex === null) {
        return false;
      }
      const yIndex = grid.y_indexes[listIndex];
      if (typeof yIndex !== "number") {
        return false;
      }

      const source = options?.source ?? "jump";
      const highlight = options?.highlight ?? true;
      const rowOffsetRatio = clampRowOffsetRatio(options?.rowOffsetRatio);
      const scrollLeft = normalizeScrollLeft(options?.scrollLeft);

      if (typeof options?.sceneIndex === "number") {
        updateSceneAndUrl(options.sceneIndex, { syncUrl: true });
      }
      if (options?.syncUrl) {
        syncUrlHashWithLineNumber(lineNumber);
      }

      const token = restoreSessionTokenRef.current + 1;
      restoreSessionTokenRef.current = token;
      pendingRestoreRef.current = null;
      suppressScrollAnchorPersistRef.current = true;

      const cachedRow = rowCacheRef.current.get(yIndex);
      const awaitingRowReady = cachedRow === undefined;
      pendingNavigationRef.current = {
        token,
        lineNumber,
        listIndex,
        yIndex,
        source,
        highlight,
        awaitingRowReady,
        rowOffsetRatio,
        scrollLeft,
      };

      void requestRow(yIndex, { priority: "high" });
      rowVirtualizer.measure();
      scrollToLineNumber(lineNumber);

      if (cachedRow?.status === "ready") {
        setHighlightedRow(
          highlight ? { yIndex, ready: true, source } : null,
        );
      } else if (cachedRow?.status === "error") {
        setHighlightedRow(null);
      } else {
        setHighlightedRow(
          highlight ? { yIndex, ready: false, source } : null,
        );
      }
      setNavigationRevision((value) => value + 1);

      if (options?.closeMobileDrawer && isNarrow) {
        closeMobileDrawer("select");
      }
      return true;
    },
    [
      closeMobileDrawer,
      grid.y_indexes,
      isNarrow,
      requestRow,
      rowCacheRef,
      rowVirtualizer,
      scrollToLineNumber,
      syncUrlHashWithLineNumber,
      updateSceneAndUrl,
    ],
  );

  const handleJumpToFavorite = useCallback(
    (lineNumber: number) => {
      navigateToLine(lineNumber, {
        source: "favorite",
        highlight: true,
        syncUrl: true,
        closeMobileDrawer: true,
      });
    },
    [navigateToLine],
  );

  const searchMatches = useMemo(() => {
    const query = searchQuery.trim();
    if (!query) return [];
    const term = query.toLowerCase();
    const matches: { rowIndex: number; yIndex: number; label: string }[] = [];
    const yLabels = grid.y_labels ?? [];
    for (let i = 0; i < grid.y_indexes.length; i++) {
      const yIndex = grid.y_indexes[i] ?? i;
      const promptParts = yPromptPartsByIndex.get(yIndex);
      const searchableValues = promptParts
        ? [promptParts.artist, promptParts.commonPrompt]
        : [yLabels[i]];
      if (
        searchableValues.some(
          (value) =>
            typeof value === "string" && value.toLowerCase().includes(term),
        )
      ) {
        matches.push({
          rowIndex: i,
          yIndex,
          label: searchableValues.filter(Boolean).join(" "),
        });
      }
    }
    return matches;
  }, [searchQuery, grid.y_labels, grid.y_indexes, yPromptPartsByIndex]);

  const goToMatch = useCallback(
    (delta: number) => {
      if (searchMatches.length === 0) return;
      let nextIndex: number;
      if (activeMatchIndex < 0) {
        // 从当前视口位置出发，找最近的匹配项（类似浏览器 Ctrl+F）
        const visibleItems = rowVirtualizer.getVirtualItems();
        const firstVisibleRow = visibleItems[0]?.index ?? 0;
        const lastVisibleRow =
          visibleItems[visibleItems.length - 1]?.index ?? 0;
        const firstVisibleListIndex = isGalleryMode
          ? firstVisibleRow * 2
          : firstVisibleRow;
        const lastVisibleListIndex = isGalleryMode
          ? lastVisibleRow * 2 + 1
          : lastVisibleRow;
        if (delta > 0) {
          const target = searchMatches.find(
            (m) => m.rowIndex >= firstVisibleListIndex,
          );
          nextIndex = target ? searchMatches.indexOf(target) : 0;
        } else {
          const target = searchMatches.findLast(
            (m) => m.rowIndex <= lastVisibleListIndex,
          );
          nextIndex = target
            ? searchMatches.indexOf(target)
            : searchMatches.length - 1;
        }
      } else {
        nextIndex =
          (activeMatchIndex + delta + searchMatches.length) %
          searchMatches.length;
      }
      setActiveMatchIndex(nextIndex);
      const match = searchMatches[nextIndex];
      if (match) {
        navigateToLine(match.rowIndex + 1, {
          source: "search",
          highlight: true,
          syncUrl: true,
        });
      }
    },
    [
      activeMatchIndex,
      isGalleryMode,
      navigateToLine,
      rowVirtualizer,
      searchMatches,
    ],
  );

  const handleSelectSearchResult = useCallback(
    (
      match: { rowIndex: number; yIndex: number; label: string },
      matchIndex: number,
    ) => {
      setActiveMatchIndex(matchIndex);
      navigateToLine(match.rowIndex + 1, {
        source: "search",
        highlight: true,
        syncUrl: true,
        closeMobileDrawer: true,
      });
    },
    [navigateToLine],
  );

  const submitJumpLine = useCallback(
    (lineNumber: number, options?: { closeMobileDrawer?: boolean }) => {
      const didNavigate = navigateToLine(lineNumber, {
        source: "jump",
        highlight: true,
        syncUrl: true,
        closeMobileDrawer: options?.closeMobileDrawer,
      });
      if (didNavigate) {
        setJumpInputValue("");
        return true;
      }
      toast.error(t("rowRangeError", { max: grid.y_indexes.length }));
      return false;
    },
    [grid.y_indexes.length, navigateToLine, t],
  );

  useEffect(() => {
    setActiveMatchIndex(-1);
  }, [searchQuery]);

  const markThumbAsLoaded = useCallback((cacheKey: string) => {
    const key = cacheKey.trim();
    if (!key) {
      return;
    }

    const loadedKeys = loadedThumbKeysRef.current;
    if (loadedKeys.has(key)) {
      return;
    }
    loadedKeys.add(key);
    while (loadedKeys.size > MAX_LOADED_THUMB_KEYS) {
      const oldest = loadedKeys.values().next().value;
      if (oldest === undefined) break;
      loadedKeys.delete(oldest);
    }
  }, []);

  const virtualRows = rowVirtualizer.getVirtualItems();
  const virtualRowRangeKey = `${virtualRows[0]?.index ?? -1}:${virtualRows[virtualRows.length - 1]?.index ?? -1}`;
  // 行高变化后虚化器测量缓存可能晚一帧刷新；先用当前行高兜底总高度，
  // 保证锚点恢复/深链定位时的 DOM 滚动范围足够，不被旧估算高度截断。
  const scrollContentHeight = Math.max(
    rowVirtualizer.getTotalSize(),
    virtualRowCount * rowHeight,
  );
  // DOM 始终按 virtualRows 自然顺序渲染；视口外 overscan 缓冲行用 inert 排除
  // 出 Tab/焦点顺序，避免把视口拉回缓冲行并触发额外行请求。视口上方的
  // overscan 行不进入 DOM：自然顺序下它们会占据首行位置，且上方预取已由
  // row manifest 的预取窗口覆盖；下方 overscan 行保留预渲染与 inert。
  const viewportScrollOffset = rowVirtualizer.scrollOffset ?? 0;
  const viewportVisibleHeight = rowVirtualizer.scrollRect?.height ?? 0;
  const isVirtualRowInViewport = (virtualRow: { start: number; end: number }) =>
    viewportVisibleHeight <= 0 ||
    (virtualRow.end > viewportScrollOffset &&
      virtualRow.start < viewportScrollOffset + viewportVisibleHeight);
  const isDevEnv = process.env.NODE_ENV !== "production";

  const captureScrollAnchorForLayoutChange = useCallback(() => {
    const scrollElement = scrollElementRef.current;
    if (!scrollElement) {
      return;
    }
    const pendingNavigation = pendingNavigationRef.current;
    const pendingRestore = pendingRestoreRef.current;
    const anchor: SavedScrollAnchor | null = pendingNavigation
      ? {
          version: 1,
          yIndex: pendingNavigation.yIndex,
          rowOffsetRatio: pendingNavigation.rowOffsetRatio,
        }
      : (pendingRestore?.anchor ??
        buildScrollAnchor(
          scrollElement.scrollTop,
          grid.y_indexes,
          rowHeight,
          viewMode,
        ));
    if (!anchor) {
      return;
    }
    if (!pendingRestore) {
      const token = restoreSessionTokenRef.current + 1;
      restoreSessionTokenRef.current = token;
      pendingRestoreRef.current = { anchor, token, scrollLeft: null };
    }
    suppressScrollAnchorPersistRef.current = true;
    // 即使布局变化没有改变 rowHeight（单列模式或矩阵列宽被 clamp），
    // 也要驱动恢复 effect 重跑以释放持久化抑制。
    setRestoreRevision((value) => value + 1);
  }, [grid.y_indexes, rowHeight, viewMode]);

  useEffect(() => {
    scrollAnchorCaptureRef.current = captureScrollAnchorForLayoutChange;
  }, [captureScrollAnchorForLayoutChange]);

  const toggleGridTools = useCallback(
    (nextOpen: boolean) => {
      if (isNarrow) {
        return;
      }
      if (nextOpen === toolsOpen) {
        return;
      }

      const scrollElement = scrollElementRef.current;
      if (scrollElement) {
        captureScrollAnchorForLayoutChange();

        // 预计算目标滚动宽度并在过渡起点立即提交，避免 debounce 到期后
        // 列宽突变引发的闪烁。同步 lastWidthRef 阻断过渡期间二次提交。
        const currentToolsWidth = toolsOpen
          ? TOOLS_WIDTH_OPEN
          : TOOLS_WIDTH_CLOSED;
        const targetToolsWidth = nextOpen
          ? TOOLS_WIDTH_OPEN
          : TOOLS_WIDTH_CLOSED;
        const targetScrollWidth =
          scrollElement.clientWidth + currentToolsWidth - targetToolsWidth;
        setScrollViewportWidthImmediate(targetScrollWidth);
      }
      setToolsOpen(nextOpen);
    },
    [
      captureScrollAnchorForLayoutChange,
      isNarrow,
      setScrollViewportWidthImmediate,
      setToolsOpen,
      toolsOpen,
    ],
  );

  const handleSelectViewMode = useCallback(
    (nextMode: VirtualGridViewMode) => {
      if (nextMode === viewMode) {
        return;
      }
      captureScrollAnchorForLayoutChange();
      setViewMode(nextMode);
    },
    [captureScrollAnchorForLayoutChange, setViewMode, viewMode],
  );

  const handleSelectMatrixImageSize = useCallback(
    (nextSize: MatrixImageSize) => {
      if (nextSize === matrixImageSize) {
        return;
      }
      captureScrollAnchorForLayoutChange();
      setMatrixImageSize(nextSize);
    },
    [captureScrollAnchorForLayoutChange, matrixImageSize],
  );

  const handleTogglePromptExpanded = useCallback((yIndex: number) => {
    setExpandedPromptRows((previous) => {
      const next = new Set(previous);
      if (next.has(yIndex)) {
        next.delete(yIndex);
      } else {
        next.add(yIndex);
      }
      return next;
    });
  }, []);

  const openGridToolsForSearch = useCallback(() => {
    if (isNarrow) {
      if (mobileDrawerPanel === null) {
        mobileDrawerFocusOriginRef.current = captureFocus();
        lastOpenedPanelRef.current = "search";
      }
      setMobileDrawerPanel("search");
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
      return;
    }
    toggleGridTools(true);
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
  }, [captureFocus, isNarrow, mobileDrawerPanel, toggleGridTools]);

  useEffect(() => {
    const element = scrollElementRef.current;
    if (!element) return;
    const cancelPendingNavigationOnUserScroll = () => {
      const pending = pendingNavigationRef.current;
      if (!pending?.awaitingRowReady) return;
      pendingNavigationRef.current = null;
      setHighlightedRow((prev) => (prev && !prev.ready ? null : prev));
      const token = restoreSessionTokenRef.current;
      window.requestAnimationFrame(() => {
        if (restoreSessionTokenRef.current === token) {
          suppressScrollAnchorPersistRef.current = false;
        }
      });
    };
    element.addEventListener("wheel", cancelPendingNavigationOnUserScroll, {
      passive: true,
    });
    element.addEventListener("touchmove", cancelPendingNavigationOnUserScroll, {
      passive: true,
    });
    return () => {
      element.removeEventListener(
        "wheel",
        cancelPendingNavigationOnUserScroll,
      );
      element.removeEventListener(
        "touchmove",
        cancelPendingNavigationOnUserScroll,
      );
    };
  }, []);

  useEffect(() => {
    void rowHeight;
    rowVirtualizer.measure();

    const restoreSession = pendingRestoreRef.current;
    if (!restoreSession) {
      return;
    }
    const {
      anchor: restoreAnchor,
      token: restoreToken,
      scrollLeft: restoreScrollLeft,
    } = restoreSession;

    let initialFrameId: number | null = null;
    let releaseFrameId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let cancelled = false;
    suppressScrollAnchorPersistRef.current = true;

    const releasePersistSuppression = () => {
      releaseFrameId = window.requestAnimationFrame(() => {
        if (
          !cancelled &&
          restoreSessionTokenRef.current === restoreToken
        ) {
          suppressScrollAnchorPersistRef.current = false;
        }
      });
    };

    function stopWaitingForLayout() {
      resizeObserver?.disconnect();
      toolsPanelRef.current?.removeEventListener(
        "transitionend",
        restoreWhenScrollRangeIsReady,
      );
    }

    function restoreWhenScrollRangeIsReady() {
      if (cancelled || pendingRestoreRef.current !== restoreSession) return;

      const scrollElement = scrollElementRef.current;
      if (!scrollElement) {
        pendingRestoreRef.current = null;
        stopWaitingForLayout();
        suppressScrollAnchorPersistRef.current = false;
        return;
      }

      rowVirtualizer.measure();
      const rawTargetOffset = resolveScrollOffsetFromAnchor(
        restoreAnchor,
        grid.y_indexes,
        rowHeight,
        viewMode,
      );
      if (rawTargetOffset === null) {
        pendingRestoreRef.current = null;
        stopWaitingForLayout();
        suppressScrollAnchorPersistRef.current = false;
        return;
      }

      const currentMaxOffset = Math.max(
        0,
        scrollElement.scrollHeight - scrollElement.clientHeight,
      );
      const expectedMaxOffset = Math.max(
        0,
        virtualRowCount * rowHeight - scrollElement.clientHeight,
      );
      const isWaitingForDomScrollRange =
        rawTargetOffset <= expectedMaxOffset + SCROLL_OFFSET_EPSILON &&
        rawTargetOffset > currentMaxOffset + SCROLL_OFFSET_EPSILON;

      if (isWaitingForDomScrollRange) {
        return;
      }

      pendingRestoreRef.current = null;
      stopWaitingForLayout();
      const effectiveMaxOffset = Math.max(
        currentMaxOffset,
        expectedMaxOffset,
      );
      const targetOffset = Math.min(rawTargetOffset, effectiveMaxOffset);
      rowVirtualizer.scrollToOffset(targetOffset, { align: "start" });
      if (restoreScrollLeft !== null) {
        scrollElement.scrollLeft = restoreScrollLeft;
      }
      releasePersistSuppression();
    }

    resizeObserver = new ResizeObserver(restoreWhenScrollRangeIsReady);
    const scrollElement = scrollElementRef.current;
    if (scrollElement) {
      resizeObserver.observe(scrollElement);
      const scrollContent = scrollElement.firstElementChild;
      if (scrollContent instanceof HTMLElement) {
        resizeObserver.observe(scrollContent);
      }
    }
    toolsPanelRef.current?.addEventListener(
      "transitionend",
      restoreWhenScrollRangeIsReady,
    );

    initialFrameId = window.requestAnimationFrame(() => {
      restoreWhenScrollRangeIsReady();
    });

    return () => {
      cancelled = true;
      stopWaitingForLayout();
      if (initialFrameId !== null) {
        window.cancelAnimationFrame(initialFrameId);
      }
      if (releaseFrameId !== null) {
        window.cancelAnimationFrame(releaseFrameId);
      }
      if (
        pendingRestoreRef.current !== restoreSession &&
        restoreSessionTokenRef.current === restoreToken
      ) {
        suppressScrollAnchorPersistRef.current = false;
      }
    };
  }, [
    grid.y_indexes,
    restoreRevision,
    rowHeight,
    rowVirtualizer,
    scrollViewportWidth,
    viewMode,
    virtualRowCount,
    widthBucket,
  ]);

  useEffect(() => {
    // 首次渲染尚未完成布局宽度测量（SSR 默认宽容器/矩阵估算），此时按估算
    // 几何发起的请求会偏离真实单列视口；等宽度基线提交后再按可视行请求。
    if (scrollViewportWidth === null) return;
    const yIndexes = grid.y_indexes;
    const currentVirtualRows = rowVirtualizer.getVirtualItems();
    const scrollElement = scrollElementRef.current;
    const scrollTop = scrollElement?.scrollTop ?? 0;
    const clientHeight = scrollElement?.clientHeight ?? 0;
    const visibleYIndexes: number[] = [];

    if (clientHeight <= 0) {
      for (const virtualRow of currentVirtualRows) {
        visibleYIndexes.push(
          ...expandVirtualRowIndexesToYIndexes(
            yIndexes,
            [virtualRow.index],
            viewMode,
          ),
        );
      }
      if (visibleYIndexes.length === 0) {
        // 尚未测量到视口高度时只以首行作为可视行；邻接预取由
        // planViewportRowRequests 按 ROW_PREFETCH_WINDOW 统一补足。
        visibleYIndexes.push(
          ...expandVirtualRowIndexesToYIndexes(yIndexes, [0], viewMode),
        );
      }
    } else {
      const viewportEnd = scrollTop + clientHeight;
      for (const virtualRow of currentVirtualRows) {
        const rowStart = virtualRow.start;
        const rowEnd = rowStart + virtualRow.size;
        if (rowEnd <= scrollTop || rowStart >= viewportEnd) continue;
        visibleYIndexes.push(
          ...expandVirtualRowIndexesToYIndexes(
            yIndexes,
            [virtualRow.index],
            viewMode,
          ),
        );
      }
    }

    const { visible, prefetch } = planViewportRowRequests({
      visibleYIndexes,
      allYIndexes: yIndexes,
      prefetchWindow: ROW_PREFETCH_WINDOW,
      maxPrefetch: MAX_PREFETCH_QUEUE_BUDGET,
    });

    const pinnedYIndexes: number[] = [];
    if (typeof viewerCoord?.yIndex === "number") {
      pinnedYIndexes.push(viewerCoord.yIndex);
    }
    const pendingNavigation = pendingNavigationRef.current;
    if (pendingNavigation) {
      pinnedYIndexes.push(pendingNavigation.yIndex);
    }
    const pendingRestore = pendingRestoreRef.current;
    if (pendingRestore) {
      pinnedYIndexes.push(pendingRestore.anchor.yIndex);
    }
    if (typeof highlightedRow?.yIndex === "number") {
      pinnedYIndexes.push(highlightedRow.yIndex);
    }

    syncViewportRows({
      visibleYIndexes: visible,
      prefetchYIndexes: prefetch,
      pinnedYIndexes,
    });
  }, [
    grid.y_indexes,
    highlightedRow?.yIndex,
    navigationRevision,
    rowCacheVersion,
    rowVirtualizer,
    scrollElementRef,
    scrollViewportWidth,
    syncViewportRows,
    viewMode,
    viewerCoord?.yIndex,
    virtualRowRangeKey,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isMobileDrawerOpen) {
        if (
          e.key === "/" ||
          ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")
        ) {
          const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
          if (tag === "input" || tag === "textarea" || tag === "select") {
            return;
          }
          e.preventDefault();
          openGridToolsForSearch();
        }
        return;
      }

      if (e.key === "Tab" && !e.shiftKey && isNarrow && isGalleryMode) {
        const scrollElement = scrollElementRef.current;
        const activeElement =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        if (scrollElement && activeElement && scrollElement.contains(activeElement)) {
          const focusableElements = Array.from(
            scrollElement.querySelectorAll<HTMLElement>(
              GALLERY_FOCUSABLE_SELECTOR,
            ),
          ).filter(
            (element) =>
              element.tabIndex >= 0 &&
              !element.closest("[inert]") &&
              element.getClientRects().length > 0,
          );
          const activeIndex = focusableElements.indexOf(activeElement);
          const nextElement =
            activeIndex >= 0 ? focusableElements[activeIndex + 1] : undefined;
          const scrollRect = scrollElement.getBoundingClientRect();
          const nextRect = nextElement?.getBoundingClientRect();
          const nextIsFullyVisible =
            nextRect !== undefined &&
            nextRect.top >= scrollRect.top - 1 &&
            nextRect.bottom <= scrollRect.bottom + 1 &&
            nextRect.left >= scrollRect.left - 1 &&
            nextRect.right <= scrollRect.right + 1;
          // 自然 DOM 顺序下底栏位于滚动区之后；下一个控件不在完整可视区时
          // 直接交给底栏，避免屏外按钮把 Tab 依次引向后续虚拟行。
          if (!nextElement || !nextIsFullyVisible) {
            const mobileBarButton = scrollElement.parentElement?.querySelector<HTMLButtonElement>(
              '[data-testid="run-grid-mobile-view-toggle"]',
            );
            if (mobileBarButton) {
              e.preventDefault();
              mobileBarButton.focus({ preventScroll: true });
            }
          }
        }
      }

      if (document.activeElement === searchInputRef.current) {
        if (e.key === "Escape") {
          e.preventDefault();
          toggleGridTools(false);
          searchInputRef.current?.blur();
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          goToMatch(e.shiftKey ? -1 : 1);
          return;
        }
        return;
      }

      if (document.activeElement === jumpInputRef.current) {
        if (e.key === "Escape") {
          e.preventDefault();
          toggleGridTools(false);
          jumpInputRef.current?.blur();
        }
        return;
      }

      if (
        e.key === "/" ||
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")
      ) {
        const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        e.preventDefault();
        openGridToolsForSearch();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    goToMatch,
    isGalleryMode,
    isMobileDrawerOpen,
    isNarrow,
    openGridToolsForSearch,
    toggleGridTools,
  ]);

  useLayoutEffect(() => {
    const parsedSceneIndex = parseSceneIndexFromSearch(
      window.location.search,
      grid.x_columns,
    );
    if (parsedSceneIndex !== null) {
      setActiveXIndex(parsedSceneIndex);
    }
  }, [grid.x_columns, setActiveXIndex]);

  useEffect(() => {
    const handlePopState = () => {
      const parsedScene = parseSceneIndexFromSearch(
        window.location.search,
        grid.x_columns,
      );
      setActiveXIndex(parsedScene ?? 0);
      const hashLineNumber = parseLineNumberFromHash(
        window.location.hash,
        grid.y_indexes.length,
      );
      if (hashLineNumber !== null) {
        void navigateToLineRef.current(hashLineNumber, {
          source: "hash",
          highlight: true,
          syncUrl: false,
        });
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [grid.x_columns, grid.y_indexes.length, setActiveXIndex]);

  const copyRowLabel = useCallback(
    async (value: string) => {
      const ok = await copyTextToClipboard(value);
      if (ok) {
        toast.success(t("copiedPrompt"));
      } else {
        toast.error(t("copyFailed"));
      }
    },
    [t],
  );

  const copyPromptPart = useCallback(
    async (value: string, kind: PromptPartKind) => {
      const ok = await copyTextToClipboard(value);
      if (ok) {
        toast.success(
          kind === "artist" ? t("copiedArtist") : t("copiedCommonPrompt"),
        );
      } else {
        toast.error(t("copyFailed"));
      }
    },
    [t],
  );

  const handleToggleColumn = useCallback(
    (columnIndex: number) => {
      // 单列/双列画廊模式下 X 列显隐不影响当前布局，不建立无意义的恢复会话
      if (viewMode === "matrix") {
        captureScrollAnchorForLayoutChange();
      }
      toggleColumn(columnIndex);
    },
    [captureScrollAnchorForLayoutChange, toggleColumn, viewMode],
  );

  const handleShowAllColumns = useCallback(() => {
    if (viewMode === "matrix") {
      captureScrollAnchorForLayoutChange();
    }
    showAll();
  }, [captureScrollAnchorForLayoutChange, showAll, viewMode]);

  const handleHideAllColumns = useCallback(() => {
    if (viewMode === "matrix") {
      captureScrollAnchorForLayoutChange();
    }
    hideAll();
  }, [captureScrollAnchorForLayoutChange, hideAll, viewMode]);

  const handleRequireLoginFromMobileDrawer = useCallback(() => {
    closeMobileDrawer("select", { skipFocusRestore: true });
    setLoginDialogOpen(true);
  }, [closeMobileDrawer]);

  const captureSnapshot = useCallback((): ModelDetailBrowseSnapshot => {
    const scrollElement = scrollElementRef.current;
    const pendingNavigation = pendingNavigationRef.current;
    let anchor: SavedScrollAnchor | null = null;
    if (pendingNavigation) {
      anchor = {
        version: 1,
        yIndex: pendingNavigation.yIndex,
        rowOffsetRatio: pendingNavigation.rowOffsetRatio,
      };
    } else if (scrollElement) {
      anchor = buildScrollAnchor(
        scrollElement.scrollTop,
        grid.y_indexes,
        rowHeight,
        viewMode,
      );
    }
    const yIndex = pendingNavigation?.yIndex ?? anchor?.yIndex ?? null;
    const lineNumber =
      pendingNavigation?.lineNumber ??
      (yIndex !== null
        ? resolveLineNumberFromYIndex(yIndex, grid.y_indexes)
        : null);
    return {
      anchor,
      yIndex,
      lineNumber,
      activeXIndex,
      viewMode,
      widthBucket,
      scrollLeft:
        pendingNavigation?.scrollLeft ?? scrollElement?.scrollLeft ?? 0,
    };
  }, [activeXIndex, grid.y_indexes, rowHeight, viewMode, widthBucket]);

  const restoreSnapshot = useCallback(
    (
      snapshot: ModelDetailBrowseSnapshot,
      options?: {
        highlight?: boolean;
        syncUrl?: boolean;
        focusHandle?: FocusOriginHandle | null;
      },
    ) => {
      if (
        snapshot.viewMode !== viewMode &&
        (snapshot.widthBucket === undefined ||
          snapshot.widthBucket === widthBucket)
      ) {
        setViewMode(snapshot.viewMode);
      }
      if (snapshot.activeXIndex !== activeXIndex || options?.syncUrl) {
        updateSceneAndUrl(snapshot.activeXIndex, {
          syncUrl: options?.syncUrl ?? false,
        });
      }
      const restoreScrollLeft = normalizeScrollLeft(snapshot.scrollLeft);
      const targetLine =
        snapshot.lineNumber ??
        (snapshot.yIndex !== null
          ? resolveLineNumberFromYIndex(snapshot.yIndex, grid.y_indexes)
          : null);
      const didNavigate =
        targetLine !== null &&
        navigateToLine(targetLine, {
          source: "viewer",
          highlight: options?.highlight ?? false,
          syncUrl: options?.syncUrl ?? false,
          rowOffsetRatio: snapshot.anchor?.rowOffsetRatio ?? 0,
          scrollLeft: restoreScrollLeft,
        });
      if (!didNavigate && snapshot.anchor) {
        const safeAnchor: SavedScrollAnchor = {
          version: 1,
          yIndex: snapshot.anchor.yIndex,
          rowOffsetRatio: clampRowOffsetRatio(snapshot.anchor.rowOffsetRatio),
        };
        const token = restoreSessionTokenRef.current + 1;
        restoreSessionTokenRef.current = token;
        pendingNavigationRef.current = null;
        pendingRestoreRef.current = {
          anchor: safeAnchor,
          token,
          scrollLeft: restoreScrollLeft,
        };
        suppressScrollAnchorPersistRef.current = true;
        setRestoreRevision((value) => value + 1);
      }
      if (options?.focusHandle) {
        scheduleRestoreFocus(options.focusHandle);
      }
    },
    [
      activeXIndex,
      grid.y_indexes,
      navigateToLine,
      scheduleRestoreFocus,
      setViewMode,
      updateSceneAndUrl,
      viewMode,
      widthBucket,
    ],
  );

  const openCellDialog = useCallback(
    (
      cell: RowCell,
      xIndex: number,
      yIndex: number,
      xLabel: string,
      yLabel: string,
      preloadedBlurhash: string | null,
    ) => {
      const scrollElement = scrollElementRef.current;
      const yListIndex = grid.y_indexes.indexOf(yIndex);
      const capturedSnapshot = captureSnapshot();
      viewerEntrySnapshotRef.current =
        yListIndex >= 0
          ? {
              ...capturedSnapshot,
              anchor: {
                version: 1,
                yIndex,
                rowOffsetRatio: capturedSnapshot.anchor?.rowOffsetRatio ?? 0,
              },
              yIndex,
              lineNumber: yListIndex + 1,
            }
          : capturedSnapshot;
      viewerEntryScrollRef.current = {
        scrollTop: scrollElement?.scrollTop ?? 0,
        scrollLeft: scrollElement?.scrollLeft ?? 0,
        rowHeight,
      };
      cellDialogFocusOriginRef.current = captureFocus();
      viewerEntryCellRef.current = { xIndex, yIndex };
      setViewerCoord({
        xIndex,
        yIndex,
        yListIndex: yListIndex >= 0 ? yListIndex : 0,
      });
      setViewerAxis("scene");
      setSelectedCell(
        buildSelectedCellPreview(
          cell,
          xIndex,
          yIndex,
          xLabel,
          yLabel,
          preloadedBlurhash,
          promptByIdMap,
          loadedThumbKeysRef.current,
        ),
      );
      setDialogOpen(true);
    },
    [
      captureFocus,
      captureSnapshot,
      grid.y_indexes,
      promptByIdMap,
      rowHeight,
    ],
  );

  const handleCellDialogOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        setDialogOpen(true);
        return;
      }

      const entrySnapshot = viewerEntrySnapshotRef.current;
      const entryRawScroll = viewerEntryScrollRef.current;
      const focusOrigin = cellDialogFocusOriginRef.current;
      const entryCell = viewerEntryCellRef.current;
      viewerEntrySnapshotRef.current = null;
      viewerEntryScrollRef.current = null;
      cellDialogFocusOriginRef.current = null;
      viewerEntryCellRef.current = null;

      setDialogOpen(false);
      setViewerCoord(null);
      setViewerAxis("scene");

      const fallbackFocusResolver = (): HTMLElement | null => {
        if (!entryCell) return null;
        const scrollElement = scrollElementRef.current;
        if (!scrollElement) return null;
        const rowElement = scrollElement.querySelector<HTMLElement>(
          `[data-testid="run-grid-row"][data-row-index="${entryCell.yIndex}"]`,
        );
        if (!rowElement) return null;
        const exactButton = rowElement.querySelector<HTMLButtonElement>(
          `[data-testid="run-grid-preview-open-btn"][data-x-index="${entryCell.xIndex}"]`,
        );
        if (exactButton) return exactButton;
        const fallbackPreviewButton = rowElement.querySelector<HTMLButtonElement>(
          '[data-testid="run-grid-preview-open-btn"]',
        );
        if (fallbackPreviewButton) return fallbackPreviewButton;
        // 跨视图模式/旋转后原列按钮可能不在 DOM（例如画廊仅渲染当前场景），
        // 回退到该行卡片上可聚焦的 Prompt/收藏按钮，避免焦点落回 body。
        return (
          rowElement.querySelector<HTMLButtonElement>(
            '[data-testid="run-grid-gallery-prompt"]',
          ) ?? rowElement.querySelector<HTMLButtonElement>("button")
        );
      };

      if (!entrySnapshot) {
        scheduleRestoreFocus(focusOrigin, fallbackFocusResolver);
        return;
      }

      const canRestoreWithoutDrift =
        viewMode === entrySnapshot.viewMode &&
        activeXIndex === entrySnapshot.activeXIndex &&
        entryRawScroll !== null &&
        entryRawScroll.rowHeight === rowHeight;

      if (canRestoreWithoutDrift) {
        const scrollElement = scrollElementRef.current;
        if (scrollElement) {
          if (Math.abs(scrollElement.scrollTop - entryRawScroll.scrollTop) > 1) {
            scrollElement.scrollTop = entryRawScroll.scrollTop;
          }
          if (
            Math.abs(scrollElement.scrollLeft - entryRawScroll.scrollLeft) > 1
          ) {
            scrollElement.scrollLeft = entryRawScroll.scrollLeft;
          }
        }
        scheduleRestoreFocus(focusOrigin, fallbackFocusResolver);
        return;
      }

      restoreSnapshot(entrySnapshot, { highlight: false, syncUrl: false });
      scheduleRestoreFocus(focusOrigin, fallbackFocusResolver);
    },
    [activeXIndex, restoreSnapshot, rowHeight, scheduleRestoreFocus, viewMode],
  );

  const handleViewerRequestLogin = useCallback(() => {
    handleCellDialogOpenChange(false);
    cancelScheduledRestore();
    setLoginDialogOpen(true);
  }, [cancelScheduledRestore, handleCellDialogOpenChange]);

  const restoreFocus = useCallback(
    (handle: FocusOriginHandle | null, fallback?: HTMLElement | null) => {
      restoreFocusOrigin(handle, fallback ?? null);
    },
    [],
  );

  useEffect(() => {
    if (!onRegisterNavigationHandle) return;
    const handle: ModelDetailNavigationHandle = {
      captureSnapshot,
      restoreSnapshot,
      navigateToLine,
      setSceneIndex,
      captureFocus,
      restoreFocus,
    };
    onRegisterNavigationHandle(handle);
    return () => onRegisterNavigationHandle(null);
  }, [
    captureFocus,
    captureSnapshot,
    navigateToLine,
    onRegisterNavigationHandle,
    restoreFocus,
    restoreSnapshot,
    setSceneIndex,
  ]);

  const toolsPanelOpenContent = (
    <>
      <div className="flex shrink-0 items-center justify-between border-b border-border/40 px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <HugeiconsIcon
            icon={Settings02Icon}
            strokeWidth={2}
            className="size-3.5 text-muted-foreground"
          />
          {t("gridTools")}
        </span>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={() => toggleGridTools(false)}
          title={t("collapseTools")}
          aria-label={t("collapseTools")}
        >
          <HugeiconsIcon
            icon={Cancel01Icon}
            strokeWidth={2}
            className="size-3.5"
          />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-0 overflow-y-auto">
            {/* 搜索画师串 */}
            <Collapsible defaultOpen>
              <CollapsibleTrigger className="hover:bg-muted/40 flex w-full items-center justify-between border-b border-border/40 px-3 py-2 text-left text-xs font-medium transition-colors">
                <span className="flex items-center gap-1.5">
                  <HugeiconsIcon
                    icon={Search01Icon}
                    strokeWidth={2}
                    className="size-3 text-muted-foreground"
                  />
                  {t("searchPrompt")}
                </span>
                <span className="flex items-center gap-1.5">
                  <kbd className="rounded border border-border/40 bg-muted/30 px-1 py-0.5 text-[9px] font-medium text-muted-foreground/60">
                    /
                  </kbd>
                  <HugeiconsIcon
                    icon={ArrowDown01Icon}
                    strokeWidth={2}
                    className="size-3 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
                  />
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent className="border-b border-border/40 bg-amber-500/[0.03]">
                <form
                  className="p-2.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    goToMatch(1);
                  }}
                >
                  <div className="relative">
                    <HugeiconsIcon
                      icon={Search01Icon}
                      strokeWidth={2}
                      className="absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground/50 pointer-events-none"
                    />
                    <Input
                      ref={searchInputRef}
                      type="text"
                      className="h-7 w-full rounded-none border-border/50 py-0 pl-7 pr-7 text-xs shadow-none placeholder:text-muted-foreground/50 focus-visible:ring-1 focus-visible:ring-ring/30"
                      placeholder={t("searchPlaceholder")}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                    {searchQuery ? (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="absolute right-1 top-1/2 -translate-y-1/2 size-5"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setSearchQuery("");
                          setActiveMatchIndex(-1);
                        }}
                        title={t("clearSearch")}
                      >
                        <HugeiconsIcon
                          icon={Cancel01Icon}
                          strokeWidth={2}
                          className="size-3"
                        />
                      </Button>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="text-[10px] tabular-nums text-muted-foreground/70">
                      {searchQuery.trim()
                        ? searchMatches.length > 0
                          ? t("matchCount", {
                              current:
                                activeMatchIndex >= 0
                                  ? activeMatchIndex + 1
                                  : 0,
                              total: searchMatches.length,
                            })
                          : t("noResults")
                        : t("searchShortcut")}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="size-5"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => goToMatch(-1)}
                        title={t("prevMatch")}
                        aria-label={t("prevMatch")}
                        disabled={searchMatches.length === 0}
                      >
                        <HugeiconsIcon
                          icon={ArrowUp01Icon}
                          strokeWidth={2}
                          className="size-3"
                        />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="size-5"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => goToMatch(1)}
                        title={t("nextMatch")}
                        aria-label={t("nextMatch")}
                        disabled={searchMatches.length === 0}
                      >
                        <HugeiconsIcon
                          icon={ArrowDown01Icon}
                          strokeWidth={2}
                          className="size-3"
                        />
                      </Button>
                    </div>
                  </div>
                </form>
              </CollapsibleContent>
            </Collapsible>

            {/* 跳转到行 */}
            <Collapsible defaultOpen>
              <CollapsibleTrigger className="hover:bg-muted/40 flex w-full items-center justify-between border-b border-border/40 px-3 py-2 text-left text-xs font-medium transition-colors">
                <span className="flex items-center gap-1.5">
                  <HugeiconsIcon
                    icon={ArrowMoveUpRightIcon}
                    strokeWidth={2}
                    className="size-3 text-muted-foreground"
                  />
                  {t("jumpToRow")}
                </span>
                <HugeiconsIcon
                  icon={ArrowDown01Icon}
                  strokeWidth={2}
                  className="size-3 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
                />
              </CollapsibleTrigger>
              <CollapsibleContent className="border-b border-border/40">
                <form
                  className="flex items-end gap-2 p-2.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const lineNum = parseInt(jumpInputValue, 10);
                    submitJumpLine(lineNum);
                  }}
                >
                  <label className="min-w-0 flex-1">
                    <Input
                      ref={jumpInputRef}
                      type="number"
                      min={1}
                      max={grid.y_indexes.length}
                      className="h-7 w-full rounded-none border-border/50 py-0 pl-2 pr-2 text-xs shadow-none placeholder:text-muted-foreground/50 focus-visible:ring-1 focus-visible:ring-ring/30 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                      placeholder={t("rowPlaceholder")}
                      value={jumpInputValue}
                      onChange={(e) => setJumpInputValue(e.target.value)}
                    />
                  </label>
                  <Button type="submit" size="xs" variant="outline">
                    <HugeiconsIcon
                      icon={ArrowMoveUpRightIcon}
                      strokeWidth={2}
                      data-icon="inline-start"
                    />
                    {t("jumpButton")}
                  </Button>
                </form>
              </CollapsibleContent>
            </Collapsible>

            {/* 收藏的画师串 */}
            <GridFavoritesPanel
              isAuthenticated={!!user}
              rows={favoritePanelRows}
              onRequireLogin={() => setLoginDialogOpen(true)}
              onJumpToLine={handleJumpToFavorite}
            />

            {/* 列显示 */}
            <Collapsible>
              <CollapsibleTrigger className="hover:bg-muted/40 flex w-full items-center justify-between border-b border-border/40 px-3 py-2 text-left text-xs font-medium transition-colors">
                <span className="flex items-center gap-1.5">
                  <HugeiconsIcon
                    icon={LayoutThreeColumnIcon}
                    strokeWidth={2}
                    className="size-3 text-muted-foreground"
                  />
                  {t("columnVisibility")}
                </span>
                <HugeiconsIcon
                  icon={ArrowDown01Icon}
                  strokeWidth={2}
                  className="size-3 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
                />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="p-2.5">
                  <div className="mb-2 flex gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={handleShowAllColumns}
                    >
                      {t("selectAll")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={handleHideAllColumns}
                    >
                      {t("selectNone")}
                    </Button>
                  </div>
                  <div className="flex max-h-48 flex-col gap-1 overflow-auto">
                    {allXColumns.map((col) => {
                      const originalIndex = col.originalIndex;
                      const colType =
                        grid.x_columns[originalIndex]?.type ?? null;
                      const isHidden = hiddenColumns.has(originalIndex);
                      return (
                        <label
                          key={originalIndex}
                          className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-muted/30"
                        >
                          <Checkbox
                            checked={!isHidden}
                            onCheckedChange={() =>
                              handleToggleColumn(originalIndex)
                            }
                          />
                          <span className="min-w-0 flex-1 truncate text-xs">
                            {col.label}
                          </span>
                          {colType ? (
                            <span className="shrink-0 text-[10px] text-muted-foreground/60">
                              {colType}
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </CollapsibleContent>
            </Collapsible>
      </div>
    </>
  );

  const toolsPanel = (
    <div
      ref={toolsPanelRef}
      className={cn(
        "flex flex-col border-l border-border/40 bg-background/95 backdrop-blur-sm transition-all duration-300 ease-in-out overflow-hidden",
        toolsOpen ? "w-96" : "w-10",
      )}
    >
      {!toolsOpen ? (
        <button
          type="button"
          onClick={() => toggleGridTools(true)}
          className="hover:bg-muted/50 group relative flex flex-1 flex-col items-center justify-center gap-1 py-3 transition-colors"
          title={t("openTools")}
          aria-label={t("openTools")}
        >
          <span
            aria-hidden="true"
            className="absolute left-0 top-1/2 h-8 w-0.5 -translate-y-1/2 rounded-full bg-primary/0 transition-colors group-hover:bg-primary/60"
          />
          <HugeiconsIcon
            icon={Settings02Icon}
            strokeWidth={2}
            className="size-4"
          />
          <span
            className="text-[10px] font-medium leading-tight"
            style={{ writingMode: "vertical-rl" }}
          >
            {t("toolsLabel")}
          </span>
          {searchQuery.trim() ? (
            <span
              aria-hidden="true"
              title={t("searchActiveLabel")}
              className="absolute top-1.5 right-1 flex min-w-4 h-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-semibold leading-none text-white"
            >
              {searchMatches.length > 99 ? "99+" : searchMatches.length}
            </span>
          ) : null}
        </button>
      ) : (
        toolsPanelOpenContent
      )}
    </div>
  );

  const activeXColumn = allXColumns[activeXIndex] ?? null;
  const activeXLabel =
    activeXColumn?.label ?? t("columnLabel", { index: activeXIndex + 1 });
  const highlightedLineNumber =
    highlightedRow?.ready === true
      ? resolveLineNumberFromYIndex(highlightedRow.yIndex, grid.y_indexes)
      : null;
  const cellForDialog = dialogOpen ? viewerDerived.cell : selectedCell;

  return (
    <div
      ref={gridContainerRef}
      className="relative flex h-full min-h-0 min-w-0 max-w-full flex-row overflow-hidden rounded-none border-0 md:rounded-sm md:border md:border-border/40"
      data-testid="run-grid"
      data-row-count={grid.y_indexes.length}
      data-row-height={rowHeight}
      data-view-mode={viewMode}
      data-width-bucket={widthBucket}
      data-active-x-index={activeXIndex}
      data-image-size={matrixImageSize}
      data-scene-epoch={sceneEpoch}
      data-prefetch-window={ROW_PREFETCH_WINDOW}
      data-rows-per-virtual-row={isGalleryMode ? 2 : 1}
      data-virtual-row-count={virtualRowCount}
    >
      <div
        className="flex min-h-0 min-w-0 max-w-full flex-1 flex-col overflow-hidden"
        inert={isMobileDrawerOpen || undefined}
      >
        <div className="sr-only" role="status" aria-live="polite">
          {highlightedLineNumber !== null
            ? t("targetRowHighlighted", { line: highlightedLineNumber })
            : null}
        </div>
        {isDevEnv && !isNarrow ? (
          <div
            className="text-muted-foreground min-w-0 border-b bg-muted/30 px-3 py-1 text-[10px] break-words"
            data-testid="run-grid-dev-debug"
          >
            {`dev: rendered rows ${virtualRows.length}, img cap target < ${DEV_IMAGE_DOM_CAP_NOTE}`}
          </div>
        ) : null}

        {!isNarrow ? (
        <div className="min-w-0 max-w-full shrink-0 border-b border-border/50 bg-background/95 px-2 py-1.5">
          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label={t("viewModeLabel")}
              className="flex min-w-0 items-center gap-1"
            >
              <button
                type="button"
                data-testid="run-grid-view-single"
                aria-pressed={viewMode === "single"}
                onClick={() => handleSelectViewMode("single")}
                className={cn(
                  TOOLBAR_TOGGLE_BUTTON_CLASS,
                  viewMode === "single"
                    ? TOOLBAR_BUTTON_ACTIVE_CLASS
                    : TOOLBAR_BUTTON_INACTIVE_CLASS,
                )}
              >
                {t("singleColumnView")}
              </button>
              <button
                type="button"
                data-testid="run-grid-view-matrix"
                aria-pressed={viewMode === "matrix"}
                onClick={() => handleSelectViewMode("matrix")}
                className={cn(
                  TOOLBAR_TOGGLE_BUTTON_CLASS,
                  viewMode === "matrix"
                    ? TOOLBAR_BUTTON_ACTIVE_CLASS
                    : TOOLBAR_BUTTON_INACTIVE_CLASS,
                )}
              >
                {t("matrixView")}
              </button>
            </div>
          </div>

          {viewMode === "single" && allXColumns.length > 0 ? (
            <div className="flex min-w-0 max-w-full items-center gap-1.5 pt-1.5">
              <button
                type="button"
                data-testid="run-grid-scene-prev"
                aria-label={t("prevScene")}
                title={t("prevScene")}
                disabled={activeXIndex <= 0}
                onClick={() => handleSelectScene(activeXIndex - 1)}
                className={TOOLBAR_ICON_BUTTON_CLASS}
              >
                <HugeiconsIcon
                  icon={ArrowLeft01Icon}
                  strokeWidth={2}
                  className="size-4"
                  aria-hidden="true"
                />
              </button>
              <div
                role="group"
                aria-label={t("sceneSelectorLabel")}
                className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto"
              >
                {allXColumns.map((col) => (
                  <button
                    key={col.key}
                    type="button"
                    data-testid="run-grid-scene-option"
                    data-x-index={col.originalIndex}
                    aria-pressed={col.originalIndex === activeXIndex}
                    onClick={() => handleSelectScene(col.originalIndex)}
                    className={cn(
                      "min-h-[44px] min-w-[44px] shrink-0 whitespace-nowrap rounded-sm border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                      col.originalIndex === activeXIndex
                        ? TOOLBAR_BUTTON_ACTIVE_CLASS
                        : TOOLBAR_BUTTON_INACTIVE_CLASS,
                    )}
                  >
                    {col.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="run-grid-scene-next"
                aria-label={t("nextScene")}
                title={t("nextScene")}
                disabled={activeXIndex >= allXColumns.length - 1}
                onClick={() => handleSelectScene(activeXIndex + 1)}
                className={TOOLBAR_ICON_BUTTON_CLASS}
              >
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  strokeWidth={2}
                  className="size-4"
                  aria-hidden="true"
                />
              </button>
            </div>
          ) : null}

          {viewMode === "matrix" ? (
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 pt-1.5">
              <div
                role="group"
                aria-label={t("imageSizeLabel")}
                data-testid="run-grid-image-size-controls"
                className="flex min-w-0 items-center gap-1"
              >
                {(["sm", "md", "lg"] as const).map((size) => {
                  const label =
                    size === "sm"
                      ? t("imageSizeSmall")
                      : size === "md"
                        ? t("imageSizeMedium")
                        : t("imageSizeLarge");
                  const ariaLabel =
                    size === "sm"
                      ? t("imageSizeSmallAria")
                      : size === "md"
                        ? t("imageSizeMediumAria")
                        : t("imageSizeLargeAria");
                  const pressed = matrixImageSize === size;
                  return (
                    <button
                      key={size}
                      type="button"
                      data-testid={`run-grid-image-size-${size}`}
                      aria-pressed={pressed}
                      aria-label={ariaLabel}
                      title={ariaLabel}
                      onClick={() => handleSelectMatrixImageSize(size)}
                      className={cn(
                        "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                        pressed
                          ? TOOLBAR_BUTTON_ACTIVE_CLASS
                          : TOOLBAR_BUTTON_INACTIVE_CLASS,
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
        ) : (
          <div
            className="flex min-h-10 min-w-0 max-w-full shrink-0 items-center gap-1 border-b border-border/50 bg-background/95 px-1.5 py-1"
            data-testid="run-grid-mobile-toolbar"
          >
            {viewMode === "gallery" && allXColumns.length > 0 ? (
              <>
                <button
                  type="button"
                  data-testid="run-grid-scene-prev"
                  aria-label={t("prevScene")}
                  title={t("prevScene")}
                  disabled={activeXIndex <= 0}
                  onClick={() => handleSelectScene(activeXIndex - 1)}
                  className="inline-flex h-8 min-h-8 w-8 min-w-8 shrink-0 items-center justify-center rounded-sm border border-border/50 bg-background text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-40"
                >
                  <HugeiconsIcon
                    icon={ArrowLeft01Icon}
                    strokeWidth={2}
                    className="size-4"
                    aria-hidden="true"
                  />
                </button>
                <div
                  role="group"
                  aria-label={t("sceneSelectorLabel")}
                  className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
                >
                  {allXColumns.map((col) => (
                    <button
                      key={col.key}
                      type="button"
                      data-testid="run-grid-scene-option"
                      data-x-index={col.originalIndex}
                      aria-pressed={col.originalIndex === activeXIndex}
                      onClick={() => handleSelectScene(col.originalIndex)}
                      className={cn(
                        "inline-flex h-8 min-h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-sm border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                        col.originalIndex === activeXIndex
                          ? TOOLBAR_BUTTON_ACTIVE_CLASS
                          : TOOLBAR_BUTTON_INACTIVE_CLASS,
                      )}
                    >
                      {col.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid="run-grid-scene-next"
                  aria-label={t("nextScene")}
                  title={t("nextScene")}
                  disabled={activeXIndex >= allXColumns.length - 1}
                  onClick={() => handleSelectScene(activeXIndex + 1)}
                  className="inline-flex h-8 min-h-8 w-8 min-w-8 shrink-0 items-center justify-center rounded-sm border border-border/50 bg-background text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-40"
                >
                  <HugeiconsIcon
                    icon={ArrowRight01Icon}
                    strokeWidth={2}
                    className="size-4"
                    aria-hidden="true"
                  />
                </button>
              </>
            ) : null}

            {viewMode === "matrix" ? (
              <>
                <div
                  role="group"
                  aria-label={t("imageSizeLabel")}
                  data-testid="run-grid-image-size-controls"
                  className="flex min-w-0 shrink-0 items-center gap-1"
                >
                  {(["sm", "md", "lg"] as const).map((size) => {
                    const label =
                      size === "sm"
                        ? t("compactSizeSmall")
                        : size === "md"
                          ? t("compactSizeMedium")
                          : t("compactSizeLarge");
                    const ariaLabel =
                      size === "sm"
                        ? t("imageSizeSmallAria")
                        : size === "md"
                          ? t("imageSizeMediumAria")
                          : t("imageSizeLargeAria");
                    const pressed = matrixImageSize === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        data-testid={`run-grid-image-size-${size}`}
                        aria-pressed={pressed}
                        aria-label={ariaLabel}
                        title={ariaLabel}
                        onClick={() => handleSelectMatrixImageSize(size)}
                        className={cn(
                          "inline-flex h-8 min-h-8 min-w-8 items-center justify-center rounded-sm border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                          pressed
                            ? TOOLBAR_BUTTON_ACTIVE_CLASS
                            : TOOLBAR_BUTTON_INACTIVE_CLASS,
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <span
                  data-testid="run-grid-compact-matrix-hint"
                  className="ml-auto min-w-0 truncate text-[10px] text-muted-foreground"
                >
                  {t("compactMatrixHint", {
                    count: visibleXColumns.length,
                  })}
                </span>
              </>
            ) : null}
          </div>
        )}

        <div
          ref={scrollElementRef}
          tabIndex={-1}
          className={cn(
            "relative min-h-0 min-w-0 max-w-full flex-1",
            viewMode === "single" || isGalleryMode
              ? "overflow-x-hidden overflow-y-auto"
              : "overflow-auto",
          )}
          data-testid="run-grid-scroll"
        >
          {viewMode === "single" ? (
            <div
              className="relative w-full min-w-0"
              style={{ height: scrollContentHeight }}
            >
              {virtualRows.map((virtualRow) => {
                const yIndex =
                  grid.y_indexes[virtualRow.index] ?? virtualRow.index;
                const cachedRow = rowCacheRef.current.get(yIndex);
                const preloadedYLabel = grid.y_labels?.[virtualRow.index] ?? "";
                const promptParts = yPromptPartsByIndex.get(yIndex);
                const yLabel =
                  cachedRow && cachedRow.status === "ready"
                    ? (cachedRow.yValue ?? preloadedYLabel)
                    : preloadedYLabel;
                const styleKey = styleKeyByYIndex?.get(yIndex) ?? null;
                const isRowHighlighted = highlightedRow?.yIndex === yIndex;
                const isOverscanRow = !isVirtualRowInViewport(virtualRow);
                if (isOverscanRow && virtualRow.end <= viewportScrollOffset) {
                  return null;
                }
                const favoriteLabel = buildFavoriteLabelSnapshot({
                  artistPrompt: promptParts?.artist,
                  commonPrompt: promptParts?.commonPrompt,
                  legacyPrompt: yLabel,
                });
                return (
                  <div
                    key={virtualRow.key}
                    className={cn(
                      "absolute left-0 top-0 w-full min-w-0 max-w-full",
                      isRowHighlighted
                        ? highlightedRow?.ready
                          ? "ring-2 ring-inset ring-primary bg-primary/10 transition-colors duration-300"
                          : "ring-1 ring-inset ring-primary/50 bg-primary/5"
                        : undefined,
                    )}
                    tabIndex={-1}
                    inert={isOverscanRow || undefined}
                    data-testid="run-grid-row"
                    data-row-index={yIndex}
                    data-highlighted={isRowHighlighted ? "true" : undefined}
                    data-highlight-state={
                      isRowHighlighted
                        ? highlightedRow?.ready
                          ? "ready"
                          : "pending"
                        : undefined
                    }
                    style={{
                      height: virtualRow.size,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    {activeXColumn ? (
                      <SingleColumnArtistCard
                        virtualRowIndex={virtualRow.index}
                        activeXIndex={activeXIndex}
                        activeXLabel={activeXLabel}
                        yIndex={yIndex}
                        yLabel={yLabel}
                        preloadedYLabel={preloadedYLabel}
                        cachedRow={cachedRow}
                        promptParts={promptParts}
                        previewHeight={previewHeight}
                        promptHeight={singlePromptHeight}
                        blurhashMap={blurhashMap}
                        isAuthenticated={!!user}
                        currentUserId={user?.id ?? null}
                        grant={viewAccess?.grant ?? null}
                        isInProgress={evaluationStatus === "in_progress"}
                        onRefreshViewAccess={onRefreshViewAccess}
                        onRequireLogin={() => setLoginDialogOpen(true)}
                        onOpenCellDialog={openCellDialog}
                        onThumbLoad={markThumbAsLoaded}
                        globallyLoadedKeys={loadedThumbKeysRef.current}
                        sceneEpoch={sceneEpoch}
                        releaseId={currentView?.release_id ?? null}
                        onRetryRow={retryRow}
                        isRowRetrying={isRowRetrying(yIndex)}
                        onCopyRowLabel={copyRowLabel}
                        onCopyPromptPart={copyPromptPart}
                        highlightTerm={searchQuery.trim() || undefined}
                        favoriteStar={
                          styleKey
                            ? {
                                isFavorite: favoriteKeys.has(styleKey),
                                onToggle: () =>
                                  handleToggleFavorite(styleKey, favoriteLabel),
                              }
                            : null
                        }
                        isPromptExpanded={expandedPromptRows.has(yIndex)}
                        onTogglePromptExpanded={() =>
                          handleTogglePromptExpanded(yIndex)
                        }
                      />
                    ) : (
                      <div
                        className="h-full w-full min-w-0 max-w-full"
                        data-testid="run-grid-single-empty"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ) : isGalleryMode ? (
            <div
              className="relative w-full min-w-0"
              style={{ height: scrollContentHeight }}
            >
              {virtualRows.map((virtualRow) => {
                const pairIndex = virtualRow.index;
                const listIndexes = getListIndexesForVirtualRow(
                  pairIndex,
                  grid.y_indexes.length,
                  viewMode,
                );
                const isOverscanRow = !isVirtualRowInViewport(virtualRow);
                if (isOverscanRow && virtualRow.end <= viewportScrollOffset) {
                  return null;
                }
                return (
                  <div
                    key={virtualRow.key}
                    className="absolute left-0 top-0 w-full min-w-0 max-w-full"
                    inert={isOverscanRow || undefined}
                    data-testid="run-grid-gallery-row"
                    data-pair-index={pairIndex}
                    style={{
                      height: virtualRow.size,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <div className="grid h-full w-full min-w-0 grid-cols-2 gap-1 px-1 py-0.5">
                      {listIndexes.map((listIndex) => {
                        const yIndex =
                          grid.y_indexes[listIndex] ?? listIndex;
                        const cachedRow = rowCacheRef.current.get(yIndex);
                        const preloadedYLabel =
                          grid.y_labels?.[listIndex] ?? "";
                        const promptParts =
                          yPromptPartsByIndex.get(yIndex);
                        const yLabel =
                          cachedRow && cachedRow.status === "ready"
                            ? (cachedRow.yValue ?? preloadedYLabel)
                            : preloadedYLabel;
                        const styleKey =
                          styleKeyByYIndex?.get(yIndex) ?? null;
                        const isRowHighlighted =
                          highlightedRow?.yIndex === yIndex;
                        const favoriteLabel = buildFavoriteLabelSnapshot({
                          artistPrompt: promptParts?.artist,
                          commonPrompt: promptParts?.commonPrompt,
                          legacyPrompt: yLabel,
                        });
                        return (
                          <div
                            key={`${virtualRow.key}-${listIndex}`}
                            className="relative min-h-0 min-w-0"
                            tabIndex={-1}
                            data-testid="run-grid-row"
                            data-row-index={yIndex}
                            data-line-number={listIndex + 1}
                            data-highlighted={
                              isRowHighlighted ? "true" : undefined
                            }
                            data-highlight-state={
                              isRowHighlighted
                                ? highlightedRow?.ready
                                  ? "ready"
                                  : "pending"
                                : undefined
                            }
                          >
                            {activeXColumn ? (
                              <MobileGalleryCard
                                listIndex={listIndex}
                                yIndex={yIndex}
                                activeXIndex={activeXIndex}
                                activeXLabel={activeXLabel}
                                yLabel={yLabel}
                                preloadedYLabel={preloadedYLabel}
                                cachedRow={cachedRow}
                                promptParts={promptParts}
                                previewHeight={previewHeight}
                                blurhashMap={blurhashMap}
                                isAuthenticated={!!user}
                                currentUserId={user?.id ?? null}
                                grant={viewAccess?.grant ?? null}
                                isInProgress={
                                  evaluationStatus === "in_progress"
                                }
                                onRefreshViewAccess={onRefreshViewAccess}
                                onRequireLogin={() =>
                                  setLoginDialogOpen(true)
                                }
                                onOpenCellDialog={openCellDialog}
                                onThumbLoad={markThumbAsLoaded}
                                globallyLoadedKeys={
                                  loadedThumbKeysRef.current
                                }
                                sceneEpoch={sceneEpoch}
                                releaseId={currentView?.release_id ?? null}
                                onRetryRow={retryRow}
                                isRowRetrying={isRowRetrying(yIndex)}
                                onOpenFullPrompt={() =>
                                  handleOpenFullPrompt({
                                    listIndex,
                                    yIndex,
                                    cachedRow,
                                    preloadedYLabel,
                                    yLabel,
                                    promptParts,
                                  })
                                }
                                onCopyPromptPart={copyPromptPart}
                                onCopyRowLabel={copyRowLabel}
                                favoriteStar={
                                  styleKey
                                    ? {
                                        isFavorite:
                                          favoriteKeys.has(styleKey),
                                        onToggle: () =>
                                          handleToggleFavorite(
                                            styleKey,
                                            favoriteLabel,
                                          ),
                                      }
                                    : null
                                }
                                isHighlighted={isRowHighlighted}
                                highlightReady={highlightedRow?.ready === true}
                              />
                            ) : (
                              <div
                                className="h-full w-full min-w-0 max-w-full"
                                data-testid="run-grid-single-empty"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : isCompactMatrix ? (
            <div className="relative" style={{ minWidth: gridMinWidth }}>
              <div
                className="bg-background/95 supports-backdrop-filter:bg-background/80 sticky top-0 z-30 border-b border-border/40 backdrop-blur"
                data-testid="run-grid-compact-scene-header"
              >
                <div className="grid" style={{ gridTemplateColumns }}>
                  {visibleXColumns.map((col) => (
                    <div
                      key={col.key}
                      className="flex h-[26px] min-w-0 items-center border-r border-border/40 px-1.5"
                      data-testid="run-grid-scene-header-cell"
                    >
                      <p className="text-muted-foreground truncate text-[10px] font-medium">
                        {col.label}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="relative"
                style={{ height: scrollContentHeight }}
              >
                {virtualRows.map((virtualRow) => {
                  const listIndex = virtualRow.index;
                  const yIndex =
                    grid.y_indexes[listIndex] ?? listIndex;
                  const cachedRow = rowCacheRef.current.get(yIndex);
                  const preloadedYLabel =
                    grid.y_labels?.[listIndex] ?? "";
                  const promptParts = yPromptPartsByIndex.get(yIndex);
                  const yLabel =
                    cachedRow && cachedRow.status === "ready"
                      ? (cachedRow.yValue ?? preloadedYLabel)
                      : preloadedYLabel;
                  const styleKey = styleKeyByYIndex?.get(yIndex) ?? null;
                  const isRowHighlighted =
                    highlightedRow?.yIndex === yIndex;
                  const isOverscanRow = !isVirtualRowInViewport(virtualRow);
                  if (isOverscanRow && virtualRow.end <= viewportScrollOffset) {
                    return null;
                  }
                  const favoriteLabel = buildFavoriteLabelSnapshot({
                    artistPrompt: promptParts?.artist,
                    commonPrompt: promptParts?.commonPrompt,
                    legacyPrompt: yLabel,
                  });
                  return (
                    <div
                      key={virtualRow.key}
                      className={cn(
                        "absolute left-0 top-0 w-full border-b border-border/40",
                        isRowHighlighted
                          ? highlightedRow?.ready
                            ? "ring-2 ring-inset ring-primary bg-primary/10 transition-colors duration-300"
                            : "ring-1 ring-inset ring-primary/50 bg-primary/5"
                          : undefined,
                      )}
                      tabIndex={-1}
                      inert={isOverscanRow || undefined}
                      data-testid="run-grid-row"
                      data-row-index={yIndex}
                      data-line-number={listIndex + 1}
                      data-highlighted={isRowHighlighted ? "true" : undefined}
                      data-highlight-state={
                        isRowHighlighted
                          ? highlightedRow?.ready
                            ? "ready"
                            : "pending"
                          : undefined
                      }
                      style={{
                        height: virtualRow.size,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                    >
                      <div className="flex h-full min-w-0 flex-col">
                        <VirtualGridRowLabel
                          cachedRow={cachedRow}
                          preloadedYLabel={preloadedYLabel}
                          promptParts={promptParts}
                          yLabel={yLabel}
                          virtualRowIndex={listIndex}
                          onCopyRowLabel={copyRowLabel}
                          onCopyPromptPart={copyPromptPart}
                          highlightTerm={searchQuery.trim() || undefined}
                          favoriteStar={
                            styleKey
                              ? {
                                  isFavorite: favoriteKeys.has(styleKey),
                                  onToggle: () =>
                                    handleToggleFavorite(
                                      styleKey,
                                      favoriteLabel,
                                    ),
                                }
                              : null
                          }
                          compact
                          compactHeaderWidth={scrollViewportWidth}
                          onViewFullPrompt={() =>
                            handleOpenFullPrompt({
                              listIndex,
                              yIndex,
                              cachedRow,
                              preloadedYLabel,
                              yLabel,
                              promptParts,
                            })
                          }
                        />
                        <div
                          className="grid min-h-0 min-w-0 flex-1"
                          style={{ gridTemplateColumns }}
                        >
                          {visibleXColumns.map((col) => {
                            const xLabel = col.label;
                            const xKey = col.key;
                            const xIndex = col.originalIndex;
                            const rowEntry = rowCacheRef.current.get(yIndex);
                            return (
                              <div
                                key={`${xKey}-${yIndex}`}
                                className="min-w-0 p-0.5"
                              >
                                <VirtualGridPreviewCell
                                  variant="compact"
                                  xKey={xKey}
                                  xIndex={xIndex}
                                  xLabel={xLabel}
                                  yIndex={yIndex}
                                  yLabel={yLabel}
                                  rowEntry={rowEntry}
                                  blurhashMap={blurhashMap}
                                  previewHeight={previewHeight}
                                  isAuthenticated={!!user}
                                  currentUserId={user?.id ?? null}
                                  grant={viewAccess?.grant ?? null}
                                  isInProgress={
                                    evaluationStatus === "in_progress"
                                  }
                                  onRefreshViewAccess={onRefreshViewAccess}
                                  onRequireLogin={() =>
                                    setLoginDialogOpen(true)
                                  }
                                  onOpenCellDialog={openCellDialog}
                                  onThumbLoad={markThumbAsLoaded}
                                  globallyLoadedKeys={
                                    loadedThumbKeysRef.current
                                  }
                                  lineNumber={listIndex + 1}
                                  sceneEpoch={sceneEpoch}
                                  releaseId={currentView?.release_id ?? null}
                                  onRetryRow={retryRow}
                                  isRowRetrying={isRowRetrying(yIndex)}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="relative" style={{ minWidth: gridMinWidth }}>
              <div className="bg-background/95 sticky top-0 z-30 border-b backdrop-blur supports-backdrop-filter:bg-background/80">
                <div className="grid" style={{ gridTemplateColumns }}>
                  <div
                    className="bg-background/95 sticky left-0 z-40 flex flex-col gap-1.5 border-r border-border/40 px-3 py-2 backdrop-blur supports-backdrop-filter:bg-background/80"
                    data-testid="run-grid-corner"
                  >
                    <span className="text-muted-foreground min-w-0 text-[10px] font-semibold">
                      {t("artistColumnHeader")}
                    </span>
                  </div>
                  {visibleXColumns.map((col) => (
                    <div
                      key={col.key}
                      className="border-r border-border/40 bg-muted/10 px-3 py-2 flex items-start"
                    >
                      <p className="text-muted-foreground text-[10px] font-medium leading-relaxed tracking-wide wrap-break-word max-w-full">
                        {col.label}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="relative"
                style={{ height: scrollContentHeight }}
              >
                {virtualRows.map((virtualRow) => {
                  const yIndex =
                    grid.y_indexes[virtualRow.index] ?? virtualRow.index;
                  const cachedRow = rowCacheRef.current.get(yIndex);
                  const preloadedYLabel =
                    grid.y_labels?.[virtualRow.index] ?? "";
                  const promptParts = yPromptPartsByIndex.get(yIndex);
                  const yLabel =
                    cachedRow && cachedRow.status === "ready"
                      ? (cachedRow.yValue ?? preloadedYLabel)
                      : preloadedYLabel;
                  const styleKey = styleKeyByYIndex?.get(yIndex) ?? null;
                  const isRowHighlighted = highlightedRow?.yIndex === yIndex;
                  const isOverscanRow = !isVirtualRowInViewport(virtualRow);
                  if (isOverscanRow && virtualRow.end <= viewportScrollOffset) {
                    return null;
                  }
                  const favoriteLabel = buildFavoriteLabelSnapshot({
                    artistPrompt: promptParts?.artist,
                    commonPrompt: promptParts?.commonPrompt,
                    legacyPrompt: yLabel,
                  });
                  return (
                    <div
                      key={virtualRow.key}
                      className={cn(
                        "absolute left-0 top-0 w-full border-b border-border/40",
                        isRowHighlighted
                          ? highlightedRow?.ready
                            ? "ring-2 ring-inset ring-primary bg-primary/10 transition-colors duration-300"
                            : "ring-1 ring-inset ring-primary/50 bg-primary/5"
                          : undefined,
                      )}
                      tabIndex={-1}
                      inert={isOverscanRow || undefined}
                      data-testid="run-grid-row"
                      data-row-index={yIndex}
                      data-highlighted={isRowHighlighted ? "true" : undefined}
                      data-highlight-state={
                        isRowHighlighted
                          ? highlightedRow?.ready
                            ? "ready"
                            : "pending"
                          : undefined
                      }
                      style={{
                        height: virtualRow.size,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                    >
                      <div
                        className="grid h-full"
                        style={{ gridTemplateColumns }}
                      >
                        <VirtualGridRowLabel
                          cachedRow={cachedRow}
                          preloadedYLabel={preloadedYLabel}
                          promptParts={promptParts}
                          yLabel={yLabel}
                          virtualRowIndex={virtualRow.index}
                          onCopyRowLabel={copyRowLabel}
                          onCopyPromptPart={copyPromptPart}
                          highlightTerm={searchQuery.trim() || undefined}
                          favoriteStar={
                            styleKey
                              ? {
                                  isFavorite: favoriteKeys.has(styleKey),
                                  onToggle: () =>
                                    handleToggleFavorite(
                                      styleKey,
                                      favoriteLabel,
                                    ),
                                }
                              : null
                          }
                          compact={isCompactMatrix}
                          onViewFullPrompt={() =>
                            handleOpenFullPrompt({
                              listIndex: virtualRow.index,
                              yIndex,
                              cachedRow,
                              preloadedYLabel,
                              yLabel,
                              promptParts,
                            })
                          }
                        />

                        {visibleXColumns.map((col) => {
                          const xLabel = col.label;
                          const xKey = col.key;
                          const xIndex = col.originalIndex;
                          const rowEntry = rowCacheRef.current.get(yIndex);

                          return (
                            <VirtualGridPreviewCell
                              key={`${xKey}-${yIndex}`}
                              xKey={xKey}
                              xIndex={xIndex}
                              xLabel={xLabel}
                              yIndex={yIndex}
                              yLabel={yLabel}
                              rowEntry={rowEntry}
                              blurhashMap={blurhashMap}
                              previewHeight={previewHeight}
                              isAuthenticated={!!user}
                              currentUserId={user?.id ?? null}
                              grant={viewAccess?.grant ?? null}
                              isInProgress={evaluationStatus === "in_progress"}
                              onRefreshViewAccess={onRefreshViewAccess}
                              onRequireLogin={() => setLoginDialogOpen(true)}
                              onOpenCellDialog={openCellDialog}
                              onThumbLoad={markThumbAsLoaded}
                              globallyLoadedKeys={loadedThumbKeysRef.current}
                              lineNumber={virtualRow.index + 1}
                              sceneEpoch={sceneEpoch}
                              releaseId={currentView?.release_id ?? null}
                              onRetryRow={retryRow}
                              isRowRetrying={isRowRetrying(yIndex)}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {isNarrow ? (
          <MobileToolsBar
            activePanel={mobileDrawerPanel}
            viewMode={viewMode}
            onToggleViewMode={() =>
              handleSelectViewMode(
                viewMode === "gallery" ? "matrix" : "gallery",
              )
            }
            searchMatchCount={searchMatches.length}
            hasSearchQuery={searchQuery.trim().length > 0}
            favoritesCount={favoritePanelRows.length}
            isAuthenticated={!!user}
            onOpenPanel={handleOpenMobilePanel}
            getTriggerRef={getMobileTriggerRef}
          />
        ) : null}

        <VirtualGridCellDialog
          open={dialogOpen}
          onOpenChange={handleCellDialogOpenChange}
          cell={cellForDialog}
          mediaState={viewerDerived.mediaState}
          blurhash={viewerDerived.blurhash}
          currentUserId={user?.id ?? null}
          grant={viewAccess?.grant ?? null}
          onRefreshViewAccess={onRefreshViewAccess}
          onRequestLogin={handleViewerRequestLogin}
          axis={viewerAxis}
          onAxisChange={handleViewerAxisChange}
          sceneLabel={viewerDerived.sceneLabel}
          sceneIndex={viewerCoord?.xIndex ?? 0}
          sceneCount={allXColumns.length}
          canPrevScene={Boolean(viewerCoord && viewerCoord.xIndex > 0)}
          canNextScene={Boolean(
            viewerCoord && viewerCoord.xIndex < allXColumns.length - 1,
          )}
          onPrevScene={() => handleViewerStepScene(-1)}
          onNextScene={() => handleViewerStepScene(1)}
          artistLabel={viewerDerived.artistLabel}
          artistLineNumber={(viewerCoord?.yListIndex ?? 0) + 1}
          artistCount={grid.y_indexes.length}
          canPrevArtist={Boolean(viewerCoord && viewerCoord.yListIndex > 0)}
          canNextArtist={Boolean(
            viewerCoord && viewerCoord.yListIndex < grid.y_indexes.length - 1,
          )}
          onPrevArtist={() => handleViewerStepArtist(-1)}
          onNextArtist={() => handleViewerStepArtist(1)}
          promptParts={
            viewerCoord
              ? (yPromptPartsByIndex.get(viewerCoord.yIndex) ?? null)
              : null
          }
        />

        <ArtistPromptDialog
          open={fullPromptTarget !== null}
          onOpenChange={(open) => {
            if (!open) {
              setFullPromptTarget(null);
            }
          }}
          target={fullPromptTarget}
          isFavorite={Boolean(
            fullPromptTarget?.styleKey &&
              favoriteKeys.has(fullPromptTarget.styleKey),
          )}
          onToggleFavorite={handleToggleFavoriteFromDialog}
          onCopyRowLabel={copyRowLabel}
          onCopyPromptPart={copyPromptPart}
        />

        <AuthLoginDialog
          open={loginDialogOpen}
          onOpenChange={setLoginDialogOpen}
        />
      </div>
      {!isNarrow ? toolsPanel : null}
      {isNarrow && mobileDrawerPanel !== null ? (
        <MobileToolsDrawer
          activePanel={mobileDrawerPanel}
          onSelectPanel={handleSelectMobilePanel}
          onClose={(reason) => closeMobileDrawer(reason)}
          allXColumns={allXColumns}
          activeXIndex={activeXIndex}
          onSelectScene={(sceneIndex) =>
            handleSelectScene(sceneIndex, { closeDrawer: true })
          }
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          searchMatches={searchMatches}
          activeMatchIndex={activeMatchIndex}
          onStepMatch={goToMatch}
          onSelectSearchResult={handleSelectSearchResult}
          searchInputRef={searchInputRef}
          totalRows={grid.y_indexes.length}
          jumpInputValue={jumpInputValue}
          onJumpInputChange={setJumpInputValue}
          onSubmitJumpLine={(lineNumber) =>
            submitJumpLine(lineNumber, { closeMobileDrawer: true })
          }
          jumpInputRef={jumpInputRef}
          isAuthenticated={!!user}
          favoriteRows={favoritePanelRows}
          onRequireLogin={handleRequireLoginFromMobileDrawer}
          onSelectFavoriteLine={handleJumpToFavorite}
          hiddenColumns={hiddenColumns}
          onToggleColumn={handleToggleColumn}
          onShowAllColumns={handleShowAllColumns}
          onHideAllColumns={handleHideAllColumns}
        />
      ) : null}
    </div>
  );
}
