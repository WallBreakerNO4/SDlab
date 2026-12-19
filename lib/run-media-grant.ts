import { getServerEnv } from "@/lib/env/server";
import {
  createRunAdvanceKeyProofToken,
  verifyRunAdvanceKeyProofToken,
  type RunAdvanceKeyProofClaims,
} from "@/lib/run-media-advance-proof";
import {
  createRunMediaGrantToken,
  verifyRunMediaGrantToken,
  type RunMediaGrantClaims,
  type ViewerVariant,
} from "@/lib/run-media-grant-token";

export type { RunAdvanceKeyProofClaims, RunMediaGrantClaims, ViewerVariant };

const GRANT_CACHE_MAX_ENTRIES = 512;

type CachedGrant = {
  claims: RunMediaGrantClaims;
  expiresAtMs: number;
};

let cachedGrantSecret: string | null = null;
const verifiedGrantCache = new Map<string, CachedGrant>();

function requireGrantSecret(): string {
  if (!cachedGrantSecret) {
    cachedGrantSecret = getServerEnv().runMediaGrantSecret;
  }
  return cachedGrantSecret;
}

function readCachedGrant(token: string, nowMs: number): RunMediaGrantClaims | null {
  const cached = verifiedGrantCache.get(token);
  if (!cached) {
    return null;
  }

  if (cached.expiresAtMs <= nowMs) {
    verifiedGrantCache.delete(token);
    return null;
  }

  verifiedGrantCache.delete(token);
  verifiedGrantCache.set(token, cached);
  return cached.claims;
}

function writeCachedGrant(token: string, claims: RunMediaGrantClaims): void {
  verifiedGrantCache.set(token, {
    claims,
    expiresAtMs: claims.exp * 1000,
  });

  while (verifiedGrantCache.size > GRANT_CACHE_MAX_ENTRIES) {
    const oldestKey = verifiedGrantCache.keys().next().value;
    if (!oldestKey) {
      return;
    }
    verifiedGrantCache.delete(oldestKey);
  }
}

export function createRunMediaGrant(claims: RunMediaGrantClaims): string {
  return createRunMediaGrantToken(requireGrantSecret(), claims);
}

export function verifyRunMediaGrant(token: string): RunMediaGrantClaims | null {
  const nowMs = Date.now();
  const cached = readCachedGrant(token, nowMs);
  if (cached) {
    return cached;
  }

  const claims = verifyRunMediaGrantToken(
    requireGrantSecret(),
    token,
    nowMs,
  );
  if (!claims) {
    return null;
  }

  writeCachedGrant(token, claims);
  return claims;
}

export function createRunAdvanceKeyProof(
  claims: RunAdvanceKeyProofClaims,
): string {
  return createRunAdvanceKeyProofToken(requireGrantSecret(), claims);
}

export function verifyRunAdvanceKeyProof(
  token: string,
): RunAdvanceKeyProofClaims | null {
  return verifyRunAdvanceKeyProofToken(requireGrantSecret(), token);
}
