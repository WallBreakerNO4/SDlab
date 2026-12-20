"use client"

import { useTranslations } from "next-intl"
import type { TagNode } from "@/lib/prompt-types"
import { useModel } from "@/lib/prompt-model-context"
import { cn } from "@/lib/utils"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Badge } from "@/components/ui/badge"

interface TagNodeComponentProps {
  node: TagNode
}

export function TagNodeComponent({ node }: TagNodeComponentProps) {
  const t = useTranslations("prompts")
  const { text, weight, comment, placeholder } = node
  const { model, weightMode } = useModel()

  // Anima 模式下显示平方后的权重
  const displayWeight =
    weightMode === "anima" && model === "comfyui"
      ? weight * weight
      : weight

  const weightStr = displayWeight !== 1.0 ? `×${displayWeight.toFixed(2)}` : null

  if (placeholder || comment) {
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-xs transition-colors",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              placeholder
                ? "cursor-help border-dashed border-muted-foreground/40 bg-muted/50 text-muted-foreground"
                : "cursor-pointer border-border bg-background hover:bg-accent",
            )}
          >
            <span className={cn("max-w-full break-words", placeholder && "italic")}>
              {text}
            </span>
            {weightStr &&
              (placeholder ? (
                <span className="shrink-0 text-[10px] opacity-60">
                  {weightStr}
                </span>
              ) : (
                <Badge
                  variant="secondary"
                  className="h-3.5 shrink-0 px-1 text-[9px] font-normal leading-none"
                >
                  {weightStr}
                </Badge>
              ))}
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          className="w-auto max-w-xs space-y-1"
          onClick={(event) => event.stopPropagation()}
        >
          {placeholder && (
            <p className="break-words text-xs">{t("tagPlaceholderHelp")}</p>
          )}
          {weightStr && (
            <p className="text-[10px] text-muted-foreground">
              {t("tagWeight", { weight: displayWeight.toFixed(2) })}
            </p>
          )}
          {comment && <p className="break-words text-xs">{comment}</p>}
        </PopoverContent>
      </Popover>
    )
  }

  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-xs",
        "border-border bg-background transition-colors",
      )}
    >
      <span className="max-w-full break-words">{text}</span>
      {weightStr && (
        <Badge
          variant="secondary"
          className="h-3.5 shrink-0 px-1 text-[9px] font-normal leading-none"
        >
          {weightStr}
        </Badge>
      )}
    </span>
  )
}
