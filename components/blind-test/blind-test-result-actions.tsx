"use client";

import { useTranslations } from "next-intl";
import { GitCompare, Loader2, Star } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import {
  buildBlindResultComparisonHref,
  buildBlindResultModelRowHref,
  resolveCompareActionKind,
  type BlindResultProtectedAction,
} from "@/lib/blind-test/result-actions";
import type { BlindRevealedCombo } from "@/lib/blind-test/types";
import { cn } from "@/lib/utils";

export interface BlindTestResultActionsProps {
  combo: BlindRevealedCombo;
  isAuthenticated: boolean;
  isFavorited: boolean;
  isFavoritesLoading: boolean;
  isPending: boolean;
  isComparing: boolean;
  pendingIntentAction?: BlindResultProtectedAction | null;
  onToggleFavorite: (combo: BlindRevealedCombo) => void | Promise<unknown>;
  onFavoriteAndCompare: (combo: BlindRevealedCombo) => void | Promise<unknown>;
  onRequireLoginForAction: (
    action: BlindResultProtectedAction,
    combo: BlindRevealedCombo,
  ) => void;
}

const actionButtonClassName =
  "min-h-11 gap-1.5 px-2.5 text-xs md:min-h-8";

export function BlindTestResultActions({
  combo,
  isAuthenticated,
  isFavorited,
  isFavoritesLoading,
  isPending,
  isComparing,
  pendingIntentAction = null,
  onToggleFavorite,
  onFavoriteAndCompare,
  onRequireLoginForAction,
}: BlindTestResultActionsProps) {
  const t = useTranslations("blindTest");
  const effectiveFavorited = isAuthenticated && isFavorited;
  const compareActionKind = resolveCompareActionKind(effectiveFavorited);
  const actionsDisabled = isPending || (isAuthenticated && isFavoritesLoading);
  const showsCompareLink =
    isAuthenticated && compareActionKind === "compare" && !isFavoritesLoading;

  return (
    <>
      <Button
        type="button"
        variant={effectiveFavorited ? "secondary" : "outline"}
        size="sm"
        className={actionButtonClassName}
        data-testid="blind-test-result-favorite-btn"
        data-favorited={effectiveFavorited ? "true" : "false"}
        aria-pressed={effectiveFavorited}
        aria-label={
          effectiveFavorited
            ? t("resultFavoriteRemoveAria")
            : t("resultFavoriteAddAria")
        }
        disabled={actionsDisabled}
        onClick={() => {
          if (!isAuthenticated) {
            onRequireLoginForAction("favorite", combo);
            return;
          }
          void onToggleFavorite(combo);
        }}
      >
        <Star
          className={cn("size-3.5", effectiveFavorited && "fill-current")}
          aria-hidden="true"
        />
        <span className="text-xs">
          {effectiveFavorited
            ? t("resultFavorited")
            : t("resultFavoriteAdd")}
        </span>
      </Button>

      {showsCompareLink ? (
        <Button
          asChild
          variant="outline"
          size="sm"
          className={actionButtonClassName}
          data-testid="blind-test-result-compare-btn"
          data-compare-action={compareActionKind}
        >
          <Link
            href={buildBlindResultComparisonHref(combo.style_key)}
            prefetch={false}
          >
            <GitCompare className="size-3.5" aria-hidden="true" />
            <span className="text-xs">{t("resultCompareModels")}</span>
          </Link>
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={actionButtonClassName}
          data-testid="blind-test-result-compare-btn"
          data-compare-action={compareActionKind}
          disabled={actionsDisabled}
          onClick={() => {
            if (!isAuthenticated) {
              onRequireLoginForAction("favorite_and_compare", combo);
              return;
            }
            void onFavoriteAndCompare(combo);
          }}
        >
          {isComparing ? (
            <Loader2
              className="size-3.5 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : (
            <GitCompare className="size-3.5" aria-hidden="true" />
          )}
          <span className="text-xs">
            {isComparing
              ? t("resultFavoriteAndComparePending")
              : t("resultFavoriteAndCompare")}
          </span>
        </Button>
      )}

      {!isAuthenticated && pendingIntentAction ? (
        <Badge
          variant="outline"
          data-testid="blind-test-pending-favorite-badge"
          className="min-h-8 max-w-full whitespace-normal px-2.5 py-1 text-[11px] leading-snug text-muted-foreground"
        >
          {t("resultPendingFavoriteBadge")}
        </Badge>
      ) : null}

      <Button
        asChild
        variant="ghost"
        size="sm"
        className={actionButtonClassName}
        data-testid="blind-test-result-model-row-link"
      >
        <Link
          href={buildBlindResultModelRowHref(combo.run_dir, combo.y_index)}
          prefetch={false}
        >
          {t("resultViewModelRow")}
        </Link>
      </Button>
    </>
  );
}
