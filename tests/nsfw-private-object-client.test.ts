import assert from "node:assert/strict";
import test from "node:test";

import {
  clearComparisonRowCache,
  fetchComparisonRow,
} from "../components/favorites/comparison-loader";
import { normalizeRowPayload } from "../components/comfyui/virtual-grid-utils";
import { PRIVATE_ROW_CACHE_VERSION } from "../lib/private-object-constants";
import { privateObjectProxyUrl } from "../lib/r2-url";
import { buildPrivateObjectCacheUrl } from "../lib/style-comparison";

const KEY = "runs/run-1/sha256/aa/hash/thumb_webp.webp";

test("private proxy URL carries advance proof and cache version as query params", () => {
  assert.equal(
    privateObjectProxyUrl(KEY, "grant-token"),
    "/api/private-object?key=runs%2Frun-1%2Fsha256%2Faa%2Fhash%2Fthumb_webp.webp&grant=grant-token",
  );

  const url = new URL(
    privateObjectProxyUrl(KEY, "grant-token", {
      proof: "proof-token",
      cacheVersion: PRIVATE_ROW_CACHE_VERSION,
    }),
    "http://localhost",
  );
  assert.equal(url.searchParams.get("key"), KEY);
  assert.equal(url.searchParams.get("grant"), "grant-token");
  assert.equal(url.searchParams.get("proof"), "proof-token");
  assert.equal(url.searchParams.get("cv"), PRIVATE_ROW_CACHE_VERSION);
});

test("private object shared cache URL strips grant and proof but can version rows", () => {
  const requestUrl =
    "https://example.test/api/private-object?key=runs%2Frun-1%2Fthumb.webp&grant=secret&proof=private-proof&cv=client-cv";

  assert.equal(
    buildPrivateObjectCacheUrl(requestUrl),
    "https://example.test/api/private-object?key=runs%2Frun-1%2Fthumb.webp",
  );
  assert.equal(
    buildPrivateObjectCacheUrl(requestUrl, PRIVATE_ROW_CACHE_VERSION),
    `https://example.test/api/private-object?key=runs%2Frun-1%2Fthumb.webp&cv=${PRIVATE_ROW_CACHE_VERSION}`,
  );
});

test("row normalization preserves the private key proof for advance items", () => {
  const raw = {
    run_dir: "run-1",
    y_index: 2,
    cells: [
      {
        x_index: 0,
        y_index: 2,
        items: [
          {
            batch_index: 0,
            category: "advance",
            width: 832,
            height: 1216,
            blurhash: null,
            meta: {},
            thumb: {
              webp: {
                bucket: "private",
                cache_key: "thumb-cache",
                key: KEY,
              },
            },
            display: null,
            private_key_proof: "proof-token",
          },
          {
            batch_index: 1,
            category: "advance",
            width: 832,
            height: 1216,
            blurhash: null,
            meta: {},
            thumb: {
              webp: {
                bucket: "private",
                cache_key: "thumb-cache-2",
                key: KEY,
              },
            },
            display: null,
            private_key_proof: 123,
          },
        ],
      },
    ],
  };
  const normalized = normalizeRowPayload(raw, 2);
  const items = normalized?.cells[0]?.items ?? [];
  assert.equal(items[0]?.private_key_proof, "proof-token");
  assert.equal(items[1]?.private_key_proof, null);
});

test("comparison row fetch versions the proxy/cache path only when NSFW is disabled", async () => {
  const previous = process.env.NEXT_PUBLIC_NSFW_ENABLED;
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  const rowPayload = {
    run_dir: "run-1",
    y_index: 2,
    cells: [
      {
        x_index: 0,
        y_index: 2,
        items: [
          {
            batch_index: 0,
            category: "advance",
            width: 1,
            height: 1,
            blurhash: null,
            meta: {},
            thumb: {
              webp: {
                bucket: "private",
                cache_key: "thumb-cache",
                key: KEY,
              },
            },
            display: null,
            private_key_proof: "proof-token",
          },
        ],
      },
    ],
  };
  globalThis.fetch = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(JSON.stringify(rowPayload), { status: 200 });
  }) as typeof fetch;

  try {
    process.env.NEXT_PUBLIC_NSFW_ENABLED = "false";
    clearComparisonRowCache();
    const disabledRow = await fetchComparisonRow(
      "run-1",
      "release-1",
      "auth_sfw",
      "grant-token",
      2,
    );
    const disabledUrl = new URL(urls[0]!, "http://localhost");
    assert.equal(disabledUrl.searchParams.get("cv"), PRIVATE_ROW_CACHE_VERSION);
    assert.equal(disabledUrl.searchParams.get("proof"), null);
    assert.equal(
      disabledRow?.cells[0]?.items[0]?.private_key_proof,
      "proof-token",
    );
    await fetchComparisonRow(
      "run-1",
      "release-1",
      "auth_sfw",
      "grant-token",
      2,
    );
    assert.equal(urls.length, 1);

    process.env.NEXT_PUBLIC_NSFW_ENABLED = "true";
    clearComparisonRowCache();
    await fetchComparisonRow("run-1", "release-1", "auth_sfw", "grant-token", 2);
    assert.equal(urls.length, 2);
    assert.equal(
      new URL(urls[1]!, "http://localhost").searchParams.get("cv"),
      null,
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) {
      delete process.env.NEXT_PUBLIC_NSFW_ENABLED;
    } else {
      process.env.NEXT_PUBLIC_NSFW_ENABLED = previous;
    }
  }
});
