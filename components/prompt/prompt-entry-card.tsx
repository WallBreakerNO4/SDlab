"use client"

import { memo } from "react"
import { useTranslations } from "next-intl"
import type { Entry, TargetModel } from "@/lib/prompt-types"
import { PromptRenderer } from "./prompt-renderer"
import { CharacterBlockComponent } from "./character-block"
import { CopyButton } from "./copy-button"
import { hasPlaceholders } from "@/lib/prompt-formatter"
import { cn } from "@/lib/utils"
import { AlertTriangle } from "lucide-react"

interface EntryCardProps {
  entry: Entry
  model: TargetModel
  highlight?: boolean
}

export const PromptEntryCard = memo(function PromptEntryCard({
  entry,
  model,
  highlight,
}: EntryCardProps) {
  const t = useTranslations("prompts")
  const { name, prompt, notes, variants } = entry
  const hasPlaceholder = hasPlaceholders(prompt.base) ||
    prompt.characters.some((c) => hasPlaceholders(c.tags))

  return (
    <div
      data-highlighted={highlight ? "true" : undefined}
      className={cn(
        "min-w-0 max-w-full overflow-hidden rounded-lg border bg-card p-3 shadow-sm md:p-4",
        highlight && "border-primary bg-primary/5 ring-2 ring-primary",
      )}
    >
      {/* 头部 */}
      <div className="mb-3 flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-semibold leading-tight">
            {name}
          </h3>
          {notes && (
            <p className="mt-1 break-words text-xs text-muted-foreground">
              {notes}
            </p>
          )}
        </div>
        <CopyButton prompt={prompt} model={model} prefix={entry.id} size="sm" />
      </div>

      {/* 占位符警告 */}
      {hasPlaceholder && (
        <div className="mb-2 flex min-w-0 items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="break-words">{t("placeholderWarning")}</span>
        </div>
      )}

      {/* Prompt 渲染 */}
      <div className="min-w-0 space-y-2">
        <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          {t("tagsLabel")}
        </div>
        <PromptRenderer nodes={prompt.base} pathPrefix={entry.id} />

        {prompt.characters.length > 0 && (
          <CharacterBlockComponent
            characters={prompt.characters}
            pathPrefix={entry.id}
          />
        )}
      </div>

      {/* 注释 */}
      {prompt.comments.length > 0 && (
        <div className="mt-2 break-words border-t pt-2 text-[10px] text-muted-foreground">
          {prompt.comments.map((c, i) => (
            <div key={i}>💬 {c}</div>
          ))}
        </div>
      )}

      {/* 变体 */}
      {variants && variants.length > 0 && (
        <div className="mt-3 space-y-2 border-t pt-2">
          <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            {t("variantsLabel")}
          </div>
          {variants.map((variant, i) => (
            <div
              key={i}
              className="min-w-0 rounded-md border border-dashed bg-muted/30 p-2"
            >
              <div className="mb-1.5 flex min-w-0 items-center justify-between gap-2">
                <span className="min-w-0 break-words text-xs font-medium">
                  {variant.name}
                </span>
                <CopyButton
                  prompt={variant.prompt}
                  model={model}
                  prefix={`${entry.id}-var-${i}`}
                  size="sm"
                />
              </div>
              <PromptRenderer
                nodes={variant.prompt.base}
                pathPrefix={`${entry.id}-var-${i}`}
              />
              {variant.prompt.characters.length > 0 && (
                <CharacterBlockComponent
                  characters={variant.prompt.characters}
                  pathPrefix={`${entry.id}-var-${i}`}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
})
