"use client"

import type { RefObject } from "react"
import { useTranslations } from "next-intl"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { useModel } from "@/lib/prompt-model-context"
import { cn } from "@/lib/utils"
import { X } from "lucide-react"
import type {
  FilterMode,
  FilterScope,
  TargetModel,
  WeightMode,
} from "@/lib/prompt-types"

interface PromptSettingsSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocusRef: RefObject<HTMLButtonElement | null>
  filterScope: FilterScope
  onFilterScopeChange: (scope: FilterScope) => void
  filterMode: FilterMode
  onFilterModeChange: (mode: FilterMode) => void
}

function optionButtonClass(active: boolean) {
  return cn(
    "inline-flex min-h-[44px] flex-1 items-center justify-center rounded-none border px-2 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
    active
      ? "border-primary bg-primary text-primary-foreground"
      : "border-border bg-background text-foreground hover:bg-muted",
  )
}

export function PromptSettingsSheet({
  open,
  onOpenChange,
  returnFocusRef,
  filterScope,
  onFilterScopeChange,
  filterMode,
  onFilterModeChange,
}: PromptSettingsSheetProps) {
  const t = useTranslations("prompts")
  const { model, setModel, weightMode, setWeightMode } = useModel()

  const scopes: FilterScope[] = ["all", "name", "tag"]
  const modeLabels: Record<FilterMode, string> = {
    exact: t("filterExact"),
    fuzzy: t("filterFuzzy"),
  }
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
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="flex w-[min(20rem,90vw)]! max-w-[90vw]! flex-col overflow-hidden p-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef.current?.focus()
        }}
      >
        <SheetClose asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute right-2 top-2 z-10 h-[44px] w-[44px] shrink-0 focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:w-8"
            aria-label={t("close")}
            title={t("close")}
          >
            <X className="h-4 w-4" />
          </Button>
        </SheetClose>
        <SheetHeader className="border-b px-4 py-3 pr-12">
          <SheetTitle className="text-sm font-semibold">
            {t("settingsTitle")}
          </SheetTitle>
          <SheetDescription>{t("settingsDescription")}</SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground">
              {t("modelLabel")}
            </h3>
            <div
              role="group"
              aria-label={t("modelLabel")}
              className="flex gap-2"
            >
              {(["novelai", "comfyui"] as TargetModel[]).map((target) => (
                <button
                  key={target}
                  type="button"
                  aria-pressed={model === target}
                  className={optionButtonClass(model === target)}
                  onClick={() => setModel(target)}
                >
                  {target === "novelai" ? "NovelAI" : "ComfyUI"}
                </button>
              ))}
            </div>
            <p className="break-words text-xs text-muted-foreground">
              {t("targetModelHint")}
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground">
              {t("weightMode")}
            </h3>
            {model === "comfyui" ? (
              <>
                <div className="flex gap-2">
                  {(["default", "anima"] as WeightMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={weightMode === mode}
                      className={optionButtonClass(weightMode === mode)}
                      onClick={() => setWeightMode(mode)}
                    >
                      {weightModeLabels[mode]}
                    </button>
                  ))}
                </div>
                <p className="break-words text-xs text-muted-foreground">
                  {t("weightModeAnimaHelp")}
                </p>
              </>
            ) : (
              <p className="break-words text-xs text-muted-foreground">
                {t("weightModeComfyOnly")}
              </p>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground">
              {t("filterScopeLabel")}
            </h3>
            <div className="flex gap-2">
              {scopes.map((scope) => (
                <button
                  key={scope}
                  type="button"
                  aria-pressed={filterScope === scope}
                  className={optionButtonClass(filterScope === scope)}
                  onClick={() => onFilterScopeChange(scope)}
                >
                  {scopeLabels[scope]}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground">
              {t("filterModeLabel")}
            </h3>
            <div className="flex gap-2">
              {(["exact", "fuzzy"] as FilterMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={filterMode === mode}
                  className={optionButtonClass(filterMode === mode)}
                  onClick={() => onFilterModeChange(mode)}
                >
                  {modeLabels[mode]}
                </button>
              ))}
            </div>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  )
}
