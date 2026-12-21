import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  isBlindResolveResponse,
  isBlindResolvedImageItem,
  parseBlindResolveRequest,
  resolveBlindResolvedImageItem,
  type BlindRawCellCandidate,
  type BlindResolveResponse,
  type BlindResolvedImageItem,
  type StableImageId,
} from "../lib/blind-test/types";
import { selectVisibleImageVariants } from "../lib/blind-test/visibility";

const VALID_STABLE_ID: StableImageId = {
  run_dir: "run-a",
  y_index: 1,
  x_index: 2,
  batch_index: 0,
  cache_key: "cache-display-1",
};

test("parseBlindResolveRequest 接受合法 StableImageId[] 与可选 NSFW 收窄开关", () => {
  assert.deepEqual(
    parseBlindResolveRequest({ images: [VALID_STABLE_ID] }),
    { images: [VALID_STABLE_ID] },
  );
  assert.deepEqual(
    parseBlindResolveRequest({
      images: [VALID_STABLE_ID],
      exclude_nsfw_in_session: true,
    }),
    {
      images: [VALID_STABLE_ID],
      exclude_nsfw_in_session: true,
    },
  );
  assert.deepEqual(parseBlindResolveRequest({ images: [] }), { images: [] });
});

test("parseBlindResolveRequest 拒绝非法载荷、超上限与脏 StableImageId", () => {
  assert.equal(parseBlindResolveRequest(null), null);
  assert.equal(parseBlindResolveRequest([]), null);
  assert.equal(parseBlindResolveRequest({}), null);
  assert.equal(parseBlindResolveRequest({ images: "not-array" }), null);
  assert.equal(
    parseBlindResolveRequest({
      images: [VALID_STABLE_ID],
      exclude_nsfw_in_session: "true",
    }),
    null,
  );
  assert.equal(
    parseBlindResolveRequest(
      { images: [VALID_STABLE_ID, VALID_STABLE_ID] },
      1,
    ),
    null,
  );
  assert.equal(
    parseBlindResolveRequest({
      images: Array.from({ length: 101 }, () => VALID_STABLE_ID),
    }),
    null,
  );

  const badIds: unknown[] = [
    { ...VALID_STABLE_ID, run_dir: "Invalid Run" },
    { ...VALID_STABLE_ID, run_dir: "../escape" },
    { ...VALID_STABLE_ID, y_index: -1 },
    { ...VALID_STABLE_ID, cache_key: "" },
    { ...VALID_STABLE_ID, cache_key: "bad:key" },
    { ...VALID_STABLE_ID, grant: "secret-grant" },
    { ...VALID_STABLE_ID, proof: "secret-proof" },
    { ...VALID_STABLE_ID, display_url: "https://example.com/leak.webp" },
    { y_index: 1, x_index: 2, batch_index: 0, cache_key: "cache-display-1" },
    "not-an-object",
  ];
  for (const badId of badIds) {
    assert.equal(
      parseBlindResolveRequest({ images: [badId] }),
      null,
      `应拒绝非法 StableImageId: ${JSON.stringify(badId)}`,
    );
  }
});

const AVAILABLE_ITEM: BlindResolvedImageItem = {
  status: "available",
  stable_id: VALID_STABLE_ID,
  image: {
    display_url: "/api/public-object?key=runs/run-a/display.webp",
    thumb_url: null,
    width: 512,
    height: 768,
    blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
    is_private: false,
  },
};

const UNAVAILABLE_ITEM: BlindResolvedImageItem = {
  status: "unavailable",
  stable_id: VALID_STABLE_ID,
  reason: "permission_or_not_found",
};

test("isBlindResolvedImageItem 接受合法 available/unavailable 响应项", () => {
  assert.equal(isBlindResolvedImageItem(AVAILABLE_ITEM), true);
  assert.equal(
    isBlindResolvedImageItem({
      ...AVAILABLE_ITEM,
      image: { ...AVAILABLE_ITEM.image, thumb_url: "/thumb.webp", is_private: true },
    }),
    true,
  );
  assert.equal(isBlindResolvedImageItem(UNAVAILABLE_ITEM), true);
});

test("isBlindResolvedImageItem 拒绝来源泄漏字段与非法 reason/多余字段", () => {
  assert.equal(isBlindResolvedImageItem(null), false);
  assert.equal(isBlindResolvedImageItem([]), false);
  assert.equal(
    isBlindResolvedImageItem({ ...AVAILABLE_ITEM, status: "other" }),
    false,
  );
  for (const leakKey of [
    "model_name",
    "artist_label",
    "prompt",
    "subject_label",
    "style_key",
    "run_dir",
    "combo_id",
  ]) {
    assert.equal(
      isBlindResolvedImageItem({ ...AVAILABLE_ITEM, [leakKey]: "leak" }),
      false,
      `available 项应拒绝顶层泄漏键 ${leakKey}`,
    );
    assert.equal(
      isBlindResolvedImageItem({
        ...AVAILABLE_ITEM,
        image: { ...AVAILABLE_ITEM.image, [leakKey]: "leak" },
      }),
      false,
      `available.image 应拒绝泄漏键 ${leakKey}`,
    );
  }
  assert.equal(
    isBlindResolvedImageItem({
      ...AVAILABLE_ITEM,
      image: { ...AVAILABLE_ITEM.image, display_url: "" },
    }),
    false,
  );
  assert.equal(
    isBlindResolvedImageItem({
      ...AVAILABLE_ITEM,
      stable_id: { ...VALID_STABLE_ID, grant: "secret-grant" },
    }),
    false,
  );
  assert.equal(
    isBlindResolvedImageItem({
      status: "unavailable",
      stable_id: VALID_STABLE_ID,
    }),
    false,
  );
  assert.equal(
    isBlindResolvedImageItem({
      ...UNAVAILABLE_ITEM,
      reason: "not_found",
    }),
    false,
  );
  assert.equal(
    isBlindResolvedImageItem({ ...UNAVAILABLE_ITEM, extra: true }),
    false,
  );
  assert.equal(
    isBlindResolvedImageItem({ ...UNAVAILABLE_ITEM, status: "available" }),
    false,
  );
});

test("isBlindResolveResponse 校验顶层白名单与 items 项", () => {
  const valid: BlindResolveResponse = {
    viewer_variant: "auth_sfw",
    items: [AVAILABLE_ITEM, UNAVAILABLE_ITEM],
  };
  assert.equal(isBlindResolveResponse(valid), true);
  assert.equal(
    isBlindResolveResponse({ viewer_variant: "public", items: [] }),
    true,
  );
  assert.equal(isBlindResolveResponse(null), false);
  assert.equal(
    isBlindResolveResponse({ viewer_variant: "guest", items: [] }),
    false,
  );
  assert.equal(
    isBlindResolveResponse({ viewer_variant: "public", items: "bad" }),
    false,
  );
  assert.equal(
    isBlindResolveResponse({
      viewer_variant: "public",
      items: [AVAILABLE_ITEM, { ...AVAILABLE_ITEM, prompt: "leak" }],
    }),
    false,
  );
  assert.equal(
    isBlindResolveResponse({ ...valid, model_name: "leak" }),
    false,
  );
});

function makeCandidate(
  overrides: Partial<BlindRawCellCandidate> = {},
): BlindRawCellCandidate {
  return {
    run_dir: "run-a",
    model_name: "Secret Model Name",
    style_key: "col:1",
    y_index: 1,
    x_index: 2,
    batch_index: 0,
    subject_key: "desc:secret-subject",
    subject_label: { zh: "秘密题材", en: "Secret Subject" },
    category: "normal",
    width: 512,
    height: 768,
    blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
    thumb_webp: {
      bucket: "public",
      key: "runs/run-a/sha256/aa/hash1/thumb_webp.webp",
      cache_key: "cache-thumb-1",
    },
    thumb_avif: null,
    display_webp: {
      bucket: "public",
      key: "runs/run-a/sha256/aa/hash1/display_webp.webp",
      cache_key: "cache-display-1",
    },
    display_avif: null,
    ...overrides,
  };
}

function resolveWithVisibility(
  stableId: StableImageId,
  candidate: BlindRawCellCandidate | null,
  visibility: "public" | "auth_sfw" | "auth_nsfw",
  options: { hasRunInfo?: boolean } = {},
): BlindResolvedImageItem {
  const selected = candidate
    ? selectVisibleImageVariants(candidate, visibility)
    : null;
  return resolveBlindResolvedImageItem(
    stableId,
    {
      candidate,
      hasRunInfo: options.hasRunInfo ?? true,
      selected,
    },
    (_candidate, ref) => `/media/${ref.key}`,
  );
}

test("resolveBlindResolvedImageItem 按当前可见性返回 available 匿名图片项", () => {
  const candidate = makeCandidate();
  const item = resolveWithVisibility(
    VALID_STABLE_ID,
    candidate,
    "public",
  );
  assert.deepEqual(item, {
    status: "available",
    stable_id: VALID_STABLE_ID,
    image: {
      display_url:
        "/media/runs/run-a/sha256/aa/hash1/display_webp.webp",
      thumb_url: "/media/runs/run-a/sha256/aa/hash1/thumb_webp.webp",
      width: 512,
      height: 768,
      blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
      is_private: false,
    },
  });
  assert.equal(isBlindResolvedImageItem(item), true);
  const serialized = JSON.stringify(item);
  for (const forbidden of [
    "Secret Model Name",
    "col:1",
    "秘密题材",
    "Secret Subject",
    "desc:secret-subject",
    "model_name",
    "style_key",
    "subject_label",
    "artist_label",
    "prompt",
  ]) {
    assert.equal(
      serialized.includes(forbidden),
      false,
      `resolve available 响应不应泄露 ${forbidden}`,
    );
  }
});

test("resolveBlindResolvedImageItem 对权限不足、NSFW 关闭与游客私有图统一返回不可用", () => {
  const nsfwCandidate = makeCandidate({ category: "nsfw" });
  const publicNsfw = resolveWithVisibility(
    VALID_STABLE_ID,
    nsfwCandidate,
    "public",
  );
  assert.deepEqual(publicNsfw, {
    status: "unavailable",
    stable_id: VALID_STABLE_ID,
    reason: "permission_or_not_found",
  });

  const sfwNsfw = resolveWithVisibility(
    VALID_STABLE_ID,
    nsfwCandidate,
    "auth_sfw",
  );
  assert.equal(sfwNsfw.status, "unavailable");

  const nsfwVisible = resolveWithVisibility(
    VALID_STABLE_ID,
    nsfwCandidate,
    "auth_nsfw",
  );
  assert.equal(nsfwVisible.status, "available");

  const advanceCandidate = makeCandidate({ category: "advance" });
  assert.equal(
    resolveWithVisibility(VALID_STABLE_ID, advanceCandidate, "public").status,
    "unavailable",
  );
  assert.equal(
    resolveWithVisibility(VALID_STABLE_ID, advanceCandidate, "auth_sfw")
      .status,
    "available",
  );

  const privateCandidate = makeCandidate({
    display_webp: {
      bucket: "private",
      key: "runs/run-a/sha256/aa/hash1/display_webp.webp",
      cache_key: "cache-display-1",
    },
  });
  assert.equal(
    resolveWithVisibility(VALID_STABLE_ID, privateCandidate, "public").status,
    "unavailable",
  );
  const privateVisible = resolveWithVisibility(
    VALID_STABLE_ID,
    privateCandidate,
    "auth_sfw",
  );
  assert.equal(privateVisible.status, "available");
  if (privateVisible.status === "available") {
    assert.equal(privateVisible.image.is_private, true);
  }
});

test("resolveBlindResolvedImageItem 对缺失候选、缺失 run、cache_key 变更与坐标不符返回不可用", () => {
  const candidate = makeCandidate();
  const cases: Array<{
    name: string;
    stableId: StableImageId;
    candidate: BlindRawCellCandidate | null;
    hasRunInfo?: boolean;
  }> = [
    {
      name: "缺失候选",
      stableId: VALID_STABLE_ID,
      candidate: null,
    },
    {
      name: "缺失已发布 run",
      stableId: VALID_STABLE_ID,
      candidate,
      hasRunInfo: false,
    },
    {
      name: "cache_key 已变更",
      stableId: { ...VALID_STABLE_ID, cache_key: "cache-display-stale" },
      candidate,
    },
    {
      name: "坐标不符",
      stableId: { ...VALID_STABLE_ID, x_index: 9 },
      candidate,
    },
  ];
  for (const testCase of cases) {
    const item = resolveWithVisibility(
      testCase.stableId,
      testCase.candidate,
      "public",
      { hasRunInfo: testCase.hasRunInfo ?? true },
    );
    assert.deepEqual(
      item,
      {
        status: "unavailable",
        stable_id: testCase.stableId,
        reason: "permission_or_not_found",
      },
      `应返回统一不可用原因: ${testCase.name}`,
    );
  }
});

test("resolve Route Handler 契约：nodejs runtime、no-store、输入校验与固定短错误", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const source = readFileSync(
    path.join(root, "app/api/blind-test/resolve/route.ts"),
    "utf8",
  );

  assert.match(source, /export const runtime = "nodejs";/);
  assert.match(source, /export async function POST\(request: Request\)/);
  assert.match(source, /Cache-Control["']?:\s*["']no-store["']/);
  assert.match(source, /parseBlindResolveRequest\(rawBody\)/);
  assert.match(
    source,
    /Invalid blind test resolve payload/,
  );
  assert.match(source, /resolveBlindTestImages\(request, body\)/);
  assert.match(source, /console\.error\("\[api\/blind-test\/resolve\]", error\)/);
  assert.doesNotMatch(source, /stack|error\.message/);
});

test("server-data 契约：resolveBlindTestImages 复用当前可见性与不可用原因，揭晓亲选图不替换", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const source = readFileSync(
    path.join(root, "lib/blind-test/server-data.ts"),
    "utf8",
  );
  const revealMediaSource = readFileSync(
    path.join(root, "lib/blind-test/reveal-media.ts"),
    "utf8",
  );

  assert.match(source, /export async function resolveBlindTestImages\(/);
  assert.match(source, /body\.exclude_nsfw_in_session === true/);
  assert.match(source, /loadBlindSourceData\(\s*supabase,\s*viewer\.viewerVariant,\s*scopeRunDirs/);
  assert.match(source, /selectVisibleImageVariants\(candidate, viewer\.viewerVariant\)/);
  assert.match(source, /resolveBlindResolvedImageItem\(/);
  assert.match(source, /isBlindResolvedImageItem\(item\)/);
  assert.match(
    revealMediaSource,
    /unavailable_reason:\s*"permission_or_not_found"/,
  );
  assert.match(
    revealMediaSource,
    /pickedImages\.push\(unavailableSampleImage\(pickedStableId\)\)/,
  );
  assert.match(
    revealMediaSource,
    /pickedImages\.push\(unavailableSampleImage\(pickedStableId\)\);\s*continue;\s*\}\s*const sample = buildImage\(candidate\);/,
  );
  assert.match(
    revealMediaSource,
    /if \(!sample\) \{\s*pickedImages\.push\(unavailableSampleImage\(pickedStableId\)\);\s*continue;\s*\}/,
  );
});
