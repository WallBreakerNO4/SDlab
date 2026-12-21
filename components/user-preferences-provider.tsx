"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { useAuth } from "@/components/auth-provider";
import { resolveEffectiveViewerShowNsfw } from "@/lib/viewer-nsfw-cookie";
import { isNsfwEnabled } from "@/lib/env/public";

type UserPreferencesContextValue = {
  showNsfw: boolean;
  setShowNsfw: (value: boolean) => Promise<void>;
  nsfwEnabled: boolean;
};

type PreferenceOverride = {
  userId: string;
  showNsfw: boolean;
};

const UserPreferencesContext =
  createContext<UserPreferencesContextValue | null>(null);

export function useUserPreferences() {
  const ctx = useContext(UserPreferencesContext);
  if (!ctx) {
    throw new Error(
      "useUserPreferences must be used within <UserPreferencesProvider>",
    );
  }
  return ctx;
}

export function UserPreferencesProvider({
  children,
  initialShowNsfw,
}: {
  children: React.ReactNode;
  initialShowNsfw: boolean;
}) {
  const { user } = useAuth();
  const nsfwEnabled = isNsfwEnabled();
  const [initialUserId] = useState<string | null>(() => user?.id ?? null);
  const [preferenceOverride, setPreferenceOverride] =
    useState<PreferenceOverride | null>(null);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId || !nsfwEnabled) return;
    if (userId === initialUserId) return;
    const targetUserId = userId;

    let cancelled = false;
    const controller = new AbortController();

    async function syncPreference() {
      try {
        const res = await fetch("/api/viewer/preferences/nsfw", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const payload: unknown = await res.json();
        if (cancelled) return;
        if (typeof payload !== "object" || payload === null) return;
        const showNsfw =
          (payload as { show_nsfw?: unknown }).show_nsfw === true;
        setPreferenceOverride((current) =>
          current?.userId === targetUserId
            ? current
            : { userId: targetUserId, showNsfw },
        );
      } catch {
        // Ignore aborted or failed syncs; the safe default stays false.
      }
    }

    void syncPreference();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [initialUserId, nsfwEnabled, userId]);

  let rawShowNsfw = false;
  if (user && nsfwEnabled) {
    if (preferenceOverride?.userId === user.id) {
      rawShowNsfw = preferenceOverride.showNsfw;
    } else if (user.id === initialUserId) {
      rawShowNsfw = initialShowNsfw;
    }
  }
  const effectiveShowNsfw = resolveEffectiveViewerShowNsfw(
    rawShowNsfw,
    Boolean(user),
    nsfwEnabled,
  );

  const setShowNsfw = useCallback(
    async (value: boolean) => {
      if (!user || !nsfwEnabled) {
        return;
      }

      const res = await fetch("/api/viewer/preferences/nsfw", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ show_nsfw: value }),
      });

      if (!res.ok) {
        throw new Error("Failed to update NSFW preference");
      }

      setPreferenceOverride({ userId: user.id, showNsfw: value });
    },
    [nsfwEnabled, setPreferenceOverride, user],
  );

  const value = useMemo(
    () => ({ showNsfw: effectiveShowNsfw, setShowNsfw, nsfwEnabled }),
    [effectiveShowNsfw, nsfwEnabled, setShowNsfw],
  );

  return (
    <UserPreferencesContext value={value}>{children}</UserPreferencesContext>
  );
}
