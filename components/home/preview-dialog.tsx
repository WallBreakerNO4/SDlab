"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { FullscreenImageViewer } from "@/components/viewer";
import type { ViewerMediaItem } from "@/components/viewer";

export type HomepagePreviewItem = {
  id: string;
  src: string;
  blurhash?: string | null;
  width?: number | null;
  height?: number | null;
  alt?: string;
};

type PreviewDialogProps = {
  items: HomepagePreviewItem[];
  index: number;
  modelName?: string;
  onIndexChange?: (nextIndex: number) => void;
  triggerEl?: HTMLElement | null;
  onOpenChange: (open: boolean) => void;
};

type PreviewView = {
  items: HomepagePreviewItem[];
  index: number;
  modelName?: string;
};

export function PreviewDialog({
  items,
  index,
  modelName,
  onIndexChange,
  triggerEl,
  onOpenChange,
}: PreviewDialogProps) {
  const t = useTranslations("modelCard");
  const open = items.length > 0;
  const triggerRef = useRef<HTMLElement | null>(null);
  // 关闭时父级会清空预览状态，保留最后一份视图供关闭过渡期间继续渲染。
  const [tracked, setTracked] = useState<{
    input: PreviewView;
    last: PreviewView;
  }>({
    input: { items, index, modelName },
    last: { items: [], index: 0 },
  });

  useEffect(() => {
    if (triggerEl) {
      triggerRef.current = triggerEl;
    }
  }, [triggerEl]);

  if (
    items !== tracked.input.items ||
    index !== tracked.input.index ||
    modelName !== tracked.input.modelName
  ) {
    const nextInput = { items, index, modelName };
    setTracked({
      input: nextInput,
      last: items.length > 0 ? nextInput : tracked.last,
    });
  }

  const view = open ? { items, index, modelName } : tracked.last;
  const count = view.items.length;
  const safeIndex = count > 0 ? Math.min(Math.max(view.index, 0), count - 1) : 0;
  const activeItem = view.items[safeIndex] ?? null;
  const canNavigate = count > 1;

  const goTo = (next: number) => {
    if (!canNavigate) return;
    const wrapped = ((next % count) + count) % count;
    onIndexChange?.(wrapped);
  };

  const dialogTitle = view.modelName
    ? t("previewImageLabel", {
        name: view.modelName,
        index: safeIndex + 1,
        total: count,
      })
    : t("viewLarge");

  const viewerItem: ViewerMediaItem | null = activeItem
    ? {
        id: activeItem.id,
        alt: activeItem.alt ?? dialogTitle,
        directSrc: activeItem.src,
        blurhash: activeItem.blurhash,
        width: activeItem.width,
        height: activeItem.height,
      }
    : null;

  return (
    <FullscreenImageViewer
      source="home"
      open={open}
      onOpenChange={onOpenChange}
      item={viewerItem}
      title={dialogTitle}
      indicatorText={count > 0 ? `${safeIndex + 1} / ${count}` : null}
      showNavigationButtons={canNavigate}
      canPrev={canNavigate}
      canNext={canNavigate}
      onPrev={() => goTo(safeIndex - 1)}
      onNext={() => goTo(safeIndex + 1)}
      testIds={{
        dialog: "homepage-preview-dialog",
        closeButton: "homepage-preview-close",
        prevButton: "homepage-preview-prev",
        nextButton: "homepage-preview-next",
        indicator: "homepage-preview-indicator",
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        const trigger = triggerRef.current;
        if (trigger && trigger.isConnected) {
          trigger.focus({ preventScroll: true });
        }
      }}
    />
  );
}
