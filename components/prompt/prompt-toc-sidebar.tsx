"use client"

import type { RefObject } from "react"
import { useTranslations } from "next-intl"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { TocTree } from "./prompt-toc-tree"
import { X } from "lucide-react"
import type { TocNode } from "@/lib/prompt-types"

interface TocSidebarProps {
  toc: TocNode[]
  activeSection: string | null
  onSectionClick: (title: string) => void
  expandedNodes: Set<string>
  onToggleExpand: (key: string) => void
  mobileOpen: boolean
  onMobileOpenChange: (open: boolean) => void
  returnFocusRef: RefObject<HTMLButtonElement | null>
}

export function TocSidebar({
  toc,
  activeSection,
  onSectionClick,
  expandedNodes,
  onToggleExpand,
  mobileOpen,
  onMobileOpenChange,
  returnFocusRef,
}: TocSidebarProps) {
  const t = useTranslations("prompts")

  const handleSectionClick = (title: string) => {
    onSectionClick(title)
    onMobileOpenChange(false)
  }

  const tree = (
    <div className="p-2">
      <TocTree
        nodes={toc}
        activeSection={activeSection}
        onSectionClick={handleSectionClick}
        expandedNodes={expandedNodes}
        onToggleExpand={onToggleExpand}
      />
    </div>
  )

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden min-h-0 w-64 shrink-0 flex-col border-r bg-background md:flex">
        <div className="border-b px-3 py-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("tocTitle")}
          </h2>
        </div>
        <ScrollArea className="min-h-0 flex-1">{tree}</ScrollArea>
      </aside>

      {/* Mobile sheet */}
      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="flex w-[min(18rem,85vw)]! max-w-[85vw]! flex-col overflow-hidden p-0"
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
          <SheetHeader className="border-b px-3 py-2 pr-10">
            <SheetTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("tocTitle")}
            </SheetTitle>
          </SheetHeader>
          <ScrollArea className="min-h-0 flex-1">{tree}</ScrollArea>
        </SheetContent>
      </Sheet>
    </>
  )
}
