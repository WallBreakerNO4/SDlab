"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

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
  getComparisonBlurhash,
  getComparisonPlaceholderBlurhash,
  type ComparisonBlurhashLookup,
  type ComparisonSyncMode,
} from "./comparison-matrix-utils";

import {
  ComparisonSyncControls,
  getMobileBrowseModeLabel,
} from "./comparison-sync-controls";
import {
  FAVORITES_MOBILE_MODE_ITEMS,
  buildFavoriteModelJumpHref,
  collectComparisonSceneXIndexes,
  collectReadyRowsByRunDir,
  getExactComparisonSceneDescription,
  makeComparisonCellKey,
  resolveSceneAlignedSlide,
  type FavoritesMobileBrowseMode,
} from "./mobile-browse-types";

export interface MobilePairComparisonFavoritesProps {
  locale: string;
  userId: string;
  showNsfw: boolean;
  favorites: readonly StyleComparisonFavorite[];
  models: readonly StyleComparisonModel[];
  completeModels: readonly StyleComparisonModel[];
  leftModel: StyleComparisonModel | null;
  rightModel: StyleComparisonModel | null;
  onSelectPairModel: (slot: 0 | 1, runDir: string) => void;
  onSwapPairModels: () => void;
  browseMode: FavoritesMobileBrowseMode;
  onBrowseModeChange: (mode: FavoritesMobileBrowseMode) => void;
  syncMode: ComparisonSyncMode;
  syncModeHydrated: boolean;
  onSyncModeChange: (nextMode: ComparisonSyncMode) => void;
  slice: StyleComparisonSliceResponse | null;
  rows: ReadonlyMap<string, ComparisonRowState>;
  rowVariantKey: string;
  coveredCellKeys?: ReadonlySet<string>;
  blurhashLookup: ComparisonBlurhashLookup;
  resolveSlideRawIndex: (cellKey: string, runDir: string) => number;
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
}

export function MobilePairComparisonFavorites({
  locale,
  userId,
  showNsfw,
  favorites,
  models,
  completeModels,
  leftModel,
  rightModel,
  onSelectPairModel,
  onSwapPairModels,
  browseMode,
  onBrowseModeChange,
  syncMode,
  syncModeHydrated,
  onSyncModeChange,
  slice,
  rows,
  rowVariantKey,
  coveredCellKeys,
  blurhashLookup,
  resolveSlideRawIndex,
  onShiftSlide,
  onOpenViewer,
  onRemoveFavorite,
  hasMore,
  onLoadMore,
  loadingMore = false,
  scrollContainerRef,
  onVisibleRangeChange,
}: MobilePairComparisonFavoritesProps) {
  const t = useTranslations("styleFavorites");
  const scrollFrameRef = useRef<number | null>(null);
  const lastStartIndexRef = useRef(-1);
  const pairRunDirs = useMemo(
    () =>
      [leftModel?.run_dir, rightModel?.run_dir].filter(
        (runDir): runDir is string => typeof runDir === "string",
      ),
    [leftModel, rightModel],
  );
  const readyRowsByRunDir = useMemo(
    () => collectReadyRowsByRunDir(rows, rowVariantKey, pairRunDirs),
    [pairRunDirs, rows, rowVariantKey],
  );
  const sharedSceneXIndexes = useMemo(
    () =>
      collectComparisonSceneXIndexes(
        [leftModel, rightModel],
        showNsfw,
        readyRowsByRunDir,
      ),
    [leftModel, readyRowsByRunDir, rightModel, showNsfw],
  );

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

  const renderModelMenu = (
    slot: 0 | 1,
    selectedModel: StyleComparisonModel | null,
    triggerTestId: string,
    selectLabel: string,
    align: "start" | "end",
  ) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid={triggerTestId}
          aria-label={selectLabel}
          className="min-h-11 w-full min-w-0 justify-between gap-1 px-2.5 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 truncate">
            {selectedModel?.name ?? selectedModel?.run_dir ?? selectLabel}
          </span>
          <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="w-[min(18rem,calc(100vw-2rem))]"
      >
        <DropdownMenuLabel>{selectLabel}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {models.map((model) => {
          const inProgress = isInProgressModel(model);
          return (
            <DropdownMenuCheckboxItem
              key={model.run_dir}
              checked={!inProgress && selectedModel?.run_dir === model.run_dir}
              disabled={inProgress}
              onCheckedChange={() => {
                if (!inProgress) onSelectPairModel(slot, model.run_dir);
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
  );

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
            {FAVORITES_MOBILE_MODE_ITEMS.map((item) => {
              const isActive = browseMode === item.mode;
              return (
                <Button
                  key={item.mode}
                  type="button"
                  size="sm"
                  variant={isActive ? "default" : "outline"}
                  className="min-h-11 shrink-0 focus-visible:ring-2 focus-visible:ring-ring"
                  aria-pressed={isActive}
                  disabled={!item.available}
                  onClick={() => onBrowseModeChange(item.mode)}
                >
                  {getMobileBrowseModeLabel(t, item.mode)}
                </Button>
              );
            })}
          </div>
          {hasInProgress ? <ComparisonInProgressNote /> : null}
          <div
            data-testid="favorites-mobile-pair-selector"
            className="mt-3 grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-1.5"
          >
            <div className="min-w-0">
              <p className="mb-1 text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
                {t("mobilePairModelALabel")}
              </p>
              {renderModelMenu(
                0,
                leftModel,
                "favorites-pair-model-a-trigger",
                t("mobilePairSelectModelA"),
                "start",
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              data-testid="favorites-pair-swap-button"
              aria-label={t("mobilePairSwapModels")}
              disabled={!leftModel || !rightModel}
              onClick={onSwapPairModels}
              className="min-h-11 min-w-11 shrink-0 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeftRight className="size-4" aria-hidden="true" />
            </Button>
            <div className="min-w-0">
              <p className="mb-1 text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
                {t("mobilePairModelBLabel")}
              </p>
              {renderModelMenu(
                1,
                rightModel,
                "favorites-pair-model-b-trigger",
                t("mobilePairSelectModelB"),
                "end",
              )}
            </div>
          </div>
          <ComparisonSyncControls
            syncMode={syncMode}
            syncModeHydrated={syncModeHydrated}
            onSyncModeChange={onSyncModeChange}
            touchFriendly
            className="mt-3"
          />
        </header>

        {completeModels.length === 0 ? (
          <p className="mt-4 rounded-lg border border-border/40 bg-muted/30 p-4 text-xs leading-relaxed text-muted-foreground">
            {t("mobileNoCompletedModels")}
          </p>
        ) : completeModels.length === 1 ? (
          <p
            data-testid="favorites-pair-insufficient-models"
            className="mt-4 rounded-lg border border-border/40 bg-muted/30 p-4 text-xs leading-relaxed text-muted-foreground"
          >
            {t("mobilePairNeedTwoModels")}
          </p>
        ) : null}

        <div
          data-testid="favorites-mobile-list"
          className="mt-4 flex min-w-0 flex-col gap-4"
        >
          {favorites.map((favorite) => {
            const detailHref = `/favorites/${encodeURIComponent(favorite.style_key)}`;
            const pairSlots = (
              [
                { slot: "left" as const, model: leftModel },
                { slot: "right" as const, model: rightModel },
              ] as const
            ).filter(
              (
                entry,
              ): entry is {
                slot: "left" | "right";
                model: StyleComparisonModel;
              } => entry.model !== null,
            );

            return (
              <article
                key={favorite.style_key}
                data-testid="favorites-mobile-card"
                data-favorite-entry={favorite.style_key}
                data-style-key={favorite.style_key}
                className="min-w-0 rounded-xl border border-border/50 bg-card p-2.5 sm:p-3"
              >
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <Link
                    href={detailHref}
                    className="inline-block min-w-0 max-w-full break-words text-sm leading-relaxed font-medium transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {favorite.label}
                  </Link>
                  <div className="flex min-w-0 flex-wrap items-center gap-1">
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="min-h-11 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Link href={detailHref}>
                        {t("mobileViewSceneDetails")}
                      </Link>
                    </Button>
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
                </div>

                {pairSlots.length > 0 ? (
                  <div
                    data-testid="favorites-pair-grid"
                    className="mt-2.5 grid min-w-0 grid-cols-2 gap-2"
                  >
                    {pairSlots.map(({ slot, model }) => {
                      const modelName = model.name ?? model.run_dir;
                      const otherModel =
                        slot === "left" ? rightModel : leftModel;
                      const cellKey = makeComparisonCellKey(
                        favorite.style_key,
                        model.run_dir,
                      );
                      const sliceCovered =
                        slice !== null &&
                        (coveredCellKeys?.has(cellKey) ?? false);
                      const placement = sliceCovered
                        ? (slice?.placements[favorite.style_key] ?? []).find(
                            (item) => item.run_dir === model.run_dir,
                          )
                        : undefined;
                      const rawState = rows.get(`${rowVariantKey}|${cellKey}`);
                      const state: ComparisonRowState =
                        !sliceCovered && rawState?.status !== "error"
                          ? { status: "loading" }
                          : resolveComparisonRowState(
                              slice === null ||
                                !sliceCovered ||
                                placement !== undefined,
                              rawState,
                            );
                      const row = state.status === "ready" ? state.row : null;
                      const slides = flattenRowSlides(row);
                      const rawSceneIndex = resolveSlideRawIndex(
                        cellKey,
                        model.run_dir,
                      );
                      const modelSceneXIndexes = collectComparisonSceneXIndexes(
                        [model],
                        showNsfw,
                        readyRowsByRunDir,
                      );
                      const sceneIndexes = sharedSceneXIndexes.length
                        ? sharedSceneXIndexes
                        : modelSceneXIndexes;
                      const aligned = resolveSceneAlignedSlide(
                        slides,
                        sceneIndexes,
                        rawSceneIndex,
                      );
                      const slide = aligned.slide;
                      const targetSceneX = aligned.targetXIndex;
                      const access = sliceCovered
                        ? (slice?.access.find(
                            (item) => item.run_dir === model.run_dir,
                          ) ?? null)
                        : null;
                      const sceneDesc = getExactComparisonSceneDescription(
                        model.x_columns.filter(
                          (column) => showNsfw || column.type !== "nsfw",
                        ),
                        otherModel ? [otherModel, model] : [model],
                        targetSceneX,
                        showNsfw,
                        locale,
                      );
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

                      return (
                        <div
                          key={`${favorite.style_key}|${slot}`}
                          data-testid="favorites-pair-slot"
                          data-pair-slot={slot}
                          data-run-dir={model.run_dir}
                          data-style-key={favorite.style_key}
                          data-scene-x={
                            targetSceneX !== null ? String(targetSceneX) : ""
                          }
                          className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border/40 bg-background/60 p-1.5"
                        >
                          <Link
                            href={`/models/${encodeURIComponent(model.run_dir)}`}
                            data-testid="favorites-pair-model-name"
                            className="block min-w-0 truncate text-xs font-semibold transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {modelName}
                          </Link>
                          {placement ? (
                            <Link
                              href={buildFavoriteModelJumpHref(
                                model.run_dir,
                                placement.y_index,
                              )}
                              data-testid="favorites-pair-jump-link"
                              aria-label={t("jumpToModelRow", {
                                model: modelName,
                                row: placement.y_index + 1,
                              })}
                              className="inline-flex min-h-11 min-w-0 max-w-full items-center gap-1 self-start rounded-md px-1.5 text-[11px] text-muted-foreground hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span
                                data-testid="favorites-pair-line-badge"
                                className="truncate"
                              >
                                {t("lineNumberBadge", {
                                  line: placement.y_index + 1,
                                })}
                              </span>
                              <ArrowUpRight
                                className="size-3 shrink-0"
                                aria-hidden="true"
                              />
                            </Link>
                          ) : null}
                          <p
                            data-testid="favorites-pair-scene-label"
                            data-scene-x={
                              targetSceneX !== null ? String(targetSceneX) : ""
                            }
                            className="min-h-[1rem] truncate text-[11px] text-muted-foreground"
                          >
                            {sceneDesc}
                          </p>
                          <div
                            data-testid="favorites-pair-image-frame"
                            className="relative aspect-[13/19] w-full overflow-hidden rounded-md bg-muted/30"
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
                                data-testid="favorites-pair-image-trigger"
                                aria-label={t("mobileOpenImageWithModel", {
                                  label: favorite.label,
                                  model: modelName,
                                })}
                                onClick={(event) =>
                                  onOpenViewer(
                                    favorite.style_key,
                                    model.run_dir,
                                    aligned.flatSlideIndex,
                                    event.currentTarget,
                                  )
                                }
                                className="relative block size-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <GridImage
                                  thumbVariants={slide.item.thumb}
                                  blurhash={blurhash}
                                  alt={`${favorite.label} × ${modelName}`}
                                  currentUserId={userId}
                                  grant={access?.grant ?? null}
                                  privateProof={
                                    slide.item.private_key_proof ?? null
                                  }
                                  onRefreshViewAccess={async () => access}
                                />
                              </button>
                            ) : (
                              <div
                                data-state={
                                  state.status === "ready"
                                    ? "missing"
                                    : state.status
                                }
                                data-scene-x={
                                  targetSceneX !== null
                                    ? String(targetSceneX)
                                    : ""
                                }
                                className="flex h-full min-h-28 items-center justify-center text-[11px] text-muted-foreground/50"
                              >
                                {t("noImage")}
                              </div>
                            )}
                          </div>
                          {aligned.totalScenes > 1 ? (
                            <div className="flex min-w-0 items-center justify-between gap-0.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                data-testid="favorites-pair-prev-slide"
                                className="size-11 shrink-0 p-0 focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={t("previousSlide")}
                                onClick={() =>
                                  onShiftSlide(
                                    favorite.style_key,
                                    model.run_dir,
                                    aligned.totalScenes,
                                    -1,
                                  )
                                }
                              >
                                <ChevronLeft
                                  className="size-4"
                                  aria-hidden="true"
                                />
                              </Button>
                              <span
                                data-testid="favorites-pair-slide-counter"
                                className="min-w-0 truncate text-center text-[11px] text-muted-foreground tabular-nums"
                              >
                                {`${aligned.scenePosition + 1}/${aligned.totalScenes}`}
                              </span>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                data-testid="favorites-pair-next-slide"
                                className="size-11 shrink-0 p-0 focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={t("nextSlide")}
                                onClick={() =>
                                  onShiftSlide(
                                    favorite.style_key,
                                    model.run_dir,
                                    aligned.totalScenes,
                                    1,
                                  )
                                }
                              >
                                <ChevronRight
                                  className="size-4"
                                  aria-hidden="true"
                                />
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                    {pairSlots.length === 1 ? (
                      <div
                        data-testid="favorites-pair-slot-empty"
                        data-pair-slot={leftModel ? "right" : "left"}
                        className="flex min-h-32 min-w-0 items-center justify-center rounded-lg border border-dashed border-border/40 bg-background/40 p-2 text-center text-[11px] leading-snug text-muted-foreground"
                      >
                        {t("mobilePairNeedTwoModels")}
                      </div>
                    ) : null}
                  </div>
                ) : null}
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

export default MobilePairComparisonFavorites;
