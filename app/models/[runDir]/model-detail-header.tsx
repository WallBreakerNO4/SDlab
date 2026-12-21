import { useLocale, useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import { HuggingFace, Civitai, ComfyUI } from "@lobehub/icons";
import type { User } from "@supabase/supabase-js";
import { FileIcon, LinkSquare02Icon } from "@hugeicons/core-free-icons";

import { cn } from "@/lib/utils";
import type { EvaluationStatus } from "@/lib/comfyui-types";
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

export function ModelDetailHeader({
  detailData,
  guideHref,
  user,
  onRequireLogin,
  evaluationStatus = "complete",
}: ModelDetailHeaderProps) {
  const t = useTranslations("modelDetail");
  const locale = useLocale();
  const modelName = detailData.run.model?.name || detailData.run.run_dir;
  const modelDesc =
    detailData.run.model?.description?.[locale as "zh" | "en"] ??
    detailData.run.model?.description?.zh ??
    detailData.run.model?.description?.en;
  const links = detailData.run.model?.links;
  const workflow = detailData.run.workflow;
  const isInProgress = evaluationStatus === "in_progress";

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
            {isInProgress ? t("statusInProgress") : t("statusComplete")}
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
          {links?.homepage ? (
            <a
              href={links.homepage}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="model-detail-homepage-link"
              className={ACTION_LINK_CLASS}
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
              className={ACTION_LINK_CLASS}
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
              className={ACTION_LINK_CLASS}
            >
              <Civitai.Color className="size-3 shrink-0" />
              {t("civitai")}
            </a>
          ) : null}
          {guideHref ? (
            <a
              href={guideHref}
              data-testid="model-detail-guide-link"
              className={ACTION_LINK_CLASS}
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
                className={ACTION_LINK_CLASS}
              >
                <ComfyUI.Color className="size-3 shrink-0" />
                {t("downloadWorkflow")}
              </a>
            ) : (
              <button
                type="button"
                onClick={onRequireLogin}
                data-testid="model-detail-workflow-action"
                className={ACTION_LINK_CLASS}
              >
                <ComfyUI.Color className="size-3 shrink-0" />
                {t("downloadWorkflow")}
              </button>
            )
          ) : null}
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
