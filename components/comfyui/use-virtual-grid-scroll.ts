"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";

import type { Virtualizer } from "@tanstack/react-virtual";

import {
  buildModelDetailUrl,
  buildScrollAnchor,
  loadSavedScrollAnchor,
  parseLineNumberFromHash,
  resolveScrollOffsetFromAnchor,
  saveScrollAnchor,
} from "./virtual-grid-utils";
import { lineNumberToVirtualRowIndex } from "./mobile-gallery-layout";

type UseVirtualGridScrollOptions = {
  scrollElementRef: RefObject<HTMLDivElement | null>;
  rowVirtualizer: Virtualizer<HTMLDivElement, Element>;
  gridYIndexes: number[];
  rowHeight: number;
  runDir: string;
  scrollViewportWidth: number | null;
  viewMode?: string;
  suppressPersistRef?: RefObject<boolean>;
  onHashLineNavigate?: (lineNumber: number, isInitial: boolean) => void;
};

export function useVirtualGridScroll({
  scrollElementRef,
  rowVirtualizer,
  gridYIndexes,
  rowHeight,
  runDir,
  scrollViewportWidth,
  viewMode = "matrix",
  suppressPersistRef,
  onHashLineNavigate,
}: UseVirtualGridScrollOptions) {
  const didRestoreScrollRef = useRef(false);
  const onHashLineNavigateRef = useRef(onHashLineNavigate);

  useEffect(() => {
    onHashLineNavigateRef.current = onHashLineNavigate;
  }, [onHashLineNavigate]);

  const scrollToLineNumber = useCallback(
    (lineNumber: number): boolean => {
      if (
        !Number.isSafeInteger(lineNumber) ||
        lineNumber < 1 ||
        lineNumber > gridYIndexes.length
      ) {
        return false;
      }

      rowVirtualizer.scrollToIndex(
        lineNumberToVirtualRowIndex(lineNumber, viewMode),
        { align: "start" },
      );
      return true;
    },
    [gridYIndexes.length, rowVirtualizer, viewMode],
  );

  const scrollToHashLine = useCallback(
    (rawHash: string, isInitial: boolean): boolean => {
      const lineNumber = parseLineNumberFromHash(rawHash, gridYIndexes.length);
      if (lineNumber === null) {
        return false;
      }

      const onHashNavigate = onHashLineNavigateRef.current;
      if (onHashNavigate) {
        onHashNavigate(lineNumber, isInitial);
        return true;
      }

      return scrollToLineNumber(lineNumber);
    },
    [gridYIndexes.length, scrollToLineNumber],
  );

  const syncUrlHashWithLineNumber = useCallback((lineNumber: number) => {
    if (typeof window === "undefined") {
      return;
    }

    const nextUrl = buildModelDetailUrl(
      window.location.pathname,
      window.location.search,
      window.location.hash,
      { lineNumber },
    );

    window.history.replaceState(null, "", nextUrl);
  }, []);

  const syncUrlSceneIndex = useCallback((sceneIndex: number) => {
    if (typeof window === "undefined") {
      return;
    }

    const nextUrl = buildModelDetailUrl(
      window.location.pathname,
      window.location.search,
      window.location.hash,
      { sceneIndex },
    );

    window.history.replaceState(null, "", nextUrl);
  }, []);

  const persistCurrentScrollAnchor = useCallback(() => {
    if (suppressPersistRef?.current) return;

    const scrollElement = scrollElementRef.current;
    if (!scrollElement) return;

    const anchor = buildScrollAnchor(
      scrollElement.scrollTop,
      gridYIndexes,
      rowHeight,
      viewMode,
    );
    if (!anchor) return;

    saveScrollAnchor(runDir, anchor);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scrollElementRef is a stable ref
  }, [gridYIndexes, rowHeight, runDir, suppressPersistRef, viewMode]);

  useLayoutEffect(() => {
    if (didRestoreScrollRef.current) {
      return;
    }

    if (scrollViewportWidth === null) {
      return;
    }

    didRestoreScrollRef.current = true;
    if (scrollToHashLine(window.location.hash, true)) {
      return;
    }

    const anchor = loadSavedScrollAnchor(runDir);
    if (!anchor) {
      return;
    }

    const targetOffset = resolveScrollOffsetFromAnchor(
      anchor,
      gridYIndexes,
      rowHeight,
      viewMode,
    );
    if (targetOffset === null) {
      return;
    }

    rowVirtualizer.scrollToOffset(targetOffset);
  }, [
    gridYIndexes,
    rowHeight,
    rowVirtualizer,
    runDir,
    scrollToHashLine,
    scrollViewportWidth,
    viewMode,
  ]);

  useEffect(() => {
    const handleHashChange = () => {
      scrollToHashLine(window.location.hash, false);
    };

    window.addEventListener("hashchange", handleHashChange);

    return () => {
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, [scrollToHashLine]);

  useEffect(() => {
    const element = scrollElementRef.current;
    if (!element) {
      return;
    }

    let frameId: number | null = null;

    const persistOnNextFrame = () => {
      if (frameId !== null) {
        return;
      }

      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        persistCurrentScrollAnchor();
      });
    };

    element.addEventListener("scroll", persistOnNextFrame, { passive: true });

    return () => {
      element.removeEventListener("scroll", persistOnNextFrame);
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
      persistCurrentScrollAnchor();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scrollElementRef is a stable ref
  }, [persistCurrentScrollAnchor]);

  useEffect(() => {
    if (!didRestoreScrollRef.current) {
      return;
    }

    persistCurrentScrollAnchor();
  }, [persistCurrentScrollAnchor]);

  return { scrollToLineNumber, syncUrlHashWithLineNumber, syncUrlSceneIndex };
}
