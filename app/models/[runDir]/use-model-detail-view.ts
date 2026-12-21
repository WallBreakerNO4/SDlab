"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { SavedScrollAnchor } from "@/components/comfyui/virtual-grid-types";
import type { FocusOriginHandle } from "@/components/comfyui/use-grid-focus-restore";
import { useIsMobile } from "@/hooks/use-mobile";

export const MODEL_DETAIL_VIEW_PREFS_STORAGE_KEY =
  "sd-style-lab:model-detail-view:v1";

/**
 * 窄屏同时由容器与视口决定：容器 < 720 或移动视口 <= 767 均为 narrow。
 * 768px 平板竖屏扣除 <main class="md:p-2"> 左右各 8px 后仍为 752px，落在宽屏桶。
 */
export const MODEL_DETAIL_CONTAINER_BREAKPOINT = 720;

export const GRID_TOOLS_LEGACY_STORAGE_KEY = "sd-style-lab:grid-tools-open";

export type ContainerWidthBucket = "narrow" | "wide";
/**
 * - narrow 桶：gallery（双列画廊，默认）| matrix（行头置顶紧凑矩阵）
 * - wide 桶：single（桌面单列，兼容旧偏好）| matrix（桌面矩阵，默认）
 */
export type ModelDetailViewMode = "single" | "gallery" | "matrix";

export type WidthBucketChangeInfo = {
  prevBucket: ContainerWidthBucket;
  nextBucket: ContainerWidthBucket;
  prevMode: ModelDetailViewMode;
  nextMode: ModelDetailViewMode;
  nextToolsOpen: boolean;
  nextContainerWidth: number;
};

export type StoredModelDetailViewPrefs = {
  version: 1;
  narrow?: ModelDetailViewMode;
  wide?: ModelDetailViewMode;
  narrowToolsOpen?: boolean;
  wideToolsOpen?: boolean;
};

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

function isViewMode(value: unknown): value is ModelDetailViewMode {
  return value === "single" || value === "gallery" || value === "matrix";
}

/**
 * 按容器宽度桶规范化视图模式：
 * - narrow：旧偏好 single 平滑迁移为 gallery；
 * - wide：桌面保留 single / matrix 两种模式，gallery 回退为 single 以保持桌面零回归。
 */
export function normalizeViewModeForBucket(
  mode: ModelDetailViewMode,
  bucket: ContainerWidthBucket,
): ModelDetailViewMode {
  if (bucket === "narrow") {
    return mode === "single" ? "gallery" : mode;
  }
  return mode === "gallery" ? "single" : mode;
}

export function classifyContainerWidth(
  width: number,
  isMobileViewport = false,
): ContainerWidthBucket {
  return width < MODEL_DETAIL_CONTAINER_BREAKPOINT || isMobileViewport
    ? "narrow"
    : "wide";
}

export function getDefaultViewModeForBucket(
  bucket: ContainerWidthBucket
): ModelDetailViewMode {
  return bucket === "narrow" ? "gallery" : "matrix";
}

export function resolveStoredViewModeForBucket(
  prefs: StoredModelDetailViewPrefs,
  bucket: ContainerWidthBucket,
): ModelDetailViewMode {
  const stored = prefs[bucket];
  if (stored) {
    return normalizeViewModeForBucket(stored, bucket);
  }
  return getDefaultViewModeForBucket(bucket);
}

export function readStoredModelDetailViewPrefs(): StoredModelDetailViewPrefs {
  if (typeof window === "undefined") {
    return { version: 1 };
  }
  try {
    const raw = window.localStorage.getItem(
      MODEL_DETAIL_VIEW_PREFS_STORAGE_KEY
    );
    if (!raw) return { version: 1 };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { version: 1 };
    }
    const record = parsed as Record<string, unknown>;
    const prefs: StoredModelDetailViewPrefs = { version: 1 };
    if (isViewMode(record.narrow)) {
      prefs.narrow = normalizeViewModeForBucket(record.narrow, "narrow");
    }
    if (isViewMode(record.wide)) {
      prefs.wide = normalizeViewModeForBucket(record.wide, "wide");
    }
    if (typeof record.narrowToolsOpen === "boolean") {
      prefs.narrowToolsOpen = record.narrowToolsOpen;
    }
    if (typeof record.wideToolsOpen === "boolean") {
      prefs.wideToolsOpen = record.wideToolsOpen;
    }
    return prefs;
  } catch {
    return { version: 1 };
  }
}

export function writeStoredModelDetailViewPrefs(
  prefs: StoredModelDetailViewPrefs
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      MODEL_DETAIL_VIEW_PREFS_STORAGE_KEY,
      JSON.stringify({ ...prefs, version: 1 })
    );
  } catch {
    // localStorage 不可用时静默忽略
  }
}

export function readLegacyWideToolsOpen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (
      window.localStorage.getItem(GRID_TOOLS_LEGACY_STORAGE_KEY) === "true"
    );
  } catch {
    return false;
  }
}

export function writeLegacyWideToolsOpen(open: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      GRID_TOOLS_LEGACY_STORAGE_KEY,
      open ? "true" : "false"
    );
  } catch {
    // localStorage 不可用时静默忽略
  }
}

export type UseModelDetailViewControllerOptions = {
  containerRef: RefObject<HTMLDivElement | null>;
  xCount: number;
  onBeforeWidthBucketChange?: (info: WidthBucketChangeInfo) => void;
};

export type ModelDetailViewController = {
  hydrated: boolean;
  containerWidth: number | null;
  widthBucket: ContainerWidthBucket;
  isNarrow: boolean;
  viewMode: ModelDetailViewMode;
  setViewMode: (mode: ModelDetailViewMode) => void;
  activeXIndex: number;
  setActiveXIndex: (nextIndex: number) => void;
  stepActiveXIndex: (delta: -1 | 1) => void;
  toolsOpen: boolean;
  setToolsOpen: (nextOpen: boolean) => void;
};

export type ModelDetailNavigationSource =
  | "hash"
  | "jump"
  | "search"
  | "favorite"
  | "viewer";

export type ModelDetailBrowseSnapshot = {
  anchor: SavedScrollAnchor | null;
  yIndex: number | null;
  lineNumber: number | null;
  activeXIndex: number;
  viewMode: ModelDetailViewMode;
  /** 捕获快照时的容器宽度桶；跨桶旋转不覆盖目标桶的独立视图偏好。 */
  widthBucket?: ContainerWidthBucket;
  scrollLeft: number;
};

export type ModelDetailNavigationHandle = {
  captureSnapshot: () => ModelDetailBrowseSnapshot;
  restoreSnapshot: (
    snapshot: ModelDetailBrowseSnapshot,
    options?: {
      highlight?: boolean;
      syncUrl?: boolean;
      focusHandle?: FocusOriginHandle | null;
    },
  ) => void;
  navigateToLine: (
    lineNumber: number,
    options?: {
      sceneIndex?: number | null;
      source?: ModelDetailNavigationSource;
      highlight?: boolean;
      syncUrl?: boolean;
      closeMobileDrawer?: boolean;
      rowOffsetRatio?: number;
      scrollLeft?: number | null;
    },
  ) => boolean;
  setSceneIndex: (
    sceneIndex: number,
    options?: { syncUrl?: boolean },
  ) => void;
  captureFocus: (explicitTrigger?: HTMLElement | null) => FocusOriginHandle;
  restoreFocus: (
    handle: FocusOriginHandle | null,
    fallback?: HTMLElement | null,
  ) => void;
};

export function useModelDetailViewController({
  containerRef,
  xCount,
  onBeforeWidthBucketChange,
}: UseModelDetailViewControllerOptions): ModelDetailViewController {
  const [hydrated, setHydrated] = useState(false);
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const [prefs, setPrefs] = useState<StoredModelDetailViewPrefs>({
    version: 1,
  });
  const [rawActiveXIndex, setRawActiveXIndex] = useState(0);
  const [wideToolsLegacyFallback, setWideToolsLegacyFallback] = useState(false);
  const isMobileViewport = useIsMobile();
  const [widthBucket, setWidthBucket] = useState<ContainerWidthBucket>(() =>
    isMobileViewport ? "narrow" : "wide",
  );

  const isNarrow = widthBucket === "narrow";
  const viewMode: ModelDetailViewMode = resolveStoredViewModeForBucket(
    prefs,
    widthBucket,
  );

  const hydratedRef = useRef(hydrated);
  const containerWidthRef = useRef<number | null>(containerWidth);
  const prefsRef = useRef(prefs);
  const widthBucketRef = useRef(widthBucket);
  const viewModeRef = useRef(viewMode);
  const isMobileViewportRef = useRef(isMobileViewport);
  const wideToolsLegacyFallbackRef = useRef(wideToolsLegacyFallback);
  const onBeforeWidthBucketChangeRef = useRef(onBeforeWidthBucketChange);

  useIsomorphicLayoutEffect(() => {
    hydratedRef.current = hydrated;
    containerWidthRef.current = containerWidth;
    prefsRef.current = prefs;
    widthBucketRef.current = widthBucket;
    viewModeRef.current = viewMode;
    isMobileViewportRef.current = isMobileViewport;
    wideToolsLegacyFallbackRef.current = wideToolsLegacyFallback;
    onBeforeWidthBucketChangeRef.current = onBeforeWidthBucketChange;
  });

  const measureContainer = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const nextWidth = el.getBoundingClientRect().width || el.clientWidth;
    if (!Number.isFinite(nextWidth)) return;

    const prevWidth = containerWidthRef.current;
    const nextBucket = classifyContainerWidth(
      nextWidth,
      isMobileViewportRef.current,
    );
    const bucketChanged = nextBucket !== widthBucketRef.current;
    if (
      !bucketChanged &&
      prevWidth !== null &&
      Math.abs(nextWidth - prevWidth) < 1
    ) {
      return;
    }

    if (bucketChanged) {
      const prevBucket = widthBucketRef.current;
      const prevMode = viewModeRef.current;
      const nextMode = resolveStoredViewModeForBucket(
        prefsRef.current,
        nextBucket,
      );
      const nextToolsOpen =
        nextBucket === "narrow"
          ? (prefsRef.current.narrowToolsOpen ?? false)
          : (prefsRef.current.wideToolsOpen ??
            wideToolsLegacyFallbackRef.current);
      if (hydratedRef.current) {
        onBeforeWidthBucketChangeRef.current?.({
          prevBucket,
          nextBucket,
          prevMode,
          nextMode,
          nextToolsOpen,
          nextContainerWidth: nextWidth,
        });
      }
      widthBucketRef.current = nextBucket;
      viewModeRef.current = nextMode;
    }

    containerWidthRef.current = nextWidth;
    setContainerWidth(nextWidth);
    setWidthBucket(nextBucket);
  }, [containerRef]);

  useIsomorphicLayoutEffect(() => {
    const storedPrefs = readStoredModelDetailViewPrefs();
    prefsRef.current = storedPrefs;
    setPrefs(storedPrefs);
    const legacyWideToolsOpen = readLegacyWideToolsOpen();
    wideToolsLegacyFallbackRef.current = legacyWideToolsOpen;
    setWideToolsLegacyFallback(legacyWideToolsOpen);
    measureContainer();
    hydratedRef.current = true;
    setHydrated(true);
  }, [measureContainer]);

  useIsomorphicLayoutEffect(() => {
    // 视口跨断点时容器宽度可能不变，也要重新判定宽度桶。
    measureContainer();
  }, [isMobileViewport, measureContainer]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      measureContainer();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef, measureContainer]);

  useEffect(() => {
    window.addEventListener("resize", measureContainer);
    return () => window.removeEventListener("resize", measureContainer);
  }, [measureContainer]);

  const setViewMode = useCallback(
    (mode: ModelDetailViewMode) => {
      const normalizedMode = normalizeViewModeForBucket(mode, widthBucket);
      const next: StoredModelDetailViewPrefs = {
        ...prefsRef.current,
        version: 1,
        [widthBucket]: normalizedMode,
      };
      prefsRef.current = next;
      setPrefs(next);
      if (hydratedRef.current) {
        writeStoredModelDetailViewPrefs(next);
      }
    },
    [widthBucket]
  );

  const toolsOpen = isNarrow
    ? (prefs.narrowToolsOpen ?? false)
    : (prefs.wideToolsOpen ?? wideToolsLegacyFallback);

  const setToolsOpen = useCallback(
    (nextOpen: boolean) => {
      const next: StoredModelDetailViewPrefs = isNarrow
        ? { ...prefsRef.current, version: 1, narrowToolsOpen: nextOpen }
        : { ...prefsRef.current, version: 1, wideToolsOpen: nextOpen };
      prefsRef.current = next;
      setPrefs(next);
      if (hydratedRef.current) {
        writeStoredModelDetailViewPrefs(next);
        if (!isNarrow) {
          writeLegacyWideToolsOpen(nextOpen);
        }
      }
    },
    [isNarrow]
  );

  const safeXCount =
    Number.isFinite(xCount) && xCount > 0 ? Math.floor(xCount) : 0;
  const activeXIndex =
    safeXCount > 0
      ? Math.min(Math.max(0, rawActiveXIndex), safeXCount - 1)
      : 0;

  const setActiveXIndex = useCallback(
    (nextIndex: number) => {
      const max = Math.max(0, safeXCount - 1);
      const clamped = Math.min(Math.max(0, nextIndex), max);
      setRawActiveXIndex(clamped);
    },
    [safeXCount]
  );

  const stepActiveXIndex = useCallback(
    (delta: -1 | 1) => {
      setRawActiveXIndex((prev) => {
        const max = Math.max(0, safeXCount - 1);
        const base =
          safeXCount > 0 ? Math.min(Math.max(0, prev), max) : 0;
        return Math.min(Math.max(0, base + delta), max);
      });
    },
    [safeXCount]
  );

  return {
    hydrated,
    containerWidth,
    widthBucket,
    isNarrow,
    viewMode,
    setViewMode,
    activeXIndex,
    setActiveXIndex,
    stepActiveXIndex,
    toolsOpen,
    setToolsOpen,
  };
}
