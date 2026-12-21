import { useState } from "react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { BlurhashCanvas } from "./blurhash-canvas";
import { GridImage } from "./grid-image";
import { pickBestVariants } from "./virtual-grid-utils";
import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";
import type {
  BlurhashCell,
  CachedRow,
  RowCell,
} from "./virtual-grid-types";

export type VirtualGridPreviewCellVariant =
  | "matrix"
  | "single"
  | "gallery"
  | "compact";

type VirtualGridPreviewCellProps = {
  xKey: string;
  xIndex: number;
  xLabel: string;
  yIndex: number;
  yLabel: string;
  rowEntry: CachedRow | undefined;
  blurhashMap: Map<string, BlurhashCell>;
  previewHeight: number;
  isAuthenticated: boolean;
  currentUserId: string | null;
  grant: string | null;
  /** 进行中评测：行已就绪但无图的单元格显示「待生成」而不是「缺失」。 */
  isInProgress: boolean;
  onRefreshViewAccess: () => Promise<RunViewAccess | null>;
  onRequireLogin: () => void;
  onOpenCellDialog: (
    cell: RowCell,
    xIndex: number,
    yIndex: number,
    xLabel: string,
    yLabel: string,
    preloadedBlurhash: string | null,
  ) => void;
  onThumbLoad: (cacheKey: string) => void;
  /** Global set of already-loaded image cache keys, persisted across re-renders. */
  globallyLoadedKeys?: Set<string>;
  variant?: VirtualGridPreviewCellVariant;
  lineNumber?: number;
  sceneEpoch?: number;
  releaseId?: string | null;
  onRetryRow?: (yIndex: number) => void;
  isRowRetrying?: boolean;
};

export function VirtualGridPreviewCell({
  xKey,
  xIndex,
  xLabel,
  yIndex,
  yLabel,
  rowEntry,
  blurhashMap,
  previewHeight,
  isAuthenticated,
  currentUserId,
  grant,
  isInProgress,
  onRefreshViewAccess,
  onRequireLogin,
  onOpenCellDialog,
  onThumbLoad,
  globallyLoadedKeys,
  variant = "matrix",
  lineNumber,
  sceneEpoch,
  releaseId,
  onRetryRow,
  isRowRetrying = false,
}: VirtualGridPreviewCellProps) {
  const t = useTranslations("virtualGrid");
  const cellIdentity = `${xIndex}:${yIndex}:${sceneEpoch ?? 0}`;
  const [imageRetryState, setImageRetryState] = useState<{
    key: string;
    nonce: number;
  }>({ key: "", nonce: 0 });
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const imageRetryNonce =
    imageRetryState.key === cellIdentity ? imageRetryState.nonce : 0;
  const isSingle = variant === "single";
  const isGallery = variant === "gallery";
  const isCompact = variant === "compact";
  const isCompactLike = isGallery || isCompact;
  const rowCell =
    rowEntry && rowEntry.status === "ready"
      ? (rowEntry.cellsByX.get(xIndex) ?? null)
      : null;
  const representativeItem =
    rowCell?.items.find((item) => pickBestVariants(item.thumb, null)) ??
    rowCell?.items[0] ??
    null;
  const thumbVariants = representativeItem
    ? pickBestVariants(representativeItem.thumb, null)
    : null;

  const preloadedCell = blurhashMap.get(`${xIndex}:${yIndex}`);
  const effectiveBlurhash = preloadedCell?.blurhash ?? null;
  const effectiveCategory = preloadedCell?.category ?? null;

  const canOpenDialog = !!rowCell && rowCell.items.length > 0;
  const isLocked =
    !isAuthenticated &&
    effectiveCategory !== null &&
    effectiveCategory !== "normal";

  const hasBlurhash = !!effectiveBlurhash;
  const isRowError = !isRowRetrying && rowEntry?.status === "error";
  const showImage =
    !isRowError && !isRowRetrying && (!!thumbVariants || hasBlurhash);
  const isImageFailed =
    showImage && !isLocked && failedImageKey === cellIdentity;

  const placeholderState = isRowError
    ? "error"
    : isRowRetrying
      ? "loading"
      : rowEntry
        ? isInProgress
          ? "pending"
          : "missing"
        : "loading";
  const placeholderLabel = isRowError
    ? t("loadFailed")
    : isRowRetrying
      ? t("retrying")
      : placeholderState === "pending"
        ? t("pending")
        : placeholderState === "missing"
          ? t("missing")
          : t("loading");
  const placeholderStateClass =
    placeholderState === "error"
      ? "border-solid border-destructive/40 bg-destructive/10 text-destructive"
      : placeholderState === "pending"
        ? "border-dashed border-amber-500/45 bg-amber-500/10 text-amber-700 dark:text-amber-300"
        : placeholderState === "missing"
          ? "border-solid border-border/60 bg-muted/50 text-muted-foreground"
          : "border-dashed border-border/40 bg-muted/30 text-muted-foreground/80";

  const previewNode = showImage ? (
    <div
      className={cn(
        "w-full min-w-0 max-w-full relative",
        isGallery
          ? "overflow-hidden"
          : isCompact
            ? "overflow-hidden rounded-sm border border-border/40"
            : cn(
                "rounded border border-border/40",
                isSingle ? "overflow-clip" : "overflow-hidden",
              ),
      )}
      style={{ height: previewHeight }}
    >
      <div
        className={cn(
          "w-full h-full",
          !isSingle &&
            !isCompactLike &&
            "transition-transform duration-500 ease-out group-hover/cell:scale-[1.03]",
        )}
      >
        <GridImage
          imageFit={isCompactLike ? "cover" : "contain"}
          thumbVariants={thumbVariants}
          blurhash={effectiveBlurhash}
          alt={
            yLabel && xLabel
              ? `${yLabel} × ${xLabel}`
              : yLabel || xLabel || t("imagePreview")
          }
          currentUserId={currentUserId}
          grant={grant}
          privateProof={representativeItem?.private_key_proof ?? null}
          onRefreshViewAccess={onRefreshViewAccess}
          locked={isLocked}
          onLockedClick={onRequireLogin}
          onImageLoaded={onThumbLoad}
          globallyLoadedKeys={globallyLoadedKeys}
          xIndex={xIndex}
          sceneEpoch={sceneEpoch}
          releaseId={releaseId}
          externalRetryNonce={imageRetryNonce}
          onImageStateChange={(state) =>
            setFailedImageKey((prev) =>
              state === "error"
                ? cellIdentity
                : prev === cellIdentity
                  ? null
                  : prev,
            )
          }
        />
      </div>
      <div className="absolute inset-0 bg-foreground/0 transition-colors duration-300 pointer-events-none group-hover/cell:bg-foreground/5" />
    </div>
  ) : isRowError ? (
    <div
      data-testid="run-grid-row-error"
      role="status"
      aria-live="polite"
      className={cn(
        "relative flex w-full min-w-0 max-w-full flex-col items-center justify-center gap-2 overflow-hidden rounded border px-2 text-center",
        placeholderStateClass,
      )}
      style={{ height: previewHeight }}
    >
      {effectiveBlurhash ? (
        <div className="pointer-events-none absolute inset-0 opacity-20">
          <BlurhashCanvas
            blurhash={effectiveBlurhash}
            width={32}
            height={32}
            className="h-full w-full object-cover"
          />
        </div>
      ) : null}
      <span
        data-testid="run-grid-placeholder"
        data-placeholder-state="error"
        className="relative z-10 text-xs font-medium"
      >
        {placeholderLabel}
      </span>
      {onRetryRow ? (
        <button
          type="button"
          data-testid="run-grid-row-retry-btn"
          data-row-index={yIndex}
          aria-label={t("retryRowAria", { line: lineNumber ?? yIndex + 1 })}
          className="relative z-10 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-destructive/40 bg-background/95 px-3 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(event) => {
            event.stopPropagation();
            onRetryRow(yIndex);
          }}
        >
          {t("retry")}
        </button>
      ) : null}
    </div>
  ) : isRowRetrying ? (
    <div
      className={cn(
        "flex w-full min-w-0 max-w-full items-center justify-center rounded border text-[10px] font-medium",
        placeholderStateClass,
      )}
      data-testid="run-grid-placeholder"
      data-placeholder-state="loading"
      style={{ height: previewHeight }}
    >
      {t("retrying")}
    </div>
  ) : (
    <div
      className={cn(
        "flex w-full min-w-0 max-w-full items-center justify-center rounded border text-[10px] font-medium",
        placeholderStateClass,
      )}
      data-testid="run-grid-placeholder"
      data-placeholder-state={placeholderState}
      style={{ height: previewHeight }}
    >
      {placeholderLabel}
    </div>
  );

  return (
    <div
      key={`${xKey}-${yIndex}`}
      className={cn(
        "flex flex-col transition-colors group/cell",
        isSingle || isCompactLike
          ? "w-full min-w-0"
          : "h-full border-r border-border/40 p-2 hover:bg-muted/20",
      )}
    >
      <div className="relative w-full min-w-0">
        {canOpenDialog && !isLocked ? (
          <button
            type="button"
            data-testid="run-grid-preview-open-btn"
            data-x-index={xIndex}
            aria-label="打开单元格预览"
            disabled={isImageFailed}
            tabIndex={isImageFailed ? -1 : undefined}
            aria-hidden={isImageFailed || undefined}
            className={cn(
              "focus-visible:ring-ring block w-full min-w-0 rounded text-left focus-visible:outline-none focus-visible:ring-2",
            )}
            onClick={() => {
              if (!rowCell) return;
              onOpenCellDialog(
                rowCell,
                xIndex,
                yIndex,
                xLabel,
                yLabel,
                effectiveBlurhash,
              );
            }}
          >
            {previewNode}
          </button>
        ) : (
          previewNode
        )}
        {isImageFailed ? (
          <div
            data-testid="run-grid-image-error"
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded bg-background/85 px-2 text-center backdrop-blur-[1px]"
          >
            <span className="text-xs font-medium text-destructive">
              {t("imageLoadFailed")}
            </span>
            <button
              type="button"
              data-testid="run-grid-image-retry-btn"
              aria-label={t("retryImageAria")}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-destructive/40 bg-background px-3 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={(event) => {
                event.stopPropagation();
                setFailedImageKey(null);
                setImageRetryState((prev) => ({
                  key: cellIdentity,
                  nonce: prev.key === cellIdentity ? prev.nonce + 1 : 1,
                }));
              }}
            >
              {t("retry")}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
