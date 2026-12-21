"use client";

/* eslint-disable @next/next/no-img-element -- 盲测候选图直接消费接口给出的公开或私有代理 URL，需要严格保持原始比例并完整展示，不经过 next/image 优化。 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import { BlurhashCanvas } from "@/components/comfyui/blurhash-canvas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import type {
  BlindCandidateCard,
  BlindGroup,
  BlindGroupSubmissionAction,
} from "@/lib/blind-test/types";
import { cn } from "@/lib/utils";

type BlindTestStageProps = {
  currentGroup: BlindGroup | null;
  exhausted: boolean;
  selectedSlots: number[];
  isDrawing: boolean;
  isRevealing: boolean;
  isEditingPrevious: boolean;
  canRollback: boolean;
  errorMessage: string | null;
  onToggleSlot: (slotIndex: number) => void;
  onSubmit: (action: BlindGroupSubmissionAction) => void;
  onRollback: () => void;
  onReveal: () => void;
};

function CandidateCard({
  candidate,
  displayIndex,
  isSelected,
  disabled,
  onToggle,
}: {
  candidate: BlindCandidateCard;
  displayIndex: number;
  isSelected: boolean;
  disabled: boolean;
  onToggle: (slotIndex: number) => void;
}) {
  const t = useTranslations("blindTest");
  const [isLoaded, setIsLoaded] = useState(false);
  const { slot_index: slotIndex, image } = candidate;

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      aria-label={
        isSelected
          ? t("candidateSelectedAria", { index: displayIndex })
          : t("candidateSelectAria", { index: displayIndex })
      }
      data-testid={`blind-test-card-${slotIndex}`}
      disabled={disabled}
      onClick={() => onToggle(slotIndex)}
      className={cn(
        "group relative flex w-full min-w-0 flex-col overflow-hidden rounded-none border-2 border-border/60 bg-card p-0 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-70",
        isSelected ? "border-primary ring-2 ring-primary" : "hover:border-primary/50",
      )}
    >
      <div className="relative flex h-64 w-full items-center justify-center bg-muted/30 sm:h-72 lg:h-80">
        {image.blurhash && !isLoaded ? (
          <BlurhashCanvas
            blurhash={image.blurhash}
            width={32}
            height={32}
            className="absolute inset-0 h-full w-full opacity-60"
          />
        ) : null}
        <img
          src={image.display_url}
          alt={t("candidateImageAlt", { index: displayIndex })}
          loading="eager"
          draggable={false}
          onLoad={() => setIsLoaded(true)}
          className="relative z-10 h-full w-full object-contain"
        />
      </div>
      {isSelected ? (
        <Badge
          data-testid={`blind-test-card-badge-${slotIndex}`}
          className="absolute top-2 right-2 z-20 font-mono text-[10px] uppercase tracking-wider"
        >
          {t("candidateBadgeSelected")}
        </Badge>
      ) : null}
    </button>
  );
}

export function BlindTestStage({
  currentGroup,
  exhausted,
  selectedSlots,
  isDrawing,
  isRevealing,
  isEditingPrevious,
  canRollback,
  errorMessage,
  onToggleSlot,
  onSubmit,
  onRollback,
  onReveal,
}: BlindTestStageProps) {
  const t = useTranslations("blindTest");

  if (exhausted) {
    return (
      <section
        data-testid="blind-test-exhausted"
        className="mx-auto flex w-full max-w-3xl flex-col gap-6"
      >
        <Empty className="flex-none border border-border/60 bg-card/60 p-8">
          <EmptyHeader>
            <EmptyTitle>{t("exhaustedTitle")}</EmptyTitle>
            <EmptyDescription>{t("exhaustedDescription")}</EmptyDescription>
          </EmptyHeader>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="min-h-11 px-5"
              data-testid="blind-test-rollback-btn"
              disabled={!canRollback || isDrawing || isRevealing}
              onClick={onRollback}
            >
              {t("rollbackButton")}
            </Button>
            <Button
              type="button"
              size="lg"
              className="min-h-11 px-6"
              data-testid="blind-test-reveal-btn"
              disabled={isRevealing}
              onClick={onReveal}
            >
              {isRevealing ? t("revealingButton") : t("revealNowButton")}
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
        </Empty>
      </section>
    );
  }

  if (!currentGroup) return null;

  const candidates = [...currentGroup.candidates].sort(
    (a, b) => a.slot_index - b.slot_index,
  );
  const groupNumber = currentGroup.group_index + 1;
  const selectedSet = new Set(selectedSlots);

  return (
    <section
      data-testid="blind-test-stage"
      className="flex w-full flex-col gap-5"
    >
      <header className="flex flex-col gap-2 border-b border-border/40 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-xl font-bold tracking-tight md:text-2xl">
              {t("groupProgress", { current: groupNumber })}
            </h1>
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {t("selectionHint")}
            </span>
          </div>
          <span
            data-testid="blind-test-selected-count"
            className="border border-border/50 bg-muted/20 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-foreground"
          >
            {t("selectedCount", { count: selectedSlots.length })}
          </span>
        </div>
      </header>

      {isEditingPrevious ? (
        <div
          role="status"
          data-testid="blind-test-rollback-banner"
          className="border border-primary/40 bg-primary/5 px-4 py-3 text-sm leading-relaxed text-foreground"
        >
          {t("rollbackBanner")}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {candidates.map((candidate) => (
          <CandidateCard
            key={`${currentGroup.group_index}-${candidate.slot_index}`}
            candidate={candidate}
            displayIndex={candidate.slot_index + 1}
            isSelected={selectedSet.has(candidate.slot_index)}
            disabled={isDrawing || isRevealing}
            onToggle={onToggleSlot}
          />
        ))}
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

      <div className="flex flex-col gap-3 border-t border-border/40 pt-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="lg"
            className="min-h-11 px-5"
            data-testid="blind-test-submit-btn"
            disabled={isDrawing || isRevealing}
            onClick={() => onSubmit("selected")}
          >
            {isEditingPrevious
              ? t("saveEditButton")
              : isDrawing
                ? t("submittingButton")
                : t("submitNextButton")}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11 px-5"
            data-testid="blind-test-dislike-all-btn"
            disabled={isDrawing || isRevealing}
            onClick={() => onSubmit("dislike_all")}
          >
            {t("dislikeAllButton")}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11 px-5"
            data-testid="blind-test-skip-btn"
            disabled={isDrawing || isRevealing}
            onClick={() => onSubmit("skip")}
          >
            {t("skipGroupButton")}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11 px-5"
            data-testid="blind-test-rollback-btn"
            disabled={!canRollback || isDrawing || isRevealing}
            onClick={onRollback}
          >
            {t("rollbackButton")}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11 px-5"
            data-testid="blind-test-reveal-btn"
            disabled={isRevealing || isDrawing}
            onClick={onReveal}
          >
            {isRevealing ? t("revealingButton") : t("revealNowButton")}
          </Button>
        </div>
      </div>
    </section>
  );
}
