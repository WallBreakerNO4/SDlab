"use client";

/* eslint-disable @next/next/no-img-element -- 查看器直接渲染 R2/对象 URL 图片并自行控制 blurhash 与加载态，不经过 next/image 优化。 */

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  Clock01Icon,
  Image02Icon,
  LockKeyholeIcon,
} from "@hugeicons/core-free-icons";

import { BlurhashCanvas } from "@/components/comfyui/blurhash-canvas";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import type { ViewerMediaItem } from "./types";

export type ViewerStageImageLabels = {
  loading: string;
  lockedDescription: string;
  loginToView: string;
  pending: string;
  empty: string;
  error: string;
};

export type ViewerStageImageProps = {
  item: ViewerMediaItem | null;
  previewTestId?: string;
  displayTestId?: string;
  labels: ViewerStageImageLabels;
};

function getBlurhashDimensions(
  width?: number | null,
  height?: number | null,
): { width: number; height: number } {
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return { width: 32, height: 32 };
  }

  const ratio = width / height;
  if (ratio > 1) {
    return { width: 32, height: Math.max(1, Math.round(32 / ratio)) };
  }
  return { width: Math.max(1, Math.round(32 * ratio)), height: 32 };
}

export function ViewerStageImage({
  item,
  previewTestId,
  displayTestId,
  labels,
}: ViewerStageImageProps) {
  const [loadedDirectSrc, setLoadedDirectSrc] = useState<string | null>(null);

  if (!item) return null;

  const state = item.state ?? "ready";
  const blurhashDimensions = getBlurhashDimensions(item.width, item.height);

  if (state === "locked") {
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
        {item.blurhash ? (
          <BlurhashCanvas
            blurhash={item.blurhash}
            width={blurhashDimensions.width}
            height={blurhashDimensions.height}
            className="pointer-events-none absolute inset-0 m-auto h-full w-full object-cover opacity-40 blur-2xl"
          />
        ) : null}
        <div className="relative z-10 mx-4 flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-white/10 bg-zinc-950/70 px-5 py-6 text-center backdrop-blur-sm">
          <HugeiconsIcon
            icon={LockKeyholeIcon}
            strokeWidth={1.8}
            className="size-8 text-white/80"
            aria-hidden="true"
          />
          <p className="text-sm text-white/80">
            {item.statusMessage ?? labels.lockedDescription}
          </p>
          <button
            type="button"
            data-viewer-chrome="true"
            data-testid="viewer-locked-login-btn"
            onClick={() => item.onRequestLogin?.()}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-white px-4 text-sm font-medium text-zinc-950 transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black"
          >
            {item.lockedActionLabel ?? labels.loginToView}
          </button>
        </div>
      </div>
    );
  }

  if (state === "loading") {
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
        {item.blurhash ? (
          <BlurhashCanvas
            blurhash={item.blurhash}
            width={blurhashDimensions.width}
            height={blurhashDimensions.height}
            className="pointer-events-none absolute inset-0 m-auto h-full w-full object-contain blur-md"
          />
        ) : null}
        <div
          data-testid="viewer-state-loading"
          className="relative z-10 flex items-center gap-2 rounded-full bg-black/60 px-4 py-2 text-xs text-white backdrop-blur-md"
        >
          <Spinner className="size-4" />
          <span>{item.statusMessage ?? labels.loading}</span>
        </div>
      </div>
    );
  }

  if (state === "pending" || state === "empty" || state === "error") {
    const statusIcon =
      state === "pending"
        ? Clock01Icon
        : state === "error"
          ? Alert02Icon
          : Image02Icon;

    return (
      <div className="flex h-full w-full items-center justify-center overflow-hidden p-4">
        <div
          data-testid="viewer-state-status"
          data-viewer-state={state}
          className="flex max-w-sm flex-col items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/70 px-5 py-4 text-center text-sm text-white/80 backdrop-blur-sm"
        >
          <HugeiconsIcon
            icon={statusIcon}
            strokeWidth={1.8}
            className="size-6 text-white/70"
            aria-hidden="true"
          />
          <span>{item.statusMessage ?? labels[state]}</span>
        </div>
      </div>
    );
  }

  const isDirectMode =
    Boolean(item.directSrc) && !item.displaySrc && !item.previewSrc;

  if (isDirectMode) {
    const directSrc = item.directSrc as string;
    const isLoaded = loadedDirectSrc === directSrc;

    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
        {item.blurhash ? (
          <BlurhashCanvas
            blurhash={item.blurhash}
            width={blurhashDimensions.width}
            height={blurhashDimensions.height}
            className={cn(
              "pointer-events-none absolute inset-0 m-auto h-full w-full object-contain blur-md transition-opacity duration-500",
              isLoaded ? "opacity-0" : "opacity-100",
            )}
          />
        ) : null}
        <img
          src={directSrc}
          alt={item.alt}
          draggable={false}
          decoding="async"
          data-testid={displayTestId}
          onLoad={() => setLoadedDirectSrc(directSrc)}
          className="relative z-10 max-h-full max-w-full object-contain select-none"
        />
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      {item.blurhash ? (
        <BlurhashCanvas
          blurhash={item.blurhash}
          width={blurhashDimensions.width}
          height={blurhashDimensions.height}
          className={cn(
            "pointer-events-none absolute inset-0 m-auto h-full w-full object-contain blur-md transition-opacity duration-500",
            item.isDisplayLoaded || item.showPreviewPlaceholder
              ? "opacity-0"
              : "opacity-100",
          )}
        />
      ) : null}

      {item.showPreviewPlaceholder && item.previewSrc ? (
        <picture className="pointer-events-none absolute inset-0 h-full w-full">
          <img
            data-testid={previewTestId}
            src={item.previewSrc}
            alt={item.alt}
            decoding="async"
            draggable={false}
            className={cn(
              "absolute inset-0 m-auto max-h-full max-w-full object-contain select-none transition-opacity duration-200",
              item.isDisplayLoaded ? "opacity-0" : "opacity-100",
            )}
          />
        </picture>
      ) : null}

      {item.displaySrc ? (
        <picture className="relative z-10 flex h-full w-full items-center justify-center">
          <img
            data-testid={displayTestId}
            src={item.displaySrc}
            alt={item.alt}
            decoding="async"
            draggable={false}
            onLoad={item.onDisplayLoad}
            className={cn(
              "relative z-10 max-h-full max-w-full object-contain select-none transition-opacity duration-300",
              item.isDisplayLoaded ? "opacity-100" : "opacity-0",
            )}
          />
        </picture>
      ) : null}

      {!item.isDisplayLoaded ? (
        <div className="pointer-events-none absolute right-3 bottom-3 z-10 flex items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 text-xs text-white backdrop-blur-md">
          <Spinner className="size-3" />
          <span>{labels.loading}</span>
        </div>
      ) : null}
    </div>
  );
}
