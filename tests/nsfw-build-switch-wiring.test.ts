import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

function readRepositoryFile(...segments: string[]): string {
  return readFileSync(join(process.cwd(), ...segments), "utf8");
}

test("locale layout and client preferences gate NSFW on the build-time flag", () => {
  const layout = readRepositoryFile("app", "[locale]", "layout.tsx");
  const provider = readRepositoryFile(
    "components",
    "user-preferences-provider.tsx",
  );
  const header = readRepositoryFile("components", "site-header.tsx");

  assert.match(layout, /import\s*\{[^}]*isNsfwEnabled[^}]*\}\s*from\s*"@\/lib\/env\/public"/);
  assert.match(layout, /const nsfwEnabled = isNsfwEnabled\(\)/);
  assert.match(layout, /nsfwEnabled &&[\s\S]*DEFAULT_SHOW_NSFW/);

  assert.match(provider, /resolveEffectiveViewerShowNsfw/);
  assert.match(provider, /nsfwEnabled/);
  assert.match(provider, /if \(!user \|\| !nsfwEnabled\)\s*\{\s*return;/);
  assert.match(provider, /showNsfw: effectiveShowNsfw[\s\S]*nsfwEnabled/);

  assert.match(header, /const \{[^}]*nsfwEnabled[^}]*\} = useUserPreferences\(\)/);
  assert.match(
    header,
    /\{nsfwEnabled \? \([\s\S]*DropdownMenuCheckboxItem[\s\S]*showNsfw[\s\S]*\) : null\}/,
  );
});

test("preferences API serves effective false and preserves stored preference when disabled", () => {
  const route = readRepositoryFile(
    "app",
    "api",
    "viewer",
    "preferences",
    "nsfw",
    "route.ts",
  );

  assert.match(route, /import\s*\{[^}]*isNsfwEnabled[^}]*\}\s*from\s*"@\/lib\/env\/public"/);
  assert.match(route, /resolveViewerShowNsfwPreference\(request\.headers\.get\("cookie"\)\)/);

  const patchStart = route.indexOf("export async function PATCH");
  assert.ok(patchStart >= 0);
  const patchSource = route.slice(patchStart);
  const disabledGuard = patchSource.indexOf("if (!isNsfwEnabled())");
  assert.ok(disabledGuard >= 0);
  assert.ok(
    disabledGuard > patchSource.indexOf("requireViewerForPreferenceWrite"),
  );
  assert.ok(
    disabledGuard < patchSource.indexOf("setViewerShowNsfwPreference"),
  );
  assert.ok(disabledGuard < patchSource.indexOf("setViewerShowNsfwCookie"));
  assert.match(patchSource.slice(disabledGuard), /show_nsfw: false/);
});

test("access route defers viewer variant resolution to the shared gated helper", () => {
  const route = readRepositoryFile(
    "app",
    "api",
    "comfyui",
    "run",
    "[runDir]",
    "access",
    "route.ts",
  );

  assert.match(
    route,
    /import\s*\{[^}]*resolveViewerVariantFromCookieHeader[^}]*\}\s*from\s*"@\/lib\/viewer-nsfw-cookie"/,
  );
  assert.match(route, /resolveViewerVariantFromCookieHeader\(request\.headers\.get\("cookie"\)\)/);
  assert.doesNotMatch(route, /viewer_variant:\s*"auth_nsfw"/);
});

test("favorites scene headers filter model x_columns with the visible variant", () => {
  const favoritesPage = readRepositoryFile(
    "components",
    "favorites",
    "favorites-page.tsx",
  );

  assert.match(
    favoritesPage,
    /buildVisibleComparisonXColumns\(\s*model\.x_columns,\s*showNsfw,?\s*\)/,
  );
});
