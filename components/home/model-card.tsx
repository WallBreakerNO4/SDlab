"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { BlurhashCanvas } from "@/components/comfyui/blurhash-canvas";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";

import type { RunAssetSummary, RunSummary } from "@/lib/comfyui-types";
import type { HomepagePreviewItem } from "@/components/home/preview-dialog";

function resolvePreferredImageSource(
  asset: RunAssetSummary | null | undefined,
) {
  if (!asset) return null;

  const display = asset.display;
  if (display?.avif || display?.webp) {
    return {
      avifSrc: display.avif ?? null,
      webpSrc: display.webp ?? null,
      imgSrc: display.webp ?? display.avif ?? null,
    };
  }

  const thumb = asset.thumb;
  if (thumb?.avif || thumb?.webp) {
    return {
      avifSrc: thumb.avif ?? null,
      webpSrc: thumb.webp ?? null,
      imgSrc: thumb.webp ?? thumb.avif ?? null,
    };
  }

  return null;
}

function CardImage({
  src,
  avif,
  webp,
  alt,
  blurhash,
  blurhashWidth,
  blurhashHeight,
  imgClassName,
}: {
  src?: string | null;
  avif?: string | null;
  webp?: string | null;
  alt: string;
  blurhash?: string | null;
  blurhashWidth?: number | null;
  blurhashHeight?: number | null;
  imgClassName?: string;
}) {
  const [isLoaded, setIsLoaded] = useState(false);

  return (
    <>
      {blurhash ? (
        <BlurhashCanvas
          blurhash={blurhash}
          width={blurhashWidth || 32}
          height={blurhashHeight || 32}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-out ${isLoaded ? "opacity-0" : "opacity-100"
            }`}
        />
      ) : null}
      {src ? (
        <picture>
          {avif && <source srcSet={avif} type="image/avif" />}
          {webp && <source srcSet={webp} type="image/webp" />}
          <img
            ref={(node) => {
              if (node?.complete) {
                setIsLoaded(true);
              }
            }}
            src={src}
            alt={alt}
            className={`${imgClassName || ""} ${isLoaded ? "opacity-100" : "opacity-0"
              }`}
            loading="lazy"
            onLoad={() => setIsLoaded(true)}
          />
        </picture>
      ) : null}
    </>
  );
}

function stopActivationKeyPropagation(
  e: ReactKeyboardEvent<HTMLElement>,
) {
  if (e.key === "Enter" || e.key === " ") {
    e.stopPropagation();
  }
}

export function resolveActiveThumbIndex(
  containerLeft: number,
  containerWidth: number,
  scrollLeft: number,
  scrollWidth: number,
  items: Array<{ left: number; width: number }>,
): number {
  if (items.length <= 1) return 0;

  const maxScrollLeft = Math.max(0, scrollWidth - containerWidth);
  if (maxScrollLeft > 1) {
    if (scrollLeft <= 2) return 0;
    if (scrollLeft >= maxScrollLeft - 2) return items.length - 1;
  }

  const viewStart = scrollLeft;
  const viewEnd = scrollLeft + containerWidth;
  const viewCenter = scrollLeft + containerWidth / 2;
  let bestIndex = 0;
  let bestRatio = -1;
  let bestCenterDistance = Number.POSITIVE_INFINITY;

  items.forEach((item, index) => {
    const itemStart = item.left - containerLeft + scrollLeft;
    const itemEnd = itemStart + item.width;
    const visibleWidth = Math.max(
      0,
      Math.min(itemEnd, viewEnd) - Math.max(itemStart, viewStart),
    );
    const ratio = item.width > 0 ? visibleWidth / item.width : 0;
    const itemCenter = itemStart + item.width / 2;
    const centerDistance = Math.abs(itemCenter - viewCenter);

    const isBetterRatio = ratio > bestRatio + 1e-6;
    const isTiedRatio = Math.abs(ratio - bestRatio) <= 1e-6;
    if (
      isBetterRatio ||
      (isTiedRatio && centerDistance < bestCenterDistance)
    ) {
      bestIndex = index;
      bestRatio = ratio;
      bestCenterDistance = centerDistance;
    }
  });

  return bestIndex;
}

function ExpandableDescription({ text }: { text: string }) {
  const t = useTranslations("modelCard");
  const [isExpanded, setIsExpanded] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);
  const textRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;

    const measure = () => {
      // 展开状态已移除 line-clamp，此时测不到截断，保留上次结果供收起后复用。
      if (isExpanded) return;
      setIsTruncated(el.scrollHeight > el.clientHeight + 1);
    };

    measure();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    window.addEventListener("resize", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [text, isExpanded]);

  return (
    <div className="relative">
      <p
        ref={textRef}
        className={`text-sm text-muted-foreground/70 leading-relaxed ${
          isExpanded ? "pb-10" : "line-clamp-2"
        }`}
      >
        {text}
      </p>
      {isTruncated && (
        <div
          data-card-action-zone="true"
          className={`absolute bottom-0 right-0 flex items-center justify-end ${
            isExpanded
              ? ""
              : "w-20 bg-linear-to-r from-transparent via-card/90 to-card"
          }`}
        >
          <button
            type="button"
            data-card-action-zone="true"
            aria-expanded={isExpanded}
            aria-label={isExpanded ? t("collapse") : t("expand")}
            title={isExpanded ? t("collapse") : t("expand")}
            onKeyDown={stopActivationKeyPropagation}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsExpanded((prev) => !prev);
            }}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-none p-1 text-muted-foreground transition-colors hover:text-primary cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {isExpanded ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m18 15-6-6-6 6" />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            )}
          </button>
        </div>
      )}
    </div>
  );
}

function getFullResUrl(
  asset: RunAssetSummary | null | undefined,
): string | null {
  if (!asset) return null;
  return (
    asset.display?.webp ??
    asset.display?.avif ??
    asset.thumb?.webp ??
    asset.thumb?.avif ??
    null
  );
}

type ResolvedThumb = {
  previewUrl: string;
  imgSrc: string;
  avifSrc: string | null;
  webpSrc: string | null;
  blurhash?: string | null;
  blurhashWidth?: number | null;
  blurhashHeight?: number | null;
  width?: number | null;
  height?: number | null;
  aspectRatio: string;
};

function resolveHomepageThumbs(assets: RunAssetSummary[]): ResolvedThumb[] {
  const resolved: ResolvedThumb[] = [];
  for (const asset of assets) {
    const source = resolvePreferredImageSource(asset);
    const previewUrl = getFullResUrl(asset);
    if (!source?.imgSrc || !previewUrl) continue;

    resolved.push({
      previewUrl,
      imgSrc: source.imgSrc,
      avifSrc: source.avifSrc,
      webpSrc: source.webpSrc,
      blurhash: asset.blurhash,
      blurhashWidth: asset.blurhash_width,
      blurhashHeight: asset.blurhash_height,
      width: asset.width,
      height: asset.height,
      aspectRatio:
        asset.width && asset.height
          ? `${asset.width} / ${asset.height}`
          : "2 / 3",
    });
  }
  return resolved;
}

function HorizontalScrollList({
  assets,
  modelName,
  onImageClick,
}: {
  assets: RunAssetSummary[];
  modelName: string;
  onImageClick: (
    items: HomepagePreviewItem[],
    index: number,
    triggerEl: HTMLElement | null,
  ) => void;
}) {
  const t = useTranslations("modelCard");
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    dragged: boolean;
  } | null>(null);
  const programmaticLockRef = useRef<number | null>(null);
  const lockTimerRef = useRef<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const thumbs = useMemo(() => resolveHomepageThumbs(assets), [assets]);
  const previewItems = useMemo<HomepagePreviewItem[]>(
    () =>
      thumbs.map((thumb, idx) => ({
        id: `homepage-card-${idx}`,
        src: thumb.previewUrl,
        blurhash: thumb.blurhash,
        width: thumb.width,
        height: thumb.height,
        alt: t("previewImageLabel", {
          name: modelName,
          index: idx + 1,
          total: thumbs.length,
        }),
      })),
    [modelName, t, thumbs],
  );
  const count = thumbs.length;
  const safeActiveIndex =
    count > 0 ? Math.min(Math.max(activeIndex, 0), count - 1) : 0;

  const getThumbButtons = (el: HTMLDivElement) =>
    Array.from(
      el.querySelectorAll<HTMLButtonElement>(
        '[data-testid="homepage-thumb-preview-btn"]',
      ),
    );

  const computeTargetScrollLeft = (el: HTMLDivElement, index: number) => {
    const buttons = getThumbButtons(el);
    const button = buttons[index];
    if (!button) return el.scrollLeft;

    const maxScrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
    if (index === 0) return 0;
    if (index === buttons.length - 1) return maxScrollLeft;

    const scrollerRect = el.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    const itemCenter =
      buttonRect.left - scrollerRect.left + el.scrollLeft + buttonRect.width / 2;
    const centered = itemCenter - el.clientWidth / 2;
    return Math.min(maxScrollLeft, Math.max(0, centered));
  };

  const releaseProgrammaticLock = () => {
    if (lockTimerRef.current !== null) {
      window.clearTimeout(lockTimerRef.current);
      lockTimerRef.current = null;
    }
    programmaticLockRef.current = null;
  };

  const lockProgrammaticScroll = (index: number) => {
    if (lockTimerRef.current !== null) {
      window.clearTimeout(lockTimerRef.current);
    }
    programmaticLockRef.current = index;
    lockTimerRef.current = window.setTimeout(() => {
      programmaticLockRef.current = null;
      lockTimerRef.current = null;
    }, 350);
  };

  useEffect(() => {
    return () => {
      if (lockTimerRef.current !== null) {
        window.clearTimeout(lockTimerRef.current);
      }
    };
  }, []);

  const goToIndex = (target: number) => {
    if (count === 0) return;
    const wrapped = ((target % count) + count) % count;
    setActiveIndex(wrapped);
    const el = scrollRef.current;
    if (!el) return;

    lockProgrammaticScroll(wrapped);
    el.scrollTo({
      left: computeTargetScrollLeft(el, wrapped),
      behavior: "smooth",
    });
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || count === 0) return;

    const lockedIndex = programmaticLockRef.current;
    if (lockedIndex !== null) {
      const targetLeft = computeTargetScrollLeft(el, lockedIndex);
      if (Math.abs(el.scrollLeft - targetLeft) <= 2) {
        releaseProgrammaticLock();
      } else {
        return;
      }
    }

    const buttons = getThumbButtons(el);
    if (buttons.length === 0) return;

    const containerRect = el.getBoundingClientRect();
    const items = buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return { left: rect.left, width: rect.width };
    });
    const next = resolveActiveThumbIndex(
      containerRect.left,
      el.clientWidth,
      el.scrollLeft,
      el.scrollWidth,
      items,
    );
    setActiveIndex((prev) => (prev === next ? prev : next));
  };

  if (count === 0) return null;

  const showControls = count > 1;

  return (
    <div
      data-testid="homepage-thumbs-section"
      data-card-action-zone="true"
      role="region"
      aria-label={t("thumbsRegionLabel", { name: modelName })}
      className="relative flex min-w-0 flex-col gap-1.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span
          data-testid="homepage-thumbs-indicator"
          className="shrink-0 font-mono text-[10px] tracking-widest text-muted-foreground opacity-100 visible"
        >
          {t("thumbsIndicator", {
            current: safeActiveIndex + 1,
            total: count,
          })}
        </span>

        {showControls ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="homepage-thumbs-prev"
              aria-label={t("scrollLeft")}
              onKeyDown={stopActivationKeyPropagation}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                goToIndex((safeActiveIndex - 1 + count) % count);
              }}
              className="inline-flex size-11 shrink-0 items-center justify-center border border-border/40 bg-background/80 text-foreground transition-colors hover:bg-muted cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            </button>

            <button
              type="button"
              data-testid="homepage-thumbs-next"
              aria-label={t("scrollRight")}
              onKeyDown={stopActivationKeyPropagation}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                goToIndex((safeActiveIndex + 1) % count);
              }}
              className="inline-flex size-11 shrink-0 items-center justify-center border border-border/40 bg-background/80 text-foreground transition-colors hover:bg-muted cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            </button>
          </div>
        ) : null}
      </div>

      {showControls ? (
        <div className="min-w-0 w-full max-w-full overflow-x-auto scrollbar-none">
          <div className="flex w-max min-w-full items-center justify-center gap-1">
            {thumbs.map((_, dotIndex) => (
              <button
                key={dotIndex}
                type="button"
                aria-label={t("goToThumb", { index: dotIndex + 1 })}
                aria-current={
                  dotIndex === safeActiveIndex ? "true" : undefined
                }
                onKeyDown={stopActivationKeyPropagation}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  goToIndex(dotIndex);
                }}
                className="inline-flex h-11 min-w-6 shrink-0 items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  aria-hidden="true"
                  className={`block size-1.5 rounded-full transition-colors ${
                    dotIndex === safeActiveIndex
                      ? "bg-primary"
                      : "bg-muted-foreground/30"
                  }`}
                />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div
        ref={scrollRef}
        data-testid="homepage-thumbs-scroller"
        onScroll={handleScroll}
        className="relative flex gap-2 overflow-x-auto overscroll-x-contain pb-1 pt-1 snap-x snap-mandatory w-full max-w-full [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] scrollbar-none"
      >
        {thumbs.map((thumb, idx) => (
          <button
            key={`${thumb.imgSrc}-${idx}`}
            type="button"
            data-testid="homepage-thumb-preview-btn"
            aria-label={t("previewImageLabel", {
              name: modelName,
              index: idx + 1,
              total: count,
            })}
            title={t("viewLarge")}
            onKeyDown={stopActivationKeyPropagation}
            onPointerDown={(e) => {
              dragRef.current = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                dragged: false,
              };
            }}
            onPointerMove={(e) => {
              const drag = dragRef.current;
              if (!drag || drag.pointerId !== e.pointerId) return;
              if (
                Math.hypot(
                  e.clientX - drag.startX,
                  e.clientY - drag.startY,
                ) > 8
              ) {
                drag.dragged = true;
              }
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const drag = dragRef.current;
              dragRef.current = null;
              if (drag?.dragged) return;
              onImageClick(previewItems, idx, e.currentTarget);
            }}
            className={`group/thumb relative h-32 min-w-22 shrink-0 snap-start overflow-hidden border bg-muted/30 cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              idx === safeActiveIndex
                ? "border-primary/60"
                : "border-border/40"
            }`}
            style={{ aspectRatio: thumb.aspectRatio }}
          >
            <CardImage
              src={thumb.imgSrc}
              avif={thumb.avifSrc}
              webp={thumb.webpSrc}
              alt=""
              blurhash={thumb.blurhash}
              blurhashWidth={thumb.blurhashWidth}
              blurhashHeight={thumb.blurhashHeight}
              imgClassName="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover/thumb:scale-110"
            />
          </button>
        ))}
      </div>
    </div>
  );
}

type ModelCardProps = {
  index: number;
  modelSummary: RunSummary;
  onPreviewImage: (
    items: HomepagePreviewItem[],
    index: number,
    triggerEl: HTMLElement | null,
    modelName: string,
  ) => void;
};

export function ModelCard({
  index,
  modelSummary,
  onPreviewImage,
}: ModelCardProps) {
  const modelName = modelSummary.model?.name || modelSummary.run_dir;
  const locale = useLocale();
  const t = useTranslations("modelCard");
  const description = modelSummary.model?.description;
  const modelDesc =
    description?.[locale as "zh" | "en"] ?? description?.zh ?? description?.en;

  const coverAsset = modelSummary.assets?.cover;
  const coverSource = resolvePreferredImageSource(coverAsset);
  const homepageCards = modelSummary.assets?.homepage_cards || [];

  const coverRatio =
    coverAsset?.width && coverAsset?.height
      ? `${coverAsset.width} / ${coverAsset.height}`
      : "16 / 10";

  return (
    <Link
      href={`/models/${encodeURIComponent(modelSummary.run_dir)}`}
      onClick={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest("[data-card-action-zone]")) {
          e.preventDefault();
        }
      }}
      className="group animate-fade-in-up block outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      style={{
        animationFillMode: "forwards",
        opacity: 0,
        animationDelay: `${index * 80}ms`,
      }}
    >
      <Card className="flex flex-col transition-colors duration-300 hover:ring-1 hover:ring-primary/40 hover:shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:hover:shadow-[0_8px_30px_rgba(255,255,255,0.02)] border-border/40 bg-card/80 [-webkit-backdrop-filter:blur(8px)] backdrop-blur-sm rounded-none overflow-hidden relative p-0 gap-0">
        <div className="absolute top-0 left-0 w-full h-0.5 bg-linear-to-r from-transparent via-primary/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 z-10" />

        <div
          className="relative w-full overflow-hidden bg-muted/40 border-b border-border/40 will-change-transform"
          style={{ aspectRatio: coverRatio }}
        >
          <CardImage
            src={coverSource?.imgSrc}
            avif={coverSource?.avifSrc}
            webp={coverSource?.webpSrc}
            alt={modelName}
            blurhash={coverAsset?.blurhash}
            blurhashWidth={coverAsset?.blurhash_width}
            blurhashHeight={coverAsset?.blurhash_height}
            imgClassName="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
          />

          <div className="absolute inset-0 bg-linear-to-t from-background/80 via-background/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />

          {modelSummary.status === "in_progress" ? (
            <Badge
              variant="outline"
              data-testid="model-status-badge"
              className="absolute left-3 top-3 z-10 rounded-none border-primary/30 bg-background/85 px-2 py-0.5 font-mono text-[10px] tracking-[0.2em] text-primary backdrop-blur-sm"
            >
              {t("inProgress")}
            </Badge>
          ) : null}

          <div className="absolute bottom-4 right-4 translate-x-2 opacity-0 group-hover:translate-x-0 group-hover:opacity-100 transition-[transform,opacity] duration-300 ease-out text-primary">
            <span className="font-bold text-xl leading-none">→</span>
          </div>
        </div>

        <CardContent className="flex flex-1 flex-col justify-between p-4 sm:p-6 gap-4 sm:gap-6">
          <div className="space-y-3">
            <h3 className="text-xl font-bold tracking-tight group-hover:text-primary transition-colors wrap-break-word">
              {modelName}
            </h3>

            <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.2em] text-primary/80">
              {t("enterDetail")}
              <span aria-hidden="true">→</span>
            </span>

            {modelDesc ? <ExpandableDescription text={modelDesc} /> : null}
          </div>

          <div className="space-y-6">
            {homepageCards.length > 0 ? (
              <HorizontalScrollList
                assets={homepageCards}
                modelName={modelName}
                onImageClick={(items, imageIndex, triggerEl) =>
                  onPreviewImage(items, imageIndex, triggerEl, modelName)
                }
              />
            ) : null}
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
