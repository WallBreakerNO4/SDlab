import { useLocale, useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import { HuggingFace, Civitai, ComfyUI } from "@lobehub/icons";
import type { User } from "@supabase/supabase-js";
import {
  ArrowLeft01Icon,
  FileIcon,
  InformationCircleIcon,
  LinkSquare02Icon,
} from "@hugeicons/core-free-icons";
import { useState, useSyncExternalStore } from "react";

import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { EvaluationStatus } from "@/lib/comfyui-types";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { ModelDetailResponse } from "./model-detail-types";
import { ModelDescriptionMarkdown } from "./model-description-markdown";

type ModelDetailHeaderProps = {
  detailData: ModelDetailResponse;
  guideHref: string | null;
  user: User | null;
  onRequireLogin: () => void;
  evaluationStatus?: EvaluationStatus;
};

const ACTION_LINK_CLASS =
  "hover:bg-primary/10 hover:text-primary text-muted-foreground focus-visible:ring-ring inline-flex min-h-[44px] items-center gap-1 rounded-md border border-border/40 bg-background/50 px-2 py-1 font-medium transition-colors backdrop-blur-sm focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none sm:min-h-8";
const SHEET_ACTION_LINK_CLASS =
  "hover:bg-primary/10 hover:text-primary text-muted-foreground focus-visible:ring-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-border/40 bg-background/50 px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none";

const MOBILE_VIEWPORT_QUERY = "(max-width: 767px)";

function subscribeMobileViewport(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const mediaQuery = window.matchMedia(MOBILE_VIEWPORT_QUERY);
  mediaQuery.addEventListener("change", onStoreChange);
  return () => mediaQuery.removeEventListener("change", onStoreChange);
}

function getMobileViewportSnapshot() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia(MOBILE_VIEWPORT_QUERY).matches
  );
}

function getMobileViewportServerSnapshot() {
  return false;
}

function useIsMobileViewport() {
  return useSyncExternalStore(
    subscribeMobileViewport,
    getMobileViewportSnapshot,
    getMobileViewportServerSnapshot,
  );
}

export function ModelDetailHeader({
  detailData,
  guideHref,
  user,
  onRequireLogin,
  evaluationStatus = "complete",
}: ModelDetailHeaderProps) {
  const t = useTranslations("modelDetail");
  const locale = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const [infoSheetOpen, setInfoSheetOpen] = useState(false);
  const modelName = detailData.run.model?.name || detailData.run.run_dir;
  const modelDesc =
    detailData.run.model?.description?.[locale as "zh" | "en"] ??
    detailData.run.model?.description?.zh ??
    detailData.run.model?.description?.en;
  const links = detailData.run.model?.links;
  const workflow = detailData.run.workflow;
  const isInProgress = evaluationStatus === "in_progress";
  const statusLabel = isInProgress
    ? t("statusInProgress")
    : t("statusComplete");

  const renderActionLinks = (linkClassName: string) => (
    <>
      {links?.homepage ? (
        <a
          href={links.homepage}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="model-detail-homepage-link"
          className={linkClassName}
        >
          <HugeiconsIcon
            icon={LinkSquare02Icon}
            className="size-3 shrink-0"
            strokeWidth={2}
          />
          {t("homepage")}
        </a>
      ) : null}
      {links?.huggingface ? (
        <a
          href={links.huggingface}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="model-detail-huggingface-link"
          className={linkClassName}
        >
          <HuggingFace.Color className="size-3 shrink-0" />
          {t("huggingface")}
        </a>
      ) : null}
      {links?.civitai ? (
        <a
          href={links.civitai}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="model-detail-civitai-link"
          className={linkClassName}
        >
          <Civitai.Color className="size-3 shrink-0" />
          {t("civitai")}
        </a>
      ) : null}
      {guideHref ? (
        <a
          href={guideHref}
          data-testid="model-detail-guide-link"
          className={linkClassName}
        >
          <HugeiconsIcon
            icon={LinkSquare02Icon}
            className="size-3 shrink-0"
            strokeWidth={2}
          />
          {t("guide")}
        </a>
      ) : null}
      {workflow?.download_url ? (
        user ? (
          <a
            href={workflow.download_url}
            download
            data-testid="model-detail-workflow-action"
            className={linkClassName}
          >
            <ComfyUI.Color className="size-3 shrink-0" />
            {t("downloadWorkflow")}
          </a>
        ) : (
          <button
            type="button"
            onClick={onRequireLogin}
            data-testid="model-detail-workflow-action"
            className={linkClassName}
          >
            <ComfyUI.Color className="size-3 shrink-0" />
            {t("downloadWorkflow")}
          </button>
        )
      ) : null}
    </>
  );

  if (isMobileViewport) {
    return (
      <>
        <div
          data-testid="model-detail-header"
          className="animate-fade-in-up flex h-10 min-w-0 max-w-full shrink-0 items-center gap-1.5 border-b border-border/50 bg-background/95 px-2 py-1"
        >
          <Link
            href="/"
            data-testid="model-detail-back-link"
            aria-label={t("backHome")}
            title={t("backHome")}
            className="text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:ring-ring inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none"
          >
            <HugeiconsIcon
              icon={ArrowLeft01Icon}
              className="size-4"
              strokeWidth={2}
              aria-hidden="true"
            />
          </Link>
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight">
            {modelName}
          </h1>
          <span
            data-testid="model-detail-status-badge"
            data-status={evaluationStatus}
            className={cn(
              "inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none",
              isInProgress
                ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "border-border/50 bg-muted/40 text-muted-foreground",
            )}
          >
            {statusLabel}
          </span>
          <button
            type="button"
            data-testid="model-detail-info-trigger"
            aria-label={t("infoButton")}
            title={t("openModelInfo")}
            aria-expanded={infoSheetOpen}
            onClick={() => setInfoSheetOpen(true)}
            className="border-border/50 bg-background text-foreground hover:bg-muted/50 focus-visible:ring-ring inline-flex h-9 shrink-0 items-center gap-1 rounded-sm border px-2 text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none"
          >
            <HugeiconsIcon
              icon={InformationCircleIcon}
              className="size-3.5 shrink-0"
              strokeWidth={2}
              aria-hidden="true"
            />
            <span>{t("infoButton")}</span>
          </button>
        </div>

        <Sheet open={infoSheetOpen} onOpenChange={setInfoSheetOpen}>
          <SheetContent
            side="bottom"
            data-testid="model-detail-info-sheet"
            closeLabel={t("closeInfo")}
            className="max-h-[88dvh] gap-0 p-0 pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <SheetHeader className="min-w-0 gap-1.5 border-b border-border/50 px-4 pt-4 pr-12 pb-3 text-left">
              <SheetTitle className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-semibold">
                <span className="min-w-0 break-words whitespace-normal [overflow-wrap:anywhere]">
                  {modelName}
                </span>
                <span
                  data-testid="model-detail-info-sheet-status"
                  data-status={evaluationStatus}
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-medium",
                    isInProgress
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      : "border-border/50 bg-muted/40 text-muted-foreground",
                  )}
                >
                  {statusLabel}
                </span>
              </SheetTitle>
              <SheetDescription className="flex min-w-0 items-center gap-1 font-mono text-[11px] break-all">
                <HugeiconsIcon
                  icon={FileIcon}
                  className="size-3.5 shrink-0"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span className="min-w-0">{detailData.run.run_dir}</span>
              </SheetDescription>
            </SheetHeader>

            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-3">
              {isInProgress ? (
                <div
                  role="status"
                  data-testid="model-info-in-progress-message"
                  className="border-primary/25 bg-primary/5 text-foreground/80 rounded-sm border px-2.5 py-1.5 text-xs leading-relaxed"
                >
                  {t("inProgressBanner")}
                </div>
              ) : null}

              {modelDesc ? (
                <ModelDescriptionMarkdown
                  key={`${locale}:${modelDesc}`}
                  expandLabel={t("expandDescription")}
                  collapseLabel={t("collapseDescription")}
                  contentLabel={t("descriptionRegionLabel")}
                >
                  {modelDesc}
                </ModelDescriptionMarkdown>
              ) : null}

              <div className="flex flex-wrap items-center gap-1.5">
                {links?.homepage ? (
                  <a
                    href={links.homepage}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="model-detail-homepage-link"
                    className={SHEET_ACTION_LINK_CLASS}
                  >
                    <HugeiconsIcon
                      icon={LinkSquare02Icon}
                      className="size-3 shrink-0"
                      strokeWidth={2}
                    />
                    {t("homepage")}
                  </a>
                ) : null}
                {links?.huggingface ? (
                  <a
                    href={links.huggingface}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="model-detail-huggingface-link"
                    className={SHEET_ACTION_LINK_CLASS}
                  >
                    <HuggingFace.Color className="size-3 shrink-0" />
                    {t("huggingface")}
                  </a>
                ) : null}
                {links?.civitai ? (
                  <a
                    href={links.civitai}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="model-detail-civitai-link"
                    className={SHEET_ACTION_LINK_CLASS}
                  >
                    <Civitai.Color className="size-3 shrink-0" />
                    {t("civitai")}
                  </a>
                ) : null}
                {guideHref ? (
                  <a
                    href={guideHref}
                    data-testid="model-detail-guide-link"
                    className={SHEET_ACTION_LINK_CLASS}
                  >
                    <HugeiconsIcon
                      icon={LinkSquare02Icon}
                      className="size-3 shrink-0"
                      strokeWidth={2}
                    />
                    {t("guide")}
                  </a>
                ) : null}
                {workflow?.download_url ? (
                  user ? (
                    <a
                      href={workflow.download_url}
                      download
                      data-testid="model-detail-workflow-action"
                      className={SHEET_ACTION_LINK_CLASS}
                    >
                      <ComfyUI.Color className="size-3 shrink-0" />
                      {t("downloadWorkflow")}
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setInfoSheetOpen(false);
                        onRequireLogin();
                      }}
                      data-testid="model-detail-workflow-action"
                      className={SHEET_ACTION_LINK_CLASS}
                    >
                      <ComfyUI.Color className="size-3 shrink-0" />
                      {t("downloadWorkflow")}
                    </button>
                  )
                ) : null}
              </div>
            </div>
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <div
      data-testid="model-detail-header"
      className="animate-fade-in-up flex min-w-0 max-w-full flex-col gap-2 px-1 py-1 sm:gap-3 sm:py-2"
    >
      <div className="flex min-w-0 max-w-full flex-wrap items-end justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:gap-3">
          <h1 className="min-w-0 max-w-full text-base font-semibold tracking-tight break-words sm:text-xl">
            {modelName}
          </h1>
          <span
            data-testid="model-detail-status-badge"
            data-status={evaluationStatus}
            className={cn(
              "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium sm:text-xs",
              isInProgress
                ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "border-border/50 bg-muted/40 text-muted-foreground",
            )}
          >
            {statusLabel}
          </span>
          <div className="text-muted-foreground flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md border border-border/40 bg-muted/30 px-1.5 py-0.5 sm:px-2">
            <HugeiconsIcon
              icon={FileIcon}
              className="size-3.5 shrink-0"
              strokeWidth={2}
            />
            <span
              className="block min-w-0 truncate font-mono text-[11px] sm:text-xs"
              title={detailData.run.run_dir}
            >
              {detailData.run.run_dir}
            </span>
          </div>
        </div>

        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-xs sm:gap-2">
          {renderActionLinks(ACTION_LINK_CLASS)}
        </div>
      </div>

      {modelDesc ? (
        <ModelDescriptionMarkdown
          key={`${locale}:${modelDesc}`}
          expandLabel={t("expandDescription")}
          collapseLabel={t("collapseDescription")}
          contentLabel={t("descriptionRegionLabel")}
        >
          {modelDesc}
        </ModelDescriptionMarkdown>
      ) : null}
    </div>
  );
}
