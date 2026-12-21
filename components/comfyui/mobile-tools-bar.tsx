"use client";

import { useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  GridViewIcon,
  Layout2ColumnIcon,
  Search01Icon,
  Settings02Icon,
  StarIcon,
} from "@hugeicons/core-free-icons";

import type { ModelDetailViewMode } from "@/app/models/[runDir]/use-model-detail-view";
import { cn } from "@/lib/utils";
import type { MobileDrawerPanel } from "./mobile-tools-drawer";

export type MobileToolsBarProps = {
  activePanel: MobileDrawerPanel | null;
  viewMode: ModelDetailViewMode;
  onToggleViewMode: () => void;
  searchMatchCount: number;
  hasSearchQuery: boolean;
  favoritesCount: number;
  isAuthenticated: boolean;
  onOpenPanel: (
    panel: MobileDrawerPanel,
    triggerElement: HTMLButtonElement | null,
  ) => void;
  getTriggerRef?: (
    panel: MobileDrawerPanel,
  ) => (el: HTMLButtonElement | null) => void;
};

const BAR_BUTTON_BASE_CLASS =
  "relative flex min-h-[44px] min-w-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-sm border px-1 py-0.5 transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-40";
const BAR_BUTTON_ACTIVE_CLASS = "border-primary bg-primary/10 text-foreground";
const BAR_BUTTON_INACTIVE_CLASS =
  "border-border/50 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground";
const BAR_ICON_CLASS = "size-4 shrink-0";
const BAR_LABEL_CLASS = "truncate max-w-full text-[11px] leading-tight";
const BAR_BADGE_CLASS =
  "absolute right-0.5 top-0.5 flex min-w-4 h-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-semibold leading-none text-white";

function formatBadgeCount(count: number): string {
  return count > 99 ? "99+" : String(count);
}

export function MobileToolsBar({
  activePanel,
  viewMode,
  onToggleViewMode,
  searchMatchCount,
  hasSearchQuery,
  favoritesCount,
  isAuthenticated,
  onOpenPanel,
  getTriggerRef,
}: MobileToolsBarProps) {
  const t = useTranslations("virtualGrid");

  const showFavoritesBadge = isAuthenticated && favoritesCount > 0;
  const isMatrix = viewMode === "matrix";
  const viewToggleLabel = isMatrix
    ? t("mobileGalleryView")
    : t("mobileMatrixView");
  const viewToggleAriaLabel = isMatrix
    ? t("switchToGalleryLabel")
    : t("switchToMatrixLabel");

  const panelButtonClass = (panel: MobileDrawerPanel) =>
    cn(
      BAR_BUTTON_BASE_CLASS,
      activePanel === panel
        ? BAR_BUTTON_ACTIVE_CLASS
        : BAR_BUTTON_INACTIVE_CLASS,
    );

  const panelControlsId = (panel: MobileDrawerPanel) =>
    activePanel === panel ? "mobile-tools-drawer-dialog" : undefined;

  return (
    <nav
      aria-label={t("mobileBarLabel")}
      data-testid="run-grid-mobile-bar"
      className="order-3 shrink-0 border-t border-border/50 bg-background/95 px-1.5 pb-[max(0.25rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid min-w-0 grid-cols-4 gap-1">
        <button
          type="button"
          data-testid="run-grid-mobile-view-toggle"
          data-active-view-mode={viewMode}
          aria-label={viewToggleAriaLabel}
          title={viewToggleAriaLabel}
          onClick={onToggleViewMode}
          className={cn(
            BAR_BUTTON_BASE_CLASS,
            BAR_BUTTON_INACTIVE_CLASS,
          )}
        >
          <HugeiconsIcon
            icon={isMatrix ? Layout2ColumnIcon : GridViewIcon}
            strokeWidth={2}
            className={BAR_ICON_CLASS}
            aria-hidden="true"
          />
          <span className={BAR_LABEL_CLASS}>{viewToggleLabel}</span>
        </button>

        <button
          ref={getTriggerRef?.("search")}
          type="button"
          data-testid="run-grid-mobile-search-trigger"
          aria-expanded={activePanel === "search"}
          aria-controls={panelControlsId("search")}
          onClick={(event) => onOpenPanel("search", event.currentTarget)}
          className={panelButtonClass("search")}
        >
          <HugeiconsIcon
            icon={Search01Icon}
            strokeWidth={2}
            className={BAR_ICON_CLASS}
            aria-hidden="true"
          />
          <span className={BAR_LABEL_CLASS}>{t("mobileSearchAction")}</span>
          {hasSearchQuery ? (
            <span aria-hidden="true" className={BAR_BADGE_CLASS}>
              {formatBadgeCount(searchMatchCount)}
            </span>
          ) : null}
        </button>

        <button
          ref={getTriggerRef?.("favorites")}
          type="button"
          data-testid="run-grid-mobile-favorites-trigger"
          aria-expanded={activePanel === "favorites"}
          aria-controls={panelControlsId("favorites")}
          onClick={(event) => onOpenPanel("favorites", event.currentTarget)}
          className={panelButtonClass("favorites")}
        >
          <HugeiconsIcon
            icon={StarIcon}
            strokeWidth={2}
            className={BAR_ICON_CLASS}
            aria-hidden="true"
          />
          <span className={BAR_LABEL_CLASS}>{t("mobileFavoritesAction")}</span>
          {showFavoritesBadge ? (
            <span aria-hidden="true" className={BAR_BADGE_CLASS}>
              {formatBadgeCount(favoritesCount)}
            </span>
          ) : null}
        </button>

        <button
          ref={getTriggerRef?.("tools")}
          type="button"
          data-testid="run-grid-mobile-tools"
          aria-label={t("openTools")}
          title={t("openTools")}
          aria-expanded={activePanel === "tools"}
          aria-controls={panelControlsId("tools")}
          onClick={(event) => onOpenPanel("tools", event.currentTarget)}
          className={panelButtonClass("tools")}
        >
          <HugeiconsIcon
            icon={Settings02Icon}
            strokeWidth={2}
            className={BAR_ICON_CLASS}
            aria-hidden="true"
          />
          <span className={BAR_LABEL_CLASS}>{t("mobileToolsAction")}</span>
        </button>
      </div>
    </nav>
  );
}
