"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewerZoomState } from "./types";

export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 4;
export const DOUBLE_TAP_ZOOM_SCALE = 2.5;
export const ZOOM_STEP = 0.5;
export const ZOOM_EPSILON = 0.01;

export type ViewerStageRect = Pick<
  DOMRect,
  "left" | "top" | "width" | "height"
>;

export type ViewerContentSize = {
  width: number;
  height: number;
};

export type UseViewerZoomOptions = {
  enabled: boolean;
  resetKey: string | null;
  getStageRect?: () => ViewerStageRect | null;
  getContentBoxSize?: () => ViewerContentSize | null;
  contentAspectWidth?: number | null;
  contentAspectHeight?: number | null;
  getContentSize?: () => ViewerContentSize | null;
};

export type ViewerZoomController = {
  scale: number;
  x: number;
  y: number;
  isZoomedState: boolean;
  zoomIn: (stageRect?: ViewerStageRect | null) => void;
  zoomOut: (stageRect?: ViewerStageRect | null) => void;
  resetZoom: () => void;
  toggleDoubleTapZoom: (
    clientX?: number,
    clientY?: number,
    stageRect?: ViewerStageRect | null,
  ) => void;
  applyPinch: (
    scaleRatio: number,
    centerX: number,
    centerY: number,
    startCenterX: number,
    startCenterY: number,
    startState: ViewerZoomState,
    stageRect?: ViewerStageRect | null,
  ) => void;
  panBy: (dx: number, dy: number, stageRect?: ViewerStageRect | null) => void;
  zoomByWheel: (
    deltaY: number,
    clientX: number,
    clientY: number,
    stageRect?: ViewerStageRect | null,
  ) => void;
  reclip: () => void;
  isZoomed: () => boolean;
  zoomStateRef: { current: ViewerZoomState };
};

const DEFAULT_ZOOM_STATE: ViewerZoomState = { scale: 1, x: 0, y: 0 };

function createResetState(): ViewerZoomState {
  return { scale: MIN_ZOOM_SCALE, x: 0, y: 0 };
}

function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return MIN_ZOOM_SCALE;
  return Math.min(MAX_ZOOM_SCALE, Math.max(MIN_ZOOM_SCALE, scale));
}

function isAtMinScale(scale: number): boolean {
  return scale <= MIN_ZOOM_SCALE + ZOOM_EPSILON;
}

function isValidDimension(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function clampZoomTranslation(
  x: number,
  y: number,
  scale: number,
  stageWidth: number,
  stageHeight: number,
  contentWidth?: number | null,
  contentHeight?: number | null,
  contentBoxWidth?: number | null,
  contentBoxHeight?: number | null,
): { x: number; y: number } {
  if (isAtMinScale(scale)) {
    return { x: 0, y: 0 };
  }
  const safeStageWidth = Math.max(
    Number.isFinite(stageWidth) ? stageWidth : 0,
    1,
  );
  const safeStageHeight = Math.max(
    Number.isFinite(stageHeight) ? stageHeight : 0,
    1,
  );

  const hasContentBox =
    isValidDimension(contentBoxWidth) && isValidDimension(contentBoxHeight);
  const fitWidth = hasContentBox ? contentBoxWidth : safeStageWidth;
  const fitHeight = hasContentBox ? contentBoxHeight : safeStageHeight;
  const hasContentDimensions =
    isValidDimension(contentWidth) && isValidDimension(contentHeight);

  let baseWidth: number;
  let baseHeight: number;
  if (hasContentDimensions) {
    // 图片使用 max-w-full max-h-full 渲染：小图在 1× 下保持原尺寸，不放大至填满内容盒。
    const containScale = Math.min(
      1,
      fitWidth / contentWidth,
      fitHeight / contentHeight,
    );
    baseWidth = contentWidth * containScale;
    baseHeight = contentHeight * containScale;
  } else {
    baseWidth = fitWidth;
    baseHeight = fitHeight;
  }

  // 平移钳制用舞台外框作为可视裁剪边界，未缩放基础尺寸来自扣除 padding 的拟合内容盒。
  const maxX = Math.max(0, (baseWidth * scale - safeStageWidth) / 2);
  const maxY = Math.max(0, (baseHeight * scale - safeStageHeight) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y)),
  };
}

export function useViewerZoom({
  enabled,
  resetKey,
  getStageRect,
  getContentBoxSize,
  contentAspectWidth = null,
  contentAspectHeight = null,
  getContentSize,
}: UseViewerZoomOptions): ViewerZoomController {
  const [zoomState, setZoomState] =
    useState<ViewerZoomState>(DEFAULT_ZOOM_STATE);
  const zoomStateRef = useRef<ViewerZoomState>({ ...DEFAULT_ZOOM_STATE });

  const applyState = useCallback((next: ViewerZoomState) => {
    zoomStateRef.current = next;
    setZoomState(next);
  }, []);

  const resolveStageRect = useCallback(
    (stageRect?: ViewerStageRect | null): ViewerStageRect => {
      if (stageRect) return stageRect;
      const measured = getStageRect?.();
      if (measured) return measured;
      if (typeof window !== "undefined") {
        return {
          left: 0,
          top: 0,
          width: window.innerWidth,
          height: window.innerHeight,
        };
      }
      return { left: 0, top: 0, width: 0, height: 0 };
    },
    [getStageRect],
  );

  const resolveContentSize = useCallback((): ViewerContentSize | null => {
    if (
      isValidDimension(contentAspectWidth) &&
      isValidDimension(contentAspectHeight)
    ) {
      return { width: contentAspectWidth, height: contentAspectHeight };
    }
    const measured = getContentSize?.();
    if (
      measured &&
      isValidDimension(measured.width) &&
      isValidDimension(measured.height)
    ) {
      return measured;
    }
    return null;
  }, [contentAspectHeight, contentAspectWidth, getContentSize]);

  const resolveContentBoxSize = useCallback((): ViewerContentSize | null => {
    const measured = getContentBoxSize?.();
    if (
      measured &&
      isValidDimension(measured.width) &&
      isValidDimension(measured.height)
    ) {
      return measured;
    }
    return null;
  }, [getContentBoxSize]);

  const clampTranslation = useCallback(
    (x: number, y: number, scale: number, stageRect: ViewerStageRect) => {
      const contentSize = resolveContentSize();
      const contentBox = resolveContentBoxSize();
      return clampZoomTranslation(
        x,
        y,
        scale,
        stageRect.width,
        stageRect.height,
        contentSize?.width ?? null,
        contentSize?.height ?? null,
        contentBox?.width ?? null,
        contentBox?.height ?? null,
      );
    },
    [resolveContentBoxSize, resolveContentSize],
  );

  const resetZoom = useCallback(() => {
    applyState(createResetState());
  }, [applyState]);

  const zoomIn = useCallback(
    (stageRect?: ViewerStageRect | null) => {
      if (!enabled) return;
      const current = zoomStateRef.current;
      const nextScale = clampScale(current.scale + ZOOM_STEP);
      if (isAtMinScale(nextScale)) {
        resetZoom();
        return;
      }
      const ratio = nextScale / Math.max(current.scale, MIN_ZOOM_SCALE);
      const rect = resolveStageRect(stageRect);
      const clamped = clampTranslation(
        current.x * ratio,
        current.y * ratio,
        nextScale,
        rect,
      );
      applyState({ scale: nextScale, x: clamped.x, y: clamped.y });
    },
    [applyState, clampTranslation, enabled, resetZoom, resolveStageRect],
  );

  const zoomOut = useCallback(
    (stageRect?: ViewerStageRect | null) => {
      if (!enabled) return;
      const current = zoomStateRef.current;
      const nextScale = clampScale(current.scale - ZOOM_STEP);
      if (isAtMinScale(nextScale)) {
        resetZoom();
        return;
      }
      const ratio = nextScale / Math.max(current.scale, MIN_ZOOM_SCALE);
      const rect = resolveStageRect(stageRect);
      const clamped = clampTranslation(
        current.x * ratio,
        current.y * ratio,
        nextScale,
        rect,
      );
      applyState({ scale: nextScale, x: clamped.x, y: clamped.y });
    },
    [applyState, clampTranslation, enabled, resetZoom, resolveStageRect],
  );

  const toggleDoubleTapZoom = useCallback(
    (
      clientX?: number,
      clientY?: number,
      stageRect?: ViewerStageRect | null,
    ) => {
      if (!enabled) return;
      const current = zoomStateRef.current;
      if (!isAtMinScale(current.scale)) {
        resetZoom();
        return;
      }

      const nextScale = DOUBLE_TAP_ZOOM_SCALE;
      const hasPoint =
        typeof clientX === "number" &&
        typeof clientY === "number" &&
        Number.isFinite(clientX) &&
        Number.isFinite(clientY);

      if (!hasPoint) {
        applyState({ scale: nextScale, x: 0, y: 0 });
        return;
      }

      const rect = resolveStageRect(stageRect);
      const offsetX = clientX - (rect.left + rect.width / 2);
      const offsetY = clientY - (rect.top + rect.height / 2);
      const rawX = offsetX * (1 - nextScale);
      const rawY = offsetY * (1 - nextScale);
      const clamped = clampTranslation(rawX, rawY, nextScale, rect);
      applyState({ scale: nextScale, x: clamped.x, y: clamped.y });
    },
    [applyState, clampTranslation, enabled, resetZoom, resolveStageRect],
  );

  const applyPinch = useCallback(
    (
      scaleRatio: number,
      centerX: number,
      centerY: number,
      startCenterX: number,
      startCenterY: number,
      startState: ViewerZoomState,
      stageRect?: ViewerStageRect | null,
    ) => {
      if (!enabled) return;
      if (!Number.isFinite(scaleRatio) || scaleRatio <= 0) return;
      const nextScale = clampScale(startState.scale * scaleRatio);
      if (isAtMinScale(nextScale)) {
        resetZoom();
        return;
      }

      const rect = resolveStageRect(stageRect);
      const rectCenterX = rect.left + rect.width / 2;
      const rectCenterY = rect.top + rect.height / 2;
      const safeStartScale = Math.max(startState.scale, MIN_ZOOM_SCALE);
      const startOffsetX = startCenterX - rectCenterX;
      const startOffsetY = startCenterY - rectCenterY;
      const currentOffsetX = centerX - rectCenterX;
      const currentOffsetY = centerY - rectCenterY;
      const contentX = (startOffsetX - startState.x) / safeStartScale;
      const contentY = (startOffsetY - startState.y) / safeStartScale;
      const rawX = currentOffsetX - nextScale * contentX;
      const rawY = currentOffsetY - nextScale * contentY;
      const clamped = clampTranslation(rawX, rawY, nextScale, rect);
      applyState({ scale: nextScale, x: clamped.x, y: clamped.y });
    },
    [applyState, clampTranslation, enabled, resetZoom, resolveStageRect],
  );

  const panBy = useCallback(
    (dx: number, dy: number, stageRect?: ViewerStageRect | null) => {
      if (!enabled) return;
      const current = zoomStateRef.current;
      if (isAtMinScale(current.scale)) return;
      const rect = resolveStageRect(stageRect);
      const clamped = clampTranslation(
        current.x + dx,
        current.y + dy,
        current.scale,
        rect,
      );
      applyState({ scale: current.scale, x: clamped.x, y: clamped.y });
    },
    [applyState, clampTranslation, enabled, resolveStageRect],
  );

  const zoomByWheel = useCallback(
    (
      deltaY: number,
      clientX: number,
      clientY: number,
      stageRect?: ViewerStageRect | null,
    ) => {
      if (!enabled) return;
      if (!Number.isFinite(deltaY) || deltaY === 0) return;
      const current = zoomStateRef.current;
      const direction = deltaY < 0 ? 1 : -1;
      const nextScale = clampScale(current.scale + direction * ZOOM_STEP);
      if (isAtMinScale(nextScale)) {
        resetZoom();
        return;
      }

      const rect = resolveStageRect(stageRect);
      const rectCenterX = rect.left + rect.width / 2;
      const rectCenterY = rect.top + rect.height / 2;
      const offsetX =
        typeof clientX === "number" && Number.isFinite(clientX)
          ? clientX - rectCenterX
          : 0;
      const offsetY =
        typeof clientY === "number" && Number.isFinite(clientY)
          ? clientY - rectCenterY
          : 0;
      const safeCurrentScale = Math.max(current.scale, MIN_ZOOM_SCALE);
      const contentX = (offsetX - current.x) / safeCurrentScale;
      const contentY = (offsetY - current.y) / safeCurrentScale;
      const rawX = offsetX - nextScale * contentX;
      const rawY = offsetY - nextScale * contentY;
      const clamped = clampTranslation(rawX, rawY, nextScale, rect);
      applyState({ scale: nextScale, x: clamped.x, y: clamped.y });
    },
    [applyState, clampTranslation, enabled, resetZoom, resolveStageRect],
  );

  const reclip = useCallback(() => {
    const current = zoomStateRef.current;
    if (isAtMinScale(current.scale)) return;
    const rect = resolveStageRect();
    const clamped = clampTranslation(current.x, current.y, current.scale, rect);
    if (clamped.x !== current.x || clamped.y !== current.y) {
      applyState({ scale: current.scale, x: clamped.x, y: clamped.y });
    }
  }, [applyState, clampTranslation, resolveStageRect]);

  const isZoomed = useCallback(() => {
    return !isAtMinScale(zoomStateRef.current.scale);
  }, []);

  useEffect(() => {
    zoomStateRef.current = { ...DEFAULT_ZOOM_STATE };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 切换图片或禁用缩放时必须同步归零内部缩放状态
    setZoomState((previous) =>
      previous.scale === DEFAULT_ZOOM_STATE.scale &&
      previous.x === 0 &&
      previous.y === 0
        ? previous
        : { ...DEFAULT_ZOOM_STATE },
    );
  }, [enabled, resetKey]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    window.addEventListener("resize", reclip);
    return () => window.removeEventListener("resize", reclip);
  }, [enabled, reclip]);

  const isZoomedState = !isAtMinScale(zoomState.scale);

  return {
    scale: zoomState.scale,
    x: zoomState.x,
    y: zoomState.y,
    isZoomedState,
    zoomIn,
    zoomOut,
    resetZoom,
    toggleDoubleTapZoom,
    applyPinch,
    panBy,
    zoomByWheel,
    reclip,
    isZoomed,
    zoomStateRef,
  };
}
