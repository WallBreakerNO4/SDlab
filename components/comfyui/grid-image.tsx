"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { BlurhashCanvas } from "./blurhash-canvas";
import { useRenderableVariantSource } from "./use-renderable-variant-source";
import { getPreferredVariantSource } from "./virtual-grid-utils";

import type { VariantSources } from "./virtual-grid";
import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";

type GridImageProps = {
  thumbVariants: VariantSources | null;
  blurhash: string | null;
  alt: string;
  currentUserId: string | null;
  grant: string | null;
  privateProof?: string | null;
  onRefreshViewAccess: () => Promise<RunViewAccess | null>;
  /** When true, show only the blurhash with a lock overlay instead of the real image. */
  locked?: boolean;
  /** Callback when the locked overlay is clicked. */
  onLockedClick?: () => void;
  onImageLoaded?: (cacheKey: string) => void;
  /** Global set of already-loaded image cache keys, persisted across re-renders. */
  globallyLoadedKeys?: Set<string>;
  xIndex?: number;
  sceneEpoch?: number;
  releaseId?: string | null;
  /** 调用方递增该值触发原地重试：公开图追加 retry 查询参数，私有图绕过 Cache API 强制重拉。 */
  externalRetryNonce?: number;
  onImageStateChange?: (state: "loading" | "loaded" | "error") => void;
  /** 图片贴合方式：窄屏画廊/紧凑矩阵用 cover 消除多余黑边，宽屏矩阵/单列保持 contain。 */
  imageFit?: "contain" | "cover";
};

export function GridImage({
  thumbVariants,
  blurhash,
  alt,
  currentUserId,
  grant,
  privateProof = null,
  onRefreshViewAccess,
  locked,
  onLockedClick,
  onImageLoaded,
  globallyLoadedKeys,
  xIndex,
  sceneEpoch,
  releaseId,
  externalRetryNonce = 0,
  onImageStateChange,
  imageFit = "contain",
}: GridImageProps) {
  const [loadedToken, setLoadedToken] = useState<string | null>(null);
  const [failedToken, setFailedToken] = useState<string | null>(null);
  const preferredVariant = getPreferredVariantSource(thumbVariants);
  const { src, cacheKey: privateCacheKey, error: privateError } =
    useRenderableVariantSource({
      variants: thumbVariants,
      currentUserId,
      grant,
      privateProof,
      onRefreshViewAccess,
      retryNonce: externalRetryNonce,
      sceneEpoch,
      releaseId,
    });

  const requestToken = `${sceneEpoch ?? 0}:${xIndex ?? -1}:${externalRetryNonce}:${src ?? ""}`;
  const activeRequestTokenRef = useRef(requestToken);
  // eslint-disable-next-line react-hooks/refs -- 令牌必须在 render 期同步写入，迟到的 onLoad/onError 才能立即判定为旧请求
  activeRequestTokenRef.current = requestToken;
  const isElementError = failedToken === requestToken;
  const isError =
    Boolean(preferredVariant) && !locked && (isElementError || privateError);
  const isGloballyLoaded =
    externalRetryNonce === 0 &&
    !isError &&
    privateCacheKey !== null &&
    Boolean(globallyLoadedKeys?.has(privateCacheKey));
  const isLoaded =
    !isError &&
    src !== null &&
    (loadedToken === requestToken || isGloballyLoaded);
  const imageState: "loading" | "loaded" | "error" = isError
    ? "error"
    : isLoaded
      ? "loaded"
      : "loading";

  const onImageStateChangeRef = useRef(onImageStateChange);
  useEffect(() => {
    onImageStateChangeRef.current = onImageStateChange;
  }, [onImageStateChange]);

  useEffect(() => {
    onImageStateChangeRef.current?.(imageState);
  }, [imageState]);

  if (locked) {
    return (
      <div className="relative h-full w-full overflow-hidden">
        {blurhash ? (
          <BlurhashCanvas
            blurhash={blurhash}
            className="absolute inset-0 h-full w-full object-cover blur-md"
          />
        ) : (
          <div className="bg-muted/60 absolute inset-0" />
        )}
        <button
          type="button"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1"
          aria-label="需要登录才能查看"
          onClick={onLockedClick}
        >
          <svg
            className="text-foreground/70 size-6"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <span className="text-foreground/70 text-[10px] font-medium">
            需要登录
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      data-image-state={imageState}
      data-x-index={xIndex}
      data-scene-epoch={sceneEpoch}
    >
      {blurhash && (
        <BlurhashCanvas
          blurhash={blurhash}
          className={cn(
            "absolute inset-0 h-full w-full object-cover blur-md transition-opacity duration-500",
            isError
              ? "opacity-20"
              : isLoaded
                ? "opacity-0"
                : "opacity-100",
          )}
        />
      )}
      {src && !isError ? (
        <picture>
          <img
            key={requestToken}
            alt={alt}
            className={cn(
              "relative z-10 h-full w-full transition-opacity duration-500",
              imageFit === "cover" ? "object-cover" : "object-contain",
              isLoaded ? "opacity-100" : "opacity-0",
            )}
            data-testid="run-grid-image"
            data-request-token={requestToken}
            data-x-index={xIndex}
            data-scene-epoch={sceneEpoch}
            decoding="async"
            src={src}
            onLoad={(event) => {
              if (
                event.currentTarget.dataset.requestToken !==
                activeRequestTokenRef.current
              ) {
                return;
              }
              setLoadedToken(requestToken);
              setFailedToken((previous) =>
                previous === requestToken ? null : previous,
              );
              const cacheKey =
                privateCacheKey ?? preferredVariant?.cache_key ?? null;
              if (cacheKey) {
                globallyLoadedKeys?.add(cacheKey);
                onImageLoaded?.(cacheKey);
              }
            }}
            onError={(event) => {
              if (
                event.currentTarget.dataset.requestToken !==
                activeRequestTokenRef.current
              ) {
                return;
              }
              if (privateCacheKey) {
                globallyLoadedKeys?.delete(privateCacheKey);
              }
              setFailedToken(requestToken);
            }}
          />
        </picture>
      ) : null}
    </div>
  );
}
