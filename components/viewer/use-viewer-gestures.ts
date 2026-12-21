"use client";

import { useCallback, useEffect, useRef } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
  WheelEvent as ReactWheelEvent,
} from "react";

import type { ViewerZoomState } from "./types";

export const SWIPE_THRESHOLD_PX = 48;
export const SWIPE_DIRECTION_RATIO = 1.25;
export const TAP_MAX_DISTANCE_PX = 10;
export const TAP_MAX_DURATION_MS = 500;
export const TOUCH_DEDUPE_MS = 600;
export const DOUBLE_TAP_DELAY_MS = 280;
export const DOUBLE_TAP_CHROME_RECOVERY_MS = 600;
export const DOUBLE_TAP_MAX_DISTANCE_PX = 40;

const IGNORED_GESTURE_SELECTOR =
  '[data-viewer-chrome="true"], [data-viewer-ignore-gesture="true"], button, a, input, textarea, select, [role="button"]';

export function isGestureIgnoredTarget(target: EventTarget | null): boolean {
  if (!target) return false;

  const element =
    typeof Element !== "undefined" && target instanceof Element
      ? target
      : typeof Node !== "undefined" && target instanceof Node
        ? target.parentElement
        : null;

  if (!element) return false;
  return element.closest(IGNORED_GESTURE_SELECTOR) !== null;
}

export type PinchMovePayload = {
  scaleRatio: number;
  centerX: number;
  centerY: number;
  startCenterX: number;
  startCenterY: number;
  startState: ViewerZoomState;
};

export type UseViewerGesturesOptions = {
  canSwipe?: boolean | (() => boolean);
  canToggleChrome?: boolean;
  canZoom?: boolean | (() => boolean);
  isZoomed?: () => boolean;
  getZoomState?: () => ViewerZoomState;
  onPrev?: () => void;
  onNext?: () => void;
  onToggleChrome?: () => void;
  onPinchMove?: (payload: PinchMovePayload) => void;
  onPanMove?: (dx: number, dy: number) => void;
  onDoubleTap?: (clientX: number, clientY: number) => void;
  onWheelZoom?: (deltaY: number, clientX: number, clientY: number) => void;
};

export type ViewerGestureHandlers = {
  onTouchStart: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchMove: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchEnd: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchCancel: (event: ReactTouchEvent<HTMLElement>) => void;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  onClick: (event: ReactMouseEvent<HTMLElement>) => void;
  onWheel: (event: ReactWheelEvent<HTMLElement>) => void;
};

type GestureMode = "swipe" | "pan";

type ActiveGesture = {
  source: "touch" | "pointer";
  pointerId: number | null;
  pointerType: string;
  mode: GestureMode;
  moved: boolean;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startTime: number;
};

type PinchSession = {
  initialDistance: number;
  startCenterX: number;
  startCenterY: number;
  startState: ViewerZoomState;
};

type Point = {
  x: number;
  y: number;
};

const DEFAULT_ZOOM_STATE: ViewerZoomState = { scale: 1, x: 0, y: 0 };

function distanceFromStart(gesture: ActiveGesture, x: number, y: number) {
  return Math.hypot(x - gesture.startX, y - gesture.startY);
}

function getPinchGeometry(first: Point, second: Point) {
  const distance = Math.max(
    1,
    Math.hypot(second.x - first.x, second.y - first.y),
  );
  return {
    distance,
    centerX: (first.x + second.x) / 2,
    centerY: (first.y + second.y) / 2,
  };
}

function createPinchSession(
  points: Point[],
  zoomState: ViewerZoomState | undefined,
): PinchSession | null {
  if (points.length < 2) return null;
  const first = points[0];
  const second = points[1];
  if (!first || !second) return null;
  const geometry = getPinchGeometry(first, second);
  const startState = zoomState ?? DEFAULT_ZOOM_STATE;
  return {
    initialDistance: geometry.distance,
    startCenterX: geometry.centerX,
    startCenterY: geometry.centerY,
    startState: { ...startState },
  };
}

type TouchPointList = {
  length: number;
  item(index: number): { clientX: number; clientY: number } | null;
};

function getTouchPoints(touches: TouchPointList): Point[] {
  const points: Point[] = [];
  for (let index = 0; index < touches.length; index += 1) {
    const touch = touches.item(index);
    if (touch) {
      points.push({ x: touch.clientX, y: touch.clientY });
    }
  }
  return points;
}

export function useViewerGestures(
  options: UseViewerGesturesOptions = {},
): ViewerGestureHandlers {
  const {
    canSwipe = true,
    canToggleChrome = true,
    canZoom = false,
    isZoomed,
    getZoomState,
    onPrev,
    onNext,
    onToggleChrome,
    onPinchMove,
    onPanMove,
    onDoubleTap,
    onWheelZoom,
  } = options;

  const activeGestureRef = useRef<ActiveGesture | null>(null);
  const activePointersRef = useRef<Map<number, Point>>(new Map());
  const touchPinchRef = useRef<PinchSession | null>(null);
  const pointerPinchRef = useRef<PinchSession | null>(null);
  const pinchSessionActiveRef = useRef(false);
  const lastTouchStartRef = useRef<number>(-Infinity);
  const lastTouchEndRef = useRef<number>(-Infinity);
  const suppressClickRef = useRef(false);
  const lastTapRef = useRef<{ x: number; y: number; time: number } | null>(
    null,
  );
  const lastMouseChromeToggleRef = useRef<{
    x: number;
    y: number;
    time: number;
  } | null>(null);
  const pendingTapTimerRef = useRef<number | null>(null);

  const resolveCanSwipe = useCallback(() => {
    if (typeof canSwipe === "function") return canSwipe();
    return canSwipe;
  }, [canSwipe]);

  const resolveCanZoom = useCallback(() => {
    if (typeof canZoom === "function") return canZoom();
    return canZoom;
  }, [canZoom]);

  const clearPendingTap = useCallback(() => {
    if (pendingTapTimerRef.current !== null) {
      window.clearTimeout(pendingTapTimerRef.current);
      pendingTapTimerRef.current = null;
    }
  }, []);

  const cancelTapDetection = useCallback(() => {
    clearPendingTap();
    lastTapRef.current = null;
  }, [clearPendingTap]);

  useEffect(() => {
    return () => {
      clearPendingTap();
    };
  }, [clearPendingTap]);

  const handleTap = useCallback(
    (clientX: number, clientY: number, source: "mouse" | "other" = "other") => {
      const now = Date.now();
      if (resolveCanZoom()) {
        const lastTap = lastTapRef.current;
        if (
          lastTap &&
          now - lastTap.time <= DOUBLE_TAP_DELAY_MS &&
          Math.hypot(clientX - lastTap.x, clientY - lastTap.y) <=
            DOUBLE_TAP_MAX_DISTANCE_PX
        ) {
          clearPendingTap();
          lastTapRef.current = null;
          lastMouseChromeToggleRef.current = null;
          onDoubleTap?.(clientX, clientY);
          return;
        }

        lastTapRef.current = { x: clientX, y: clientY, time: now };
        if (source === "mouse") {
          lastMouseChromeToggleRef.current = null;
        }
        clearPendingTap();
        pendingTapTimerRef.current = window.setTimeout(() => {
          pendingTapTimerRef.current = null;
          lastTapRef.current = null;
          if (canToggleChrome) {
            onToggleChrome?.();
            if (source === "mouse") {
              lastMouseChromeToggleRef.current = {
                x: clientX,
                y: clientY,
                time: Date.now(),
              };
            }
          }
        }, DOUBLE_TAP_DELAY_MS);
        return;
      }

      if (canToggleChrome) {
        onToggleChrome?.();
      }
    },
    [
      canToggleChrome,
      clearPendingTap,
      onDoubleTap,
      onToggleChrome,
      resolveCanZoom,
    ],
  );

  const finishGesture = useCallback(
    (gesture: ActiveGesture, endX: number, endY: number) => {
      const dx = endX - gesture.startX;
      const dy = endY - gesture.startY;
      const duration = Date.now() - gesture.startTime;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const moved =
        gesture.moved ||
        distanceFromStart(gesture, endX, endY) >= TAP_MAX_DISTANCE_PX;

      if (gesture.mode === "pan") {
        if (moved) {
          cancelTapDetection();
          suppressClickRef.current = true;
          return;
        }
        if (duration < TAP_MAX_DURATION_MS) {
          if (gesture.source === "touch" || gesture.pointerType !== "mouse") {
            suppressClickRef.current = true;
            handleTap(endX, endY);
          }
        }
        return;
      }

      const isSwipe =
        !(isZoomed?.() === true) &&
        absX >= SWIPE_THRESHOLD_PX &&
        absX > absY * SWIPE_DIRECTION_RATIO &&
        resolveCanSwipe();

      if (isSwipe) {
        cancelTapDetection();
        suppressClickRef.current = true;
        if (dx < 0) {
          onNext?.();
        } else {
          onPrev?.();
        }
        return;
      }

      if (moved) {
        cancelTapDetection();
        suppressClickRef.current = true;
        return;
      }

      if (duration < TAP_MAX_DURATION_MS) {
        if (gesture.source === "touch" || gesture.pointerType !== "mouse") {
          suppressClickRef.current = true;
          handleTap(endX, endY);
        }
      }
    },
    [cancelTapDetection, handleTap, isZoomed, onNext, onPrev, resolveCanSwipe],
  );

  const handleTouchStart = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      if (isGestureIgnoredTarget(event.target)) {
        cancelTapDetection();
        return;
      }

      const now = Date.now();
      lastTouchStartRef.current = now;
      suppressClickRef.current = false;
      clearPendingTap();

      if (event.touches.length >= 2) {
        activeGestureRef.current = null;
        suppressClickRef.current = true;
        if (resolveCanZoom()) {
          cancelTapDetection();
          const pinch = createPinchSession(
            getTouchPoints(event.touches),
            getZoomState?.(),
          );
          if (pinch) {
            touchPinchRef.current = pinch;
            pinchSessionActiveRef.current = true;
          }
        }
        return;
      }

      if (pinchSessionActiveRef.current) {
        activeGestureRef.current = null;
        suppressClickRef.current = true;
        return;
      }

      const touch = event.touches[0];
      if (!touch) return;

      const zoomed = isZoomed?.() === true;
      activeGestureRef.current = {
        source: "touch",
        pointerId: null,
        pointerType: "touch",
        mode: zoomed ? "pan" : "swipe",
        moved: false,
        startX: touch.clientX,
        startY: touch.clientY,
        lastX: touch.clientX,
        lastY: touch.clientY,
        startTime: now,
      };
    },
    [
      cancelTapDetection,
      clearPendingTap,
      getZoomState,
      isZoomed,
      resolveCanZoom,
    ],
  );

  const handleTouchMove = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      const touchPinch = touchPinchRef.current;
      if (touchPinch || pinchSessionActiveRef.current) {
        if (!touchPinch) return;
        if (event.touches.length >= 2) {
          const touches = getTouchPoints(event.touches);
          const first = touches[0];
          const second = touches[1];
          if (!first || !second) return;
          const geometry = getPinchGeometry(first, second);
          onPinchMove?.({
            scaleRatio: geometry.distance / touchPinch.initialDistance,
            centerX: geometry.centerX,
            centerY: geometry.centerY,
            startCenterX: touchPinch.startCenterX,
            startCenterY: touchPinch.startCenterY,
            startState: touchPinch.startState,
          });
        }
        return;
      }

      const gesture = activeGestureRef.current;
      if (!gesture || gesture.source !== "touch") return;

      if (event.touches.length >= 2) {
        activeGestureRef.current = null;
        suppressClickRef.current = true;
        if (resolveCanZoom()) {
          cancelTapDetection();
          const pinch = createPinchSession(
            getTouchPoints(event.touches),
            getZoomState?.(),
          );
          if (pinch) {
            touchPinchRef.current = pinch;
            pinchSessionActiveRef.current = true;
          }
        }
        return;
      }

      const touch = event.touches[0];
      if (!touch) return;

      if (gesture.mode === "pan") {
        const dx = touch.clientX - gesture.lastX;
        const dy = touch.clientY - gesture.lastY;
        gesture.lastX = touch.clientX;
        gesture.lastY = touch.clientY;
        if (dx !== 0 || dy !== 0) {
          onPanMove?.(dx, dy);
        }
        if (
          distanceFromStart(gesture, touch.clientX, touch.clientY) >=
          TAP_MAX_DISTANCE_PX
        ) {
          gesture.moved = true;
          cancelTapDetection();
        }
        return;
      }

      gesture.lastX = touch.clientX;
      gesture.lastY = touch.clientY;
    },
    [cancelTapDetection, getZoomState, onPanMove, onPinchMove, resolveCanZoom],
  );

  const handleTouchEnd = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      lastTouchEndRef.current = Date.now();

      if (touchPinchRef.current || pinchSessionActiveRef.current) {
        activeGestureRef.current = null;
        suppressClickRef.current = true;
        if (event.touches.length === 0) {
          touchPinchRef.current = null;
          if (!pointerPinchRef.current) {
            pinchSessionActiveRef.current = false;
          }
        }
        return;
      }

      const gesture = activeGestureRef.current;
      if (!gesture || gesture.source !== "touch") return;
      activeGestureRef.current = null;

      const touch = event.changedTouches[0];
      finishGesture(
        gesture,
        touch ? touch.clientX : gesture.lastX,
        touch ? touch.clientY : gesture.lastY,
      );
    },
    [finishGesture],
  );

  const handleTouchCancel = useCallback(() => {
    lastTouchEndRef.current = Date.now();
    activeGestureRef.current = null;
    suppressClickRef.current = true;
    if (touchPinchRef.current) {
      touchPinchRef.current = null;
      if (!pointerPinchRef.current) {
        pinchSessionActiveRef.current = false;
      }
    }
  }, []);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (isGestureIgnoredTarget(event.target)) {
        cancelTapDetection();
        return;
      }
      if (event.pointerType === "mouse" && event.button !== 0) return;

      const now = Date.now();
      if (
        event.pointerType === "touch" &&
        now - lastTouchStartRef.current < TOUCH_DEDUPE_MS
      ) {
        return;
      }
      if (
        activeGestureRef.current?.source === "touch" &&
        now - lastTouchStartRef.current < TOUCH_DEDUPE_MS
      ) {
        return;
      }

      clearPendingTap();
      activePointersRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      if (activePointersRef.current.size >= 2) {
        activeGestureRef.current = null;
        suppressClickRef.current = true;
        cancelTapDetection();
        if (resolveCanZoom() && !pointerPinchRef.current) {
          const pinch = createPinchSession(
            Array.from(activePointersRef.current.values()),
            getZoomState?.(),
          );
          if (pinch) {
            pointerPinchRef.current = pinch;
            pinchSessionActiveRef.current = true;
          }
        }
        return;
      }

      if (!event.isPrimary) return;

      suppressClickRef.current = false;
      const zoomed = isZoomed?.() === true;
      activeGestureRef.current = {
        source: "pointer",
        pointerId: event.pointerId,
        pointerType: event.pointerType || "mouse",
        mode: zoomed ? "pan" : "swipe",
        moved: false,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        startTime: now,
      };
    },
    [
      cancelTapDetection,
      clearPendingTap,
      getZoomState,
      isZoomed,
      resolveCanZoom,
    ],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const tracked = activePointersRef.current.get(event.pointerId);
      if (tracked) {
        tracked.x = event.clientX;
        tracked.y = event.clientY;
      }

      const pointerPinch = pointerPinchRef.current;
      if (pointerPinch) {
        if (activePointersRef.current.size >= 2) {
          const points = Array.from(activePointersRef.current.values());
          const first = points[0];
          const second = points[1];
          if (first && second) {
            const geometry = getPinchGeometry(first, second);
            onPinchMove?.({
              scaleRatio: geometry.distance / pointerPinch.initialDistance,
              centerX: geometry.centerX,
              centerY: geometry.centerY,
              startCenterX: pointerPinch.startCenterX,
              startCenterY: pointerPinch.startCenterY,
              startState: pointerPinch.startState,
            });
          }
        }
        return;
      }

      if (pinchSessionActiveRef.current) return;

      const gesture = activeGestureRef.current;
      if (!gesture || gesture.source !== "pointer") return;
      if (gesture.pointerId !== null && event.pointerId !== gesture.pointerId) {
        return;
      }
      if (
        gesture.pointerType === "touch" &&
        Date.now() - lastTouchStartRef.current < TOUCH_DEDUPE_MS
      ) {
        return;
      }

      if (gesture.mode === "pan") {
        const dx = event.clientX - gesture.lastX;
        const dy = event.clientY - gesture.lastY;
        gesture.lastX = event.clientX;
        gesture.lastY = event.clientY;
        if (dx !== 0 || dy !== 0) {
          onPanMove?.(dx, dy);
        }
        if (
          distanceFromStart(gesture, event.clientX, event.clientY) >=
          TAP_MAX_DISTANCE_PX
        ) {
          gesture.moved = true;
          cancelTapDetection();
        }
        return;
      }

      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
    },
    [cancelTapDetection, onPanMove, onPinchMove],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      activePointersRef.current.delete(event.pointerId);

      if (pointerPinchRef.current) {
        activeGestureRef.current = null;
        suppressClickRef.current = true;
        if (activePointersRef.current.size === 0) {
          pointerPinchRef.current = null;
          if (!touchPinchRef.current) {
            pinchSessionActiveRef.current = false;
          }
        }
        return;
      }

      const gesture = activeGestureRef.current;
      if (!gesture || gesture.source !== "pointer") return;
      if (gesture.pointerId !== null && event.pointerId !== gesture.pointerId) {
        return;
      }
      if (
        gesture.pointerType === "touch" &&
        Date.now() - lastTouchStartRef.current < TOUCH_DEDUPE_MS
      ) {
        return;
      }

      activeGestureRef.current = null;
      finishGesture(gesture, event.clientX, event.clientY);
    },
    [finishGesture],
  );

  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      activePointersRef.current.delete(event.pointerId);

      if (pointerPinchRef.current) {
        activeGestureRef.current = null;
        suppressClickRef.current = true;
        if (activePointersRef.current.size === 0) {
          pointerPinchRef.current = null;
          if (!touchPinchRef.current) {
            pinchSessionActiveRef.current = false;
          }
        }
        return;
      }

      const gesture = activeGestureRef.current;
      if (!gesture || gesture.source !== "pointer") return;
      if (gesture.pointerId !== null && event.pointerId !== gesture.pointerId) {
        return;
      }

      activeGestureRef.current = null;
      suppressClickRef.current = true;
    },
    [],
  );

  const handleClick = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (isGestureIgnoredTarget(event.target)) {
        cancelTapDetection();
        return;
      }

      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        return;
      }

      const now = Date.now();
      if (
        now - lastTouchStartRef.current < TOUCH_DEDUPE_MS ||
        now - lastTouchEndRef.current < TOUCH_DEDUPE_MS
      ) {
        return;
      }
      if (activeGestureRef.current || pinchSessionActiveRef.current) return;

      if (event.detail >= 2 && resolveCanZoom()) {
        if (pendingTapTimerRef.current !== null) {
          clearPendingTap();
          lastTapRef.current = null;
          lastMouseChromeToggleRef.current = null;
          onDoubleTap?.(event.clientX, event.clientY);
          return;
        }

        const lastToggle = lastMouseChromeToggleRef.current;
        if (
          lastToggle &&
          now - lastToggle.time <= DOUBLE_TAP_CHROME_RECOVERY_MS &&
          Math.hypot(
            event.clientX - lastToggle.x,
            event.clientY - lastToggle.y,
          ) <= DOUBLE_TAP_MAX_DISTANCE_PX
        ) {
          lastMouseChromeToggleRef.current = null;
          if (canToggleChrome) onToggleChrome?.();
          onDoubleTap?.(event.clientX, event.clientY);
          return;
        }
      }

      handleTap(event.clientX, event.clientY, "mouse");
    },
    [
      cancelTapDetection,
      canToggleChrome,
      clearPendingTap,
      handleTap,
      onDoubleTap,
      onToggleChrome,
      resolveCanZoom,
    ],
  );

  const handleWheel = useCallback(
    (event: ReactWheelEvent<HTMLElement>) => {
      if (isGestureIgnoredTarget(event.target)) {
        cancelTapDetection();
        return;
      }
      if (!resolveCanZoom()) return;
      if (event.ctrlKey || event.metaKey) return;
      if (event.deltaY === 0) return;
      onWheelZoom?.(event.deltaY, event.clientX, event.clientY);
    },
    [cancelTapDetection, onWheelZoom, resolveCanZoom],
  );

  return {
    onTouchStart: handleTouchStart,
    onTouchMove: handleTouchMove,
    onTouchEnd: handleTouchEnd,
    onTouchCancel: handleTouchCancel,
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
    onPointerCancel: handlePointerCancel,
    onClick: handleClick,
    onWheel: handleWheel,
  };
}
