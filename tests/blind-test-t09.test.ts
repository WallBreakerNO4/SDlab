import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { drawNextBlindGroup } from "../lib/blind-test/sampler";
import {
  aggregateBlindResults,
  applyDrawnGroup,
  applyExhaustedDraw,
  commitCurrentGroup,
  createInitialBlindSession,
  createInitialPickingFlow,
  lockBlindFlowAsRevealed,
  reconcileFlowForVisibilityChange,
  recomputeBlindSessionFromSubmissions,
  rollbackToPreviousGroup,
  togglePickingSlot,
  type BlindPickingFlowState,
} from "../lib/blind-test/session";
import type {
  BlindCandidateCard,
  BlindGroup,
  BlindRawCellCandidate,
} from "../lib/blind-test/types";
import {
  filterEligiblePool,
  getBlindVisibilityRank,
  isVisibilityNarrower,
  isVisibilityWider,
  parseExcludeNsfwQueryParam,
  resolveBlindVisibility,
  selectVisibleImageVariants,
  shouldShowSessionNsfwToggle,
} from "../lib/blind-test/visibility";

test("可见性优先级与收窄/扩大判定", () => {
  assert.equal(getBlindVisibilityRank("public"), 0);
  assert.equal(getBlindVisibilityRank("auth_sfw"), 1);
  assert.equal(getBlindVisibilityRank("auth_nsfw"), 2);

  assert.equal(isVisibilityNarrower("auth_sfw", "auth_nsfw"), true);
  assert.equal(isVisibilityNarrower("public", "auth_nsfw"), true);
  assert.equal(isVisibilityNarrower("public", "auth_sfw"), true);
  assert.equal(isVisibilityNarrower("auth_nsfw", "auth_nsfw"), false);
  assert.equal(isVisibilityNarrower("auth_nsfw", "auth_sfw"), false);

  assert.equal(isVisibilityWider("auth_nsfw", "auth_sfw"), true);
  assert.equal(isVisibilityWider("auth_nsfw", "public"), true);
  assert.equal(isVisibilityWider("auth_sfw", "public"), true);
  assert.equal(isVisibilityWider("public", "public"), false);
  assert.equal(isVisibilityWider("auth_sfw", "auth_nsfw"), false);
});

test("本局不含 NSFW 开关仅在登录且全站 NSFW 开启时显示", () => {
  const cases: Array<{
    isAuthenticated: boolean;
    globalShowNsfw: boolean;
    nsfwEnabled: boolean;
    expected: boolean;
  }> = [
    {
      isAuthenticated: true,
      globalShowNsfw: true,
      nsfwEnabled: true,
      expected: true,
    },
    {
      isAuthenticated: true,
      globalShowNsfw: true,
      nsfwEnabled: false,
      expected: false,
    },
    {
      isAuthenticated: true,
      globalShowNsfw: false,
      nsfwEnabled: true,
      expected: false,
    },
    {
      isAuthenticated: false,
      globalShowNsfw: true,
      nsfwEnabled: true,
      expected: false,
    },
    {
      isAuthenticated: false,
      globalShowNsfw: false,
      nsfwEnabled: false,
      expected: false,
    },
    {
      isAuthenticated: true,
      globalShowNsfw: false,
      nsfwEnabled: false,
      expected: false,
    },
    {
      isAuthenticated: false,
      globalShowNsfw: true,
      nsfwEnabled: false,
      expected: false,
    },
    {
      isAuthenticated: false,
      globalShowNsfw: false,
      nsfwEnabled: true,
      expected: false,
    },
  ];
  for (const entry of cases) {
    assert.equal(
      shouldShowSessionNsfwToggle({
        isAuthenticated: entry.isAuthenticated,
        globalShowNsfw: entry.globalShowNsfw,
        nsfwEnabled: entry.nsfwEnabled,
      }),
      entry.expected,
      JSON.stringify(entry),
    );
  }
});

test("解析 excludeNsfw 查询参数只接受 1 或 true", () => {
  assert.equal(parseExcludeNsfwQueryParam("https://x.test/api?excludeNsfw=1"), true);
  assert.equal(parseExcludeNsfwQueryParam("https://x.test/api?excludeNsfw=true"), true);
  assert.equal(parseExcludeNsfwQueryParam("?excludeNsfw=TRUE"), true);
  assert.equal(parseExcludeNsfwQueryParam("https://x.test/api?excludeNsfw=0"), false);
  assert.equal(parseExcludeNsfwQueryParam("https://x.test/api?excludeNsfw=false"), false);
  assert.equal(parseExcludeNsfwQueryParam("https://x.test/api?excludeNsfw="), false);
  assert.equal(parseExcludeNsfwQueryParam("https://x.test/api"), false);
  assert.equal(
    parseExcludeNsfwQueryParam(new URL("https://x.test/api?excludeNsfw=1")),
    true,
  );
  assert.equal(
    parseExcludeNsfwQueryParam(new URLSearchParams({ excludeNsfw: "true" })),
    true,
  );
  assert.equal(
    parseExcludeNsfwQueryParam(new URLSearchParams({ excludeNsfw: "no" })),
    false,
  );
});

test("可见性解析不允许客户端参数扩大范围", () => {
  assert.equal(
    resolveBlindVisibility({
      isAuthenticated: false,
      globalShowNsfw: true,
      nsfwEnabled: true,
      excludeNsfwInSession: false,
    }),
    "public",
  );
  assert.equal(
    resolveBlindVisibility({
      isAuthenticated: true,
      globalShowNsfw: false,
      nsfwEnabled: true,
      excludeNsfwInSession: false,
    }),
    "auth_sfw",
  );
  assert.equal(
    resolveBlindVisibility({
      isAuthenticated: true,
      globalShowNsfw: true,
      nsfwEnabled: false,
      excludeNsfwInSession: false,
    }),
    "auth_sfw",
  );
  assert.equal(
    resolveBlindVisibility({
      isAuthenticated: true,
      globalShowNsfw: true,
      nsfwEnabled: true,
      excludeNsfwInSession: true,
    }),
    "auth_sfw",
  );
});

function makeRawCandidate(options: {
  subjectKey: string;
  styleIndex: number;
  category: "normal" | "advance" | "nsfw";
  bucket: "public" | "private";
  runDir?: string;
}): BlindRawCellCandidate {
  const runDir = options.runDir ?? "run-a";
  const id = `${options.subjectKey}-${options.styleIndex}`;
  const variant = {
    bucket: options.bucket,
    key: `runs/${runDir}/sha256/aa/${id}/display_webp.webp`,
    cache_key: `cache-${id}`,
  } as const;
  return {
    run_dir: runDir,
    model_name: "Model A",
    style_key: `col:${options.styleIndex}`,
    y_index: options.styleIndex,
    x_index: 0,
    batch_index: 0,
    subject_key: options.subjectKey,
    subject_label: { zh: options.subjectKey },
    category: options.category,
    width: 512,
    height: 768,
    blurhash: null,
    thumb_webp: variant,
    thumb_avif: null,
    display_webp: variant,
    display_avif: null,
  };
}

test("公开口径严格按可见性变体判定而非非 NSFW", () => {
  const normalPublic = makeRawCandidate({
    subjectKey: "desc:public",
    styleIndex: 0,
    category: "normal",
    bucket: "public",
  });
  const advancePrivate = makeRawCandidate({
    subjectKey: "desc:advance",
    styleIndex: 1,
    category: "advance",
    bucket: "private",
  });
  const nsfwPublicBucket = makeRawCandidate({
    subjectKey: "desc:nsfw",
    styleIndex: 2,
    category: "nsfw",
    bucket: "public",
  });
  const normalPrivate = makeRawCandidate({
    subjectKey: "desc:private-normal",
    styleIndex: 3,
    category: "normal",
    bucket: "private",
  });

  assert.equal(
    selectVisibleImageVariants(normalPublic, "public")?.isPrivate,
    false,
  );
  assert.equal(selectVisibleImageVariants(advancePrivate, "public"), null);
  assert.equal(selectVisibleImageVariants(nsfwPublicBucket, "public"), null);
  assert.equal(selectVisibleImageVariants(normalPrivate, "public"), null);
  assert.ok(selectVisibleImageVariants(advancePrivate, "auth_sfw"));
  assert.equal(selectVisibleImageVariants(nsfwPublicBucket, "auth_sfw"), null);
  assert.ok(selectVisibleImageVariants(nsfwPublicBucket, "auth_nsfw"));
  assert.ok(selectVisibleImageVariants(normalPrivate, "auth_sfw"));

  assert.deepEqual(
    filterEligiblePool(
      [normalPublic, advancePrivate, nsfwPublicBucket, normalPrivate],
      "public",
    ).map((candidate) => candidate.subject_key),
    ["desc:public"],
  );
  assert.deepEqual(
    filterEligiblePool(
      [normalPublic, advancePrivate, nsfwPublicBucket, normalPrivate],
      "auth_sfw",
    ).map((candidate) => candidate.subject_key),
    ["desc:public", "desc:advance", "desc:private-normal"],
  );
  assert.deepEqual(
    filterEligiblePool(
      [normalPublic, advancePrivate, nsfwPublicBucket, normalPrivate],
      "auth_nsfw",
    ).map((candidate) => candidate.subject_key),
    ["desc:public", "desc:advance", "desc:nsfw", "desc:private-normal"],
  );
});

test("初始局与本局收窄选项写入会话并在重算时保留", () => {
  const defaultSession = createInitialBlindSession();
  assert.equal(defaultSession.exclude_nsfw_in_session, undefined);
  assert.equal(
    createInitialBlindSession("free", null, { excludeNsfwInSession: true })
      .exclude_nsfw_in_session,
    true,
  );
  const flow = createInitialPickingFlow("model", "run-a", {
    excludeNsfwInSession: true,
  });
  assert.equal(flow.session.exclude_nsfw_in_session, true);
  assert.equal(flow.session.mode, "model");
  assert.equal(flow.session.target_run_dir, "run-a");

  const recomputed = recomputeBlindSessionFromSubmissions(flow.session, []);
  assert.equal(recomputed.exclude_nsfw_in_session, true);
  assert.equal(
    recomputeBlindSessionFromSubmissions(defaultSession, [])
      .exclude_nsfw_in_session,
    undefined,
  );
});

function makeCard(
  groupIndex: number,
  slotIndex: number,
  options: { isPrivate?: boolean; runDir?: string } = {},
): BlindCandidateCard {
  const runDir = options.runDir ?? "run-a";
  const styleKey = `col:${slotIndex}`;
  return {
    slot_index: slotIndex,
    slot_id: `g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:subject-${groupIndex}`,
    combo_id: `${runDir}::${styleKey}`,
    stable_id: {
      run_dir: runDir,
      y_index: slotIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `blind-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock/${groupIndex}-${slotIndex}.svg`,
      thumb_url: null,
      width: 512,
      height: 768,
      blurhash: null,
      is_private: options.isPrivate === true,
    },
  };
}

function makeGroup(
  groupIndex: number,
  options: { isPrivate?: boolean; allPrivate?: boolean } = {},
): BlindGroup {
  return {
    group_index: groupIndex,
    subject_key: `desc:subject-${groupIndex}`,
    candidates: [0, 1, 2, 3].map((slotIndex) =>
      makeCard(groupIndex, slotIndex, {
        isPrivate:
          options.allPrivate === true ||
          (options.isPrivate === true && slotIndex === 0),
      }),
    ),
  };
}

function makeSubmittedAndCurrentFlow(options: {
  groupIndex?: number;
  stashed?: boolean;
} = {}): BlindPickingFlowState {
  const groupIndex = options.groupIndex ?? 0;
  let flow = createInitialPickingFlow();
  flow = applyDrawnGroup(flow, makeGroup(groupIndex, { isPrivate: true }));
  flow = togglePickingSlot(flow, 0);
  const commit = commitCurrentGroup(flow, "selected");
  flow = applyDrawnGroup(
    commit.nextFlow,
    makeGroup(groupIndex + 1, { isPrivate: true, allPrivate: true }),
  );
  if (options.stashed === true) {
    flow = rollbackToPreviousGroup(flow);
  }
  return flow;
}

test("可见性收窄时保留历史与偏好并丢弃超权的未提交组", () => {
  for (const [previous, next] of [
    ["auth_nsfw", "auth_sfw"],
    ["auth_nsfw", "public"],
    ["auth_sfw", "public"],
  ] as const) {
    const flow = makeSubmittedAndCurrentFlow();
    const before = aggregateBlindResults(flow.session.submissions);
    assert.equal(before.length, 1);
    const result = reconcileFlowForVisibilityChange(flow, {
      previousVisibility: previous,
      nextVisibility: next,
      currentGroupVisibility: previous,
      stashedGroupVisibility: null,
    });
    assert.equal(result.droppedCurrentGroup, true, `${previous}->${next}`);
    assert.equal(result.droppedStashedNextGroup, false);
    assert.equal(result.clearedExhausted, false);
    assert.equal(result.nextFlow.current_group, null);
    assert.deepEqual(result.nextFlow.selected_slots, []);
    assert.deepEqual(
      result.nextFlow.session.submissions,
      flow.session.submissions,
    );
    assert.deepEqual(
      aggregateBlindResults(result.nextFlow.session.submissions),
      before,
    );
  }
});

test("公开收窄会丢弃含私有图片的未提交组即使缺少原可见性标记", () => {
  const flow = makeSubmittedAndCurrentFlow();
  const result = reconcileFlowForVisibilityChange(flow, {
    previousVisibility: "auth_sfw",
    nextVisibility: "public",
    currentGroupVisibility: null,
    stashedGroupVisibility: null,
  });
  assert.equal(result.droppedCurrentGroup, true);
  assert.equal(result.nextFlow.current_group, null);
});

test("回退暂存组在收窄时被丢弃但编辑中当前组与历史保留", () => {
  const flow = makeSubmittedAndCurrentFlow({ stashed: true });
  assert.ok(flow.stashed_next_group);
  assert.equal(flow.is_editing_previous, true);
  const before = aggregateBlindResults(flow.session.submissions);

  const result = reconcileFlowForVisibilityChange(flow, {
    previousVisibility: "auth_nsfw",
    nextVisibility: "auth_sfw",
    currentGroupVisibility: "auth_nsfw",
    stashedGroupVisibility: "auth_nsfw",
  });
  assert.equal(result.droppedStashedNextGroup, true);
  assert.equal(result.droppedCurrentGroup, false);
  assert.equal(result.nextFlow.stashed_next_group, null);
  assert.equal(result.nextFlow.stashed_exhausted, false);
  assert.ok(result.nextFlow.current_group);
  assert.equal(result.nextFlow.is_editing_previous, true);
  assert.deepEqual(
    aggregateBlindResults(result.nextFlow.session.submissions),
    before,
  );
});

test("可见性扩大保留历史与合法当前组并复位耗尽状态", () => {
  let flow = createInitialPickingFlow();
  flow = applyDrawnGroup(flow, makeGroup(0, { isPrivate: true }));
  flow = togglePickingSlot(flow, 0);
  const commit = commitCurrentGroup(flow, "selected");
  const exhaustedFlow = applyExhaustedDraw(commit.nextFlow);
  const before = aggregateBlindResults(exhaustedFlow.session.submissions);

  const widened = reconcileFlowForVisibilityChange(exhaustedFlow, {
    previousVisibility: "public",
    nextVisibility: "auth_sfw",
    currentGroupVisibility: null,
    stashedGroupVisibility: null,
  });
  assert.equal(widened.clearedExhausted, true);
  assert.equal(widened.droppedCurrentGroup, false);
  assert.equal(widened.droppedStashedNextGroup, false);
  assert.equal(widened.nextFlow.exhausted, false);
  assert.equal(widened.nextFlow.stashed_exhausted, false);
  assert.deepEqual(
    aggregateBlindResults(widened.nextFlow.session.submissions),
    before,
  );

  let withCurrent = createInitialPickingFlow();
  withCurrent = applyDrawnGroup(withCurrent, makeGroup(0, { isPrivate: true }));
  const widenedWithCurrent = reconcileFlowForVisibilityChange(withCurrent, {
    previousVisibility: "auth_sfw",
    nextVisibility: "auth_nsfw",
    currentGroupVisibility: "auth_sfw",
    stashedGroupVisibility: null,
  });
  assert.equal(widenedWithCurrent.droppedCurrentGroup, false);
  assert.equal(widenedWithCurrent.nextFlow.current_group !== null, true);
  assert.equal(widenedWithCurrent.clearedExhausted, false);

  const stashedExhaustedFlow: BlindPickingFlowState = {
    ...withCurrent,
    stashed_exhausted: true,
  };
  const widenedStash = reconcileFlowForVisibilityChange(stashedExhaustedFlow, {
    previousVisibility: "public",
    nextVisibility: "auth_nsfw",
    currentGroupVisibility: "public",
    stashedGroupVisibility: null,
  });
  assert.equal(widenedStash.nextFlow.stashed_exhausted, false);
});

test("已揭晓的局不因可见性变化而改写", () => {
  const flow = lockBlindFlowAsRevealed(makeSubmittedAndCurrentFlow());
  const result = reconcileFlowForVisibilityChange(flow, {
    previousVisibility: "auth_nsfw",
    nextVisibility: "public",
    currentGroupVisibility: "auth_nsfw",
    stashedGroupVisibility: "auth_nsfw",
  });
  assert.strictEqual(result.nextFlow, flow);
  assert.equal(result.droppedCurrentGroup, false);
  assert.equal(result.droppedStashedNextGroup, false);
  assert.equal(result.clearedExhausted, false);
});

test("模拟局中权限变化后出题严格落在最新可见范围且历史保留", () => {
  const pool: BlindRawCellCandidate[] = [
    ...[0, 1, 2, 3].map((styleIndex) =>
      makeRawCandidate({
        subjectKey: "desc:public",
        styleIndex,
        category: "normal",
        bucket: "public",
        runDir: "run-public",
      }),
    ),
    ...[0, 1, 2, 3].map((styleIndex) =>
      makeRawCandidate({
        subjectKey: "desc:advance",
        styleIndex,
        category: "advance",
        bucket: "private",
        runDir: "run-advance",
      }),
    ),
    ...[0, 1, 2, 3].map((styleIndex) =>
      makeRawCandidate({
        subjectKey: "desc:nsfw",
        styleIndex,
        category: "nsfw",
        bucket: "private",
        runDir: "run-nsfw",
      }),
    ),
  ];
  const rng = () => 0.1;
  const widePool = filterEligiblePool(pool, "auth_nsfw");
  assert.equal(widePool.length, 12);
  const wideDraw = drawNextBlindGroup(widePool, { mode: "free" }, rng);
  assert.equal(wideDraw.exhausted, false);
  if (wideDraw.exhausted) return;
  const drawnGroup: BlindGroup = {
    group_index: 0,
    subject_key: wideDraw.group.subject_key,
    candidates: wideDraw.group.candidates.map((item) => ({
      slot_index: item.slot_index,
      slot_id: item.slot_id,
      subject_key: wideDraw.group.subject_key,
      combo_id: `${item.candidate.run_dir}::${item.candidate.style_key}`,
      stable_id: {
        run_dir: item.candidate.run_dir,
        y_index: item.candidate.y_index,
        x_index: item.candidate.x_index,
        batch_index: item.candidate.batch_index,
        cache_key:
          item.candidate.display_webp?.cache_key ??
          item.candidate.thumb_webp?.cache_key ??
          "",
      },
      image: {
        display_url: "/mock.svg",
        thumb_url: null,
        width: 512,
        height: 768,
        blurhash: null,
        is_private: item.candidate.display_webp?.bucket === "private",
      },
    })),
  };
  let flow = applyDrawnGroup(createInitialPickingFlow(), drawnGroup);
  flow = togglePickingSlot(flow, 0);
  const commit = commitCurrentGroup(flow, "selected");
  const history = commit.nextFlow.session.submissions;
  assert.equal(history.length, 1);
  const before = aggregateBlindResults(history);
  assert.equal(before.length, 1);

  const narrowedPool = filterEligiblePool(pool, "auth_sfw");
  assert.ok(
    narrowedPool.every(
      (candidate) =>
        candidate.category === "normal" || candidate.category === "advance",
    ),
  );
  const redraw = drawNextBlindGroup(
    narrowedPool,
    {
      mode: "free",
      shownImageKeys: commit.nextFlow.session.shown_image_keys,
      shownStyleKeys: commit.nextFlow.session.shown_style_keys,
      shownSubjectKeys: commit.nextFlow.session.shown_subject_keys,
      lastSubjectKey: commit.nextFlow.session.last_subject_key,
      modelAppearances: commit.nextFlow.session.model_appearances,
      groupIndex: 1,
    },
    rng,
  );
  assert.equal(redraw.exhausted, false);
  if (!redraw.exhausted) {
    for (const item of redraw.group.candidates) {
      assert.notEqual(item.candidate.category, "nsfw");
    }
  }

  const publicPool = filterEligiblePool(pool, "public");
  assert.equal(publicPool.length, 4);
  assert.ok(
    publicPool.every(
      (candidate) =>
        candidate.category === "normal" &&
        candidate.display_webp?.bucket === "public",
    ),
  );

  const reconciled = reconcileFlowForVisibilityChange(
    applyDrawnGroup(commit.nextFlow, makeGroup(1, { allPrivate: true })),
    {
      previousVisibility: "auth_nsfw",
      nextVisibility: "auth_sfw",
      currentGroupVisibility: "auth_nsfw",
      stashedGroupVisibility: null,
    },
  );
  assert.deepEqual(
    aggregateBlindResults(reconciled.nextFlow.session.submissions),
    before,
  );
});

test("T09 新增盲测文案在中英文中对称且非空", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const zh = JSON.parse(
    readFileSync(path.join(root, "messages/zh.json"), "utf8"),
  ) as Record<string, Record<string, unknown>>;
  const en = JSON.parse(
    readFileSync(path.join(root, "messages/en.json"), "utf8"),
  ) as Record<string, Record<string, unknown>>;

  for (const key of [
    "sessionScopeTitle",
    "excludeNsfwLabel",
    "excludeNsfwDescription",
  ]) {
    for (const [locale, messages] of [
      ["zh", zh],
      ["en", en],
    ] as const) {
      const value = messages.blindTest?.[key];
      assert.equal(
        typeof value,
        "string",
        `${locale}.blindTest.${key} 应为字符串`,
      );
      assert.ok(
        (value as string).trim().length > 0,
        `${locale}.blindTest.${key} 不应为空`,
      );
    }
  }

  assert.deepEqual(
    Object.keys(zh.blindTest ?? {}).sort(),
    Object.keys(en.blindTest ?? {}).sort(),
    "blindTest namespace 中英文 key 必须一致",
  );
});
