import { createHmac, timingSafeEqual } from "node:crypto";

export function toBase64Url(value: Buffer | string): string {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value, "utf-8");
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function fromBase64Url(value: string): Buffer {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding =
    normalized.length % 4 === 0
      ? ""
      : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${padding}`, "base64");
}

/** 同一密钥下用 domain 做签名输入域分离；旧 grant 使用 null 保持原签名格式。 */
export function signRunMediaPayload(
  secret: string,
  domain: string | null,
  payload: string,
): string {
  const input = domain === null ? payload : `${domain}:${payload}`;
  return toBase64Url(
    createHmac("sha256", secret).update(input).digest(),
  );
}

export function encodeRunMediaToken(
  secret: string,
  domain: string | null,
  payload: string,
): string {
  const encodedPayload = toBase64Url(payload);
  return `${encodedPayload}.${signRunMediaPayload(secret, domain, encodedPayload)}`;
}

export function decodeRunMediaToken(
  secret: string,
  domain: string | null,
  token: string,
): string | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSignature] = parts;
  if (!encodedPayload || !encodedSignature) return null;

  const expectedSignature = signRunMediaPayload(secret, domain, encodedPayload);
  const actualBuffer = Buffer.from(encodedSignature);
  const expectedBuffer = Buffer.from(expectedSignature);
  if (actualBuffer.length !== expectedBuffer.length) return null;
  if (!timingSafeEqual(actualBuffer, expectedBuffer)) return null;

  try {
    return fromBase64Url(encodedPayload).toString("utf-8");
  } catch {
    return null;
  }
}
