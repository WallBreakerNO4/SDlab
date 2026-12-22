import { resolveBlindTestImages } from "@/lib/blind-test/server-data";
import { parseBlindResolveRequest } from "@/lib/blind-test/types";

export const runtime = "nodejs";

function jsonError(status: number, message: string): Response {
  return Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request): Promise<Response> {
  const rawBody: unknown = await request.json().catch(() => null);
  const body = parseBlindResolveRequest(rawBody);
  if (!body) {
    return jsonError(400, "Invalid blind test resolve payload");
  }

  try {
    const payload = await resolveBlindTestImages(request, body);
    return Response.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[api/blind-test/resolve]", error);
    return jsonError(500, "Failed to resolve blind test images");
  }
}
