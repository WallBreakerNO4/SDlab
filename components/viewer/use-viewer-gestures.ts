"use client";

import { useCallback, useRef } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
} from "react";

export const SWIPE_THRESHOLD_PX = 48;
export const SWIPE_DIRECTION_RATIO = 1.25;
export const TAP_MAX_DISTANCE_PX = 10;
export const TAP_MAX_DURATION_MS = 500;
export const TOUCH_DEDUPE_MS = 600;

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

export type UseViewerGesturesOptions = {
  canSwipe?: boolean | (() => boolean);
  canToggleChrome?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onToggleChrome?: () => void;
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
};

type ActiveGesture = {
  source: "touch" | "pointer";
  pointerId: number | null;
  pointerType: string;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startTime: number;
};

function distanceFromStart(gesture: ActiveGesture, x: number, y: number) {
  return Math.hypot(x - gesture.startX, y - gesture.startY);
}

export function useViewerGestures(
  options: UseViewerGesturesOptions = {},
): ViewerGestureHandlers {
  const {
    canSwipe = true,
    canToggleChrome = true,
    onPrev,
    onNext,
    onToggleChrome,
  } = options;

  const activeGestureRef = useRef<ActiveGesture | null>(null);
  const lastTouchStartRef = useRef<number>(-Infinity);
  const lastTouchEndRef = useRef<number>(-Infinity);
  const suppressClickRef = useRef(false);

  const resolveCanSwipe = useCallback(() => {
    if (typeof canSwipe === "function") return canSwipe();
    return canSwipe;
  }, [canSwipe]);

  const finishGesture = useCallback(
    (gesture: ActiveGesture, endX: number, endY: number) => {
      const dx = endX - gesture.startX;
      const dy = endY - gesture.startY;
      const duration = Date.now() - gesture.startTime;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const isSwipe =
        absX >= SWIPE_THRESHOLD_PX &&
        absX > absY * SWIPE_DIRECTION_RATIO &&
        resolveCanSwipe();

      if (isSwipe) {
        suppressClickRef.current = true;
        if (dx < 0) {
          onNext?.();
        } else {
          onPrev?.();
        }
        return;
      }

      const moved =
        distanceFromStart(gesture, endX, endY) >= TAP_MAX_DISTANCE_PX;
      if (moved) {
        suppressClickRef.current = true;
        return;
      }

      const isTap =
        duration < TAP_MAX_DURATION_MS && canToggleChrome === true;

      // 触摸与非鼠标指针在抬手时完成轻触；鼠标轻触由 click 兜底处理，避免触发两次。
      if (isTap && (gesture.source === "touch" || gesture.pointerType !== "mouse")) {
        suppressClickRef.current = true;
        onToggleChrome?.();
      }
    },
    [canToggleChrome, onNext, onPrev, onToggleChrome, resolveCanSwipe],
  );

  const handleTouchStart = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      if (isGestureIgnoredTarget(event.target)) return;

      const now = Date.now();
      lastTouchStartRef.current = now;
      suppressClickRef.current = false;

      if (event.touches.length > 1) {
        activeGestureRef.current = null;
        return;
      }

      const touch = event.touches[0];
      if (!touch) return;

      activeGestureRef.current = {
        source: "touch",
        pointerId: null,
        pointerType: "touch",
        startX: touch.clientX,
        startY: touch.clientY,
        lastX: touch.clientX,
        lastY: touch.clientY,
        startTime: now,
      };
    },
    [],
  );

  const handleTouchMove = useCallback((event: ReactTouchEvent<HTMLElement>) => {
    const gesture = activeGestureRef.current;
    if (!gesture || gesture.source !== "touch") return;

    if (event.touches.length > 1) {
      activeGestureRef.current = null;
      suppressClickRef.current = true;
      return;
    }

    const touch = event.touches[0];
    if (!touch) return;
    gesture.lastX = touch.clientX;
    gesture.lastY = touch.clientY;
  }, []);

  const handleTouchEnd = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      lastTouchEndRef.current = Date.now();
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
    const gesture = activeGestureRef.current;
    if (!gesture || gesture.source !== "touch") return;
    activeGestureRef.current = null;
    suppressClickRef.current = true;
  }, []);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (isGestureIgnoredTarget(event.target)) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!event.isPrimary) return;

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

      suppressClickRef.current = false;
      activeGestureRef.current = {
        source: "pointer",
        pointerId: event.pointerId,
        pointerType: event.pointerType || "mouse",
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        startTime: now,
      };
    },
    [],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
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

      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
    },
    [],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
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
      if (isGestureIgnoredTarget(event.target)) return;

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
      if (activeGestureRef.current) return;

      if (canToggleChrome) {
        onToggleChrome?.();
      }
    },
    [canToggleChrome, onToggleChrome],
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
  };
}
