import type { NextResponse } from "next/server";

import { isNsfwEnabled } from "@/lib/env/public";

export const VIEWER_SHOW_NSFW_COOKIE = "sdslab_show_nsfw";
export const DEFAULT_SHOW_NSFW = false;

export function parseViewerShowNsfwCookieValue(
  raw: string | null | undefined,
): boolean {
  return raw === "1";
}

function readCookieValue(
  cookieHeader: string | null | undefined,
  name: string,
): string | undefined {
  return cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

export function readViewerShowNsfwFromCookieHeader(
  cookieHeader: string | null | undefined,
): boolean {
  const value = readCookieValue(cookieHeader, VIEWER_SHOW_NSFW_COOKIE);
  return value === undefined
    ? DEFAULT_SHOW_NSFW
    : parseViewerShowNsfwCookieValue(value);
}

export function resolveViewerShowNsfwPreference(
  cookieHeader: string | null | undefined,
  nsfwEnabled = isNsfwEnabled(),
): boolean {
  return nsfwEnabled && readViewerShowNsfwFromCookieHeader(cookieHeader);
}

export function resolveViewerVariantFromCookieHeader(
  cookieHeader: string | null | undefined,
  nsfwEnabled = isNsfwEnabled(),
): "auth_sfw" | "auth_nsfw" {
  return resolveViewerShowNsfwPreference(cookieHeader, nsfwEnabled)
    ? "auth_nsfw"
    : "auth_sfw";
}

export function resolveEffectiveViewerShowNsfw(
  showNsfw: boolean,
  hasUser: boolean,
  nsfwEnabled = isNsfwEnabled(),
): boolean {
  return hasUser && nsfwEnabled && showNsfw;
}

export function serializeViewerShowNsfwCookieValue(showNsfw: boolean): string {
  return showNsfw ? "1" : "0";
}

export function setViewerShowNsfwCookie(
  response: NextResponse,
  showNsfw: boolean,
): void {
  response.cookies.set(VIEWER_SHOW_NSFW_COOKIE, serializeViewerShowNsfwCookieValue(showNsfw), {
    httpOnly: false,
    sameSite: "lax",
    secure: true,
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}
