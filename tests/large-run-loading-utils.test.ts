import assert from "node:assert/strict";
import test from "node:test";

import {
  BoundedRowCache,
  GLOBAL_ROW_CACHE_MAX_ENTRIES,
  INSTANCE_ROW_CACHE_MAX_ENTRIES,
  MAX_PREFETCH_QUEUE_BUDGET,
  ROW_PREFETCH_WINDOW,
  planViewportRowRequests,
} from "../components/comfyui/row-cache-lru";
import {
  BoundedObjectUrlStore,
  MAX_PRIVATE_OBJECT_URL_CACHE,
} from "../components/comfyui/use-renderable-variant-source";
import { SceneRequestGuard } from "../components/comfyui/use-scene-request-guard";

test("BoundedRowCache enforces capacity and evicts least recently used entries", () => {
  const cache = new BoundedRowCache<string, number>(3);
  cache.set("a", 1);
  cache.set("b", 2);
  cache.set("c", 3);
  assert.equal(cache.size, 3);

  cache.set("d", 4);
  assert.equal(cache.size, 3);
  assert.equal(cache.has("a"), false);
  assert.equal(cache.has("b"), true);
  assert.equal(cache.has("c"), true);
  assert.equal(cache.has("d"), true);
});

test("BoundedRowCache get refreshes LRU order while peek does not", () => {
  const cache = new BoundedRowCache<string, number>(3);
  cache.set("a", 1);
  cache.set("b", 2);
  cache.set("c", 3);

  assert.equal(cache.get("a"), 1);
  cache.set("d", 4);
  assert.equal(cache.has("b"), false);
  assert.equal(cache.has("a"), true);

  const peekCache = new BoundedRowCache<string, number>(3);
  peekCache.set("x", 1);
  peekCache.set("y", 2);
  peekCache.set("z", 3);
  assert.equal(peekCache.peek("x"), 1);
  peekCache.set("w", 4);
  assert.equal(peekCache.has("x"), false);
  assert.equal(peekCache.has("y"), true);
});

test("BoundedRowCache protectedKeys prevent protected entries from eviction", () => {
  const cache = new BoundedRowCache<string, number>(2);
  cache.set("a", 1);
  cache.set("b", 2);
  cache.set("c", 3, new Set(["a"]));
  assert.equal(cache.size, 2);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("c"), true);
  assert.equal(cache.has("b"), false);
});

test("BoundedRowCache prune drops unprotected entries and exposes iterators", () => {
  const cache = new BoundedRowCache<string, number>(5);
  cache.set("a", 1);
  cache.set("b", 2);
  cache.set("c", 3);
  cache.prune(new Set(["a", "c"]));
  assert.equal(cache.size, 2);
  assert.deepEqual([...cache.keys()], ["a", "c"]);
  assert.deepEqual([...cache.values()], [1, 3]);
  assert.deepEqual(
    [...cache.entries()].map(([key, value]) => [key, value]),
    [
      ["a", 1],
      ["c", 3],
    ],
  );

  assert.equal(cache.delete("a"), true);
  assert.equal(cache.delete("a"), false);
  cache.clear();
  assert.equal(cache.size, 0);
});

test("BoundedObjectUrlStore evicts least recently used entries and revokes evicted object URLs", () => {
  const revoked: string[] = [];
  const store = new BoundedObjectUrlStore(2, (url) => revoked.push(url));
  assert.equal(MAX_PRIVATE_OBJECT_URL_CACHE, 160);

  store.set("a", "blob:a");
  store.set("b", "blob:b");
  assert.equal(store.size, 2);

  // get 命中刷新 LRU 顺序，使 a 成为最近使用、b 成为最旧。
  assert.equal(store.get("a"), "blob:a");
  store.set("c", "blob:c");
  assert.equal(store.size, 2);
  assert.equal(store.has("a"), true);
  assert.equal(store.has("b"), false);
  assert.equal(store.has("c"), true);
  assert.deepEqual(revoked, ["blob:b"]);

  assert.equal(store.peek("a"), "blob:a");
  assert.equal(store.delete("a"), true);
  assert.equal(store.has("a"), false);
  assert.deepEqual(revoked, ["blob:b", "blob:a"]);
});

test("BoundedObjectUrlStore protects active references from eviction until released", () => {
  const revoked: string[] = [];
  const store = new BoundedObjectUrlStore(2, (url) => revoked.push(url));
  store.set("a", "blob:a");
  store.set("b", "blob:b");

  store.retain("a");
  store.retain("a");
  // a 虽是最旧但活跃，跳过它淘汰未活跃的 b。
  store.set("c", "blob:c");
  assert.equal(store.size, 2);
  assert.equal(store.has("a"), true);
  assert.equal(store.has("b"), false);
  assert.equal(store.has("c"), true);
  assert.deepEqual(revoked, ["blob:b"]);

  store.release("a");
  assert.equal(store.isActive("a"), true);
  store.release("a");
  assert.equal(store.isActive("a"), false);
  assert.equal(store.has("a"), true);

  const allActiveRevoked: string[] = [];
  const allActiveStore = new BoundedObjectUrlStore(2, (url) =>
    allActiveRevoked.push(url),
  );
  allActiveStore.set("x", "blob:x");
  allActiveStore.set("y", "blob:y");
  allActiveStore.retain("x");
  allActiveStore.retain("y");
  // 新旧条目全部活跃时，不淘汰任何活跃条目。
  allActiveStore.set("z", "blob:z");
  assert.equal(allActiveStore.size, 3);
  assert.deepEqual(allActiveRevoked, []);

  // 释放最旧活跃引用后立即收缩到上限并 revoke 被淘汰条目。
  allActiveStore.release("x");
  assert.equal(allActiveStore.size, 2);
  assert.equal(allActiveStore.has("x"), false);
  assert.equal(allActiveStore.has("y"), true);
  assert.equal(allActiveStore.has("z"), true);
  assert.deepEqual(allActiveRevoked, ["blob:x"]);

  allActiveStore.release("y");
  allActiveStore.release("y");
  assert.equal(allActiveStore.isActive("y"), false);
  assert.equal(allActiveStore.size, 2);
});

test("row cache limits and prefetch budget stay bounded constants", () => {
  assert.equal(GLOBAL_ROW_CACHE_MAX_ENTRIES, 240);
  assert.equal(INSTANCE_ROW_CACHE_MAX_ENTRIES, 160);
  assert.equal(ROW_PREFETCH_WINDOW, 2);
  assert.equal(MAX_PREFETCH_QUEUE_BUDGET, 4);
});

test("planViewportRowRequests plans only viewport and bounded neighbor prefetch", () => {
  const allYIndexes = Array.from({ length: 2500 }, (_, index) => index);
  const plan = planViewportRowRequests({
    visibleYIndexes: [1800],
    allYIndexes,
  });

  assert.deepEqual(plan.visible, [1800]);
  assert.deepEqual(new Set(plan.prefetch), new Set([1799, 1801, 1798, 1802]));
  assert.ok(plan.prefetch.length <= MAX_PREFETCH_QUEUE_BUDGET);
  assert.equal(plan.visible.length + plan.prefetch.length, 5);
  assert.equal(plan.protectedSet.has(1800), true);
  for (const yIndex of plan.prefetch) {
    assert.equal(plan.protectedSet.has(yIndex), true);
  }
  assert.equal(plan.protectedSet.size, 5);
});

test("planViewportRowRequests trims prefetch at run boundaries", () => {
  const allYIndexes = Array.from({ length: 2500 }, (_, index) => index);

  const first = planViewportRowRequests({
    visibleYIndexes: [0],
    allYIndexes,
  });
  assert.deepEqual(first.visible, [0]);
  assert.deepEqual(new Set(first.prefetch), new Set([1, 2]));

  const last = planViewportRowRequests({
    visibleYIndexes: [2499],
    allYIndexes,
  });
  assert.deepEqual(last.visible, [2499]);
  assert.deepEqual(new Set(last.prefetch), new Set([2498, 2497]));
});

test("planViewportRowRequests dedupes visible rows and respects maxPrefetch", () => {
  const allYIndexes = Array.from({ length: 100 }, (_, index) => index);
  const plan = planViewportRowRequests({
    visibleYIndexes: [10, 10, 11],
    allYIndexes,
    prefetchWindow: 3,
    maxPrefetch: 2,
  });

  assert.deepEqual(plan.visible, [10, 11]);
  assert.equal(plan.prefetch.length, 2);
  for (const yIndex of plan.prefetch) {
    assert.equal(plan.visible.includes(yIndex), false);
  }
  assert.equal(plan.protectedSet.size, 4);
});

test("SceneRequestGuard increments epoch on scene changes and rejects stale tokens", () => {
  const guard = new SceneRequestGuard(0, "scope-a");
  const tokenA = guard.createToken();
  assert.equal(guard.isTokenCurrent(tokenA), true);
  const initialEpoch = guard.getCurrentEpoch();

  assert.equal(guard.syncScene(0, "scope-a"), initialEpoch);

  guard.syncScene(1, "scope-a");
  const tokenB = guard.createToken();
  guard.syncScene(1, "scope-b");
  const tokenC = guard.createToken();

  assert.equal(guard.isTokenCurrent(tokenA), false);
  assert.equal(guard.isTokenCurrent(tokenB), false);
  assert.equal(guard.isTokenCurrent(tokenC), true);
  assert.equal(guard.getCurrentXIndex(), 1);
  assert.equal(guard.getCurrentScopeKey(), "scope-b");
  assert.ok(guard.getCurrentEpoch() > tokenB.epoch);
});

test("SceneRequestGuard rejects tokens with mismatched fields only", () => {
  const guard = new SceneRequestGuard(3, "scope");
  const token = guard.createToken();
  assert.equal(
    guard.isTokenCurrent({ ...token, xIndex: token.xIndex + 1 }),
    false,
  );
  assert.equal(
    guard.isTokenCurrent({ ...token, scopeKey: "other" }),
    false,
  );
  assert.equal(guard.isTokenCurrent({ ...token, epoch: token.epoch + 1 }), false);
  assert.equal(guard.isTokenCurrent(token), true);
});
