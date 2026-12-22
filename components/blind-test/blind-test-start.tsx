"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Share2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import {
  buildBlindTestEntryUrl,
  shareBlindTestEntry,
} from "@/lib/blind-test/share";

type BlindTestStartProps = {
  status: "loading" | "ready" | "error";
  canStart: boolean;
  isStarting: boolean;
  errorMessage: string | null;
  onStart: () => void;
  onRetryCatalog: () => void;
  resumeSlot?: ReactNode;
  optionsSlot?: ReactNode;
  sessionScopeSlot?: ReactNode;
};

export function BlindTestStart({
  status,
  canStart,
  isStarting,
  errorMessage,
  onStart,
  onRetryCatalog,
  resumeSlot,
  optionsSlot,
  sessionScopeSlot,
}: BlindTestStartProps) {
  const t = useTranslations("blindTest");
  const locale = useLocale();
  const [justCopied, setJustCopied] = useState(false);
  const copyResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetTimer.current) {
        clearTimeout(copyResetTimer.current);
      }
    };
  }, []);

  async function handleShare() {
    const url = buildBlindTestEntryUrl(window.location.origin, locale);
    const result = await shareBlindTestEntry({
      url,
      title: t("shareEntryTitle"),
      text: t("tagline"),
    });

    if (result.status === "shared") {
      toast.success(t("shareSuccess"));
      return;
    }
    if (result.status === "cancelled") {
      return;
    }
    if (result.status === "copied") {
      toast.success(t("shareCopied"));
      setJustCopied(true);
      if (copyResetTimer.current) {
        clearTimeout(copyResetTimer.current);
      }
      copyResetTimer.current = setTimeout(() => {
        setJustCopied(false);
        copyResetTimer.current = null;
      }, 2000);
      return;
    }
    toast.error(t("shareFailed"));
  }

  return (
    <section
      data-testid="blind-test-start"
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-6 md:py-14"
    >
      <div className="flex flex-col gap-3">
        <h1 className="text-3xl font-black tracking-tight md:text-5xl">
          {t("title")}
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground md:text-base">
          {t("tagline")}
        </p>
      </div>

      {resumeSlot ? (
        <div data-testid="blind-test-resume-slot" className="flex flex-col gap-3">
          {resumeSlot}
        </div>
      ) : null}

      {status === "loading" ? (
        <div
          data-testid="blind-test-start-loading"
          className="flex items-center gap-2 rounded-none border border-border/60 bg-card/60 px-4 py-3 text-xs text-muted-foreground"
        >
          <Spinner className="size-3.5" />
          <span>{t("loadingCatalog")}</span>
        </div>
      ) : null}

      {status === "error" ? (
        <Empty
          data-testid="blind-test-start-error"
          className="flex-none items-start border border-border/60 bg-card/60 p-6 text-left"
        >
          <EmptyHeader className="items-start text-left">
            <EmptyTitle>{t("catalogErrorTitle")}</EmptyTitle>
            <EmptyDescription>{t("catalogErrorDescription")}</EmptyDescription>
          </EmptyHeader>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="min-h-11 px-5"
            data-testid="blind-test-retry-catalog-btn"
            onClick={onRetryCatalog}
          >
            {t("retryButton")}
          </Button>
        </Empty>
      ) : null}

      {status === "ready" && !canStart ? (
        <Empty
          data-testid="blind-test-start-empty"
          className="flex-none items-start border border-border/60 bg-card/60 p-6 text-left"
        >
          <EmptyHeader className="items-start text-left">
            <EmptyTitle>{t("catalogEmptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("catalogEmptyDescription")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {status === "ready" && canStart ? (
            <Button
              type="button"
              size="lg"
              className="min-h-11 px-6 font-mono text-xs uppercase tracking-[0.15em]"
              data-testid="blind-test-start-btn"
              disabled={isStarting}
              onClick={onStart}
            >
              {isStarting ? t("startingButton") : t("startButton")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="min-h-11 px-5 font-mono text-xs uppercase tracking-[0.15em]"
            data-testid="blind-test-share-btn"
            onClick={() => void handleShare()}
          >
            <Share2 className="size-3.5" aria-hidden="true" />
            {justCopied
              ? t("shareEntryCopiedButton")
              : t("shareEntryButton")}
          </Button>
        </div>
        {status === "ready" && canStart && errorMessage ? (
          <p
            role="alert"
            data-testid="blind-test-error"
            className="text-xs text-destructive"
          >
            {errorMessage}
          </p>
        ) : null}
      </div>

      {optionsSlot ? (
        <div data-testid="blind-test-options-slot" className="flex flex-col gap-3">
          {optionsSlot}
        </div>
      ) : null}

      {sessionScopeSlot ? (
        <div
          data-testid="blind-test-session-scope-slot"
          className="flex flex-col gap-3"
        >
          {sessionScopeSlot}
        </div>
      ) : null}
    </section>
  );
}
