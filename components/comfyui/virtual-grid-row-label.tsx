import {
  ArrowExpand01Icon,
  Copy01Icon,
  StarIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { CachedRow, RunGridYPromptParts } from "./virtual-grid-types";
import type { VirtualGridViewMode } from "./use-virtual-grid-layout";
import { normalizePromptPart } from "./virtual-grid-utils";

export type PromptPartKind = "artist" | "common";

/**
 * 行标签收藏星标状态。
 * 为 null / undefined 时（该行无 style_key 映射，或 style-items 拉取降级）不渲染星标。
 */
export type FavoriteStarState = {
  isFavorite: boolean;
  onToggle: () => void;
};

type VirtualGridRowLabelProps = {
  cachedRow: CachedRow | undefined;
  preloadedYLabel: string;
  promptParts?: RunGridYPromptParts;
  yLabel: string;
  virtualRowIndex: number;
  onCopyRowLabel: (value: string) => void | Promise<void>;
  onCopyPromptPart: (
    value: string,
    kind: PromptPartKind,
  ) => void | Promise<void>;
  highlightTerm?: string;
  favoriteStar?: FavoriteStarState | null;
  variant?: VirtualGridViewMode;
  compact?: boolean;
  /** 窄屏紧凑矩阵行头贴合可视视口宽，横滑时 sticky-left 固定在视野左侧。 */
  compactHeaderWidth?: number | null;
  expanded?: boolean;
  onViewFullPrompt?: () => void;
};

const NOVELAI_WEIGHT_RE = /^([\d.]+)::(.+?)( ::)?$/;
const LEGACY_WEIGHT_RE = /:([0-9.]+)[)\]}]*$/;

export function resolveLegacyRowLabel({
  cachedRow,
  preloadedYLabel,
  yLabel,
  loadFailedLabel,
}: {
  cachedRow: CachedRow | undefined;
  preloadedYLabel: string;
  yLabel: string;
  loadFailedLabel: string;
}): string {
  if (cachedRow && cachedRow.status === "ready") {
    return (cachedRow.yValue ?? preloadedYLabel) || "-";
  }
  if (cachedRow && cachedRow.status === "error") {
    return preloadedYLabel || loadFailedLabel;
  }
  return yLabel;
}

function renderHighlightedText(
  text: string,
  term: string | undefined,
): ReactNode {
  if (!term || !term.trim()) return text;
  const lowerText = text.toLowerCase();
  const lowerTerm = term.trim().toLowerCase();
  if (!lowerText.includes(lowerTerm)) return text;

  const result: ReactNode[] = [];
  let lastIndex = 0;
  let index = lowerText.indexOf(lowerTerm);
  let key = 0;
  while (index !== -1) {
    if (index > lastIndex) {
      result.push(text.slice(lastIndex, index));
    }
    result.push(
      <mark
        key={`h-${key++}`}
        className="rounded-sm bg-yellow-300/80 px-0.5 text-black dark:bg-yellow-400/70 dark:text-yellow-950"
      >
        {text.slice(index, index + lowerTerm.length)}
      </mark>,
    );
    lastIndex = index + lowerTerm.length;
    index = lowerText.indexOf(lowerTerm, lastIndex);
  }
  if (lastIndex < text.length) {
    result.push(text.slice(lastIndex));
  }
  return result;
}

function parsePromptWeight(part: string): number {
  const novelaiMatch = part.match(NOVELAI_WEIGHT_RE);
  if (novelaiMatch) {
    const parsedWeight = Number.parseFloat(novelaiMatch[1]);
    return Number.isNaN(parsedWeight) ? 1 : parsedWeight;
  }

  const legacyMatch = part.match(LEGACY_WEIGHT_RE);
  if (!legacyMatch) return 1;
  const parsedWeight = Number.parseFloat(legacyMatch[1]);
  return Number.isNaN(parsedWeight) ? 1 : parsedWeight;
}

function PromptTokens({
  value,
  highlightTerm,
  wrap = false,
  clampLines,
}: {
  value: string;
  highlightTerm?: string;
  wrap?: boolean;
  clampLines?: 1 | 2;
}) {
  if (clampLines) {
    return (
      <p
        className={cn(
          "text-muted-foreground w-full min-w-0 font-mono text-[10px] leading-relaxed whitespace-normal wrap-break-word [overflow-wrap:anywhere]",
          clampLines === 1 ? "line-clamp-1" : "line-clamp-2",
        )}
      >
        {renderHighlightedText(value, highlightTerm)}
      </p>
    );
  }

  const parts = value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const tokenOverflowClass = wrap
    ? "min-w-0 whitespace-normal wrap-break-word [overflow-wrap:anywhere]"
    : "truncate";

  if (parts.length <= 1) {
    return (
      <p
        className={cn(
          "text-muted-foreground w-full min-w-0 font-mono text-[10px] leading-relaxed",
          wrap
            ? "whitespace-normal wrap-break-word [overflow-wrap:anywhere]"
            : "wrap-break-word",
        )}
      >
        {renderHighlightedText(value, highlightTerm)}
      </p>
    );
  }

  return (
    <div
      className={cn(
        "flex max-h-full min-w-0 flex-wrap content-start gap-1",
        wrap && "w-full",
      )}
    >
      {parts.map((part, index) => {
        const weight = parsePromptWeight(part);
        if (weight === 1) {
          return (
            <span
              key={`${part}-${index}`}
              className={cn(
                "bg-muted/60 text-muted-foreground border-border/50 inline-block max-w-full rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none",
                tokenOverflowClass,
              )}
            >
              {renderHighlightedText(part, highlightTerm)}
            </span>
          );
        }

        if (weight < 1) {
          return (
            <span
              key={`${part}-${index}`}
              className={cn(
                "bg-muted/30 text-muted-foreground border-border/20 inline-block max-w-full rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none",
                tokenOverflowClass,
              )}
              style={{ opacity: Math.max(0.3, weight) }}
            >
              {renderHighlightedText(part, highlightTerm)}
            </span>
          );
        }

        const ratio = Math.min(Math.max(weight - 1, 0), 1);
        const style = {
          "--weight-hue": Math.round(220 - 220 * ratio),
          fontWeight: Math.min(Math.round(400 + (weight - 1) * 400), 900),
        } as CSSProperties;

        return (
          <span
            key={`${part}-${index}`}
            className={cn(
              "inline-block max-w-full rounded border border-[hsla(var(--weight-hue),80%,50%,0.3)] bg-[hsla(var(--weight-hue),80%,50%,0.15)] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[hsl(var(--weight-hue),80%,40%)] dark:text-[hsl(var(--weight-hue),80%,65%)]",
              tokenOverflowClass,
            )}
            style={style}
          >
            {renderHighlightedText(part, highlightTerm)}
          </span>
        );
      })}
    </div>
  );
}

export function FavoriteStarButton({
  state,
  className,
}: {
  state: FavoriteStarState;
  className?: string;
}) {
  const t = useTranslations("styleFavorites");
  const actionLabel = state.isFavorite ? t("remove") : t("add");
  return (
    <Button
      type="button"
      size="icon-xs"
      variant="ghost"
      className={cn(
        "h-5 w-5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
        state.isFavorite
          ? "text-amber-500 hover:text-amber-600 dark:text-amber-400 dark:hover:text-amber-300"
          : "text-muted-foreground hover:text-foreground",
        className,
      )}
      aria-label={actionLabel}
      aria-pressed={state.isFavorite}
      title={actionLabel}
      data-testid="run-grid-favorite-star"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        state.onToggle();
      }}
    >
      <HugeiconsIcon
        icon={StarIcon}
        className="size-4"
        fill={state.isFavorite ? "currentColor" : "none"}
      />
    </Button>
  );
}

function PromptPartSection({
  kind,
  label,
  value,
  highlightTerm,
  onCopy,
  trailing,
  variant,
  expanded = false,
  onViewFullPrompt,
}: {
  kind: PromptPartKind;
  label: string;
  value: string;
  highlightTerm?: string;
  onCopy: (value: string, kind: PromptPartKind) => void | Promise<void>;
  /** 头部右侧附加小图标（星标），渲染在复制按钮左侧，不挤压现有交互 */
  trailing?: ReactNode;
  variant: VirtualGridViewMode;
  expanded?: boolean;
  onViewFullPrompt?: () => void;
}) {
  const t = useTranslations("virtualGrid");
  const copyLabel = kind === "artist" ? t("copyArtist") : t("copyCommonPrompt");
  const isSingle = variant === "single";
  const isCollapsedSingle = isSingle && !expanded;

  return (
    <section
      className={cn(
        "group/prompt-part relative flex min-h-0 min-w-0 flex-col overflow-hidden",
        isSingle ? (expanded ? "px-3 py-2.5" : "px-2 py-1.5") : "px-3 py-2",
      )}
      data-testid={`run-grid-${kind}-prompt`}
    >
      <div
        className={cn(
          "flex min-w-0 shrink-0 items-center justify-between gap-2",
          isSingle ? "mb-1 min-h-[44px]" : "mb-1.5 h-5",
        )}
      >
        <span className="text-foreground/70 min-w-0 text-[9px] font-semibold uppercase">
          {label}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {trailing}
          {!isSingle && onViewFullPrompt ? (
            <button
              type="button"
              className="text-muted-foreground hover:bg-muted/60 hover:text-foreground inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
              aria-label={t("viewFullPrompt")}
              title={t("viewFullPrompt")}
              data-testid="run-grid-view-full-prompt"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onViewFullPrompt();
              }}
            >
              <HugeiconsIcon
                icon={ArrowExpand01Icon}
                className="h-3 w-3"
              />
            </button>
          ) : null}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className={cn(
              "text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              isSingle
                ? "h-11 w-11 min-h-[44px] min-w-[44px] whitespace-normal"
                : "-mr-1 h-5 w-5",
            )}
            aria-label={copyLabel}
            title={copyLabel}
            data-testid={`run-grid-copy-${kind}`}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void onCopy(value, kind);
            }}
          >
            <HugeiconsIcon icon={Copy01Icon} className="size-4" />
          </Button>
        </div>
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden pr-1">
        <PromptTokens
          value={value}
          highlightTerm={highlightTerm}
          wrap={isSingle}
          clampLines={isCollapsedSingle ? 1 : undefined}
        />
      </div>
      {!isSingle ? (
        <div className="from-background/95 pointer-events-none absolute inset-x-3 bottom-0 h-4 bg-linear-to-t to-transparent" />
      ) : null}
    </section>
  );
}

function LegacyRowLabel({
  value,
  highlightTerm,
  onCopy,
  wrap,
  clampLines,
  expanded = false,
  className,
}: {
  value: string;
  highlightTerm?: string;
  onCopy: (value: string) => void | Promise<void>;
  wrap: boolean;
  clampLines?: 1 | 2;
  expanded?: boolean;
  className?: string;
}) {
  const t = useTranslations("virtualGrid");
  if (!value || value === "-") {
    return (
      <span className={cn("text-muted-foreground/50 text-[10px]", className)}>
        -
      </span>
    );
  }

  return (
    <button
      type="button"
      className={cn(
        "w-full min-w-0 cursor-pointer text-left transition-opacity hover:opacity-80",
        expanded ? "h-auto overflow-visible" : "h-full overflow-hidden",
        className,
      )}
      onClick={() => void onCopy(value)}
      title={t("clickToCopy")}
    >
      <PromptTokens
        value={value}
        highlightTerm={highlightTerm}
        wrap={wrap}
        clampLines={clampLines}
      />
    </button>
  );
}

export function VirtualGridRowLabel({
  cachedRow,
  preloadedYLabel,
  promptParts,
  yLabel,
  virtualRowIndex,
  onCopyRowLabel,
  onCopyPromptPart,
  highlightTerm,
  favoriteStar,
  variant = "matrix",
  compact = false,
  compactHeaderWidth = null,
  expanded = false,
  onViewFullPrompt,
}: VirtualGridRowLabelProps) {
  const t = useTranslations("virtualGrid");
  const isSingle = variant === "single";
  const isCompactMatrix = variant === "matrix" && compact;
  const isExpandedSingle = isSingle && expanded;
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
  const canViewFullPrompt =
    Boolean(onViewFullPrompt) && (hasPromptParts || hasValidLegacy);

  if (isCompactMatrix) {
    const compactSummary = artist ?? commonPrompt ?? legacyLabel;
    const hasCompactSummary =
      compactSummary.trim().length > 0 && compactSummary.trim() !== "-";
    const compactCopyAction = artist
      ? {
          value: artist,
          kind: "artist" as const,
          label: t("copyArtist"),
        }
      : commonPrompt
        ? {
            value: commonPrompt,
            kind: "common" as const,
            label: t("copyCommonPrompt"),
          }
        : legacyLabel.trim().length > 0 && legacyLabel.trim() !== "-"
          ? { value: legacyLabel, kind: null, label: t("copyPrompt") }
          : null;

    return (
      <div
        className="bg-background/95 supports-backdrop-filter:bg-background/80 sticky left-0 z-20 flex h-7 w-full min-w-0 shrink-0 items-center gap-1 overflow-hidden border-b border-border/40 px-1.5 backdrop-blur"
        style={
          compactHeaderWidth && compactHeaderWidth > 0
            ? { width: `${compactHeaderWidth}px` }
            : undefined
        }
        data-testid="run-grid-y-label"
      >
        <span
          data-testid="run-grid-row-number"
          className="text-foreground shrink-0 font-mono text-[11px] font-semibold"
        >
          #{virtualRowIndex + 1}
        </span>
        <button
          type="button"
          data-testid="run-grid-view-full-prompt"
          aria-label={t("viewFullPrompt")}
          title={t("viewFullPrompt")}
          onClick={() => onViewFullPrompt?.()}
          className="flex h-6 min-w-0 flex-1 cursor-pointer items-center truncate rounded-sm px-0.5 text-left font-mono text-[11px] leading-none text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          data-highlight-term={highlightTerm}
        >
          {hasCompactSummary
            ? renderHighlightedText(compactSummary, highlightTerm)
            : "-"}
        </button>
        {compactCopyAction ? (
          <button
            type="button"
            data-testid="run-grid-row-copy"
            aria-label={compactCopyAction.label}
            title={compactCopyAction.label}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (compactCopyAction.kind) {
                void onCopyPromptPart(
                  compactCopyAction.value,
                  compactCopyAction.kind,
                );
              } else {
                void onCopyRowLabel(compactCopyAction.value);
              }
            }}
            className="text-muted-foreground hover:bg-muted/60 hover:text-foreground inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          >
            <HugeiconsIcon icon={Copy01Icon} className="size-3.5" />
          </button>
        ) : null}
        {favoriteStar ? (
          <FavoriteStarButton
            state={favoriteStar}
            className="h-6 w-6 min-h-6 min-w-6 shrink-0"
          />
        ) : null}
      </div>
    );
  }

  const starButton = favoriteStar ? (
    <FavoriteStarButton state={favoriteStar} />
  ) : null;
  const legacyTrailingCount = isSingle
    ? 0
    : (favoriteStar ? 1 : 0) +
      (canViewFullPrompt && onViewFullPrompt ? 1 : 0);
  const legacyTrailingPadding =
    legacyTrailingCount >= 2
      ? "pr-14"
      : legacyTrailingCount === 1
        ? "pr-6"
        : "pr-0";

  return (
    <div
      className={cn(
        "flex w-full text-xs",
        isSingle
          ? cn(
              "relative min-w-0",
              isExpandedSingle
                ? "min-h-full overflow-visible"
                : "h-full overflow-hidden",
            )
          : "bg-background/95 supports-backdrop-filter:bg-background/80 sticky left-0 z-20 h-full overflow-hidden border-r border-border/40 backdrop-blur",
      )}
      data-testid="run-grid-y-label"
    >
      {hasPromptParts ? (
        <div
          className={cn(
            "grid min-h-0 min-w-0 flex-1",
            artist && commonPrompt
              ? cn(
                  isExpandedSingle ? "grid-rows-[auto_auto]" : "grid-rows-2",
                  "divide-y divide-border/40",
                )
              : "grid-rows-1",
          )}
        >
          {artist ? (
            <PromptPartSection
              kind="artist"
              label={t("artistLabel")}
              value={artist}
              highlightTerm={highlightTerm}
              onCopy={onCopyPromptPart}
              trailing={starButton}
              variant={variant}
              expanded={expanded}
              onViewFullPrompt={
                !isSingle && canViewFullPrompt ? onViewFullPrompt : undefined
              }
            />
          ) : null}
          {commonPrompt ? (
            <PromptPartSection
              kind="common"
              label={t("commonPromptLabel")}
              value={commonPrompt}
              highlightTerm={highlightTerm}
              onCopy={onCopyPromptPart}
              trailing={artist ? null : starButton}
              variant={variant}
              expanded={expanded}
              onViewFullPrompt={
                !isSingle && !artist && canViewFullPrompt
                  ? onViewFullPrompt
                  : undefined
              }
            />
          ) : null}
        </div>
      ) : (
        <div
          className={cn(
            "relative min-w-0 flex-1",
            isExpandedSingle
              ? "w-full px-3 py-2.5"
              : "min-h-0 overflow-hidden px-3 py-2",
          )}
        >
          <LegacyRowLabel
            value={legacyLabel}
            highlightTerm={highlightTerm}
            onCopy={onCopyRowLabel}
            wrap={isSingle}
            expanded={isExpandedSingle}
            clampLines={isSingle && !isExpandedSingle ? 2 : undefined}
            className={isSingle ? "pr-0" : legacyTrailingPadding}
          />
          {!isSingle && (canViewFullPrompt || favoriteStar) ? (
            <div className="absolute right-1 top-1 z-10 flex items-center gap-0.5">
              {canViewFullPrompt && onViewFullPrompt ? (
                <button
                  type="button"
                  className="text-muted-foreground hover:bg-muted/60 hover:text-foreground inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                  aria-label={t("viewFullPrompt")}
                  title={t("viewFullPrompt")}
                  data-testid="run-grid-view-full-prompt"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onViewFullPrompt?.();
                  }}
                >
                  <HugeiconsIcon
                    icon={ArrowExpand01Icon}
                    className="h-3 w-3"
                  />
                </button>
              ) : null}
              {favoriteStar ? <FavoriteStarButton state={favoriteStar} /> : null}
            </div>
          ) : null}
          {isSingle && !isExpandedSingle ? (
            <div className="from-card/95 pointer-events-none absolute inset-x-3 bottom-0 h-8 bg-linear-to-t to-transparent" />
          ) : null}
        </div>
      )}
      {isSingle ? null : (
        <div
          data-testid="run-grid-row-number"
          className="text-muted-foreground/70 pointer-events-none absolute right-2 bottom-1 z-10 font-mono text-[10px] select-none"
        >
          #{virtualRowIndex + 1}
        </div>
      )}
    </div>
  );
}
