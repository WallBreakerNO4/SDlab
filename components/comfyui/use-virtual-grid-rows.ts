"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";
import { isNsfwEnabled } from "@/lib/env/public";
import { PRIVATE_ROW_CACHE_VERSION } from "@/lib/private-object-constants";
import {
  privateObjectProxyUrl,
  publicObjectUrl,
} from "@/lib/r2-url";

import {
  BoundedRowCache,
  GLOBAL_ROW_CACHE_MAX_ENTRIES,
  INSTANCE_ROW_CACHE_MAX_ENTRIES,
  MAX_PREFETCH_QUEUE_BUDGET,
  type RowCacheReader,
} from "./row-cache-lru";
import type { CachedRow, RowCell, RowMeta } from "./virtual-grid-types";
import { normalizeRowPayload } from "./virtual-grid-utils";

const MAX_CONCURRENT = 4;

type RowRequestPriority = "high" | "prefetch";

const globalRowCache = new BoundedRowCache<string, CachedRow>(
  GLOBAL_ROW_CACHE_MAX_ENTRIES,
);

function makeGlobalCacheKey(
  runDir: string,
  releaseId: string,
  viewerVariant: string,
  yIndex: number,
  cacheVersion: string | null = null,
): string {
  const versionSuffix = cacheVersion ? `@${cacheVersion}` : "";
  return `${runDir}/${releaseId}/${viewerVariant}${versionSuffix}/${yIndex}`;
}

type UseVirtualGridRowsOptions = {
  runDir: string;
  showNsfw: boolean;
  releaseId: string | null;
  viewAccess: RunViewAccess | null;
  onRefreshViewAccess: () => Promise<RunViewAccess | null>;
};

type SyncViewportRowsParams = {
  visibleYIndexes: readonly number[];
  prefetchYIndexes: readonly number[];
  pinnedYIndexes?: readonly number[];
};

function buildRowManifestUrl(options: {
  runDir: string;
  yIndex: number;
  releaseId: string;
  showNsfw: boolean;
  viewAccess: RunViewAccess | null;
  cacheVersion?: string | null;
}): string {
  const { runDir, yIndex, releaseId, showNsfw, viewAccess, cacheVersion } =
    options;
  if (!viewAccess) {
    return publicObjectUrl(
      `runs/${runDir}/view/v2/${releaseId}/rows/public/${yIndex}.json`,
    );
  }

  const viewerVariant = showNsfw ? "auth_nsfw" : "auth_sfw";
  return privateObjectProxyUrl(
    `runs/${runDir}/view/v2/${releaseId}/rows/${viewerVariant}/${yIndex}.json`,
    viewAccess.grant,
    { cacheVersion },
  );
}

function pickRepresentativeMeta(cell: RowCell): RowMeta | null {
  return (
    cell.items.find((item) => item.display || item.thumb)?.meta ??
    cell.items[0]?.meta ??
    null
  );
}

export function useVirtualGridRows({
  runDir,
  showNsfw,
  releaseId,
  viewAccess,
  onRefreshViewAccess,
}: UseVirtualGridRowsOptions) {
  const rowCacheRef = useRef<BoundedRowCache<number, CachedRow>>(
    new BoundedRowCache(INSTANCE_ROW_CACHE_MAX_ENTRIES),
  );
  const rowRequestsRef = useRef<Map<number, AbortController>>(new Map());
  const highPendingRef = useRef<Set<number>>(new Set());
  const prefetchPendingRef = useRef<Set<number>>(new Set());
  const runningCountRef = useRef(0);
  const flushPendingRef = useRef<() => void>(() => {});
  const scopeEpochRef = useRef(0);
  const rowTokenMapRef = useRef<Map<number, number>>(new Map());
  const forceNoStoreYIndexesRef = useRef<Set<number>>(new Set());
  const retryingYIndexesRef = useRef<Set<number>>(new Set());
  const protectedYIndexesRef = useRef<Set<number>>(new Set());
  const versionCommitScheduledRef = useRef(false);
  const [rowCacheVersion, setRowCacheVersion] = useState(0);

  const scheduleVersionBump = useCallback(() => {
    if (versionCommitScheduledRef.current) return;
    versionCommitScheduledRef.current = true;
    queueMicrotask(() => {
      versionCommitScheduledRef.current = false;
      setRowCacheVersion((value) => value + 1);
    });
  }, []);

  const viewerVariant = viewAccess
    ? showNsfw
      ? "auth_nsfw"
      : "auth_sfw"
    : "public";
  const privateRowCacheVersion =
    viewAccess && !showNsfw && !isNsfwEnabled()
      ? PRIVATE_ROW_CACHE_VERSION
      : null;
  const cacheViewerVariant = privateRowCacheVersion
    ? `${viewerVariant}@${privateRowCacheVersion}`
    : viewerVariant;

  useEffect(() => {
    scopeEpochRef.current += 1;
    for (const controller of rowRequestsRef.current.values()) {
      controller.abort();
    }
    rowRequestsRef.current.clear();
    highPendingRef.current.clear();
    prefetchPendingRef.current.clear();
    runningCountRef.current = 0;
    rowTokenMapRef.current.clear();
    forceNoStoreYIndexesRef.current.clear();
    retryingYIndexesRef.current.clear();
    protectedYIndexesRef.current = new Set();
    rowCacheRef.current.clear();

    if (!releaseId) return;
    let didHydrate = false;
    const prefix = `${runDir}/${releaseId}/${cacheViewerVariant}/`;
    for (const [key, cached] of globalRowCache.entries()) {
      if (key.startsWith(prefix) && !rowCacheRef.current.has(cached.yIndex)) {
        rowCacheRef.current.set(cached.yIndex, cached);
        didHydrate = true;
      }
    }
    if (didHydrate) {
      scheduleVersionBump();
    }
  }, [
    cacheViewerVariant,
    privateRowCacheVersion,
    releaseId,
    runDir,
    scheduleVersionBump,
  ]);

  const doFetchRow = useCallback(
    async (yIndex: number): Promise<void> => {
      const rid = releaseId;
      if (!rid) return;

      const fetchScopeEpoch = scopeEpochRef.current;
      const fetchRowToken = rowTokenMapRef.current.get(yIndex) ?? 0;
      const forceNoStore = forceNoStoreYIndexesRef.current.delete(yIndex);
      const controller = new AbortController();
      rowRequestsRef.current.set(yIndex, controller);

      const isCurrent = () =>
        fetchScopeEpoch === scopeEpochRef.current &&
        fetchRowToken === (rowTokenMapRef.current.get(yIndex) ?? 0);

      const commitRow = (row: CachedRow): boolean => {
        if (!isCurrent()) return false;
        rowCacheRef.current.set(
          yIndex,
          row,
          protectedYIndexesRef.current,
        );
        retryingYIndexesRef.current.delete(yIndex);
        scheduleVersionBump();
        return true;
      };

      try {
        const fetchInit = forceNoStore
          ? { signal: controller.signal, cache: "no-store" as const }
          : { signal: controller.signal, cache: "force-cache" as const };

        const fetchRow = (access: RunViewAccess | null) =>
          fetch(
            buildRowManifestUrl({
              runDir,
              yIndex,
              releaseId: rid,
              showNsfw,
              viewAccess: access,
              cacheVersion: privateRowCacheVersion,
            }),
            fetchInit,
          );

        let response = await fetchRow(viewAccess);

        if (response.status === 403 && viewAccess) {
          const refreshedAccess = await onRefreshViewAccess();
          const expectedViewerVariant = showNsfw ? "auth_nsfw" : "auth_sfw";
          if (
            refreshedAccess?.release_id === rid &&
            refreshedAccess.viewer_variant === expectedViewerVariant &&
            isCurrent()
          ) {
            response = await fetchRow(refreshedAccess);
          }
        }

        if (!isCurrent()) return;

        if (response.status === 404) {
          commitRow({
            status: "error",
            yIndex,
            error: "not-found",
          });
          return;
        }

        if (!response.ok) {
          commitRow({
            status: "error",
            yIndex,
            error: `http-${response.status}`,
          });
          return;
        }

        const raw: unknown = await response.json();
        if (!isCurrent()) return;
        const payload = normalizeRowPayload(raw, yIndex);
        if (!payload) {
          commitRow({
            status: "error",
            yIndex,
            error: "invalid-payload",
          });
          return;
        }

        const cellsByX = new Map<number, RowCell>();
        let representativeMeta: RowMeta | null = null;
        for (const cell of payload.cells) {
          if (cell.items.length === 0) {
            continue;
          }
          cellsByX.set(cell.x_index, cell);
          if (!representativeMeta) {
            representativeMeta = pickRepresentativeMeta(cell);
          }
        }

        const readyRow: CachedRow = {
          status: "ready",
          yIndex,
          yValue: representativeMeta?.y_value ?? null,
          representativeMeta,
          cellsByX,
        };
        if (!commitRow(readyRow)) return;
        globalRowCache.set(
          makeGlobalCacheKey(
            runDir,
            rid,
            viewerVariant,
            yIndex,
            privateRowCacheVersion,
          ),
          readyRow,
        );
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }

        commitRow({
          status: "error",
          yIndex,
          error: "fetch-failed",
        });
      } finally {
        if (fetchScopeEpoch === scopeEpochRef.current) {
          if (rowRequestsRef.current.get(yIndex) === controller) {
            rowRequestsRef.current.delete(yIndex);
          }
          runningCountRef.current = Math.max(
            0,
            runningCountRef.current - 1,
          );
        }
        flushPendingRef.current();
      }
    },
    [
      onRefreshViewAccess,
      privateRowCacheVersion,
      releaseId,
      runDir,
      scheduleVersionBump,
      showNsfw,
      viewAccess,
      viewerVariant,
    ],
  );

  const flushPending = useCallback(() => {
    while (runningCountRef.current < MAX_CONCURRENT) {
      let nextYIndex: number | undefined;
      for (const candidate of highPendingRef.current) {
        highPendingRef.current.delete(candidate);
        nextYIndex = candidate;
        break;
      }
      if (nextYIndex === undefined) {
        for (const candidate of prefetchPendingRef.current) {
          prefetchPendingRef.current.delete(candidate);
          nextYIndex = candidate;
          break;
        }
      }
      if (nextYIndex === undefined) break;

      if (
        rowCacheRef.current.has(nextYIndex) &&
        !forceNoStoreYIndexesRef.current.has(nextYIndex)
      ) {
        continue;
      }
      if (rowRequestsRef.current.has(nextYIndex)) continue;

      runningCountRef.current += 1;
      void doFetchRow(nextYIndex);
    }
  }, [doFetchRow]);

  useEffect(() => {
    flushPendingRef.current = flushPending;
  }, [flushPending]);

  const enqueueRow = useCallback(
    (yIndex: number, priority: RowRequestPriority) => {
      if (!Number.isFinite(yIndex) || yIndex < 0 || !releaseId) return;
      if (rowCacheRef.current.has(yIndex)) return;
      if (rowRequestsRef.current.has(yIndex)) return;

      if (priority === "high") {
        prefetchPendingRef.current.delete(yIndex);
        highPendingRef.current.add(yIndex);
      } else {
        if (highPendingRef.current.has(yIndex)) return;
        if (prefetchPendingRef.current.has(yIndex)) return;
        if (
          prefetchPendingRef.current.size >= MAX_PREFETCH_QUEUE_BUDGET
        ) {
          return;
        }
        prefetchPendingRef.current.add(yIndex);
      }
      flushPendingRef.current();
    },
    [releaseId],
  );

  const requestRow = useCallback(
    async (
      yIndex: number,
      options?: { priority?: RowRequestPriority },
    ): Promise<void> => {
      enqueueRow(yIndex, options?.priority ?? "high");
    },
    [enqueueRow],
  );

  const syncViewportRows = useCallback(
    ({
      visibleYIndexes,
      prefetchYIndexes,
      pinnedYIndexes,
    }: SyncViewportRowsParams) => {
      const protectedSet = new Set<number>();
      for (const yIndex of visibleYIndexes) protectedSet.add(yIndex);
      for (const yIndex of prefetchYIndexes) protectedSet.add(yIndex);
      if (pinnedYIndexes) {
        for (const yIndex of pinnedYIndexes) protectedSet.add(yIndex);
      }
      protectedYIndexesRef.current = protectedSet;

      for (const yIndex of [...highPendingRef.current]) {
        if (!protectedSet.has(yIndex)) {
          highPendingRef.current.delete(yIndex);
        }
      }
      for (const yIndex of [...prefetchPendingRef.current]) {
        if (!protectedSet.has(yIndex)) {
          prefetchPendingRef.current.delete(yIndex);
        }
      }

      for (const yIndex of visibleYIndexes) {
        enqueueRow(yIndex, "high");
      }
      for (const yIndex of prefetchYIndexes) {
        enqueueRow(yIndex, "prefetch");
      }
    },
    [enqueueRow],
  );

  const retryRow = useCallback(
    (yIndex: number) => {
      if (!Number.isFinite(yIndex) || yIndex < 0 || !releaseId) return;

      const existing = rowCacheRef.current.peek(yIndex);
      if (existing && existing.status !== "ready") {
        rowCacheRef.current.delete(yIndex);
      }

      const controller = rowRequestsRef.current.get(yIndex);
      if (controller) {
        controller.abort();
        rowRequestsRef.current.delete(yIndex);
      }

      rowTokenMapRef.current.set(
        yIndex,
        (rowTokenMapRef.current.get(yIndex) ?? 0) + 1,
      );
      forceNoStoreYIndexesRef.current.add(yIndex);
      retryingYIndexesRef.current.add(yIndex);
      prefetchPendingRef.current.delete(yIndex);
      highPendingRef.current.add(yIndex);
      scheduleVersionBump();
      flushPendingRef.current();
    },
    [releaseId, scheduleVersionBump],
  );

  const isRowRetrying = useCallback(
    (yIndex: number) => retryingYIndexesRef.current.has(yIndex),
    [],
  );

  useEffect(() => {
    const requests = rowRequestsRef.current;
    const highPending = highPendingRef.current;
    const prefetchPending = prefetchPendingRef.current;
    const retryingYIndexes = retryingYIndexesRef.current;
    const forceNoStoreYIndexes = forceNoStoreYIndexesRef.current;
    return () => {
      scopeEpochRef.current += 1;
      for (const controller of requests.values()) {
        controller.abort();
      }
      requests.clear();
      highPending.clear();
      prefetchPending.clear();
      runningCountRef.current = 0;
      retryingYIndexes.clear();
      forceNoStoreYIndexes.clear();
    };
  }, []);

  const rowCacheReaderRef: RefObject<RowCacheReader<number, CachedRow>> =
    rowCacheRef;

  return {
    rowCacheRef: rowCacheReaderRef,
    rowCacheVersion,
    requestRow,
    retryRow,
    syncViewportRows,
    isRowRetrying,
  } as const;
}
