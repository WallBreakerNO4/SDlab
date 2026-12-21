import assert from "node:assert/strict";
import test from "node:test";

import {
  FAVORITES_MOBILE_BREAKPOINT_PX,
  FAVORITES_MOBILE_MODE_ITEMS,
  FAVORITES_MOBILE_PAIR_MODELS_STORAGE_KEY,
  FAVORITES_MOBILE_SELECTED_MODEL_STORAGE_KEY,
  buildFavoriteModelJumpHref,
  collectComparisonSceneXIndexes,
  collectReadyRowsByRunDir,
  createInitialComparisonSyncIndexState,
  formatFavoriteModelJumpHash,
  getActiveMobileModels,
  getExactComparisonSceneDescription,
  isFavoritesMobileWidth,
  makeComparisonCellKey,
  mergeComparisonSliceWindow,
  mergeCoveredComparisonCells,
  readStoredMobilePairModels,
  resolveComparisonSyncRawIndex,
  resolveSceneAlignedSlide,
  resolveSelectedPairModelRunDirs,
  resolveSelectedSingleModelRunDir,
  selectPairModelRunDir,
  shiftComparisonSyncIndexState,
  swapPairModelRunDirs,
  transitionComparisonSyncIndexState,
  writeStoredMobilePairModels,
} from "../components/favorites/mobile-browse-types";
import type {
  ComparisonSlide,
  StyleComparisonAccess,
  StyleComparisonModel,
  StyleComparisonPlacement,
  StyleComparisonSliceResponse,
} from "../lib/style-comparison";

function createModel(
  runDir: string,
  status?: StyleComparisonModel["status"],
): StyleComparisonModel {
  return {
    run_dir: runDir,
    name: null,
    created_at: "2026-01-01T00:00:00.000Z",
    ...(status === undefined ? {} : { status }),
    x_columns: [],
  };
}

test("mobile width breakpoint is exclusive at 768px", () => {
  assert.equal(FAVORITES_MOBILE_BREAKPOINT_PX, 768);
  assert.equal(isFavoritesMobileWidth(0), false);
  assert.equal(isFavoritesMobileWidth(320), true);
  assert.equal(isFavoritesMobileWidth(430), true);
  assert.equal(isFavoritesMobileWidth(767), true);
  assert.equal(isFavoritesMobileWidth(768), false);
  assert.equal(isFavoritesMobileWidth(844), false);
  assert.equal(isFavoritesMobileWidth(1440), false);
});

test("mobile browser exposes single, pair and matrix modes in #30", () => {
  assert.equal(
    FAVORITES_MOBILE_SELECTED_MODEL_STORAGE_KEY,
    "sdlab:favorites:mobile-selected-model",
  );
  assert.equal(
    FAVORITES_MOBILE_PAIR_MODELS_STORAGE_KEY,
    "sdlab:favorites:mobile-pair-models",
  );
  assert.deepEqual(FAVORITES_MOBILE_MODE_ITEMS, [
    { mode: "single", available: true },
    { mode: "pair", available: true },
    { mode: "matrix", available: true },
  ]);
});

test("selected single model defaults to the first complete model", () => {
  const models = [createModel("model-a"), createModel("model-b")];
  assert.equal(resolveSelectedSingleModelRunDir(models, null), "model-a");
  assert.equal(resolveSelectedSingleModelRunDir(models, undefined), "model-a");
});

test("selected single model keeps a preferred complete model", () => {
  const models = [createModel("model-a"), createModel("model-b")];
  assert.equal(resolveSelectedSingleModelRunDir(models, "model-b"), "model-b");
});

test("selected single model falls back to the first complete model when preference is missing", () => {
  const models = [createModel("model-a"), createModel("model-b")];
  assert.equal(
    resolveSelectedSingleModelRunDir(models, "model-deleted"),
    "model-a",
  );
});

test("selected single model never picks an in-progress model", () => {
  const models = [
    createModel("model-a", "in_progress"),
    createModel("model-b", "complete"),
  ];
  assert.equal(resolveSelectedSingleModelRunDir(models, "model-a"), "model-b");
  assert.equal(resolveSelectedSingleModelRunDir(models, null), "model-b");
});

test("selected single model treats missing historical status as complete", () => {
  const models = [createModel("model-a"), createModel("model-b", "in_progress")];
  assert.equal(resolveSelectedSingleModelRunDir(models, "model-b"), "model-a");
});

test("selected single model returns null when no complete model exists", () => {
  assert.equal(resolveSelectedSingleModelRunDir([], null), null);
  assert.equal(
    resolveSelectedSingleModelRunDir(
      [createModel("model-a", "in_progress")],
      "model-a",
    ),
    null,
  );
});

test("active mobile models in single mode returns exactly the selected complete model", () => {
  const completeModels = [
    createModel("model-a"),
    createModel("model-b", "in_progress"),
    createModel("model-c"),
  ];
  const visibleModels = [createModel("model-a"), createModel("model-c")];

  const active = getActiveMobileModels(
    "single",
    completeModels,
    visibleModels,
    "model-c",
  );
  assert.deepEqual(
    active.map((model) => model.run_dir),
    ["model-c"],
  );

  const fallback = getActiveMobileModels(
    "single",
    completeModels,
    visibleModels,
    "model-b",
  );
  assert.deepEqual(
    fallback.map((model) => model.run_dir),
    ["model-a"],
  );
});

test("active mobile models never include in-progress models in single mode", () => {
  const active = getActiveMobileModels(
    "single",
    [createModel("model-a", "in_progress")],
    [createModel("model-a", "in_progress")],
    "model-a",
  );
  assert.deepEqual(active, []);
});

test("selected pair models default to the first two complete models", () => {
  const models = [
    createModel("model-a"),
    createModel("model-b"),
    createModel("model-c"),
  ];
  assert.deepEqual(resolveSelectedPairModelRunDirs(models, null), [
    "model-a",
    "model-b",
  ]);
  assert.deepEqual(resolveSelectedPairModelRunDirs(models, undefined), [
    "model-a",
    "model-b",
  ]);
});

test("selected pair models keep a valid preferred pair", () => {
  const models = [
    createModel("model-a"),
    createModel("model-b"),
    createModel("model-c"),
  ];
  assert.deepEqual(resolveSelectedPairModelRunDirs(models, ["model-c", "model-a"]), [
    "model-c",
    "model-a",
  ]);
});

test("selected pair models fall back when preferred entries are missing", () => {
  const models = [
    createModel("model-a"),
    createModel("model-b"),
    createModel("model-c"),
  ];
  assert.deepEqual(
    resolveSelectedPairModelRunDirs(models, ["model-deleted", "model-c"]),
    ["model-a", "model-c"],
  );
  assert.deepEqual(
    resolveSelectedPairModelRunDirs(models, ["model-deleted", "model-gone"]),
    ["model-a", "model-b"],
  );
});

test("selected pair models skip in-progress models", () => {
  const models = [
    createModel("model-a", "in_progress"),
    createModel("model-b"),
    createModel("model-c", "in_progress"),
    createModel("model-d"),
  ];
  assert.deepEqual(resolveSelectedPairModelRunDirs(models, null), [
    "model-b",
    "model-d",
  ]);
  assert.deepEqual(
    resolveSelectedPairModelRunDirs(models, ["model-a", "model-c"]),
    ["model-b", "model-d"],
  );
});

test("selected pair models treat missing historical status as complete", () => {
  const models = [createModel("model-a"), createModel("model-b")];
  assert.deepEqual(resolveSelectedPairModelRunDirs(models, ["model-b", null]), [
    "model-b",
    "model-a",
  ]);
});

test("selected pair models deduplicate left and right", () => {
  const models = [
    createModel("model-a"),
    createModel("model-b"),
    createModel("model-c"),
  ];
  assert.deepEqual(
    resolveSelectedPairModelRunDirs(models, ["model-b", "model-b"]),
    ["model-b", "model-a"],
  );
});

test("selected pair models handle fewer than two complete models", () => {
  assert.deepEqual(
    resolveSelectedPairModelRunDirs([createModel("model-a")], ["model-b", "model-c"]),
    ["model-a", null],
  );
  assert.deepEqual(resolveSelectedPairModelRunDirs([], ["model-a", "model-b"]), [
    null,
    null,
  ]);
  assert.deepEqual(
    resolveSelectedPairModelRunDirs(
      [createModel("model-a", "in_progress")],
      ["model-a", null],
    ),
    [null, null],
  );
});

test("select pair model run dir switches a single slot", () => {
  const models = [
    createModel("model-a"),
    createModel("model-b"),
    createModel("model-c"),
  ];
  assert.deepEqual(
    selectPairModelRunDir(models, ["model-a", "model-b"], 0, "model-c"),
    ["model-c", "model-b"],
  );
  assert.deepEqual(
    selectPairModelRunDir(models, ["model-a", "model-b"], 1, "model-c"),
    ["model-a", "model-c"],
  );
});

test("select pair model run dir swaps automatically when selecting the opposite model", () => {
  const models = [createModel("model-a"), createModel("model-b")];
  assert.deepEqual(
    selectPairModelRunDir(models, ["model-a", "model-b"], 0, "model-b"),
    ["model-b", "model-a"],
  );
  assert.deepEqual(
    selectPairModelRunDir(models, ["model-a", "model-b"], 1, "model-a"),
    ["model-b", "model-a"],
  );
});

test("select pair model run dir rejects in-progress and unknown models", () => {
  const models = [
    createModel("model-a"),
    createModel("model-b"),
    createModel("model-c", "in_progress"),
  ];
  assert.deepEqual(
    selectPairModelRunDir(models, ["model-a", "model-b"], 0, "model-c"),
    ["model-a", "model-b"],
  );
  assert.deepEqual(
    selectPairModelRunDir(models, ["model-a", "model-b"], 1, "model-c"),
    ["model-a", "model-b"],
  );
  assert.deepEqual(
    selectPairModelRunDir(models, ["model-a", "model-b"], 0, "model-deleted"),
    ["model-a", "model-b"],
  );
});

test("swap pair model run dirs swaps two resolved models", () => {
  const models = [
    createModel("model-a"),
    createModel("model-b"),
    createModel("model-c"),
  ];
  assert.deepEqual(
    swapPairModelRunDirs(models, ["model-a", "model-c"]),
    ["model-c", "model-a"],
  );
  assert.deepEqual(swapPairModelRunDirs(models, null), [
    "model-b",
    "model-a",
  ]);
});

test("swap pair model run dirs keeps pair when fewer than two complete models exist", () => {
  assert.deepEqual(swapPairModelRunDirs([], null), [null, null]);
  assert.deepEqual(
    swapPairModelRunDirs([createModel("model-a")], ["model-a", null]),
    ["model-a", null],
  );
});

test("active mobile models falls back to visible complete models for future modes", () => {
  const completeModels = [createModel("model-a"), createModel("model-b")];
  const visibleModels = [
    createModel("model-b"),
    createModel("model-b", "in_progress"),
  ];
  assert.deepEqual(
    getActiveMobileModels(
      "pair",
      completeModels,
      visibleModels,
      "model-a",
    ).map((model) => model.run_dir),
    ["model-b"],
  );
});

test("active mobile models keeps 4-argument pair mode backward compatible", () => {
  const completeModels = [
    createModel("model-a"),
    createModel("model-b"),
    createModel("model-c"),
  ];
  const visibleModels = [
    createModel("model-b", "in_progress"),
    createModel("model-c"),
    createModel("model-a"),
  ];
  assert.deepEqual(
    getActiveMobileModels(
      "pair",
      completeModels,
      visibleModels,
      "model-a",
    ).map((model) => model.run_dir),
    ["model-c", "model-a"],
  );
});

test("active mobile models pair mode follows selected pair order from complete models", () => {
  const completeModels = [
    createModel("model-a"),
    createModel("model-b", "in_progress"),
    createModel("model-c"),
    createModel("model-d"),
  ];
  const visibleModels = [createModel("model-a"), createModel("model-d")];

  const active = getActiveMobileModels(
    "pair",
    completeModels,
    visibleModels,
    "model-a",
    ["model-d", "model-c"],
  );
  assert.deepEqual(
    active.map((model) => model.run_dir),
    ["model-d", "model-c"],
  );
});

test("active mobile models pair mode defaults to first two complete models when pair is null", () => {
  const completeModels = [
    createModel("model-a", "in_progress"),
    createModel("model-b"),
    createModel("model-c"),
  ];
  const active = getActiveMobileModels(
    "pair",
    completeModels,
    [],
    null,
    null,
  );
  assert.deepEqual(
    active.map((model) => model.run_dir),
    ["model-b", "model-c"],
  );
});

test("active mobile models pair mode never includes in-progress models", () => {
  const completeModels = [
    createModel("model-a"),
    createModel("model-b", "in_progress"),
    createModel("model-c"),
  ];
  const active = getActiveMobileModels(
    "pair",
    completeModels,
    [],
    null,
    ["model-b", "model-a"],
  );
  assert.deepEqual(
    active.map((model) => model.run_dir),
    ["model-c", "model-a"],
  );
  assert.equal(active.some((model) => model.status === "in_progress"), false);
});

test("active mobile models pair mode returns a single model when only one complete model exists", () => {
  const completeModels = [createModel("model-a"), createModel("model-b", "in_progress")];
  const active = getActiveMobileModels(
    "pair",
    completeModels,
    [],
    null,
    ["model-b", null],
  );
  assert.deepEqual(
    active.map((model) => model.run_dir),
    ["model-a"],
  );
});

test("active mobile models matrix mode returns visible complete models only", () => {
  const completeModels = [
    createModel("model-a"),
    createModel("model-b"),
    createModel("model-c"),
  ];
  const visibleModels = [
    createModel("model-c"),
    createModel("model-a", "in_progress"),
    createModel("model-b"),
  ];
  assert.deepEqual(
    getActiveMobileModels(
      "matrix",
      completeModels,
      visibleModels,
      null,
      ["model-a", "model-b"],
    ).map((model) => model.run_dir),
    ["model-c", "model-b"],
  );
});

test("mobile pair model storage round-trips and validates stored values", () => {
  const store = new Map<string, string>();
  const globalWithWindow = globalThis as { window?: unknown };
  const previousWindow = globalWithWindow.window;
  assert.equal(readStoredMobilePairModels(), null);
  assert.doesNotThrow(() => writeStoredMobilePairModels(["model-a", "model-b"]));

  globalWithWindow.window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };
  try {
    writeStoredMobilePairModels(["model-a", "model-b"]);
    assert.equal(
      store.get(FAVORITES_MOBILE_PAIR_MODELS_STORAGE_KEY),
      JSON.stringify(["model-a", "model-b"]),
    );
    assert.deepEqual(readStoredMobilePairModels(), ["model-a", "model-b"]);

    writeStoredMobilePairModels(["model-a", null]);
    assert.deepEqual(readStoredMobilePairModels(), ["model-a", null]);

    writeStoredMobilePairModels(null);
    assert.equal(store.has(FAVORITES_MOBILE_PAIR_MODELS_STORAGE_KEY), false);
    assert.equal(readStoredMobilePairModels(), null);

    for (const raw of [
      "not-json",
      "[]",
      '["a"]',
      '["a","b","c"]',
      '["a",""]',
      "[1,null]",
      '{"0":"a","1":"b"}',
    ]) {
      store.set(FAVORITES_MOBILE_PAIR_MODELS_STORAGE_KEY, raw);
      assert.equal(readStoredMobilePairModels(), null, raw);
    }

    globalWithWindow.window = {
      localStorage: {
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => {
          throw new Error("denied");
        },
        removeItem: () => {
          throw new Error("denied");
        },
      },
    };
    assert.equal(readStoredMobilePairModels(), null);
    assert.doesNotThrow(() => writeStoredMobilePairModels(["model-a", "model-b"]));
    assert.doesNotThrow(() => writeStoredMobilePairModels(null));
  } finally {
    if (previousWindow === undefined) {
      delete globalWithWindow.window;
    } else {
      globalWithWindow.window = previousWindow;
    }
  }
});

function createAccess(runDir: string, grant = `grant-${runDir}`): StyleComparisonAccess {
  return {
    run_dir: runDir,
    release_id: `${runDir}-release`,
    viewer_variant: "auth_sfw",
    grant,
    expires_at: 2_000_000_000,
  };
}

function createPlacement(
  runDir: string,
  yIndex: number,
): StyleComparisonPlacement {
  return {
    run_dir: runDir,
    y_index: yIndex,
    blurhashes: [[0, 0, "LEHV6nWB2yk8pyo0adR*.7kCMdnj"]],
  };
}

test("comparison cell key joins style_key and run_dir", () => {
  assert.equal(makeComparisonCellKey("colA:0", "run-alpha"), "colA:0|run-alpha");
});

test("mergeComparisonSliceWindow keeps placements from previous scroll window", () => {
  const previous: StyleComparisonSliceResponse = {
    access: [createAccess("run-alpha"), createAccess("run-beta")],
    placements: {
      "colA:0": [createPlacement("run-alpha", 4), createPlacement("run-beta", 19)],
      "colA:1": [createPlacement("run-alpha", 5), createPlacement("run-beta", 20)],
    },
  };
  const incoming: StyleComparisonSliceResponse = {
    access: [createAccess("run-alpha", "grant-run-alpha-refreshed")],
    placements: {
      "colA:6": [createPlacement("run-alpha", 12)],
      "colA:7": [createPlacement("run-alpha", 13)],
    },
  };

  const merged = mergeComparisonSliceWindow(
    previous,
    incoming,
    ["colA:6", "colA:7"],
    ["run-alpha"],
  );

  assert.deepEqual(merged.placements["colA:0"], previous.placements["colA:0"]);
  assert.deepEqual(merged.placements["colA:1"], previous.placements["colA:1"]);
  assert.deepEqual(merged.placements["colA:6"], [
    createPlacement("run-alpha", 12),
  ]);
  assert.deepEqual(merged.placements["colA:7"], [
    createPlacement("run-alpha", 13),
  ]);
  assert.deepEqual(merged.access, [
    createAccess("run-beta"),
    createAccess("run-alpha", "grant-run-alpha-refreshed"),
  ]);
});

test("mergeComparisonSliceWindow replaces placements strictly within the requested window", () => {
  const previous: StyleComparisonSliceResponse = {
    access: [createAccess("run-alpha"), createAccess("run-beta")],
    placements: {
      "colA:0": [createPlacement("run-alpha", 4), createPlacement("run-beta", 19)],
      "colA:1": [createPlacement("run-alpha", 5), createPlacement("run-beta", 20)],
    },
  };
  const incoming: StyleComparisonSliceResponse = {
    access: [createAccess("run-alpha", "grant-a2"), createAccess("run-beta", "grant-b2")],
    placements: {
      "colA:0": [createPlacement("run-alpha", 40), createPlacement("run-beta", 41)],
    },
  };

  const merged = mergeComparisonSliceWindow(
    previous,
    incoming,
    ["colA:0"],
    ["run-alpha", "run-beta"],
  );

  assert.deepEqual(merged.placements["colA:0"], [
    createPlacement("run-alpha", 40),
    createPlacement("run-beta", 41),
  ]);
  // 未请求的 styleKey 即使与 requestedRunDirs 相交也必须完整保留。
  assert.deepEqual(merged.placements["colA:1"], previous.placements["colA:1"]);
  assert.deepEqual(merged.access, [
    createAccess("run-alpha", "grant-a2"),
    createAccess("run-beta", "grant-b2"),
  ]);
});

test("mergeComparisonSliceWindow merges across models without dropping existing model placements", () => {
  const previous: StyleComparisonSliceResponse = {
    access: [createAccess("run-alpha")],
    placements: {
      "colA:0": [createPlacement("run-alpha", 4)],
      "colA:1": [createPlacement("run-alpha", 5)],
    },
  };
  const incoming: StyleComparisonSliceResponse = {
    access: [createAccess("run-beta")],
    placements: {
      "colA:0": [createPlacement("run-beta", 19)],
    },
  };

  const merged = mergeComparisonSliceWindow(
    previous,
    incoming,
    ["colA:0"],
    ["run-beta"],
  );

  assert.deepEqual(merged.placements["colA:0"], [
    createPlacement("run-beta", 19),
    createPlacement("run-alpha", 4),
  ]);
  assert.deepEqual(merged.placements["colA:1"], [
    createPlacement("run-alpha", 5),
  ]);
  assert.deepEqual(merged.access, [
    createAccess("run-alpha"),
    createAccess("run-beta"),
  ]);
});

test("mergeComparisonSliceWindow drops stale placement when updated window is empty", () => {
  const previous: StyleComparisonSliceResponse = {
    access: [createAccess("run-alpha")],
    placements: { "colA:0": [createPlacement("run-alpha", 4)] },
  };
  const incoming: StyleComparisonSliceResponse = {
    access: [createAccess("run-alpha")],
    placements: { "colA:0": [] },
  };

  const merged = mergeComparisonSliceWindow(
    previous,
    incoming,
    ["colA:0"],
    ["run-alpha"],
  );

  assert.equal(merged.placements["colA:0"], undefined);
});

test("mergeComparisonSliceWindow returns incoming when there is no previous snapshot", () => {
  const incoming: StyleComparisonSliceResponse = {
    access: [createAccess("run-alpha")],
    placements: { "colA:0": [createPlacement("run-alpha", 4)] },
  };
  assert.equal(
    mergeComparisonSliceWindow(null, incoming, ["colA:0"], ["run-alpha"]),
    incoming,
  );
});

test("mergeCoveredComparisonCells accumulates requested cells and reports uncovered as false", () => {
  const first = mergeCoveredComparisonCells(
    null,
    ["colA:0", "colA:1"],
    ["run-alpha"],
  );
  assert.deepEqual(
    [...first].sort(),
    ["colA:0|run-alpha", "colA:1|run-alpha"],
  );
  assert.equal(first.has(makeComparisonCellKey("colA:0", "run-alpha")), true);
  assert.equal(first.has(makeComparisonCellKey("colA:0", "run-beta")), false);

  const second = mergeCoveredComparisonCells(
    first,
    ["colA:6", "colA:7"],
    ["run-beta"],
  );
  assert.deepEqual(
    [...second].sort(),
    [
      "colA:0|run-alpha",
      "colA:1|run-alpha",
      "colA:6|run-beta",
      "colA:7|run-beta",
    ],
  );
  assert.equal(second.has(makeComparisonCellKey("colA:6", "run-beta")), true);
  assert.equal(second.has(makeComparisonCellKey("colA:6", "run-alpha")), false);
  // 不修改传入的上一份集合。
  assert.equal(first.size, 2);
});

test("favorite model jump hash converts 0-based y_index to 1-based anchor", () => {
  assert.equal(formatFavoriteModelJumpHash(0), "#1");
  assert.equal(formatFavoriteModelJumpHash(120), "#121");
});

test("favorite model jump href encodes run_dir and uses a 1-based anchor", () => {
  assert.equal(
    buildFavoriteModelJumpHref("run dir/a", 0),
    "/models/run%20dir%2Fa#1",
  );
  assert.equal(
    buildFavoriteModelJumpHref("model-b", 120),
    "/models/model-b#121",
  );
});

function createSceneModel(
  xColumns: Array<{ x_index: number; type: string; zh: string; en: string }>,
  runDir = "run-scene",
): StyleComparisonModel {
  return {
    run_dir: runDir,
    name: null,
    created_at: "2026-01-01T00:00:00.000Z",
    x_columns: xColumns.map((column) => ({
      x_index: column.x_index,
      type: column.type,
      description: { zh: column.zh, en: column.en },
    })),
  };
}

function createSceneSlide(xIndex: number, batchIndex: number): ComparisonSlide {
  const cell = {
    x_index: xIndex,
    y_index: 0,
    items: [],
  };
  return {
    xIndex,
    batchIndex,
    cell,
    item: {
      batch_index: batchIndex,
      category: "normal",
      width: 512,
      height: 768,
      blurhash: null,
      meta: {
        seed: null,
        prompt_id: null,
        prompt_hash: null,
        positive_prompt: null,
        y_value: null,
      },
      thumb: null,
      display: null,
      private_key_proof: null,
    },
  };
}

test("comparison sync index state resolves defaults and shifts each mode with fallbacks", () => {
  let state = createInitialComparisonSyncIndexState();
  assert.equal(resolveComparisonSyncRawIndex(state, "all", "a|m1", "m1"), 0);
  assert.equal(resolveComparisonSyncRawIndex(state, "column", "", "m1"), 0);
  assert.equal(resolveComparisonSyncRawIndex(state, "cell", "a|m1", "m1"), 0);

  state = shiftComparisonSyncIndexState(state, "all", "a|m1", "m1", 2);
  assert.equal(state.allIndex, 2);
  assert.equal(resolveComparisonSyncRawIndex(state, "all", "x|m9", "m9"), 2);

  state = { ...state, columnDefaultIndex: 1 };
  state = shiftComparisonSyncIndexState(state, "column", "", "m1", 1);
  assert.equal(resolveComparisonSyncRawIndex(state, "column", "", "m1"), 2);
  assert.equal(resolveComparisonSyncRawIndex(state, "column", "", "m2"), 1);
  state = shiftComparisonSyncIndexState(state, "column", "", "m2", -1);
  assert.equal(resolveComparisonSyncRawIndex(state, "column", "", "m2"), 0);

  state = {
    ...state,
    cellDefaultIndex: 2,
    cellColumnDefaults: new Map([["m2", 1]]),
  };
  state = shiftComparisonSyncIndexState(state, "cell", "a|m2", "m2", 2);
  assert.equal(resolveComparisonSyncRawIndex(state, "cell", "a|m2", "m2"), 3);
  assert.equal(resolveComparisonSyncRawIndex(state, "cell", "a|m1", "m1"), 2);
  state = shiftComparisonSyncIndexState(state, "cell", "a|m1", "m1", -1);
  assert.equal(resolveComparisonSyncRawIndex(state, "cell", "a|m1", "m1"), 1);
});

test("comparison sync transition all to column/cell applies defaults to unseen columns and rows", () => {
  const allState = {
    ...createInitialComparisonSyncIndexState(),
    allIndex: 2,
  };
  const columnState = transitionComparisonSyncIndexState(
    allState,
    "all",
    "column",
    { firstStyleKey: "a", firstRunDir: "m1", allRunDirs: ["m1", "m2"] },
  );
  assert.equal(columnState.columnDefaultIndex, 2);
  assert.equal(columnState.columnIndexes.size, 0);
  assert.equal(
    resolveComparisonSyncRawIndex(columnState, "column", "", "outside-window"),
    2,
  );
  assert.equal(
    resolveComparisonSyncRawIndex(columnState, "column", "", "m1"),
    2,
  );

  const cellState = transitionComparisonSyncIndexState(
    allState,
    "all",
    "cell",
    { firstStyleKey: "a", firstRunDir: "m1", allRunDirs: ["m1", "m2"] },
  );
  assert.equal(cellState.cellDefaultIndex, 2);
  assert.equal(cellState.cellColumnDefaults.size, 0);
  assert.equal(cellState.slideIndexes.size, 0);
  assert.equal(
    resolveComparisonSyncRawIndex(cellState, "cell", "future-row|m1", "m1"),
    2,
  );
  const shiftedCell = shiftComparisonSyncIndexState(
    cellState,
    "cell",
    "a|m1",
    "m1",
    1,
  );
  assert.equal(
    resolveComparisonSyncRawIndex(shiftedCell, "cell", "a|m1", "m1"),
    3,
  );
  assert.equal(
    resolveComparisonSyncRawIndex(shiftedCell, "cell", "a|m2", "m2"),
    2,
  );
});

test("comparison sync transition column to cell and column to all preserve per-column indexes", () => {
  const columnState = {
    ...createInitialComparisonSyncIndexState(),
    allIndex: 9,
    columnDefaultIndex: 1,
    columnIndexes: new Map([
      ["m1", 0],
      ["m2", 2],
    ]),
  };
  const cellState = transitionComparisonSyncIndexState(
    columnState,
    "column",
    "cell",
    { firstStyleKey: "a", firstRunDir: "m1", allRunDirs: ["m1", "m2", "m3"] },
  );
  assert.equal(cellState.cellDefaultIndex, 1);
  assert.deepEqual([...cellState.cellColumnDefaults], [
    ["m1", 0],
    ["m2", 2],
  ]);
  assert.equal(cellState.slideIndexes.size, 0);
  assert.equal(
    resolveComparisonSyncRawIndex(cellState, "cell", "a|m1", "m1"),
    0,
  );
  assert.equal(
    resolveComparisonSyncRawIndex(cellState, "cell", "a|m2", "m2"),
    2,
  );
  assert.equal(
    resolveComparisonSyncRawIndex(cellState, "cell", "a|m3", "m3"),
    1,
  );

  assert.equal(
    transitionComparisonSyncIndexState(columnState, "column", "column", {
      firstStyleKey: "a",
      firstRunDir: "m1",
      allRunDirs: ["m1"],
    }),
    columnState,
  );

  const allFromColumn = transitionComparisonSyncIndexState(
    columnState,
    "column",
    "all",
    { firstStyleKey: "a", firstRunDir: "m1", allRunDirs: ["m1", "m2"] },
  );
  assert.equal(allFromColumn.allIndex, 0);
  const allFromColumnDefault = transitionComparisonSyncIndexState(
    columnState,
    "column",
    "all",
    {
      firstStyleKey: "a",
      firstRunDir: "outside",
      allRunDirs: ["m1", "m2"],
    },
  );
  assert.equal(allFromColumnDefault.allIndex, 1);
  const allFromColumnNull = transitionComparisonSyncIndexState(
    columnState,
    "column",
    "all",
    { firstStyleKey: null, firstRunDir: null, allRunDirs: [] },
  );
  assert.equal(allFromColumnNull.allIndex, 1);
});

test("comparison sync transition cell to column mirrors all run dirs and preserves defaults", () => {
  const cellState = {
    ...createInitialComparisonSyncIndexState(),
    allIndex: 9,
    cellDefaultIndex: 1,
    cellColumnDefaults: new Map([
      ["m1", 0],
      ["m2", 2],
      ["m-legacy", 4],
    ]),
    slideIndexes: new Map([["a|m1", 3]]),
  };
  const columnState = transitionComparisonSyncIndexState(
    cellState,
    "cell",
    "column",
    {
      firstStyleKey: "a",
      firstRunDir: "m1",
      allRunDirs: ["m1", "m2", "m3"],
    },
  );
  assert.equal(columnState.columnDefaultIndex, 1);
  assert.deepEqual([...columnState.columnIndexes], [
    ["m1", 3],
    ["m2", 2],
    ["m-legacy", 4],
    ["m3", 1],
  ]);
  assert.equal(
    resolveComparisonSyncRawIndex(columnState, "column", "", "m4"),
    1,
  );

  const copiedColumnState = transitionComparisonSyncIndexState(
    cellState,
    "cell",
    "column",
    { firstStyleKey: null, firstRunDir: "m1", allRunDirs: [] },
  );
  assert.equal(copiedColumnState.columnDefaultIndex, 1);
  assert.deepEqual([...copiedColumnState.columnIndexes], [
    ["m1", 0],
    ["m2", 2],
    ["m-legacy", 4],
  ]);
});

test("comparison sync transition cell to all resolves the anchor cell or default", () => {
  const cellState = {
    ...createInitialComparisonSyncIndexState(),
    allIndex: 8,
    cellDefaultIndex: 1,
    cellColumnDefaults: new Map([["m2", 2]]),
    slideIndexes: new Map([["a|m1", 3]]),
  };
  const fromExplicitCell = transitionComparisonSyncIndexState(
    cellState,
    "cell",
    "all",
    { firstStyleKey: "a", firstRunDir: "m1", allRunDirs: ["m1", "m2"] },
  );
  assert.equal(fromExplicitCell.allIndex, 3);
  const fromColumnDefault = transitionComparisonSyncIndexState(
    cellState,
    "cell",
    "all",
    { firstStyleKey: "a", firstRunDir: "m2", allRunDirs: ["m1", "m2"] },
  );
  assert.equal(fromColumnDefault.allIndex, 2);
  const fromCellDefault = transitionComparisonSyncIndexState(
    cellState,
    "cell",
    "all",
    { firstStyleKey: "a", firstRunDir: "m3", allRunDirs: ["m3"] },
  );
  assert.equal(fromCellDefault.allIndex, 1);
  const fromNullAnchor = transitionComparisonSyncIndexState(
    cellState,
    "cell",
    "all",
    { firstStyleKey: null, firstRunDir: null, allRunDirs: [] },
  );
  assert.equal(fromNullAnchor.allIndex, 1);
});

test("collectComparisonSceneXIndexes unions visible x columns, filters NSFW rows in SFW mode and sorts", () => {
  const modelWithNsfw = createSceneModel([
    { x_index: 0, type: "normal", zh: "暖阳街景", en: "Warm Street" },
    { x_index: 1, type: "normal", zh: "霓虹夜巷", en: "Neon Alley" },
    { x_index: 2, type: "nsfw", zh: "隐藏场景", en: "Hidden Scene" },
  ]);
  assert.deepEqual(
    collectComparisonSceneXIndexes([modelWithNsfw], false),
    [0, 1],
  );
  assert.deepEqual(
    collectComparisonSceneXIndexes([modelWithNsfw], true),
    [0, 1, 2],
  );
  assert.deepEqual(
    collectComparisonSceneXIndexes(
      [modelWithNsfw],
      false,
      [{ cells: [{ x_index: 2 }, { x_index: 1 }, { x_index: 0 }] }],
    ),
    [0, 1],
  );
  assert.deepEqual(
    collectComparisonSceneXIndexes(
      [modelWithNsfw],
      true,
      [{ cells: [{ x_index: 2 }, { x_index: 1 }, { x_index: 0 }] }],
    ),
    [0, 1, 2],
  );
  const legacyModel = createSceneModel([]);
  assert.deepEqual(
    collectComparisonSceneXIndexes(
      [legacyModel, null, undefined],
      false,
      [null, { cells: [{ x_index: 3 }, { x_index: 1 }, { x_index: 3 }] }],
    ),
    [1, 3],
  );
});

test("collectReadyRowsByRunDir only aggregates ready rows for the active variant", () => {
  const readyRowA = { cells: [{ x_index: 0 }, { x_index: 1 }] };
  const readyRowB = { cells: [{ x_index: 1 }] };
  const rows = new Map([
    [
      "sfw|colA:0|run-a",
      { status: "ready" as const, row: readyRowA },
    ],
    [
      "sfw|colA:7|run-a",
      { status: "missing" as const },
    ],
    [
      "sfw|colA:0|run-b",
      { status: "ready" as const, row: readyRowB },
    ],
    [
      "nsfw|colA:0|run-a",
      {
        status: "ready" as const,
        row: { cells: [{ x_index: 0 }, { x_index: 1 }, { x_index: 2 }] },
      },
    ],
    ["sfw|colA:0|run-hidden", { status: "loading" as const }],
  ]);

  const readyRows = collectReadyRowsByRunDir(rows, "sfw", ["run-a", "run-b"]);
  assert.deepEqual([...readyRows.keys()].sort(), ["run-a", "run-b"]);
  assert.deepEqual(readyRows.get("run-a"), [readyRowA]);
  assert.deepEqual(readyRows.get("run-b"), [readyRowB]);
});

test("collectComparisonSceneXIndexes unions legacy ready rows per model and keeps missing scenes null", () => {
  const legacyModelA = createSceneModel([], "run-a");
  const legacyModelB = createSceneModel([], "run-b");
  const readyRowsByRunDir = new Map([
    ["run-a", [{ cells: [{ x_index: 0 }, { x_index: 1 }] }]],
    ["run-b", [{ cells: [{ x_index: 1 }] }]],
  ]);

  const sharedSceneXIndexes = collectComparisonSceneXIndexes(
    [legacyModelA, legacyModelB],
    false,
    readyRowsByRunDir,
  );
  assert.deepEqual(sharedSceneXIndexes, [0, 1]);

  const slidesA = [createSceneSlide(0, 0), createSceneSlide(1, 0)];
  const slidesB = [createSceneSlide(1, 0)];
  const alignedA = resolveSceneAlignedSlide(slidesA, sharedSceneXIndexes, 0);
  assert.equal(alignedA.targetXIndex, 0);
  assert.equal(alignedA.slide, slidesA[0]);

  const alignedB = resolveSceneAlignedSlide(slidesB, sharedSceneXIndexes, 0);
  assert.equal(alignedB.targetXIndex, 0);
  assert.equal(alignedB.scenePosition, 0);
  assert.equal(alignedB.totalScenes, 2);
  assert.equal(alignedB.slide, null);

  const alignedBSceneTwo = resolveSceneAlignedSlide(
    slidesB,
    sharedSceneXIndexes,
    1,
  );
  assert.equal(alignedBSceneTwo.targetXIndex, 1);
  assert.equal(alignedBSceneTwo.slide, slidesB[0]);
});

test("collectComparisonSceneXIndexes does not leak NSFW indexes from ready rows for declared models", () => {
  const allNsfwModel = createSceneModel(
    [{ x_index: 0, type: "nsfw", zh: "隐藏场景", en: "Hidden Scene" }],
    "run-all-nsfw",
  );
  const flatRows = [
    { cells: [{ x_index: 0 }, { x_index: 1 }] },
  ];
  const rowsByRunDir = new Map([
    ["run-all-nsfw", [{ cells: [{ x_index: 0 }, { x_index: 1 }] }]],
  ]);

  assert.deepEqual(
    collectComparisonSceneXIndexes([allNsfwModel], false, flatRows),
    [],
  );
  assert.deepEqual(
    collectComparisonSceneXIndexes([allNsfwModel], false, rowsByRunDir),
    [],
  );
  assert.deepEqual(
    collectComparisonSceneXIndexes([allNsfwModel], true, rowsByRunDir),
    [0],
  );
});

test("collectComparisonSceneXIndexes filters declared and legacy models independently in mixed scenarios", () => {
  const allNsfwModel = createSceneModel(
    [
      { x_index: 0, type: "nsfw", zh: "隐藏场景", en: "Hidden Scene" },
      { x_index: 1, type: "nsfw", zh: "隐藏场景二", en: "Hidden Scene 2" },
    ],
    "run-all-nsfw",
  );
  const legacyModel = createSceneModel([], "run-legacy");
  const rowsByRunDir = new Map([
    ["run-all-nsfw", [{ cells: [{ x_index: 0 }, { x_index: 1 }, { x_index: 2 }] }]],
    ["run-legacy", [{ cells: [{ x_index: 0 }, { x_index: 1 }] }]],
  ]);

  assert.deepEqual(
    collectComparisonSceneXIndexes(
      [allNsfwModel, legacyModel],
      false,
      rowsByRunDir,
    ),
    [0, 1],
  );
  assert.deepEqual(
    collectComparisonSceneXIndexes(
      [allNsfwModel, legacyModel],
      true,
      rowsByRunDir,
    ),
    [0, 1],
  );
});

test("getExactComparisonSceneDescription matches exact target, falls back to comparison models and never falls back to the first column", () => {
  const primaryColumns = [
    {
      x_index: 0,
      type: "normal",
      description: { zh: "暖阳街景", en: "Warm Street" },
    },
    {
      x_index: 1,
      type: "normal",
      description: { zh: "霓虹夜巷", en: "Neon Alley" },
    },
  ];
  assert.equal(
    getExactComparisonSceneDescription(
      primaryColumns,
      [],
      1,
      false,
      "zh",
    ),
    "霓虹夜巷",
  );
  assert.equal(
    getExactComparisonSceneDescription(
      primaryColumns,
      [],
      1,
      false,
      "en",
    ),
    "Neon Alley",
  );
  assert.equal(
    getExactComparisonSceneDescription(primaryColumns, [], null, false, "zh"),
    "",
  );

  const comparisonModel = createSceneModel(
    [
      { x_index: 0, type: "normal", zh: "暖阳街景", en: "Warm Street" },
      { x_index: 1, type: "normal", zh: "霓虹夜巷", en: "Neon Alley" },
      { x_index: 2, type: "nsfw", zh: "隐藏场景", en: "Hidden Scene" },
    ],
    "run-comparison",
  );
  assert.equal(
    getExactComparisonSceneDescription(
      [{ x_index: 3, type: "normal", description: { zh: "无关场景" } }],
      [comparisonModel],
      0,
      false,
      "zh",
    ),
    "暖阳街景",
  );
  assert.equal(
    getExactComparisonSceneDescription(
      [{ x_index: 3, type: "normal", description: { zh: "无关场景" } }],
      [comparisonModel],
      1,
      false,
      "en",
    ),
    "Neon Alley",
  );
  // 缺场景时绝不回退到主列或对比模型的第一列；SFW 下也不泄漏 NSFW 列。
  assert.equal(
    getExactComparisonSceneDescription(
      primaryColumns,
      [comparisonModel],
      5,
      false,
      "zh",
    ),
    "",
  );
  assert.equal(
    getExactComparisonSceneDescription(
      [{ x_index: 1, type: "normal", description: { zh: "霓虹夜巷" } }],
      [comparisonModel],
      2,
      false,
      "zh",
    ),
    "",
  );
});

test("resolveSceneAlignedSlide aligns asymmetric batches and reports missing scenes explicitly", () => {
  const asymmetricSlides = [
    createSceneSlide(0, 0),
    createSceneSlide(0, 1),
    createSceneSlide(1, 0),
  ];
  assert.deepEqual(
    resolveSceneAlignedSlide(asymmetricSlides, [0, 1], 0),
    {
      targetXIndex: 0,
      scenePosition: 0,
      totalScenes: 2,
      slide: asymmetricSlides[0],
      flatSlideIndex: 0,
      sceneBatchCount: 2,
      batchIndexInScene: 0,
    },
  );
  assert.equal(
    resolveSceneAlignedSlide(asymmetricSlides, [0, 1], 0, 1).flatSlideIndex,
    1,
  );
  assert.equal(
    resolveSceneAlignedSlide(asymmetricSlides, [0, 1], 0, 2).slide,
    asymmetricSlides[0],
  );
  const sceneTwo = resolveSceneAlignedSlide(asymmetricSlides, [0, 1], 1);
  assert.equal(sceneTwo.targetXIndex, 1);
  assert.equal(sceneTwo.slide, asymmetricSlides[2]);
  assert.equal(sceneTwo.flatSlideIndex, 2);
  assert.equal(sceneTwo.sceneBatchCount, 1);
  assert.equal(
    resolveSceneAlignedSlide(asymmetricSlides, [0, 1], -1).targetXIndex,
    1,
  );

  const missingSceneSlides = [createSceneSlide(1, 0)];
  assert.deepEqual(
    resolveSceneAlignedSlide(missingSceneSlides, [0, 1], 0),
    {
      targetXIndex: 0,
      scenePosition: 0,
      totalScenes: 2,
      slide: null,
      flatSlideIndex: 0,
      sceneBatchCount: 0,
      batchIndexInScene: 0,
    },
  );
  const recovered = resolveSceneAlignedSlide(missingSceneSlides, [0, 1], 1);
  assert.equal(recovered.targetXIndex, 1);
  assert.equal(recovered.slide, missingSceneSlides[0]);
  assert.equal(recovered.flatSlideIndex, 0);

  const fallbackScenes = resolveSceneAlignedSlide(
    [createSceneSlide(2, 0), createSceneSlide(0, 0)],
    [],
    1,
  );
  assert.equal(fallbackScenes.targetXIndex, 2);
  assert.deepEqual(
    resolveSceneAlignedSlide([], [], 0),
    {
      targetXIndex: null,
      scenePosition: 0,
      totalScenes: 0,
      slide: null,
      flatSlideIndex: 0,
      sceneBatchCount: 0,
      batchIndexInScene: 0,
    },
  );
});
