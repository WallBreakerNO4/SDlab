import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";
import { Copy01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { VirtualGridPreviewCell } from "./virtual-grid-preview-cell";
import { normalizePromptPart } from "./virtual-grid-utils";
import {
  FavoriteStarButton,
  resolveLegacyRowLabel,
  type FavoriteStarState,
  type PromptPartKind,
} from "./virtual-grid-row-label";
import type {
  BlurhashCell,
  CachedRow,
  RowCell,
  RunGridYPromptParts,
} from "./virtual-grid-types";

type MobileGalleryCardProps = {
  listIndex: number;
  yIndex: number;
  activeXIndex: number;
  activeXLabel: string;
  yLabel: string;
  preloadedYLabel: string;
  cachedRow: CachedRow | undefined;
  promptParts?: RunGridYPromptParts;
  previewHeight: number;
  blurhashMap: Map<string, BlurhashCell>;
  isAuthenticated: boolean;
  currentUserId: string | null;
  grant: string | null;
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
  globallyLoadedKeys?: Set<string>;
  sceneEpoch?: number;
  releaseId?: string | null;
  onRetryRow?: (yIndex: number) => void;
  isRowRetrying?: boolean;
  onOpenFullPrompt: () => void;
  onCopyPromptPart: (value: string, kind: PromptPartKind) => void | Promise<void>;
  onCopyRowLabel: (value: string) => void | Promise<void>;
  favoriteStar?: FavoriteStarState | null;
  isHighlighted?: boolean;
  highlightReady?: boolean;
};

/**
 * 窄屏双列画廊卡片：图上浮层行号/收藏星标 + 下方 28px 单行 Prompt 摘要与复制。
 * 场景（X 轴）仍由外层网格统一控制。
 */
export function MobileGalleryCard({
  listIndex,
  yIndex,
  activeXIndex,
  activeXLabel,
  yLabel,
  preloadedYLabel,
  cachedRow,
  promptParts,
  previewHeight,
  blurhashMap,
  isAuthenticated,
  currentUserId,
  grant,
  isInProgress,
  onRefreshViewAccess,
  onRequireLogin,
  onOpenCellDialog,
  onThumbLoad,
  globallyLoadedKeys,
  sceneEpoch,
  releaseId,
  onRetryRow,
  isRowRetrying,
  onOpenFullPrompt,
  onCopyPromptPart,
  onCopyRowLabel,
  favoriteStar,
  isHighlighted = false,
  highlightReady = false,
}: MobileGalleryCardProps) {
  const t = useTranslations("virtualGrid");

  const artist = normalizePromptPart(promptParts?.artist);
  const commonPrompt = normalizePromptPart(promptParts?.commonPrompt);
  const legacyLabel = resolveLegacyRowLabel({
    cachedRow,
    preloadedYLabel,
    yLabel,
    loadFailedLabel: t("loadFailed"),
  });
  const summary = artist ?? commonPrompt ?? legacyLabel;
  const hasSummary = summary.trim().length > 0 && summary.trim() !== "-";
  const hasPromptParts = artist !== null || commonPrompt !== null;

  const copyAction = artist
    ? { value: artist, kind: "artist" as const, label: t("copyArtist") }
    : commonPrompt
      ? { value: commonPrompt, kind: "common" as const, label: t("copyCommonPrompt") }
      : legacyLabel.trim().length > 0 && legacyLabel.trim() !== "-"
        ? { value: legacyLabel, kind: null, label: t("copyPrompt") }
        : null;

  const lineNumber = listIndex + 1;

  return (
    <article
      data-testid="run-grid-gallery-card"
      data-row-index={listIndex}
      data-y-index={yIndex}
      data-line-number={lineNumber}
      data-highlighted={isHighlighted ? "true" : undefined}
      data-highlight-state={
        isHighlighted ? (highlightReady ? "ready" : "pending") : undefined
      }
      className={cn(
        "relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-md border border-border/50 bg-card",
        isHighlighted
          ? highlightReady
            ? "ring-2 ring-primary ring-inset transition-colors duration-300"
            : "ring-1 ring-primary/50 ring-inset"
          : undefined,
      )}
    >
      <div className="relative w-full min-w-0 shrink-0">
        <VirtualGridPreviewCell
          variant="gallery"
          xKey={`${activeXIndex}:${activeXLabel}`}
          xIndex={activeXIndex}
          xLabel={activeXLabel}
          yIndex={yIndex}
          yLabel={yLabel}
          rowEntry={cachedRow}
          blurhashMap={blurhashMap}
          previewHeight={previewHeight}
          isAuthenticated={isAuthenticated}
          currentUserId={currentUserId}
          grant={grant}
          isInProgress={isInProgress}
          onRefreshViewAccess={onRefreshViewAccess}
          onRequireLogin={onRequireLogin}
          onOpenCellDialog={onOpenCellDialog}
          onThumbLoad={onThumbLoad}
          globallyLoadedKeys={globallyLoadedKeys}
          lineNumber={lineNumber}
          sceneEpoch={sceneEpoch}
          releaseId={releaseId}
          onRetryRow={onRetryRow}
          isRowRetrying={isRowRetrying}
        />
        <span
          data-testid="run-grid-gallery-line-number"
          className="pointer-events-none absolute left-1 top-1 z-20 rounded-xs bg-black/60 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none text-white backdrop-blur-xs"
        >
          #{lineNumber}
        </span>
        {favoriteStar ? (
          <FavoriteStarButton
            state={favoriteStar}
            className="absolute right-1 top-1 z-20 h-7 w-7 min-h-7 min-w-7 rounded-sm bg-black/55 text-white hover:bg-black/70 hover:text-amber-300 focus-visible:ring-2 focus-visible:ring-input focus-visible:ring-offset-1"
          />
        ) : null}
      </div>

      <div
        data-testid="run-grid-gallery-info"
        className="flex h-7 w-full min-w-0 shrink-0 items-center gap-1 px-1.5"
      >
        <button
          type="button"
          data-testid="run-grid-gallery-prompt"
          aria-label={t("viewFullPrompt")}
          title={hasSummary ? summary : undefined}
          disabled={!hasSummary && !hasPromptParts}
          onClick={onOpenFullPrompt}
          className="flex h-full min-w-0 flex-1 items-center truncate text-left font-mono text-[11px] leading-none text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:opacity-50"
        >
          {hasSummary ? summary : "-"}
        </button>
        {copyAction ? (
          <button
            type="button"
            data-testid="run-grid-gallery-copy"
            aria-label={copyAction.label}
            title={copyAction.label}
            onClick={() => {
              if (copyAction.kind) {
                void onCopyPromptPart(copyAction.value, copyAction.kind);
              } else {
                void onCopyRowLabel(copyAction.value);
              }
            }}
            className="text-muted-foreground hover:bg-muted/60 hover:text-foreground inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          >
            <HugeiconsIcon icon={Copy01Icon} className="size-3.5" />
          </button>
        ) : null}
      </div>
    </article>
  );
}
