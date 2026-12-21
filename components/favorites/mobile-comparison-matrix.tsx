"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  X,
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
  getMobileBrowseModeShortLabel,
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

export const MOBILE_MATRIX_ROW_HEIGHT = 280;
export const MOBILE_MATRIX_HEADER_HEIGHT = 48;
export const MOBILE_MATRIX_MODEL_COLUMN_WIDTH = 176;
export const MOBILE_MATRIX_NARROW_PROMPT_WIDTH = 124;
export const MOBILE_MATRIX_WIDE_PROMPT_WIDTH = 164;

export interface MobileComparisonMatrixProps {
  locale: string;
  userId: string;
  showNsfw: boolean;
  favorites: readonly StyleComparisonFavorite[];
  visibleFavorites: readonly StyleComparisonFavorite[];
  start: number;
  models: readonly StyleComparisonModel[];
  completeModels: readonly StyleComparisonModel[];
  visibleModels: readonly StyleComparisonModel[];
  activeModels: readonly StyleComparisonModel[];
  hidden: ReadonlySet<string>;
  onToggleHidden: (runDir: string) => void;
  horizontalWindow: { startIndex: number; endIndex: number };
  promptColumnWidth: number;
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
  getSyncedHeaderXIndex: (runDir: string) => number | null;
  onShiftSlide: (key: string, runDir: string, delta: number) => void;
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
  onScrollMatrix: (element: HTMLDivElement) => void;
}

export function MobileComparisonMatrix({
  locale,
  userId,
  showNsfw,
  favorites,
  visibleFavorites,
  start,
  models,
  completeModels,
  visibleModels,
  activeModels,
  hidden,
  onToggleHidden,
  horizontalWindow,
  promptColumnWidth,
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
  getSyncedHeaderXIndex,
  onShiftSlide,
  onOpenViewer,
  onRemoveFavorite,
  hasMore,
  onLoadMore,
  loadingMore = false,
  scrollContainerRef,
  onScrollMatrix,
}: MobileComparisonMatrixProps) {
  const t = useTranslations("styleFavorites");
  const hasInProgress = models.some(isInProgressModel);
  const readyRowsByRunDir = useMemo(
    () =>
      collectReadyRowsByRunDir(
        rows,
        rowVariantKey,
        visibleModels.map((model) => model.run_dir),
      ),
    [rows, rowVariantKey, visibleModels],
  );
  const sharedSceneXIndexes = useMemo(
    () =>
      collectComparisonSceneXIndexes(
        visibleModels,
        showNsfw,
        readyRowsByRunDir,
      ),
    [readyRowsByRunDir, showNsfw, visibleModels],
  );
  const leftModelSpacer =
    horizontalWindow.startIndex * MOBILE_MATRIX_MODEL_COLUMN_WIDTH;
  const rightModelSpacer =
    (visibleModels.length - horizontalWindow.endIndex) *
    MOBILE_MATRIX_MODEL_COLUMN_WIDTH;
  const matrixWidth =
    promptColumnWidth + visibleModels.length * MOBILE_MATRIX_MODEL_COLUMN_WIDTH;
  const hasVisibleModels = visibleModels.length > 0;

  return (
    <div
      data-hide-mobile-footer="true"
      className="flex h-full min-h-0 w-full max-w-full flex-1 flex-col overflow-x-hidden overflow-y-hidden [@media(max-height:500px)]:overflow-y-auto"
    >
      <header
        data-testid="favorites-mobile-header"
        className="min-w-0 max-w-full shrink-0 border-b border-border/40 px-2 py-0.5"
      >
        <div className="flex min-h-9 min-w-0 max-w-full items-center gap-2">
          <div className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
            <h1 className="shrink-0 truncate text-sm font-semibold tracking-tight">
              {t("comparisonTitle")}
            </h1>
            <p
              data-testid="favorites-mobile-summary"
              className="min-w-0 truncate text-[10px] leading-none text-muted-foreground"
            >
              {t("mobileStatsSummary", {
                favoritesCount: favorites.length,
                modelsCount: completeModels.length,
              })}
            </p>
          </div>
          <div
            data-testid="favorites-mobile-mode-bar"
            role="group"
            aria-label={t("mobileBrowseModeLabel")}
            className="flex shrink-0 items-center gap-1"
          >
            {FAVORITES_MOBILE_MODE_ITEMS.map((item) => {
              const isActive = browseMode === item.mode;
              return (
                <Button
                  key={item.mode}
                  type="button"
                  size="sm"
                  variant={isActive ? "default" : "outline"}
                  className="h-9 min-h-9 shrink-0 px-2 text-[11px] focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={getMobileBrowseModeLabel(t, item.mode)}
                  aria-pressed={isActive}
                  disabled={!item.available}
                  onClick={() => onBrowseModeChange(item.mode)}
                >
                  {getMobileBrowseModeShortLabel(t, item.mode)}
                </Button>
              );
            })}
          </div>
        </div>
        {hasInProgress ? (
          <ComparisonInProgressNote className="mt-0.5 truncate text-[10px] leading-none" />
        ) : null}
        <div className="mt-1 flex min-h-9 min-w-0 max-w-full flex-nowrap items-center gap-1">
          <ComparisonSyncControls
            syncMode={syncMode}
            syncModeHydrated={syncModeHydrated}
            onSyncModeChange={onSyncModeChange}
            touchFriendly
            compact
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="favorites-mobile-matrix-model-menu-trigger"
                className="h-9 min-h-9 min-w-0 flex-1 justify-start gap-1 px-1.5 text-[11px] focus-visible:ring-2 focus-visible:ring-ring"
              >
                <SlidersHorizontal
                  className="size-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate">
                  {t("visibleModels", { count: visibleModels.length })}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] w-[min(18rem,calc(100vw-2rem))]"
            >
              <DropdownMenuLabel>{t("modelSelector")}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {models.map((model) => {
                const inProgress = isInProgressModel(model);
                return (
                  <DropdownMenuCheckboxItem
                    key={model.run_dir}
                    checked={!inProgress && !hidden.has(model.run_dir)}
                    disabled={inProgress}
                    onCheckedChange={() => {
                      if (!inProgress) onToggleHidden(model.run_dir);
                    }}
                    onSelect={(event) => event.preventDefault()}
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
          {hasMore ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 min-h-9 shrink-0 px-2 text-[11px] whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onLoadMore}
              disabled={loadingMore}
            >
              {t("loadMore")}
            </Button>
          ) : null}
        </div>
      </header>
      <div
        ref={scrollContainerRef}
        data-testid="comparison-matrix-scroll"
        onScroll={(event) => onScrollMatrix(event.currentTarget)}
        className="min-h-[240px] w-full max-w-full flex-1 overflow-auto overscroll-contain bg-background pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {!hasVisibleModels ? (
          <div className="flex min-h-[240px] items-center justify-center px-4 text-center text-xs leading-relaxed text-muted-foreground">
            {completeModels.length === 0
              ? t("mobileNoCompletedModels")
              : t("noAvailableModels")}
          </div>
        ) : (
          <div
            className="grid"
            style={{
              minWidth: matrixWidth,
              gridTemplateColumns: `${promptColumnWidth}px ${leftModelSpacer}px repeat(${activeModels.length}, ${MOBILE_MATRIX_MODEL_COLUMN_WIDTH}px) ${rightModelSpacer}px`,
            }}
          >
            <div
              className="sticky top-0 left-0 z-30 flex items-end border-r border-b border-border/40 bg-background/85 px-2 py-1.5 text-[10px] font-semibold tracking-widest text-muted-foreground uppercase backdrop-blur-md"
              style={{ height: MOBILE_MATRIX_HEADER_HEIGHT }}
            >
              {t("favoriteLabel")}
            </div>
            <div
              className="sticky top-0 z-20 border-b border-border/40 bg-background/85 backdrop-blur-md"
              style={{ height: MOBILE_MATRIX_HEADER_HEIGHT }}
            />
            {activeModels.map((model) => (
              <div
                key={model.run_dir}
                data-testid="comparison-matrix-model-header"
                data-run-dir={model.run_dir}
                className="sticky top-0 z-20 flex min-w-0 flex-col justify-end border-b border-border/40 bg-background/85 px-2 py-1.5 backdrop-blur-md"
                style={{ height: MOBILE_MATRIX_HEADER_HEIGHT }}
              >
                <Link
                  href={`/models/${encodeURIComponent(model.run_dir)}`}
                  className="truncate text-xs font-semibold transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {model.name ?? model.run_dir}
                </Link>
                <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {getExactComparisonSceneDescription(
                    model.x_columns.filter(
                      (column) => showNsfw || column.type !== "nsfw",
                    ),
                    [
                      ...visibleModels.filter(
                        (item) => item.run_dir !== model.run_dir,
                      ),
                      model,
                    ],
                    getSyncedHeaderXIndex(model.run_dir),
                    showNsfw,
                    locale,
                  )}
                </div>
              </div>
            ))}
            <div
              className="sticky top-0 z-20 border-b border-border/40 bg-background/85 backdrop-blur-md"
              style={{ height: MOBILE_MATRIX_HEADER_HEIGHT }}
            />
            <div
              className="col-span-full"
              style={{ height: start * MOBILE_MATRIX_ROW_HEIGHT }}
              aria-hidden="true"
            />
            {visibleFavorites.map((favorite) => {
              const detailHref = `/favorites/${encodeURIComponent(favorite.style_key)}`;
              return (
                <div key={favorite.style_key} className="contents">
                  <div
                    data-favorite-entry={favorite.style_key}
                    data-testid="favorites-matrix-row-header"
                    className="sticky left-0 z-10 flex min-w-0 flex-col border-r border-b border-border/40 bg-background p-2"
                    style={{ height: MOBILE_MATRIX_ROW_HEIGHT }}
                  >
                    <Link
                      href={detailHref}
                      className="line-clamp-4 min-w-0 break-words text-xs leading-relaxed font-medium transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {favorite.label}
                    </Link>
                    <div className="mt-auto flex min-w-0 flex-col items-start gap-1 pt-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-11 h-auto w-full max-w-full justify-start whitespace-normal px-1.5 py-1 text-left text-[11px] leading-snug text-muted-foreground transition-colors hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => onRemoveFavorite(favorite.style_key)}
                      >
                        <X
                          className="mr-1 size-3 shrink-0"
                          aria-hidden="true"
                        />
                        {t("remove")}
                      </Button>
                    </div>
                  </div>
                  <div
                    className="border-b border-border/40"
                    style={{ height: MOBILE_MATRIX_ROW_HEIGHT }}
                  />
                  {activeModels.map((model) => {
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
                    const aligned = resolveSceneAlignedSlide(
                      slides,
                      sharedSceneXIndexes,
                      rawSceneIndex,
                    );
                    const slide = aligned.slide;
                    const access = sliceCovered
                      ? (slice?.access.find(
                          (item) => item.run_dir === model.run_dir,
                        ) ?? null)
                      : null;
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
                        key={cellKey}
                        className="min-w-0 border-b border-border/40 p-1"
                        style={{ height: MOBILE_MATRIX_ROW_HEIGHT }}
                      >
                        <div
                          data-testid="comparison-image-frame"
                          data-run-dir={model.run_dir}
                          data-style-key={favorite.style_key}
                          data-scene-x={
                            aligned.targetXIndex !== null
                              ? String(aligned.targetXIndex)
                              : ""
                          }
                          className="relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-md border border-border/30 bg-muted/20"
                        >
                          <div className="relative min-h-0 flex-1 overflow-hidden bg-muted/30">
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
                                  className="h-full w-full animate-pulse bg-muted/60"
                                />
                              )
                            ) : state.status === "ready" && slide ? (
                              <button
                                type="button"
                                data-testid="favorites-matrix-image-trigger"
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
                                  aligned.targetXIndex !== null
                                    ? String(aligned.targetXIndex)
                                    : ""
                                }
                                className="flex h-full min-h-28 items-center justify-center text-[11px] text-muted-foreground/50"
                              >
                                {t("noImage")}
                              </div>
                            )}
                            {placement && rowJumpLabel ? (
                              <Button
                                asChild
                                size="icon"
                                variant="secondary"
                                className="absolute top-1 right-1 z-10 min-h-11 min-w-11 rounded-full bg-background/80 shadow-sm backdrop-blur-sm"
                              >
                                <Link
                                  href={buildFavoriteModelJumpHref(
                                    model.run_dir,
                                    placement.y_index,
                                  )}
                                  prefetch={false}
                                  aria-label={rowJumpLabel}
                                  title={rowJumpLabel}
                                  data-testid="favorites-matrix-jump-link"
                                >
                                  <ArrowUpRight
                                    className="size-4"
                                    aria-hidden="true"
                                  />
                                </Link>
                              </Button>
                            ) : null}
                          </div>
                          {aligned.totalScenes > 1 ? (
                            <div className="flex min-h-11 shrink-0 items-center justify-between gap-0.5 border-t border-border/40 bg-background/80 px-0.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                data-testid="favorites-matrix-prev-slide"
                                aria-label={t("previousSlide")}
                                className="min-h-11 min-w-11 shrink-0 p-0 focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() =>
                                  onShiftSlide(cellKey, model.run_dir, -1)
                                }
                              >
                                <ChevronLeft
                                  className="size-4"
                                  aria-hidden="true"
                                />
                              </Button>
                              <span
                                data-testid="favorites-matrix-slide-counter"
                                className="min-w-0 truncate text-center text-[11px] text-muted-foreground tabular-nums"
                              >
                                {aligned.scenePosition + 1} /{" "}
                                {aligned.totalScenes}
                              </span>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                data-testid="favorites-matrix-next-slide"
                                aria-label={t("nextSlide")}
                                className="min-h-11 min-w-11 shrink-0 p-0 focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() =>
                                  onShiftSlide(cellKey, model.run_dir, 1)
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
                      </div>
                    );
                  })}
                  <div
                    className="border-b border-border/40"
                    style={{ height: MOBILE_MATRIX_ROW_HEIGHT }}
                  />
                </div>
              );
            })}
            <div
              className="col-span-full"
              style={{
                height:
                  Math.max(
                    0,
                    favorites.length - start - visibleFavorites.length,
                  ) * MOBILE_MATRIX_ROW_HEIGHT,
              }}
              aria-hidden="true"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default MobileComparisonMatrix;
