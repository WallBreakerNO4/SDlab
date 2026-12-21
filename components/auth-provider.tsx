"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { User } from "@supabase/supabase-js";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { clearAllPrivateImageCaches } from "@/lib/private-image-cache";
import { createSupabaseBrowserClient } from "@/lib/supabase-browser";

type AuthErrorCode =
  | "auth_not_configured"
  | "oauth_cancelled"
  | "oauth_callback_failed"
  | "oauth_start_failed"
  | "provider_start_failed"
  | "generic";

type AuthErrorState = {
  code: AuthErrorCode;
  provider?: string;
};

type TranslateAuthFn = ReturnType<typeof useTranslations<"auth">>;

type AuthContextValue = {
  user: User | null;
  signInWithGitHub: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithMicrosoft: () => Promise<void>;
  signOut: () => Promise<void>;
  authError: string | null;
  clearAuthError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);
const AUTH_ERROR_QUERY_PARAM = "auth_error";

function parseAuthErrorCode(code: string): AuthErrorCode {
  switch (code) {
    case "auth_not_configured":
    case "oauth_cancelled":
    case "oauth_callback_failed":
    case "oauth_start_failed":
      return code;
    default:
      return "generic";
  }
}

function formatAuthError(t: TranslateAuthFn, error: AuthErrorState): string {
  switch (error.code) {
    case "auth_not_configured":
      return t("errors.authNotConfigured");
    case "oauth_cancelled":
      return t("errors.oauthCancelled");
    case "oauth_callback_failed":
      return t("errors.oauthCallbackFailed");
    case "oauth_start_failed":
      return t("errors.oauthStartFailed");
    case "provider_start_failed":
      return t("errors.providerStartFailed", {
        provider: error.provider ?? "",
      });
    default:
      return t("errors.generic");
  }
}

function buildAuthCallbackUrl(): string {
  const currentUrl = new URL(window.location.href);
  currentUrl.searchParams.delete(AUTH_ERROR_QUERY_PARAM);

  const nextPath =
    currentUrl.pathname === "/auth/callback"
      ? "/"
      : `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}` || "/";

  const redirectUrl = new URL("/auth/callback", window.location.origin);
  if (nextPath !== "/") {
    redirectUrl.searchParams.set("next", nextPath);
  }

  return redirectUrl.toString();
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within <AuthProvider>");
  }
  return ctx;
}

export function AuthProvider({
  children,
  initialUser,
}: {
  children: React.ReactNode;
  initialUser: User | null;
}) {
  const t = useTranslations("auth");
  const supabase = useMemo(() => {
    try {
      return createSupabaseBrowserClient();
    } catch {
      // Supabase env vars not configured — auth disabled
      return null;
    }
  }, []);

  const [user, setUser] = useState<User | null>(initialUser);
  const [authError, setAuthError] = useState<AuthErrorState | null>(null);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const translatedAuthError = useMemo(
    () => (authError ? formatAuthError(t, authError) : null),
    [authError, t],
  );

  useEffect(() => {
    queueMicrotask(() => {
      const currentUrl = new URL(window.location.href);
      const authErrorParam = currentUrl.searchParams.get(
        AUTH_ERROR_QUERY_PARAM,
      );

      if (!authErrorParam) {
        return;
      }

      const nextError: AuthErrorState = {
        code: parseAuthErrorCode(authErrorParam),
      };
      // toast 提供即时反馈；内联状态供用户打开登录弹窗时仍可查看
      setAuthError(nextError);
      toast.error(formatAuthError(t, nextError));
      currentUrl.searchParams.delete(AUTH_ERROR_QUERY_PARAM);
      window.history.replaceState(
        window.history.state,
        "",
        `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`,
      );
    });
  }, [t]);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // INITIAL_SESSION is the SDK's replay of whatever it found in
      // storage on boot. The server already gave us the authoritative
      // value via initialUser, so we ignore it. SIGNED_IN / SIGNED_OUT
      // / TOKEN_REFRESHED / USER_UPDATED represent real state changes
      // and must update the UI.
      if (event === "INITIAL_SESSION") {
        return;
      }
      setUser(session?.user ?? null);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [supabase]);

  const signInWithOAuth = useCallback(
    async (
      provider: "github" | "google" | "azure",
      providerLabel: string,
      scopes?: string,
    ) => {
      clearAuthError();

      if (!supabase) {
        const nextError: AuthErrorState = { code: "auth_not_configured" };
        setAuthError(nextError);
        toast.error(formatAuthError(t, nextError));
        return;
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: buildAuthCallbackUrl(),
          ...(scopes ? { scopes } : {}),
        },
      });

      if (error) {
        console.error(
          `[auth] Failed to start ${providerLabel} OAuth:`,
          error.message,
        );
        const nextError: AuthErrorState = {
          code: "provider_start_failed",
          provider: providerLabel,
        };
        setAuthError(nextError);
        toast.error(formatAuthError(t, nextError));
      }
    },
    [clearAuthError, supabase, t],
  );

  const signInWithGitHub = useCallback(async () => {
    await signInWithOAuth("github", "GitHub");
  }, [signInWithOAuth]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithOAuth("google", "Google");
  }, [signInWithOAuth]);

  const signInWithMicrosoft = useCallback(async () => {
    await signInWithOAuth("azure", "Microsoft", "email");
  }, [signInWithOAuth]);

  const signOut = useCallback(async () => {
    if (!supabase) {
      toast.error(t("errors.authNotConfigured"));
      return;
    }

    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error("[auth] Failed to sign out:", error.message);
      toast.error(t("errors.signOutFailed"));
      return;
    }

    await clearAllPrivateImageCaches();
    setUser(null);
  }, [supabase, t]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      signInWithGitHub,
      signInWithGoogle,
      signInWithMicrosoft,
      signOut,
      authError: translatedAuthError,
      clearAuthError,
    }),
    [
      user,
      signInWithGitHub,
      signInWithGoogle,
      signInWithMicrosoft,
      signOut,
      translatedAuthError,
      clearAuthError,
    ],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
