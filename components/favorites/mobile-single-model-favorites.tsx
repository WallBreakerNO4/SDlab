"use client";

import { useCallback, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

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
import { Link } from "@/i18n/navigation";
import {
  flattenRowSlides,
  isInProgressModel,
  type StyleComparisonFavorite,
  type StyleComparisonModel,
  type StyleComparisonSliceResponse,
} from "@/lib/style-comparison";
import {
  resolveComparisonRowState,
  type ComparisonRowState,
} from "./comparison-loader";
import { ComparisonInProgressNote } from "./comparison-in-progress-note";
import {
  buildVisibleComparisonXColumns,
  getComparisonBlurhash,
  getComparisonPlaceholderBlurhash,
  getSceneColumnDescription,
  wrapSlideIndex,
  type ComparisonBlurhashLookup,
} from "./comparison-matrix-utils";
import { getMobileBrowseModeLabel } from "./comparison-sync-controls";
import {
  FAVORITES_MOBILE_MODE_ITEMS,
  buildFavoriteModelJumpHref,
  makeComparisonCellKey,
  type FavoritesMobileBrowseMode,
  type FavoritesMobileModeItem,
} from "./mobile-browse-types";

type BlurhashLookupInput = ComparisonBlurhashLookup | ReadonlyMap<string, string>;

function isComparisonBlurhashLookup(
  value: BlurhashLookupInput,
): value is ComparisonBlurhashLookup {
  return (
    typeof value === "object" &&
    value !== null &&
    "byImage" in value &&
    "firstByPlacement" in value &&
    "firstByX" in value
  );
}

function resolveSlideBlurhash(
  lookup: BlurhashLookupInput,
  runDir: string,
  yIndex: number,
  xIndex: number,
  batchIndex: number,
  rowBlurhash: string | null,
): string | null {
  if (isComparisonBlurhashLookup(lookup)) {
    return getComparisonBlurhash(
      lookup,
      runDir,
      yIndex,
      xIndex,
      batchIndex,
      rowBlurhash,
    );
  }
  return (
    rowBlurhash ??
    lookup.get(`${runDir}|${yIndex}|${xIndex}|${batchIndex}`) ??
    lookup.get(`${runDir}:${yIndex}:${xIndex}:${batchIndex}`) ??
    null
  );
}

function resolvePlaceholderBlurhash(
  lookup: BlurhashLookupInput,
  runDir: string,
  yIndex: number,
): string | null {
  if (isComparisonBlurhashLookup(lookup)) {
    return getComparisonPlaceholderBlurhash(lookup, runDir, yIndex);
  }
  return lookup.get(`${runDir}|${yIndex}`) ?? lookup.get(`${runDir}:${yIndex}`) ?? null;
}

export function MobileSingleModelFavorites({
  locale,
  userId,
  showNsfw,
  favorites,
  models,
  completeModels,
  selectedModel,
  onSelectModel,
  browseMode,
  onBrowseModeChange,
  slice,
  rows,
  rowVariantKey,
  coveredCellKeys,
  blurhashLookup,
  slideIndexes,
  onShiftSlide,
  onOpenViewer,
  onRemoveFavorite,
  hasMore,
  onLoadMore,
  loadingMore = false,
  scrollContainerRef,
  onVisibleRangeChange,
}: {
  locale: string;
  userId: string;
  showNsfw: boolean;
  favorites: readonly StyleComparisonFavorite[];
  models: readonly StyleComparisonModel[];
  completeModels: readonly StyleComparisonModel[];
  selectedModel: StyleComparisonModel | null;
  onSelectModel: (runDir: string) => void;
  browseMode: FavoritesMobileBrowseMode;
  onBrowseModeChange?: (mode: FavoritesMobileBrowseMode) => void;
  slice: StyleComparisonSliceResponse | null;
  rows: ReadonlyMap<string, ComparisonRowState>;
  rowVariantKey: string;
  coveredCellKeys?: ReadonlySet<string>;
  blurhashLookup: BlurhashLookupInput;
  slideIndexes: Readonly<Record<string, number>>;
  onShiftSlide: (
    favoriteKey: string,
    runDir: string,
    slideCount: number,
    delta: number,
  ) => void;
  onOpenViewer: (
    favoriteKey: string,
    runDir: string,
    slideIndex: number,
    triggerEl: HTMLButtonElement | null,
  ) => void;
  onRemoveFavorite: (styleKey: string) => void;
  hasMore: boolean;
  onLoadMore: () => void;
  loadingMore?: boolean;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onVisibleRangeChange?: (startIndex: number) => void;
}) {
  const t = useTranslations("styleFavorites");
  const scrollFrameRef = useRef<number | null>(null);
  const lastStartIndexRef = useRef(-1);

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) {
        cancelAnimationFrame(scrollFrameRef.current);
        scrollFrameRef.current = null;
      }
    },
    [],
  );

  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current !== null) return;
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      const container = scrollContainerRef.current;
      if (!container) return;
      const cards = container.querySelectorAll<HTMLElement>(
        '[data-testid="favorites-mobile-card"]',
      );
      if (!cards.length) return;
      const containerTop = container.getBoundingClientRect().top;
      let startIndex = cards.length - 1;
      for (let index = 0; index < cards.length; index += 1) {
        const rect = cards[index].getBoundingClientRect();
        if (rect.bottom > containerTop) {
          startIndex = index;
          break;
        }
      }
      if (startIndex !== lastStartIndexRef.current) {
        lastStartIndexRef.current = startIndex;
        onVisibleRangeChange?.(startIndex);
      }
    });
  }, [onVisibleRangeChange, scrollContainerRef]);

  const hasInProgress = models.some(isInProgressModel);
  const selectedRunDir = selectedModel?.run_dir ?? null;
  const xColumns = selectedModel
    ? buildVisibleComparisonXColumns(selectedModel.x_columns, showNsfw)
    : [];

  return (
    <div
      ref={scrollContainerRef}
      data-testid="favorites-mobile-scroll"
      onScroll={handleScroll}
      className="flex h-full min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto flex w-full min-w-0 max-w-2xl flex-col px-3 pt-4">
        <header
          data-testid="favorites-mobile-header"
          className="min-w-0 border-b border-border/40 pb-4"
        >
          <h1 className="break-words text-lg font-semibold tracking-tight">
            {t("comparisonTitle")}
          </h1>
          <p className="mt-1 max-w-2xl break-words text-xs leading-relaxed text-muted-foreground">
            {t("comparisonDescription")}
          </p>
          <p
            data-testid="favorites-mobile-summary"
            className="mt-3 text-xs leading-relaxed text-muted-foreground"
          >
            {t("mobileStatsSummary", {
              favoritesCount: favorites.length,
              modelsCount: completeModels.length,
            })}
          </p>
          <div
            data-testid="favorites-mobile-mode-bar"
            role="group"
            aria-label={t("mobileBrowseModeLabel")}
            className="mt-3 flex min-w-0 max-w-full flex-wrap items-center gap-2"
          >
            {(
              FAVORITES_MOBILE_MODE_ITEMS as readonly FavoritesMobileModeItem[]
            ).map((item) => {
              const { mode } = item;
              const isActive = browseMode === mode;
              return (
                <Button
                  key={mode}
                  type="button"
                  size="sm"
                  variant={isActive ? "default" : "outline"}
                  className="min-h-11 shrink-0 focus-visible:ring-2 focus-visible:ring-ring"
                  aria-pressed={isActive}
                  disabled={
                    !item.available || (!onBrowseModeChange && !isActive)
                  }
                  onClick={() => onBrowseModeChange?.(mode)}
                >
                  {getMobileBrowseModeLabel(t, mode)}
                </Button>
              );
            })}
          </div>
          {hasInProgress ? <ComparisonInProgressNote /> : null}
          <div
            data-testid="favorites-mobile-model-switcher"
            className="mt-3 min-w-0"
          >
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
                  {t("mobileActiveModelLabel")}
                </p>
                <p className="mt-0.5 truncate text-sm font-semibold">
                  {selectedModel
                    ? (selectedModel.name ?? selectedModel.run_dir)
                    : t("mobileSelectModel")}
                </p>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 shrink-0 gap-2 focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={t("mobileSelectModel")}
                    data-testid="favorites-mobile-model-menu-trigger"
                  >
                    <ChevronDown className="size-4" aria-hidden="true" />
                    {t("mobileSelectModel")}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="max-w-[min(20rem,calc(100vw-2rem))]"
                >
                  <DropdownMenuLabel>{t("mobileSelectModel")}</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {models.map((model) => {
                    const inProgress = isInProgressModel(model);
                    return (
                      <DropdownMenuCheckboxItem
                        key={model.run_dir}
                        checked={
                          !inProgress && selectedRunDir === model.run_dir
                        }
                        disabled={inProgress}
                        onCheckedChange={() => {
                          if (!inProgress) onSelectModel(model.run_dir);
                        }}
                        className="min-h-11 min-w-0"
                      >
                        <span className="min-w-0 truncate">
                          {model.name ?? model.run_dir}
                        </span>
                        {inProgress ? (
                          <Badge
                            variant="outline"
                            data-testid="comparison-model-status-badge"
                            className="ml-auto shrink-0 rounded-none border-primary/30 px-1.5 font-mono text-[10px] tracking-[0.2em] text-primary"
                          >
                            {t("modelInProgress")}
                          </Badge>
                        ) : null}
                      </DropdownMenuCheckboxItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {completeModels.length > 1 ? (
              <div
                data-testid="favorites-mobile-model-strip"
                className="mt-2 min-w-0 max-w-full overflow-x-auto"
              >
                <div className="flex w-max gap-2 pb-1">
                  {completeModels.map((model) => {
                    const active = selectedRunDir === model.run_dir;
                    return (
                      <Button
                        key={model.run_dir}
                        type="button"
                        size="sm"
                        variant={active ? "default" : "outline"}
                        className="min-h-11 max-w-[14rem] shrink-0 focus-visible:ring-2 focus-visible:ring-ring"
                        aria-pressed={active}
                        data-testid="favorites-mobile-model-option"
                        data-run-dir={model.run_dir}
                        onClick={() => onSelectModel(model.run_dir)}
                      >
                        <span className="truncate">
                          {model.name ?? model.run_dir}
                        </span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </header>

        {completeModels.length === 0 ? (
          <p className="mt-4 rounded-lg border border-border/40 bg-muted/30 p-4 text-xs leading-relaxed text-muted-foreground">
            {t("mobileNoCompletedModels")}
          </p>
        ) : null}

        <div
          data-testid="favorites-mobile-list"
          className="mt-4 flex min-w-0 flex-col gap-4"
        >
          {favorites.map((favorite) => {
            const cellKey =
              selectedRunDir !== null
                ? makeComparisonCellKey(favorite.style_key, selectedRunDir)
                : null;
            const sliceCovered =
              cellKey !== null && (coveredCellKeys?.has(cellKey) ?? false);
            const placement =
              sliceCovered && selectedRunDir
                ? (slice?.placements[favorite.style_key] ?? []).find(
                    (item) => item.run_dir === selectedRunDir,
                  )
                : undefined;
            const state =
              selectedRunDir !== null
                ? resolveComparisonRowState(
                    // 未覆盖的窗口等同 slice 尚未返回，保持 loading 而非 missing。
                    slice === null || !sliceCovered || placement !== undefined,
                    rows.get(`${rowVariantKey}|${cellKey}`),
                  )
                : ({ status: "missing" } satisfies ComparisonRowState);
            const row = state.status === "ready" ? state.row : null;
            const slides = flattenRowSlides(row);
            const rawIndex =
              cellKey !== null ? (slideIndexes[cellKey] ?? 0) : 0;
            const index = wrapSlideIndex(rawIndex, slides.length);
            const slide = slides[index] ?? null;
            const access =
              sliceCovered && selectedRunDir !== null
                ? (slice?.access.find(
                    (item) => item.run_dir === selectedRunDir,
                  ) ?? null)
                : null;
            const blurhash = placement
              ? slide
                ? resolveSlideBlurhash(
                    blurhashLookup,
                    placement.run_dir,
                    placement.y_index,
                    slide.xIndex,
                    slide.batchIndex,
                    slide.item.blurhash,
                  )
                : resolvePlaceholderBlurhash(
                    blurhashLookup,
                    placement.run_dir,
                    placement.y_index,
                  )
              : null;
            const sceneDescription = placement
              ? getSceneColumnDescription(
                  xColumns,
                  slide?.xIndex ?? null,
                  locale,
                )
              : "";
            const modelName = selectedModel
              ? (selectedModel.name ?? selectedModel.run_dir)
              : "";
            const detailHref = `/favorites/${encodeURIComponent(favorite.style_key)}`;

            return (
              <article
                key={favorite.style_key}
                data-testid="favorites-mobile-card"
                data-favorite-entry={favorite.style_key}
                data-style-key={favorite.style_key}
                className="min-w-0 rounded-xl border border-border/40 bg-card/40 p-3"
              >
                <div className="min-w-0">
                  <Link
                    href={detailHref}
                    className="inline-block min-w-0 max-w-full break-words text-sm leading-relaxed font-medium transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {favorite.label}
                  </Link>
                  {placement ? (
                    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
                      <span
                        data-testid="favorites-mobile-line-badge"
                        className="shrink-0 border border-border/60 px-1.5 py-0.5 text-[10px] font-mono tracking-[0.15em] text-muted-foreground"
                      >
                        {t("lineNumberBadge", { line: placement.y_index + 1 })}
                      </span>
                      {sceneDescription ? (
                        <span className="min-w-0 break-words text-[11px] leading-snug text-muted-foreground">
                          {sceneDescription}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {selectedModel && selectedRunDir !== null ? (
                  <>
                    <div
                      data-testid="favorites-mobile-image-frame"
                      className="relative mx-auto mt-3 aspect-[13/19] w-full max-w-sm overflow-hidden rounded-lg bg-muted/40"
                    >
                      {state.status === "loading" ? (
                        blurhash ? (
                          <BlurhashCanvas
                            blurhash={blurhash}
                            className="h-full w-full object-cover blur-md"
                          />
                        ) : (
                          <div
                            data-testid="comparison-image-skeleton"
                            data-state="loading"
                            className="h-full w-full animate-pulse rounded-lg bg-muted/60"
                          />
                        )
                      ) : state.status === "ready" && slide ? (
                        <button
                          type="button"
                          onClick={(event) =>
                            onOpenViewer(
                              favorite.style_key,
                              selectedRunDir,
                              index,
                              event.currentTarget,
                            )
                          }
                          aria-label={t("mobileOpenImage", {
                            label: favorite.label,
                          })}
                          data-testid="favorites-mobile-image-trigger"
                          className="block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <GridImage
                            thumbVariants={slide.item.thumb}
                            blurhash={blurhash}
                            alt={`${favorite.label} × ${modelName}`}
                            currentUserId={userId}
                            grant={access?.grant ?? null}
                            privateProof={slide.item.private_key_proof ?? null}
                            onRefreshViewAccess={async () => access}
                          />
                        </button>
                      ) : (
                        <div
                          data-state={
                            state.status === "ready" ? "missing" : state.status
                          }
                          className="flex h-full min-h-28 items-center justify-center text-[11px] text-muted-foreground/50"
                        >
                          {t("noImage")}
                        </div>
                      )}
                    </div>
                    {slides.length > 1 && cellKey !== null ? (
                      <div className="mx-auto mt-2 flex max-w-sm items-center justify-between gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="min-h-11 min-w-11 focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label={t("previousSlide")}
                          onClick={() =>
                            onShiftSlide(
                              favorite.style_key,
                              selectedRunDir,
                              slides.length,
                              -1,
                            )
                          }
                        >
                          <ChevronLeft className="size-4" aria-hidden="true" />
                        </Button>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {index + 1} / {slides.length}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="min-h-11 min-w-11 focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label={t("nextSlide")}
                          onClick={() =>
                            onShiftSlide(
                              favorite.style_key,
                              selectedRunDir,
                              slides.length,
                              1,
                            )
                          }
                        >
                          <ChevronRight className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </>
                ) : null}

                <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="min-h-11 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Link href={detailHref}>{t("mobileViewSceneDetails")}</Link>
                  </Button>
                  {placement && selectedModel ? (
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="min-h-11 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Link
                        href={buildFavoriteModelJumpHref(
                          selectedModel.run_dir,
                          placement.y_index,
                        )}
                        aria-label={t("jumpToModelRow", {
                          model: modelName,
                          row: placement.y_index + 1,
                        })}
                        data-testid="favorites-mobile-jump-link"
                      >
                        {t("jumpToModelRow", {
                          model: modelName,
                          row: placement.y_index + 1,
                        })}
                      </Link>
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11 text-muted-foreground transition-colors hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => onRemoveFavorite(favorite.style_key)}
                  >
                    {t("remove")}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>

        {hasMore ? (
          <Button
            type="button"
            variant="outline"
            className="mt-4 min-h-11 w-full focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onLoadMore}
            disabled={loadingMore}
          >
            {t("loadMore")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export default MobileSingleModelFavorites;
