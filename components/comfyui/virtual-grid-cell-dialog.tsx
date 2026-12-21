"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Copy01Icon,
  Download01Icon,
  InformationCircleIcon,
  Tick01Icon,
} from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { FullscreenImageViewer } from "@/components/viewer";
import type {
  ViewerAxisNavigationConfig,
  ViewerMediaItem,
  ViewerMediaState,
  ViewerNavigationAxis,
} from "@/components/viewer";

import { useRenderableVariantSource } from "./use-renderable-variant-source";
import { formatValue } from "./virtual-grid-utils";
import type { SelectedCellPreview } from "./virtual-grid-types";
import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";

const VIEWER_TOOLBAR_ICON_BUTTON_CLASS =
  "inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";

const INFO_COPY_BUTTON_CLASS =
  "min-h-11 min-w-11 shrink-0 text-white/75 hover:bg-white/10 hover:text-white";

type VirtualGridCellDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cell: SelectedCellPreview | null;
  mediaState: ViewerMediaState;
  blurhash: string | null;
  currentUserId: string | null;
  grant: string | null;
  onRefreshViewAccess: () => Promise<RunViewAccess | null>;
  onRequestLogin: () => void;
  axis: ViewerNavigationAxis;
  onAxisChange: (axis: ViewerNavigationAxis) => void;
  sceneLabel: string;
  sceneIndex: number;
  sceneCount: number;
  canPrevScene: boolean;
  canNextScene: boolean;
  onPrevScene: () => void;
  onNextScene: () => void;
  artistLabel: string;
  artistLineNumber: number;
  artistCount: number;
  canPrevArtist: boolean;
  canNextArtist: boolean;
  onPrevArtist: () => void;
  onNextArtist: () => void;
};

function getDefaultInfoOpen(): boolean {
  return typeof window !== "undefined" && window.innerWidth >= 1024;
}

export function VirtualGridCellDialog({
  open,
  onOpenChange,
  cell,
  mediaState,
  blurhash,
  currentUserId,
  grant,
  onRefreshViewAccess,
  onRequestLogin,
  axis,
  onAxisChange,
  sceneLabel,
  sceneIndex,
  sceneCount,
  canPrevScene,
  canNextScene,
  onPrevScene,
  onNextScene,
  artistLabel,
  artistLineNumber,
  artistCount,
  canPrevArtist,
  canNextArtist,
  onPrevArtist,
  onNextArtist,
}: VirtualGridCellDialogProps) {
  "use no memo";

  const t = useTranslations("cellDialog");
  const tViewer = useTranslations("imageViewer");
  const [batchState, setBatchState] = useState<{
    cellKey: string | null;
    index: number;
  }>({ cellKey: null, index: 0 });
  const [copiedField, setCopiedField] = useState<"prompt" | "seed" | null>(
    null,
  );
  const [loadedDisplayUrl, setLoadedDisplayUrl] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState<boolean>(() => getDefaultInfoOpen());

  const prevOpenRef = useRef(false);
  const cellKey = cell ? `${cell.xIndex}:${cell.yIndex}` : null;

  const totalImages = cell?.items.length ?? 0;
  const activeImageIndex =
    batchState.cellKey === cellKey
      ? Math.min(
          Math.max(0, batchState.index),
          Math.max(0, totalImages - 1),
        )
      : 0;
  const currentItem = cell?.items[activeImageIndex] ?? null;
  const currentDisplayVariants =
    open && mediaState === "ready" ? (currentItem?.display ?? null) : null;
  const currentPreviewVariants =
    open && mediaState === "ready" ? (currentItem?.thumb ?? null) : null;
  const currentDisplayCacheVariants =
    open && mediaState === "ready" ? (currentItem?.display ?? null) : null;
  const privateProof = currentItem?.privateProof ?? null;
  const { src: currentPreviewUrl } = useRenderableVariantSource({
    variants: currentPreviewVariants,
    currentUserId,
    grant,
    privateProof,
    onRefreshViewAccess,
  });
  const { src: cachedDisplayUrl } = useRenderableVariantSource({
    variants: currentDisplayCacheVariants,
    currentUserId,
    grant,
    privateProof,
    onRefreshViewAccess,
    cacheOnly: true,
  });
  const { src: fetchedDisplayUrl } = useRenderableVariantSource({
    variants: currentDisplayVariants,
    currentUserId,
    grant,
    privateProof,
    onRefreshViewAccess,
  });
  const currentDownloadUrl = fetchedDisplayUrl ?? cachedDisplayUrl ?? null;
  const showPreviewPlaceholder = Boolean(
    currentItem?.thumbLoaded && currentPreviewUrl,
  );
  const isDialogImageLoaded =
    currentDownloadUrl !== null && loadedDisplayUrl === currentDownloadUrl;
  const dialogAlt =
    cell && (cell.yLabel || cell.xLabel)
      ? [cell.yLabel, cell.xLabel].filter(Boolean).join(" × ")
      : tViewer("stageAriaLabel");
  const dialogTitle =
    cell && (cell.yLabel || cell.xLabel) ? dialogAlt : t("title");
  const sizeText =
    currentItem &&
    typeof currentItem.width === "number" &&
    typeof currentItem.height === "number" &&
    Number.isFinite(currentItem.width) &&
    Number.isFinite(currentItem.height)
      ? `${currentItem.width}×${currentItem.height}`
      : "-";

  useEffect(() => {
    if (!open) {
      setCopiedField(null);
      setBatchState({ cellKey: null, index: 0 });
      setLoadedDisplayUrl(null);
    }
  }, [open]);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setInfoOpen(getDefaultInfoOpen());
    }
    prevOpenRef.current = open;
  }, [open]);

  const showPreviousImage = useCallback(() => {
    if (!cellKey || activeImageIndex <= 0) {
      return;
    }

    setLoadedDisplayUrl(null);
    setBatchState({ cellKey, index: Math.max(0, activeImageIndex - 1) });
  }, [activeImageIndex, cellKey]);

  const showNextImage = useCallback(() => {
    if (!cell || !cellKey || activeImageIndex >= totalImages - 1) {
      return;
    }

    setLoadedDisplayUrl(null);
    setBatchState({ cellKey, index: activeImageIndex + 1 });
  }, [activeImageIndex, cell, cellKey, totalImages]);

  const copyText = useCallback(
    async (field: "prompt" | "seed", value: string) => {
      try {
        await navigator.clipboard.writeText(value);
        setCopiedField(field);
        setTimeout(() => {
          setCopiedField((current) => (current === field ? null : current));
        }, 2000);
      } catch {
        setCopiedField(null);
      }
    },
    [],
  );

  const currentPrompt =
    currentItem?.positivePrompt !== undefined
      ? currentItem.positivePrompt
      : (cell?.positivePrompt ?? "");
  const displayPrompt = currentPrompt || t("noPositivePrompt");
  const currentSeed =
    currentItem?.seed !== undefined ? currentItem.seed : (cell?.seed ?? null);

  const viewerItem: ViewerMediaItem = {
    id: cellKey ? `${cellKey}:${activeImageIndex}` : "cell-preview",
    alt: dialogAlt,
    previewSrc: currentPreviewUrl,
    displaySrc: currentDownloadUrl,
    showPreviewPlaceholder,
    isDisplayLoaded: isDialogImageLoaded,
    onDisplayLoad: () => {
      if (currentDownloadUrl) {
        setLoadedDisplayUrl(currentDownloadUrl);
      }
    },
    blurhash: currentItem?.blurhash ?? blurhash ?? null,
    width: currentItem?.width ?? null,
    height: currentItem?.height ?? null,
    state: mediaState,
    lockedActionLabel: tViewer("loginToView"),
    onRequestLogin,
  };

  const axisNavigation: ViewerAxisNavigationConfig = {
    axis,
    onAxisChange,
    sceneLabel,
    sceneIndex,
    sceneCount,
    canPrevScene,
    canNextScene,
    onPrevScene,
    onNextScene,
    artistLabel,
    artistLineNumber,
    artistCount,
    canPrevArtist,
    canNextArtist,
    onPrevArtist,
    onNextArtist,
    ...(totalImages > 1
      ? {
          batchIndex: activeImageIndex,
          batchCount: totalImages,
          canPrevBatch: activeImageIndex > 0,
          canNextBatch: activeImageIndex < totalImages - 1,
          onPrevBatch: showPreviousImage,
          onNextBatch: showNextImage,
        }
      : {}),
  };

  return (
    <FullscreenImageViewer
      open={open}
      onOpenChange={onOpenChange}
      source="model-detail"
      item={viewerItem}
      title={dialogTitle}
      srDescription={dialogTitle}
      indicatorText={
        totalImages > 0
          ? t("imageCount", {
              current: activeImageIndex + 1,
              total: totalImages,
            })
          : null
      }
      axisNavigation={axisNavigation}
      testIds={{
        dialog: "cell-dialog",
        previewImage: "cell-dialog-preview-image",
        displayImage: "cell-dialog-display-image",
      }}
      onCloseAutoFocus={(event) => event.preventDefault()}
      extraToolbarActions={({ infoOpen: currentInfoOpen, setInfoOpen }) => (
        <>
          {currentDownloadUrl ? (
            <a
              href={currentDownloadUrl}
              download
              data-viewer-chrome="true"
              data-testid="viewer-quick-download"
              aria-label={t("downloadImage")}
              title={t("downloadImage")}
              className={VIEWER_TOOLBAR_ICON_BUTTON_CLASS}
            >
              <HugeiconsIcon
                icon={Download01Icon}
                strokeWidth={2}
                className="size-5"
                aria-hidden="true"
              />
            </a>
          ) : null}
          <button
            type="button"
            data-viewer-chrome="true"
            data-testid="viewer-info-toggle"
            aria-pressed={currentInfoOpen}
            aria-label={
              currentInfoOpen ? tViewer("hideInfo") : tViewer("showInfo")
            }
            title={currentInfoOpen ? tViewer("hideInfo") : tViewer("showInfo")}
            onClick={() => setInfoOpen(!currentInfoOpen)}
            className={VIEWER_TOOLBAR_ICON_BUTTON_CLASS}
          >
            <HugeiconsIcon
              icon={InformationCircleIcon}
              strokeWidth={2}
              className="size-5"
              aria-hidden="true"
            />
          </button>
        </>
      )}
      infoDrawerSlot={
        <div className="flex h-full flex-col gap-5">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-white/70">
                {t("positivePrompt")}
              </p>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className={INFO_COPY_BUTTON_CLASS}
                data-testid="cell-dialog-copy-prompt"
                onClick={() => {
                  void copyText("prompt", currentPrompt);
                }}
                disabled={!cell}
                title={t("copyPrompt")}
                aria-label={t("copyPrompt")}
              >
                {copiedField === "prompt" ? (
                  <HugeiconsIcon
                    icon={Tick01Icon}
                    className="size-4"
                    aria-hidden="true"
                  />
                ) : (
                  <HugeiconsIcon
                    icon={Copy01Icon}
                    className="size-4"
                    aria-hidden="true"
                  />
                )}
              </Button>
            </div>
            <div
              className="max-h-64 overflow-auto rounded-md border border-white/15 bg-white/5 p-3 text-xs leading-relaxed break-words whitespace-pre-wrap text-white/90"
              data-testid="cell-dialog-prompt"
            >
              {displayPrompt}
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-medium text-white/70">
              {t("parameters")}
            </p>
            <div className="rounded-md border border-white/15 bg-white/5 p-3 text-xs text-white/90">
              <div className="flex flex-col gap-y-4">
                <div className="space-y-1.5">
                  <p className="font-medium text-white/70">{t("seed")}</p>
                  <div className="flex items-start gap-2">
                    <p
                      className="break-all font-mono"
                      data-testid="cell-dialog-seed"
                    >
                      {formatValue(currentSeed)}
                    </p>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className={INFO_COPY_BUTTON_CLASS}
                      data-testid="cell-dialog-copy-seed"
                      onClick={() => {
                        void copyText(
                          "seed",
                          currentSeed !== null ? String(currentSeed) : "",
                        );
                      }}
                      disabled={!cell || currentSeed === null}
                      title={t("copySeed")}
                      aria-label={t("copySeed")}
                    >
                      {copiedField === "seed" ? (
                        <HugeiconsIcon
                          icon={Tick01Icon}
                          className="size-4"
                          aria-hidden="true"
                        />
                      ) : (
                        <HugeiconsIcon
                          icon={Copy01Icon}
                          className="size-4"
                          aria-hidden="true"
                        />
                      )}
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <p className="font-medium text-white/70">{t("size")}</p>
                  <p className="font-mono">{sizeText}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-auto pt-2">
            {currentDownloadUrl ? (
              <Button asChild className="w-full" size="sm">
                <a href={currentDownloadUrl} download>
                  <HugeiconsIcon
                    icon={Download01Icon}
                    className="mr-2 size-4"
                    aria-hidden="true"
                  />
                  {t("downloadImage")}
                </a>
              </Button>
            ) : (
              <Button className="w-full" size="sm" disabled>
                <HugeiconsIcon
                  icon={Download01Icon}
                  className="mr-2 size-4"
                  aria-hidden="true"
                />
                {t("downloadImage")}
              </Button>
            )}
          </div>
        </div>
      }
      infoOpen={infoOpen}
      onInfoOpenChange={setInfoOpen}
    />
  );
}
