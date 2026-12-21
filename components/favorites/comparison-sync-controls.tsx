"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Info, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import {
  getComparisonSyncModeToggleValue,
  isComparisonSyncMode,
  type ComparisonSyncMode,
} from "./comparison-matrix-utils";
import type { FavoritesMobileBrowseMode } from "./mobile-browse-types";

export interface ComparisonSyncControlsProps {
  syncMode: ComparisonSyncMode;
  syncModeHydrated: boolean;
  onSyncModeChange: (nextMode: ComparisonSyncMode) => void;
  /** 移动端触控尺寸（热区 ≥44px）与紧凑排布 */
  touchFriendly?: boolean;
  /** 移动端矩阵顶栏单行紧凑控制条（视觉高度 36px） */
  compact?: boolean;
  className?: string;
}

type StyleFavoritesTranslate = ReturnType<
  typeof useTranslations<"styleFavorites">
>;

export function getMobileBrowseModeLabel(
  t: StyleFavoritesTranslate,
  mode: FavoritesMobileBrowseMode,
): string {
  if (mode === "single") return t("mobileSingleModelMode");
  if (mode === "pair") return t("mobilePairCompareMode");
  return t("mobileMatrixMode");
}

export function getMobileBrowseModeShortLabel(
  t: StyleFavoritesTranslate,
  mode: FavoritesMobileBrowseMode,
): string {
  if (mode === "single") return t("mobileSingleModelShort");
  if (mode === "pair") return t("mobilePairCompareShort");
  return t("mobileMatrixShort");
}

export function ComparisonSyncControls({
  syncMode,
  syncModeHydrated,
  onSyncModeChange,
  touchFriendly = false,
  compact = false,
  className,
}: ComparisonSyncControlsProps) {
  const t = useTranslations("styleFavorites");
  const [helpOpen, setHelpOpen] = useState(false);
  const itemClassName = compact
    ? "h-9 min-h-9 min-w-9 px-1.5 text-[10px] focus-visible:ring-2 focus-visible:ring-ring"
    : touchFriendly
      ? "min-h-11 min-w-11 px-3 focus-visible:ring-2 focus-visible:ring-ring"
      : "focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div
      data-testid="comparison-sync-controls"
      className={cn(
        "flex min-w-0 max-w-full items-center",
        compact ? "shrink-0 flex-nowrap gap-0.5" : "flex-wrap gap-1.5",
        className,
      )}
    >
      <ToggleGroup
        type="single"
        variant="outline"
        size={compact ? "sm" : touchFriendly ? "default" : "sm"}
        value={getComparisonSyncModeToggleValue(syncMode, syncModeHydrated)}
        onValueChange={(value) => {
          if (isComparisonSyncMode(value)) onSyncModeChange(value);
        }}
        aria-label={t("syncMode")}
        aria-busy={!syncModeHydrated}
        className={cn("min-w-0 max-w-full", compact && "shrink-0")}
      >
        <ToggleGroupItem
          value="cell"
          aria-label={t("syncModeCell")}
          className={itemClassName}
        >
          {t("syncModeCell")}
        </ToggleGroupItem>
        <ToggleGroupItem
          value="column"
          aria-label={t("syncModeColumn")}
          className={itemClassName}
        >
          {t("syncModeColumn")}
        </ToggleGroupItem>
        <ToggleGroupItem
          value="all"
          aria-label={t("syncModeAll")}
          className={itemClassName}
        >
          {t("syncModeAll")}
        </ToggleGroupItem>
      </ToggleGroup>
      <Popover open={helpOpen} onOpenChange={setHelpOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("syncModeHelpTitle")}
            data-testid="comparison-sync-help-trigger"
            className={cn(
              "shrink-0 text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring",
              compact ? "h-9 min-h-9 w-9 min-w-9" : "min-h-11 min-w-11",
            )}
          >
            <Info
              className={compact ? "size-3.5" : "size-4"}
              aria-hidden="true"
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          data-testid="comparison-sync-help-content"
          className="w-[min(18rem,calc(100vw-2rem))]"
        >
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">{t("syncModeHelpTitle")}</p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("syncModeHelpClose")}
                data-testid="comparison-sync-help-close"
                className="size-8 shrink-0"
                onClick={() => setHelpOpen(false)}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("syncModeHelpDescription")}
            </p>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export default ComparisonSyncControls;
