import type { RunViewAccess } from "@/app/models/[runDir]/model-detail-types";

import { VirtualGridPreviewCell } from "./virtual-grid-preview-cell";
import {
  VirtualGridRowLabel,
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
  onCopyRowLabel: (value: string) => void | Promise<void>;
  onCopyPromptPart: (
    value: string,
    kind: PromptPartKind,
  ) => void | Promise<void>;
  highlightTerm?: string;
  favoriteStar?: FavoriteStarState | null;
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
  onCopyRowLabel,
  onCopyPromptPart,
  highlightTerm,
  favoriteStar,
}: SingleColumnArtistCardProps) {
  return (
    <div className="h-full w-full min-w-0 max-w-full px-2 py-2">
      <article
        data-testid="single-column-artist-card"
        className="mx-auto flex h-full w-full max-w-[560px] min-w-0 flex-col gap-2 overflow-hidden rounded-lg border border-border/60 bg-card p-2 shadow-xs"
      >
        <header className="flex h-12 min-w-0 shrink-0 items-center justify-between gap-2">
          <span
            data-testid="single-column-line-number"
            className="min-w-0 font-mono text-sm font-semibold"
          >
            #{virtualRowIndex + 1}
          </span>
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
          />
        </div>

        <div
          className="w-full min-w-0 shrink-0 overflow-hidden"
          style={{ height: promptHeight }}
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
            favoriteStar={favoriteStar}
          />
        </div>
      </article>
    </div>
  );
}
