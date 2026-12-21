import { isValidRunDir } from "@/lib/comfyui-types";
import { drawBlindTestGroup } from "@/lib/blind-test/server-data";
import {
  parseStableImageId,
  type BlindDrawRequest,
  type BlindTestMode,
} from "@/lib/blind-test/types";
import { isStyleKey } from "@/lib/style-favorites";

export const runtime = "nodejs";

const MAX_LIST_ITEMS = 10000;
const MAX_STRING_LENGTH = 500;

function jsonError(status: number, message: string): Response {
  return Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isInteger(value) && value >= 0
  );
}

function parseStringArray(
  value: unknown,
  validator: (item: string) => boolean,
): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_LIST_ITEMS) return null;
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length > MAX_STRING_LENGTH) {
      return null;
    }
    if (!validator(item)) return null;
    result.push(item);
  }
  return result;
}

function parseDrawBody(value: unknown): BlindDrawRequest | null {
  if (!isRecord(value)) return null;
  const parsed: BlindDrawRequest = {};

  if (value.mode !== undefined) {
    if (value.mode !== "free" && value.mode !== "model") return null;
    parsed.mode = value.mode as BlindTestMode;
  }

  if (value.target_run_dir !== undefined) {
    if (value.target_run_dir !== null) {
      if (
        typeof value.target_run_dir !== "string" ||
        !isValidRunDir(value.target_run_dir)
      ) {
        return null;
      }
    }
    parsed.target_run_dir =
      value.target_run_dir === null ? null : value.target_run_dir;
  }

  if (value.exclude_nsfw_in_session !== undefined) {
    if (typeof value.exclude_nsfw_in_session !== "boolean") return null;
    parsed.exclude_nsfw_in_session = value.exclude_nsfw_in_session;
  }

  if (value.shown_image_keys !== undefined) {
    const keys = parseStringArray(
      value.shown_image_keys,
      (item) => parseStableImageId(item) !== null,
    );
    if (!keys) return null;
    parsed.shown_image_keys = keys;
  }

  if (value.shown_style_keys !== undefined) {
    const keys = parseStringArray(value.shown_style_keys, isStyleKey);
    if (!keys) return null;
    parsed.shown_style_keys = keys;
  }

  if (value.shown_subject_keys !== undefined) {
    const keys = parseStringArray(
      value.shown_subject_keys,
      (item) => item.length > 0,
    );
    if (!keys) return null;
    parsed.shown_subject_keys = keys;
  }

  if (value.last_subject_key !== undefined) {
    if (value.last_subject_key !== null) {
      if (
        typeof value.last_subject_key !== "string" ||
        value.last_subject_key.length === 0 ||
        value.last_subject_key.length > MAX_STRING_LENGTH
      ) {
        return null;
      }
    }
    parsed.last_subject_key =
      value.last_subject_key === null ? null : value.last_subject_key;
  }

  if (value.model_appearances !== undefined) {
    if (!isRecord(value.model_appearances)) return null;
    const entries = Object.entries(value.model_appearances);
    if (entries.length > MAX_LIST_ITEMS) return null;
    const appearances: Record<string, number> = {};
    for (const [runDir, count] of entries) {
      if (!isValidRunDir(runDir) || !isNonNegativeInteger(count)) {
        return null;
      }
      appearances[runDir] = count;
    }
    parsed.model_appearances = appearances;
  }

  if (value.group_index !== undefined) {
    if (!isNonNegativeInteger(value.group_index)) return null;
    parsed.group_index = value.group_index;
  }

  return parsed;
}

export async function POST(request: Request): Promise<Response> {
  const rawBody: unknown = await request.json().catch(() => null);
  const body = parseDrawBody(rawBody);
  if (!body) {
    return jsonError(400, "Invalid blind test draw payload");
  }

  try {
    const payload = await drawBlindTestGroup(request, body);
    return Response.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[api/blind-test/draw]", error);
    return jsonError(500, "Failed to draw blind test group");
  }
}
