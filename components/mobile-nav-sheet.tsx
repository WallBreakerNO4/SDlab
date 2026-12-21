"use client";

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-provider";
import { useUserPreferences } from "@/components/user-preferences-provider";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { clearAllPrivateImageCaches } from "@/lib/private-image-cache";
import {
  THEME_COOKIE_MAX_AGE,
  THEME_COOKIE_NAME,
  type ThemePreference,
} from "@/lib/theme";

const emptySubscribe = () => () => {};

export function useClientSearchHash(active = true): string {
  const pathname = usePathname();
  const [suffix, setSuffix] = useState("");

  useEffect(() => {
    if (!active) {
      return;
    }

    const refresh = () => {
      setSuffix(`${window.location.search}${window.location.hash}`);
    };

    queueMicrotask(refresh);
    window.addEventListener("hashchange", refresh);
    window.addEventListener("popstate", refresh);
    return () => {
      window.removeEventListener("hashchange", refresh);
      window.removeEventListener("popstate", refresh);
    };
  }, [pathname, active]);

  return suffix;
}

type MobileNavSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoginRequest: () => void;
};

const navLinkClass =
  "focus-visible:ring-ring flex min-h-11 items-center gap-2 rounded-sm px-2 text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2";

const sectionLabelClass =
  "text-muted-foreground px-2 pb-1 text-[11px] font-medium uppercase tracking-wide";

export function MobileNavSheet({
  open,
  onOpenChange,
  onLoginRequest,
}: MobileNavSheetProps) {
  const t = useTranslations("header");
  const tFavorites = useTranslations("styleFavorites");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const searchHash = useClientSearchHash(open);
  const { user, signOut } = useAuth();
  const { showNsfw, setShowNsfw, nsfwEnabled } = useUserPreferences();
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const closeSheet = () => onOpenChange(false);

  const handleLocaleClick = (
    event: MouseEvent<HTMLAnchorElement>,
    targetLocale: "zh" | "en",
  ) => {
    closeSheet();
    const liveSuffix = `${window.location.search}${window.location.hash}`;
    if (liveSuffix === searchHash) {
      return;
    }
    event.preventDefault();
    router.replace(`${pathname}${liveSuffix}`, { locale: targetLocale });
  };

  const handleToggleTheme = () => {
    const nextTheme: ThemePreference =
      resolvedTheme === "dark" ? "light" : "dark";
    document.cookie = `${THEME_COOKIE_NAME}=${encodeURIComponent(nextTheme)}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; samesite=lax`;
    setTheme(nextTheme);
  };

  const handleClearCache = async () => {
    await clearAllPrivateImageCaches();
    toast.success(t("cacheCleared"));
    window.location.reload();
  };

  const handleSignOut = async () => {
    await signOut();
    closeSheet();
  };

  const displayName =
    user?.user_metadata?.full_name ??
    user?.user_metadata?.name ??
    user?.email ??
    t("user");

  const localeHref = `${pathname}${searchHash}`;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        closeLabel={t("closeMenu")}
        data-testid="mobile-nav-sheet"
        className="flex w-[min(20rem,88vw)] flex-col"
      >
        <SheetHeader className="p-4 pr-14">
          <SheetTitle>{t("mobileMenuTitle")}</SheetTitle>
          <SheetDescription>{t("mobileMenuDescription")}</SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6">
          <nav aria-label={t("navigationSection")} className="flex flex-col">
            <h3 className={sectionLabelClass}>{t("navigationSection")}</h3>
            <Link href="/" className={navLinkClass} onClick={closeSheet}>
              {t("home")}
            </Link>
            <Link href="/prompts" className={navLinkClass} onClick={closeSheet}>
              {t("promptCodex")}
            </Link>
            <Link
              href="/blind-test"
              className={navLinkClass}
              data-testid="mobile-nav-blind-test"
              onClick={closeSheet}
            >
              {t("blindTest")}
            </Link>
            <Link
              href="/favorites"
              className={navLinkClass}
              onClick={closeSheet}
            >
              {tFavorites("navEntry")}
            </Link>
            <Link href="/info" className={navLinkClass} onClick={closeSheet}>
              {t("about")}
            </Link>
            <Link
              href="/privacy-policy"
              className={navLinkClass}
              onClick={closeSheet}
            >
              {t("privacy")}
            </Link>
          </nav>

          <div className="flex flex-col gap-1">
            <h3 className={sectionLabelClass}>{t("preferencesSection")}</h3>

            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground px-2 text-xs">
                {t("language")}
              </span>
              <div className="flex gap-1">
                {(["zh", "en"] as const).map((targetLocale) => (
                  <Link
                    key={targetLocale}
                    href={localeHref}
                    locale={targetLocale}
                    aria-current={locale === targetLocale ? "page" : undefined}
                    onClick={(event) =>
                      handleLocaleClick(event, targetLocale)
                    }
                    className={`focus-visible:ring-ring flex min-h-11 flex-1 items-center justify-center rounded-sm px-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 ${
                      locale === targetLocale
                        ? "bg-muted text-foreground font-medium"
                        : "text-muted-foreground"
                    }`}
                  >
                    {targetLocale === "zh"
                      ? t("languageZh")
                      : t("languageEn")}
                  </Link>
                ))}
              </div>
            </div>

            <button
              type="button"
              aria-label={t("toggleTheme")}
              onClick={handleToggleTheme}
              className="focus-visible:ring-ring flex min-h-11 w-full items-center justify-between gap-2 rounded-sm px-2 text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2"
            >
              <span>{t("theme")}</span>
              {mounted && resolvedTheme === "dark" ? (
                <Sun className="size-4" aria-hidden="true" />
              ) : (
                <Moon className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="flex flex-col gap-1">
            <h3 className={sectionLabelClass}>{t("accountSection")}</h3>
            {!user ? (
              <button
                type="button"
                onClick={() => {
                  closeSheet();
                  onLoginRequest();
                }}
                className="focus-visible:ring-ring flex min-h-11 w-full items-center justify-center rounded-sm border border-border bg-background px-3 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2"
              >
                {t("login")}
              </button>
            ) : (
              <>
                <div className="px-2 py-1.5 text-xs">
                  <p className="truncate font-medium">{displayName}</p>
                  {user.email ? (
                    <p className="text-muted-foreground truncate">
                      {user.email}
                    </p>
                  ) : null}
                </div>
                {nsfwEnabled ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showNsfw}
                    onClick={() => void setShowNsfw(!showNsfw)}
                    className="focus-visible:ring-ring flex min-h-11 w-full items-center justify-between gap-2 rounded-sm px-2 text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2"
                  >
                    <span>{t("showNsfw")}</span>
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        showNsfw ? "bg-primary" : "bg-muted"
                      }`}
                    >
                      <span
                        className={`inline-block size-4 rounded-full bg-background shadow transition-transform ${
                          showNsfw ? "translate-x-4" : "translate-x-0.5"
                        }`}
                      />
                    </span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void handleClearCache()}
                  className="focus-visible:ring-ring flex min-h-11 w-full items-center rounded-sm px-2 text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2"
                >
                  {t("clearCache")}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="focus-visible:ring-ring flex min-h-11 w-full items-center rounded-sm px-2 text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2"
                >
                  {t("logout")}
                </button>
              </>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
