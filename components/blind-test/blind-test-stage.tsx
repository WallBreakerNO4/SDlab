"use client";

/* eslint-disable @next/next/no-img-element -- 盲测候选图直接消费接口给出的公开或私有代理 URL，需要严格保持原始比例并完整展示，不经过 next/image 优化。 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Check, Maximize2 } from "lucide-react";

import { BlurhashCanvas } from "@/components/comfyui/blurhash-canvas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  moveGridFocus,
  resolveGridColumnCount,
} from "@/lib/blind-test/grid-navigation";
import {
  buildRetryImageUrl,
  isGroupCompletelyDisplayed,
  type CandidateSlotLoadState,
} from "@/lib/blind-test/resilience";
import {
  serializeStableImageId,
  type BlindCandidateCard,
  type BlindGroup,
  type BlindGroupSubmissionAction,
} from "@/lib/blind-test/types";
import { cn } from "@/lib/utils";

import { BlindTestViewer } from "./blind-test-viewer";

export type BlindTestNetworkError = {
  context: "next_group" | "replace_slot";
};

type BlindTestStageProps = {
  currentGroup: BlindGroup | null;
  exhausted: boolean;
  selectedSlots: number[];
  isDrawing: boolean;
  isRevealing: boolean;
  isEditingPrevious: boolean;
  canRollback: boolean;
  errorMessage: string | null;
  networkError: BlindTestNetworkError | null;
  completedGroupsCount: number;
  slotLoadStates: Record<number, CandidateSlotLoadState>;
  slotRetryBaseOffset: Record<number, number>;
  onToggleSlot: (slotIndex: number) => void;
  onSubmit: (action: BlindGroupSubmissionAction) => void;
  onRollback: () => void;
  onReveal: () => void;
  onExit: () => void;
  onRetryNetwork: () => void;
  onEarlySettle: () => void;
  onImageLoaded: (slotIndex: number, stableKey: string) => void;
  onImageError: (slotIndex: number, stableKey: string) => void;
  onRetrySlotImage: (slotIndex: number, stableKey: string) => void;
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return false;
  }
  return (
    target.closest('input, textarea, select, [contenteditable="true"]') !==
    null
  );
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return false;
  }
  return (
    target.closest(
      'button, a, input, textarea, select, [contenteditable="true"], [role="button"]',
    ) !== null
  );
}

// 任意 dialog 打开期间禁用挑图快捷键是有意为之，防止快捷键透传。
function eventOriginatesFromViewer(event: KeyboardEvent): boolean {
  if (typeof event.composedPath === "function") {
    for (const node of event.composedPath()) {
      if (
        node instanceof Element &&
        (node.getAttribute("data-testid") === "blind-test-fullscreen-viewer" ||
          node.getAttribute("role") === "dialog")
      ) {
        return true;
      }
    }
  }
  return (
    event.target instanceof Element &&
    event.target.closest(
      '[data-testid="blind-test-fullscreen-viewer"], [role="dialog"]',
    ) !== null
  );
}

function CandidateCard({
  candidate,
  displayIndex,
  isSelected,
  interactionBlocked,
  slotState,
  retryBaseOffset,
  allowManualImageRetry,
  onToggle,
  onZoom,
  registerCardRef,
  onImageLoaded,
  onImageError,
  onRetrySlotImage,
}: {
  candidate: BlindCandidateCard;
  displayIndex: number;
  isSelected: boolean;
  interactionBlocked: boolean;
  slotState: CandidateSlotLoadState | undefined;
  retryBaseOffset: number;
  allowManualImageRetry: boolean;
  onToggle: (slotIndex: number) => void;
  onZoom: (slotIndex: number, trigger: HTMLElement | null) => void;
  registerCardRef: (slotIndex: number, element: HTMLButtonElement | null) => void;
  onImageLoaded: (slotIndex: number, stableKey: string) => void;
  onImageError: (slotIndex: number, stableKey: string) => void;
  onRetrySlotImage: (slotIndex: number, stableKey: string) => void;
}) {
  const t = useTranslations("blindTest");
  const { slot_index: slotIndex, image } = candidate;
  const stableKey = serializeStableImageId(candidate.stable_id);
  const status = slotState?.status ?? "loading";
  const retryCount = slotState?.retry_count ?? 0;
  const effectiveRetryAttempt = retryBaseOffset + retryCount;
  const imageSrc = buildRetryImageUrl(image.display_url, effectiveRetryAttempt);
  const isLoaded = status === "loaded";
  const isImageRendered = status !== "replacing" && status !== "failed";
  const imageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const element = imageRef.current;
    if (element && element.complete && element.naturalWidth > 0) {
      onImageLoaded(slotIndex, stableKey);
    }
  }, [imageSrc, status, slotIndex, stableKey, onImageLoaded]);

  const statusText =
    status === "loading"
      ? t("imageLoadingLabel")
      : status === "retrying"
        ? t("imageRetryingLabel")
        : status === "replacing"
          ? t("imageReplacingLabel")
          : status === "failed"
            ? t("imageFailedLabel")
            : null;

  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-col">
      <button
        ref={(element) => registerCardRef(slotIndex, element)}
        type="button"
        data-testid={`blind-test-card-${slotIndex}`}
        data-blind-test-slot={slotIndex}
        data-image-status={status}
        aria-pressed={isSelected}
        aria-label={
          isSelected
            ? t("candidateSelectedAria", { index: displayIndex })
            : t("candidateSelectAria", { index: displayIndex })
        }
        disabled={interactionBlocked || !isLoaded}
        onClick={() => onToggle(slotIndex)}
        className={cn(
          "group relative flex h-full min-h-0 w-full min-w-0 flex-1 items-center justify-center overflow-hidden rounded-none border-2 bg-card p-0 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-70",
          isSelected
            ? "border-primary ring-2 ring-primary"
            : "border-border/60 hover:border-primary/50",
        )}
      >
        <div className="relative flex h-full min-h-0 w-full min-w-0 items-center justify-center bg-muted/30">
          {image.blurhash && !isLoaded ? (
            <BlurhashCanvas
              blurhash={image.blurhash}
              width={32}
              height={32}
              className="absolute inset-0 h-full w-full opacity-60"
            />
          ) : null}
          {isImageRendered ? (
            <img
              key={`${stableKey}-${effectiveRetryAttempt}`}
              ref={imageRef}
              src={imageSrc}
              alt={t("candidateImageAlt", { index: displayIndex })}
              loading="eager"
              draggable={false}
              onLoad={() => onImageLoaded(slotIndex, stableKey)}
              onError={() => onImageError(slotIndex, stableKey)}
              className="relative z-10 h-full w-full object-contain"
            />
          ) : null}
          {statusText ? (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                "pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-3 text-center",
                status !== "loading" && "bg-background/80",
              )}
            >
              <span
                data-testid={`blind-test-card-status-${slotIndex}`}
                className="border border-border/60 bg-background/90 px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground"
              >
                {statusText}
              </span>
            </div>
          ) : null}
        </div>
        {isSelected ? (
          <Badge
            data-testid={`blind-test-card-badge-${slotIndex}`}
            className="absolute top-2 right-2 z-30 inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider"
          >
            <Check className="size-3" aria-hidden="true" />
            {t("candidateBadgeSelected")}
          </Badge>
        ) : null}
      </button>
      <button
        type="button"
        data-testid={`blind-test-zoom-btn-${slotIndex}`}
        aria-label={t("candidateZoomAria", { index: displayIndex })}
        disabled={interactionBlocked || !isLoaded}
        onClick={(event) => {
          event.stopPropagation();
          onZoom(slotIndex, event.currentTarget);
        }}
        className="absolute right-1.5 bottom-1.5 z-20 inline-flex size-11 min-h-11 min-w-11 items-center justify-center rounded-none border border-border/60 bg-background/85 text-foreground backdrop-blur transition-colors duration-150 motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
      >
        <Maximize2 className="size-4" aria-hidden="true" />
      </button>
      {status === "failed" && allowManualImageRetry ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2 min-h-11 md:min-h-9"
          data-testid={`blind-test-card-retry-${slotIndex}`}
          disabled={interactionBlocked}
          onClick={() => onRetrySlotImage(slotIndex, stableKey)}
        >
          {t("imageRetryButton")}
        </Button>
      ) : null}
    </div>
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
  networkError,
  completedGroupsCount,
  slotLoadStates,
  slotRetryBaseOffset,
  onToggleSlot,
  onSubmit,
  onRollback,
  onReveal,
  onExit,
  onRetryNetwork,
  onEarlySettle,
  onImageLoaded,
  onImageError,
  onRetrySlotImage,
}: BlindTestStageProps) {
  const t = useTranslations("blindTest");
  const [viewerSlotIndex, setViewerSlotIndex] = useState<number | null>(null);
  const cardRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const viewerReturnFocusRef = useRef<HTMLElement | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const candidates = useMemo(() => {
    if (!currentGroup) return [];
    return [...currentGroup.candidates].sort(
      (a, b) => a.slot_index - b.slot_index,
    );
  }, [currentGroup]);
  const groupIndex = currentGroup?.group_index ?? -1;
  const selectedSet = useMemo(() => new Set(selectedSlots), [selectedSlots]);

  const registerCardRef = useCallback(
    (slotIndex: number, element: HTMLButtonElement | null) => {
      if (element) {
        cardRefs.current.set(slotIndex, element);
      } else {
        cardRefs.current.delete(slotIndex);
      }
    },
    [],
  );

  const openViewer = useCallback(
    (slotIndex: number, trigger: HTMLElement | null = null) => {
      if (isDrawing || isRevealing) return;
      if (slotLoadStates[slotIndex]?.status !== "loaded") return;
      viewerReturnFocusRef.current =
        trigger ?? cardRefs.current.get(slotIndex) ?? null;
      setViewerSlotIndex(slotIndex);
    },
    [isDrawing, isRevealing, slotLoadStates],
  );

  const handleViewerOpenChange = useCallback((open: boolean) => {
    if (!open) setViewerSlotIndex(null);
  }, []);

  const restoreViewerFocus = useCallback((event: Event) => {
    event.preventDefault();
    const target = viewerReturnFocusRef.current;
    if (target && target.isConnected) {
      target.focus();
      return;
    }
    const firstCard = cardRefs.current.values().next().value;
    if (firstCard && firstCard.isConnected) {
      firstCard.focus();
    }
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (viewerSlotIndex !== null || eventOriginatesFromViewer(event)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      if (isDrawing || isRevealing) return;

      const key = event.key;

      if (exhausted) {
        if (key === "b" || key === "B") {
          if (canRollback) {
            event.preventDefault();
            onRollback();
          }
          return;
        }
        if (key === "r" || key === "R") {
          event.preventDefault();
          onReveal();
          return;
        }
        if (key === "Escape") {
          event.preventDefault();
          onExit();
          return;
        }
        return;
      }

      if (candidates.length === 0) return;

      const gridElement = gridRef.current;
      const columns = gridElement
        ? resolveGridColumnCount(
            getComputedStyle(gridElement).gridTemplateColumns,
          )
        : 2;
      const activeElement =
        document.activeElement instanceof HTMLElement
          ? document.activeElement.closest<HTMLElement>(
              "[data-blind-test-slot]",
            )
          : null;
      const activeSlotRaw = activeElement?.dataset.blindTestSlot;
      const activeSlot =
        activeSlotRaw !== undefined && activeSlotRaw !== ""
          ? Number(activeSlotRaw)
          : null;
      const activeIndex =
        activeSlot === null
          ? -1
          : candidates.findIndex(
              (candidate) => candidate.slot_index === activeSlot,
            );

      if (key.startsWith("Arrow")) {
        const nextIndex = moveGridFocus(
          activeIndex >= 0 ? activeIndex : null,
          key,
          columns,
          candidates.length,
        );
        if (nextIndex !== null) {
          event.preventDefault();
          const target = candidates[nextIndex];
          if (target) {
            cardRefs.current.get(target.slot_index)?.focus();
          }
        }
        return;
      }

      if (key.length === 1 && key >= "1" && key <= "4") {
        const slotIndex = Number(key) - 1;
        const target = candidates.find(
          (candidate) => candidate.slot_index === slotIndex,
        );
        if (target) {
          event.preventDefault();
          onToggleSlot(target.slot_index);
          cardRefs.current.get(target.slot_index)?.focus();
        }
        return;
      }

      if (key === "z" || key === "Z") {
        const target =
          activeIndex >= 0 ? candidates[activeIndex] : candidates[0];
        if (target) {
          event.preventDefault();
          openViewer(
            target.slot_index,
            cardRefs.current.get(target.slot_index) ?? null,
          );
        }
        return;
      }

      if (key === "Enter") {
        const onInteractive = isInteractiveTarget(event.target);
        if (event.shiftKey || !onInteractive) {
          event.preventDefault();
          onSubmit("selected");
        }
        return;
      }

      if (key === "d" || key === "D") {
        event.preventDefault();
        onSubmit("dislike_all");
        return;
      }
      if (key === "s" || key === "S") {
        event.preventDefault();
        onSubmit("skip");
        return;
      }
      if (key === "b" || key === "B") {
        if (canRollback) {
          event.preventDefault();
          onRollback();
        }
        return;
      }
      if (key === "r" || key === "R") {
        event.preventDefault();
        onReveal();
        return;
      }
      if (key === "Escape") {
        event.preventDefault();
        onExit();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    viewerSlotIndex,
    exhausted,
    candidates,
    isDrawing,
    isRevealing,
    canRollback,
    onToggleSlot,
    onSubmit,
    onRollback,
    onReveal,
    onExit,
    openViewer,
  ]);

  const exitButton = (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className="min-h-11 min-w-11 shrink-0 gap-1.5 px-3 font-mono text-xs uppercase tracking-wider"
      data-testid="blind-test-exit-btn"
      aria-label={t("exitPickingAria")}
      onClick={onExit}
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t("exitPickingButton")}
    </Button>
  );

  const keyboardHint = (
    <span
      data-testid="blind-test-keyboard-hint"
      className="hidden min-w-0 truncate font-mono text-[10px] text-muted-foreground [@media(min-width:768px)_and_(min-height:501px)]:flex"
    >
      {t("keyboardHint")}
    </span>
  );

  if (exhausted) {
    return (
      <section
        data-testid="blind-test-exhausted"
        data-blind-test-immersive="true"
        className="flex h-full min-h-0 w-full flex-col gap-3"
      >
        <header className="flex shrink-0 flex-col gap-1.5 border-b border-border/40 pb-2 [@media(min-width:640px)_and_(max-height:500px)]:pb-1">
          <div className="flex min-h-11 items-center justify-between gap-2">
            {exitButton}
            <span className="min-w-0 truncate font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {t("title")}
            </span>
          </div>
          {keyboardHint}
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto py-2">
          <Empty className="flex-none border border-border/60 bg-card/60 p-6 md:p-8">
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
                disabled={isRevealing || isDrawing}
                onClick={onReveal}
              >
                {t("viewAnonymousSummaryButton")}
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
        </div>
      </section>
    );
  }

  const networkErrorPanel = networkError ? (
    <div
      role="alert"
      data-testid="blind-test-network-error"
      className="flex w-full shrink-0 flex-col gap-3 border border-destructive/40 bg-destructive/5 p-4 text-left"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold tracking-tight text-foreground">
          {t("networkErrorTitle")}
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t("networkErrorDescription")}
        </p>
        <p
          data-testid="blind-test-network-progress-note"
          className="text-xs leading-relaxed text-foreground"
        >
          {t("networkErrorProgressNote", { count: completedGroupsCount })}
        </p>
      </div>
      {errorMessage ? (
        <p
          role="status"
          data-testid="blind-test-error"
          className="text-xs text-destructive"
        >
          {errorMessage}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          className="min-h-11 px-4 md:min-h-10"
          data-testid="blind-test-network-retry-btn"
          disabled={isDrawing || isRevealing}
          onClick={onRetryNetwork}
        >
          {t("networkRetryButton")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11 px-4 md:min-h-10"
          data-testid="blind-test-early-settle-btn"
          disabled={isDrawing || isRevealing}
          onClick={onEarlySettle}
        >
          {t("earlySettleButton")}
        </Button>
      </div>
    </div>
  ) : null;

  if (!currentGroup) {
    if (networkError) {
      return (
        <section className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col justify-center gap-6">
          {networkErrorPanel}
        </section>
      );
    }
    if (isDrawing) {
      return (
        <section
          data-testid="blind-test-loading"
          className="mx-auto flex w-full max-w-3xl flex-col gap-6"
        >
          <p
            role="status"
            className="border border-border/60 bg-card/60 p-8 text-center text-sm text-muted-foreground"
          >
            {t("submittingButton")}
          </p>
        </section>
      );
    }
    return null;
  }

  const groupNumber = currentGroup.group_index + 1;
  const disabled = isDrawing || isRevealing;
  const groupReady = isGroupCompletelyDisplayed(currentGroup, slotLoadStates);
  const submitDisabled = disabled || !groupReady;

  return (
    <section
      data-testid="blind-test-stage"
      data-blind-test-immersive="true"
      className="flex h-full min-h-0 w-full flex-col gap-2 [@media(min-width:640px)_and_(max-height:500px)]:gap-1"
    >
      {networkErrorPanel}
      <header className="flex shrink-0 flex-col gap-1.5 border-b border-border/40 pb-2 [@media(min-width:640px)_and_(max-height:500px)]:pb-1">
        <div className="flex min-h-11 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {exitButton}
            <h1 className="truncate text-base font-bold tracking-tight md:text-2xl">
              {t("groupProgress", { current: groupNumber })}
            </h1>
            <span className="hidden truncate font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground lg:inline">
              {t("selectionHint")}
            </span>
          </div>
          <span
            data-testid="blind-test-selected-count"
            className="shrink-0 border border-border/50 bg-muted/20 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-foreground"
          >
            {t("selectedCount", { count: selectedSlots.length })}
          </span>
        </div>
        {keyboardHint}
      </header>

      {isEditingPrevious ? (
        <div
          role="status"
          data-testid="blind-test-rollback-banner"
          className="shrink-0 border border-primary/40 bg-primary/5 px-3 py-2 text-xs leading-relaxed text-foreground md:px-4 md:py-3 md:text-sm"
        >
          {t("rollbackBanner")}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          ref={gridRef}
          className="grid h-full min-h-0 grid-cols-2 grid-rows-2 gap-2 sm:gap-3 [@media(min-width:640px)_and_(max-height:500px)]:grid-cols-4 [@media(min-width:640px)_and_(max-height:500px)]:grid-rows-1 xl:grid-cols-4 xl:grid-rows-1"
        >
          {candidates.map((candidate) => {
            const stableKey = serializeStableImageId(candidate.stable_id);
            return (
              <CandidateCard
                key={`${currentGroup.group_index}-${candidate.slot_index}-${stableKey}`}
                candidate={candidate}
                displayIndex={candidate.slot_index + 1}
                isSelected={selectedSet.has(candidate.slot_index)}
                interactionBlocked={disabled}
                slotState={slotLoadStates[candidate.slot_index]}
                retryBaseOffset={
                  slotRetryBaseOffset[candidate.slot_index] ?? 0
                }
                allowManualImageRetry={isEditingPrevious}
                onToggle={onToggleSlot}
                onZoom={openViewer}
                registerCardRef={registerCardRef}
                onImageLoaded={onImageLoaded}
                onImageError={onImageError}
                onRetrySlotImage={onRetrySlotImage}
              />
            );
          })}
        </div>
      </div>

      {errorMessage ? (
        <p
          role="alert"
          data-testid="blind-test-error"
          className="shrink-0 text-xs text-destructive"
        >
          {errorMessage}
        </p>
      ) : null}

      <div className="flex shrink-0 flex-col gap-2 border-t border-border/50 bg-background/95 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between [@media(min-width:640px)_and_(max-height:500px)]:pt-1">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Button
            type="button"
            size="lg"
            className="col-span-2 min-h-11 px-4 sm:col-auto sm:px-5"
            data-testid="blind-test-submit-btn"
            disabled={submitDisabled}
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
            className="min-h-11 px-3 sm:px-5"
            data-testid="blind-test-dislike-all-btn"
            disabled={submitDisabled}
            onClick={() => onSubmit("dislike_all")}
          >
            {t("dislikeAllButton")}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11 px-3 sm:px-5"
            data-testid="blind-test-skip-btn"
            disabled={submitDisabled}
            onClick={() => onSubmit("skip")}
          >
            {t("skipGroupButton")}
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11 px-3 sm:px-5"
            data-testid="blind-test-rollback-btn"
            disabled={!canRollback || disabled}
            onClick={onRollback}
          >
            {t("rollbackButton")}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11 px-3 sm:px-5"
            data-testid="blind-test-reveal-btn"
            disabled={isRevealing || isDrawing}
            onClick={onReveal}
          >
            {t("viewResultsEarlyButton")}
          </Button>
        </div>
      </div>

      <BlindTestViewer
        open={viewerSlotIndex !== null}
        onOpenChange={handleViewerOpenChange}
        groupIndex={groupIndex}
        candidates={candidates}
        activeSlotIndex={viewerSlotIndex}
        selectedSlots={selectedSlots}
        disabled={disabled}
        onActiveSlotChange={setViewerSlotIndex}
        onToggleSlot={onToggleSlot}
        onCloseAutoFocus={restoreViewerFocus}
      />
    </section>
  );
}
