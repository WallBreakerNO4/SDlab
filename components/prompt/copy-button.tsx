"use client"

import { useState, useCallback, useEffect, useRef } from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import type { Prompt, TargetModel } from "@/lib/prompt-types"
import { useChoices } from "@/lib/prompt-choice-context"
import { useModel } from "@/lib/prompt-model-context"
import { formatPrompt } from "@/lib/prompt-formatter"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { Copy, Check, AlertCircle } from "lucide-react"

type CopyStatus = "idle" | "copied" | "error"

interface CopyButtonProps {
  prompt: Prompt
  model: TargetModel
  prefix?: string
  size?: "sm" | "default"
  className?: string
}

function fallbackCopy(text: string): boolean {
  const previousActiveElement =
    document.activeElement instanceof HTMLElement ? document.activeElement : null
  let textarea: HTMLTextAreaElement | null = null
  try {
    textarea = document.createElement("textarea")
    textarea.value = text
    textarea.setAttribute("readonly", "")
    textarea.style.position = "fixed"
    textarea.style.top = "0"
    textarea.style.left = "-9999px"
    textarea.style.opacity = "0"
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.setSelectionRange(0, text.length)
    return document.execCommand("copy") === true
  } catch {
    return false
  } finally {
    if (textarea?.parentNode) {
      textarea.parentNode.removeChild(textarea)
    }
    if (previousActiveElement?.isConnected) {
      previousActiveElement.focus({ preventScroll: true })
    }
  }
}

export function CopyButton({
  prompt,
  model,
  prefix = "copy",
  size = "sm",
  className,
}: CopyButtonProps) {
  const t = useTranslations("prompts")
  const { selections } = useChoices()
  const { weightMode } = useModel()
  const [status, setStatus] = useState<CopyStatus>("idle")
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current)
      }
    }
  }, [])

  const handleCopy = useCallback(async () => {
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current)
      resetTimerRef.current = null
    }

    const text = formatPrompt(prompt, model, selections, prefix, weightMode)
    let success = false

    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text)
        success = true
      } catch {
        success = false
      }
    }

    if (!success) {
      success = fallbackCopy(text)
    }

    if (success) {
      setStatus("copied")
      toast.success(t("copySuccess"))
    } else {
      setStatus("error")
      toast.error(t("copyFailed"))
    }

    resetTimerRef.current = setTimeout(() => {
      setStatus("idle")
      resetTimerRef.current = null
    }, 1500)
  }, [prompt, model, selections, prefix, weightMode, t])

  const label =
    status === "copied"
      ? t("copied")
      : status === "error"
        ? t("copyFailed")
        : t("copy")

  return (
    <Button
      type="button"
      variant="outline"
      size={size === "sm" ? "sm" : "default"}
      className={cn(
        "min-h-[44px] px-3 focus-visible:ring-2 focus-visible:ring-ring md:min-h-7 md:h-7 md:px-2.5",
        className,
      )}
      onClick={handleCopy}
    >
      {status === "copied" ? (
        <Check className="h-3.5 w-3.5" />
      ) : status === "error" ? (
        <AlertCircle className="h-3.5 w-3.5" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      <span className="text-xs">{label}</span>
    </Button>
  )
}
