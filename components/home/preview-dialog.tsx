"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

type PreviewDialogProps = {
  images: string[];
  index: number;
  modelName?: string;
  onIndexChange?: (nextIndex: number) => void;
  triggerEl?: HTMLElement | null;
  onOpenChange: (open: boolean) => void;
};

type PreviewView = {
  images: string[];
  index: number;
  modelName?: string;
};

export function PreviewDialog({
  images,
  index,
  modelName,
  onIndexChange,
  triggerEl,
  onOpenChange,
}: PreviewDialogProps) {
  const t = useTranslations("modelCard");
  const open = images.length > 0;
  const triggerRef = useRef<HTMLElement | null>(null);
  // 关闭时父级会清空预览状态，保留最后一份视图供关闭过渡期间继续渲染。
  const [tracked, setTracked] = useState<{
    input: PreviewView;
    last: PreviewView;
  }>({
    input: { images, index, modelName },
    last: { images: [], index: 0 },
  });

  useEffect(() => {
    if (triggerEl) {
      triggerRef.current = triggerEl;
    }
  }, [triggerEl]);

  if (
    images !== tracked.input.images ||
    index !== tracked.input.index ||
    modelName !== tracked.input.modelName
  ) {
    const nextInput = { images, index, modelName };
    setTracked({
      input: nextInput,
      last: images.length > 0 ? nextInput : tracked.last,
    });
  }

  const view = open ? { images, index, modelName } : tracked.last;
  const count = view.images.length;
  const safeIndex = count > 0 ? Math.min(Math.max(view.index, 0), count - 1) : 0;
  const currentImage = view.images[safeIndex] ?? null;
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="homepage-preview-dialog"
        showCloseButton={false}
        onCloseAutoFocus={(e) => {
          const trigger = triggerRef.current;
          if (trigger && trigger.isConnected) {
            e.preventDefault();
            trigger.focus();
          }
        }}
        className="flex w-[calc(100vw-1rem)] max-w-[min(96vw,75rem)] max-h-[calc(100dvh-1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col items-center justify-center gap-2 overflow-hidden border border-border/40 bg-background/95 p-2 backdrop-blur-md sm:p-4 data-open:zoom-in-100 data-closed:zoom-out-100"
      >
        <DialogTitle className="sr-only">{dialogTitle}</DialogTitle>

        <div className="flex w-full shrink-0 items-center justify-between gap-2">
          <span
            data-testid="homepage-preview-indicator"
            className="font-mono text-xs text-muted-foreground"
          >
            {count > 0 ? `${safeIndex + 1} / ${count}` : ""}
          </span>

          <div className="flex items-center gap-1">
            {canNavigate ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  data-testid="homepage-preview-prev"
                  aria-label={t("scrollLeft")}
                  className="size-11 shrink-0"
                  onClick={() => goTo(safeIndex - 1)}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  data-testid="homepage-preview-next"
                  aria-label={t("scrollRight")}
                  className="size-11 shrink-0"
                  onClick={() => goTo(safeIndex + 1)}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="icon"
              data-testid="homepage-preview-close"
              aria-label={t("closePreview")}
              className="size-11 shrink-0"
              onClick={() => onOpenChange(false)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
          {currentImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={currentImage}
              src={currentImage}
              alt={dialogTitle}
              className="h-auto max-h-[calc(100dvh-6rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-auto max-w-full rounded-sm object-contain"
              onClick={() => onOpenChange(false)}
            />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
