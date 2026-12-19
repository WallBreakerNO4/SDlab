"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import type { User } from "@supabase/supabase-js";

import { useAuth } from "@/components/auth-provider";
import { resolveEffectiveViewerShowNsfw } from "@/lib/viewer-nsfw-cookie";
import { isNsfwEnabled } from "@/lib/env/public";

type UserPreferencesContextValue = {
  showNsfw: boolean;
  setShowNsfw: (value: boolean) => Promise<void>;
  nsfwEnabled: boolean;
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

  return (
    <UserPreferencesProviderState
      key={user?.id ?? "anonymous"}
      user={user}
      nsfwEnabled={nsfwEnabled}
      initialShowNsfw={user && nsfwEnabled ? initialShowNsfw : false}
    >
      {children}
    </UserPreferencesProviderState>
  );
}

function UserPreferencesProviderState({
  children,
  initialShowNsfw,
  nsfwEnabled,
  user,
}: {
  children: React.ReactNode;
  initialShowNsfw: boolean;
  nsfwEnabled: boolean;
  user: User | null;
}) {
  const [showNsfw, setShowNsfwState] = useState(
    nsfwEnabled ? initialShowNsfw : false,
  );
  const effectiveShowNsfw = resolveEffectiveViewerShowNsfw(
    showNsfw,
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

      setShowNsfwState(value);
    },
    [nsfwEnabled, user],
  );

  const value = useMemo(
    () => ({ showNsfw: effectiveShowNsfw, setShowNsfw, nsfwEnabled }),
    [effectiveShowNsfw, nsfwEnabled, setShowNsfw],
  );

  return (
    <UserPreferencesContext value={value}>{children}</UserPreferencesContext>
  );
}
