"use client";

import { Copy01Icon, StarIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { StyleKey } from "@/lib/style-favorites";
import { cn } from "@/lib/utils";

import type { PromptPartKind } from "./virtual-grid-row-label";

export type ArtistPromptDialogTarget = {
  /** 1-based list position */
  lineNumber: number;
  legacyPrompt: string;
  artistPrompt: string | null;
  commonPrompt: string | null;
  styleKey: StyleKey | null;
};

type ArtistPromptDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: ArtistPromptDialogTarget | null;
  isFavorite: boolean;
  onToggleFavorite?: () => void;
  onCopyRowLabel: (value: string) => void | Promise<void>;
  onCopyPromptPart: (
    value: string,
    kind: PromptPartKind,
  ) => void | Promise<void>;
};

function PromptBlock({
  testId,
  label,
  value,
  copyTestId,
  copyLabel,
  disabled = false,
  onCopy,
}: {
  testId: string;
  label: string;
  value: string;
  copyTestId: string;
  copyLabel: string;
  disabled?: boolean;
  onCopy: () => void;
}) {
  return (
    <section
      data-testid={testId}
      className="flex min-w-0 flex-col gap-1.5 rounded-sm border border-border/50 bg-muted/20 p-3"
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="text-foreground/80 min-w-0 text-[10px] font-semibold uppercase">
          {label}
        </span>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          data-testid={copyTestId}
          aria-label={copyLabel}
          title={copyLabel}
          disabled={disabled}
          onClick={onCopy}
          className="text-muted-foreground hover:text-foreground h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 whitespace-normal focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
        >
          <HugeiconsIcon icon={Copy01Icon} className="size-4" />
        </Button>
      </div>
      <p className="text-muted-foreground min-w-0 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-break-word [overflow-wrap:anywhere] select-text">
        {value}
      </p>
    </section>
  );
}

export function ArtistPromptDialog({
  open,
  onOpenChange,
  target,
  isFavorite,
  onToggleFavorite,
  onCopyRowLabel,
  onCopyPromptPart,
}: ArtistPromptDialogProps) {
  const t = useTranslations("virtualGrid");
  const tFavorites = useTranslations("styleFavorites");

  const artistPrompt = target?.artistPrompt?.trim() || null;
  const commonPrompt = target?.commonPrompt?.trim() || null;
  const hasPromptParts = artistPrompt !== null || commonPrompt !== null;
  const legacyPrompt = target?.legacyPrompt ?? "";
  const legacyValue = legacyPrompt.trim() || "-";
  const canCopyLegacy =
    legacyPrompt.trim().length > 0 && legacyPrompt.trim() !== "-";
  const favoriteActionLabel = isFavorite
    ? tFavorites("remove")
    : tFavorites("add");

  return (
    <Dialog open={open && target !== null} onOpenChange={onOpenChange}>
      {target ? (
        <DialogContent
          data-testid="artist-prompt-dialog"
          className="max-h-[85dvh] max-w-[calc(100vw-1.5rem)] overflow-y-auto p-4 sm:max-w-xl sm:p-6"
        >
          <DialogHeader className="min-w-0 gap-2">
            <div className="flex min-w-0 items-start justify-between gap-2">
              <DialogTitle className="min-w-0 text-sm font-medium break-words whitespace-normal [overflow-wrap:anywhere]">
                {t("fullPromptTitle", { line: target.lineNumber })}
              </DialogTitle>
              {target.styleKey && onToggleFavorite ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  data-testid="artist-prompt-dialog-favorite"
                  aria-label={favoriteActionLabel}
                  aria-pressed={isFavorite}
                  title={favoriteActionLabel}
                  onClick={onToggleFavorite}
                  className={cn(
                    "h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 whitespace-normal focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                    isFavorite
                      ? "text-amber-500 hover:text-amber-600 dark:text-amber-400 dark:hover:text-amber-300"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <HugeiconsIcon
                    icon={StarIcon}
                    className="size-4"
                    fill={isFavorite ? "currentColor" : "none"}
                  />
                </Button>
              ) : null}
            </div>
            <DialogDescription className="sr-only">
              {t("fullPromptTitle", { line: target.lineNumber })}
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-w-0 flex-col gap-3">
            {hasPromptParts ? (
              <>
                {artistPrompt ? (
                  <PromptBlock
                    testId="artist-prompt-dialog-artist"
                    label={t("artistLabel")}
                    value={artistPrompt}
                    copyTestId="artist-prompt-dialog-copy-artist"
                    copyLabel={t("copyArtist")}
                    onCopy={() => {
                      void onCopyPromptPart(artistPrompt, "artist");
                    }}
                  />
                ) : null}
                {commonPrompt ? (
                  <PromptBlock
                    testId="artist-prompt-dialog-common"
                    label={t("commonPromptLabel")}
                    value={commonPrompt}
                    copyTestId="artist-prompt-dialog-copy-common"
                    copyLabel={t("copyCommonPrompt")}
                    onCopy={() => {
                      void onCopyPromptPart(commonPrompt, "common");
                    }}
                  />
                ) : null}
              </>
            ) : (
              <PromptBlock
                testId="artist-prompt-dialog-legacy"
                label={t("artistLabel")}
                value={legacyValue}
                copyTestId="artist-prompt-dialog-copy-legacy"
                copyLabel={t("copyPrompt")}
                disabled={!canCopyLegacy}
                onCopy={() => {
                  void onCopyRowLabel(legacyPrompt);
                }}
              />
            )}
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
