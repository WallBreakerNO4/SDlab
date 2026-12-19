import { ADVANCE_KEY_PROOF_MAX_KEYS } from "./private-object-constants";
import { decodeRunMediaToken, encodeRunMediaToken } from "./run-media-signing";

export const ADVANCE_KEY_PROOF_DOMAIN = "sdlab:private-advance-key-proof:v2";

export type RunAdvanceKeyProofClaims = {
  category: "advance";
  run_dir: string;
  release_id: string;
  keys: string[];
};

export function createRunAdvanceKeyProofToken(
  secret: string,
  claims: RunAdvanceKeyProofClaims,
): string {
  if (claims.category !== "advance") {
    throw new Error("advance key proof requires category=advance");
  }
  if (!Array.isArray(claims.keys) || claims.keys.length === 0) {
    throw new Error("advance key proof requires at least one object key");
  }
  const keys = [...new Set(claims.keys)].sort();
  return encodeRunMediaToken(
    secret,
    ADVANCE_KEY_PROOF_DOMAIN,
    JSON.stringify({
      category: claims.category,
      run_dir: claims.run_dir,
      release_id: claims.release_id,
      keys,
    }),
  );
}

export function verifyRunAdvanceKeyProofToken(
  secret: string,
  token: string,
): RunAdvanceKeyProofClaims | null {
  const raw = decodeRunMediaToken(secret, ADVANCE_KEY_PROOF_DOMAIN, token);
  if (!raw) return null;

  try {
    const payload = JSON.parse(raw) as Partial<RunAdvanceKeyProofClaims>;
    if (
      payload.category !== "advance" ||
      typeof payload.run_dir !== "string" ||
      payload.run_dir.length === 0 ||
      typeof payload.release_id !== "string" ||
      payload.release_id.length === 0 ||
      !Array.isArray(payload.keys)
    ) {
      return null;
    }
    const runDir = payload.run_dir;
    const releaseId = payload.release_id;
    const keys = payload.keys;
    if (
      keys.length === 0 ||
      keys.length > ADVANCE_KEY_PROOF_MAX_KEYS ||
      new Set(keys).size !== keys.length ||
      !keys.every(
        (key) => typeof key === "string" && key.startsWith(`runs/${runDir}/`),
      )
    ) {
      return null;
    }
    return {
      category: "advance",
      run_dir: runDir,
      release_id: releaseId,
      keys: [...keys],
    };
  } catch {
    return null;
  }
}
