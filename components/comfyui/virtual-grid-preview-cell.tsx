import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { GridImage } from "./grid-image";
import { pickBestVariants } from "./virtual-grid-utils";
import type { VirtualGridViewMode } from "./use-virtual-grid-layout";
import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";
import type {
  BlurhashCell,
  CachedRow,
  RowCell,
} from "./virtual-grid-types";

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
  variant?: VirtualGridViewMode;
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
}: VirtualGridPreviewCellProps) {
  const t = useTranslations("virtualGrid");
  const isSingle = variant === "single";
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
  const showImage = !!thumbVariants || hasBlurhash;

  const placeholderState =
    rowEntry && rowEntry.status === "error"
      ? "error"
      : rowEntry
        ? isInProgress
          ? "pending"
          : "missing"
        : "loading";
  const placeholderLabel =
    placeholderState === "error"
      ? t("loadFailed")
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
      className="w-full min-w-0 max-w-full rounded border border-border/40 overflow-hidden relative"
      style={{ height: previewHeight }}
    >
      <div className="w-full h-full transition-transform duration-500 ease-out group-hover/cell:scale-[1.03]">
        <GridImage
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
        />
      </div>
      <div className="absolute inset-0 bg-foreground/0 transition-colors duration-300 pointer-events-none group-hover/cell:bg-foreground/5" />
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
        isSingle
          ? "w-full min-w-0"
          : "h-full border-r border-border/40 p-2 hover:bg-muted/20",
      )}
    >
      {canOpenDialog && !isLocked ? (
        <button
          type="button"
          data-testid="run-grid-preview-open-btn"
          data-x-index={xIndex}
          aria-label="打开单元格预览"
          className={cn(
            "focus-visible:ring-ring rounded text-left focus-visible:outline-none focus-visible:ring-2",
            isSingle && "block w-full min-w-0",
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
    </div>
  );
}
