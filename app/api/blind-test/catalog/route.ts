import { getBlindCatalog } from "@/lib/blind-test/server-data";

export const runtime = "nodejs";

function jsonError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request): Promise<Response> {
  try {
    const payload = await getBlindCatalog(request);
    return Response.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[api/blind-test/catalog]", error);
    return jsonError(500, "Failed to load blind test catalog");
  }
}
