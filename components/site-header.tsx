"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState, type MouseEvent } from "react";
import { Menu } from "lucide-react";
import { toast } from "sonner";
import { AuthLoginDialog } from "@/components/auth-login-dialog";
import { useAuth } from "@/components/auth-provider";
import { useUserPreferences } from "@/components/user-preferences-provider";
import { MobileNavSheet, useClientSearchHash } from "@/components/mobile-nav-sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { clearAllPrivateImageCaches } from "@/lib/private-image-cache";
import { Link, usePathname, useRouter } from "@/i18n/navigation";

function getInitials(name: string | undefined | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function LanguageSwitcher() {
  const t = useTranslations("header");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const searchHash = useClientSearchHash();
  const href = `${pathname}${searchHash}`;

  const handleLanguageClick = (
    event: MouseEvent<HTMLAnchorElement>,
    targetLocale: "zh" | "en",
  ) => {
    const liveSuffix = `${window.location.search}${window.location.hash}`;
    if (liveSuffix === searchHash) {
      return;
    }
    event.preventDefault();
    router.replace(`${pathname}${liveSuffix}`, { locale: targetLocale });
  };

  return (
    <nav aria-label={t("language")} className="flex items-center gap-0.5 text-xs">
      <Link
        href={href}
        locale="zh"
        aria-current={locale === "zh" ? "page" : undefined}
        onClick={(event) => handleLanguageClick(event, "zh")}
        className={`focus-visible:ring-ring rounded px-1.5 py-0.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 ${
          locale === "zh" ? "bg-muted text-foreground" : "text-muted-foreground"
        }`}
      >
        中
      </Link>
      <span className="text-muted-foreground">/</span>
      <Link
        href={href}
        locale="en"
        aria-current={locale === "en" ? "page" : undefined}
        onClick={(event) => handleLanguageClick(event, "en")}
        className={`focus-visible:ring-ring rounded px-1.5 py-0.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 ${
          locale === "en" ? "bg-muted text-foreground" : "text-muted-foreground"
        }`}
      >
        EN
      </Link>
    </nav>
  );
}

export function SiteHeader() {
  const t = useTranslations("header");
  const tFavorites = useTranslations("styleFavorites");
  const { user, signOut } = useAuth();
  const { showNsfw, setShowNsfw, nsfwEnabled } = useUserPreferences();
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSignOut = useCallback(async () => {
    await signOut();
  }, [signOut]);

  const handleClearCache = useCallback(async () => {
    await clearAllPrivateImageCaches();
    toast.success(t("cacheCleared"));
    window.location.reload();
  }, [t]);

  const displayName =
    user?.user_metadata?.full_name ??
    user?.user_metadata?.name ??
    user?.email ??
    t("user");
  const avatarUrl = user?.user_metadata?.avatar_url as string | undefined;

  return (
    <>
      <header
        data-site-header="true"
        className="bg-background/80 sticky top-0 z-50 w-full shrink-0 border-b pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur supports-backdrop-filter:bg-background/60"
      >
        <div className="mx-auto flex min-h-12 w-full max-w-7xl items-center justify-between gap-2 px-3 md:h-10 md:min-h-0 md:gap-4 md:px-6">
          {/* Brand + desktop nav */}
          <div className="flex min-w-0 items-center">
            <Link
              href="/"
              className="focus-visible:ring-ring inline-flex min-h-11 min-w-11 shrink items-center gap-1.5 rounded-sm transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 md:min-h-0 md:min-w-0 md:gap-2"
            >
              <span className="from-primary to-primary/70 min-w-0 truncate whitespace-nowrap bg-linear-to-r bg-clip-text text-base font-bold tracking-tight text-transparent">
                {t("brand")}
              </span>
              <Badge
                variant="secondary"
                className="shrink-0 text-[10px] font-normal"
              >
                {t("beta")}
              </Badge>
            </Link>

            <nav
              aria-label={t("navigationSection")}
              className="ml-2 hidden items-center gap-3 md:flex"
            >
              <Link
                href="/prompts"
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm text-xs transition-colors focus-visible:outline-none focus-visible:ring-2"
              >
                {t("promptCodex")}
              </Link>
              <Link
                href="/blind-test"
                data-testid="desktop-nav-blind-test"
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm text-xs transition-colors focus-visible:outline-none focus-visible:ring-2"
              >
                {t("blindTest")}
              </Link>
              {user ? (
                <Link
                  href="/favorites"
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm text-xs transition-colors focus-visible:outline-none focus-visible:ring-2"
                >
                  {tFavorites("navEntry")}
                </Link>
              ) : null}
            </nav>
          </div>

          {/* Right side */}
          <div className="flex shrink-0 items-center gap-1">
            <div className="hidden items-center gap-1 md:flex">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>

            {!user ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setLoginDialogOpen(true)}
                className="min-h-11 min-w-11 shrink-0 px-3 md:h-7 md:min-h-0 md:min-w-0 md:px-2.5"
              >
                {t("login")}
              </Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="focus-visible:ring-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 md:min-h-0 md:min-w-0"
                    aria-label={t("userMenu")}
                  >
                    <Avatar size="default" className="size-7">
                      {avatarUrl ? (
                        <AvatarImage src={avatarUrl} alt={displayName} />
                      ) : null}
                      <AvatarFallback className="text-[10px]">
                        {getInitials(displayName)}
                      </AvatarFallback>
                    </Avatar>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <div className="px-2 py-1.5 text-xs">
                    <p className="truncate font-medium">{displayName}</p>
                    {user.email ? (
                      <p className="text-muted-foreground truncate">
                        {user.email}
                      </p>
                    ) : null}
                  </div>
                  <DropdownMenuSeparator />
                  {nsfwEnabled ? (
                    <>
                      <DropdownMenuCheckboxItem
                        checked={showNsfw}
                        className="min-h-11 md:min-h-0"
                        onCheckedChange={(checked) => {
                          void setShowNsfw(checked === true);
                        }}
                      >
                        {t("showNsfw")}
                      </DropdownMenuCheckboxItem>
                      <DropdownMenuSeparator />
                    </>
                  ) : null}
                  <DropdownMenuItem
                    className="min-h-11 md:min-h-0"
                    onClick={() => void handleClearCache()}
                  >
                    {t("clearCache")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="min-h-11 md:min-h-0"
                    onClick={() => void handleSignOut()}
                  >
                    {t("logout")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="mobile-nav-trigger"
              aria-label={t("openMenu")}
              aria-expanded={mobileMenuOpen}
              className="size-11 shrink-0 md:hidden"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu className="size-5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </header>

      <MobileNavSheet
        open={mobileMenuOpen}
        onOpenChange={setMobileMenuOpen}
        onLoginRequest={() => setLoginDialogOpen(true)}
      />

      <AuthLoginDialog
        open={loginDialogOpen}
        onOpenChange={setLoginDialogOpen}
      />
    </>
  );
}
