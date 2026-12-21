"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons";

import { cn } from "@/lib/utils";

import type {
  FullscreenImageViewerProps,
  ViewerCapabilities,
  ViewerNavigationAxis,
} from "./types";
import { getDefaultViewerCapabilities } from "./types";
import { useViewerGestures } from "./use-viewer-gestures";
import {
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  ZOOM_EPSILON,
  useViewerZoom,
} from "./use-viewer-zoom";
import type { ViewerContentSize } from "./use-viewer-zoom";
import { ViewerStageImage } from "./viewer-stage-image";
import { ViewerZoomControls } from "./viewer-zoom-controls";

const CONTENT_CLASS_NAME =
  "fixed inset-0 z-50 flex h-dvh w-dvw max-w-none flex-col overflow-hidden bg-black/95 text-white outline-none overscroll-contain";
const TOP_BAR_CLASS_NAME =
  "relative z-30 flex shrink-0 items-center justify-between gap-3 bg-linear-to-b from-black/70 to-transparent pt-[max(0.5rem,env(safe-area-inset-top))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-2 transition-opacity duration-200";
const BOTTOM_BAR_CLASS_NAME =
  "relative z-30 flex shrink-0 flex-col gap-2 bg-linear-to-t from-black/70 to-transparent pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-2 transition-opacity duration-200";
const ROUND_ICON_BUTTON_CLASS_NAME =
  "inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:bg-white/5 disabled:text-white/30";

function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return false;
  }
  return (
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}

export function FullscreenImageViewer({
  open,
  onOpenChange,
  ...rest
}: FullscreenImageViewerProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <FullscreenImageViewerContent onOpenChange={onOpenChange} {...rest} />
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function FullscreenImageViewerContent({
  onOpenChange,
  source,
  capabilities,
  item,
  title,
  srDescription,
  indicatorText,
  showNavigationButtons,
  canPrev,
  canNext,
  onPrev,
  onNext,
  axisNavigation,
  testIds,
  onCloseAutoFocus,
  canSwipe,
  imageViewportWrapper,
  extraToolbarActions,
  infoDrawerSlot,
  infoOpen,
  defaultInfoOpen,
  onInfoOpenChange,
  footerExtraSlot,
}: Omit<FullscreenImageViewerProps, "open">) {
  const t = useTranslations("imageViewer");
  const [chromeVisible, setChromeVisible] = useState(true);
  const [uncontrolledInfoOpen, setUncontrolledInfoOpen] = useState(
    defaultInfoOpen ?? false,
  );
  const stageRef = useRef<HTMLDivElement>(null);
  const contentBoxRef = useRef<HTMLDivElement>(null);

  const resolvedInfoOpen = infoOpen ?? uncontrolledInfoOpen;

  const setInfoOpen = useCallback(
    (nextOpen: boolean) => {
      if (infoOpen === undefined) {
        setUncontrolledInfoOpen(nextOpen);
      }
      onInfoOpenChange?.(nextOpen);
    },
    [infoOpen, onInfoOpenChange],
  );

  const toggleChrome = useCallback(() => {
    setChromeVisible((visible) => !visible);
  }, []);

  const effectiveCapabilities = useMemo<ViewerCapabilities>(
    () => ({
      ...getDefaultViewerCapabilities(source),
      ...capabilities,
    }),
    [capabilities, source],
  );

  const canZoomCurrentItem =
    effectiveCapabilities.canZoom &&
    item !== null &&
    (item.state ?? "ready") === "ready";

  const getStageRect = useCallback(
    () => stageRef.current?.getBoundingClientRect() ?? null,
    [],
  );

  const getContentBoxSize = useCallback((): ViewerContentSize | null => {
    const box = contentBoxRef.current;
    if (!box) return null;
    const rect = box.getBoundingClientRect();
    if (
      !Number.isFinite(rect.width) ||
      rect.width <= 0 ||
      !Number.isFinite(rect.height) ||
      rect.height <= 0
    ) {
      return null;
    }
    return { width: rect.width, height: rect.height };
  }, []);

  const getNaturalImageSize = useCallback((): ViewerContentSize | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    const image =
      stage.querySelector<HTMLImageElement>(
        'img[data-testid="cell-dialog-display-image"]',
      ) ?? stage.querySelector<HTMLImageElement>("img");
    if (!image) return null;
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (
      !Number.isFinite(width) ||
      width <= 0 ||
      !Number.isFinite(height) ||
      height <= 0
    ) {
      return null;
    }
    return { width, height };
  }, []);

  const zoom = useViewerZoom({
    enabled: canZoomCurrentItem,
    resetKey: item?.id ?? null,
    getStageRect,
    getContentBoxSize,
    contentAspectWidth: item?.width ?? null,
    contentAspectHeight: item?.height ?? null,
    getContentSize: getNaturalImageSize,
  });
  const isZoomed = zoom.isZoomed;
  const reclipZoom = zoom.reclip;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      reclipZoom();
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [reclipZoom]);

  useEffect(() => {
    reclipZoom();
  }, [
    reclipZoom,
    item?.id,
    item?.displaySrc,
    item?.isDisplayLoaded,
    resolvedInfoOpen,
  ]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const handleLoad = () => {
      reclipZoom();
    };
    stage.addEventListener("load", handleLoad, true);
    return () => stage.removeEventListener("load", handleLoad, true);
  }, [reclipZoom]);

  const axisNavigationConfig = effectiveCapabilities.canSwitchAxis
    ? (axisNavigation ?? null)
    : null;

  let axisCanPrev = false;
  let axisCanNext = false;
  let axisOnPrev: (() => void) | undefined;
  let axisOnNext: (() => void) | undefined;
  let defaultShowNavButtons = Boolean(canPrev || canNext);

  if (axisNavigationConfig) {
    const isSceneAxis = axisNavigationConfig.axis === "scene";
    axisCanPrev = isSceneAxis
      ? axisNavigationConfig.canPrevScene
      : axisNavigationConfig.canPrevArtist;
    axisCanNext = isSceneAxis
      ? axisNavigationConfig.canNextScene
      : axisNavigationConfig.canNextArtist;
    axisOnPrev = isSceneAxis
      ? axisNavigationConfig.onPrevScene
      : axisNavigationConfig.onPrevArtist;
    axisOnNext = isSceneAxis
      ? axisNavigationConfig.onNextScene
      : axisNavigationConfig.onNextArtist;
    defaultShowNavButtons =
      axisNavigationConfig.sceneCount > 1 ||
      axisNavigationConfig.artistCount > 1;
  }

  const effectiveCanPrev =
    effectiveCapabilities.canNavigateItems && (canPrev ?? axisCanPrev);
  const effectiveCanNext =
    effectiveCapabilities.canNavigateItems && (canNext ?? axisCanNext);
  const effectiveOnPrev = onPrev ?? axisOnPrev;
  const effectiveOnNext = onNext ?? axisOnNext;
  const shouldShowNavButtons = showNavigationButtons ?? defaultShowNavButtons;
  const showNavButtons =
    effectiveCapabilities.canNavigateItems && shouldShowNavButtons;

  const prevLabel = axisNavigationConfig
    ? axisNavigationConfig.axis === "scene"
      ? t("previousScene")
      : t("previousArtist")
    : t("previous");
  const nextLabel = axisNavigationConfig
    ? axisNavigationConfig.axis === "scene"
      ? t("nextScene")
      : t("nextArtist")
    : t("next");

  const handleGesturePrev = useCallback(() => {
    if (effectiveCanPrev) effectiveOnPrev?.();
  }, [effectiveCanPrev, effectiveOnPrev]);

  const handleGestureNext = useCallback(() => {
    if (effectiveCanNext) effectiveOnNext?.();
  }, [effectiveCanNext, effectiveOnNext]);

  const resolveCanSwipe = useCallback(() => {
    if (isZoomed()) return false;
    if (
      !effectiveCapabilities.canNavigateItems ||
      !effectiveCapabilities.canSwipeNavigate
    ) {
      return false;
    }
    if (typeof canSwipe === "function") return canSwipe();
    if (typeof canSwipe === "boolean") return canSwipe;
    return true;
  }, [
    canSwipe,
    effectiveCapabilities.canNavigateItems,
    effectiveCapabilities.canSwipeNavigate,
    isZoomed,
  ]);

  const resolveCanZoom = useCallback(
    () => canZoomCurrentItem,
    [canZoomCurrentItem],
  );

  const gestureHandlers = useViewerGestures({
    canSwipe: resolveCanSwipe,
    canToggleChrome: effectiveCapabilities.canToggleChrome,
    canZoom: resolveCanZoom,
    isZoomed,
    getZoomState: () => zoom.zoomStateRef.current,
    onPrev: handleGesturePrev,
    onNext: handleGestureNext,
    onToggleChrome: toggleChrome,
    onPinchMove: ({
      scaleRatio,
      centerX,
      centerY,
      startCenterX,
      startCenterY,
      startState,
    }) => {
      zoom.applyPinch(
        scaleRatio,
        centerX,
        centerY,
        startCenterX,
        startCenterY,
        startState,
        getStageRect(),
      );
    },
    onPanMove: (dx, dy) => {
      zoom.panBy(dx, dy, getStageRect());
    },
    onDoubleTap: (clientX, clientY) => {
      zoom.toggleDoubleTapZoom(clientX, clientY, getStageRect());
    },
    onWheelZoom: (deltaY, clientX, clientY) => {
      zoom.zoomByWheel(deltaY, clientX, clientY, getStageRect());
    },
  });

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      if (!chromeVisible) {
        event.preventDefault();
        const content = event.currentTarget;
        const focusLast = event.shiftKey;
        setChromeVisible(true);
        window.requestAnimationFrame(() => {
          const candidates = Array.from(
            content.querySelectorAll<HTMLElement>(
              '[data-viewer-chrome="true"] button:not([disabled]), [data-viewer-chrome="true"] a[href]',
            ),
          );
          const target = focusLast
            ? candidates[candidates.length - 1]
            : candidates[0];
          target?.focus();
        });
      }
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (!isEditableTarget(event.target)) {
      if (event.key === "+" || event.key === "=" || event.key === "Add") {
        if (canZoomCurrentItem) {
          event.preventDefault();
          if (!chromeVisible) setChromeVisible(true);
          zoom.zoomIn(getStageRect());
        }
        return;
      }

      if (event.key === "-" || event.key === "_" || event.key === "Subtract") {
        if (canZoomCurrentItem) {
          event.preventDefault();
          zoom.zoomOut(getStageRect());
        }
        return;
      }

      if (event.key === "0") {
        if (canZoomCurrentItem) {
          event.preventDefault();
          zoom.resetZoom();
        }
        return;
      }
    }

    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (isEditableTarget(event.target)) return;
      if (!effectiveCapabilities.canNavigateItems) return;
      event.preventDefault();
      if (!chromeVisible) setChromeVisible(true);
      if (event.key === "ArrowLeft") {
        if (effectiveCanPrev) effectiveOnPrev?.();
      } else if (effectiveCanNext) {
        effectiveOnNext?.();
      }
      return;
    }

    if (
      (event.key === "ArrowUp" || event.key === "ArrowDown") &&
      axisNavigationConfig
    ) {
      if (isEditableTarget(event.target)) return;
      if (!effectiveCapabilities.canNavigateItems) return;
      event.preventDefault();
      if (!chromeVisible) setChromeVisible(true);

      const isUp = event.key === "ArrowUp";
      const nextAxis: ViewerNavigationAxis =
        axisNavigationConfig.axis === "scene" ? "artist" : "scene";

      if (nextAxis === "artist") {
        if (isUp) {
          if (axisNavigationConfig.canPrevArtist) {
            axisNavigationConfig.onPrevArtist();
          }
        } else if (axisNavigationConfig.canNextArtist) {
          axisNavigationConfig.onNextArtist();
        }
      } else if (isUp) {
        if (axisNavigationConfig.canPrevScene) {
          axisNavigationConfig.onPrevScene();
        }
      } else if (axisNavigationConfig.canNextScene) {
        axisNavigationConfig.onNextScene();
      }
    }
  };

  const stageLabels = {
    loading: t("loading"),
    lockedDescription: t("lockedDescription"),
    loginToView: t("loginToView"),
    pending: t("pending"),
    empty: t("empty"),
    error: t("error"),
  };

  const stageImage = (
    <ViewerStageImage
      item={item}
      previewTestId={testIds?.previewImage}
      displayTestId={testIds?.displayImage}
      labels={stageLabels}
    />
  );

  const renderedStage = imageViewportWrapper
    ? imageViewportWrapper(stageImage, { item, chromeVisible, source })
    : stageImage;

  const resolvedToolbarActions: ReactNode =
    typeof extraToolbarActions === "function"
      ? extraToolbarActions({
          item,
          chromeVisible,
          infoOpen: resolvedInfoOpen,
          setInfoOpen,
          source,
        })
      : extraToolbarActions;

  const batchCount = axisNavigationConfig?.batchCount ?? 0;
  const batchIndex = axisNavigationConfig?.batchIndex ?? 0;
  const canPrevBatch = axisNavigationConfig?.canPrevBatch ?? batchIndex > 0;
  const canNextBatch =
    axisNavigationConfig?.canNextBatch ?? batchIndex < batchCount - 1;
  const showBottomBar = Boolean(axisNavigationConfig || footerExtraSlot);
  const chromeHiddenClassName =
    !chromeVisible && "pointer-events-none opacity-0";

  return (
    <>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/95" />
      <DialogPrimitive.Content
        data-testid={testIds?.dialog ?? "fullscreen-image-viewer"}
        data-viewer-source={source}
        data-viewer-chrome-visible={chromeVisible ? "true" : "false"}
        data-viewer-zoom-scale={zoom.scale.toFixed(2)}
        data-viewer-zoomed={zoom.isZoomedState ? "true" : "false"}
        data-viewer-axis={
          axisNavigationConfig ? axisNavigationConfig.axis : undefined
        }
        className={CONTENT_CLASS_NAME}
        onCloseAutoFocus={onCloseAutoFocus}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <DialogPrimitive.Title className="sr-only">
          {title}
        </DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">
          {srDescription ?? title}
        </DialogPrimitive.Description>

        <div
          data-testid="viewer-top-bar"
          data-viewer-chrome="true"
          aria-hidden={!chromeVisible}
          inert={!chromeVisible || undefined}
          className={cn(TOP_BAR_CLASS_NAME, chromeHiddenClassName)}
        >
          <p className="min-w-0 flex-1 truncate text-sm font-medium">{title}</p>
          <div className="flex shrink-0 items-center gap-1.5">
            {indicatorText ? (
              <span
                data-testid={testIds?.indicator ?? "viewer-indicator"}
                className="rounded-full bg-white/10 px-2.5 py-1 font-mono text-xs text-white/90"
              >
                {indicatorText}
              </span>
            ) : null}
            {resolvedToolbarActions}
            <button
              type="button"
              data-testid={testIds?.closeButton ?? "viewer-close-btn"}
              aria-label={t("close")}
              onClick={() => onOpenChange(false)}
              className="inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <HugeiconsIcon
                icon={Cancel01Icon}
                strokeWidth={2}
                className="size-5"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row [@media(min-width:640px)_and_(max-height:500px)]:flex-row">
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
            <div
              ref={stageRef}
              data-testid="viewer-stage"
              role="group"
              aria-label={t("stageAriaLabel")}
              className="relative flex h-full w-full touch-none select-none items-center justify-center overflow-hidden px-2 py-1 sm:px-14"
              {...gestureHandlers}
            >
              <div
                ref={contentBoxRef}
                className="relative flex h-full w-full items-center justify-center"
              >
                <div
                  data-testid="viewer-zoom-transform"
                  data-zoom-scale={zoom.scale.toFixed(2)}
                  data-zoom-x={Math.round(zoom.x)}
                  data-zoom-y={Math.round(zoom.y)}
                  className={cn(
                    "relative flex h-full w-full items-center justify-center will-change-transform",
                    zoom.isZoomedState
                      ? "cursor-grab active:cursor-grabbing"
                      : undefined,
                  )}
                  style={
                    zoom.isZoomedState
                      ? {
                          transform: `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.scale})`,
                        }
                      : undefined
                  }
                >
                  {renderedStage}
                </div>
              </div>
            </div>

            {effectiveCapabilities.canZoom && canZoomCurrentItem ? (
              <ViewerZoomControls
                scale={zoom.scale}
                isZoomed={zoom.isZoomedState}
                canZoomIn={
                  canZoomCurrentItem &&
                  zoom.scale < MAX_ZOOM_SCALE - ZOOM_EPSILON
                }
                canZoomOut={
                  canZoomCurrentItem &&
                  zoom.scale > MIN_ZOOM_SCALE + ZOOM_EPSILON
                }
                chromeVisible={chromeVisible}
                onZoomIn={() => zoom.zoomIn(getStageRect())}
                onZoomOut={() => zoom.zoomOut(getStageRect())}
                onZoomReset={() => zoom.resetZoom()}
              />
            ) : null}

            {showNavButtons ? (
              <>
                <button
                  type="button"
                  data-viewer-chrome="true"
                  data-testid={testIds?.prevButton ?? "viewer-prev-btn"}
                  aria-label={prevLabel}
                  aria-hidden={!chromeVisible}
                  inert={!chromeVisible || undefined}
                  disabled={!effectiveCanPrev}
                  onClick={() => {
                    if (effectiveCanPrev) effectiveOnPrev?.();
                  }}
                  className={cn(
                    ROUND_ICON_BUTTON_CLASS_NAME,
                    "absolute left-[max(0.5rem,env(safe-area-inset-left))] top-1/2 z-20 -translate-y-1/2 transition-opacity duration-200",
                    chromeHiddenClassName,
                  )}
                >
                  <HugeiconsIcon
                    icon={ArrowLeft01Icon}
                    strokeWidth={2}
                    className="size-5"
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  data-viewer-chrome="true"
                  data-testid={testIds?.nextButton ?? "viewer-next-btn"}
                  aria-label={nextLabel}
                  aria-hidden={!chromeVisible}
                  inert={!chromeVisible || undefined}
                  disabled={!effectiveCanNext}
                  onClick={() => {
                    if (effectiveCanNext) effectiveOnNext?.();
                  }}
                  className={cn(
                    ROUND_ICON_BUTTON_CLASS_NAME,
                    "absolute right-[max(0.5rem,env(safe-area-inset-right))] top-1/2 z-20 -translate-y-1/2 transition-opacity duration-200",
                    chromeHiddenClassName,
                  )}
                >
                  <HugeiconsIcon
                    icon={ArrowRight01Icon}
                    strokeWidth={2}
                    className="size-5"
                    aria-hidden="true"
                  />
                </button>
              </>
            ) : null}
          </div>

          {effectiveCapabilities.allowInfoPanel &&
          infoDrawerSlot &&
          resolvedInfoOpen ? (
            <aside
              data-testid="viewer-info-panel"
              data-viewer-chrome="true"
              className="max-h-[45dvh] min-w-0 shrink-0 overflow-y-auto overscroll-contain border-t border-white/15 bg-zinc-950/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:h-full lg:max-h-none lg:w-80 lg:shrink-0 lg:border-t-0 lg:border-l lg:border-white/15 lg:p-4 [@media(min-width:640px)_and_(max-height:500px)]:h-full [@media(min-width:640px)_and_(max-height:500px)]:max-h-none [@media(min-width:640px)_and_(max-height:500px)]:w-80 [@media(min-width:640px)_and_(max-height:500px)]:border-t-0 [@media(min-width:640px)_and_(max-height:500px)]:border-l [@media(min-width:640px)_and_(max-height:500px)]:border-white/15 [@media(min-width:640px)_and_(max-height:500px)]:p-4"
            >
              {typeof infoDrawerSlot === "function"
                ? infoDrawerSlot({
                    item,
                    closeInfo: () => setInfoOpen(false),
                    source,
                  })
                : infoDrawerSlot}
            </aside>
          ) : null}
        </div>

        {showBottomBar ? (
          <div
            data-testid="viewer-bottom-bar"
            data-viewer-chrome="true"
            aria-hidden={!chromeVisible}
            inert={!chromeVisible || undefined}
            className={cn(BOTTOM_BAR_CLASS_NAME, chromeHiddenClassName)}
          >
            {axisNavigationConfig ? (
              <>
                <div
                  data-testid="viewer-axis-switch"
                  role="group"
                  aria-label={t("axisSwitchLabel")}
                  className="flex shrink-0 items-center gap-1 self-start rounded-full bg-white/10 p-1"
                >
                  <button
                    type="button"
                    data-testid="viewer-axis-scene"
                    aria-pressed={axisNavigationConfig.axis === "scene"}
                    onClick={() => axisNavigationConfig.onAxisChange("scene")}
                    className={cn(
                      "inline-flex min-h-11 items-center justify-center rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                      axisNavigationConfig.axis === "scene"
                        ? "bg-white text-zinc-950"
                        : "text-white hover:bg-white/15",
                    )}
                  >
                    {t("axisScene")}
                  </button>
                  <button
                    type="button"
                    data-testid="viewer-axis-artist"
                    aria-pressed={axisNavigationConfig.axis === "artist"}
                    onClick={() => axisNavigationConfig.onAxisChange("artist")}
                    className={cn(
                      "inline-flex min-h-11 items-center justify-center rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                      axisNavigationConfig.axis === "artist"
                        ? "bg-white text-zinc-950"
                        : "text-white hover:bg-white/15",
                    )}
                  >
                    {t("axisArtist")}
                  </button>
                </div>

                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/80">
                  <div
                    data-testid="viewer-current-artist"
                    aria-label={t("artistSummary", {
                      index: axisNavigationConfig.artistLineNumber,
                      total: axisNavigationConfig.artistCount,
                    })}
                    className="flex min-w-0 max-w-full shrink items-center gap-1.5"
                  >
                    <span className="shrink-0 font-mono text-white/90">
                      #{axisNavigationConfig.artistLineNumber}/
                      {axisNavigationConfig.artistCount}
                    </span>
                    <span className="min-w-0 truncate">
                      {axisNavigationConfig.artistLabel}
                    </span>
                  </div>

                  <div
                    data-testid="viewer-current-scene"
                    aria-label={t("sceneSummary", {
                      index: axisNavigationConfig.sceneIndex + 1,
                      total: axisNavigationConfig.sceneCount,
                    })}
                    className="flex min-w-0 max-w-full shrink items-center gap-1.5"
                  >
                    <span className="shrink-0 font-mono text-white/90">
                      {axisNavigationConfig.sceneIndex + 1}/
                      {axisNavigationConfig.sceneCount}
                    </span>
                    <span className="min-w-0 truncate">
                      {axisNavigationConfig.sceneLabel}
                    </span>
                  </div>

                  {axisNavigationConfig.batchCount &&
                  axisNavigationConfig.batchCount > 1 ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        data-testid="viewer-batch-prev"
                        aria-label={t("previousBatch")}
                        disabled={!canPrevBatch}
                        onClick={() => {
                          if (canPrevBatch) {
                            axisNavigationConfig.onPrevBatch?.();
                          }
                        }}
                        className={ROUND_ICON_BUTTON_CLASS_NAME}
                      >
                        <HugeiconsIcon
                          icon={ArrowLeft01Icon}
                          strokeWidth={2}
                          className="size-4"
                          aria-hidden="true"
                        />
                      </button>
                      <span
                        data-testid="viewer-batch-indicator"
                        aria-label={t("batchSummary", {
                          index: batchIndex + 1,
                          total: axisNavigationConfig.batchCount,
                        })}
                        className="min-w-6 text-center font-mono text-white/90"
                      >
                        {batchIndex + 1}/{axisNavigationConfig.batchCount}
                      </span>
                      <button
                        type="button"
                        data-testid="viewer-batch-next"
                        aria-label={t("nextBatch")}
                        disabled={!canNextBatch}
                        onClick={() => {
                          if (canNextBatch) {
                            axisNavigationConfig.onNextBatch?.();
                          }
                        }}
                        className={ROUND_ICON_BUTTON_CLASS_NAME}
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
                </div>
              </>
            ) : null}

            {footerExtraSlot}
          </div>
        ) : null}
      </DialogPrimitive.Content>
    </>
  );
}
