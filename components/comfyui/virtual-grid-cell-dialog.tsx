"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Cancel01Icon,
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
import { privateObjectProxyUrl } from "@/lib/r2-url";

import { copyTextToClipboard } from "./clipboard-utils";
import { useRenderableVariantSource } from "./use-renderable-variant-source";
import {
  formatValue,
  getPreferredVariantSource,
  normalizePromptParts,
} from "./virtual-grid-utils";
import type { PromptParts, SelectedCellPreview } from "./virtual-grid-types";
import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";

const VIEWER_TOOLBAR_ICON_BUTTON_CLASS =
  "inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:pointer-events-none disabled:opacity-50";

const INFO_COPY_BUTTON_CLASS =
  "min-h-11 min-w-11 shrink-0 text-white/75 hover:bg-white/10 hover:text-white";

type CopyField = "prompt" | "artist" | "common" | "seed";

type DownloadErrorCode = "unauthorized" | "failed";

class DownloadOriginalError extends Error {
  constructor(public readonly code: DownloadErrorCode) {
    super(code);
    this.name = "DownloadOriginalError";
  }
}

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
  promptParts?: PromptParts | null;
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
  promptParts,
}: VirtualGridCellDialogProps) {
  "use no memo";

  const t = useTranslations("cellDialog");
  const tViewer = useTranslations("imageViewer");
  const [batchState, setBatchState] = useState<{
    cellKey: string | null;
    index: number;
  }>({ cellKey: null, index: 0 });
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);
  const [loadedDisplayUrl, setLoadedDisplayUrl] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState<boolean>(() => getDefaultInfoOpen());
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const prevOpenRef = useRef(false);
  const downloadRequestRef = useRef(0);
  const downloadInFlightRef = useRef(false);
  const cellKey = cell ? `${cell.xIndex}:${cell.yIndex}` : null;

  const totalImages = cell?.items.length ?? 0;
  const activeImageIndex =
    batchState.cellKey === cellKey
      ? Math.min(Math.max(0, batchState.index), Math.max(0, totalImages - 1))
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
  const preferredDisplayVariant = getPreferredVariantSource(
    currentItem?.display ?? null,
  );
  const isPrivateDisplay = preferredDisplayVariant?.bucket === "private";
  const canDownload =
    mediaState === "ready" &&
    preferredDisplayVariant !== null &&
    (isPrivateDisplay
      ? Boolean(currentUserId && grant)
      : Boolean(currentDownloadUrl));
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
  const currentPromptHash = currentItem?.promptHash ?? cell?.promptHash ?? null;
  const formatText = currentItem?.display?.webp
    ? "WEBP"
    : currentItem?.display?.avif
      ? "AVIF"
      : "-";
  const resolvedPromptParts = normalizePromptParts(promptParts);
  const artistPromptValue = resolvedPromptParts?.artist ?? null;
  const commonPromptValue = resolvedPromptParts?.commonPrompt ?? null;

  useEffect(() => {
    if (!open) {
      setCopiedField(null);
      setBatchState({ cellKey: null, index: 0 });
      setLoadedDisplayUrl(null);
    }
  }, [open]);

  useEffect(() => {
    downloadRequestRef.current += 1;
    downloadInFlightRef.current = false;
    setIsDownloading(false);
    setDownloadError(null);
    return () => {
      downloadRequestRef.current += 1;
    };
  }, [open, cellKey, activeImageIndex]);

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
    async (field: CopyField, value: string) => {
      const copied = await copyTextToClipboard(value);
      if (!copied) {
        setCopiedField(null);
        toast.error(tViewer("copyFailed"));
        return;
      }

      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((current) => (current === field ? null : current));
      }, 2000);
    },
    [tViewer],
  );

  const handleDownloadOriginal = async () => {
    if (
      isDownloading ||
      downloadInFlightRef.current ||
      !cell ||
      !currentItem ||
      !preferredDisplayVariant ||
      !canDownload
    ) {
      return;
    }

    const requestToken = downloadRequestRef.current + 1;
    downloadRequestRef.current = requestToken;
    downloadInFlightRef.current = true;
    setIsDownloading(true);
    setDownloadError(null);

    const variant = preferredDisplayVariant;
    const item = currentItem;
    const extension = item.display?.webp?.key === variant.key ? "webp" : "avif";
    const safeFilename = `image-${cell.xIndex}-${cell.yIndex}-b${item.batchIndex}.${extension}`;

    try {
      let blob: Blob;

      if (isPrivateDisplay) {
        blob = await (async () => {
          if (currentDownloadUrl && currentDownloadUrl.startsWith("blob:")) {
            try {
              const cachedResponse = await fetch(currentDownloadUrl);
              if (cachedResponse.ok) {
                return await cachedResponse.blob();
              }
            } catch {
              // Fall through to the authorized proxy fetch below.
            }
          }

          if (!grant) {
            throw new DownloadOriginalError("unauthorized");
          }

          const fetchWithGrant = (accessGrant: string) =>
            fetch(
              privateObjectProxyUrl(variant.key, accessGrant, {
                proof: privateProof,
              }),
              { mode: "cors", credentials: "same-origin" },
            );

          let response = await fetchWithGrant(grant);
          if (response.status === 403) {
            const refreshed = await onRefreshViewAccess();
            if (refreshed?.grant) {
              response = await fetchWithGrant(refreshed.grant);
            }
          }

          if (response.status === 401 || response.status === 403) {
            throw new DownloadOriginalError("unauthorized");
          }
          if (!response.ok) {
            throw new DownloadOriginalError("failed");
          }
          return await response.blob();
        })();
      } else {
        if (!currentDownloadUrl) {
          throw new DownloadOriginalError("failed");
        }
        const response = await fetch(currentDownloadUrl);
        if (response.status === 401 || response.status === 403) {
          throw new DownloadOriginalError("unauthorized");
        }
        if (!response.ok) {
          throw new DownloadOriginalError("failed");
        }
        blob = await response.blob();
      }

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = safeFilename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      if (downloadRequestRef.current !== requestToken) {
        return;
      }
      const message =
        error instanceof DownloadOriginalError && error.code === "unauthorized"
          ? tViewer("downloadUnauthorized")
          : tViewer("downloadFailed");
      setDownloadError(message);
      toast.error(message);
    } finally {
      if (downloadRequestRef.current === requestToken) {
        downloadInFlightRef.current = false;
        setIsDownloading(false);
      }
    }
  };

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

  const isLocked = mediaState === "locked";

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
          {!isLocked && (canDownload || preferredDisplayVariant !== null) ? (
            <button
              type="button"
              data-viewer-chrome="true"
              data-testid="viewer-quick-download"
              aria-label={t("downloadImage")}
              title={t("downloadImage")}
              aria-busy={isDownloading}
              disabled={!canDownload || isDownloading}
              onClick={() => {
                void handleDownloadOriginal();
              }}
              className={VIEWER_TOOLBAR_ICON_BUTTON_CLASS}
            >
              <HugeiconsIcon
                icon={Download01Icon}
                strokeWidth={2}
                className="size-5"
                aria-hidden="true"
              />
            </button>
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
      infoDrawerSlot={({ closeInfo }) => (
        <div className="flex h-full min-w-0 flex-col gap-4">
          <div className="flex min-w-0 items-center justify-between gap-2 border-b border-white/15 pb-2">
            <p className="min-w-0 break-words text-sm font-semibold text-white/90">
              {tViewer("infoPanelTitle")}
            </p>
            <button
              type="button"
              data-viewer-chrome="true"
              data-testid="viewer-info-close-btn"
              aria-label={tViewer("closeInfo")}
              title={tViewer("closeInfo")}
              onClick={closeInfo}
              className="inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <HugeiconsIcon
                icon={Cancel01Icon}
                strokeWidth={2}
                className="size-5"
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <p className="min-w-0 break-words text-xs font-medium text-white/70">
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
              className="max-h-64 min-w-0 overflow-x-hidden overflow-y-auto rounded-md border border-white/15 bg-white/5 p-3 text-xs leading-relaxed break-words whitespace-pre-wrap text-white/90 [overflow-wrap:anywhere]"
              data-testid="cell-dialog-prompt"
            >
              {displayPrompt}
            </div>
          </div>

          {artistPromptValue ? (
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <p className="min-w-0 break-words text-xs font-medium text-white/70">
                  {tViewer("artistPromptLabel")}
                </p>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className={INFO_COPY_BUTTON_CLASS}
                  data-testid="viewer-info-copy-artist"
                  onClick={() => {
                    void copyText("artist", artistPromptValue);
                  }}
                  disabled={!cell}
                  title={tViewer("copyArtistPrompt")}
                  aria-label={tViewer("copyArtistPrompt")}
                >
                  {copiedField === "artist" ? (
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
                className="max-h-48 min-w-0 overflow-x-hidden overflow-y-auto rounded-md border border-white/15 bg-white/5 p-3 text-xs leading-relaxed break-words whitespace-pre-wrap text-white/90 [overflow-wrap:anywhere]"
                data-testid="viewer-info-artist-prompt"
              >
                {artistPromptValue}
              </div>
            </div>
          ) : null}

          {commonPromptValue ? (
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <p className="min-w-0 break-words text-xs font-medium text-white/70">
                  {tViewer("commonPromptLabel")}
                </p>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className={INFO_COPY_BUTTON_CLASS}
                  data-testid="viewer-info-copy-common"
                  onClick={() => {
                    void copyText("common", commonPromptValue);
                  }}
                  disabled={!cell}
                  title={tViewer("copyCommonPrompt")}
                  aria-label={tViewer("copyCommonPrompt")}
                >
                  {copiedField === "common" ? (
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
                className="max-h-48 min-w-0 overflow-x-hidden overflow-y-auto rounded-md border border-white/15 bg-white/5 p-3 text-xs leading-relaxed break-words whitespace-pre-wrap text-white/90 [overflow-wrap:anywhere]"
                data-testid="viewer-info-common-prompt"
              >
                {commonPromptValue}
              </div>
            </div>
          ) : null}

          <div className="min-w-0 space-y-3">
            <p className="text-xs font-medium text-white/70">
              {t("parameters")}
            </p>
            <div className="min-w-0 rounded-md border border-white/15 bg-white/5 p-3 text-xs text-white/90">
              <div className="flex min-w-0 flex-col gap-y-4">
                <div className="min-w-0 space-y-1.5">
                  <p className="font-medium text-white/70">{t("seed")}</p>
                  <div className="flex min-w-0 items-start gap-2">
                    <p
                      className="min-w-0 break-all font-mono"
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
                <dl className="grid min-w-0 grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-2">
                  <dt className="font-medium break-words text-white/70">
                    {t("size")}
                  </dt>
                  <dd
                    className="min-w-0 break-words font-mono"
                    data-testid="viewer-info-size"
                  >
                    {sizeText}
                  </dd>

                  <dt className="font-medium break-words text-white/70">
                    {tViewer("sceneLabel")}
                  </dt>
                  <dd
                    className="min-w-0 break-words"
                    data-testid="viewer-info-scene"
                  >
                    {sceneCount > 0
                      ? `${sceneLabel} (${sceneIndex + 1}/${sceneCount})`
                      : "-"}
                  </dd>

                  <dt className="font-medium break-words text-white/70">
                    {tViewer("artistLabel")}
                  </dt>
                  <dd
                    className="min-w-0 break-words"
                    data-testid="viewer-info-artist"
                  >
                    <span className="font-mono">
                      #{artistLineNumber}/{artistCount}
                    </span>
                    {artistLabel.trim() ? (
                      <span className="block break-words">{artistLabel}</span>
                    ) : null}
                  </dd>

                  <dt className="font-medium break-words text-white/70">
                    {tViewer("batchLabel")}
                  </dt>
                  <dd
                    className="min-w-0 break-words font-mono"
                    data-testid="viewer-info-batch"
                  >
                    {currentItem
                      ? `${activeImageIndex + 1}/${totalImages} · #${currentItem.batchIndex}`
                      : "-"}
                  </dd>

                  <dt className="font-medium break-words text-white/70">
                    {tViewer("promptHashLabel")}
                  </dt>
                  <dd
                    className="min-w-0 break-all font-mono"
                    data-testid="viewer-info-prompt-hash"
                  >
                    {currentPromptHash ?? "-"}
                  </dd>

                  <dt className="font-medium break-words text-white/70">
                    {tViewer("formatLabel")}
                  </dt>
                  <dd
                    className="min-w-0 break-words font-mono"
                    data-testid="viewer-info-format"
                  >
                    {formatText}
                  </dd>
                </dl>
              </div>
            </div>
          </div>

          <div className="mt-auto min-w-0 space-y-2 pt-2">
            <Button
              type="button"
              className="min-h-11 w-full"
              size="sm"
              data-testid="viewer-info-download"
              disabled={!canDownload || isDownloading}
              aria-busy={isDownloading}
              onClick={() => {
                void handleDownloadOriginal();
              }}
            >
              <HugeiconsIcon
                icon={Download01Icon}
                className="mr-2 size-4"
                aria-hidden="true"
              />
              {isDownloading ? tViewer("downloading") : t("downloadImage")}
            </Button>
            {isLocked ? (
              <p className="min-w-0 break-words text-xs text-white/70">
                {tViewer("downloadLoginRequired")}
              </p>
            ) : null}
            {downloadError ? (
              <p
                role="alert"
                data-testid="viewer-download-error"
                className="min-w-0 break-words text-xs text-red-300 [overflow-wrap:anywhere]"
              >
                {downloadError}
              </p>
            ) : null}
          </div>
        </div>
      )}
      infoOpen={infoOpen}
      onInfoOpenChange={setInfoOpen}
    />
  );
}
