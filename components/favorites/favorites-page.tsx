"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { AuthLoginDialog } from "@/components/auth-login-dialog";
import { BlurhashCanvas } from "@/components/comfyui/blurhash-canvas";
import { GridImage } from "@/components/comfyui/grid-image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Link } from "@/i18n/navigation";
import { useUserPreferences } from "@/components/user-preferences-provider";
import { useIsMobile } from "@/hooks/use-mobile";
import { deleteStyleFavorite } from "@/lib/style-favorites";
import {
  flattenRowSlides,
  getCompleteModels,
  getVisibleModels,
  hasInProgressModels,
  mergeComparisonFavorites,
  reconcileHiddenRunDirs,
  type ComparisonModel,
  type ComparisonSlice,
  type ComparisonSlide,
} from "@/lib/style-comparison";
import {
  fetchComparisonCatalog,
  fetchComparisonSlice,
  loadComparisonRowState,
  mapWithConcurrency,
  resolveComparisonRowState,
  type ComparisonRowState,
} from "./comparison-loader";
import { ComparisonInProgressNote } from "./comparison-in-progress-note";
import {
  buildComparisonBlurhashLookup,
  buildVisibleComparisonXColumns,
  getComparisonBlurhash,
  getComparisonPlaceholderBlurhash,
  getHorizontalModelWindow,
  getSceneColumnDescription,
  getShiftWheelDelta,
  getComparisonSyncModePersistenceValue,
  resolveComparisonSyncMode,
  wrapSlideIndex,
  type ComparisonSyncMode,
} from "./comparison-matrix-utils";
import { ComparisonSyncControls } from "./comparison-sync-controls";
import {
  FavoritesFullscreenViewer,
  type FavoritesViewerSlideData,
} from "./favorites-fullscreen-viewer";
import {
  collectComparisonSceneXIndexes,
  collectReadyRowsByRunDir,
  createInitialComparisonSyncIndexState,
  getActiveMobileModels,
  isFavoritesMobileWidth,
  makeComparisonCellKey,
  mergeComparisonSliceWindow,
  mergeCoveredComparisonCells,
  readStoredMobilePairModels,
  readStoredMobileSelectedModel,
  resolveComparisonSyncRawIndex,
  resolveSelectedPairModelRunDirs,
  resolveSelectedSingleModelRunDir,
  selectPairModelRunDir,
  shiftComparisonSyncIndexState,
  swapPairModelRunDirs,
  transitionComparisonSyncIndexState,
  writeStoredMobilePairModels,
  writeStoredMobileSelectedModel,
  type FavoritesMobileBrowseMode,
  type FavoritesMobilePairRunDirs,
} from "./mobile-browse-types";
import {
  MOBILE_MATRIX_HEADER_HEIGHT,
  MOBILE_MATRIX_MODEL_COLUMN_WIDTH,
  MOBILE_MATRIX_NARROW_PROMPT_WIDTH,
  MOBILE_MATRIX_ROW_HEIGHT,
  MOBILE_MATRIX_WIDE_PROMPT_WIDTH,
  MobileComparisonMatrix,
} from "./mobile-comparison-matrix";
import { MobilePairComparisonFavorites } from "./mobile-pair-comparison-favorites";
import { MobileSingleModelFavorites } from "./mobile-single-model-favorites";

const HIDDEN_MODELS_KEY = "sdlab:favorites:hidden-models";
const SYNC_MODE_KEY = "sdlab:favorites:sync-mode";
const VISIBLE_ROWS = 6;
const MODEL_COLUMN_WIDTH = 216;
const DESKTOP_PROMPT_COLUMN_WIDTH = 280;
const MOBILE_PROMPT_COLUMN_WIDTH = 176;
const ROW_HEIGHT = 312;
const HEADER_HEIGHT = 64;
const SLICE_MODEL_LIMIT = 12;

function readHiddenModels(): Set<string> {
  try {
    const value = JSON.parse(localStorage.getItem(HIDDEN_MODELS_KEY) ?? "[]");
    return new Set(
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

function readSyncMode(): ComparisonSyncMode {
  try {
    return resolveComparisonSyncMode(localStorage.getItem(SYNC_MODE_KEY));
  } catch {
    return "all";
  }
}

function formatTime(iso: string, locale: string) {
  const value = new Date(iso);
  return Number.isNaN(value.getTime())
    ? iso
    : new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(value);
}

type FavoritesViewerScrollSnapshot = {
  target: "mobile" | "matrix";
  top: number;
  left: number;
};

type ComparisonSliceSnapshot = {
  variantKey: string;
  data: ComparisonSlice;
  coveredCellKeys: Set<string>;
};

function ComparisonImage({
  state,
  slide,
  access,
  userId,
  onRefresh,
  alt,
  onClick,
  blurhash,
}: {
  state: ComparisonRowState;
  slide: ComparisonSlide | null;
  access: ComparisonSlice["access"][number] | null;
  userId: string;
  onRefresh: () => Promise<ComparisonSlice["access"][number] | null>;
  alt: string;
  onClick?: (triggerEl: HTMLButtonElement) => void;
  blurhash: string | null;
}) {
  const t = useTranslations("styleFavorites");
  if (state.status === "loading") {
    if (blurhash) {
      return (
        <BlurhashCanvas
          blurhash={blurhash}
          className="h-full w-full object-cover blur-md"
        />
      );
    }
    return (
      <div
        data-testid="comparison-image-skeleton"
        data-state="loading"
        className="h-full w-full animate-pulse rounded-lg bg-muted/60"
      />
    );
  }
  if (state.status !== "ready" || !slide) {
    return (
      <div
        data-state={state.status === "ready" ? "missing" : state.status}
        className="flex h-full min-h-28 items-center justify-center text-[11px] text-muted-foreground/50"
      >
        {t("noImage")}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="block h-full w-full cursor-zoom-in text-left transition-transform duration-500 ease-out group-hover:scale-[1.03]"
      onClick={(event) => onClick?.(event.currentTarget)}
      disabled={!onClick}
    >
      <GridImage
        thumbVariants={slide.item.thumb}
        blurhash={blurhash}
        alt={alt}
        currentUserId={userId}
        grant={access?.grant ?? null}
        privateProof={slide.item.private_key_proof ?? null}
        onRefreshViewAccess={onRefresh}
      />
    </button>
  );
}

export default function FavoritesPage() {
  const t = useTranslations("styleFavorites");
  const { user } = useAuth();
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  if (!user) {
    return (
      <>
        <main className="h-full min-h-0 overflow-x-hidden overflow-y-auto px-4 py-6">
          <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-4 text-center">
            <div className="text-4xl" aria-hidden="true">
              ⭐
            </div>
            <h2 className="text-lg font-semibold">{t("loginGateTitle")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("loginGateDescription")}
            </p>
            <Button
              className="min-h-11"
              onClick={() => setLoginDialogOpen(true)}
            >
              {t("loginGateButton")}
            </Button>
          </div>
        </main>
        <AuthLoginDialog
          open={loginDialogOpen}
          onOpenChange={setLoginDialogOpen}
        />
      </>
    );
  }
  return <ComparisonWorkspace key={user.id} userId={user.id} />;
}

function ComparisonWorkspace({ userId }: { userId: string }) {
  const t = useTranslations("styleFavorites");
  const locale = useLocale();
  const { showNsfw } = useUserPreferences();
  const rowVariantKey = showNsfw ? "nsfw" : "sfw";
  const isMobileFromMediaQuery = useIsMobile();
  const [pages, setPages] = useState<
    import("@/lib/style-comparison").ComparisonCatalogPage[]
  >([]);
  const [models, setModels] = useState<ComparisonModel[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [start, setStart] = useState(0);
  const [mainWidth, setMainWidth] = useState(0);
  const [mobileStart, setMobileStart] = useState(0);
  const [mobileBrowseMode, setMobileBrowseMode] =
    useState<FavoritesMobileBrowseMode>("single");
  const [selectedMobileRunDir, setSelectedMobileRunDir] = useState<
    string | null
  >(null);
  const [selectedMobilePairRunDirs, setSelectedMobilePairRunDirs] = useState<
    FavoritesMobilePairRunDirs | null
  >(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [matrixViewport, setMatrixViewport] = useState({
    scrollLeft: 0,
    width: 1280,
    promptColumnWidth: DESKTOP_PROMPT_COLUMN_WIDTH,
  });
  const [sliceSnapshot, setSliceSnapshot] =
    useState<ComparisonSliceSnapshot | null>(null);
  const [rows, setRows] = useState<Map<string, ComparisonRowState>>(new Map());
  const [syncIndexState, setSyncIndexState] = useState(
    createInitialComparisonSyncIndexState,
  );
  const [syncMode, setSyncMode] = useState<ComparisonSyncMode>("all");
  const [syncModeHydrated, setSyncModeHydrated] = useState(false);
  const [dialog, setDialog] = useState<{ key: string; index: number } | null>(
    null,
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const mobileScrollRef = useRef<HTMLDivElement | null>(null);
  const viewerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const viewerScrollSnapshotRef =
    useRef<FavoritesViewerScrollSnapshot | null>(null);
  const mainObserverRef = useRef<ResizeObserver | null>(null);
  const sliceSnapshotRef = useRef<ComparisonSliceSnapshot | null>(null);

  const bindMainElement = useCallback((node: HTMLElement | null) => {
    mainObserverRef.current?.disconnect();
    mainObserverRef.current = null;
    if (!node) return;
    setMainWidth(node.clientWidth);
    const observer = new ResizeObserver(() => setMainWidth(node.clientWidth));
    observer.observe(node);
    mainObserverRef.current = observer;
  }, []);
  useEffect(
    () => () => {
      mainObserverRef.current?.disconnect();
      mainObserverRef.current = null;
    },
    [],
  );

  const isMobileLayout =
    mainWidth > 0
      ? isFavoritesMobileWidth(mainWidth)
      : isMobileFromMediaQuery;
  const isMobileMatrix = isMobileLayout && mobileBrowseMode === "matrix";
  const usesMatrixView = !isMobileLayout || isMobileMatrix;
  const activeModelColumnWidth = isMobileMatrix
    ? MOBILE_MATRIX_MODEL_COLUMN_WIDTH
    : MODEL_COLUMN_WIDTH;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate browser-only preference after mount
    setSyncMode(readSyncMode());
    setSyncModeHydrated(true);
  }, []);
  useEffect(() => {
    const value = getComparisonSyncModePersistenceValue(
      syncMode,
      syncModeHydrated,
    );
    if (value === null) return;
    try {
      localStorage.setItem(SYNC_MODE_KEY, value);
    } catch {
      /* storage unavailable */
    }
  }, [syncMode, syncModeHydrated]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate browser-only preference after mount
    setHidden(readHiddenModels());
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate browser-only preference after mount
    setSelectedMobileRunDir(readStoredMobileSelectedModel());
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate browser-only preference after mount
    setSelectedMobilePairRunDirs(readStoredMobilePairModels());
  }, []);
  useEffect(() => {
    sliceSnapshotRef.current = sliceSnapshot;
  }, [sliceSnapshot]);
  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset async loading state for a new user session
    setLoading(true);
    fetchComparisonCatalog(null, 40, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setPages([page]);
        setModels(page.models ?? []);
        setNextCursor(page.next_cursor ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(true);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  const favorites = useMemo(() => mergeComparisonFavorites(pages), [pages]);
  const completeModels = useMemo(() => getCompleteModels(models), [models]);
  const hasInProgress = useMemo(() => hasInProgressModels(models), [models]);
  const visibleModels = useMemo(
    () => getVisibleModels(models, hidden),
    [models, hidden],
  );
  const activeSliceSnapshot =
    sliceSnapshot?.variantKey === rowVariantKey ? sliceSnapshot : null;
  const slice = activeSliceSnapshot?.data ?? null;
  const coveredCellKeys = activeSliceSnapshot?.coveredCellKeys ?? null;
  const effectiveSelectedRunDir = useMemo(
    () => resolveSelectedSingleModelRunDir(completeModels, selectedMobileRunDir),
    [completeModels, selectedMobileRunDir],
  );
  const selectedMobileModel = useMemo(
    () =>
      effectiveSelectedRunDir === null
        ? null
        : (completeModels.find(
            (model) => model.run_dir === effectiveSelectedRunDir,
          ) ?? null),
    [completeModels, effectiveSelectedRunDir],
  );
  const resolvedPairRunDirs = useMemo(
    () =>
      resolveSelectedPairModelRunDirs(completeModels, selectedMobilePairRunDirs),
    [completeModels, selectedMobilePairRunDirs],
  );
  const pairLeftModel = useMemo(
    () =>
      resolvedPairRunDirs[0] === null
        ? null
        : (completeModels.find(
            (model) => model.run_dir === resolvedPairRunDirs[0],
          ) ?? null),
    [completeModels, resolvedPairRunDirs],
  );
  const pairRightModel = useMemo(
    () =>
      resolvedPairRunDirs[1] === null
        ? null
        : (completeModels.find(
            (model) => model.run_dir === resolvedPairRunDirs[1],
          ) ?? null),
    [completeModels, resolvedPairRunDirs],
  );
  const horizontalWindow = useMemo(
    () =>
      getHorizontalModelWindow({
        scrollLeft: matrixViewport.scrollLeft,
        viewportWidth: matrixViewport.width,
        promptColumnWidth: matrixViewport.promptColumnWidth,
        modelColumnWidth: activeModelColumnWidth,
        modelCount: visibleModels.length,
        overscan: 1,
      }),
    [activeModelColumnWidth, matrixViewport, visibleModels.length],
  );
  const activeModels = useMemo(
    () =>
      visibleModels.slice(
        horizontalWindow.startIndex,
        horizontalWindow.endIndex,
      ),
    [horizontalWindow, visibleModels],
  );
  const visibleFavorites = useMemo(
    () => favorites.slice(start, start + VISIBLE_ROWS),
    [favorites, start],
  );
  const mobileFavorites = useMemo(
    () => favorites.slice(mobileStart, mobileStart + VISIBLE_ROWS),
    [favorites, mobileStart],
  );
  const mobileActiveModels = useMemo(
    () =>
      mobileBrowseMode === "matrix"
        ? activeModels
        : getActiveMobileModels(
            mobileBrowseMode,
            completeModels,
            visibleModels,
            effectiveSelectedRunDir,
            resolvedPairRunDirs,
          ),
    [
      activeModels,
      completeModels,
      effectiveSelectedRunDir,
      mobileBrowseMode,
      resolvedPairRunDirs,
      visibleModels,
    ],
  );
  const targetModels = isMobileLayout ? mobileActiveModels : activeModels;
  const targetFavorites = usesMatrixView ? visibleFavorites : mobileFavorites;
  const slideIndexesRecord = useMemo(
    () => Object.fromEntries(syncIndexState.slideIndexes),
    [syncIndexState.slideIndexes],
  );
  const resolveSlideRawIndex = useCallback(
    (cellKey: string, runDir: string) =>
      resolveComparisonSyncRawIndex(syncIndexState, syncMode, cellKey, runDir),
    [syncIndexState, syncMode],
  );

  useEffect(() => {
    const maxStart = Math.max(0, favorites.length - 1);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clamp matrix window when favorites shrink
    setStart((current) => Math.min(current, maxStart));
    setMobileStart((current) => Math.min(current, maxStart));
  }, [favorites.length]);
  useEffect(() => {
    if (!models.length) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- remove stale local model ids after catalog refresh
    setHidden((current) => reconcileHiddenRunDirs(current, models));
  }, [models]);
  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_MODELS_KEY, JSON.stringify([...hidden]));
    } catch {
      /* storage unavailable */
    }
  }, [hidden]);

  const updateMatrixViewport = useCallback(
    (element: HTMLDivElement) => {
      if (isMobileMatrix) {
        const promptColumnWidth =
          element.clientWidth < 420
            ? MOBILE_MATRIX_NARROW_PROMPT_WIDTH
            : MOBILE_MATRIX_WIDE_PROMPT_WIDTH;
        const scrollLeft =
          Math.floor(element.scrollLeft / MOBILE_MATRIX_MODEL_COLUMN_WIDTH) *
          MOBILE_MATRIX_MODEL_COLUMN_WIDTH;
        setMatrixViewport((current) =>
          current.scrollLeft === scrollLeft &&
          current.width === element.clientWidth &&
          current.promptColumnWidth === promptColumnWidth
            ? current
            : {
                scrollLeft,
                width: element.clientWidth,
                promptColumnWidth,
              },
        );
        return;
      }
      const promptColumnWidth =
        element.clientWidth < 640
          ? MOBILE_PROMPT_COLUMN_WIDTH
          : DESKTOP_PROMPT_COLUMN_WIDTH;
      const scrollLeft =
        Math.floor(element.scrollLeft / MODEL_COLUMN_WIDTH) * MODEL_COLUMN_WIDTH;
      setMatrixViewport((current) =>
        current.scrollLeft === scrollLeft &&
        current.width === element.clientWidth &&
        current.promptColumnWidth === promptColumnWidth
          ? current
          : {
              scrollLeft,
              width: element.clientWidth,
              promptColumnWidth,
            },
      );
    },
    [isMobileMatrix],
  );

  useEffect(() => {
    if (!usesMatrixView) return;
    const element = scrollRef.current;
    if (!element) return;
    const frame = requestAnimationFrame(() => updateMatrixViewport(element));
    const observer = new ResizeObserver(() => updateMatrixViewport(element));
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [usesMatrixView, updateMatrixViewport]);

  const loadSlice = useCallback(
    async (signal?: AbortSignal) => {
      if (!targetModels.length || !targetFavorites.length) return;
      const requestedRunDirs = targetModels.map((model) => model.run_dir);
      const currentSnapshot = sliceSnapshotRef.current;
      const coveredCells =
        currentSnapshot?.variantKey === rowVariantKey
          ? currentSnapshot.coveredCellKeys
          : null;
      setRows((current) => {
        const next = new Map(current);
        for (const favorite of targetFavorites) {
          for (const model of targetModels) {
            const stateKey = `${rowVariantKey}|${favorite.style_key}|${model.run_dir}`;
            const cellKey = makeComparisonCellKey(
              favorite.style_key,
              model.run_dir,
            );
            if (!coveredCells?.has(cellKey) || !next.has(stateKey)) {
              next.set(stateKey, { status: "loading" });
            }
          }
        }
        return next;
      });
      try {
        const styleKeys = targetFavorites.map((item) => item.style_key);
        const modelChunks = Array.from(
          { length: Math.ceil(targetModels.length / SLICE_MODEL_LIMIT) },
          (_, index) =>
            targetModels.slice(
              index * SLICE_MODEL_LIMIT,
              (index + 1) * SLICE_MODEL_LIMIT,
            ),
        );
        const slices = await Promise.all(
          modelChunks.map((chunk) =>
            fetchComparisonSlice(
              styleKeys,
              chunk.map((model) => model.run_dir),
              signal,
            ),
          ),
        );
        if (signal?.aborted) return;
        const next: ComparisonSlice = {
          access: slices.flatMap((item) => item.access),
          placements: Object.fromEntries(
            styleKeys.map((styleKey) => [
              styleKey,
              slices.flatMap((item) => item.placements[styleKey] ?? []),
            ]),
          ),
        };
        setSliceSnapshot((current) => {
          const previous =
            current?.variantKey === rowVariantKey ? current : null;
          const merged = mergeComparisonSliceWindow(
            previous?.data ?? null,
            next,
            styleKeys,
            requestedRunDirs,
          );
          return {
            variantKey: rowVariantKey,
            data: merged,
            coveredCellKeys: mergeCoveredComparisonCells(
              previous?.coveredCellKeys ?? null,
              styleKeys,
              requestedRunDirs,
            ),
          };
        });
        setRows((current) => {
          const nextRows = new Map(current);
          for (const favorite of targetFavorites) {
            const placedRuns = new Set(
              (next.placements[favorite.style_key] ?? []).map(
                (placement) => placement.run_dir,
              ),
            );
            for (const model of targetModels) {
              if (!placedRuns.has(model.run_dir)) {
                nextRows.set(
                  `${rowVariantKey}|${favorite.style_key}|${model.run_dir}`,
                  { status: "missing" },
                );
              }
            }
          }
          return nextRows;
        });
        const accessByRun = new Map(
          next.access.map((item) => [item.run_dir, item]),
        );
        const jobs = targetFavorites.flatMap((favorite) =>
          (next.placements[favorite.style_key] ?? [])
            .filter((placement) =>
              targetModels.some(
                (model) => model.run_dir === placement.run_dir,
              ),
            )
            .map((placement) => async () => {
              const stateKey = `${rowVariantKey}|${favorite.style_key}|${placement.run_dir}`;
              const access = accessByRun.get(placement.run_dir);
              if (!access) {
                setRows((current) =>
                  new Map(current).set(stateKey, { status: "error" }),
                );
                return;
              }
              const state = await loadComparisonRowState(
                {
                  key: stateKey,
                  runDir: placement.run_dir,
                  releaseId: access.release_id,
                  viewerVariant: access.viewer_variant,
                  grant: access.grant,
                  yIndex: placement.y_index,
                },
                signal,
              );
              if (signal?.aborted) return;
              setRows((current) => new Map(current).set(stateKey, state));
            }),
        );
        await mapWithConcurrency(jobs, async (job) => job(), 4);
      } catch {
        if (signal?.aborted) return;
        setRows((current) => {
          const next = new Map(current);
          for (const favorite of targetFavorites) {
            for (const model of targetModels) {
              next.set(
                `${rowVariantKey}|${favorite.style_key}|${model.run_dir}`,
                { status: "error" },
              );
            }
          }
          return next;
        });
      }
    },
    [rowVariantKey, targetFavorites, targetModels],
  );
  useEffect(() => {
    const controller = new AbortController();
    void loadSlice(controller.signal);
    return () => controller.abort();
  }, [loadSlice, showNsfw]);

  const blurhashLookup = useMemo(
    () => buildComparisonBlurhashLookup(slice?.placements ?? null),
    [slice],
  );
  const visibleReadyRowsByRunDir = useMemo(
    () =>
      collectReadyRowsByRunDir(
        rows,
        rowVariantKey,
        visibleModels.map((model) => model.run_dir),
      ),
    [rows, rowVariantKey, visibleModels],
  );

  const shiftSlide = (key: string, runDir: string, delta: number) => {
    setSyncIndexState((current) =>
      shiftComparisonSyncIndexState(current, syncMode, key, runDir, delta),
    );
  };
  const captureViewerOrigin = useCallback(
    (triggerEl: HTMLButtonElement | null) => {
      viewerTriggerRef.current = triggerEl;
      viewerScrollSnapshotRef.current = usesMatrixView
        ? {
            target: "matrix",
            top: scrollRef.current?.scrollTop ?? 0,
            left: scrollRef.current?.scrollLeft ?? 0,
          }
        : {
            target: "mobile",
            top: mobileScrollRef.current?.scrollTop ?? 0,
            left: 0,
          };
    },
    [usesMatrixView],
  );
  const restoreViewerScroll = useCallback(() => {
    const snapshot = viewerScrollSnapshotRef.current;
    if (!snapshot) return;
    if (snapshot.target === "mobile") {
      const container = mobileScrollRef.current;
      if (container) container.scrollTop = snapshot.top;
      return;
    }
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTop = snapshot.top;
    container.scrollLeft = snapshot.left;
  }, []);
  const handleViewerCloseAutoFocus = useCallback(
    (event: Event) => {
      event.preventDefault();
      restoreViewerScroll();
      const trigger = viewerTriggerRef.current;
      requestAnimationFrame(() => {
        restoreViewerScroll();
        if (trigger?.isConnected) {
          trigger.focus({ preventScroll: true });
        }
      });
    },
    [restoreViewerScroll],
  );
  const handleSelectMobileModel = useCallback((runDir: string) => {
    setSelectedMobileRunDir(runDir);
    writeStoredMobileSelectedModel(runDir);
    setMobileStart(0);
    const container = mobileScrollRef.current;
    if (container) container.scrollTop = 0;
  }, []);
  const handleSelectPairModel = useCallback(
    (slot: 0 | 1, runDir: string) => {
      const next = selectPairModelRunDir(
        completeModels,
        resolvedPairRunDirs,
        slot,
        runDir,
      );
      setSelectedMobilePairRunDirs(next);
      writeStoredMobilePairModels(next);
    },
    [completeModels, resolvedPairRunDirs],
  );
  const handleSwapPairModels = useCallback(() => {
    const next = swapPairModelRunDirs(completeModels, resolvedPairRunDirs);
    setSelectedMobilePairRunDirs(next);
    writeStoredMobilePairModels(next);
  }, [completeModels, resolvedPairRunDirs]);
  const handleMobileBrowseModeChange = useCallback(
    (nextMode: FavoritesMobileBrowseMode) => {
      setMobileBrowseMode(nextMode);
      if (nextMode === "matrix") {
        setStart(0);
        const container = scrollRef.current;
        if (container) {
          container.scrollTop = 0;
          container.scrollLeft = 0;
        }
        const width =
          mainWidth > 0 ? mainWidth : (scrollRef.current?.clientWidth || 390);
        const promptColumnWidth =
          width < 420
            ? MOBILE_MATRIX_NARROW_PROMPT_WIDTH
            : MOBILE_MATRIX_WIDE_PROMPT_WIDTH;
        setMatrixViewport({
          scrollLeft: 0,
          width,
          promptColumnWidth,
        });
      } else {
        setMobileStart(0);
        const container = mobileScrollRef.current;
        if (container) container.scrollTop = 0;
      }
    },
    [mainWidth],
  );
  const handleMobileMatrixScroll = useCallback(
    (element: HTMLDivElement) => {
      setStart(
        Math.max(
          0,
          Math.min(
            Math.max(0, favorites.length - VISIBLE_ROWS),
            Math.max(
              0,
              Math.floor(
                (element.scrollTop - MOBILE_MATRIX_HEADER_HEIGHT) /
                  MOBILE_MATRIX_ROW_HEIGHT,
              ) - 1,
            ),
          ),
        ),
      );
      updateMatrixViewport(element);
    },
    [favorites.length, updateMatrixViewport],
  );
  const handleOpenMobileViewer = useCallback(
    (
      favoriteKey: string,
      runDir: string,
      slideIndex: number,
      triggerEl: HTMLButtonElement | null,
    ) => {
      captureViewerOrigin(triggerEl);
      setDialog({ key: `${favoriteKey}|${runDir}`, index: slideIndex });
    },
    [captureViewerOrigin],
  );
  const handleSyncModeChange = useCallback(
    (nextMode: ComparisonSyncMode) => {
      if (nextMode === syncMode) return;
      const firstFavorite = targetFavorites[0];
      setSyncIndexState((current) =>
        transitionComparisonSyncIndexState(current, syncMode, nextMode, {
          firstStyleKey: firstFavorite?.style_key ?? null,
          firstRunDir: targetModels[0]?.run_dir ?? null,
          allRunDirs: completeModels.map((model) => model.run_dir),
        }),
      );
      setSyncMode(nextMode);
    },
    [completeModels, syncMode, targetFavorites, targetModels],
  );
  const handleLoadMore = useCallback(() => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    fetchComparisonCatalog(nextCursor, 40)
      .then((page) => {
        setPages((current) => [...current, page]);
        setNextCursor(page.next_cursor ?? null);
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false));
  }, [loadingMore, nextCursor]);
  // 整列/全部模式下,表头场景描述跟随该列当前展示的 slide;取该列第一个已就绪的行来定位场景。
  const getSyncedHeaderXIndex = (runDir: string): number | null => {
    if (syncMode === "cell") return null;
    const raw = resolveComparisonSyncRawIndex(
      syncIndexState,
      syncMode,
      "",
      runDir,
    );
    for (const favorite of visibleFavorites) {
      const state = rows.get(
        `${rowVariantKey}|${favorite.style_key}|${runDir}`,
      );
      if (state?.status !== "ready") continue;
      const slides = flattenRowSlides(state.row);
      if (slides.length) {
        return slides[wrapSlideIndex(raw, slides.length)].xIndex;
      }
    }
    return null;
  };
  const getMobileSyncedHeaderXIndex = (runDir: string): number | null => {
    if (syncMode === "cell") return null;
    const sceneXIndexes = collectComparisonSceneXIndexes(
      visibleModels,
      showNsfw,
      visibleReadyRowsByRunDir,
    );
    if (!sceneXIndexes.length) return getSyncedHeaderXIndex(runDir);
    const raw = resolveComparisonSyncRawIndex(
      syncIndexState,
      syncMode,
      "",
      runDir,
    );
    return sceneXIndexes[wrapSlideIndex(raw, sceneXIndexes.length)];
  };
  const toggleHidden = (runDir: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(runDir)) next.delete(runDir);
      else next.add(runDir);
      return next;
    });
  const removeFavorite = async (styleKey: string) => {
    if (!(await deleteStyleFavorite(styleKey))) {
      toast.error(t("toggleFailed"));
      return;
    }
    setPages((current) =>
      current.map((page) => ({
        ...page,
        favorites: page.favorites.filter((item) => item.style_key !== styleKey),
      })),
    );
  };
  const dialogData = useMemo(() => {
    if (!dialog || !slice) return null;
    const [styleKey, runDir] = dialog.key.split("|");
    const state = rows.get(`${rowVariantKey}|${dialog.key}`);
    const row = state?.status === "ready" ? state.row : null;
    const slides = flattenRowSlides(row);
    const placement = (slice.placements[styleKey] ?? []).find(
      (item) => item.run_dir === runDir,
    );
    const favorite =
      favorites.find((item) => item.style_key === styleKey) ?? null;
    const model = models.find((item) => item.run_dir === runDir) ?? null;
    const modelName = model?.name ?? runDir;
    const modelColumns = buildVisibleComparisonXColumns(
      model?.x_columns ?? [],
      showNsfw,
    );
    const viewerSlides: FavoritesViewerSlideData[] = slides.map((slide) => ({
      id: `${styleKey}|${runDir}|${slide.xIndex}|${slide.batchIndex}`,
      slide,
      alt: `${favorite?.label ?? styleKey} × ${modelName}`,
      blurhash: placement
        ? getComparisonBlurhash(
            blurhashLookup,
            runDir,
            placement.y_index,
            slide.xIndex,
            slide.batchIndex,
            slide.item.blurhash,
          )
        : null,
      sceneDescription:
        getSceneColumnDescription(modelColumns, slide.xIndex, locale) || null,
      modelName,
      runDir,
      yIndex: placement ? placement.y_index : null,
    }));
    return {
      slides: viewerSlides,
      access: slice.access.find((item) => item.run_dir === runDir) ?? null,
      title: favorite?.label ?? styleKey,
    };
  }, [
    blurhashLookup,
    dialog,
    favorites,
    locale,
    models,
    rowVariantKey,
    rows,
    showNsfw,
    slice,
  ]);

  if (loading)
    return (
      <main
        ref={bindMainElement}
        className="flex h-full min-h-0 items-center justify-center overflow-x-hidden overflow-y-auto p-8 text-center text-sm text-muted-foreground"
      >
        {t("loading")}
      </main>
    );
  if (error)
    return (
      <main
        ref={bindMainElement}
        className="flex h-full min-h-0 items-center justify-center overflow-x-hidden overflow-y-auto p-8 text-center text-sm text-muted-foreground"
      >
        {t("loadFailed")}
      </main>
    );
  if (!favorites.length)
    return (
      <main
        ref={bindMainElement}
        className="flex h-full min-h-0 items-center justify-center overflow-x-hidden overflow-y-auto p-8 text-center text-sm text-muted-foreground"
      >
        {t("empty")}
      </main>
    );

  // 全屏查看器内部通过 useRenderableVariantSource 传递当前 slide 的私有证明：
  // privateProof: open ? (slide?.item.private_key_proof ?? null) : null
  const leftModelSpacer = horizontalWindow.startIndex * MODEL_COLUMN_WIDTH;
  const rightModelSpacer =
    (visibleModels.length - horizontalWindow.endIndex) * MODEL_COLUMN_WIDTH;
  const matrixWidth =
    matrixViewport.promptColumnWidth +
    visibleModels.length * MODEL_COLUMN_WIDTH;

  return (
    <>
      {isMobileLayout ? (
        <main
          ref={bindMainElement}
          className="flex h-full min-h-0 w-full max-w-full flex-col overflow-hidden"
        >
          {mobileBrowseMode === "pair" ? (
            <MobilePairComparisonFavorites
              locale={locale}
              userId={userId}
              showNsfw={showNsfw}
              favorites={favorites}
              models={models}
              completeModels={completeModels}
              leftModel={pairLeftModel}
              rightModel={pairRightModel}
              onSelectPairModel={handleSelectPairModel}
              onSwapPairModels={handleSwapPairModels}
              browseMode={mobileBrowseMode}
              onBrowseModeChange={handleMobileBrowseModeChange}
              syncMode={syncMode}
              syncModeHydrated={syncModeHydrated}
              onSyncModeChange={handleSyncModeChange}
              slice={slice}
              rows={rows}
              rowVariantKey={rowVariantKey}
              coveredCellKeys={coveredCellKeys ?? undefined}
              blurhashLookup={blurhashLookup}
              resolveSlideRawIndex={resolveSlideRawIndex}
              onShiftSlide={(favoriteKey, runDir, _slideCount, delta) => {
                shiftSlide(
                  makeComparisonCellKey(favoriteKey, runDir),
                  runDir,
                  delta,
                );
              }}
              onOpenViewer={handleOpenMobileViewer}
              onRemoveFavorite={(styleKey) => void removeFavorite(styleKey)}
              hasMore={Boolean(nextCursor)}
              onLoadMore={handleLoadMore}
              loadingMore={loadingMore}
              scrollContainerRef={mobileScrollRef}
              onVisibleRangeChange={setMobileStart}
            />
          ) : mobileBrowseMode === "matrix" ? (
            <MobileComparisonMatrix
              locale={locale}
              userId={userId}
              showNsfw={showNsfw}
              favorites={favorites}
              visibleFavorites={visibleFavorites}
              start={start}
              models={models}
              completeModels={completeModels}
              visibleModels={visibleModels}
              activeModels={activeModels}
              hidden={hidden}
              onToggleHidden={toggleHidden}
              horizontalWindow={horizontalWindow}
              promptColumnWidth={matrixViewport.promptColumnWidth}
              browseMode={mobileBrowseMode}
              onBrowseModeChange={handleMobileBrowseModeChange}
              syncMode={syncMode}
              syncModeHydrated={syncModeHydrated}
              onSyncModeChange={handleSyncModeChange}
              slice={slice}
              rows={rows}
              rowVariantKey={rowVariantKey}
              coveredCellKeys={coveredCellKeys ?? undefined}
              blurhashLookup={blurhashLookup}
              resolveSlideRawIndex={resolveSlideRawIndex}
              getSyncedHeaderXIndex={getMobileSyncedHeaderXIndex}
              onShiftSlide={shiftSlide}
              onOpenViewer={handleOpenMobileViewer}
              onRemoveFavorite={(styleKey) => void removeFavorite(styleKey)}
              hasMore={Boolean(nextCursor)}
              onLoadMore={handleLoadMore}
              loadingMore={loadingMore}
              scrollContainerRef={scrollRef}
              onScrollMatrix={handleMobileMatrixScroll}
            />
          ) : (
            <MobileSingleModelFavorites
              locale={locale}
              userId={userId}
              showNsfw={showNsfw}
              favorites={favorites}
              models={models}
              completeModels={completeModels}
              selectedModel={selectedMobileModel}
              onSelectModel={handleSelectMobileModel}
              browseMode={mobileBrowseMode}
              onBrowseModeChange={handleMobileBrowseModeChange}
              slice={slice}
              rows={rows}
              rowVariantKey={rowVariantKey}
              coveredCellKeys={coveredCellKeys ?? undefined}
              blurhashLookup={blurhashLookup}
              slideIndexes={slideIndexesRecord}
              onShiftSlide={(favoriteKey, runDir, slideCount, delta) => {
                const cellKey = makeComparisonCellKey(favoriteKey, runDir);
                setSyncIndexState((current) => {
                  const nextSlideIndexes = new Map(current.slideIndexes);
                  nextSlideIndexes.set(
                    cellKey,
                    wrapSlideIndex(
                      (current.slideIndexes.get(cellKey) ?? 0) + delta,
                      slideCount,
                    ),
                  );
                  return { ...current, slideIndexes: nextSlideIndexes };
                });
              }}
              onOpenViewer={handleOpenMobileViewer}
              onRemoveFavorite={(styleKey) => void removeFavorite(styleKey)}
              hasMore={Boolean(nextCursor)}
              onLoadMore={handleLoadMore}
              loadingMore={loadingMore}
              scrollContainerRef={mobileScrollRef}
              onVisibleRangeChange={setMobileStart}
            />
          )}
        </main>
      ) : (
        <TooltipProvider delayDuration={300}>
          <main
            ref={bindMainElement}
            className="flex h-full min-h-0 flex-col overflow-hidden px-3 py-4 sm:px-5 sm:py-5 lg:px-6 [@media(max-height:480px)]:overflow-y-auto"
          >
            <div className="flex w-full min-h-0 flex-1 flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-4">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight sm:text-xl">
              {t("comparisonTitle")}
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
              {t("comparisonDescription")}
            </p>
            {hasInProgress ? <ComparisonInProgressNote /> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ComparisonSyncControls
              syncMode={syncMode}
              syncModeHydrated={syncModeHydrated}
              onSyncModeChange={handleSyncModeChange}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2">
                  <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                  {t("visibleModels", { count: visibleModels.length })}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuLabel>{t("modelSelector")}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {models.map((model) => {
                  const inProgress = model.status === "in_progress";
                  return (
                    <DropdownMenuCheckboxItem
                      key={model.run_dir}
                      checked={!inProgress && !hidden.has(model.run_dir)}
                      disabled={inProgress}
                      onCheckedChange={() => {
                        if (!inProgress) toggleHidden(model.run_dir);
                      }}
                      onSelect={(event) => event.preventDefault()}
                      className="truncate"
                    >
                      <span className="truncate">
                        {model.name ?? model.run_dir}
                      </span>
                      {inProgress ? (
                        <Badge
                          variant="outline"
                          data-testid="comparison-model-status-badge"
                          className="border-primary/30 text-primary ml-auto shrink-0 rounded-none px-1.5 font-mono text-[10px] tracking-[0.2em]"
                        >
                          {t("modelInProgress")}
                        </Badge>
                      ) : null}
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            {nextCursor ? (
              <Button variant="ghost" size="sm" onClick={handleLoadMore}>
                {t("loadMore")}
              </Button>
            ) : null}
          </div>
        </div>
        <div
          ref={scrollRef}
          data-testid="comparison-matrix-scroll"
          onWheel={(event) => {
            const delta = getShiftWheelDelta({
              shiftKey: event.shiftKey,
              deltaX: event.deltaX,
              deltaY: event.deltaY,
            });
            if (delta === null) return;
            event.preventDefault();
            event.currentTarget.scrollLeft += delta;
            updateMatrixViewport(event.currentTarget);
          }}
          onScroll={(event) => {
            setStart(
              Math.max(
                0,
                Math.min(
                  favorites.length - VISIBLE_ROWS,
                  Math.max(
                    0,
                    Math.floor(
                      (event.currentTarget.scrollTop - HEADER_HEIGHT) /
                        ROW_HEIGHT,
                    ) - 1,
                  ),
                ),
              ),
            );
            updateMatrixViewport(event.currentTarget);
          }}
          className="min-h-0 flex-1 overflow-auto overscroll-contain bg-background [scrollbar-gutter:stable] [@media(max-height:480px)]:min-h-[220px]"
        >
          <div
            className="grid"
            style={{
              minWidth: matrixWidth,
              gridTemplateColumns: `${matrixViewport.promptColumnWidth}px ${leftModelSpacer}px repeat(${activeModels.length}, ${MODEL_COLUMN_WIDTH}px) ${rightModelSpacer}px`,
            }}
          >
            <div className="sticky top-0 left-0 z-30 flex h-16 items-end border-r border-b border-border/40 bg-background/85 px-4 py-3 text-[11px] font-semibold tracking-widest text-muted-foreground uppercase backdrop-blur-md">
              {t("favoriteLabel")}
            </div>
            <div className="sticky top-0 z-20 h-16 border-b border-border/40 bg-background/85 backdrop-blur-md" />
            {activeModels.map((model) => (
              <div
                key={model.run_dir}
                className="sticky top-0 z-20 flex h-16 min-w-0 flex-col justify-end border-b border-border/40 bg-background/85 px-3 py-3 backdrop-blur-md"
              >
                <Link
                  href={`/models/${encodeURIComponent(model.run_dir)}`}
                  className="truncate text-[13px] font-semibold transition-colors hover:text-primary hover:underline"
                >
                  {model.name ?? model.run_dir}
                </Link>
                <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {getSceneColumnDescription(
                    buildVisibleComparisonXColumns(
                      model.x_columns,
                      showNsfw,
                    ),
                    getSyncedHeaderXIndex(model.run_dir),
                    locale,
                  )}
                </div>
              </div>
            ))}
            <div className="sticky top-0 z-20 h-16 border-b border-border/40 bg-background/85 backdrop-blur-md" />
            <div
              className="col-span-full"
              style={{ height: start * ROW_HEIGHT }}
              aria-hidden="true"
            />
            {visibleFavorites.map((favorite) => (
              <div key={favorite.style_key} className="contents">
                <div
                  data-favorite-entry={favorite.style_key}
                  className="sticky left-0 z-10 flex border-r border-b border-border/40 bg-background p-4"
                  style={{ height: ROW_HEIGHT }}
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <Link
                      href={`/favorites/${encodeURIComponent(favorite.style_key)}`}
                      className="line-clamp-4 text-sm leading-relaxed font-medium transition-colors hover:text-primary hover:underline"
                    >
                      {favorite.label}
                    </Link>
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {formatTime(favorite.created_at, locale)}
                    </p>
                    <div className="mt-auto flex flex-col items-start gap-2 pt-3">
                      <div className="flex max-w-full flex-wrap gap-x-2 gap-y-1">
                        {(slice?.placements[favorite.style_key] ?? [])
                          .slice(0, 2)
                          .map((placement) => (
                            <Link
                              key={placement.run_dir}
                              href={`/models/${encodeURIComponent(placement.run_dir)}#${placement.y_index + 1}`}
                              className="max-w-full truncate text-[10px] text-muted-foreground/70 transition-colors hover:text-muted-foreground hover:underline"
                            >
                              {models.find(
                                (model) => model.run_dir === placement.run_dir,
                              )?.name ?? placement.run_dir}
                            </Link>
                          ))}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[10px] text-muted-foreground/70 transition-colors hover:text-destructive"
                        onClick={() => void removeFavorite(favorite.style_key)}
                      >
                        <X className="mr-1 size-3" />
                        {t("remove")}
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="border-b border-border/40" />
                {activeModels.map((model) => {
                  const key = makeComparisonCellKey(
                    favorite.style_key,
                    model.run_dir,
                  );
                  const modelSliceCovered =
                    slice !== null && (coveredCellKeys?.has(key) ?? false);
                  const placement = modelSliceCovered
                    ? (slice?.placements[favorite.style_key] ?? []).find(
                        (item) => item.run_dir === model.run_dir,
                      )
                    : undefined;
                  const rawState = rows.get(`${rowVariantKey}|${key}`);
                  const state =
                    !modelSliceCovered && rawState?.status !== "error"
                      ? ({ status: "loading" } satisfies ComparisonRowState)
                      : resolveComparisonRowState(
                          slice === null ||
                            !modelSliceCovered ||
                            placement !== undefined,
                          rawState,
                        );
                  const row = state.status === "ready" ? state.row : null;
                  const slides = flattenRowSlides(row);
                  const rawIndex = resolveSlideRawIndex(key, model.run_dir);
                  const index = wrapSlideIndex(rawIndex, slides.length);
                  const access = modelSliceCovered
                    ? (slice?.access.find(
                        (item) => item.run_dir === model.run_dir,
                      ) ?? null)
                    : null;
                  const slide = slides[index] ?? null;
                  const blurhash = placement
                    ? slide
                      ? getComparisonBlurhash(
                          blurhashLookup,
                          model.run_dir,
                          placement.y_index,
                          slide.xIndex,
                          slide.batchIndex,
                          slide.item.blurhash,
                        )
                      : getComparisonPlaceholderBlurhash(
                          blurhashLookup,
                          model.run_dir,
                          placement.y_index,
                        )
                    : null;
                  const modelName = model.name ?? model.run_dir;
                  const rowJumpLabel = placement
                    ? t("jumpToModelRow", {
                        model: modelName,
                        row: placement.y_index + 1,
                      })
                    : null;
                  return (
                    <div
                      key={key}
                      className="border-b border-border/40 p-2.5"
                      style={{ height: ROW_HEIGHT }}
                    >
                      <div
                        data-testid="comparison-image-frame"
                        className="group relative h-full w-full overflow-hidden rounded-lg"
                      >
                        <ComparisonImage
                          state={state}
                          slide={slide}
                          access={access}
                          userId={userId}
                          onRefresh={async () => access}
                          alt={`${favorite.label} × ${modelName}`}
                          onClick={(triggerEl) => {
                            captureViewerOrigin(triggerEl);
                            setDialog({ key, index });
                          }}
                          blurhash={blurhash}
                        />
                        {placement && rowJumpLabel ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                asChild
                                size="icon-sm"
                                variant="secondary"
                                className="absolute top-1.5 right-1.5 z-10 rounded-full bg-background/80 shadow-sm backdrop-blur-sm"
                              >
                                <Link
                                  href={`/models/${encodeURIComponent(model.run_dir)}#${placement.y_index + 1}`}
                                  prefetch={false}
                                  aria-label={rowJumpLabel}
                                  title={rowJumpLabel}
                                >
                                  <ArrowUpRight
                                    className="size-3.5"
                                    aria-hidden="true"
                                  />
                                </Link>
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="left">
                              {rowJumpLabel}
                            </TooltipContent>
                          </Tooltip>
                        ) : null}
                        {slides.length ? (
                          <>
                            <Button
                              size="icon"
                              variant="secondary"
                              className="absolute top-1/2 left-1.5 size-7 -translate-y-1/2 rounded-full bg-background/75 opacity-100 shadow-sm backdrop-blur-sm transition-opacity md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
                              aria-label="Previous image"
                              onClick={() => shiftSlide(key, model.run_dir, -1)}
                            >
                              <ChevronLeft className="size-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="secondary"
                              className="absolute top-1/2 right-1.5 size-7 -translate-y-1/2 rounded-full bg-background/75 opacity-100 shadow-sm backdrop-blur-sm transition-opacity md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
                              aria-label="Next image"
                              onClick={() => shiftSlide(key, model.run_dir, 1)}
                            >
                              <ChevronRight className="size-3.5" />
                            </Button>
                            <span className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white/90 tabular-nums backdrop-blur-sm">
                              {index + 1}/{slides.length}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                <div className="border-b border-border/40" />
              </div>
            ))}
            <div
              className="col-span-full"
              style={{
                height:
                  Math.max(
                    0,
                    favorites.length - start - visibleFavorites.length,
                  ) * ROW_HEIGHT,
              }}
              aria-hidden="true"
            />
          </div>
            </div>
            </div>
          </main>
        </TooltipProvider>
      )}
      <FavoritesFullscreenViewer
        open={Boolean(dialog && dialogData)}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={dialogData?.title ?? ""}
        slides={dialogData?.slides ?? []}
        currentIndex={
          dialog && dialogData && dialogData.slides.length > 0
            ? wrapSlideIndex(dialog.index, dialogData.slides.length)
            : 0
        }
        onSelectIndex={(nextIndex) =>
          setDialog((current) =>
            current ? { ...current, index: nextIndex } : current,
          )
        }
        currentUserId={userId}
        access={dialogData?.access ?? null}
        onRefreshViewAccess={async () => dialogData?.access ?? null}
        onCloseAutoFocus={handleViewerCloseAutoFocus}
      />
    </>
  );
}
