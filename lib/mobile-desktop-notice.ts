import { MOBILE_VIEWPORT_MEDIA_QUERY } from "./mobile-viewport";

export const MOBILE_DESKTOP_NOTICE_STORAGE_KEY =
  "sd-style-lab:mobile-desktop-notice-shown:v1";

export const MOBILE_DESKTOP_NOTICE_MEDIA_QUERY = MOBILE_VIEWPORT_MEDIA_QUERY;

export const MOBILE_DESKTOP_NOTICE_TOAST_ID = "mobile-desktop-notice";

export const MOBILE_DESKTOP_NOTICE_TOAST_DURATION_MS = 5000;

export type MobileDesktopNoticeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function shouldShowMobileDesktopNotice(
  storage: MobileDesktopNoticeStorage | null | undefined,
  isMobileViewport: boolean,
): boolean {
  if (!isMobileViewport) return false;
  if (!storage) return true;

  try {
    return storage.getItem(MOBILE_DESKTOP_NOTICE_STORAGE_KEY) === null;
  } catch {
    return true;
  }
}

export function markMobileDesktopNoticeShown(
  storage: MobileDesktopNoticeStorage | null | undefined,
): void {
  if (!storage) return;

  try {
    storage.setItem(MOBILE_DESKTOP_NOTICE_STORAGE_KEY, "1");
  } catch {
    // 无痕模式或存储被禁用时仅放弃去重标记，不阻断提示展示。
  }
}
