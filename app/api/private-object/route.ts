import { getCloudflareContext } from "@opennextjs/cloudflare";

import { isNsfwEnabled } from "@/lib/env/public";
import {
  addAdvanceKeyProofsToRowManifest,
  authorizePrivateObjectRequest,
  buildTransformedRowEtag,
  PRIVATE_ROW_CACHE_VERSION,
} from "@/lib/private-object-access";
import { PRIVATE_OBJECT_PROOF_QUERY_PARAM } from "@/lib/private-object-constants";
import { writeR2HttpMetadata } from "@/lib/r2-response";
import {
  createRunAdvanceKeyProof,
  verifyRunAdvanceKeyProof,
  verifyRunMediaGrant,
} from "@/lib/run-media-grant";
import { buildPrivateObjectCacheUrl } from "@/lib/style-comparison";

export const runtime = "nodejs";

function jsonError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const key = url.searchParams.get("key")?.trim();
    const grant = url.searchParams.get("grant")?.trim();
    const proof =
      url.searchParams.get(PRIVATE_OBJECT_PROOF_QUERY_PARAM)?.trim() || null;
    if (!key || !grant) {
      return jsonError(400, "Invalid private object request");
    }

    const claims = verifyRunMediaGrant(grant);
    if (!claims) {
      return jsonError(403, "Access denied");
    }
    const access = authorizePrivateObjectRequest({
      key,
      claims,
      nsfwEnabled: isNsfwEnabled(),
      proofToken: proof,
      verifyProof: verifyRunAdvanceKeyProof,
    });
    if (!access.allowed) {
      return jsonError(403, "Access denied");
    }

    const { env, ctx } = getCloudflareContext();
    const cacheStorage = (globalThis as typeof globalThis & {
      caches?: { default?: Cache };
    }).caches;
    const edgeCache = cacheStorage?.default;
    const cacheRequest = new Request(
      buildPrivateObjectCacheUrl(
        request.url,
        access.transformRowManifest ? PRIVATE_ROW_CACHE_VERSION : undefined,
      ),
    );

    // Authorization (grant, key scope and closed-mode proof) is deliberately
    // completed before this lookup. The cache key omits grant/proof.
    if (edgeCache) {
      const cached = await edgeCache.match(cacheRequest);
      if (cached) {
        const ifNoneMatch = request.headers.get("If-None-Match");
        const cachedEtag = cached.headers.get("ETag");
        if (ifNoneMatch && cachedEtag && ifNoneMatch === cachedEtag) {
          const headers = new Headers();
          headers.set("ETag", cachedEtag);
          return new Response(null, { status: 304, headers });
        }
        return cached;
      }
    }

    const object = await env.R2_PRIVATE_BUCKET.get(key);
    if (!object) {
      return jsonError(404, "Object not found");
    }

    let responseBody: BodyInit = object.body;
    let responseEtag = object.httpEtag;
    let responseContentLength = object.size;
    if (access.transformRowManifest) {
      const transformed = addAdvanceKeyProofsToRowManifest(
        await object.text(),
        {
          runDir: claims.run_dir,
          releaseId: claims.release_id,
          signProof: (proofClaims) => createRunAdvanceKeyProof(proofClaims),
        },
      );
      if (!transformed.ok) {
        return jsonError(403, "Access denied");
      }
      responseBody = transformed.json;
      responseContentLength = new TextEncoder().encode(
        transformed.json,
      ).byteLength;
      responseEtag = buildTransformedRowEtag(object.httpEtag);
    }

    const ifNoneMatch = request.headers.get("If-None-Match");
    if (ifNoneMatch && ifNoneMatch === responseEtag) {
      const headers = new Headers();
      headers.set("ETag", responseEtag);
      return new Response(null, { status: 304, headers });
    }

    const headers = new Headers();
    writeR2HttpMetadata(headers, object);
    if (access.transformRowManifest && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const isJson = key.endsWith(".json");
    // 边缘缓存响应本身不带 grant；每次请求都先验证有效 grant 与 proof。
    // 同一 release 的 URL 一致，内容响应跨用户复用；
    // max-age 较短让浏览器在 SWR 窗口内主动重验证，避免持有过于陈旧的图。
    headers.set(
      "Cache-Control",
      isJson
        ? "max-age=300, s-maxage=82800"
        : "max-age=3600, s-maxage=82800, stale-while-revalidate=86400",
    );
    headers.set("Content-Length", String(responseContentLength));
    headers.set("ETag", responseEtag);
    const response = new Response(responseBody, { status: 200, headers });
    if (edgeCache) {
      // Cache API writes are intentionally detached from the response path.
      ctx.waitUntil(edgeCache.put(cacheRequest, response.clone()));
    }
    return response;
  } catch (error) {
    console.error("[api/private-object]", error);
    return jsonError(500, "Failed to load private object");
  }
}
