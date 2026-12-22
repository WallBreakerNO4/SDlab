import assert from "node:assert/strict";
import test from "node:test";

import {
  BLIND_GUEST_HANDOFF_TTL_MS,
  BLIND_PENDING_FAVORITE_TTL_MS,
  createPersistedInProgressFromFlow,
  createPersistedRevealedResult,
  getGuestRevealHandoffStorageKey,
  getLastRevealedStorageKey,
  getPendingFavoriteStorageKey,
  loadInProgressSession,
  loadLastRevealedResult,
  resolveBlindStorageIdentity,
  saveInProgressSession,
  savePendingFavoriteIntent,
  type PersistedBlindRevealedResult,
  type PendingFavoriteIntent,
  type StorageLike,
} from "../lib/blind-test/storage";
import { createInitialBlindSession } from "../lib/blind-test/session";
import {
  GUEST_STORAGE_IDENTITY,
  clearGuestPendingFavoriteIntent,
  consumeGuestResultHandoffForUser,
  createPendingFavoriteIntent,
  executeGuestPendingFavoriteIntent,
  formatArtistsForGuestCopy,
  loadGuestPendingFavoriteIntent,
  resolvePendingFavoriteExecution,
  stageGuestFavoriteIntent,
  stageGuestResultHandoff,
} from "../lib/blind-test/guest-handoff";

class MemoryStorage implements StorageLike {
  private readonly entries = new Map<string, string>();

  getItem(key: string): string | null {
    return this.entries.has(key) ? (this.entries.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    this.entries.set(key, value);
  }

  removeItem(key: string): void {
    this.entries.delete(key);
  }

  raw(key: string): string | null {
    return this.getItem(key);
  }
}

class FailingStorage extends MemoryStorage {
  constructor(private readonly failPattern: RegExp) {
    super();
  }

  override setItem(key: string, value: string): void {
    if (this.failPattern.test(key)) {
      throw new Error("quota_exceeded");
    }
    super.setItem(key, value);
  }
}

function makeClock(start = 1_700_000_000_000) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

function makeRevealedResult(
  overrides: Partial<PersistedBlindRevealedResult> = {},
): PersistedBlindRevealedResult {
  const revealedAt = overrides.revealed_at ?? 1_700_000_000_000;
  return createPersistedRevealedResult(
    {
      sessionId: overrides.session_id ?? "s-t13",
      revealedAt,
      mode: overrides.mode ?? "free",
      targetRunDir: overrides.target_run_dir ?? null,
      excludeNsfwInSession: overrides.exclude_nsfw_in_session ?? false,
      completedGroupsCount: overrides.completed_groups_count ?? 1,
      effectiveGroupsCount: overrides.effective_groups_count ?? 1,
      viewedImagesCount: overrides.viewed_images_count ?? 1,
      combos: overrides.combos ?? [
        {
          combo_id: "run-a::col:1",
          run_dir: "run-a",
          style_key: "col:1",
          y_index: 0,
          selected_subject_keys: ["desc:s"],
          selected_subject_count: 1,
          selected_count: 1,
          shown_count: 1,
          selection_rate: 1,
          first_selected_order: 0,
          picked_images: [
            {
              run_dir: "run-a",
              y_index: 0,
              x_index: 0,
              batch_index: 0,
              cache_key: "cache-s-t13",
            },
          ],
        },
      ],
    },
    () => revealedAt,
  );
}

function makeInProgress(sessionId: string) {
  return createPersistedInProgressFromFlow(
    {
      sessionId,
      flow: {
        session: createInitialBlindSession("free", null),
        current_group: null,
        selected_slots: [],
        exhausted: false,
        last_submitted_group: null,
        is_editing_previous: false,
        stashed_next_group: null,
        stashed_exhausted: false,
        status: "picking",
        handled_invite_milestones: [],
      },
    },
    () => 1_700_000_000_000,
  );
}

test("保留收藏意图带 15 分钟 expires_at：15 分钟前 1ms 有效，到期立即失效并清理", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const styleKey = "300-nai-styles-table:9";

  const intent = createPendingFavoriteIntent(
    {
      styleKey,
      label: "画师一",
      action: "favorite",
    },
    clock.now,
  );
  assert.deepEqual(intent, {
    version: 1,
    style_key: styleKey,
    label: "画师一",
    action: "favorite",
    created_at: 1_700_000_000_000,
    expires_at: 1_700_000_000_000 + 15 * 60 * 1000,
  });
  assert.equal(BLIND_PENDING_FAVORITE_TTL_MS, 15 * 60 * 1000);

  const staged = stageGuestFavoriteIntent(
    {
      styleKey,
      label: "画师一",
      action: "favorite",
      revealedResult: null,
    },
    options,
  );
  assert.equal(staged.status, "staged");
  assert.equal(staged.handoffSaved, false);
  assert.deepEqual(staged.intent, intent);

  const key = getPendingFavoriteStorageKey(GUEST_STORAGE_IDENTITY);
  assert.equal(key, "sdlab:blind-test:v1:guest:pending-favorite");
  const raw = storage.raw(key);
  assert.ok(raw);
  const parsedRaw = JSON.parse(raw) as Record<string, unknown>;
  assert.equal(parsedRaw.expires_at, intent.expires_at);

  clock.advance(BLIND_PENDING_FAVORITE_TTL_MS - 1);
  const stillValid = loadGuestPendingFavoriteIntent(options);
  assert.equal(stillValid.storageAvailable, true);
  assert.equal(stillValid.expired, false);
  assert.deepEqual(stillValid.record, intent);

  clock.advance(1);
  const expired = loadGuestPendingFavoriteIntent(options);
  assert.equal(expired.storageAvailable, true);
  assert.equal(expired.expired, true);
  assert.equal(expired.record, null);
  assert.equal(storage.raw(key), null);
});

test("旧版无 expires_at 的意图读取保持兼容且不凭空补充字段", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const legacyIntent: PendingFavoriteIntent = {
    version: 1,
    style_key: "col:2",
    label: "画师二",
    action: "favorite_and_compare",
    created_at: clock.now(),
  };
  assert.equal(
    savePendingFavoriteIntent(GUEST_STORAGE_IDENTITY, legacyIntent, options).ok,
    true,
  );
  const key = getPendingFavoriteStorageKey(GUEST_STORAGE_IDENTITY);
  const raw = storage.raw(key);
  assert.ok(raw);
  assert.equal("expires_at" in (JSON.parse(raw) as object), false);
  const loaded = loadGuestPendingFavoriteIntent(options);
  assert.deepEqual(loaded.record, legacyIntent);

  clock.advance(BLIND_PENDING_FAVORITE_TTL_MS);
  const expired = loadGuestPendingFavoriteIntent(options);
  assert.equal(expired.record, null);
  assert.equal(expired.expired, true);
  assert.equal(storage.raw(key), null);
});

test("游客暂存收藏意图时同步写入一次性结果带入，且不含私有凭证", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const revealed = makeRevealedResult();

  const staged = stageGuestFavoriteIntent(
    {
      styleKey: "300-nai-styles-table:9",
      label: "artist:a",
      action: "favorite_and_compare",
      revealedResult: revealed,
    },
    options,
  );
  assert.equal(staged.status, "staged");
  assert.equal(staged.handoffSaved, true);
  assert.ok(staged.intent);

  const handoffRaw = storage.raw(getGuestRevealHandoffStorageKey());
  assert.ok(handoffRaw);
  assert.equal(handoffRaw.includes("/api/private-object"), false);
  assert.equal(handoffRaw.includes("grant="), false);
  assert.equal(handoffRaw.includes("token="), false);
  assert.equal(handoffRaw.includes('"display_url"'), false);
  assert.equal(handoffRaw.includes(revealed.session_id), true);
});

test("执行保留意图按 15 分钟边界生效：15min-1ms 仍会收藏，到期不 PUT 且清理", async () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const styleKey = "300-nai-styles-table:9";

  const staged = stageGuestFavoriteIntent(
    {
      styleKey,
      label: "画师一",
      action: "favorite",
      revealedResult: null,
    },
    options,
  );
  assert.equal(staged.status, "staged");

  clock.advance(BLIND_PENDING_FAVORITE_TTL_MS - 1);
  let upsertCalls = 0;
  const completed = await executeGuestPendingFavoriteIntent(
    {
      existingFavoriteKeys: new Set(),
      upsertFavorite: async () => {
        upsertCalls += 1;
        return true;
      },
    },
    options,
  );
  assert.equal(upsertCalls, 1);
  assert.equal(completed.status, "completed");

  stageGuestFavoriteIntent(
    {
      styleKey,
      label: "画师一",
      action: "favorite_and_compare",
      revealedResult: null,
    },
    options,
  );
  clock.advance(BLIND_PENDING_FAVORITE_TTL_MS);
  let expiredUpsertCalls = 0;
  const expired = await executeGuestPendingFavoriteIntent(
    {
      existingFavoriteKeys: new Set(),
      upsertFavorite: async () => {
        expiredUpsertCalls += 1;
        return true;
      },
    },
    options,
  );
  assert.deepEqual(expired, { status: "expired" });
  assert.equal(expiredUpsertCalls, 0);
  assert.equal(
    storage.raw(getPendingFavoriteStorageKey(GUEST_STORAGE_IDENTITY)),
    null,
  );
});

test("expires_at 独立于 created_at 生效，非法 expires_at 记录被拒绝清理", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const key = getPendingFavoriteStorageKey(GUEST_STORAGE_IDENTITY);
  const baseIntent: PendingFavoriteIntent = {
    version: 1,
    style_key: "col:3",
    label: "画师三",
    action: "favorite",
    created_at: clock.now(),
    expires_at: clock.now() + 5_000,
  };
  storage.setItem(key, JSON.stringify(baseIntent));
  clock.advance(4_999);
  const valid = loadGuestPendingFavoriteIntent(options);
  assert.deepEqual(valid.record, baseIntent);
  clock.advance(1);
  const expired = loadGuestPendingFavoriteIntent(options);
  assert.equal(expired.expired, true);
  assert.equal(expired.record, null);
  assert.equal(storage.raw(key), null);

  storage.setItem(
    key,
    JSON.stringify({ ...baseIntent, created_at: clock.now(), expires_at: "oops" }),
  );
  const invalid = loadGuestPendingFavoriteIntent(options);
  assert.equal(invalid.record, null);
  assert.equal(invalid.expired, false);
  assert.equal(invalid.storageAvailable, true);
  assert.equal(storage.raw(key), null);
});

test("登录身份已收藏与未收藏的分流决策覆盖两种受保护动作", () => {
  const baseIntent = createPendingFavoriteIntent(
    {
      styleKey: "300-nai-styles-table:9",
      label: "画师一",
      action: "favorite",
    },
    () => 1_000,
  );
  const favoriteAndCompare: PendingFavoriteIntent = {
    ...baseIntent,
    action: "favorite_and_compare",
  };

  assert.deepEqual(resolvePendingFavoriteExecution(baseIntent, new Set()), {
    kind: "put_favorite",
    shouldPut: true,
    styleKey: "300-nai-styles-table:9",
    label: "画师一",
    navigateHref: null,
  });
  assert.deepEqual(
    resolvePendingFavoriteExecution(baseIntent, new Set(["300-nai-styles-table:9"])),
    {
      kind: "already_favorited",
      shouldPut: false,
      styleKey: "300-nai-styles-table:9",
      label: "画师一",
      navigateHref: null,
    },
  );
  assert.deepEqual(
    resolvePendingFavoriteExecution(favoriteAndCompare, new Set()),
    {
      kind: "put_and_compare",
      shouldPut: true,
      styleKey: "300-nai-styles-table:9",
      label: "画师一",
      navigateHref: "/favorites/300-nai-styles-table%3A9",
    },
  );
  assert.deepEqual(
    resolvePendingFavoriteExecution(
      favoriteAndCompare,
      new Set(["300-nai-styles-table:9"]),
    ),
    {
      kind: "compare_existing",
      shouldPut: false,
      styleKey: "300-nai-styles-table:9",
      label: "画师一",
      navigateHref: "/favorites/300-nai-styles-table%3A9",
    },
  );
});

test("收藏成功后立即清除保留意图；未收藏先 PUT 成功后返回导航路径", async () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const styleKey = "300-nai-styles-table:9";

  stageGuestFavoriteIntent(
    {
      styleKey,
      label: "画师一",
      action: "favorite_and_compare",
      revealedResult: null,
    },
    options,
  );

  const calls: Array<{ styleKey: string; label: string }> = [];
  const result = await executeGuestPendingFavoriteIntent(
    {
      existingFavoriteKeys: new Set(),
      upsertFavorite: async (key, label) => {
        calls.push({ styleKey: key, label });
        return true;
      },
    },
    options,
  );

  assert.deepEqual(calls, [{ styleKey, label: "画师一" }]);
  assert.deepEqual(result, {
    status: "completed",
    outcome: "put_and_compare",
    styleKey,
    label: "画师一",
    navigateHref: "/favorites/300-nai-styles-table%3A9",
  });
  assert.equal(
    storage.raw(getPendingFavoriteStorageKey(GUEST_STORAGE_IDENTITY)),
    null,
  );
  assert.equal(loadGuestPendingFavoriteIntent(options).record, null);

  // 再次执行不会重复 PUT 或返回旧意图
  const secondCalls: string[] = [];
  const second = await executeGuestPendingFavoriteIntent(
    {
      existingFavoriteKeys: new Set(),
      upsertFavorite: async (key) => {
        secondCalls.push(key);
        return true;
      },
    },
    options,
  );
  assert.deepEqual(second, { status: "none" });
  assert.deepEqual(secondCalls, []);
});

test("已收藏时 0 次 PUT 立即清除保留意图并直达对比页", async () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const styleKey = "300-nai-styles-table:21";

  stageGuestFavoriteIntent(
    {
      styleKey,
      label: "画师已有",
      action: "favorite_and_compare",
      revealedResult: null,
    },
    options,
  );

  let upsertCalls = 0;
  const result = await executeGuestPendingFavoriteIntent(
    {
      existingFavoriteKeys: new Set([styleKey]),
      upsertFavorite: async () => {
        upsertCalls += 1;
        return true;
      },
    },
    options,
  );

  assert.equal(upsertCalls, 0);
  assert.deepEqual(result, {
    status: "completed",
    outcome: "compare_existing",
    styleKey,
    label: "画师已有",
    navigateHref: "/favorites/300-nai-styles-table%3A21",
  });
  assert.equal(
    storage.raw(getPendingFavoriteStorageKey(GUEST_STORAGE_IDENTITY)),
    null,
  );
});

test("已收藏的普通收藏意图 0 次 PUT 立即完成并清除", async () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };

  stageGuestFavoriteIntent(
    {
      styleKey: "col:5",
      label: "画师五",
      action: "favorite",
      revealedResult: null,
    },
    options,
  );

  const result = await executeGuestPendingFavoriteIntent(
    {
      existingFavoriteKeys: new Set(["col:5"]),
      upsertFavorite: async () => {
        throw new Error("should_not_put");
      },
    },
    options,
  );
  assert.deepEqual(result, {
    status: "completed",
    outcome: "already_favorited",
    styleKey: "col:5",
    label: "画师五",
    navigateHref: null,
  });
  assert.equal(loadGuestPendingFavoriteIntent(options).record, null);
});

test("收藏失败或抛错时不清除保留意图、不误报成功也不返回导航路径", async () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const styleKey = "300-nai-styles-table:9";
  const key = getPendingFavoriteStorageKey(GUEST_STORAGE_IDENTITY);

  stageGuestFavoriteIntent(
    {
      styleKey,
      label: "画师一",
      action: "favorite_and_compare",
      revealedResult: null,
    },
    options,
  );

  const failed = await executeGuestPendingFavoriteIntent(
    {
      existingFavoriteKeys: new Set(),
      upsertFavorite: async () => false,
    },
    options,
  );
  assert.deepEqual(failed, {
    status: "failed",
    action: "favorite_and_compare",
    styleKey,
    label: "画师一",
  });
  assert.equal("navigateHref" in failed, false);
  assert.notEqual(storage.raw(key), null);
  assert.equal(loadGuestPendingFavoriteIntent(options).record?.style_key, styleKey);

  const thrown = await executeGuestPendingFavoriteIntent(
    {
      existingFavoriteKeys: new Set(),
      upsertFavorite: async () => {
        throw new Error("network_down");
      },
    },
    options,
  );
  assert.deepEqual(thrown, {
    status: "failed",
    action: "favorite_and_compare",
    styleKey,
    label: "画师一",
  });
  assert.notEqual(storage.raw(key), null);
});

test("一次性游客结果带入消费即清除，写入登录用户 lastRevealed 且不破坏其已有进行中局", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const userIdentity = resolveBlindStorageIdentity("user-t13");
  const revealed = makeRevealedResult({ session_id: "s-handoff-t13" });
  const handoffKey = getGuestRevealHandoffStorageKey();

  const userInProgress = makeInProgress("s-user-in-progress");
  assert.equal(
    saveInProgressSession(userIdentity, userInProgress, options).ok,
    true,
  );

  const staged = stageGuestResultHandoff(revealed, options);
  assert.equal(staged.status, "ready");
  assert.ok(staged.handoff);
  assert.equal(staged.handoff.result.session_id, "s-handoff-t13");
  assert.notEqual(storage.raw(handoffKey), null);

  // 游客身份调用不消费
  assert.deepEqual(
    consumeGuestResultHandoffForUser(GUEST_STORAGE_IDENTITY, options),
    { status: "none" },
  );
  assert.notEqual(storage.raw(handoffKey), null);

  const restored = consumeGuestResultHandoffForUser(userIdentity, options);
  assert.equal(restored.status, "restored");
  assert.ok(restored.status === "restored");
  assert.deepEqual(restored.result, revealed);
  assert.equal(storage.raw(handoffKey), null);

  const savedUserRevealed = loadLastRevealedResult(userIdentity, options);
  assert.equal(savedUserRevealed.record?.session_id, "s-handoff-t13");
  assert.deepEqual(savedUserRevealed.record, revealed);
  assert.notEqual(storage.raw(getLastRevealedStorageKey(userIdentity)), null);

  // 不误删该登录用户原本的进行中局
  const preserved = loadInProgressSession(userIdentity, options);
  assert.equal(preserved.record?.session_id, "s-user-in-progress");

  // 第二次消费读空，刷新不重复触发
  const second = consumeGuestResultHandoffForUser(userIdentity, options);
  assert.deepEqual(second, { status: "none" });

  // 不跨局继承游客进行中留存
  const guestInProgress = makeInProgress("s-guest-in-progress");
  assert.equal(
    saveInProgressSession(GUEST_STORAGE_IDENTITY, guestInProgress, options).ok,
    true,
  );
  const userOther = resolveBlindStorageIdentity("user-fresh");
  assert.equal(loadInProgressSession(userOther, options).record, null);
  assert.equal(loadInProgressSession(GUEST_STORAGE_IDENTITY, options).record?.session_id, "s-guest-in-progress");
});

test("一次性游客结果带入超过 15 分钟自动过期并清理", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const userIdentity = resolveBlindStorageIdentity("user-expired");
  const revealed = makeRevealedResult({ session_id: "s-expired-handoff" });

  stageGuestResultHandoff(revealed, options);
  clock.advance(BLIND_GUEST_HANDOFF_TTL_MS - 1);
  const stillValid = stageGuestResultHandoff(revealed, {
    ...options,
    now: () => 1_700_000_000_000,
  });
  assert.equal(stillValid.status, "ready");

  // 直接按到期时刻消费
  clock.advance(1);
  const expired = consumeGuestResultHandoffForUser(userIdentity, options);
  assert.deepEqual(expired, { status: "expired" });
  assert.equal(storage.raw(getGuestRevealHandoffStorageKey()), null);
  assert.equal(loadLastRevealedResult(userIdentity, options).record, null);
});

test("本地存储不可用时绝不承诺自动收藏或结果带入", async () => {
  const unavailable = { storage: null };
  const revealed = makeRevealedResult();
  const styleKey = "col:1";
  const userIdentity = resolveBlindStorageIdentity("user-unavailable");

  assert.deepEqual(
    stageGuestFavoriteIntent(
      {
        styleKey,
        label: "画师一",
        action: "favorite_and_compare",
        revealedResult: revealed,
      },
      unavailable,
    ),
    { status: "storage_unavailable", intent: null, handoffSaved: false },
  );
  assert.deepEqual(stageGuestResultHandoff(revealed, unavailable), {
    status: "storage_unavailable",
    handoff: null,
  });
  let upsertCalls = 0;
  assert.deepEqual(
    await executeGuestPendingFavoriteIntent(
      {
        existingFavoriteKeys: new Set(),
        upsertFavorite: async () => {
          upsertCalls += 1;
          return true;
        },
      },
      unavailable,
    ),
    { status: "storage_unavailable" },
  );
  assert.equal(upsertCalls, 0);
  assert.deepEqual(consumeGuestResultHandoffForUser(userIdentity, unavailable), {
    status: "storage_unavailable",
  });
  assert.equal(loadGuestPendingFavoriteIntent(unavailable).storageAvailable, false);
  assert.deepEqual(clearGuestPendingFavoriteIntent(unavailable), {
    ok: false,
    storageAvailable: false,
  });
});

test("写入中途失败时清理半写入意图并返回存储不可用", () => {
  const clock = makeClock();
  const options = (storage: StorageLike) => ({ storage, now: clock.now });

  const pendingFailureStorage = new FailingStorage(/:pending-favorite$/);
  const pendingFailed = stageGuestFavoriteIntent(
    {
      styleKey: "col:1",
      label: "画师一",
      action: "favorite",
      revealedResult: makeRevealedResult(),
    },
    options(pendingFailureStorage),
  );
  assert.deepEqual(pendingFailed, {
    status: "storage_unavailable",
    intent: null,
    handoffSaved: false,
  });
  assert.equal(
    pendingFailureStorage.raw(
      getPendingFavoriteStorageKey(GUEST_STORAGE_IDENTITY),
    ),
    null,
  );
  assert.equal(
    pendingFailureStorage.raw(getGuestRevealHandoffStorageKey()),
    null,
  );

  const handoffFailureStorage = new FailingStorage(/:guest-reveal-handoff$/);
  const handoffFailed = stageGuestFavoriteIntent(
    {
      styleKey: "col:1",
      label: "画师一",
      action: "favorite",
      revealedResult: makeRevealedResult(),
    },
    options(handoffFailureStorage),
  );
  assert.deepEqual(handoffFailed, {
    status: "storage_unavailable",
    intent: null,
    handoffSaved: false,
  });
  assert.equal(
    handoffFailureStorage.raw(
      getPendingFavoriteStorageKey(GUEST_STORAGE_IDENTITY),
    ),
    null,
  );

  const resultHandoffFailed = stageGuestResultHandoff(
    makeRevealedResult(),
    options(new FailingStorage(/:guest-reveal-handoff$/)),
  );
  assert.deepEqual(resultHandoffFailed, {
    status: "storage_unavailable",
    handoff: null,
  });
});

test("formatArtistsForGuestCopy 去重并拼接非空画师串", () => {
  assert.equal(
    formatArtistsForGuestCopy([
      { artist_label: "artist:alpha, soft lighting", model_name: "A" },
      { artist_label: "  artist:beta, ink  ", model_name: "B" },
      { artist_label: "artist:alpha, soft lighting", model_name: "C" },
      { artist_label: "   ", model_name: "D" },
      { artist_label: "artist:gamma", model_name: "E" },
    ]),
    "artist:alpha, soft lighting\nartist:beta, ink\nartist:gamma",
  );
  assert.equal(formatArtistsForGuestCopy([]), "");
  assert.equal(formatArtistsForGuestCopy([{ artist_label: "  " }]), "");
});
