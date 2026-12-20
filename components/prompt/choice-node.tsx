"use client"

import { useRef, useState } from "react"
import { useTranslations } from "next-intl"
import type { ChoiceNode, PromptNode } from "@/lib/prompt-types"
import { useChoices } from "@/lib/prompt-choice-context"
import { PromptRenderer } from "./prompt-renderer"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { Eye, X } from "lucide-react"

const OPTION_CLICK_GUARD_SELECTOR =
  'button, a, input, select, textarea, [role="button"], [role="combobox"], [role="option"], [role="listbox"], [role="dialog"], [data-slot="select-content"], [data-slot="popover-content"], [data-radix-popper-content-wrapper]'

interface ChoiceNodeComponentProps {
  node: ChoiceNode
  choiceId: string
}

export function ChoiceNodeComponent({ node, choiceId }: ChoiceNodeComponentProps) {
  const t = useTranslations("prompts")
  const { selections, setSelection } = useChoices()
  const [showAll, setShowAll] = useState(false)
  const viewAllButtonRef = useRef<HTMLButtonElement>(null)

  const selectedIndex = selections[choiceId]
  const hasSelection = selectedIndex !== undefined
  const isNoneSelected =
    selectedIndex === -1 ||
    (selectedIndex === undefined && node.allow_empty)

  const handleSelectOption = (nextIndex: number) => {
    // 重复点击当前已选父选项：保持现有嵌套选择，避免被旧草稿重置
    if (hasSelection && selectedIndex === nextIndex) return

    const prevIndex = hasSelection
      ? selectedIndex
      : node.allow_empty
        ? -1
        : 0

    const canonicalPrefix = `${choiceId}-opt-`

    // 备份旧父选项下完整的 canonical 子树（含深层嵌套与子 Choice 的 draft）
    if (prevIndex >= 0 && prevIndex !== nextIndex) {
      const prevDraftPrefix = `${choiceId}-draft-${prevIndex}-`
      for (const [key, value] of Object.entries(selections)) {
        if (!key.startsWith(canonicalPrefix)) continue
        const rest = key.slice(canonicalPrefix.length)
        setSelection(`${prevDraftPrefix}${rest}`, value)
      }
    }

    if (nextIndex >= 0 && node.options[nextIndex] && prevIndex !== nextIndex) {
      const nextOption = node.options[nextIndex]
      const nextDraftPrefix = `${choiceId}-draft-${nextIndex}-`
      const restoredValues = new Map<string, number>()

      // 先把目标父选项的整棵树草稿恢复到 canonical，记录已恢复的键
      for (const [key, value] of Object.entries(selections)) {
        if (!key.startsWith(nextDraftPrefix)) continue
        const rest = key.slice(nextDraftPrefix.length)
        const canonicalKey = `${canonicalPrefix}${rest}`
        setSelection(canonicalKey, value)
        restoredValues.set(canonicalKey, value)
      }

      // 再递归复位未在草稿中出现的嵌套 Choice，清除旧分支遗留的串味
      const syncNestedChoices = (nodes: PromptNode[], suffixBase: string) => {
        nodes.forEach((child, index) => {
          if (child.type !== "choice") return
          const suffix = `${suffixBase}-${index}`
          const canonicalKey = `${choiceId}-opt${suffix}`
          let branch = restoredValues.get(canonicalKey)
          if (branch === undefined) {
            branch = child.allow_empty ? -1 : 0
            setSelection(canonicalKey, branch)
          }
          if (branch >= 0 && child.options[branch]) {
            syncNestedChoices(child.options[branch], `${suffix}-opt`)
          }
        })
      }
      syncNestedChoices(nextOption, "")
    } else if (!hasSelection && !node.allow_empty && nextIndex === 0) {
      // 首次显式点击默认选项 0：把未选中弹窗里改过的 draft 同步到 canonical
      const draftPrefix = `${choiceId}-draft-0-`
      for (const [key, value] of Object.entries(selections)) {
        if (!key.startsWith(draftPrefix)) continue
        const rest = key.slice(draftPrefix.length)
        setSelection(`${canonicalPrefix}${rest}`, value)
      }
    }

    setSelection(choiceId, nextIndex)
  }

  // 计算每个 option 的文本预览（取前 2-3 个 tag）
  const getOptionPreview = (option: typeof node.options[number]) => {
    const tags = option
      .filter((n) => n.type === "tag")
      .map((n) => n.text)
      .slice(0, 3)
    return tags.join(", ") || t("choiceEmpty")
  }

  const currentOption =
    hasSelection && selectedIndex >= 0 && node.options[selectedIndex]
      ? node.options[selectedIndex]
      : null

  const selectValue = isNoneSelected
    ? "empty"
    : hasSelection
      ? String(selectedIndex)
      : ""

  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border border-dashed border-primary/30 bg-primary/5 px-2 py-1">
      <span className="text-[10px] font-medium text-muted-foreground">
        {t("choiceLabel")}
      </span>

      <Select
        value={selectValue}
        onValueChange={(v) => {
          handleSelectOption(v === "empty" ? -1 : parseInt(v, 10))
        }}
      >
        <SelectTrigger className="min-h-[44px] min-w-0 max-w-full border-none bg-transparent px-1 text-xs shadow-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-7 md:h-7!">
          <SelectValue
            placeholder={
              node.allow_empty
                ? t("choicePlaceholderNoSelection")
                : t("choiceSelectPlaceholder")
            }
            className="truncate"
          />
        </SelectTrigger>
        <SelectContent onClick={(event) => event.stopPropagation()}>
          {node.allow_empty && (
            <SelectItem value="empty" className="text-xs">
              {t("choiceDoNotInclude")}
            </SelectItem>
          )}
          {node.options.map((opt, i) => (
            <SelectItem key={i} value={String(i)} className="text-xs">
              {getOptionPreview(opt)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* 查看全部按钮 */}
      <Button
        ref={viewAllButtonRef}
        type="button"
        variant="ghost"
        size="icon"
        className="h-[44px] w-[44px] shrink-0 focus-visible:ring-2 focus-visible:ring-ring md:h-6 md:w-6"
        aria-label={t("viewAllOptions")}
        title={t("viewAllOptions")}
        onClick={() => setShowAll(true)}
      >
        <Eye className="h-3.5 w-3.5" />
      </Button>

      {/* 显示当前选中的 tags */}
      {currentOption && (
        <PromptRenderer
          nodes={currentOption}
          pathPrefix={`${choiceId}-opt`}
          className="min-w-0 max-w-full"
        />
      )}

      {/* 查看全部 Dialog */}
      <Dialog open={showAll} onOpenChange={setShowAll}>
        <DialogContent
          showCloseButton={false}
          className="max-h-[85dvh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            viewAllButtonRef.current?.focus()
          }}
        >
          <DialogHeader className="flex-row items-center justify-between gap-2 pr-0 md:pr-0">
            <DialogTitle className="text-sm">
              {t("choiceViewAllTitle")}
            </DialogTitle>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-[44px] w-[44px] shrink-0 focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:w-8"
                aria-label={t("close")}
                title={t("close")}
              >
                <X className="h-4 w-4" />
              </Button>
            </DialogClose>
          </DialogHeader>
          <div className="space-y-4">
            {node.allow_empty && (
              <button
                type="button"
                aria-pressed={isNoneSelected}
                onClick={() => handleSelectOption(-1)}
                className={cn(
                  "flex min-h-[44px] w-full flex-col items-start gap-1 rounded-md border border-dashed p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  isNoneSelected
                    ? "border-primary bg-primary/5"
                    : "border-muted-foreground/30 hover:bg-accent/50",
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-medium">
                    {t("choiceDoNotInclude")}
                  </span>
                  {isNoneSelected && (
                    <Badge variant="default" className="h-4 text-[10px]">
                      {t("choiceSelected")}
                    </Badge>
                  )}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("choiceDoNotIncludeDescription")}
                </span>
              </button>
            )}
            {node.options.map((opt, i) => {
              const isSelected = hasSelection && selectedIndex === i
              return (
                <div
                  key={i}
                  className={cn(
                    "cursor-pointer rounded-md border p-3 transition-colors",
                    isSelected
                      ? "border-primary bg-primary/5"
                      : "border-border hover:bg-accent/50",
                  )}
                  onClick={(event) => {
                    const target = event.target as HTMLElement | null
                    const guard = target?.closest(OPTION_CLICK_GUARD_SELECTOR)
                    if (guard && !guard.contains(event.currentTarget)) {
                      return
                    }
                    handleSelectOption(i)
                  }}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectOption(i)}
                      className="min-h-[44px] rounded-md px-2 py-1 text-left text-xs font-medium transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:min-h-7"
                    >
                      {t("choiceOptionLabel", { index: i + 1 })}
                    </button>
                    {isSelected && (
                      <Badge variant="default" className="h-4 text-[10px]">
                        {t("choiceSelected")}
                      </Badge>
                    )}
                  </div>
                  <PromptRenderer
                    nodes={opt}
                    pathPrefix={
                      isSelected
                        ? `${choiceId}-opt`
                        : `${choiceId}-draft-${i}`
                    }
                    className="min-w-0 max-w-full"
                  />
                </div>
              )
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
