"use client";

import { useEffect, useRef } from "react";
import type * as React from "react";
import { useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowMoveUpRightIcon,
  ArrowUp01Icon,
  Cancel01Icon,
  LayoutThreeColumnIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import {
  GridFavoritesPanel,
  type GridFavoritesPanelRow,
} from "./grid-favorites-panel";

export type MobileDrawerPanel = "scene" | "search" | "favorites" | "tools";
export type MobileDrawerCloseReason =
  | "close-button"
  | "backdrop"
  | "escape"
  | "select";

export type MobileDrawerXColumn = {
  originalIndex: number;
  label: string;
  type: string;
  key: string;
};

export type MobileDrawerSearchMatch = {
  rowIndex: number;
  yIndex: number;
  label: string;
};

export type MobileToolsDrawerProps = {
  activePanel: MobileDrawerPanel;
  onSelectPanel: (panel: MobileDrawerPanel) => void;
  onClose: (reason: MobileDrawerCloseReason) => void;
  // 场景
  allXColumns: MobileDrawerXColumn[];
  activeXIndex: number;
  onSelectScene: (sceneIndex: number) => void;
  // 搜索
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  searchMatches: MobileDrawerSearchMatch[];
  activeMatchIndex: number;
  onStepMatch: (delta: -1 | 1) => void;
  onSelectSearchResult: (
    match: MobileDrawerSearchMatch,
    matchIdx: number,
  ) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  // 行号跳转
  totalRows: number;
  jumpInputValue: string;
  onJumpInputChange: (value: string) => void;
  onSubmitJumpLine: (lineNumber: number) => void;
  jumpInputRef?: React.RefObject<HTMLInputElement | null>;
  // 收藏
  isAuthenticated: boolean;
  favoriteRows: GridFavoritesPanelRow[];
  onRequireLogin: () => void;
  onSelectFavoriteLine: (lineNumber: number) => void;
  // 列显示
  hiddenColumns: ReadonlySet<number>;
  onToggleColumn: (colIndex: number) => void;
  onShowAllColumns: () => void;
  onHideAllColumns: () => void;
};

const TAB_ORDER: readonly MobileDrawerPanel[] = [
  "tools",
  "search",
  "favorites",
  "scene",
];
const MAX_SEARCH_RESULTS = 50;

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((element) => {
    if (element.getAttribute("aria-hidden") === "true") return false;
    if (element.tabIndex < 0) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

const FOCUS_RING_CLASS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1";

const TAB_BUTTON_CLASS = cn(
  "flex min-h-[44px] min-w-[44px] w-full items-center justify-center rounded-sm border px-1 py-1 transition-colors",
  FOCUS_RING_CLASS,
);

const SEARCH_STEP_BUTTON_CLASS = cn(
  "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-sm border border-border/50 bg-background text-foreground transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-40",
  FOCUS_RING_CLASS,
);

const SEARCH_RESULT_ITEM_CLASS = cn(
  "flex min-h-[44px] w-full min-w-0 items-center gap-2 px-3 py-1 text-left text-xs transition-colors hover:bg-muted/40",
  FOCUS_RING_CLASS,
);

const QUICK_JUMP_BUTTON_CLASS = cn(
  "inline-flex min-h-[44px] min-w-[44px] w-full items-center justify-center rounded-sm border border-border/50 bg-background px-1.5 text-[11px] text-foreground transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-40",
  FOCUS_RING_CLASS,
);

export function MobileToolsDrawer({
  activePanel,
  onSelectPanel,
  onClose,
  allXColumns,
  activeXIndex,
  onSelectScene,
  searchQuery,
  onSearchQueryChange,
  searchMatches,
  activeMatchIndex,
  onStepMatch,
  onSelectSearchResult,
  searchInputRef,
  totalRows,
  jumpInputValue,
  onJumpInputChange,
  onSubmitJumpLine,
  jumpInputRef,
  isAuthenticated,
  favoriteRows,
  onRequireLogin,
  onSelectFavoriteLine,
  hiddenColumns,
  onToggleColumn,
  onShowAllColumns,
  onHideAllColumns,
}: MobileToolsDrawerProps) {
  const t = useTranslations("virtualGrid");
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // 面板打开或互斥切换时，按面板把焦点移入抽屉内的首选控件。
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    let target: HTMLElement | null = null;
    if (activePanel === "search") {
      target = searchInputRef?.current ?? null;
    } else if (activePanel === "tools") {
      target = searchInputRef?.current ?? jumpInputRef?.current ?? null;
    } else if (activePanel === "scene") {
      target =
        dialog.querySelector<HTMLElement>(
          '[data-testid="mobile-drawer-scene-item"][aria-pressed="true"]',
        ) ??
        dialog.querySelector<HTMLElement>(
          '[data-testid="mobile-drawer-scene-item"]',
        );
    } else {
      target =
        dialog.querySelector<HTMLElement>(
          '[data-testid="run-grid-favorites-item"]',
        ) ??
        dialog.querySelector<HTMLElement>(
          '[data-testid="mobile-tools-drawer-close"]',
        );
    }

    if (!target) {
      target = getFocusableElements(dialog)[0] ?? null;
    }
    target?.focus({ preventScroll: true });
  }, [activePanel, searchInputRef, jumpInputRef]);

  // 抽屉挂载期间阻止焦点逃逸到网格外（如 SiteHeader）；
  // AuthLoginDialog 等其他 dialog 内获得焦点时不干预。
  useEffect(() => {
    const handleFocusIn = (event: FocusEvent) => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (dialog.contains(target)) return;
      if (
        target.closest('[role="dialog"], [data-slot="dialog-content"]') !== null
      ) {
        return;
      }
      const nextFocusTarget = getFocusableElements(dialog)[0] ?? dialog;
      nextFocusTarget.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", handleFocusIn, true);
    return () => {
      document.removeEventListener("focusin", handleFocusIn, true);
    };
  }, []);

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onClose("escape");
      return;
    }

    if (event.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const focusables = getFocusableElements(dialog);
    if (focusables.length === 0) {
      event.preventDefault();
      dialog.focus({ preventScroll: true });
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const activeElement =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const activeIndex = activeElement ? focusables.indexOf(activeElement) : -1;

    if (event.shiftKey) {
      if (activeIndex <= 0) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      }
      return;
    }

    if (activeIndex === -1 || activeIndex === focusables.length - 1) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  };

  const panelTitleByPanel: Record<MobileDrawerPanel, string> = {
    scene: t("drawerSceneTitle"),
    search: t("drawerSearchTitle"),
    favorites: t("drawerFavoritesTitle"),
    tools: t("drawerToolsTitle"),
  };

  const tabLabelByPanel: Record<MobileDrawerPanel, string> = {
    tools: t("drawerTabTools"),
    search: t("drawerTabSearch"),
    favorites: t("drawerTabFavorites"),
    scene: t("drawerTabScene"),
  };

  const trimmedQuery = searchQuery.trim();
  const searchStatusText = trimmedQuery
    ? searchMatches.length > 0
      ? t("matchCount", {
          current: activeMatchIndex >= 0 ? activeMatchIndex + 1 : 0,
          total: searchMatches.length,
        })
      : t("noResults")
    : t("searchShortcut");

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (searchMatches.length === 0) return;
    const nextIndex =
      activeMatchIndex >= 0
        ? (activeMatchIndex + 1) % searchMatches.length
        : 0;
    const nextMatch = searchMatches[nextIndex];
    if (nextMatch) {
      onSelectSearchResult(nextMatch, nextIndex);
    }
  };

  const handleClearSearch = () => {
    onSearchQueryChange("");
    searchInputRef?.current?.focus({ preventScroll: true });
  };

  const handleJumpSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const lineNumber = parseInt(jumpInputValue, 10);
    onSubmitJumpLine(lineNumber);
  };

  const renderSceneList = (options?: { compact?: boolean }) => {
    const compact = options?.compact ?? false;
    if (allXColumns.length === 0) {
      return (
        <p className="p-3 text-xs text-muted-foreground">{t("noResults")}</p>
      );
    }
    return (
      <ul
        className={cn(
          "flex min-w-0 flex-col gap-1",
          compact ? "p-2" : "p-2",
        )}
      >
        {allXColumns.map((col) => {
          const isActive = col.originalIndex === activeXIndex;
          return (
            <li key={`${col.originalIndex}-${col.key}`} className="min-w-0">
              <button
                type="button"
                data-testid="mobile-drawer-scene-item"
                data-x-index={col.originalIndex}
                aria-pressed={isActive}
                onClick={() => onSelectScene(col.originalIndex)}
                className={cn(
                  "flex min-h-[44px] w-full min-w-0 items-center gap-2 rounded-sm border px-2 py-1 text-left transition-colors",
                  FOCUS_RING_CLASS,
                  isActive
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border/50 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                )}
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-sm border border-border/50 text-[10px] tabular-nums">
                  {col.originalIndex + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs font-medium">
                  {col.label}
                </span>
                {col.type ? (
                  <span className="shrink-0 text-[10px] text-muted-foreground/70">
                    {col.type}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  const maxJumpLine = Math.max(1, totalRows);
  const middleJumpLine = Math.min(
    maxJumpLine,
    Math.max(1, Math.floor((maxJumpLine + 1) / 2)),
  );
  const endJumpLine = Math.min(maxJumpLine, Math.max(1, totalRows));
  const quickJumps = [
    { key: "start", label: t("jumpQuickStart"), line: 1 },
    {
      key: "middle",
      label: t("jumpQuickMiddle", { line: middleJumpLine }),
      line: middleJumpLine,
    },
    {
      key: "end",
      label: t("jumpQuickEnd", { line: endJumpLine }),
      line: endJumpLine,
    },
  ];

  const renderSearchControls = () => (
    <form
      className="flex min-w-0 flex-col gap-2 p-2.5"
      onSubmit={handleSearchSubmit}
    >
      <div className="relative min-w-0">
        <HugeiconsIcon
          icon={Search01Icon}
          strokeWidth={2}
          className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/60"
          aria-hidden="true"
        />
        <Input
          ref={searchInputRef}
          type="text"
          className="h-11 w-full min-w-0 rounded-none border-border/50 pl-8 pr-12 text-base shadow-none placeholder:text-muted-foreground/50 focus-visible:ring-1 focus-visible:ring-ring/30"
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPrompt")}
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
        />
        {searchQuery ? (
          <button
            type="button"
            className={cn(
              "absolute right-1 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground",
              FOCUS_RING_CLASS,
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleClearSearch}
            title={t("clearSearch")}
            aria-label={t("clearSearch")}
          >
            <HugeiconsIcon
              icon={Cancel01Icon}
              strokeWidth={2}
              className="size-4"
              aria-hidden="true"
            />
          </button>
        ) : null}
      </div>

      <div className="flex min-w-0 items-center justify-between gap-2">
        <span
          role="status"
          aria-live="polite"
          className="min-w-0 truncate text-[11px] tabular-nums text-muted-foreground"
        >
          {searchStatusText}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className={SEARCH_STEP_BUTTON_CLASS}
            onClick={() => onStepMatch(-1)}
            title={t("prevMatch")}
            aria-label={t("prevMatch")}
            disabled={searchMatches.length === 0}
          >
            <HugeiconsIcon
              icon={ArrowUp01Icon}
              strokeWidth={2}
              className="size-4"
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            className={SEARCH_STEP_BUTTON_CLASS}
            onClick={() => onStepMatch(1)}
            title={t("nextMatch")}
            aria-label={t("nextMatch")}
            disabled={searchMatches.length === 0}
          >
            <HugeiconsIcon
              icon={ArrowDown01Icon}
              strokeWidth={2}
              className="size-4"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </form>
  );

  const renderSearchResults = () => {
    if (!trimmedQuery) return null;
    if (searchMatches.length === 0) {
      return (
        <p className="px-3 py-3 text-xs text-muted-foreground">
          {t("noResults")}
        </p>
      );
    }

    const visibleMatches = searchMatches.slice(0, MAX_SEARCH_RESULTS);
    return (
      <div className="min-w-0">
        <ul
          data-testid="run-grid-search-results"
          aria-label={t("searchResultsLabel")}
          className="flex min-w-0 flex-col divide-y divide-border/40 border-t border-border/40"
        >
          {visibleMatches.map((match, index) => (
            <li
              key={`${match.rowIndex}-${match.yIndex}-${index}`}
              className="min-w-0"
            >
              <button
                type="button"
                data-testid="run-grid-search-result-item"
                data-line-number={match.rowIndex + 1}
                data-row-index={match.yIndex}
                aria-current={index === activeMatchIndex ? "true" : undefined}
                onClick={() => onSelectSearchResult(match, index)}
                className={cn(
                  SEARCH_RESULT_ITEM_CLASS,
                  index === activeMatchIndex && "bg-primary/10",
                )}
              >
                <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
                  #{match.rowIndex + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {match.label}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {searchMatches.length > MAX_SEARCH_RESULTS ? (
          <p className="px-3 py-2 text-[11px] text-muted-foreground">
            {t("searchResultsTruncated", {
              shown: MAX_SEARCH_RESULTS,
              total: searchMatches.length,
            })}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <div
      data-testid="mobile-tools-drawer-overlay"
      className="absolute inset-0 z-40 flex h-full w-full flex-col justify-end overflow-hidden"
    >
      <div
        aria-hidden="true"
        data-testid="mobile-tools-drawer-backdrop"
        onClick={() => onClose("backdrop")}
        className="absolute inset-0 bg-black/40"
      />

      <div
        ref={dialogRef}
        id="mobile-tools-drawer-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-tools-drawer-title"
        aria-describedby="mobile-tools-drawer-description"
        data-testid="mobile-tools-drawer"
        data-drawer-panel={activePanel}
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
        className="relative z-10 flex max-h-[90%] w-full min-w-0 flex-col overflow-hidden rounded-t-lg border-t border-border bg-background shadow-xl outline-none"
      >
        <p id="mobile-tools-drawer-description" className="sr-only">
          {t("drawerDescription")}
        </p>

        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/50 px-3 py-2">
          <h2
            id="mobile-tools-drawer-title"
            className="min-w-0 flex-1 truncate text-sm font-medium"
          >
            {panelTitleByPanel[activePanel]}
          </h2>
          <button
            type="button"
            data-testid="mobile-tools-drawer-close"
            aria-label={t("collapseTools")}
            title={t("collapseTools")}
            onClick={() => onClose("close-button")}
            className={cn(
              "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-sm border border-border/50 bg-background text-foreground transition-colors hover:bg-muted/50",
              FOCUS_RING_CLASS,
            )}
          >
            <HugeiconsIcon
              icon={Cancel01Icon}
              strokeWidth={2}
              className="size-4"
              aria-hidden="true"
            />
          </button>
        </div>

        <div className="shrink-0 border-b border-border/50 px-2 py-1.5">
          <div className="grid min-w-0 grid-cols-4 gap-1">
            {TAB_ORDER.map((tab) => (
              <button
                key={tab}
                type="button"
                data-testid={`mobile-drawer-tab-${tab}`}
                aria-pressed={activePanel === tab}
                onClick={() => onSelectPanel(tab)}
                className={cn(
                  TAB_BUTTON_CLASS,
                  activePanel === tab
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border/50 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                )}
              >
                <span className="truncate max-w-full text-[11px] leading-tight">
                  {tabLabelByPanel[tab]}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
          {activePanel === "scene" ? renderSceneList() : null}

          {activePanel === "search" ? (
            <div className="flex min-w-0 flex-col">
              {renderSearchControls()}
              {renderSearchResults()}
            </div>
          ) : null}

          {activePanel === "favorites" ? (
            isAuthenticated ? (
              <GridFavoritesPanel
                isAuthenticated
                rows={favoriteRows}
                onRequireLogin={onRequireLogin}
                onJumpToLine={onSelectFavoriteLine}
                touchFriendly
                alwaysExpanded
              />
            ) : (
              <div className="flex min-w-0 flex-col">
                <GridFavoritesPanel
                  isAuthenticated={false}
                  rows={[]}
                  onRequireLogin={onRequireLogin}
                  onJumpToLine={onSelectFavoriteLine}
                  touchFriendly
                />
                <div className="flex min-w-0 flex-col gap-2 p-3">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t("mobileFavoritesLoginHint")}
                  </p>
                  <Button
                    type="button"
                    className="min-h-[44px] w-full"
                    onClick={onRequireLogin}
                  >
                    {t("mobileFavoritesLoginAction")}
                  </Button>
                </div>
              </div>
            )
          ) : null}

          {activePanel === "tools" ? (
            <div className="flex min-w-0 flex-col">
              <section
                className="min-w-0 border-b border-border/50"
                data-testid="mobile-drawer-scenes-section"
              >
                <h3 className="flex items-center gap-1.5 border-b border-border/40 px-3 py-2 text-xs font-medium">
                  <HugeiconsIcon
                    icon={LayoutThreeColumnIcon}
                    strokeWidth={2}
                    className="size-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {t("drawerSceneTitle")}
                </h3>
                {renderSceneList()}
              </section>

              <section
                className="min-w-0 border-b border-border/50 p-2.5"
                data-testid="mobile-drawer-jump-section"
              >
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium">
                  <HugeiconsIcon
                    icon={ArrowMoveUpRightIcon}
                    strokeWidth={2}
                    className="size-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {t("jumpToRow")}
                </h3>
                <form
                  className="flex min-w-0 items-stretch gap-2"
                  onSubmit={handleJumpSubmit}
                >
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">{t("jumpToRow")}</span>
                    <Input
                      ref={jumpInputRef}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={totalRows}
                      className="h-11 w-full min-w-0 rounded-none border-border/50 text-base shadow-none placeholder:text-muted-foreground/50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                      placeholder={t("rowPlaceholder")}
                      value={jumpInputValue}
                      onChange={(event) =>
                        onJumpInputChange(event.target.value)
                      }
                    />
                  </label>
                  <Button
                    type="submit"
                    variant="outline"
                    className="min-h-[44px] min-w-[44px] shrink-0 px-3"
                  >
                    {t("jumpButton")}
                  </Button>
                </form>
                <p className="mt-1.5 text-[11px] text-muted-foreground/70">
                  {t("jumpRangeHint", { max: totalRows })}
                </p>
                <div className="mt-2 grid min-w-0 grid-cols-3 gap-1.5">
                  {quickJumps.map((quickJump) => (
                    <button
                      key={quickJump.key}
                      type="button"
                      data-testid="mobile-jump-quick-btn"
                      data-line-number={quickJump.line}
                      disabled={totalRows <= 0}
                      onClick={() => onSubmitJumpLine(quickJump.line)}
                      className={QUICK_JUMP_BUTTON_CLASS}
                    >
                      <span className="truncate max-w-full">
                        {quickJump.label}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              <section
                className="min-w-0 border-b border-border/50"
                data-testid="mobile-drawer-search-section"
              >
                <h3 className="flex items-center gap-1.5 border-b border-border/40 px-3 py-2 text-xs font-medium">
                  <HugeiconsIcon
                    icon={Search01Icon}
                    strokeWidth={2}
                    className="size-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {t("searchPrompt")}
                </h3>
                {renderSearchControls()}
                {renderSearchResults()}
              </section>

              <section
                className="min-w-0 border-b border-border/50"
                data-testid="mobile-drawer-favorites-section"
              >
                <GridFavoritesPanel
                  isAuthenticated={isAuthenticated}
                  rows={favoriteRows}
                  onRequireLogin={onRequireLogin}
                  onJumpToLine={onSelectFavoriteLine}
                  touchFriendly
                />
              </section>

              <Collapsible data-testid="mobile-drawer-columns-section">
                <CollapsibleTrigger
                  className={cn(
                    "group flex min-h-[44px] w-full items-center justify-between border-b border-border/50 px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-muted/40",
                    FOCUS_RING_CLASS,
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <HugeiconsIcon
                      icon={LayoutThreeColumnIcon}
                      strokeWidth={2}
                      className="size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                    {t("columnVisibility")}
                  </span>
                  <HugeiconsIcon
                    icon={ArrowDown01Icon}
                    strokeWidth={2}
                    className="size-3.5 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
                    aria-hidden="true"
                  />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="flex min-w-0 flex-col gap-2 p-2.5">
                    <div className="flex min-w-0 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-[44px] flex-1"
                        onClick={onShowAllColumns}
                      >
                        {t("selectAll")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-[44px] flex-1"
                        onClick={onHideAllColumns}
                      >
                        {t("selectNone")}
                      </Button>
                    </div>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      {allXColumns.map((col) => (
                        <label
                          key={`${col.originalIndex}-${col.key}`}
                          className="flex min-h-[44px] min-w-0 cursor-pointer items-center gap-2 rounded px-2 hover:bg-muted/30"
                        >
                          <Checkbox
                            checked={!hiddenColumns.has(col.originalIndex)}
                            onCheckedChange={() =>
                              onToggleColumn(col.originalIndex)
                            }
                          />
                          <span className="min-w-0 flex-1 truncate text-xs">
                            {col.label}
                          </span>
                          {col.type ? (
                            <span className="shrink-0 text-[10px] text-muted-foreground/60">
                              {col.type}
                            </span>
                          ) : null}
                        </label>
                      ))}
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
