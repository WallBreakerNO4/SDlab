"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

import { copyTextToClipboard } from "@/components/comfyui/clipboard-utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatArtistsForGuestCopy } from "@/lib/blind-test/guest-handoff";
import type { BlindRevealedCombo } from "@/lib/blind-test/types";

export type BlindTestStorageLoginTriggerKind =
  | "favorite"
  | "favorite_and_compare"
  | "login";

export interface BlindTestStorageLoginDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerKind: BlindTestStorageLoginTriggerKind;
  targetCombo: BlindRevealedCombo | null;
  allResults: BlindRevealedCombo[];
  onContinueLogin: () => void;
}

const COPY_FEEDBACK_DURATION_MS = 2000;
const PREVIEW_LIMIT = 4;

export function BlindTestStorageLoginDialog({
  open,
  onOpenChange,
  triggerKind,
  targetCombo,
  allResults,
  onContinueLogin,
}: BlindTestStorageLoginDialogProps) {
  const t = useTranslations("blindTest");
  const [copiedTarget, setCopiedTarget] = useState<"current" | "all" | null>(
    null,
  );
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const currentArtistText =
    targetCombo !== null ? targetCombo.artist_label.trim() : "";
  const allArtistsText = useMemo(
    () => formatArtistsForGuestCopy(allResults),
    [allResults],
  );
  const previewArtists = useMemo(() => {
    if (targetCombo !== null) return [];
    const seen = new Set<string>();
    const artists: string[] = [];
    for (const combo of allResults) {
      const artist = combo.artist_label.trim();
      if (artist.length === 0 || seen.has(artist)) continue;
      seen.add(artist);
      artists.push(artist);
      if (artists.length >= PREVIEW_LIMIT) break;
    }
    return artists;
  }, [allResults, targetCombo]);

  async function handleCopy(kind: "current" | "all", text: string) {
    if (!text) return;
    const success = await copyTextToClipboard(text);
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    if (!success) {
      setCopiedTarget(null);
      toast.error(t("resultCopyFailed"));
      return;
    }
    setCopiedTarget(kind);
    toast.success(t("resultCopySuccess"));
    resetTimerRef.current = setTimeout(() => {
      setCopiedTarget((current) => (current === kind ? null : current));
      resetTimerRef.current = null;
    }, COPY_FEEDBACK_DURATION_MS);
  }

  function handleDialogOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setCopiedTarget(null);
    }
    onOpenChange(nextOpen);
  }

  const contextHint =
    triggerKind === "login"
      ? t("storageLoginDialogLoginHint")
      : t("storageLoginDialogActionHint");
  const hasArtistContent =
    currentArtistText.length > 0 ||
    previewArtists.length > 0 ||
    allArtistsText.length > 0;

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        data-testid="blind-test-storage-login-dialog"
        closeLabel={t("storageLoginDialogClose")}
        className="sm:w-[28rem] sm:max-w-[28rem]"
      >
        <DialogHeader>
          <DialogTitle>{t("storageLoginDialogTitle")}</DialogTitle>
          <DialogDescription>{contextHint}</DialogDescription>
        </DialogHeader>

        <p
          role="alert"
          data-testid="blind-test-storage-login-warning"
          className="border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs leading-relaxed text-foreground"
        >
          {t("storageLoginDialogWarning")}
        </p>

        {hasArtistContent ? (
          <div className="flex flex-col gap-3 border border-border/60 bg-muted/10 p-3">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {t("storageLoginDialogArtistSectionTitle")}
            </h3>

            {currentArtistText ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    {t("storageLoginDialogCurrentLabel")}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 shrink-0 gap-1.5 px-2.5 md:min-h-7"
                    data-testid="blind-test-storage-dialog-copy-current-btn"
                    onClick={() => void handleCopy("current", currentArtistText)}
                  >
                    {copiedTarget === "current" ? (
                      <Check className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                    <span className="text-xs">
                      {copiedTarget === "current"
                        ? t("resultCopiedButton")
                        : t("storageLoginDialogCopyCurrentButton")}
                    </span>
                  </Button>
                </div>
                <code className="block w-full whitespace-pre-wrap break-words border border-border/50 bg-background px-3 py-2 font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
                  {currentArtistText}
                </code>
              </div>
            ) : null}

            {previewArtists.length > 0 ? (
              <div
                data-testid="blind-test-storage-dialog-preview"
                className="flex flex-col gap-2"
              >
                <span className="text-xs text-muted-foreground">
                  {t("storageLoginDialogAllPreviewLabel")}
                </span>
                <ul className="flex flex-col gap-1.5">
                  {previewArtists.map((artist) => (
                    <li key={artist}>
                      <code className="block w-full whitespace-pre-wrap break-words border border-border/50 bg-background px-3 py-2 font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
                        {artist}
                      </code>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {allArtistsText ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 shrink-0 gap-1.5 px-2.5 md:min-h-7"
                  data-testid="blind-test-storage-dialog-copy-all-btn"
                  onClick={() => void handleCopy("all", allArtistsText)}
                >
                  {copiedTarget === "all" ? (
                    <Check className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                  <span className="text-xs">
                    {copiedTarget === "all"
                      ? t("resultCopiedButton")
                      : t("storageLoginDialogCopyAllButton")}
                  </span>
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        <DialogFooter className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 px-4"
            data-testid="blind-test-storage-dialog-stay-btn"
            onClick={() => handleDialogOpenChange(false)}
          >
            {t("storageLoginDialogStayButton")}
          </Button>
          <Button
            type="button"
            className="min-h-11 px-4"
            data-testid="blind-test-storage-dialog-continue-login-btn"
            onClick={() => {
              setCopiedTarget(null);
              onOpenChange(false);
              onContinueLogin();
            }}
          >
            {t("storageLoginDialogContinueButton")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
