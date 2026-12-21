import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";
import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  Copy01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { VirtualGridPreviewCell } from "./virtual-grid-preview-cell";
import { normalizePromptPart } from "./virtual-grid-utils";
import {
  FavoriteStarButton,
  VirtualGridRowLabel,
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

type SingleColumnArtistCardProps = {
  virtualRowIndex: number;
  activeXIndex: number;
  activeXLabel: string;
  yIndex: number;
  yLabel: string;
  preloadedYLabel: string;
  cachedRow: CachedRow | undefined;
  promptParts?: RunGridYPromptParts;
  previewHeight: number;
  promptHeight: number;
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
  onCopyRowLabel: (value: string) => void | Promise<void>;
  onCopyPromptPart: (
    value: string,
    kind: PromptPartKind,
  ) => void | Promise<void>;
  highlightTerm?: string;
  favoriteStar?: FavoriteStarState | null;
  isPromptExpanded: boolean;
  onTogglePromptExpanded: () => void;
};

/**
 * 单列浏览模式下的单行卡片。
 * 场景（X 轴）由外层全局控制，卡片本身不持有任何局部场景状态。
 */
export function SingleColumnArtistCard({
  virtualRowIndex,
  activeXIndex,
  activeXLabel,
  yIndex,
  yLabel,
  preloadedYLabel,
  cachedRow,
  promptParts,
  previewHeight,
  promptHeight,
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
  onCopyRowLabel,
  onCopyPromptPart,
  highlightTerm,
  favoriteStar,
  isPromptExpanded,
  onTogglePromptExpanded,
}: SingleColumnArtistCardProps) {
  const t = useTranslations("virtualGrid");
  const promptRegionId = useId();

  const artist = normalizePromptPart(promptParts?.artist);
  const commonPrompt = normalizePromptPart(promptParts?.commonPrompt);
  const hasPromptParts = artist !== null || commonPrompt !== null;
  const legacyLabel = resolveLegacyRowLabel({
    cachedRow,
    preloadedYLabel,
    yLabel,
    loadFailedLabel: t("loadFailed"),
  });
  const hasValidLegacy =
    legacyLabel.trim().length > 0 && legacyLabel !== "-";
  const canCopyLegacy = !hasPromptParts && hasValidLegacy;
  const canTogglePrompt = hasPromptParts || hasValidLegacy;
  const promptToggleLabel = isPromptExpanded
    ? t("collapsePromptSummary")
    : t("expandPromptSummary");

  return (
    <div className="h-full w-full min-w-0 max-w-full px-2 py-2">
      <article
        data-testid="single-column-artist-card"
        className="relative mx-auto flex h-full w-full max-w-[560px] min-w-0 flex-col gap-2 overflow-hidden rounded-lg border border-border/60 bg-card p-2 shadow-xs"
      >
        <header className="flex h-12 min-w-0 shrink-0 items-center justify-between gap-2">
          <span
            data-testid="single-column-line-number"
            className="min-w-0 shrink-0 font-mono text-sm font-semibold"
          >
            #{virtualRowIndex + 1}
          </span>
          <div className="flex min-w-0 shrink-0 items-center gap-1">
            {favoriteStar ? (
              <FavoriteStarButton
                state={favoriteStar}
                className="h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 whitespace-normal focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
              />
            ) : null}
            {canCopyLegacy ? (
              <button
                type="button"
                data-testid="single-column-copy-prompt"
                aria-label={t("copyPrompt")}
                title={t("copyPrompt")}
                onClick={() => void onCopyRowLabel(legacyLabel)}
                className="text-muted-foreground hover:bg-muted/60 hover:text-foreground inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
              >
                <HugeiconsIcon icon={Copy01Icon} className="size-4" />
              </button>
            ) : null}
            {canTogglePrompt ? (
              <button
                type="button"
                data-testid="single-column-prompt-toggle"
                aria-expanded={isPromptExpanded}
                aria-controls={promptRegionId}
                aria-label={promptToggleLabel}
                title={promptToggleLabel}
                onClick={onTogglePromptExpanded}
                className="border-border/50 bg-background text-foreground hover:bg-muted/50 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-sm border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
              >
                <span>
                  {isPromptExpanded
                    ? t("collapsePromptShort")
                    : t("expandPromptShort")}
                </span>
                <HugeiconsIcon
                  icon={isPromptExpanded ? ArrowUp01Icon : ArrowDown01Icon}
                  className="size-3.5"
                  aria-hidden="true"
                />
              </button>
            ) : null}
          </div>
        </header>

        <div className="w-full min-w-0 shrink-0">
          <VirtualGridPreviewCell
            variant="single"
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
            lineNumber={virtualRowIndex + 1}
            sceneEpoch={sceneEpoch}
            releaseId={releaseId}
            onRetryRow={onRetryRow}
            isRowRetrying={isRowRetrying}
          />
        </div>

        <div
          id={promptRegionId}
          data-prompt-expanded={isPromptExpanded ? "true" : "false"}
          className={
            isPromptExpanded
              ? "absolute inset-x-0 bottom-0 top-14 z-10 min-w-0 overflow-y-auto border-t border-border/50 bg-card/98 p-1 shadow-inner"
              : "w-full min-w-0 shrink-0 overflow-hidden"
          }
          style={isPromptExpanded ? undefined : { height: promptHeight }}
        >
          <VirtualGridRowLabel
            variant="single"
            cachedRow={cachedRow}
            preloadedYLabel={preloadedYLabel}
            promptParts={promptParts}
            yLabel={yLabel}
            virtualRowIndex={virtualRowIndex}
            onCopyRowLabel={onCopyRowLabel}
            onCopyPromptPart={onCopyPromptPart}
            highlightTerm={highlightTerm}
            favoriteStar={null}
            expanded={isPromptExpanded}
          />
        </div>
      </article>
    </div>
  );
}
