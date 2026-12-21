"use client"

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react"
import { useTranslations } from "next-intl"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover"
import { PromptSettingsSheet } from "./prompt-settings-sheet"
import { useModel } from "@/lib/prompt-model-context"
import { cn } from "@/lib/utils"
import {
  Search,
  X,
  Moon,
  Sun,
  ChevronUp,
  ChevronDown,
  HelpCircle,
  Menu,
  Settings2,
} from "lucide-react"
import { useTheme } from "next-themes"
import type {
  FileInfo,
  FilterScope,
  FilterMode,
  TargetModel,
  WeightMode,
} from "@/lib/prompt-types"

interface TopBarProps {
  files: FileInfo[]
  currentFileId: string
  onFileChange: (fileId: string) => void
  filterQuery: string
  onFilterChange: (query: string) => void
  filterScope: FilterScope
  onFilterScopeChange: (scope: FilterScope) => void
  filterMode: FilterMode
  onFilterModeChange: (mode: FilterMode) => void
  matchCount?: number
  activeMatchIndex?: number
  onNextMatch?: () => void
  onPrevMatch?: () => void
  tocButtonRef: RefObject<HTMLButtonElement | null>
  onOpenToc: () => void
  tocDisabled?: boolean
}

function chipButtonClass(active: boolean) {
  return cn(
    "inline-flex h-7 shrink-0 items-center justify-center rounded-none border px-1.5 text-[10px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
    active
      ? "border-primary bg-primary text-primary-foreground"
      : "border-border bg-background text-foreground hover:bg-muted",
  )
}

export function PromptTopBar({
  files,
  currentFileId,
  onFileChange,
  filterQuery,
  onFilterChange,
  filterScope,
  onFilterScopeChange,
  filterMode,
  onFilterModeChange,
  matchCount = 0,
  activeMatchIndex = -1,
  onNextMatch,
  onPrevMatch,
  tocButtonRef,
  onOpenToc,
  tocDisabled = false,
}: TopBarProps) {
  const { model, setModel, weightMode, setWeightMode } = useModel()
  const { theme, setTheme } = useTheme()
  const t = useTranslations("prompts")
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [weightHelpOpen, setWeightHelpOpen] = useState(false)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  const settingsButtonRef = useRef<HTMLButtonElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const mobileSearchVisible = mobileSearchOpen || filterQuery.length > 0

  useEffect(() => {
    if (!mobileSearchOpen) return
    const frame = requestAnimationFrame(() => {
      const input = searchInputRef.current
      input?.focus()
      input?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [mobileSearchOpen])

  const scopes: FilterScope[] = ["all", "name", "tag"]
  const scopeLabels: Record<FilterScope, string> = {
    all: t("filterScopeAll"),
    name: t("filterScopeName"),
    tag: t("filterScopeTag"),
  }
  const weightModeLabels: Record<WeightMode, string> = {
    default: t("weightModeDefault"),
    anima: t("weightModeAnima"),
  }

  return (
    <header
      data-prompt-top-bar
      className="sticky top-0 z-30 flex flex-col gap-1 border-b bg-background px-1.5 py-0.5 md:flex-row md:flex-wrap md:items-center md:gap-2 md:px-3 md:py-1.5 lg:px-4 xl:h-14 xl:flex-nowrap xl:py-0"
    >
      {/* Mobile single row / flattened into desktop flex row */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 md:contents">
        <Button
          ref={tocButtonRef}
          type="button"
          variant="ghost"
          size="icon"
          className="order-1 h-11 w-11 shrink-0 focus-visible:ring-2 focus-visible:ring-ring md:hidden"
          aria-label={t("openToc")}
          title={t("openToc")}
          disabled={tocDisabled}
          onClick={onOpenToc}
        >
          <Menu className="h-5 w-5" />
        </Button>

        <div className="hidden shrink-0 items-center gap-2 md:order-1 xl:flex">
          <Search className="h-5 w-5 text-primary" />
          <h1 className="hidden text-sm font-semibold tracking-tight xl:inline">
            {t("headerTitle")}
          </h1>
        </div>

        <Select value={currentFileId} onValueChange={onFileChange}>
          <SelectTrigger className="order-2 h-[44px]! min-w-0 flex-1 px-2 text-xs md:order-4 md:h-8! md:w-32 md:flex-none lg:w-36 xl:w-44">
            <SelectValue
              placeholder={t("fileLabel")}
              className="truncate"
            />
          </SelectTrigger>
          <SelectContent>
            {files.map((f) => (
              <SelectItem key={f.id} value={f.id} className="text-xs">
                {f.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-prompt-search-toggle
          data-testid="prompt-mobile-search-toggle"
          className="order-3 h-11 w-11 shrink-0 focus-visible:ring-2 focus-visible:ring-ring md:hidden"
          aria-label={
            mobileSearchVisible ? t("closeSearch") : t("openSearch")
          }
          title={mobileSearchVisible ? t("closeSearch") : t("openSearch")}
          aria-expanded={mobileSearchVisible}
          onClick={() => {
            if (mobileSearchVisible) {
              setMobileSearchOpen(false)
              if (filterQuery) onFilterChange("")
            } else {
              setMobileSearchOpen(true)
            }
          }}
        >
          <Search className="h-5 w-5" />
        </Button>

        <Button
          ref={settingsButtonRef}
          type="button"
          variant="ghost"
          size="icon"
          className="order-4 h-11 w-11 shrink-0 focus-visible:ring-2 focus-visible:ring-ring md:hidden"
          aria-label={t("openSettings")}
          title={t("openSettings")}
          onClick={() => setSettingsOpen(true)}
        >
          <Settings2 className="h-5 w-5" />
        </Button>

        <div
          className={cn(
            "order-5 min-w-0 md:contents",
            mobileSearchVisible
              ? "flex w-full basis-full items-center gap-1"
              : "hidden",
          )}
        >
          <div className="relative min-w-0 flex-1 md:order-2 md:w-50 md:flex-none">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground md:left-2 md:h-3.5 md:w-3.5" />
            <Input
              ref={searchInputRef}
              data-prompt-search-input
              placeholder={t("searchPlaceholder")}
              value={filterQuery}
              onChange={(e) => {
                const next = e.target.value
                if (next.length === 0) setMobileSearchOpen(false)
                onFilterChange(next)
              }}
              className="h-11 pl-8 pr-11 text-sm focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:w-50 md:pl-7 md:pr-7 md:text-xs"
            />
            {filterQuery && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-0 top-0 h-11 w-11 focus-visible:ring-2 focus-visible:ring-ring md:right-0.5 md:top-1/2 md:h-6 md:w-6 md:-translate-y-1/2"
                title={t("clearAndCollapseSearch")}
                onClick={() => {
                  setMobileSearchOpen(false)
                  onFilterChange("")
                }}
              >
                <X className="h-4 w-4 md:h-3 md:w-3" />
                <span className="sr-only md:hidden">
                  {t("clearAndCollapseSearch")}
                </span>
                <span className="sr-only hidden md:inline">
                  {t("clearSearch")}
                </span>
              </Button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-0.5 md:order-7">
            {matchCount > 0 ? (
              <>
                <span
                  aria-live="polite"
                  className="min-w-[1.75em] whitespace-nowrap px-0.5 text-center text-[11px] tabular-nums text-muted-foreground"
                >
                  {activeMatchIndex >= 0
                    ? `${activeMatchIndex + 1}/${matchCount}`
                    : `${matchCount}`}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 shrink-0 focus-visible:ring-2 focus-visible:ring-ring md:h-6 md:w-6"
                  onClick={onPrevMatch}
                  aria-label={t("prevMatch")}
                  title={t("prevMatch")}
                >
                  <ChevronUp className="h-4 w-4 md:h-3 md:w-3" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 shrink-0 focus-visible:ring-2 focus-visible:ring-ring md:h-6 md:w-6"
                  onClick={onNextMatch}
                  aria-label={t("nextMatch")}
                  title={t("nextMatch")}
                >
                  <ChevronDown className="h-4 w-4 md:h-3 md:w-3" />
                </Button>
              </>
            ) : filterQuery ? (
              <span
                role="status"
                className="whitespace-nowrap text-[11px] text-muted-foreground"
              >
                {t("noResults")}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Desktop-only controls / flattened into desktop flex row */}
      <div className="hidden md:contents">
        <div className="hidden shrink-0 items-center gap-1 md:order-3 md:flex">
          <button
            type="button"
            aria-pressed={filterMode === "exact"}
            className={chipButtonClass(filterMode === "exact")}
            onClick={() =>
              onFilterModeChange(filterMode === "exact" ? "fuzzy" : "exact")
            }
          >
            {filterMode === "exact" ? t("filterExact") : t("filterFuzzy")}
          </button>
          {scopes.map((scope) => (
            <button
              key={scope}
              type="button"
              aria-pressed={filterScope === scope}
              className={chipButtonClass(filterScope === scope)}
              onClick={() => onFilterScopeChange(scope)}
            >
              {scopeLabels[scope]}
            </button>
          ))}
        </div>

        <div className="hidden shrink-0 md:order-5 md:block">
          <Select
            value={model}
            onValueChange={(v) => setModel(v as TargetModel)}
          >
            <SelectTrigger
              className="h-8! w-24 px-1.5 text-xs lg:w-28"
              aria-label={t("modelLabel")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="novelai" className="text-xs">
                NovelAI
              </SelectItem>
              <SelectItem value="comfyui" className="text-xs">
                ComfyUI
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {model === "comfyui" && (
          <div className="hidden shrink-0 items-center gap-1 md:order-6 md:flex">
            <Select
              value={weightMode}
              onValueChange={(v) => setWeightMode(v as WeightMode)}
            >
              <SelectTrigger
                className="h-8 w-24 text-xs"
                aria-label={t("weightMode")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["default", "anima"] as WeightMode[]).map((mode) => (
                  <SelectItem key={mode} value={mode} className="text-xs">
                    {weightModeLabels[mode]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Popover open={weightHelpOpen} onOpenChange={setWeightHelpOpen}>
              <PopoverAnchor asChild>
                <button
                  type="button"
                  aria-label={t("weightMode")}
                  title={t("weightMode")}
                  aria-haspopup="dialog"
                  aria-expanded={weightHelpOpen}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-none text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onFocus={() => setWeightHelpOpen(true)}
                  onClick={() => setWeightHelpOpen(true)}
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                </button>
              </PopoverAnchor>
              <PopoverContent
                side="bottom"
                align="end"
                className="w-64 max-w-[calc(100vw-2rem)]"
              >
                <p className="break-words text-xs">
                  {t("weightModeAnimaHelp")}
                </p>
              </PopoverContent>
            </Popover>
          </div>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="hidden h-8 w-8 shrink-0 focus-visible:ring-2 focus-visible:ring-ring md:order-8 md:inline-flex"
          aria-label={t("toggleTheme")}
          title={t("toggleTheme")}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        >
          {mounted ? (
            theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )
          ) : (
            <Sun className="h-4 w-4" />
          )}
        </Button>
      </div>

      <PromptSettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        returnFocusRef={settingsButtonRef}
        filterScope={filterScope}
        onFilterScopeChange={onFilterScopeChange}
        filterMode={filterMode}
        onFilterModeChange={onFilterModeChange}
      />
    </header>
  )
}
