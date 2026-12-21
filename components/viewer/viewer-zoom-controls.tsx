"use client";

import { useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import { MinusSignIcon, PlusSignIcon } from "@hugeicons/core-free-icons";

import { cn } from "@/lib/utils";

export type ViewerZoomControlsProps = {
  scale: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  isZoomed: boolean;
  chromeVisible?: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
};

const ZOOM_BUTTON_CLASS_NAME =
  "inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:text-white/30 disabled:hover:bg-transparent";

export function ViewerZoomControls({
  scale,
  canZoomIn,
  canZoomOut,
  isZoomed,
  chromeVisible = true,
  onZoomIn,
  onZoomOut,
  onZoomReset,
}: ViewerZoomControlsProps) {
  const t = useTranslations("imageViewer");

  return (
    <div
      data-testid="viewer-zoom-controls"
      data-viewer-chrome="true"
      role="group"
      aria-label={t("zoomControlsLabel")}
      aria-hidden={!chromeVisible}
      inert={!chromeVisible || undefined}
      className={cn(
        "absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-black/55 p-1 backdrop-blur-md transition-opacity duration-200",
        !chromeVisible && "pointer-events-none opacity-0",
      )}
    >
      <button
        type="button"
        data-testid="viewer-zoom-out-btn"
        aria-label={t("zoomOut")}
        disabled={!canZoomOut}
        onClick={onZoomOut}
        className={ZOOM_BUTTON_CLASS_NAME}
      >
        <HugeiconsIcon
          icon={MinusSignIcon}
          strokeWidth={2}
          className="size-5"
          aria-hidden="true"
        />
      </button>
      <button
        type="button"
        data-testid="viewer-zoom-reset-btn"
        aria-label={t("zoomReset")}
        disabled={!isZoomed}
        onClick={onZoomReset}
        className="inline-flex h-11 min-h-11 min-w-14 shrink-0 items-center justify-center rounded-full px-2.5 font-mono text-xs tabular-nums text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:text-white/40 disabled:hover:bg-transparent"
      >
        {t("zoomLevel", { percent: Math.round(scale * 100) })}
      </button>
      <button
        type="button"
        data-testid="viewer-zoom-in-btn"
        aria-label={t("zoomIn")}
        disabled={!canZoomIn}
        onClick={onZoomIn}
        className={ZOOM_BUTTON_CLASS_NAME}
      >
        <HugeiconsIcon
          icon={PlusSignIcon}
          strokeWidth={2}
          className="size-5"
          aria-hidden="true"
        />
      </button>
    </div>
  );
}
