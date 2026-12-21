"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import {
  MOBILE_DESKTOP_NOTICE_MEDIA_QUERY,
  MOBILE_DESKTOP_NOTICE_TOAST_DURATION_MS,
  MOBILE_DESKTOP_NOTICE_TOAST_ID,
  markMobileDesktopNoticeShown,
  shouldShowMobileDesktopNotice,
} from "@/lib/mobile-desktop-notice";

function getSessionStorageSafely(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function MobileDesktopNotice() {
  const t = useTranslations("header");

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const isMobileViewport = window.matchMedia(
      MOBILE_DESKTOP_NOTICE_MEDIA_QUERY,
    ).matches;
    if (!isMobileViewport) return;

    const storage = getSessionStorageSafely();
    if (!shouldShowMobileDesktopNotice(storage, isMobileViewport)) return;

    markMobileDesktopNoticeShown(storage);
    // 仅作展示提示，不拦截下方页面（顶部场景条/工具栏）的真实点击与手势。
    toast.info(t("mobileDesktopNotice"), {
      id: MOBILE_DESKTOP_NOTICE_TOAST_ID,
      position: "top-center",
      duration: MOBILE_DESKTOP_NOTICE_TOAST_DURATION_MS,
      style: { pointerEvents: "none" },
    });
  }, [t]);

  return null;
}
