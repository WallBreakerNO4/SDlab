"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { useRenderableVariantSource } from "@/components/comfyui/use-renderable-variant-source";
import { FullscreenImageViewer } from "@/components/viewer";
import type { ViewerMediaItem, ViewerTestIds } from "@/components/viewer";
import { Link } from "@/i18n/navigation";
import type {
  ComparisonSlide,
  StyleComparisonAccess,
} from "@/lib/style-comparison";

import { wrapSlideIndex } from "./comparison-matrix-utils";
import { buildFavoriteModelJumpHref } from "./mobile-browse-types";

export interface FavoritesViewerSlideData {
  id: string;
  slide: ComparisonSlide;
  alt: string;
  blurhash: string | null;
  sceneDescription: string | null;
  modelName: string;
  runDir: string;
  yIndex: number | null;
}

export interface FavoritesFullscreenViewerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  slides: readonly FavoritesViewerSlideData[];
  currentIndex: number;
  onSelectIndex: (nextIndex: number) => void;
  currentUserId: string | null;
  access: StyleComparisonAccess | null;
  onRefreshViewAccess: () => Promise<StyleComparisonAccess | null>;
  onCloseAutoFocus?: (event: Event) => void;
  testIds?: ViewerTestIds;
}

const FAVORITES_VIEWER_CAPABILITIES = {
  allowInfoPanel: false,
  canSwitchAxis: false,
} as const;

const FAVORITES_VIEWER_DEFAULT_TEST_IDS: ViewerTestIds = {
  dialog: "favorites-fullscreen-viewer",
};

export function FavoritesFullscreenViewer({
  open,
  onOpenChange,
  title,
  slides,
  currentIndex,
  onSelectIndex,
  currentUserId,
  access,
  onRefreshViewAccess,
  onCloseAutoFocus,
  testIds,
}: FavoritesFullscreenViewerProps) {
  const t = useTranslations("styleFavorites");
  const currentSlide = slides[currentIndex] ?? null;
  const [loadedDisplayId, setLoadedDisplayId] = useState<string | null>(null);

  const privateProof = currentSlide?.slide.item.private_key_proof ?? null;
  const grant = access?.grant ?? null;

  const previewSource = useRenderableVariantSource({
    variants: currentSlide ? (currentSlide.slide.item.thumb ?? null) : null,
    currentUserId,
    grant,
    privateProof,
    onRefreshViewAccess,
  });
  const displaySource = useRenderableVariantSource({
    variants: currentSlide ? (currentSlide.slide.item.display ?? null) : null,
    currentUserId,
    grant,
    privateProof,
    onRefreshViewAccess,
  });

  const displayLoadKey =
    currentSlide && displaySource.src
      ? `${currentSlide.id}|${displaySource.src}`
      : null;
  const isDisplayLoaded =
    displayLoadKey !== null && loadedDisplayId === displayLoadKey;
  const hasDisplaySource = Boolean(displaySource.src);
  const hasPreviewSource = Boolean(previewSource.src);

  let viewerItem: ViewerMediaItem | null = null;
  if (currentSlide) {
    const base = {
      id: currentSlide.id,
      alt: currentSlide.alt,
      blurhash: currentSlide.blurhash,
    };

    if (
      !hasDisplaySource &&
      !hasPreviewSource &&
      (displaySource.loading || previewSource.loading)
    ) {
      viewerItem = {
        ...base,
        state: "loading",
      };
    } else if (
      !hasDisplaySource &&
      !hasPreviewSource &&
      !displaySource.loading &&
      !previewSource.loading
    ) {
      viewerItem = {
        ...base,
        state: "empty",
      };
    } else if (!hasDisplaySource && !displaySource.loading && hasPreviewSource) {
      viewerItem = {
        ...base,
        directSrc: previewSource.src,
      };
    } else {
      viewerItem = {
        ...base,
        previewSrc: previewSource.src,
        displaySrc: displaySource.src,
        showPreviewPlaceholder: hasPreviewSource && !isDisplayLoaded,
        isDisplayLoaded,
        onDisplayLoad: () => {
          if (displayLoadKey) setLoadedDisplayId(displayLoadKey);
        },
      };
    }
  }

  const canNavigate = slides.length > 1;

  const footerExtraSlot = currentSlide ? (
    <div className="flex min-w-0 flex-col gap-1.5 text-xs text-white/80">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="truncate text-sm font-medium text-white">
          {currentSlide.modelName}
        </span>
        {currentSlide.sceneDescription ? (
          <span className="min-w-0 truncate text-white/70">
            {currentSlide.sceneDescription}
          </span>
        ) : null}
      </div>
      {currentSlide.yIndex !== null ? (
        <Link
          href={buildFavoriteModelJumpHref(
            currentSlide.runDir,
            currentSlide.yIndex,
          )}
          className="inline-flex min-h-11 w-fit items-center rounded-full bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {t("viewerOpenModelRow", { line: currentSlide.yIndex + 1 })}
        </Link>
      ) : null}
    </div>
  ) : null;

  return (
    <FullscreenImageViewer
      source="favorites"
      open={open}
      onOpenChange={onOpenChange}
      capabilities={FAVORITES_VIEWER_CAPABILITIES}
      item={viewerItem}
      title={title}
      indicatorText={
        slides.length > 0 ? `${currentIndex + 1} / ${slides.length}` : null
      }
      showNavigationButtons={canNavigate}
      canPrev={canNavigate}
      canNext={canNavigate}
      onPrev={() =>
        onSelectIndex(wrapSlideIndex(currentIndex - 1, slides.length))
      }
      onNext={() =>
        onSelectIndex(wrapSlideIndex(currentIndex + 1, slides.length))
      }
      footerExtraSlot={footerExtraSlot}
      onCloseAutoFocus={onCloseAutoFocus}
      testIds={{
        ...testIds,
        dialog: testIds?.dialog ?? FAVORITES_VIEWER_DEFAULT_TEST_IDS.dialog,
      }}
    />
  );
}
