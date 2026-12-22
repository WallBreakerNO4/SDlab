import { isValidRunDir } from "@/lib/comfyui-types";
import { revealBlindTestCombos } from "@/lib/blind-test/server-data";
import {
  isStableImageId,
  makeComboId,
  type BlindRankedCombo,
  type BlindRevealRequest,
} from "@/lib/blind-test/types";
import { isStyleKey } from "@/lib/style-favorites";

export const runtime = "nodejs";

const MAX_REVEAL_COMBOS = 1000;
const MAX_PICKED_IMAGES = 1000;
const MAX_SUBJECT_KEYS = 1000;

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

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseRankedCombo(value: unknown): BlindRankedCombo | null {
  if (!isRecord(value)) return null;
  const {
    combo_id,
    run_dir,
    style_key,
    y_index,
    selected_subject_keys,
    selected_subject_count,
    selected_count,
    shown_count,
    selection_rate,
    first_selected_order,
    picked_images,
  } = value;

  if (
    typeof combo_id !== "string" ||
    typeof run_dir !== "string" ||
    !isValidRunDir(run_dir) ||
    !isStyleKey(style_key) ||
    combo_id !== makeComboId(run_dir, style_key) ||
    !isNonNegativeInteger(y_index) ||
    !Array.isArray(selected_subject_keys) ||
    selected_subject_keys.length > MAX_SUBJECT_KEYS ||
    !selected_subject_keys.every(
      (item) => typeof item === "string" && item.length > 0,
    ) ||
    !isNonNegativeInteger(selected_subject_count) ||
    !isNonNegativeInteger(selected_count) ||
    !isNonNegativeInteger(shown_count) ||
    !isFiniteNumber(selection_rate) ||
    !isFiniteNumber(first_selected_order) ||
    !Array.isArray(picked_images) ||
    picked_images.length > MAX_PICKED_IMAGES ||
    !picked_images.every(isStableImageId)
  ) {
    return null;
  }

  return {
    combo_id,
    run_dir,
    style_key,
    y_index,
    selected_subject_keys: selected_subject_keys as string[],
    selected_subject_count,
    selected_count,
    shown_count,
    selection_rate,
    first_selected_order,
    picked_images,
  };
}

function parseRevealBody(value: unknown): BlindRevealRequest | null {
  if (!isRecord(value)) return null;
  if (
    !Array.isArray(value.combos) ||
    value.combos.length > MAX_REVEAL_COMBOS
  ) {
    return null;
  }
  let excludeNsfwInSession = false;
  if (value.exclude_nsfw_in_session !== undefined) {
    if (typeof value.exclude_nsfw_in_session !== "boolean") return null;
    excludeNsfwInSession = value.exclude_nsfw_in_session;
  }
  const combos: BlindRankedCombo[] = [];
  for (const raw of value.combos) {
    const combo = parseRankedCombo(raw);
    if (!combo) return null;
    combos.push(combo);
  }
  return {
    combos,
    exclude_nsfw_in_session: excludeNsfwInSession,
  };
}

export async function POST(request: Request): Promise<Response> {
  const rawBody: unknown = await request.json().catch(() => null);
  const body = parseRevealBody(rawBody);
  if (!body) {
    return jsonError(400, "Invalid blind test reveal payload");
  }

  try {
    const payload = await revealBlindTestCombos(request, body);
    return Response.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[api/blind-test/reveal]", error);
    return jsonError(500, "Failed to reveal blind test results");
  }
}
