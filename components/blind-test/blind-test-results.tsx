"use client";

/* eslint-disable @next/next/no-img-element -- 揭晓结果是接口返回的展示图与样图 URL，需要保持原始比例、展示不可用占位，不经过 next/image 优化。 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

import { BlurhashCanvas } from "@/components/comfyui/blurhash-canvas";
import { copyTextToClipboard } from "@/components/comfyui/clipboard-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  splitRevealedComboImages,
  type BlindRevealedDisplayImage,
} from "@/lib/blind-test/reveal-media";
import {
  computeSameStyleRelations,
  partitionBlindResults,
} from "@/lib/blind-test/session";
import type {
  BlindRelatedModelMatch,
  BlindRevealedCombo,
  BlindSubjectLabel,
} from "@/lib/blind-test/types";
import { cn } from "@/lib/utils";

type ResultCardActionsRenderer = (
  combo: BlindRevealedCombo,
  context: { rank: number },
) => ReactNode;

type BlindTestResultsProps = {
  results: BlindRevealedCombo[];
  groupsCount: number;
  storageUnavailable?: boolean;
  guestBannerSlot?: ReactNode;
  onRestart: () => void;
  renderCardActions?: ResultCardActionsRenderer;
};

const TOP_RESULT_LIMIT = 3;
const HIGHLIGHT_DURATION_MS = 2000;
const COPY_FEEDBACK_DURATION_MS = 2000;

function ResultImage({
  entry,
  index,
  modelName,
}: {
  entry: BlindRevealedDisplayImage;
  index: number;
  modelName: string;
}) {
  const t = useTranslations("blindTest");
  const [isLoaded, setIsLoaded] = useState(false);
  const { image, kind } = entry;
  const isUnavailable = image.unavailable === true || !image.display_url;
  const badgeLabel =
    kind === "picked" ? t("resultPickedBadge") : t("resultSampleBadge");

  return (
    <figure
      data-image-kind={kind}
      className="flex min-w-0 flex-col overflow-hidden rounded-none border border-border/50 bg-muted/20"
    >
      <div className="relative flex h-44 w-full items-center justify-center sm:h-52">
        {isUnavailable ? (
          <div
            data-testid="blind-test-result-image-unavailable"
            className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-muted-foreground"
          >
            {t("resultImageUnavailable")}
          </div>
        ) : (
          <>
            {image.blurhash && !isLoaded ? (
              <BlurhashCanvas
                blurhash={image.blurhash}
                width={32}
                height={32}
                className="absolute inset-0 h-full w-full opacity-60"
              />
            ) : null}
            <img
              src={image.display_url ?? undefined}
              alt={t("resultImageAlt", { model: modelName, index })}
              loading="lazy"
              draggable={false}
              onLoad={() => setIsLoaded(true)}
              className="relative z-10 h-full w-full object-contain"
            />
          </>
        )}
      </div>
      {isUnavailable && kind === "picked" ? (
        <p
          data-testid="blind-test-picked-image-unavailable-reason"
          className="border-t border-border/30 bg-muted/10 px-2 py-1.5 text-[11px] leading-relaxed text-muted-foreground"
        >
          {t("resultPickedImageUnavailableReason")}
        </p>
      ) : null}
      <figcaption className="flex items-center justify-between gap-2 border-t border-border/40 bg-background/60 px-2 py-1.5">
        <Badge
          variant={kind === "picked" ? "default" : "outline"}
          className="font-mono text-[10px] uppercase tracking-wider"
        >
          {badgeLabel}
        </Badge>
      </figcaption>
    </figure>
  );
}

function CopyPromptButton({
  text,
  label,
  testId,
}: {
  text: string;
  label: string;
  testId: string;
}) {
  const t = useTranslations("blindTest");
  const [isCopied, setIsCopied] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (!text) return;
    const success = await copyTextToClipboard(text);
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    if (!success) {
      setIsCopied(false);
      toast.error(t("resultCopyFailed"));
      return;
    }
    setIsCopied(true);
    toast.success(t("resultCopySuccess"));
    resetTimerRef.current = setTimeout(() => {
      setIsCopied(false);
      resetTimerRef.current = null;
    }, COPY_FEEDBACK_DURATION_MS);
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="min-h-11 shrink-0 gap-1.5 px-2.5 md:min-h-7"
      data-testid={testId}
      disabled={!text}
      onClick={() => {
        void handleCopy();
      }}
    >
      {isCopied ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
      <span className="text-xs">
        {isCopied ? t("resultCopiedButton") : label}
      </span>
    </Button>
  );
}

function resolveSubjectNames(
  labels: readonly BlindSubjectLabel[],
  locale: string,
): string[] {
  const prefersZh = locale.toLowerCase().startsWith("zh");
  const seen = new Set<string>();
  const names: string[] = [];
  for (const label of labels) {
    const primary = prefersZh ? label.zh : label.en;
    const fallback = prefersZh ? label.en : label.zh;
    const raw =
      typeof primary === "string" && primary.trim().length > 0
        ? primary
        : fallback;
    if (typeof raw !== "string") continue;
    const name = raw.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

function ResultCard({
  item,
  rank,
  relatedMatches,
  isHighlighted,
  cardRef,
  onRelatedSelect,
  renderCardActions,
}: {
  item: BlindRevealedCombo;
  rank: number;
  relatedMatches: BlindRelatedModelMatch[];
  isHighlighted: boolean;
  cardRef: (node: HTMLDivElement | null) => void;
  onRelatedSelect: (comboId: string) => void;
  renderCardActions?: ResultCardActionsRenderer;
}) {
  const t = useTranslations("blindTest");
  const locale = useLocale();
  const [extraSamplesExpanded, setExtraSamplesExpanded] = useState(false);

  const isTop = rank <= TOP_RESULT_LIMIT;
  const artistText = item.artist_label ?? "";
  const hasArtistText = artistText.trim().length > 0;
  const promptParts = item.y_prompt_parts ?? null;
  const artistPart =
    typeof promptParts?.artist === "string" &&
    promptParts.artist.trim().length > 0
      ? promptParts.artist
      : null;
  const commonPart =
    typeof promptParts?.common_prompt === "string" &&
    promptParts.common_prompt.trim().length > 0
      ? promptParts.common_prompt
      : null;
  const { primaryImages, extraImages } = splitRevealedComboImages(item);
  const subjectNames = resolveSubjectNames(
    item.selected_subject_labels,
    locale,
  );
  const reasonText =
    subjectNames.length > 0
      ? t("resultReasonNamed", {
          subjects: subjectNames.join(t("resultSubjectSeparator")),
          count: item.selected_subject_count,
          selected: item.selected_count,
          shown: item.shown_count,
        })
      : t("resultStatsSummary", {
          subjects: item.selected_subject_count,
          selected: item.selected_count,
          shown: item.shown_count,
        });
  const actions = renderCardActions ? renderCardActions(item, { rank }) : null;
  const hasActions =
    actions !== null && actions !== undefined && actions !== false;

  return (
    <Card
      ref={cardRef}
      data-testid="blind-test-result-card"
      data-combo-id={item.combo_id}
      data-rank={rank}
      data-highlighted={isHighlighted ? "true" : undefined}
      className={cn(
        "gap-0 overflow-hidden rounded-none border border-border/60 p-0 transition-shadow motion-reduce:transition-none",
        isTop && "border-primary/30",
        isHighlighted && "ring-2 ring-primary ring-offset-2 ring-offset-background",
      )}
    >
      <CardHeader className="gap-4 border-b border-border/40 px-4 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <Badge
            data-testid="blind-test-result-rank"
            variant={isTop ? "default" : "outline"}
            className={cn(
              "shrink-0 justify-center font-mono font-black tabular-nums tracking-tight",
              isTop
                ? "h-8 min-w-10 px-2.5 text-sm"
                : "h-6 min-w-8 px-2 text-xs",
            )}
          >
            #{rank}
          </Badge>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {t("resultModelLabel")}
            </span>
            <h2
              data-testid="blind-test-result-model"
              className={cn(
                "font-semibold tracking-tight break-words",
                isTop ? "text-lg" : "text-base",
              )}
            >
              {item.model_name}
            </h2>
          </div>
        </div>

        {relatedMatches.length > 0 ? (
          <div
            data-testid="blind-test-related-models"
            className="flex min-w-0 flex-col gap-1.5 border border-border/40 bg-muted/10 px-3 py-2.5"
          >
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {t("resultRelatedModelsLabel")}
            </span>
            <div className="flex flex-wrap gap-2">
              {relatedMatches.map((match) => (
                <Button
                  key={match.combo_id}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-auto min-h-11 max-w-full whitespace-normal px-2.5 py-1 text-left text-xs md:min-h-7"
                  data-testid="blind-test-related-model-link"
                  onClick={() => onRelatedSelect(match.combo_id)}
                >
                  {match.model_name} · #{match.rank}
                </Button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {t("resultArtistLabel")}
            </span>
            <CopyPromptButton
              text={hasArtistText ? artistText : ""}
              label={t("resultCopyArtistButton")}
              testId="blind-test-copy-artist-btn"
            />
          </div>
          <code className="block w-full whitespace-pre-wrap break-words rounded-none border border-border/50 bg-muted/30 px-3 py-2 font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
            {hasArtistText ? artistText : "—"}
          </code>
        </div>

        {artistPart || commonPart ? (
          <dl className="flex min-w-0 flex-col gap-3 border border-border/40 bg-muted/10 p-3">
            {artistPart ? (
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    {t("resultArtistPartLabel")}
                  </dt>
                  <CopyPromptButton
                    text={artistPart}
                    label={t("resultCopyArtistPartButton")}
                    testId="blind-test-copy-artist-part-btn"
                  />
                </div>
                <dd className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
                  {artistPart}
                </dd>
              </div>
            ) : null}
            {commonPart ? (
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    {t("resultCommonPartLabel")}
                  </dt>
                  <CopyPromptButton
                    text={commonPart}
                    label={t("resultCopyCommonPartButton")}
                    testId="blind-test-copy-common-part-btn"
                  />
                </div>
                <dd className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
                  {commonPart}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-col gap-4 px-4 py-4">
        <p
          data-testid="blind-test-result-reason"
          className="text-xs leading-relaxed text-muted-foreground"
        >
          {reasonText}
        </p>

        {primaryImages.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {t("resultPickedImagesTitle")}
            </h3>
            <div
              data-testid="blind-test-primary-images"
              className="grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              {primaryImages.map((entry, imageIndex) => (
                <ResultImage
                  key={`primary-${entry.kind}-${entry.image.stable_id.cache_key}-${imageIndex}`}
                  entry={entry}
                  index={imageIndex + 1}
                  modelName={item.model_name}
                />
              ))}
            </div>

            {extraImages.length > 0 ? (
              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 w-fit px-3 md:min-h-7"
                  data-testid="blind-test-toggle-extra-samples-btn"
                  aria-expanded={extraSamplesExpanded}
                  onClick={() =>
                    setExtraSamplesExpanded((expanded) => !expanded)
                  }
                >
                  {extraSamplesExpanded
                    ? t("resultExtraSamplesCollapse", {
                        count: extraImages.length,
                      })
                    : t("resultExtraSamplesExpand", {
                        count: extraImages.length,
                      })}
                </Button>
                {extraSamplesExpanded ? (
                  <div
                    data-testid="blind-test-extra-samples"
                    className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                  >
                    {extraImages.map((entry, imageIndex) => (
                      <ResultImage
                        key={`extra-${entry.kind}-${entry.image.stable_id.cache_key}-${imageIndex}`}
                        entry={entry}
                        index={primaryImages.length + imageIndex + 1}
                        modelName={item.model_name}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {hasActions ? (
          <div
            data-testid="blind-test-result-actions"
            className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-3"
          >
            {actions}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function BlindTestResults({
  results,
  groupsCount,
  storageUnavailable = false,
  guestBannerSlot,
  onRestart,
  renderCardActions,
}: BlindTestResultsProps) {
  const t = useTranslations("blindTest");
  const [remainingExpanded, setRemainingExpanded] = useState(false);
  const [pendingFocusComboId, setPendingFocusComboId] = useState<string | null>(
    null,
  );
  const [highlightedComboId, setHighlightedComboId] = useState<string | null>(
    null,
  );
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { topResults, remainingResults } = useMemo(
    () => partitionBlindResults(results, TOP_RESULT_LIMIT),
    [results],
  );
  const relations = useMemo(
    () => computeSameStyleRelations(results),
    [results],
  );
  const remainingIds = useMemo(
    () => new Set(remainingResults.map((item) => item.combo_id)),
    [remainingResults],
  );

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const registerCard = useCallback(
    (comboId: string, node: HTMLDivElement | null) => {
      if (node) {
        cardRefs.current.set(comboId, node);
      } else {
        cardRefs.current.delete(comboId);
      }
    },
    [],
  );

  useEffect(() => {
    if (!pendingFocusComboId) return;
    if (remainingIds.has(pendingFocusComboId) && !remainingExpanded) return;
    const node = cardRefs.current.get(pendingFocusComboId);
    if (!node) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "center",
    });

    const targetComboId = pendingFocusComboId;
    setHighlightedComboId(targetComboId);
    setPendingFocusComboId(null);
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedComboId((current) =>
        current === targetComboId ? null : current,
      );
      highlightTimerRef.current = null;
    }, HIGHLIGHT_DURATION_MS);
  }, [pendingFocusComboId, remainingExpanded, remainingIds]);

  function handleRelatedSelect(comboId: string) {
    if (remainingIds.has(comboId) && !remainingExpanded) {
      setRemainingExpanded(true);
    }
    setPendingFocusComboId(comboId);
  }

  return (
    <section
      data-testid="blind-test-results"
      className="flex w-full flex-col gap-6"
    >
      {storageUnavailable ? (
        <p
          role="status"
          data-testid="blind-test-storage-unavailable-notice"
          className="border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm leading-relaxed text-foreground"
        >
          {t("storageUnavailableNotice")}
        </p>
      ) : null}
      <header className="flex flex-col gap-4 border-b border-border/40 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-black tracking-tight md:text-3xl">
            {t("resultsTitle")}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t("resultsSubtitle", {
              groups: groupsCount,
              count: results.length,
            })}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="min-h-11 px-5"
          data-testid="blind-test-restart-btn"
          onClick={onRestart}
        >
          {t("restartButton")}
        </Button>
      </header>

      {guestBannerSlot ?? null}

      <div
        data-testid="blind-test-session-ended"
        className="flex flex-col gap-2 border border-border/60 bg-muted/10 px-4 py-3"
      >
        <Badge
          variant="outline"
          className="font-mono text-[10px] uppercase tracking-wider"
        >
          {t("resultsEndedBadge")}
        </Badge>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t("resultsEndedNote")}
        </p>
      </div>

      {results.length === 0 ? (
        <Empty
          data-testid="blind-test-results-empty"
          className="flex-none border border-border/60 bg-card/60 p-8"
        >
          <EmptyHeader>
            <EmptyTitle>{t("resultsEmptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("resultsEmptyDescription")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-8">
          {topResults.length > 0 ? (
            <section
              data-testid="blind-test-top-results"
              className="flex flex-col gap-3"
            >
              <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                {t("topResultsTitle")}
              </h2>
              <div className="flex flex-col gap-4">
                {topResults.map((item, index) => {
                  const rank = index + 1;
                  return (
                    <ResultCard
                      key={item.combo_id}
                      item={item}
                      rank={rank}
                      relatedMatches={relations[item.combo_id] ?? []}
                      isHighlighted={highlightedComboId === item.combo_id}
                      cardRef={(node) => registerCard(item.combo_id, node)}
                      onRelatedSelect={handleRelatedSelect}
                      renderCardActions={renderCardActions}
                    />
                  );
                })}
              </div>
            </section>
          ) : null}

          {remainingResults.length > 0 ? (
            <section
              data-testid="blind-test-remaining-section"
              className="flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                  {t("remainingResultsTitle")}
                </h2>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 px-3 md:min-h-9"
                  data-testid="blind-test-toggle-remaining-btn"
                  aria-expanded={remainingExpanded}
                  onClick={() =>
                    setRemainingExpanded((expanded) => !expanded)
                  }
                >
                  {remainingExpanded
                    ? t("remainingCollapseButton", {
                        count: remainingResults.length,
                      })
                    : t("remainingExpandButton", {
                        count: remainingResults.length,
                      })}
                </Button>
              </div>

              {remainingExpanded ? (
                <div className="flex flex-col gap-4">
                  {remainingResults.map((item, index) => {
                    const rank = topResults.length + index + 1;
                    return (
                      <ResultCard
                        key={item.combo_id}
                        item={item}
                        rank={rank}
                        relatedMatches={relations[item.combo_id] ?? []}
                        isHighlighted={highlightedComboId === item.combo_id}
                        cardRef={(node) => registerCard(item.combo_id, node)}
                        onRelatedSelect={handleRelatedSelect}
                        renderCardActions={renderCardActions}
                      />
                    );
                  })}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      )}
    </section>
  );
}
