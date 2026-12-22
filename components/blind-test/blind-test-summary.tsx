"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type {
  BlindAnonymousSummary,
  BlindSummaryReason,
} from "@/lib/blind-test/types";

type BlindTestSummaryProps = {
  summary: BlindAnonymousSummary;
  reason: BlindSummaryReason;
  canContinue: boolean;
  isRevealing: boolean;
  errorMessage: string | null;
  onContinue: () => void;
  onConfirmReveal: () => void;
  onRestart: () => void;
};

function SummaryMetric({
  testId,
  label,
  value,
  unit,
  hint,
}: {
  testId: string;
  label: string;
  value: number;
  unit: string;
  hint: string;
}) {
  return (
    <div
      data-testid={`${testId}-card`}
      className="flex min-w-0 flex-col gap-1.5 border border-border/60 bg-muted/10 p-4"
    >
      <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
        {label}
      </span>
      <div className="flex items-baseline gap-1.5">
        <span
          data-testid={testId}
          className="font-mono text-2xl font-black tabular-nums tracking-tight"
        >
          {value}
        </span>
        <span className="text-xs text-muted-foreground">{unit}</span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
    </div>
  );
}

export function BlindTestSummary({
  summary,
  reason,
  canContinue,
  isRevealing,
  errorMessage,
  onContinue,
  onConfirmReveal,
  onRestart,
}: BlindTestSummaryProps) {
  const t = useTranslations("blindTest");
  const hasSelections = summary.has_selections;

  const title =
    reason === "invite"
      ? t("summaryInviteTitle", { groups: summary.completed_groups_count })
      : reason === "exhausted"
        ? t("summaryExhaustedTitle")
        : t("summaryManualTitle");
  const subtitle =
    reason === "invite"
      ? t("summaryInviteSubtitle")
      : reason === "exhausted"
        ? t("summaryExhaustedSubtitle")
        : t("summaryManualSubtitle");

  return (
    <section
      data-testid="blind-test-summary"
      className="mx-auto flex w-full max-w-3xl flex-col gap-6"
    >
      <Card className="gap-0 rounded-none border border-border/60 p-0">
        <CardHeader className="gap-3 border-b border-border/40 px-5 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="font-mono text-[10px] uppercase tracking-wider"
            >
              {t("summaryHiddenBadge")}
            </Badge>
          </div>
          <h1 className="text-2xl font-black tracking-tight break-words md:text-3xl">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {subtitle}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t("summaryHiddenNote")}
          </p>
        </CardHeader>

        <CardContent className="flex flex-col gap-5 px-5 py-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <SummaryMetric
              testId="blind-test-summary-viewed"
              label={t("summaryViewedLabel")}
              value={summary.viewed_images_count}
              unit={t("summaryViewedUnit")}
              hint={t("summaryViewedHint")}
            />
            <SummaryMetric
              testId="blind-test-summary-selected"
              label={t("summarySelectedLabel")}
              value={summary.selected_combo_count}
              unit={t("summarySelectedUnit")}
              hint={t("summarySelectedHint")}
            />
            <SummaryMetric
              testId="blind-test-summary-repeated"
              label={t("summaryRepeatedLabel")}
              value={summary.repeated_combo_count}
              unit={t("summaryRepeatedUnit")}
              hint={t("summaryRepeatedHint")}
            />
          </div>

          {!hasSelections ? (
            <p
              role="status"
              data-testid="blind-test-summary-empty-note"
              className="border border-border/50 bg-muted/10 px-4 py-3 text-sm leading-relaxed text-foreground"
            >
              {t("summaryNoSelectionsNote")}
            </p>
          ) : null}

          {hasSelections && !canContinue ? (
            <p
              role="status"
              data-testid="blind-test-summary-exhausted-note"
              className="border border-border/50 bg-muted/10 px-4 py-3 text-sm leading-relaxed text-foreground"
            >
              {t("summaryExhaustedSelectionNote")}
            </p>
          ) : null}

          {errorMessage ? (
            <p
              role="alert"
              data-testid="blind-test-error"
              className="text-xs text-destructive"
            >
              {errorMessage}
            </p>
          ) : null}

          {hasSelections ? (
            <div className="flex flex-col gap-2 border-t border-border/40 pt-4 sm:flex-row sm:items-center sm:justify-end">
              {canContinue ? (
                <Button
                  type="button"
                  size="lg"
                  className="min-h-11 px-5"
                  data-testid="blind-test-summary-continue-btn"
                  disabled={isRevealing}
                  onClick={onContinue}
                >
                  {t("summaryContinueButton")}
                </Button>
              ) : null}
              <Button
                type="button"
                size="lg"
                variant={canContinue ? "outline" : "default"}
                className="min-h-11 px-6"
                data-testid="blind-test-summary-reveal-btn"
                disabled={isRevealing}
                onClick={onConfirmReveal}
              >
                {isRevealing
                  ? t("summaryRevealingButton")
                  : t("summaryConfirmRevealButton")}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 border-t border-border/40 pt-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
                {canContinue ? (
                  <Button
                    type="button"
                    size="lg"
                    className="min-h-11 px-5"
                    data-testid="blind-test-summary-continue-btn"
                    disabled={isRevealing}
                    onClick={onContinue}
                  >
                    {t("summaryContinueButton")}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="lg"
                  variant={canContinue ? "outline" : "default"}
                  className="min-h-11 px-5"
                  data-testid="blind-test-summary-restart-btn"
                  disabled={isRevealing}
                  onClick={onRestart}
                >
                  {t("summaryRestartButton")}
                </Button>
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="min-h-11 px-3 text-xs text-muted-foreground"
                  data-testid="blind-test-summary-reveal-empty-btn"
                  disabled={isRevealing}
                  onClick={onConfirmReveal}
                >
                  {isRevealing
                    ? t("summaryRevealingButton")
                    : t("summaryRevealEmptyButton")}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
