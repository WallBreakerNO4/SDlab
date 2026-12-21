"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  loadPrivateImageObjectUrl,
  PrivateImageLoadError,
  readCachedPrivateImageObjectUrl,
} from "@/lib/private-image-cache";
import { privateObjectProxyUrl, publicObjectUrl } from "@/lib/r2-url";

import { getPreferredVariantSource } from "./virtual-grid-utils";
import type { VariantSources } from "./virtual-grid-types";
import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";

export const MAX_PRIVATE_OBJECT_URL_CACHE = 160;

type RevokeObjectUrl = (url: string) => void;

/**
 * 有界 objectURL LRU 缓存：插入超出上限时从最旧未活跃条目开始淘汰并立即 revoke。
 * 活跃引用计数 > 0 的 key 在组件挂载期间受保护，避免正在渲染的 blob URL 被淘汰。
 */
export class BoundedObjectUrlStore {
  private readonly store = new Map<string, string>();
  private readonly activeRefs = new Map<string, number>();

  constructor(
    private readonly maxEntries: number = MAX_PRIVATE_OBJECT_URL_CACHE,
    private readonly revokeObjectUrl: RevokeObjectUrl = (url) =>
      URL.revokeObjectURL(url),
  ) {}

  get size(): number {
    return this.store.size;
  }

  has(key: string): boolean {
    return this.store.has(key);
  }

  /** 命中时刷新 LRU 顺序。 */
  get(key: string): string | undefined {
    const url = this.store.get(key);
    if (url === undefined) return undefined;
    this.store.delete(key);
    this.store.set(key, url);
    return url;
  }

  /** 只读检查，不刷新 LRU 顺序。 */
  peek(key: string): string | undefined {
    return this.store.get(key);
  }

  values(): MapIterator<string> {
    return this.store.values();
  }

  entries(): MapIterator<[string, string]> {
    return this.store.entries();
  }

  set(key: string, url: string): void {
    const previous = this.store.get(key);
    if (previous !== undefined) {
      this.store.delete(key);
      if (previous !== url) {
        this.revokeIfUnused(previous);
      }
    }
    this.store.set(key, url);
    this.evictOverflow(key);
  }

  retain(key: string): void {
    this.activeRefs.set(key, (this.activeRefs.get(key) ?? 0) + 1);
  }

  release(key: string): void {
    const current = this.activeRefs.get(key) ?? 0;
    if (current <= 1) {
      this.activeRefs.delete(key);
    } else {
      this.activeRefs.set(key, current - 1);
    }
    this.evictOverflow();
  }

  isActive(key: string): boolean {
    return (this.activeRefs.get(key) ?? 0) > 0;
  }

  delete(key: string): boolean {
    const url = this.store.get(key);
    if (url === undefined) return false;
    this.store.delete(key);
    this.revokeIfUnused(url);
    return true;
  }

  clear(): void {
    const urls = new Set(this.store.values());
    this.store.clear();
    this.activeRefs.clear();
    for (const url of urls) {
      this.revokeObjectUrl(url);
    }
  }

  private revokeIfUnused(url: string): void {
    for (const cached of this.store.values()) {
      if (cached === url) return;
    }
    this.revokeObjectUrl(url);
  }

  private evictOverflow(newestKey?: string): void {
    if (this.store.size <= this.maxEntries) return;
    for (const oldestKey of [...this.store.keys()]) {
      if (this.store.size <= this.maxEntries) break;
      if (oldestKey === newestKey) continue;
      if (this.isActive(oldestKey)) continue;
      const evictedUrl = this.store.get(oldestKey);
      this.store.delete(oldestKey);
      if (evictedUrl !== undefined) {
        this.revokeIfUnused(evictedUrl);
      }
    }
  }
}

// 模块级 objectURL 缓存：cacheKey → objectURL。
// 跨组件挂载/卸载周期持久化，让组件重挂载时能同步拿到 src，
// 避免 blurhash 闪现。由 VirtualGrid 卸载时统一清理。
const objectUrlCache = new BoundedObjectUrlStore(MAX_PRIVATE_OBJECT_URL_CACHE);

type PrivateLoadEntry = {
  promise: Promise<string>;
  controller: AbortController;
  consumers: number;
};

const inFlightPrivateLoads = new Map<string, PrivateLoadEntry>();
let cacheEpoch = 0;

function isObjectUrlCached(url: string): boolean {
  for (const cached of objectUrlCache.values()) {
    if (cached === url) return true;
  }
  return false;
}

function discardUncachedObjectUrl(url: string | null) {
  if (!url) return;
  // 延迟到微任务检查，避免同批并发加载的活跃调用方尚未写入缓存时误 revoke。
  queueMicrotask(() => {
    if (!isObjectUrlCached(url)) {
      URL.revokeObjectURL(url);
    }
  });
}

function removeCachedObjectUrl(cacheKey: string) {
  objectUrlCache.delete(cacheKey);
}

function createPrivateLoadEntry(params: {
  userId: string;
  cacheKey: string;
  url: string;
  inFlightKey: string;
  retryNonce: number;
}): PrivateLoadEntry {
  const controller = new AbortController();
  const entry: PrivateLoadEntry = {
    promise: Promise.resolve(""),
    controller,
    consumers: 0,
  };
  entry.promise = loadPrivateImageObjectUrl({
    userId: params.userId,
    cacheKey: params.cacheKey,
    url: params.url,
    bypassCache: params.retryNonce > 0,
    signal: controller.signal,
  }).finally(() => {
    if (inFlightPrivateLoads.get(params.inFlightKey) === entry) {
      inFlightPrivateLoads.delete(params.inFlightKey);
    }
  });
  inFlightPrivateLoads.set(params.inFlightKey, entry);
  return entry;
}

type PrivateLoadSubscription = {
  entry: PrivateLoadEntry;
  release: () => void;
};

function subscribePrivateObjectUrlLoad(params: {
  userId: string;
  cacheKey: string;
  url: string;
  retryNonce: number;
}): PrivateLoadSubscription {
  const { userId, cacheKey, url, retryNonce } = params;
  const inFlightKey = `${userId}:${cacheKey}:r${retryNonce}`;
  const entry =
    inFlightPrivateLoads.get(inFlightKey) ??
    createPrivateLoadEntry({
      userId,
      cacheKey,
      url,
      inFlightKey,
      retryNonce,
    });
  entry.consumers += 1;

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    entry.consumers = Math.max(0, entry.consumers - 1);
    if (entry.consumers <= 0) {
      entry.controller.abort();
      if (inFlightPrivateLoads.get(inFlightKey) === entry) {
        inFlightPrivateLoads.delete(inFlightKey);
      }
    }
  };

  return { entry, release };
}

/** 清理所有缓存的 objectURL 并清空缓存。在 VirtualGrid 卸载时调用。 */
export function clearPrivateObjectUrlCache() {
  cacheEpoch += 1;
  for (const entry of inFlightPrivateLoads.values()) {
    entry.controller.abort();
  }
  inFlightPrivateLoads.clear();
  objectUrlCache.clear();
}

type UseRenderableVariantSourceOptions = {
  variants: VariantSources | null;
  currentUserId: string | null;
  grant: string | null;
  privateProof?: string | null;
  onRefreshViewAccess: () => Promise<RunViewAccess | null>;
  cacheOnly?: boolean;
  retryNonce?: number;
  sceneEpoch?: number;
  releaseId?: string | null;
};

export function useRenderableVariantSource({
  variants,
  currentUserId,
  grant,
  privateProof = null,
  onRefreshViewAccess,
  cacheOnly = false,
  retryNonce = 0,
  sceneEpoch = 0,
  releaseId = null,
}: UseRenderableVariantSourceOptions) {
  const preferredVariant = getPreferredVariantSource(variants);
  const cacheKey = preferredVariant?.cache_key ?? null;
  const [internalRetryNonce, setInternalRetryNonce] = useState(0);
  const totalRetryNonce = retryNonce + internalRetryNonce;
  const requestTokenRef = useRef(0);
  const [privateState, setPrivateState] = useState<{
    cacheKey: string;
    src: string | null;
    loading: boolean;
    error: boolean;
    retryNonce: number;
  } | null>(() => {
    // 组件重挂载时同步查模块级缓存，命中则直接拿到 src，不显示 blurhash
    if (cacheKey) {
      const cachedUrl = objectUrlCache.get(cacheKey);
      if (cachedUrl) {
        return {
          cacheKey,
          src: cachedUrl,
          loading: false,
          error: false,
          retryNonce: 0,
        };
      }
    }
    return null;
  });
  const isPrivateVariant = preferredVariant?.bucket === "private";
  const basePublicSrc =
    preferredVariant?.bucket === "public"
      ? publicObjectUrl(preferredVariant.key)
      : null;
  const currentPrivateState =
    isPrivateVariant &&
    currentUserId !== null &&
    cacheKey !== null &&
    privateState?.cacheKey === cacheKey &&
    privateState.retryNonce === totalRetryNonce
      ? privateState
      : null;
  const src =
    preferredVariant?.bucket === "public"
      ? basePublicSrc && totalRetryNonce > 0
        ? `${basePublicSrc}${basePublicSrc.includes("?") ? "&" : "?"}retry=${totalRetryNonce}`
        : basePublicSrc
      : currentUserId && grant && cacheKey && currentPrivateState
        ? currentPrivateState.src
        : null;
  const loading = currentPrivateState ? currentPrivateState.loading : false;
  const error = currentPrivateState ? currentPrivateState.error : false;

  useEffect(() => {
    if (!isPrivateVariant || !cacheKey) {
      return;
    }
    objectUrlCache.retain(cacheKey);
    return () => {
      objectUrlCache.release(cacheKey);
    };
  }, [cacheKey, isPrivateVariant]);

  useEffect(() => {
    const requestToken = ++requestTokenRef.current;
    if (
      !preferredVariant ||
      preferredVariant.bucket !== "private" ||
      !currentUserId ||
      !grant
    ) {
      return;
    }

    const userId = currentUserId;
    const variant = preferredVariant;
    let active = true;
    let releaseActiveLoad: (() => void) | null = null;
    const variantCacheKey = variant.cache_key;
    const accessGrant = grant;
    const startCacheEpoch = cacheEpoch;

    const isStale = () =>
      !active ||
      requestToken !== requestTokenRef.current ||
      startCacheEpoch !== cacheEpoch;

    /** 将 objectURL 存入模块级缓存，revoke 被替换的旧值。 */
    function storeObjectUrl(key: string, url: string | null) {
      if (!url) return;
      objectUrlCache.set(key, url);
    }

    function subscribeAndTrack(url: string): Promise<string> {
      releaseActiveLoad?.();
      const subscription = subscribePrivateObjectUrlLoad({
        userId,
        cacheKey: variantCacheKey,
        url,
        retryNonce: totalRetryNonce,
      });
      releaseActiveLoad = subscription.release;
      return subscription.entry.promise;
    }

    function commitSuccess(objectUrl: string | null) {
      if (isStale()) {
        discardUncachedObjectUrl(objectUrl);
        return;
      }
      storeObjectUrl(variantCacheKey, objectUrl);
      setPrivateState({
        cacheKey: variantCacheKey,
        src: objectUrl,
        loading: false,
        error: false,
        retryNonce: totalRetryNonce,
      });
    }

    function commitError() {
      if (isStale()) return;
      setPrivateState({
        cacheKey: variantCacheKey,
        src: null,
        loading: false,
        error: true,
        retryNonce: totalRetryNonce,
      });
    }

    async function load() {
      // 模块级缓存命中：同步使用，跳过异步加载，避免 blurhash 闪现；
      // 显式重试代次跳过缓存命中，强制绕过 Cache API 重新拉取。
      const cachedUrl =
        totalRetryNonce === 0
          ? objectUrlCache.get(variantCacheKey)
          : undefined;
      if (cachedUrl) {
        if (!isStale()) {
          setPrivateState({
            cacheKey: variantCacheKey,
            src: cachedUrl,
            loading: false,
            error: false,
            retryNonce: totalRetryNonce,
          });
        }
        return;
      }

      if (!isStale()) {
        setPrivateState({
          cacheKey: variantCacheKey,
          src: null,
          loading: true,
          error: false,
          retryNonce: totalRetryNonce,
        });
      }

      try {
        const objectUrl = cacheOnly
          ? await readCachedPrivateImageObjectUrl(userId, variantCacheKey)
          : variant.key
            ? await subscribeAndTrack(
                privateObjectProxyUrl(variant.key, accessGrant, {
                  proof: privateProof,
                }),
              )
            : null;

        commitSuccess(objectUrl);
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          return;
        }
        if (
          !cacheOnly &&
          variant.key &&
          error instanceof PrivateImageLoadError &&
          error.status === 403
        ) {
          try {
            const refreshedAccess = await onRefreshViewAccess();
            if (isStale()) {
              return;
            }
            if (
              refreshedAccess?.grant &&
              (releaseId == null || refreshedAccess.release_id === releaseId)
            ) {
              const objectUrl = await subscribeAndTrack(
                privateObjectProxyUrl(variant.key, refreshedAccess.grant, {
                  proof: privateProof,
                }),
              );

              commitSuccess(objectUrl);
              return;
            }
          } catch (retryError) {
            if (retryError instanceof Error && retryError.name === "AbortError") {
              return;
            }
            // Fall through to the normal failed-image state below.
          }
        }

        commitError();
      }
    }

    void load();

    return () => {
      active = false;
      releaseActiveLoad?.();
      releaseActiveLoad = null;
      // 不 revoke objectURL，保留在模块级缓存中供组件重挂载时同步复用。
      // 缓存在 VirtualGrid 卸载时统一清理。
    };
  }, [
    cacheKey,
    cacheOnly,
    currentUserId,
    grant,
    onRefreshViewAccess,
    preferredVariant,
    privateProof,
    releaseId,
    retryNonce,
    sceneEpoch,
    totalRetryNonce,
  ]);

  const retry = useCallback(() => {
    if (cacheKey) {
      removeCachedObjectUrl(cacheKey);
    }
    setInternalRetryNonce((value) => value + 1);
  }, [cacheKey, setInternalRetryNonce]);

  return {
    src,
    cacheKey,
    loading,
    error,
    retry,
  } as const;
}
