"use client"

import { useTranslations } from "next-intl"
import type { CharacterBlock } from "@/lib/prompt-types"
import { PromptRenderer } from "./prompt-renderer"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import { Users } from "lucide-react"

interface CharacterBlockComponentProps {
  characters: CharacterBlock[]
  pathPrefix?: string
}

export function CharacterBlockComponent({
  characters,
  pathPrefix = "",
}: CharacterBlockComponentProps) {
  const t = useTranslations("prompts")

  if (characters.length === 0) return null

  return (
    <div className="mt-2 min-w-0 max-w-full rounded-md border bg-muted/30 p-2">
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Users className="h-3.5 w-3.5 shrink-0" />
        <span className="font-medium">{t("charactersTitle")}</span>
        <Badge variant="outline" className="h-4 text-[10px]">
          {t("characterCount", { count: characters.length })}
        </Badge>
      </div>

      <Tabs defaultValue="char-0" className="w-full min-w-0">
        <TabsList className="flex h-auto! w-full max-w-full justify-start overflow-x-auto p-1">
          {characters.map((char, i) => (
            <TabsTrigger
              key={i}
              value={`char-${i}`}
              className="min-h-[44px] min-w-[44px] shrink-0 px-3 text-xs focus-visible:ring-2 focus-visible:ring-ring md:min-h-7 md:min-w-0 md:px-2 md:text-[11px]"
            >
              {t("characterBlock", { id: char.id })}
            </TabsTrigger>
          ))}
        </TabsList>
        {characters.map((char, i) => (
          <TabsContent key={i} value={`char-${i}`} className="mt-2 min-w-0">
            <PromptRenderer
              nodes={char.tags}
              pathPrefix={`${pathPrefix}-char-${i}`}
            />
            {char.notes.length > 0 && (
              <div className="mt-1.5 text-[10px] text-muted-foreground">
                {char.notes.map((n, j) => (
                  <div key={j} className="break-words">
                    • {n}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
