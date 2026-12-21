"use client";

/* eslint-disable @next/next/no-img-element -- 揭晓结果是接口返回的展示图与样图 URL，需要保持原始比例、展示不可用占位，不经过 next/image 优化。 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import { BlurhashCanvas } from "@/components/comfyui/blurhash-canvas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import type {
  BlindRevealedCombo,
  BlindRevealedSampleImage,
} from "@/lib/blind-test/types";

type BlindTestResultsProps = {
  results: BlindRevealedCombo[];
  groupsCount: number;
  onRestart: () => void;
};

type ResultImageEntry = {
  kind: "picked" | "sample";
  index: number;
  image: BlindRevealedSampleImage;
};

function ResultImage({
  entry,
  modelName,
}: {
  entry: ResultImageEntry;
  modelName: string;
}) {
  const t = useTranslations("blindTest");
  const [isLoaded, setIsLoaded] = useState(false);
  const { image, kind, index } = entry;
  const isUnavailable = image.unavailable === true || !image.display_url;
  const badgeLabel =
    kind === "picked" ? t("resultPickedBadge") : t("resultSampleBadge");

  return (
    <figure className="flex min-w-0 flex-col overflow-hidden rounded-none border border-border/50 bg-muted/20">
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

function ResultCard({ item }: { item: BlindRevealedCombo }) {
  const t = useTranslations("blindTest");
  const promptParts = item.y_prompt_parts ?? null;
  const pickedEntries: ResultImageEntry[] = item.picked_images.map(
    (image, imageIndex) => ({
      kind: "picked",
      index: imageIndex + 1,
      image,
    }),
  );
  const sampleEntries: ResultImageEntry[] = item.sample_images.map(
    (image, imageIndex) => ({
      kind: "sample",
      index: item.picked_images.length + imageIndex + 1,
      image,
    }),
  );
  const entries = [...pickedEntries, ...sampleEntries];
  const selectionRate = Math.round(item.selection_rate * 100);

  return (
    <Card
      data-testid="blind-test-result-card"
      className="gap-0 overflow-hidden rounded-none p-0"
    >
      <CardHeader className="gap-4 border-b border-border/40 px-4 py-4">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            {t("resultModelLabel")}
          </span>
          <h2 className="text-base font-semibold tracking-tight break-words">
            {item.model_name}
          </h2>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            {t("resultArtistLabel")}
          </span>
          <code className="block w-full whitespace-pre-wrap break-words rounded-none border border-border/50 bg-muted/30 px-3 py-2 font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
            {item.artist_label || "—"}
          </code>
        </div>
        {promptParts && (promptParts.artist || promptParts.common_prompt) ? (
          <dl className="flex min-w-0 flex-col gap-3 border border-border/40 bg-muted/10 p-3">
            {promptParts.artist ? (
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  {t("resultArtistPartLabel")}
                </dt>
                <dd className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
                  {promptParts.artist}
                </dd>
              </div>
            ) : null}
            {promptParts.common_prompt ? (
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  {t("resultCommonPartLabel")}
                </dt>
                <dd className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
                  {promptParts.common_prompt}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4 px-4 py-4">
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("resultStatsSummary", {
            subjects: item.selected_subject_count,
            selected: item.selected_count,
            shown: item.shown_count,
            rate: selectionRate,
          })}
        </p>
        {entries.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {t("resultPickedImagesTitle")}
            </h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {entries.map((entry) => (
                <ResultImage
                  key={`${entry.kind}-${entry.index}`}
                  entry={entry}
                  modelName={item.model_name}
                />
              ))}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function BlindTestResults({
  results,
  groupsCount,
  onRestart,
}: BlindTestResultsProps) {
  const t = useTranslations("blindTest");

  return (
    <section
      data-testid="blind-test-results"
      className="flex w-full flex-col gap-6"
    >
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
        <div className="flex flex-col gap-4">
          {results.map((item) => (
            <ResultCard key={item.combo_id} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}
