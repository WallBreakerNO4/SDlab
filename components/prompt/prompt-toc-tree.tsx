"use client"

import { useTranslations } from "next-intl"
import { cn } from "@/lib/utils"
import { ChevronRight } from "lucide-react"
import type { TocNode } from "@/lib/prompt-types"

const NODE_KEY_SEP = "\0"

export function nodeKey(path: string[]): string {
  return path.join(NODE_KEY_SEP)
}

interface TocTreeProps {
  nodes: TocNode[]
  activeSection: string | null
  onSectionClick: (title: string) => void
  expandedNodes: Set<string>
  onToggleExpand: (key: string) => void
  level?: number
  parentPath?: string[]
}

function TocItem({
  node,
  activeSection,
  onSectionClick,
  expandedNodes,
  onToggleExpand,
  level = 0,
  parentPath = [],
}: {
  node: TocNode
  activeSection: string | null
  onSectionClick: (title: string) => void
  expandedNodes: Set<string>
  onToggleExpand: (key: string) => void
  level?: number
  parentPath?: string[]
}) {
  const t = useTranslations("prompts")
  const hasChildren = Boolean(node.children && node.children.length > 0)
  const isActive = activeSection === node.title
  const nodePath = [...parentPath, node.title]
  const key = nodeKey(nodePath)
  const expanded = expandedNodes.has(key) || level < 1

  const handleClick = () => {
    onSectionClick(node.title)
    if (hasChildren) {
      onToggleExpand(key)
    }
  }

  return (
    <div>
      <div
        className="flex min-w-0 items-center gap-0.5"
        style={{ marginLeft: `${Math.min(level, 4) * 12}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? t("collapseSection") : t("expandSection")}
            onClick={() => onToggleExpand(key)}
            className="flex h-[44px] w-[40px] shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:h-6 md:w-6"
          >
            <ChevronRight
              className={cn(
                "h-3 w-3 shrink-0 text-muted-foreground transition-transform",
                expanded && "rotate-90",
              )}
            />
          </button>
        ) : (
          <span
            aria-hidden="true"
            className="h-[44px] w-[40px] shrink-0 md:h-6 md:w-6"
          />
        )}
        <button
          type="button"
          onClick={handleClick}
          className={cn(
            "flex min-h-[44px] min-w-0 flex-1 items-center rounded-md px-2 py-1 text-left text-xs transition-colors md:min-h-7",
            "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            isActive && "bg-accent font-medium text-accent-foreground",
          )}
        >
          <span className="truncate">{node.title}</span>
        </button>
      </div>

      {hasChildren && expanded && (
        <TocTree
          nodes={node.children!}
          activeSection={activeSection}
          onSectionClick={onSectionClick}
          expandedNodes={expandedNodes}
          onToggleExpand={onToggleExpand}
          level={level + 1}
          parentPath={nodePath}
        />
      )}
    </div>
  )
}

export function TocTree({
  nodes,
  activeSection,
  onSectionClick,
  expandedNodes,
  onToggleExpand,
  level = 0,
  parentPath = [],
}: TocTreeProps) {
  return (
    <div className="space-y-0.5">
      {nodes.map((node) => (
        <TocItem
          key={node.title}
          node={node}
          activeSection={activeSection}
          onSectionClick={onSectionClick}
          expandedNodes={expandedNodes}
          onToggleExpand={onToggleExpand}
          level={level}
          parentPath={parentPath}
        />
      ))}
    </div>
  )
}
