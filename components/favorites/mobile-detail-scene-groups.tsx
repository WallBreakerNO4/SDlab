"use client";

import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { BlurhashCanvas } from "@/components/comfyui/blurhash-canvas";
import { GridImage } from "@/components/comfyui/grid-image";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import {
  flattenRowSlides,
  type StyleComparisonModel,
  type StyleComparisonSliceResponse,
  type StyleComparisonXColumn,
} from "@/lib/style-comparison";
import {
  resolveComparisonRowState,
  type ComparisonRowState,
} from "./comparison-loader";
import { ComparisonInProgressNote } from "./comparison-in-progress-note";
import {
  getComparisonBlurhash,
  getComparisonPlaceholderBlurhash,
  getSceneColumnDescription,
  wrapSlideIndex,
  type ComparisonBlurhashLookup,
} from "./comparison-matrix-utils";
import { buildFavoriteModelJumpHref } from "./mobile-browse-types";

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
  xIndex: number,
): string | null {
  if (isComparisonBlurhashLookup(lookup)) {
    return getComparisonPlaceholderBlurhash(lookup, runDir, yIndex, xIndex);
  }
  return (
    lookup.get(`${runDir}|${yIndex}|${xIndex}`) ??
    lookup.get(`${runDir}:${yIndex}:${xIndex}`) ??
    lookup.get(`${runDir}|${yIndex}`) ??
    lookup.get(`${runDir}:${yIndex}`) ??
    null
  );
}

export function MobileDetailSceneGroups({
  locale,
  userId,
  favorite,
  completeModels,
  hasInProgress,
  xColumns,
  slice,
  sliceError,
  rows,
  blurhashLookup,
  indexes,
  onShiftCellSlide,
  onOpenViewer,
  scrollContainerRef,
}: {
  locale: string;
  userId: string;
  favorite: { style_key: string; label: string };
  completeModels: readonly StyleComparisonModel[];
  hasInProgress: boolean;
  xColumns: readonly StyleComparisonXColumn[];
  slice: StyleComparisonSliceResponse | null;
  sliceError: boolean;
  rows: ReadonlyMap<string, ComparisonRowState>;
  blurhashLookup: BlurhashLookupInput;
  indexes: Readonly<Record<string, number>>;
  onShiftCellSlide: (cellKey: string, slideCount: number, delta: number) => void;
  onOpenViewer: (
    runDir: string,
    yIndex: number,
    xIndex: number,
    slideIndex: number,
    triggerEl: HTMLButtonElement | null,
  ) => void;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useTranslations("styleFavorites");

  const scrollToScene = (xIndex: number) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(
      `[data-testid="favorite-detail-scene-group"][data-x-index="${xIndex}"]`,
    );
    if (!target) return;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    container.scrollTo({
      top: container.scrollTop + targetRect.top - containerRect.top - 8,
      behavior: "smooth",
    });
  };

  const emptyMessage =
    completeModels.length === 0
      ? t("mobileNoCompletedModels")
      : xColumns.length === 0
        ? t("detailNoScenes")
        : null;

  return (
    <div
      ref={scrollContainerRef}
      data-testid="favorite-detail-mobile-scroll"
      className="flex h-full min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col px-3 pt-4">
        <header
          data-testid="favorite-detail-mobile-header"
          className="min-w-0 border-b border-border/40 pb-4"
        >
          <Link
            href="/favorites"
            className="inline-flex min-h-11 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-3.5" aria-hidden="true" />
            {t("backToFavorites")}
          </Link>
          <h1 className="mt-1 break-words text-xl font-semibold tracking-tight">
            {favorite.label}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("visibleModels", { count: completeModels.length })}
          </p>
          {hasInProgress ? <ComparisonInProgressNote /> : null}
          {xColumns.length > 1 ? (
            <nav
              aria-label={t("sceneJumpNavLabel")}
              className="mt-3 min-w-0 max-w-full overflow-x-auto"
            >
              <div className="flex w-max gap-2 pb-1">
                {xColumns.map((column, index) => {
                  const description = getSceneColumnDescription(
                    xColumns,
                    column.x_index,
                    locale,
                  );
                  const label =
                    description ||
                    column.type ||
                    t("sceneGroupProgress", {
                      current: index + 1,
                      total: xColumns.length,
                    });
                  return (
                    <Button
                      key={column.x_index}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-11 max-w-[12rem] shrink-0 focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => scrollToScene(column.x_index)}
                      data-testid="favorite-detail-scene-jump"
                      data-x-index={column.x_index}
                    >
                      <span className="truncate">{label}</span>
                    </Button>
                  );
                })}
              </div>
            </nav>
          ) : null}
        </header>

        <div
          data-testid="favorite-detail-mobile-scenes"
          className="mt-4 flex min-w-0 flex-col gap-4"
        >
          {sliceError ? (
            <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-xs leading-relaxed text-destructive">
              {t("loadFailed")}
            </p>
          ) : null}
          {emptyMessage ? (
            <p className="rounded-lg border border-border/40 bg-muted/30 p-4 text-xs leading-relaxed text-muted-foreground">
              {emptyMessage}
            </p>
          ) : (
            xColumns.map((column, columnIndex) => {
              const sceneDescription = getSceneColumnDescription(
                xColumns,
                column.x_index,
                locale,
              );
              return (
                <section
                  key={column.x_index}
                  id={`favorite-scene-group-${column.x_index}`}
                  data-testid="favorite-detail-scene-group"
                  data-x-index={column.x_index}
                  className="min-w-0 scroll-mt-4 rounded-xl border border-border/40 bg-card/30 p-3"
                >
                  <div className="mb-3 flex min-w-0 flex-col gap-1">
                    <span className="w-fit border border-border/60 px-1.5 py-0.5 font-mono text-[10px] tracking-[0.15em] text-muted-foreground uppercase">
                      {t("sceneGroupProgress", {
                        current: columnIndex + 1,
                        total: xColumns.length,
                      })}
                    </span>
                    <h2 className="break-words text-sm leading-snug font-semibold">
                      {sceneDescription ||
                        column.type ||
                        `#${column.x_index + 1}`}
                    </h2>
                  </div>
                  <div className="flex min-w-0 flex-col gap-3">
                    {completeModels.map((model) => {
                      const placement = (
                        slice?.placements[favorite.style_key] ?? []
                      ).find((item) => item.run_dir === model.run_dir);
                      const rowKey = placement
                        ? `${model.run_dir}|${placement.y_index}`
                        : "";
                      const state = sliceError
                        ? ({ status: "error" } satisfies ComparisonRowState)
                        : resolveComparisonRowState(
                            slice === null || placement !== undefined,
                            placement ? rows.get(rowKey) : undefined,
                          );
                      const row = state.status === "ready" ? state.row : null;
                      const slides = row
                        ? flattenRowSlides(row).filter(
                            (slide) => slide.xIndex === column.x_index,
                          )
                        : [];
                      const cellKey = `${model.run_dir}|${column.x_index}`;
                      const index = wrapSlideIndex(
                        indexes[cellKey] ?? 0,
                        slides.length,
                      );
                      const slide = slides[index] ?? null;
                      const access =
                        slice?.access.find(
                          (item) => item.run_dir === model.run_dir,
                        ) ?? null;
                      const blurhash = placement
                        ? slide
                          ? resolveSlideBlurhash(
                              blurhashLookup,
                              model.run_dir,
                              placement.y_index,
                              slide.xIndex,
                              slide.batchIndex,
                              slide.item.blurhash,
                            )
                          : resolvePlaceholderBlurhash(
                              blurhashLookup,
                              model.run_dir,
                              placement.y_index,
                              column.x_index,
                            )
                        : null;
                      const modelName = model.name ?? model.run_dir;
                      const modelHref = placement
                        ? buildFavoriteModelJumpHref(
                            model.run_dir,
                            placement.y_index,
                          )
                        : `/models/${encodeURIComponent(model.run_dir)}`;
                      const sceneLabel =
                        sceneDescription ||
                        column.type ||
                        `#${column.x_index + 1}`;
                      return (
                        <div
                          key={model.run_dir}
                          data-testid="favorite-detail-scene-model-card"
                          data-run-dir={model.run_dir}
                          className="min-w-0 rounded-lg border border-border/40 bg-background p-2.5"
                        >
                          <div className="mb-2 flex min-w-0 flex-wrap items-center gap-2">
                            <Link
                              href={modelHref}
                              className="inline-flex min-h-11 min-w-0 max-w-full items-center break-words text-[13px] font-semibold transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {modelName}
                            </Link>
                            {placement ? (
                              <span
                                data-testid="favorite-detail-line-badge"
                                className="shrink-0 border border-border/60 px-1.5 py-0.5 font-mono text-[10px] tracking-[0.15em] text-muted-foreground"
                              >
                                {t("lineNumberBadge", {
                                  line: placement.y_index + 1,
                                })}
                              </span>
                            ) : null}
                          </div>
                          <div
                            data-testid="favorite-comparison-image-frame"
                            className="relative mx-auto aspect-[13/19] w-full max-w-sm overflow-hidden rounded-lg bg-muted/40"
                          >
                            {state.status === "loading" && blurhash ? (
                              <BlurhashCanvas
                                blurhash={blurhash}
                                className="h-full w-full object-cover blur-md"
                              />
                            ) : state.status === "loading" ? (
                              <div
                                data-testid="comparison-image-skeleton"
                                data-state="loading"
                                className="h-full w-full animate-pulse bg-muted/60"
                              />
                            ) : state.status === "ready" && slide ? (
                              <button
                                type="button"
                                onClick={(event) =>
                                  onOpenViewer(
                                    model.run_dir,
                                    placement?.y_index ?? 0,
                                    column.x_index,
                                    index,
                                    event.currentTarget,
                                  )
                                }
                                aria-label={t("mobileOpenImage", {
                                  label: `${modelName} - ${sceneLabel}`,
                                })}
                                data-testid="favorite-detail-mobile-image-trigger"
                                className="block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                                className="flex h-full min-h-28 items-center justify-center text-[11px] text-muted-foreground/50"
                              >
                                {t("noImage")}
                              </div>
                            )}
                          </div>
                          {slides.length > 1 ? (
                            <div className="mx-auto mt-2 flex max-w-sm items-center justify-between gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="min-h-11 min-w-11 focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={t("previousSlide")}
                                onClick={() =>
                                  onShiftCellSlide(cellKey, slides.length, -1)
                                }
                              >
                                <ChevronLeft
                                  className="size-4"
                                  aria-hidden="true"
                                />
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
                                  onShiftCellSlide(cellKey, slides.length, 1)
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
                  </div>
                </section>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export default MobileDetailSceneGroups;
