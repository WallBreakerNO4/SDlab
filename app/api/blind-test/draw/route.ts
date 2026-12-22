import { parseBlindDrawRequest } from "@/lib/blind-test/draw-request";
import {
  BlindTestInvalidTargetModelError,
  drawBlindTestGroup,
  replaceBlindTestSlot,
} from "@/lib/blind-test/server-data";

export const runtime = "nodejs";

function jsonError(status: number, message: string): Response {
  return Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request): Promise<Response> {
  const rawBody: unknown = await request.json().catch(() => null);
  const body = parseBlindDrawRequest(rawBody);
  if (!body) {
    return jsonError(400, "Invalid blind test draw payload");
  }

  try {
    const payload = body.replace_slot
      ? await replaceBlindTestSlot(request, body)
      : await drawBlindTestGroup(request, body);
    return Response.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof BlindTestInvalidTargetModelError) {
      return jsonError(400, "Invalid or unavailable target model");
    }
    console.error("[api/blind-test/draw]", error);
    return jsonError(500, "Failed to draw blind test group");
  }
}
