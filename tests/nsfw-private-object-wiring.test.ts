import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

function readRepositoryFile(...segments: string[]): string {
  return readFileSync(join(process.cwd(), ...segments), "utf8");
}

test("private object route authorizes grant and proof before shared cache lookup", () => {
  const route = readRepositoryFile("app", "api", "private-object", "route.ts");

  assert.match(route, /isNsfwEnabled\(\)/);
  assert.match(route, /PRIVATE_OBJECT_PROOF_QUERY_PARAM/);
  assert.match(route, /verifyRunAdvanceKeyProof/);
  assert.match(route, /authorizePrivateObjectRequest\(/);

  const authorizeIndex = route.indexOf("authorizePrivateObjectRequest(");
  const cacheLookupIndex = route.indexOf("edgeCache.match(");
  assert.ok(authorizeIndex >= 0);
  assert.ok(cacheLookupIndex > authorizeIndex);

  assert.match(route, /addAdvanceKeyProofsToRowManifest\(/);
  assert.match(route, /createRunAdvanceKeyProof/);
  assert.match(
    route,
    /buildPrivateObjectCacheUrl\(\s*request\.url,\s*access\.transformRowManifest\s*\?\s*PRIVATE_ROW_CACHE_VERSION\s*:\s*undefined,?\s*\)/,
  );
  assert.match(route, /buildTransformedRowEtag\(object\.httpEtag\)/);
  assert.doesNotMatch(
    route,
    /responseEtag = `\$\{object\.httpEtag\}:\$\{PRIVATE_ROW_CACHE_VERSION\}`/,
  );
});

test("client image and row paths propagate advance proof and row cache version", () => {
  const variantSource = readRepositoryFile(
    "components",
    "comfyui",
    "use-renderable-variant-source.ts",
  );
  const gridImage = readRepositoryFile(
    "components",
    "comfyui",
    "grid-image.tsx",
  );
  const previewCell = readRepositoryFile(
    "components",
    "comfyui",
    "virtual-grid-preview-cell.tsx",
  );
  const virtualGrid = readRepositoryFile(
    "components",
    "comfyui",
    "virtual-grid.tsx",
  );
  const cellDialog = readRepositoryFile(
    "components",
    "comfyui",
    "virtual-grid-cell-dialog.tsx",
  );
  const rowsHook = readRepositoryFile(
    "components",
    "comfyui",
    "use-virtual-grid-rows.ts",
  );
  const favoritesPage = readRepositoryFile(
    "components",
    "favorites",
    "favorites-page.tsx",
  );
  const favoriteDetail = readRepositoryFile(
    "components",
    "favorites",
    "favorite-comparison-detail.tsx",
  );

  assert.match(variantSource, /privateProof/);
  assert.match(variantSource, /privateObjectProxyUrl\(variant\.key, accessGrant, \{\s*proof: privateProof,?\s*\}\)/);
  assert.match(gridImage, /privateProof/);

  assert.match(previewCell, /representativeItem\?\.private_key_proof/);
  assert.match(virtualGrid, /privateProof: item\.private_key_proof/);
  assert.match(cellDialog, /privateProof = currentItem\?\.privateProof/);
  assert.match(favoritesPage, /privateProof=\{slide\.item\.private_key_proof/);
  assert.match(favoritesPage, /privateProof: open \? \(slide\?\.item\.private_key_proof/);
  assert.match(favoriteDetail, /privateProof=\{slide\.item\.private_key_proof/);
  assert.match(favoriteDetail, /privateProof: open \? \(slide\?\.item\.private_key_proof/);

  assert.match(rowsHook, /PRIVATE_ROW_CACHE_VERSION/);
  assert.match(rowsHook, /cacheVersion: privateRowCacheVersion/);
  assert.match(rowsHook, /isNsfwEnabled\(\)/);
});
