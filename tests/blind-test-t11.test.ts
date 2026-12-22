import assert from "node:assert/strict";
import test from "node:test";

import {
  BLIND_GUEST_HANDOFF_TTL_MS,
  BLIND_IN_PROGRESS_TTL_MS,
  BLIND_LAST_REVEALED_TTL_MS,
  BLIND_PENDING_FAVORITE_TTL_MS,
  BLIND_STORAGE_KEY_PREFIX,
  BLIND_STORAGE_VERSION,
  clearBlindStorageForIdentity,
  clearGuestRevealHandoff,
  clearPendingFavoriteIntent,
  consumeGuestRevealHandoff,
  containsForbiddenPrivateCredentials,
  createPersistedInProgressFromFlow,
  createPersistedRevealedResult,
  deleteInProgressSession,
  deleteLastRevealedResult,
  getBlindStorageIdentitySegment,
  getGuestRevealHandoffStorageKey,
  getInProgressStorageKey,
  getLastRevealedStorageKey,
  getPendingFavoriteStorageKey,
  loadBlindStorageSnapshot,
  loadInProgressSession,
  loadLastRevealedResult,
  loadPendingFavoriteIntent,
  probeBlindStorageAvailability,
  resolveBlindStorageIdentity,
  saveGuestRevealHandoff,
  saveInProgressSession,
  saveLastRevealedResult,
  savePendingFavoriteIntent,
  stripBlindGroupForStorage,
  type GuestRevealHandoff,
  type PendingFavoriteIntent,
  type PersistedBlindInProgressSession,
  type StorageLike,
} from "../lib/blind-test/storage";
import { createInitialBlindSession } from "../lib/blind-test/session";
import type {
  BlindGroup,
  BlindGroupSubmission,
  BlindPickingFlowState,
  BlindRankedCombo,
  BlindTestMode,
  StableImageId,
} from "../lib/blind-test/types";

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

  keys(): string[] {
    return [...this.entries.keys()];
  }

  seed(key: string, value: string): void {
    this.entries.set(key, value);
  }
}

function makeClock(start = 1_700_000_000_000) {
  let current = start;
  return {
    now: () => current,
    set: (value: number) => {
      current = value;
    },
    advance: (ms: number) => {
      current += ms;
    },
  };
}

function makeStableId(overrides: Partial<StableImageId> = {}): StableImageId {
  return {
    run_dir: "run-a",
    y_index: 0,
    x_index: 0,
    batch_index: 0,
    cache_key: "cache-a",
    ...overrides,
  };
}

function makeGroup(overrides: Partial<BlindGroup> = {}): BlindGroup {
  return {
    group_index: 0,
    subject_key: "desc:standing",
    candidates: [
      {
        slot_index: 0,
        slot_id: "slot-0",
        subject_key: "desc:standing",
        combo_id: "run-a::col:1",
        stable_id: makeStableId(),
        image: {
          display_url: "/api/private-object?key=k&grant=g&proof=p",
          thumb_url: "/api/private-object?key=k&thumb=1&grant=g",
          width: 512,
          height: 768,
          blurhash: null,
          is_private: true,
        },
      },
    ],
    ...overrides,
  };
}

function makeFlow(
  overrides: Partial<BlindPickingFlowState> = {},
): BlindPickingFlowState {
  return {
    session: createInitialBlindSession("free", null),
    current_group: makeGroup(),
    selected_slots: [0],
    exhausted: false,
    last_submitted_group: null,
    is_editing_previous: false,
    stashed_next_group: null,
    stashed_exhausted: false,
    status: "picking",
    handled_invite_milestones: [],
    ...overrides,
  };
}

function makeRankedCombo(
  overrides: Partial<BlindRankedCombo> = {},
): BlindRankedCombo {
  return {
    combo_id: "run-a::col:1",
    run_dir: "run-a",
    style_key: "col:1",
    y_index: 0,
    selected_subject_keys: ["desc:standing"],
    selected_subject_count: 1,
    selected_count: 1,
    shown_count: 2,
    selection_rate: 0.5,
    first_selected_order: 0,
    picked_images: [makeStableId()],
    ...overrides,
  };
}

interface RevealedParams {
  sessionId: string;
  revealedAt?: number;
  mode: BlindTestMode;
  targetRunDir: string | null;
  excludeNsfwInSession?: boolean;
  completedGroupsCount: number;
  effectiveGroupsCount: number;
  viewedImagesCount: number;
  combos: BlindRankedCombo[];
}

function makeRevealedParams(
  overrides: Partial<RevealedParams> = {},
): RevealedParams {
  return {
    sessionId: "s-reveal",
    mode: "free",
    targetRunDir: null,
    excludeNsfwInSession: true,
    completedGroupsCount: 2,
    effectiveGroupsCount: 1,
    viewedImagesCount: 2,
    combos: [makeRankedCombo()],
    ...overrides,
  };
}

test("存储版本与键前缀常量符合 v1 约定", () => {
  assert.equal(BLIND_STORAGE_VERSION, 1);
  assert.equal(BLIND_STORAGE_KEY_PREFIX, "sdlab:blind-test:v1");
});

test("身份解析按游客与去空白用户严格区分并生成隔离键", () => {
  assert.deepEqual(resolveBlindStorageIdentity("  user-a  "), {
    type: "user",
    userId: "user-a",
  });
  assert.deepEqual(resolveBlindStorageIdentity("   "), { type: "guest" });
  assert.deepEqual(resolveBlindStorageIdentity(""), { type: "guest" });
  assert.deepEqual(resolveBlindStorageIdentity(null), { type: "guest" });
  assert.deepEqual(resolveBlindStorageIdentity(undefined), { type: "guest" });

  const guest = { type: "guest" } as const;
  const userA = { type: "user", userId: "user-a" } as const;
  assert.equal(getBlindStorageIdentitySegment(guest), "guest");
  assert.equal(
    getBlindStorageIdentitySegment({ type: "user", userId: "a:b" }),
    "user:a%3Ab",
  );
  assert.equal(
    getInProgressStorageKey(guest),
    `${BLIND_STORAGE_KEY_PREFIX}:guest:in-progress`,
  );
  assert.equal(
    getLastRevealedStorageKey(userA),
    `${BLIND_STORAGE_KEY_PREFIX}:user:user-a:last-revealed`,
  );
  assert.equal(
    getPendingFavoriteStorageKey(userA),
    `${BLIND_STORAGE_KEY_PREFIX}:user:user-a:pending-favorite`,
  );
  assert.equal(
    getGuestRevealHandoffStorageKey(),
    `${BLIND_STORAGE_KEY_PREFIX}:guest-reveal-handoff`,
  );
  assert.notEqual(
    getInProgressStorageKey(guest),
    getInProgressStorageKey(userA),
  );
});

test("存储可用性探测通过读写探针键校验并清理探针", () => {
  const storage = new MemoryStorage();
  assert.deepEqual(probeBlindStorageAvailability({ storage }), {
    available: true,
  });
  assert.deepEqual(storage.keys(), []);
  assert.deepEqual(probeBlindStorageAvailability({ storage: null }), {
    available: false,
  });
});

test("进行中存档按身份严格隔离且同身份新存档自然取代旧存档", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const guest = resolveBlindStorageIdentity(null);
  const userA = resolveBlindStorageIdentity("user-a");
  const userB = resolveBlindStorageIdentity("user-b");

  const guestRecord = createPersistedInProgressFromFlow(
    {
      sessionId: "s-guest",
      flow: makeFlow({ selected_slots: [0] }),
    },
    clock.now,
  );
  const savedGuest = saveInProgressSession(guest, guestRecord, options);
  assert.equal(savedGuest.ok, true);
  assert.equal(savedGuest.storageAvailable, true);

  const loadedGuest = loadInProgressSession(guest, options);
  assert.equal(loadedGuest.storageAvailable, true);
  assert.equal(loadedGuest.expired, false);
  assert.equal(loadedGuest.record?.session_id, "s-guest");
  assert.deepEqual(loadedGuest.record?.selected_slots, [0]);
  assert.equal(loadedGuest.record?.current_group?.candidates.length, 1);
  assert.equal(
    Object.prototype.hasOwnProperty.call(
      loadedGuest.record?.current_group?.candidates[0] ?? {},
      "image",
    ),
    false,
  );
  assert.equal(loadInProgressSession(userA, options).record, null);
  assert.equal(loadInProgressSession(userB, options).record, null);

  assert.equal(
    saveInProgressSession(
      userA,
      createPersistedInProgressFromFlow(
        { sessionId: "s-a-1", flow: makeFlow() },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  assert.equal(
    saveInProgressSession(
      userB,
      createPersistedInProgressFromFlow(
        { sessionId: "s-b-1", flow: makeFlow() },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  assert.equal(
    loadInProgressSession(guest, options).record?.session_id,
    "s-guest",
  );
  assert.equal(loadInProgressSession(userA, options).record?.session_id, "s-a-1");
  assert.equal(loadInProgressSession(userB, options).record?.session_id, "s-b-1");

  assert.equal(
    saveInProgressSession(
      userA,
      createPersistedInProgressFromFlow(
        { sessionId: "s-a-2", flow: makeFlow({ selected_slots: [1] }) },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  const replaced = loadInProgressSession(userA, options);
  assert.equal(replaced.record?.session_id, "s-a-2");
  assert.deepEqual(replaced.record?.selected_slots, [1]);
  assert.equal(loadInProgressSession(userB, options).record?.session_id, "s-b-1");
  assert.equal(
    loadInProgressSession(guest, options).record?.session_id,
    "s-guest",
  );
});

test("进行中存档往返保留流程字段且不保存 status", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const identity = resolveBlindStorageIdentity(null);
  const flow = makeFlow({
    selected_slots: [0],
    last_submitted_group: makeGroup({ group_index: 0 }),
    current_group: makeGroup({ group_index: 1, subject_key: "desc:sit" }),
    is_editing_previous: true,
    stashed_next_group: makeGroup({ group_index: 2 }),
    stashed_exhausted: false,
    handled_invite_milestones: [10],
  });
  const record = createPersistedInProgressFromFlow(
    {
      sessionId: "s-flow",
      excludeNsfwInSession: true,
      flow,
    },
    clock.now,
  );
  assert.equal(record.version, 1);
  assert.equal(record.exclude_nsfw_in_session, true);
  assert.equal(record.current_group?.candidates[0]?.slot_id, "slot-0");
  assert.equal(record.last_submitted_group?.group_index, 0);
  assert.equal(record.stashed_next_group?.group_index, 2);
  assert.deepEqual(record.handled_invite_milestones, [10]);
  assert.equal("status" in record, false);

  assert.equal(saveInProgressSession(identity, record, options).ok, true);
  const loaded = loadInProgressSession(identity, options);
  assert.deepEqual(loaded.record, record);
});

test("进行中存档保留 7 天且到期读取时自动清理底层键", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const identity = resolveBlindStorageIdentity(null);
  const key = getInProgressStorageKey(identity);

  assert.equal(
    saveInProgressSession(
      identity,
      createPersistedInProgressFromFlow(
        { sessionId: "s-exp", flow: makeFlow() },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  clock.advance(BLIND_IN_PROGRESS_TTL_MS - 1);
  const stillValid = loadInProgressSession(identity, options);
  assert.equal(stillValid.record?.session_id, "s-exp");
  assert.equal(stillValid.expired, false);
  assert.notEqual(storage.raw(key), null);

  clock.advance(1);
  const expiredAtBoundary = loadInProgressSession(identity, options);
  assert.equal(expiredAtBoundary.record, null);
  assert.equal(expiredAtBoundary.expired, true);
  assert.equal(expiredAtBoundary.storageAvailable, true);
  assert.equal(storage.raw(key), null);

  assert.equal(
    saveInProgressSession(
      identity,
      createPersistedInProgressFromFlow(
        { sessionId: "s-exp-2", flow: makeFlow() },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  clock.advance(BLIND_IN_PROGRESS_TTL_MS + 1);
  const expiredPast = loadInProgressSession(identity, options);
  assert.equal(expiredPast.record, null);
  assert.equal(expiredPast.expired, true);
  assert.equal(expiredPast.storageAvailable, true);
  assert.equal(storage.raw(key), null);
});

test("最近揭晓按身份隔离且新揭晓取代旧揭晓并自动清除进行中存档", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const guest = resolveBlindStorageIdentity(null);
  const userA = resolveBlindStorageIdentity("user-a");
  const userB = resolveBlindStorageIdentity("user-b");

  assert.equal(
    saveInProgressSession(
      userA,
      createPersistedInProgressFromFlow(
        { sessionId: "inprog-a", flow: makeFlow() },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  assert.equal(
    saveInProgressSession(
      userB,
      createPersistedInProgressFromFlow(
        { sessionId: "inprog-b", flow: makeFlow() },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  assert.equal(
    saveInProgressSession(
      guest,
      createPersistedInProgressFromFlow(
        { sessionId: "inprog-guest", flow: makeFlow() },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );

  const saved = saveLastRevealedResult(
    userA,
    createPersistedRevealedResult(
      makeRevealedParams({ sessionId: "s-a-1" }),
      clock.now,
    ),
    options,
  );
  assert.equal(saved.ok, true);
  assert.equal(saved.storageAvailable, true);

  const loadedA = loadLastRevealedResult(userA, options);
  assert.equal(loadedA.storageAvailable, true);
  assert.equal(loadedA.expired, false);
  assert.equal(loadedA.record?.session_id, "s-a-1");
  assert.equal(loadedA.record?.mode, "free");
  assert.equal(loadedA.record?.target_run_dir, null);
  assert.equal(loadedA.record?.completed_groups_count, 2);
  assert.deepEqual(loadedA.record?.combos, [makeRankedCombo()]);

  assert.equal(storage.raw(getInProgressStorageKey(userA)), null);
  assert.notEqual(storage.raw(getInProgressStorageKey(userB)), null);
  assert.notEqual(storage.raw(getInProgressStorageKey(guest)), null);
  assert.equal(loadLastRevealedResult(userB, options).record, null);
  assert.equal(loadLastRevealedResult(guest, options).record, null);

  assert.equal(
    saveLastRevealedResult(
      userA,
      createPersistedRevealedResult(
        makeRevealedParams({
          sessionId: "s-a-2",
          mode: "model",
          targetRunDir: "run-a",
          combos: [makeRankedCombo({ selected_count: 2 })],
        }),
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  const replacedA = loadLastRevealedResult(userA, options);
  assert.equal(replacedA.record?.session_id, "s-a-2");
  assert.equal(replacedA.record?.mode, "model");
  assert.equal(replacedA.record?.target_run_dir, "run-a");
  assert.equal(replacedA.record?.combos[0].selected_count, 2);
});

test("保存最近揭晓时可显式保留同身份进行中存档", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const identity = resolveBlindStorageIdentity("user-a");

  assert.equal(
    saveInProgressSession(
      identity,
      createPersistedInProgressFromFlow(
        { sessionId: "inprog-keep", flow: makeFlow() },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  assert.equal(
    saveLastRevealedResult(
      identity,
      createPersistedRevealedResult(makeRevealedParams(), clock.now),
      { ...options, clearInProgress: false },
    ).ok,
    true,
  );
  assert.notEqual(storage.raw(getInProgressStorageKey(identity)), null);
  assert.equal(
    loadInProgressSession(identity, options).record?.session_id,
    "inprog-keep",
  );
});

test("最近揭晓保留 30 天且到期读取时自动清理底层键", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const identity = resolveBlindStorageIdentity("user-a");
  const key = getLastRevealedStorageKey(identity);

  assert.equal(
    saveLastRevealedResult(
      identity,
      createPersistedRevealedResult(
        makeRevealedParams({ sessionId: "s-exp" }),
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  clock.advance(BLIND_LAST_REVEALED_TTL_MS - 1);
  const stillValid = loadLastRevealedResult(identity, options);
  assert.equal(stillValid.record?.session_id, "s-exp");
  assert.equal(stillValid.expired, false);
  assert.notEqual(storage.raw(key), null);

  clock.advance(1);
  const expiredAtBoundary = loadLastRevealedResult(identity, options);
  assert.equal(expiredAtBoundary.record, null);
  assert.equal(expiredAtBoundary.expired, true);
  assert.equal(expiredAtBoundary.storageAvailable, true);
  assert.equal(storage.raw(key), null);

  assert.equal(
    saveLastRevealedResult(
      identity,
      createPersistedRevealedResult(
        makeRevealedParams({ sessionId: "s-exp-2" }),
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  clock.advance(BLIND_LAST_REVEALED_TTL_MS + 1);
  const expiredPast = loadLastRevealedResult(identity, options);
  assert.equal(expiredPast.record, null);
  assert.equal(expiredPast.expired, true);
  assert.equal(expiredPast.storageAvailable, true);
  assert.equal(storage.raw(key), null);
});

test("主动删除与按身份清理互不误伤其他身份", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const guest = resolveBlindStorageIdentity(null);
  const userA = resolveBlindStorageIdentity("user-a");
  const userB = resolveBlindStorageIdentity("user-b");

  const identities = [
    [guest, "guest"],
    [userA, "a"],
    [userB, "b"],
  ] as const;
  for (const [identity, suffix] of identities) {
    assert.equal(
      saveInProgressSession(
        identity,
        createPersistedInProgressFromFlow(
          { sessionId: `in-${suffix}`, flow: makeFlow() },
          clock.now,
        ),
        options,
      ).ok,
      true,
    );
    assert.equal(
      saveLastRevealedResult(
        identity,
        createPersistedRevealedResult(
          makeRevealedParams({ sessionId: `rev-${suffix}` }),
          clock.now,
        ),
        { ...options, clearInProgress: false },
      ).ok,
      true,
    );
  }

  assert.deepEqual(deleteInProgressSession(userA, options), {
    ok: true,
    storageAvailable: true,
  });
  assert.equal(loadInProgressSession(userA, options).record, null);
  assert.equal(loadLastRevealedResult(userA, options).record?.session_id, "rev-a");
  assert.equal(loadInProgressSession(userB, options).record?.session_id, "in-b");
  assert.equal(
    loadInProgressSession(guest, options).record?.session_id,
    "in-guest",
  );

  assert.deepEqual(deleteLastRevealedResult(userB, options), {
    ok: true,
    storageAvailable: true,
  });
  assert.equal(loadLastRevealedResult(userB, options).record, null);
  assert.notEqual(loadLastRevealedResult(userA, options).record, null);
  assert.equal(
    loadLastRevealedResult(guest, options).record?.session_id,
    "rev-guest",
  );
  assert.equal(loadInProgressSession(userB, options).record?.session_id, "in-b");

  assert.deepEqual(clearBlindStorageForIdentity(guest, options), {
    ok: true,
    storageAvailable: true,
  });
  assert.equal(loadInProgressSession(guest, options).record, null);
  assert.equal(loadLastRevealedResult(guest, options).record, null);
  assert.equal(loadLastRevealedResult(userA, options).record?.session_id, "rev-a");
  assert.equal(loadInProgressSession(userB, options).record?.session_id, "in-b");
});

test("快照一次性返回该身份未过期的进行中与最近揭晓", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const identity = resolveBlindStorageIdentity("user-snap");

  assert.deepEqual(loadBlindStorageSnapshot(identity, options), {
    storageAvailable: true,
    inProgress: null,
    lastRevealed: null,
  });

  assert.equal(
    saveInProgressSession(
      identity,
      createPersistedInProgressFromFlow(
        { sessionId: "snap-in", flow: makeFlow() },
        clock.now,
      ),
      options,
    ).ok,
    true,
  );
  assert.equal(
    saveLastRevealedResult(
      identity,
      createPersistedRevealedResult(
        makeRevealedParams({ sessionId: "snap-rev" }),
        clock.now,
      ),
      { ...options, clearInProgress: false },
    ).ok,
    true,
  );
  const both = loadBlindStorageSnapshot(identity, options);
  assert.equal(both.storageAvailable, true);
  assert.equal(both.inProgress?.session_id, "snap-in");
  assert.equal(both.lastRevealed?.session_id, "snap-rev");

  clock.advance(BLIND_IN_PROGRESS_TTL_MS);
  const afterInProgressExpired = loadBlindStorageSnapshot(identity, options);
  assert.equal(afterInProgressExpired.inProgress, null);
  assert.equal(afterInProgressExpired.lastRevealed?.session_id, "snap-rev");
  assert.equal(storage.raw(getInProgressStorageKey(identity)), null);

  clock.advance(BLIND_LAST_REVEALED_TTL_MS);
  const afterAllExpired = loadBlindStorageSnapshot(identity, options);
  assert.equal(afterAllExpired.inProgress, null);
  assert.equal(afterAllExpired.lastRevealed, null);
  assert.equal(afterAllExpired.storageAvailable, true);
  assert.equal(storage.raw(getLastRevealedStorageKey(identity)), null);
});

test("私有凭证红线剥离脏字段并禁止私有凭证写入底层存储", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const identity = resolveBlindStorageIdentity("user-secret");

  assert.equal(containsForbiddenPrivateCredentials('{"ok":true}'), false);
  for (const bad of [
    "/api/private-object?key=k",
    "grant=abc",
    "proof=def",
    "signature=ghi",
    "token=jkl",
    '{"grant":"abc"}',
    '{"proof":"abc"}',
    '{"display_url":"x"}',
    '{"thumb_url":"x"}',
    '{"image_url":"x"}',
    '{"signed_url":"x"}',
    '{"signature":"x"}',
    '{"token":"x"}',
  ]) {
    assert.equal(containsForbiddenPrivateCredentials(bad), true, bad);
  }

  const dirtyCandidate = {
    ...makeGroup().candidates[0],
    display_url: "/api/private-object?key=k&grant=g&proof=p",
    thumb_url: "/api/private-object?key=k&thumb=1",
    grant: "g",
    proof: "p",
    stable_id: {
      ...makeStableId(),
      grant: "g",
      proof: "p",
      signed_url: "/api/private-object?key=k",
    },
  };
  const dirtyGroup = {
    group_index: 0,
    subject_key: "desc:standing",
    token: "secret-token",
    signature: "secret-signature",
    candidates: [dirtyCandidate],
  } as unknown as BlindGroup;

  const stripped = stripBlindGroupForStorage(dirtyGroup);
  assert.equal(stripBlindGroupForStorage(null), null);
  assert.deepEqual(stripped, {
    group_index: 0,
    subject_key: "desc:standing",
    candidates: [
      {
        slot_index: 0,
        slot_id: "slot-0",
        subject_key: "desc:standing",
        combo_id: "run-a::col:1",
        stable_id: makeStableId(),
      },
    ],
  });

  const dirtySubmission = {
    group_index: 0,
    subject_key: "desc:standing",
    candidates: [
      {
        slot_index: 0,
        combo_id: "run-a::col:1",
        stable_id: {
          ...makeStableId(),
          grant: "g",
          proof: "p",
          token: "leak",
        },
      },
    ],
    selected_slot_indexes: [0],
    token: "submission-token",
  } as unknown as BlindGroupSubmission;
  const dirtyFlow = makeFlow({
    current_group: dirtyGroup,
    last_submitted_group: dirtyGroup,
    stashed_next_group: dirtyGroup,
    session: {
      ...createInitialBlindSession("free", null),
      submissions: [dirtySubmission],
    },
  });

  const inProgressKey = getInProgressStorageKey(identity);
  const savedInProgress = saveInProgressSession(
    identity,
    createPersistedInProgressFromFlow(
      { sessionId: "s-dirty-flow", flow: dirtyFlow },
      clock.now,
    ),
    options,
  );
  assert.equal(savedInProgress.ok, true);
  const rawInProgress = storage.raw(inProgressKey);
  assert.ok(rawInProgress);
  for (const forbidden of [
    "/api/private-object",
    "grant=",
    "proof=",
    '"grant"',
    '"proof"',
    '"display_url"',
    '"thumb_url"',
    '"image"',
    "secret-token",
    "secret-signature",
    "submission-token",
  ]) {
    assert.equal(
      rawInProgress.includes(forbidden),
      false,
      `raw in-progress contains ${forbidden}`,
    );
  }
  assert.equal(containsForbiddenPrivateCredentials(rawInProgress), false);
  const loadedInProgress = loadInProgressSession(identity, options);
  assert.equal(
    loadedInProgress.record?.current_group?.candidates[0]?.slot_id,
    "slot-0",
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(
      loadedInProgress.record?.current_group?.candidates[0] ?? {},
      "display_url",
    ),
    false,
  );

  const dirtyCombo = {
    ...makeRankedCombo(),
    token: "leak-token",
    signature: "leak-signature",
    display_url: "/api/private-object?key=k&grant=g",
    picked_images: [
      {
        ...makeStableId(),
        grant: "g",
        proof: "p",
      },
    ],
  } as unknown as BlindRankedCombo;
  const savedRevealed = saveLastRevealedResult(
    identity,
    createPersistedRevealedResult(
      makeRevealedParams({ sessionId: "s-dirty-reveal", combos: [dirtyCombo] }),
      clock.now,
    ),
    { ...options, clearInProgress: false },
  );
  assert.equal(savedRevealed.ok, true);
  const rawRevealed = storage.raw(getLastRevealedStorageKey(identity));
  assert.ok(rawRevealed);
  for (const forbidden of [
    "/api/private-object",
    "grant=",
    "proof=",
    '"grant"',
    '"proof"',
    '"display_url"',
    "leak-token",
    "leak-signature",
  ]) {
    assert.equal(
      rawRevealed.includes(forbidden),
      false,
      `raw revealed contains ${forbidden}`,
    );
  }
  assert.equal(containsForbiddenPrivateCredentials(rawRevealed), false);
  assert.deepEqual(
    loadLastRevealedResult(identity, options).record?.combos,
    [makeRankedCombo()],
  );

  const directDirtyRecord = {
    ...createPersistedInProgressFromFlow(
      {
        sessionId: "/api/private-object?key=k&grant=g&proof=p",
        flow: makeFlow(),
      },
      clock.now,
    ),
  };
  const rejected = saveInProgressSession(
    resolveBlindStorageIdentity("user-bad-field"),
    directDirtyRecord,
    options,
  );
  assert.equal(rejected.ok, false);
  assert.equal(rejected.storageAvailable, true);
  assert.equal(
    storage.raw(
      getInProgressStorageKey(resolveBlindStorageIdentity("user-bad-field")),
    ),
    null,
  );

  const directDirtyIdentity = resolveBlindStorageIdentity("user-direct");
  const directDirty = {
    ...createPersistedInProgressFromFlow(
      { sessionId: "s-direct", flow: makeFlow() },
      clock.now,
    ),
    token: "top-secret",
    display_url: "/api/private-object?key=k&grant=g",
    current_group: dirtyGroup,
  } as unknown as PersistedBlindInProgressSession;
  const savedDirect = saveInProgressSession(
    directDirtyIdentity,
    directDirty,
    options,
  );
  assert.equal(savedDirect.ok, true);
  const rawDirect = storage.raw(
    getInProgressStorageKey(directDirtyIdentity),
  );
  assert.ok(rawDirect);
  assert.equal(rawDirect.includes("top-secret"), false);
  assert.equal(rawDirect.includes("/api/private-object"), false);
  assert.equal(rawDirect.includes('"display_url"'), false);
  assert.equal(rawDirect.includes('"image"'), false);
});

test("存储不可用或抛出异常时所有 API 优雅降级不抛出", () => {
  const clock = makeClock();
  const identity = resolveBlindStorageIdentity("user-degrade");
  const inProgress = createPersistedInProgressFromFlow(
    { sessionId: "s-degrade", flow: makeFlow() },
    clock.now,
  );
  const revealed = createPersistedRevealedResult(
    makeRevealedParams({ sessionId: "s-degrade-reveal" }),
    clock.now,
  );
  const throwingGetStorage = (): StorageLike | null => {
    throw new DOMException("blocked", "SecurityError");
  };
  const quotaStorage: StorageLike = {
    getItem: () => null,
    setItem: () => {
      throw new DOMException("quota", "QuotaExceededError");
    },
    removeItem: () => {},
  };

  const scenarios = [
    { label: "storage=null", options: { storage: null, now: clock.now } },
    {
      label: "getStorage throws SecurityError",
      options: { getStorage: throwingGetStorage, now: clock.now },
    },
    {
      label: "setItem throws QuotaExceededError",
      options: { storage: quotaStorage, now: clock.now },
    },
  ];

  for (const { label, options } of scenarios) {
    assert.deepEqual(
      probeBlindStorageAvailability(options),
      { available: false },
      label,
    );

    const saveIn = saveInProgressSession(identity, inProgress, options);
    assert.equal(saveIn.ok, false, label);
    assert.equal(saveIn.storageAvailable, false, label);

    const loadIn = loadInProgressSession(identity, options);
    assert.equal(loadIn.record, null, label);
    assert.equal(loadIn.expired, false, label);
    assert.equal(loadIn.storageAvailable, false, label);

    const saveRevealed = saveLastRevealedResult(identity, revealed, options);
    assert.equal(saveRevealed.ok, false, label);
    assert.equal(saveRevealed.storageAvailable, false, label);

    const loadRevealed = loadLastRevealedResult(identity, options);
    assert.equal(loadRevealed.record, null, label);
    assert.equal(loadRevealed.expired, false, label);
    assert.equal(loadRevealed.storageAvailable, false, label);

    assert.deepEqual(
      loadBlindStorageSnapshot(identity, options),
      { storageAvailable: false, inProgress: null, lastRevealed: null },
      label,
    );
    assert.deepEqual(
      deleteInProgressSession(identity, options),
      { ok: false, storageAvailable: false },
      label,
    );
    assert.deepEqual(
      deleteLastRevealedResult(identity, options),
      { ok: false, storageAvailable: false },
      label,
    );
    assert.deepEqual(
      clearBlindStorageForIdentity(identity, options),
      { ok: false, storageAvailable: false },
      label,
    );
  }
});

test("默认存储解析在 window.localStorage 读取抛 SecurityError 时不抛出", () => {
  const globalScope = globalThis as unknown as {
    window?: Record<string, unknown>;
  };
  const originalWindow = globalScope.window;
  try {
    globalScope.window = {};
    Object.defineProperty(globalScope.window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    assert.deepEqual(probeBlindStorageAvailability(), { available: false });
    assert.equal(
      loadInProgressSession(resolveBlindStorageIdentity(null)).storageAvailable,
      false,
    );
    assert.equal(
      loadLastRevealedResult(resolveBlindStorageIdentity(null)).storageAvailable,
      false,
    );
  } finally {
    if (originalWindow === undefined) {
      delete globalScope.window;
    } else {
      globalScope.window = originalWindow;
    }
  }
});

test("非法 JSON 或注入凭证字段的脏记录读取时被拒绝并自动清理", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const identity = resolveBlindStorageIdentity("user-corrupt");
  const inProgressKey = getInProgressStorageKey(identity);
  const revealedKey = getLastRevealedStorageKey(identity);

  storage.seed(inProgressKey, "{not-json");
  const invalidJson = loadInProgressSession(identity, options);
  assert.equal(invalidJson.record, null);
  assert.equal(invalidJson.expired, false);
  assert.equal(invalidJson.storageAvailable, true);
  assert.equal(storage.raw(inProgressKey), null);

  const validInProgress = createPersistedInProgressFromFlow(
    { sessionId: "in-tamper", flow: makeFlow() },
    clock.now,
  );
  storage.seed(
    inProgressKey,
    JSON.stringify({ ...validInProgress, version: 2 }),
  );
  assert.equal(loadInProgressSession(identity, options).record, null);
  assert.equal(storage.raw(inProgressKey), null);

  storage.seed(
    inProgressKey,
    JSON.stringify({ ...validInProgress, grant: "secret-grant" }),
  );
  const injectedGrant = loadInProgressSession(identity, options);
  assert.equal(injectedGrant.record, null);
  assert.equal(injectedGrant.expired, false);
  assert.equal(injectedGrant.storageAvailable, true);
  assert.equal(storage.raw(inProgressKey), null);

  storage.seed(
    inProgressKey,
    JSON.stringify({ ...validInProgress, grant: "secret-grant" }),
  );
  const snapshot = loadBlindStorageSnapshot(identity, options);
  assert.equal(snapshot.inProgress, null);
  assert.equal(snapshot.storageAvailable, true);
  assert.equal(storage.raw(inProgressKey), null);

  const currentGroup = validInProgress.current_group;
  assert.ok(currentGroup);
  storage.seed(
    inProgressKey,
    JSON.stringify({
      ...validInProgress,
      current_group: {
        ...currentGroup,
        candidates: [
          {
            ...currentGroup.candidates[0],
            stable_id: { ...makeStableId(), cache_key: "" },
          },
        ],
      },
    }),
  );
  assert.equal(loadInProgressSession(identity, options).record, null);
  assert.equal(storage.raw(inProgressKey), null);

  storage.seed(revealedKey, "{bad");
  const invalidRevealedJson = loadLastRevealedResult(identity, options);
  assert.equal(invalidRevealedJson.record, null);
  assert.equal(invalidRevealedJson.storageAvailable, true);
  assert.equal(storage.raw(revealedKey), null);

  const validRevealed = createPersistedRevealedResult(
    makeRevealedParams({ sessionId: "rev-tamper" }),
    clock.now,
  );
  storage.seed(revealedKey, JSON.stringify({ ...validRevealed, proof: "p" }));
  const injectedProof = loadLastRevealedResult(identity, options);
  assert.equal(injectedProof.record, null);
  assert.equal(injectedProof.expired, false);
  assert.equal(storage.raw(revealedKey), null);

  const firstCombo = validRevealed.combos[0];
  assert.ok(firstCombo);
  storage.seed(
    revealedKey,
    JSON.stringify({
      ...validRevealed,
      combos: [
        {
          ...firstCombo,
          picked_images: [{ ...makeStableId(), run_dir: "../escape" }],
        },
      ],
    }),
  );
  assert.equal(loadLastRevealedResult(identity, options).record, null);
  assert.equal(storage.raw(revealedKey), null);
});

test("保留收藏意图 15 分钟到期失效且按身份隔离", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const userA = resolveBlindStorageIdentity("user-a");
  const userB = resolveBlindStorageIdentity("user-b");
  const keyA = getPendingFavoriteStorageKey(userA);

  const intent: PendingFavoriteIntent = {
    version: 1,
    style_key: "col:1",
    label: "画师一",
    action: "favorite_and_compare",
    created_at: clock.now(),
  };
  const saved = savePendingFavoriteIntent(userA, intent, options);
  assert.equal(saved.ok, true);
  assert.equal(saved.storageAvailable, true);
  assert.equal(loadPendingFavoriteIntent(userB, options).record, null);

  clock.advance(BLIND_PENDING_FAVORITE_TTL_MS - 1);
  const stillValid = loadPendingFavoriteIntent(userA, options);
  assert.equal(stillValid.storageAvailable, true);
  assert.equal(stillValid.expired, false);
  assert.deepEqual(stillValid.record, intent);
  assert.notEqual(storage.raw(keyA), null);

  clock.advance(1);
  const expired = loadPendingFavoriteIntent(userA, options);
  assert.equal(expired.record, null);
  assert.equal(expired.expired, true);
  assert.equal(expired.storageAvailable, true);
  assert.equal(storage.raw(keyA), null);

  const freshIntent: PendingFavoriteIntent = {
    ...intent,
    created_at: clock.now(),
  };
  assert.equal(savePendingFavoriteIntent(userA, freshIntent, options).ok, true);
  assert.equal(savePendingFavoriteIntent(userB, freshIntent, options).ok, true);
  assert.deepEqual(clearPendingFavoriteIntent(userA, options), {
    ok: true,
    storageAvailable: true,
  });
  assert.equal(loadPendingFavoriteIntent(userA, options).record, null);
  assert.equal(loadPendingFavoriteIntent(userB, options).record?.style_key, "col:1");

  const dirtyIntent = {
    ...freshIntent,
    token: "leak-token",
    display_url: "/api/private-object?key=k&grant=g",
  } as unknown as PendingFavoriteIntent;
  assert.equal(savePendingFavoriteIntent(userA, dirtyIntent, options).ok, true);
  const rawDirty = storage.raw(keyA);
  assert.ok(rawDirty);
  assert.equal(rawDirty.includes("leak-token"), false);
  assert.equal(rawDirty.includes("/api/private-object"), false);
  assert.equal(rawDirty.includes('"display_url"'), false);

  const forbiddenIntent: PendingFavoriteIntent = {
    ...freshIntent,
    label: "/api/private-object?key=k&grant=g",
  };
  const rejected = savePendingFavoriteIntent(userA, forbiddenIntent, options);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.storageAvailable, true);
  assert.equal(loadPendingFavoriteIntent(userA, options).record?.label, "画师一");
});

test("游客揭晓结果一次性带入并在消费后清除", () => {
  const storage = new MemoryStorage();
  const clock = makeClock();
  const options = { storage, now: clock.now };
  const key = getGuestRevealHandoffStorageKey();

  const revealed = createPersistedRevealedResult(
    makeRevealedParams({ sessionId: "s-handoff" }),
    clock.now,
  );
  const dirtyCombo = {
    ...makeRankedCombo(),
    token: "leak-token",
    display_url: "/api/private-object?key=k&grant=g",
  } as unknown as BlindRankedCombo;
  const handoff: GuestRevealHandoff = {
    version: 1,
    created_at: clock.now(),
    result: createPersistedRevealedResult(
      makeRevealedParams({ sessionId: "s-handoff", combos: [dirtyCombo] }),
      clock.now,
    ),
  };
  const saved = saveGuestRevealHandoff(
    {
      ...handoff,
      token: "leak-token",
    } as unknown as GuestRevealHandoff,
    options,
  );
  assert.equal(saved.ok, true);
  assert.equal(saved.storageAvailable, true);
  const raw = storage.raw(key);
  assert.ok(raw);
  assert.equal(raw.includes("leak-token"), false);
  assert.equal(raw.includes("/api/private-object"), false);
  assert.equal(raw.includes('"display_url"'), false);

  const consumed = consumeGuestRevealHandoff(options);
  assert.equal(consumed.storageAvailable, true);
  assert.equal(consumed.expired, false);
  assert.equal(consumed.record?.result.session_id, "s-handoff");
  assert.deepEqual(consumed.record?.result.combos, [makeRankedCombo()]);
  assert.equal(storage.raw(key), null);

  const second = consumeGuestRevealHandoff(options);
  assert.equal(second.record, null);
  assert.equal(second.expired, false);
  assert.equal(second.storageAvailable, true);

  const expiring: GuestRevealHandoff = {
    version: 1,
    created_at: clock.now(),
    result: revealed,
  };
  assert.equal(saveGuestRevealHandoff(expiring, options).ok, true);
  clock.advance(BLIND_GUEST_HANDOFF_TTL_MS);
  const expired = consumeGuestRevealHandoff(options);
  assert.equal(expired.record, null);
  assert.equal(expired.expired, true);
  assert.equal(expired.storageAvailable, true);
  assert.equal(storage.raw(key), null);

  assert.equal(saveGuestRevealHandoff(expiring, options).ok, true);
  assert.deepEqual(clearGuestRevealHandoff(options), {
    ok: true,
    storageAvailable: true,
  });
  assert.equal(storage.raw(key), null);
  const unavailable = consumeGuestRevealHandoff({ storage: null });
  assert.equal(unavailable.record, null);
  assert.equal(unavailable.storageAvailable, false);
  assert.deepEqual(clearGuestRevealHandoff({ storage: null }), {
    ok: false,
    storageAvailable: false,
  });
  assert.equal(
    saveGuestRevealHandoff(expiring, { storage: null }).storageAvailable,
    false,
  );
});
