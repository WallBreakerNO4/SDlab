"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/auth-provider";
import { useUserPreferences } from "@/components/user-preferences-provider";
import { BlurhashCanvas } from "@/components/comfyui/blurhash-canvas";
import { GridImage } from "@/components/comfyui/grid-image";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  flattenRowSlides,
  getCompleteModels,
  hasInProgressModels,
  type ComparisonModel,
  type ComparisonSlice,
} from "@/lib/style-comparison";
import {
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
  getSceneColumnDescription,
  getVariantBoundValue,
  wrapSlideIndex,
} from "./comparison-matrix-utils";
import {
  FavoritesFullscreenViewer,
  type FavoritesViewerSlideData,
} from "./favorites-fullscreen-viewer";
import { isFavoritesMobileWidth } from "./mobile-browse-types";
import { MobileDetailSceneGroups } from "./mobile-detail-scene-groups";

type DetailViewerScrollSnapshot = {
  target: "mobile" | "desktop";
  top: number;
  left: number;
};

export default function FavoriteComparisonDetail({
  styleKey,
}: {
  styleKey: string;
}) {
  const t = useTranslations("styleFavorites");
  const locale = useLocale();
  const { user } = useAuth();
  const { showNsfw } = useUserPreferences();
  const rowVariantKey = showNsfw ? "nsfw" : "sfw";
  const isMobileFromMediaQuery = useIsMobile();
  const [favorite, setFavorite] = useState<{
    style_key: string;
    label: string;
  } | null>(null);
  const [models, setModels] = useState<ComparisonModel[]>([]);
  // 矩阵列与 slice 只消费已完结评测；进行中评测只出现在对比页的禁用条目里。
  const completeModels = useMemo(() => getCompleteModels(models), [models]);
  const hasInProgress = useMemo(() => hasInProgressModels(models), [models]);
  const [sliceSnapshot, setSliceSnapshot] = useState<{
    variantKey: string;
    data: ComparisonSlice;
  } | null>(null);
  const slice = getVariantBoundValue(sliceSnapshot, rowVariantKey);
  const [sliceError, setSliceError] = useState(false);
  const [rows, setRows] = useState<Map<string, ComparisonRowState>>(new Map());
  const [indexes, setIndexes] = useState<Map<string, number>>(new Map());
  const [dialog, setDialog] = useState<{
    key: string;
    index: number;
    xIndex?: number;
  } | null>(null);
  const [mainWidth, setMainWidth] = useState(0);
  const mobileScrollRef = useRef<HTMLDivElement | null>(null);
  const desktopScrollRef = useRef<HTMLDivElement | null>(null);
  const viewerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const viewerScrollSnapshotRef =
    useRef<DetailViewerScrollSnapshot | null>(null);
  const mainObserverRef = useRef<ResizeObserver | null>(null);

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
    mainWidth > 0 ? isFavoritesMobileWidth(mainWidth) : isMobileFromMediaQuery;

  const captureViewerOrigin = useCallback(
    (triggerEl: HTMLButtonElement | null) => {
      viewerTriggerRef.current = triggerEl;
      viewerScrollSnapshotRef.current = isMobileLayout
        ? {
            target: "mobile",
            top: mobileScrollRef.current?.scrollTop ?? 0,
            left: 0,
          }
        : {
            target: "desktop",
            top: desktopScrollRef.current?.scrollTop ?? 0,
            left: desktopScrollRef.current?.scrollLeft ?? 0,
          };
    },
    [isMobileLayout],
  );
  const restoreViewerScroll = useCallback(() => {
    const snapshot = viewerScrollSnapshotRef.current;
    if (!snapshot) return;
    if (snapshot.target === "mobile") {
      const container = mobileScrollRef.current;
      if (container) container.scrollTop = snapshot.top;
      return;
    }
    const container = desktopScrollRef.current;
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

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    fetch(`/api/viewer/style-comparison/${encodeURIComponent(styleKey)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return;
        const payload = (await response.json()) as {
          favorite?: { style_key: string; label: string };
          models?: ComparisonModel[];
        };
        if (payload.favorite) setFavorite(payload.favorite);
        setModels(payload.models ?? []);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [styleKey, user]);

  useEffect(() => {
    if (!favorite || !completeModels.length) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset stale detail data before loading a new comparison window
    setSliceSnapshot(null);
    setSliceError(false);
    setRows(new Map());
    const runDirs = completeModels.map((model) => model.run_dir);
    Promise.all(
      Array.from({ length: Math.ceil(runDirs.length / 12) }, (_, index) =>
        fetchComparisonSlice(
          [styleKey],
          runDirs.slice(index * 12, index * 12 + 12),
          controller.signal,
        ),
      ),
    )
      .then(async (parts) => {
        const next = {
          access: parts.flatMap((part) => part.access),
          placements: {
            [styleKey]: parts.flatMap(
              (part) => part.placements[styleKey] ?? [],
            ),
          },
        };
        setSliceSnapshot({ variantKey: rowVariantKey, data: next });
        const accessByRun = new Map(
          next.access.map((access) => [access.run_dir, access]),
        );
        const jobs = (next.placements[styleKey] ?? []).map(
          (placement) => async () => {
            const access = accessByRun.get(placement.run_dir);
            const stateKey = `${placement.run_dir}|${placement.y_index}`;
            if (!access) {
              setRows((current) =>
                new Map(current).set(stateKey, { status: "error" }),
              );
              return;
            }
            setRows((current) =>
              new Map(current).set(stateKey, { status: "loading" }),
            );
            const state = await loadComparisonRowState(
              {
                key: stateKey,
                runDir: placement.run_dir,
                releaseId: access.release_id,
                viewerVariant: access.viewer_variant,
                grant: access.grant,
                yIndex: placement.y_index,
              },
              controller.signal,
            );
            if (controller.signal.aborted) return;
            setRows((current) => new Map(current).set(stateKey, state));
          },
        );
        await mapWithConcurrency(jobs, async (job) => job(), 4);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSliceError(true);
      });
    return () => controller.abort();
  }, [completeModels, favorite, rowVariantKey, styleKey]);

  const xColumns = useMemo(
    () =>
      buildVisibleComparisonXColumns(
        completeModels[0]?.x_columns ?? [],
        showNsfw,
      ),
    [completeModels, showNsfw],
  );
  const accessByRun = useMemo(
    () =>
      new Map((slice?.access ?? []).map((access) => [access.run_dir, access])),
    [slice],
  );
  const blurhashLookup = useMemo(
    () => buildComparisonBlurhashLookup(slice?.placements ?? null),
    [slice],
  );
  const indexesRecord = useMemo(() => Object.fromEntries(indexes), [indexes]);
  if (!user) return null;
  if (!favorite)
    return (
      <main
        ref={bindMainElement}
        className="flex h-full min-h-0 items-center justify-center overflow-x-hidden overflow-y-auto p-8 text-center text-sm text-muted-foreground"
      >
        {t("loading")}
      </main>
    );

  const dialogData = dialog
    ? (() => {
        const [runDir, yIndexToken] = dialog.key.split("|");
        const state = rows.get(`${runDir}|${yIndexToken}`);
        const allSlides = flattenRowSlides(
          state?.status === "ready" ? state.row : null,
        );
        const slides =
          dialog.xIndex === undefined
            ? allSlides
            : allSlides.filter((slide) => slide.xIndex === dialog.xIndex);
        const placement = (slice?.placements[styleKey] ?? []).find(
          (item) => item.run_dir === runDir,
        );
        const parsedYIndex = Number.parseInt(yIndexToken, 10);
        const yIndex = placement
          ? placement.y_index
          : Number.isInteger(parsedYIndex)
            ? parsedYIndex
            : null;
        const model =
          completeModels.find((item) => item.run_dir === runDir) ?? null;
        const modelName = model?.name ?? runDir;
        const viewerSlides: FavoritesViewerSlideData[] = slides.map(
          (slide) => ({
            id: `${styleKey}|${runDir}|${slide.xIndex}|${slide.batchIndex}`,
            slide,
            alt: `${favorite.label} × ${modelName}`,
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
              getSceneColumnDescription(
                xColumns,
                dialog.xIndex ?? slide.xIndex,
                locale,
              ) || null,
            modelName,
            runDir,
            yIndex,
          }),
        );
        return {
          slides: viewerSlides,
          access: accessByRun.get(runDir) ?? null,
        };
      })()
    : null;

  // 全屏查看器内部通过 useRenderableVariantSource 传递当前 slide 的私有证明：
  // privateProof: open ? (slide?.item.private_key_proof ?? null) : null
  const viewer = (
    <FavoritesFullscreenViewer
      open={Boolean(dialog && dialogData)}
      onOpenChange={(open) => {
        if (!open) setDialog(null);
      }}
      title={favorite.label}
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
      currentUserId={user.id}
      access={dialogData?.access ?? null}
      onRefreshViewAccess={async () => dialogData?.access ?? null}
      onCloseAutoFocus={handleViewerCloseAutoFocus}
    />
  );

  return (
    <main
      ref={bindMainElement}
      className={
        isMobileLayout
          ? "flex h-full min-h-0 flex-col overflow-hidden"
          : "flex h-full min-h-0 flex-col overflow-hidden px-4 py-6 sm:px-6 [@media(max-height:480px)]:overflow-y-auto"
      }
    >
      {isMobileLayout ? (
        <MobileDetailSceneGroups
          locale={locale}
          userId={user.id}
          favorite={favorite}
          completeModels={completeModels}
          hasInProgress={hasInProgress}
          xColumns={xColumns}
          slice={slice}
          sliceError={sliceError}
          rows={rows}
          blurhashLookup={blurhashLookup}
          indexes={indexesRecord}
          onShiftCellSlide={(cellKey, slideCount, delta) =>
            setIndexes((current) =>
              new Map(current).set(
                cellKey,
                wrapSlideIndex(
                  (current.get(cellKey) ?? 0) + delta,
                  slideCount,
                ),
              ),
            )
          }
          onOpenViewer={(runDir, yIndex, xIndex, slideIndex, triggerEl) => {
            captureViewerOrigin(triggerEl);
            setDialog({
              key: `${runDir}|${yIndex}`,
              index: slideIndex,
              xIndex,
            });
          }}
          scrollContainerRef={mobileScrollRef}
        />
      ) : (
        <div className="mx-auto flex w-full max-w-[1600px] min-h-0 flex-1 flex-col gap-4">
          <div>
            <Link
              href="/favorites"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              {t("backToFavorites")}
            </Link>
            <h1 className="mt-3 max-w-3xl text-xl font-semibold tracking-tight">
              {favorite.label}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("visibleModels", { count: completeModels.length })}
            </p>
            {hasInProgress ? <ComparisonInProgressNote /> : null}
          </div>
          <div
            ref={desktopScrollRef}
            className="min-h-0 flex-1 overflow-auto rounded-xl border border-border/40 [@media(max-height:480px)]:min-h-[220px]"
          >
            <table className="w-full min-w-[720px] table-fixed border-collapse text-xs">
              <thead>
                <tr className="border-b border-border/40">
                  <th className="sticky top-0 left-0 z-20 w-48 border-r border-border/40 bg-background/85 px-4 py-3 text-left text-[11px] font-semibold tracking-widest text-muted-foreground uppercase backdrop-blur-md">
                    {t("comparisonScene")}
                  </th>
                  {completeModels.map((model) => (
                    <th
                      key={model.run_dir}
                      className="sticky top-0 z-10 w-44 bg-background/85 px-3 py-3 text-left text-[13px] font-semibold backdrop-blur-md"
                    >
                      <Link
                        href={`/models/${encodeURIComponent(model.run_dir)}`}
                        className="transition-colors hover:text-primary hover:underline"
                      >
                        {model.name ?? model.run_dir}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {xColumns.map((column) => (
                  <tr key={column.x_index} className="border-b border-border/40">
                    <th className="sticky left-0 z-10 border-r border-border/40 bg-background px-4 py-3 text-left align-top">
                      <div className="max-w-44 text-[13px] leading-snug font-medium">
                        {column.description?.zh ??
                          column.description?.en ??
                          column.type ??
                          `#${column.x_index + 1}`}
                      </div>
                    </th>
                    {completeModels.map((model) => {
                      const placement = (
                        slice?.placements[styleKey] ?? []
                      ).find((item) => item.run_dir === model.run_dir);
                      const key = placement
                        ? `${model.run_dir}|${placement.y_index}`
                        : "";
                      const state = sliceError
                        ? ({ status: "error" } satisfies ComparisonRowState)
                        : resolveComparisonRowState(
                            slice === null || placement !== undefined,
                            placement ? rows.get(key) : undefined,
                          );
                      const row = state.status === "ready" ? state.row : null;
                      const slides = row
                        ? flattenRowSlides(row).filter(
                            (slide) => slide.xIndex === column.x_index,
                          )
                        : [];
                      const index = wrapSlideIndex(
                        indexes.get(`${key}|${column.x_index}`) ?? 0,
                        slides.length,
                      );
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
                              column.x_index,
                            )
                        : null;
                      const access = accessByRun.get(model.run_dir) ?? null;
                      return (
                        <td key={model.run_dir} className="p-2.5 align-top">
                          <div
                            data-testid="favorite-comparison-image-frame"
                            className="aspect-[13/19] w-full overflow-hidden rounded-lg bg-muted/40"
                          >
                            <button
                              type="button"
                              className="block h-full w-full"
                              onClick={(event) => {
                                if (!slide) return;
                                captureViewerOrigin(event.currentTarget);
                                setDialog({
                                  key,
                                  index,
                                  xIndex: column.x_index,
                                });
                              }}
                              disabled={!slide}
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
                              ) : slide ? (
                                <GridImage
                                  thumbVariants={slide.item.thumb}
                                  blurhash={blurhash}
                                  alt={`${favorite.label} × ${model.name ?? model.run_dir}`}
                                  currentUserId={user.id}
                                  grant={access?.grant ?? null}
                                  privateProof={slide.item.private_key_proof ?? null}
                                  onRefreshViewAccess={async () => access ?? null}
                                />
                              ) : (
                                <div
                                  data-state={
                                    state.status === "ready"
                                      ? "missing"
                                      : state.status
                                  }
                                  className="flex h-full items-center justify-center text-[11px] text-muted-foreground/50"
                                >
                                  {t("noImage")}
                                </div>
                              )}
                            </button>
                          </div>
                          {slides.length > 1 ? (
                            <div className="mt-1.5 flex items-center justify-center gap-3">
                              <Button
                                size="icon"
                                variant="ghost"
                                className="size-6 rounded-full"
                                aria-label={t("previousSlide")}
                                onClick={() =>
                                  setIndexes((current) =>
                                    new Map(current).set(
                                      `${key}|${column.x_index}`,
                                      wrapSlideIndex(index - 1, slides.length),
                                    ),
                                  )
                                }
                              >
                                <ChevronLeft className="size-3" />
                              </Button>
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                {index + 1}/{slides.length}
                              </span>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="size-6 rounded-full"
                                aria-label={t("nextSlide")}
                                onClick={() =>
                                  setIndexes((current) =>
                                    new Map(current).set(
                                      `${key}|${column.x_index}`,
                                      wrapSlideIndex(index + 1, slides.length),
                                    ),
                                  )
                                }
                              >
                                <ChevronRight className="size-3" />
                              </Button>
                            </div>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {viewer}
    </main>
  );
}
