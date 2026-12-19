import {
  ADVANCE_KEY_PROOF_MAX_KEYS,
  PRIVATE_ROW_CACHE_VERSION,
} from "./private-object-constants";
import type { RunAdvanceKeyProofClaims } from "./run-media-advance-proof";
import type { RunMediaGrantClaims } from "./run-media-grant-token";

export { PRIVATE_ROW_CACHE_VERSION };

export type PrivateObjectAccessResult =
  | { allowed: true; transformRowManifest: boolean }
  | { allowed: false; transformRowManifest: false };

type GrantScope = Pick<
  RunMediaGrantClaims,
  "run_dir" | "release_id" | "viewer_variant"
>;

const PRIVATE_IMAGE_VARIANT_FILES = new Set([
  "display_webp.webp",
  "display_avif.avif",
  "thumb_webp.webp",
  "thumb_avif.avif",
]);

function denied(): PrivateObjectAccessResult {
  return { allowed: false, transformRowManifest: false };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isPrivateImageVariantKey(key: string): boolean {
  const fileName = key.split("/").pop() ?? "";
  return PRIVATE_IMAGE_VARIANT_FILES.has(fileName);
}

function getAdvanceSourceDirectory(key: string, runDir: string): string | null {
  if (!key.startsWith(`runs/${runDir}/sha256/`)) return null;
  if (!isPrivateImageVariantKey(key)) return null;
  const slash = key.lastIndexOf("/");
  return slash > 0 ? key.slice(0, slash) : null;
}

/** 证明只能覆盖同一来源对象的四个标准变体，不能跨对象扩大范围。 */
function isValidAdvanceProofKeySet(runDir: string, keys: string[]): boolean {
  if (keys.length === 0 || keys.length > ADVANCE_KEY_PROOF_MAX_KEYS) {
    return false;
  }
  if (new Set(keys).size !== keys.length) return false;

  let sourceDirectory: string | null = null;
  for (const key of keys) {
    const directory = getAdvanceSourceDirectory(key, runDir);
    if (!directory) return false;
    if (sourceDirectory === null) {
      sourceDirectory = directory;
    } else if (sourceDirectory !== directory) {
      return false;
    }
  }
  return true;
}

/** 保持 RFC 9110 合法的带引号强 ETag；不能把修正片段拼在闭合引号之后。 */
export function buildTransformedRowEtag(httpEtag: string): string {
  const unquoted = httpEtag.startsWith("W/") ? httpEtag.slice(2) : httpEtag;
  const opaque =
    unquoted.startsWith('"') && unquoted.endsWith('"')
      ? unquoted.slice(1, -1)
      : unquoted;
  return `"${opaque}-${PRIVATE_ROW_CACHE_VERSION}"`;
}

function isRowManifestKeyForClaims(key: string, claims: GrantScope): boolean {
  return (
    key.startsWith(
      `runs/${claims.run_dir}/view/v2/${claims.release_id}/rows/${claims.viewer_variant}/`,
    ) && key.endsWith(".json")
  );
}

function isNsfwBootstrapKey(key: string, claims: GrantScope): boolean {
  return (
    key ===
    `runs/${claims.run_dir}/view/v2/${claims.release_id}/bootstrap.nsfw.json`
  );
}

export function authorizePrivateObjectRequest(options: {
  key: string;
  claims: RunMediaGrantClaims | null;
  nsfwEnabled: boolean;
  proofToken: string | null;
  verifyProof: (token: string) => RunAdvanceKeyProofClaims | null;
}): PrivateObjectAccessResult {
  const { key, claims, nsfwEnabled, proofToken, verifyProof } = options;
  if (!claims) return denied();
  if (!key.startsWith(`runs/${claims.run_dir}/`)) return denied();

  if (nsfwEnabled) {
    if (isRowManifestKeyForClaims(key, claims)) {
      return { allowed: true, transformRowManifest: false };
    }
    if (
      claims.viewer_variant === "auth_nsfw" &&
      isNsfwBootstrapKey(key, claims)
    ) {
      return { allowed: true, transformRowManifest: false };
    }
    return isPrivateImageVariantKey(key)
      ? { allowed: true, transformRowManifest: false }
      : denied();
  }

  // 关闭模式：旧 auth_nsfw grant、NSFW 行/清单永不通过，即使命中旧缓存也不放行。
  if (claims.viewer_variant === "auth_nsfw") return denied();
  if (key.includes("/rows/auth_nsfw/") || key.endsWith("/bootstrap.nsfw.json")) {
    return denied();
  }

  if (isRowManifestKeyForClaims(key, claims)) {
    return { allowed: true, transformRowManifest: true };
  }

  if (!isPrivateImageVariantKey(key)) return denied();
  if (!proofToken) return denied();

  const proof = verifyProof(proofToken);
  if (!proof) return denied();
  if (
    proof.run_dir !== claims.run_dir ||
    proof.release_id !== claims.release_id ||
    !isValidAdvanceProofKeySet(proof.run_dir, proof.keys) ||
    !proof.keys.includes(key)
  ) {
    return denied();
  }
  return { allowed: true, transformRowManifest: false };
}

function collectPrivateVariantKeys(
  item: Record<string, unknown>,
  runDir: string,
): string[] {
  const keys = new Set<string>();
  for (const variantGroup of ["thumb", "display"] as const) {
    const group = item[variantGroup];
    if (!isRecord(group)) continue;
    for (const variant of ["webp", "avif"] as const) {
      const source = group[variant];
      if (
        isRecord(source) &&
        source.bucket === "private" &&
        typeof source.key === "string" &&
        getAdvanceSourceDirectory(source.key, runDir)
      ) {
        keys.add(source.key);
      }
    }
  }
  return [...keys].sort();
}

export type AdvanceRowTransformResult =
  | { ok: true; json: string }
  | { ok: false; reason: "invalid" | "nsfw" };

export function addAdvanceKeyProofsToRowManifest(
  rawJson: string,
  options: {
    runDir: string;
    releaseId: string;
    signProof: (claims: RunAdvanceKeyProofClaims) => string;
  },
): AdvanceRowTransformResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.cells)) {
    return { ok: false, reason: "invalid" };
  }

  for (const cell of parsed.cells) {
    if (!isRecord(cell) || !Array.isArray(cell.items)) continue;
    for (const item of cell.items) {
      if (!isRecord(item)) continue;
      // 不信任 R2 内容里已有的证明字段；由私有代理重新签发。
      delete item.private_key_proof;
      if (item.category === "nsfw") {
        return { ok: false, reason: "nsfw" };
      }
      if (item.category !== "advance") continue;
      const keys = collectPrivateVariantKeys(item, options.runDir);
      if (
        keys.length === 0 ||
        !isValidAdvanceProofKeySet(options.runDir, keys)
      ) {
        continue;
      }
      item.private_key_proof = options.signProof({
        category: "advance",
        run_dir: options.runDir,
        release_id: options.releaseId,
        keys,
      });
    }
  }

  return { ok: true, json: JSON.stringify(parsed) };
}
