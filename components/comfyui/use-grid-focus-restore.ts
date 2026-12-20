"use client";

import { useCallback, useEffect, useRef } from "react";

export type FocusOriginHandle = {
  element: HTMLElement | null;
  capturedAt: number;
};

export function captureFocusOrigin(
  explicitElement?: HTMLElement | null,
): FocusOriginHandle {
  const capturedAt = Date.now();
  if (
    typeof HTMLElement !== "undefined" &&
    explicitElement instanceof HTMLElement
  ) {
    return { element: explicitElement, capturedAt };
  }

  if (
    typeof document !== "undefined" &&
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
  ) {
    return { element: document.activeElement, capturedAt };
  }

  return { element: null, capturedAt };
}

function isFocusableCandidate(el: HTMLElement | null | undefined): el is HTMLElement {
  return Boolean(
    el &&
      el.isConnected &&
      !(el as HTMLButtonElement).disabled &&
      el.getClientRects().length > 0,
  );
}

export function restoreFocusOrigin(
  handle: FocusOriginHandle | null,
  fallbackElement?: HTMLElement | null,
): boolean {
  const candidate = isFocusableCandidate(handle?.element)
    ? handle.element
    : isFocusableCandidate(fallbackElement)
      ? fallbackElement
      : null;
  if (!candidate) return false;

  candidate.focus({ preventScroll: true });
  return true;
}

export function useFocusRestore(): {
  captureFocus: (explicitElement?: HTMLElement | null) => FocusOriginHandle;
  scheduleRestoreFocus: (
    handle: FocusOriginHandle | null,
    fallbackResolver?: () => HTMLElement | null,
  ) => void;
  cancelScheduledRestore: () => void;
} {
  const rafIdRef = useRef<number | null>(null);

  const cancelScheduledRestore = useCallback(() => {
    if (rafIdRef.current !== null) {
      if (typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        if (typeof cancelAnimationFrame !== "undefined") {
          cancelAnimationFrame(rafIdRef.current);
        }
        rafIdRef.current = null;
      }
    };
  }, []);

  const captureFocus = useCallback(
    (explicitElement?: HTMLElement | null): FocusOriginHandle =>
      captureFocusOrigin(explicitElement),
    [],
  );

  const scheduleRestoreFocus = useCallback(
    (
      handle: FocusOriginHandle | null,
      fallbackResolver?: () => HTMLElement | null,
    ) => {
      cancelScheduledRestore();
      const runRestore = () => {
        rafIdRef.current = null;
        restoreFocusOrigin(handle, fallbackResolver?.() ?? null);
      };
      if (typeof requestAnimationFrame === "undefined") {
        runRestore();
        return;
      }
      rafIdRef.current = requestAnimationFrame(runRestore);
    },
    [cancelScheduledRestore],
  );

  return { captureFocus, scheduleRestoreFocus, cancelScheduledRestore };
}
