"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { useAuth } from "./auth-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type AuthLoginDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type ViewportStyle = {
  top: number;
  left: number;
  maxHeight: number;
  maxWidth: number;
};

export function AuthLoginDialog({ open, onOpenChange }: AuthLoginDialogProps) {
  const t = useTranslations("auth");
  const tHeader = useTranslations("header");
  const {
    signInWithGitHub,
    signInWithGoogle,
    signInWithMicrosoft,
    authError,
    clearAuthError,
  } = useAuth();
  const [signingIn, setSigningIn] = useState<
    "github" | "google" | "microsoft" | null
  >(null);
  const [viewportStyle, setViewportStyle] = useState<ViewportStyle | null>(
    null,
  );

  useEffect(() => {
    if (!open) {
      queueMicrotask(() => setViewportStyle(null));
      return;
    }

    const vv = window.visualViewport;
    if (!vv) {
      queueMicrotask(() => setViewportStyle(null));
      return;
    }

    let cancelled = false;
    const update = () => {
      if (cancelled) {
        return;
      }
      setViewportStyle({
        top: Math.round(vv.offsetTop + vv.height / 2),
        left: Math.round(vv.offsetLeft + vv.width / 2),
        maxHeight: Math.max(120, Math.floor(vv.height - 16)),
        maxWidth: Math.max(240, Math.floor(vv.width - 16)),
      });
    };
    const scheduleUpdate = () => queueMicrotask(update);

    scheduleUpdate();
    vv.addEventListener("resize", scheduleUpdate);
    vv.addEventListener("scroll", scheduleUpdate);
    window.addEventListener("resize", scheduleUpdate);
    return () => {
      cancelled = true;
      vv.removeEventListener("resize", scheduleUpdate);
      vv.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, [open]);

  const handleGitHub = useCallback(async () => {
    setSigningIn("github");
    try {
      await signInWithGitHub();
    } finally {
      setSigningIn(null);
    }
  }, [signInWithGitHub]);

  const handleMicrosoft = useCallback(async () => {
    setSigningIn("microsoft");
    try {
      await signInWithMicrosoft();
    } finally {
      setSigningIn(null);
    }
  }, [signInWithMicrosoft]);

  const handleGoogle = useCallback(async () => {
    setSigningIn("google");
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(null);
    }
  }, [signInWithGoogle]);

  const handleFocusScroll = useCallback(
    (event: React.FocusEvent<HTMLButtonElement>) => {
      event.currentTarget.scrollIntoView({ block: "nearest" });
    },
    [],
  );

  // 内联 maxWidth 会覆盖 sm:max-w-md，用固定宽度上限保住桌面端弹窗尺寸
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="auth-login-dialog"
        closeLabel={tHeader("close")}
        className="max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain sm:w-[28rem]"
        style={open && viewportStyle ? viewportStyle : undefined}
      >
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {authError ? (
          <div
            data-testid="auth-login-error"
            role="alert"
            className="border-destructive/40 bg-destructive/10 text-destructive flex items-center justify-between gap-2 rounded-sm border px-3 py-2 text-xs"
          >
            <span className="min-w-0 break-words">{authError}</span>
            <button
              type="button"
              aria-label={t("dismissError")}
              onClick={clearAuthError}
              className="focus-visible:ring-ring inline-flex min-h-11 min-w-11 size-11 -mr-2 -my-2 shrink-0 items-center justify-center rounded-sm hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2"
            >
              <HugeiconsIcon
                icon={Cancel01Icon}
                strokeWidth={2}
                className="size-3.5"
              />
            </button>
          </div>
        ) : null}

        <div className="flex flex-col gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full gap-2 whitespace-normal text-center"
            disabled={signingIn !== null}
            onClick={() => void handleGitHub()}
            onFocus={handleFocusScroll}
          >
            <svg
              className="size-4 shrink-0"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
            </svg>
            {signingIn === "github" ? t("redirecting") : t("github")}
          </Button>

          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full gap-2 whitespace-normal text-center"
            disabled={signingIn !== null}
            onClick={() => void handleGoogle()}
            onFocus={handleFocusScroll}
          >
            <svg
              className="size-4 shrink-0"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            {signingIn === "google" ? t("redirecting") : t("google")}
          </Button>

          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full gap-2 whitespace-normal text-center"
            disabled={signingIn !== null}
            onClick={() => void handleMicrosoft()}
            onFocus={handleFocusScroll}
          >
            <svg
              className="size-4 shrink-0"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M11.4 24H0V12.6h11.4V24zM24 24H12.6V12.6H24V24zM11.4 11.4H0V0h11.4v11.4zM24 11.4H12.6V0H24v11.4z" />
            </svg>
            {signingIn === "microsoft" ? t("redirecting") : t("microsoft")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
