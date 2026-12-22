"use client";

import { useTranslations } from "next-intl";
import { Check } from "lucide-react";

import { FullscreenImageViewer } from "@/components/viewer";
import type { ViewerMediaItem, ViewerTestIds } from "@/components/viewer";
import type { BlindCandidateCard } from "@/lib/blind-test/types";
import { cn } from "@/lib/utils";

const BLIND_VIEWER_CAPABILITIES = {
  allowInfoPanel: false,
  canSwitchAxis: false,
} as const;

const BLIND_VIEWER_TEST_IDS: ViewerTestIds = {
  dialog: "blind-test-fullscreen-viewer",
};

type BlindTestViewerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupIndex: number;
  candidates: readonly BlindCandidateCard[];
  activeSlotIndex: number | null;
  selectedSlots: readonly number[];
  disabled: boolean;
  onActiveSlotChange: (slotIndex: number) => void;
  onToggleSlot: (slotIndex: number) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

export function BlindTestViewer({
  open,
  onOpenChange,
  groupIndex,
  candidates,
  activeSlotIndex,
  selectedSlots,
  disabled,
  onActiveSlotChange,
  onToggleSlot,
  onCloseAutoFocus,
}: BlindTestViewerProps) {
  const t = useTranslations("blindTest");
  const total = candidates.length;
  const foundIndex =
    activeSlotIndex === null
      ? -1
      : candidates.findIndex(
          (candidate) => candidate.slot_index === activeSlotIndex,
        );
  const activeIndex =
    foundIndex >= 0 ? foundIndex : total > 0 ? 0 : -1;
  const activeCandidate =
    activeIndex >= 0 ? (candidates[activeIndex] ?? null) : null;
  const displayIndex = activeIndex + 1;
  const isCurrentSelected =
    activeCandidate !== null && selectedSlots.includes(activeCandidate.slot_index);
  const canNavigate = total > 1;

  const item: ViewerMediaItem | null = activeCandidate
    ? {
        id: `blind-group-${groupIndex}-slot-${activeCandidate.slot_index}`,
        alt: t("candidateImageAlt", { index: displayIndex }),
        directSrc: activeCandidate.image.display_url,
        blurhash: activeCandidate.image.blurhash,
        width: activeCandidate.image.width,
        height: activeCandidate.image.height,
      }
    : null;

  const footerExtraSlot = activeCandidate ? (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs text-white/80">
      <span
        data-testid="blind-test-viewer-selected-summary"
        aria-live="polite"
        className="font-mono text-white/85"
      >
        {t("viewerSelectedSummary", { count: selectedSlots.length })}
      </span>
      <button
        type="button"
        data-testid="blind-test-viewer-toggle-select-btn"
        data-viewer-chrome="true"
        data-viewer-ignore-gesture="true"
        aria-pressed={isCurrentSelected}
        aria-label={
          isCurrentSelected
            ? t("viewerSelectedButton")
            : t("viewerSelectButton")
        }
        disabled={disabled}
        onClick={() => onToggleSlot(activeCandidate.slot_index)}
        className={cn(
          "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-50",
          isCurrentSelected
            ? "bg-white text-zinc-950 hover:bg-white/90"
            : "bg-white/10 text-white hover:bg-white/20",
        )}
      >
        <Check className="size-4" aria-hidden="true" />
        <span>
          {isCurrentSelected
            ? t("viewerSelectedButton")
            : t("viewerSelectButton")}
        </span>
      </button>
    </div>
  ) : null;

  return (
    <FullscreenImageViewer
      source="blind-test"
      open={open && activeCandidate !== null}
      onOpenChange={onOpenChange}
      capabilities={BLIND_VIEWER_CAPABILITIES}
      item={item}
      title={
        total > 0
          ? t("viewerTitle", { index: displayIndex, total })
          : t("title")
      }
      srDescription={t("viewerSrDescription")}
      indicatorText={total > 0 ? `${displayIndex} / ${total}` : null}
      showNavigationButtons={canNavigate}
      canPrev={canNavigate}
      canNext={canNavigate}
      onPrev={() => {
        if (!canNavigate) return;
        const prevIndex = (activeIndex - 1 + total) % total;
        const prevCandidate = candidates[prevIndex];
        if (prevCandidate) onActiveSlotChange(prevCandidate.slot_index);
      }}
      onNext={() => {
        if (!canNavigate) return;
        const nextIndex = (activeIndex + 1) % total;
        const nextCandidate = candidates[nextIndex];
        if (nextCandidate) onActiveSlotChange(nextCandidate.slot_index);
      }}
      footerExtraSlot={footerExtraSlot}
      onCloseAutoFocus={onCloseAutoFocus}
      testIds={BLIND_VIEWER_TEST_IDS}
    />
  );
}
