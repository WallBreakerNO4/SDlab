import { decodeRunMediaToken, encodeRunMediaToken } from "./run-media-signing";

export type ViewerVariant = "auth_sfw" | "auth_nsfw";

export type RunMediaGrantClaims = {
  sub: string;
  run_dir: string;
  release_id: string;
  viewer_variant: ViewerVariant;
  media_access_version: number;
  exp: number;
};

export function createRunMediaGrantToken(
  secret: string,
  claims: RunMediaGrantClaims,
): string {
  // 旧 grant 未带域分离前缀；保持 domain=null 以兼容部署前签发的 token。
  return encodeRunMediaToken(secret, null, JSON.stringify(claims));
}

export function verifyRunMediaGrantToken(
  secret: string,
  token: string,
  nowMs = Date.now(),
): RunMediaGrantClaims | null {
  const raw = decodeRunMediaToken(secret, null, token);
  if (!raw) return null;

  try {
    const payload = JSON.parse(raw) as Partial<RunMediaGrantClaims>;
    if (
      typeof payload.sub !== "string" ||
      typeof payload.run_dir !== "string" ||
      typeof payload.release_id !== "string" ||
      (payload.viewer_variant !== "auth_sfw" &&
        payload.viewer_variant !== "auth_nsfw") ||
      typeof payload.media_access_version !== "number" ||
      typeof payload.exp !== "number"
    ) {
      return null;
    }
    if (payload.exp * 1000 <= nowMs) {
      return null;
    }
    return payload as RunMediaGrantClaims;
  } catch {
    return null;
  }
}
