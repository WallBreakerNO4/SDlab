"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";

type BlindTestStartProps = {
  status: "loading" | "ready" | "error";
  canStart: boolean;
  isStarting: boolean;
  errorMessage: string | null;
  onStart: () => void;
  onRetryCatalog: () => void;
};

export function BlindTestStart({
  status,
  canStart,
  isStarting,
  errorMessage,
  onStart,
  onRetryCatalog,
}: BlindTestStartProps) {
  const t = useTranslations("blindTest");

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

      {status === "ready" && canStart ? (
        <div className="flex flex-col gap-3">
          <div>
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
          </div>
          {errorMessage ? (
            <p
              role="alert"
              data-testid="blind-test-error"
              className="text-xs text-destructive"
            >
              {errorMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
