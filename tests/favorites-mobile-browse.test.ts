import assert from "node:assert/strict";
import test from "node:test";

import {
  FAVORITES_MOBILE_BREAKPOINT_PX,
  FAVORITES_MOBILE_MODE_ITEMS,
  FAVORITES_MOBILE_SELECTED_MODEL_STORAGE_KEY,
  buildFavoriteModelJumpHref,
  formatFavoriteModelJumpHash,
  getActiveMobileModels,
  isFavoritesMobileWidth,
  makeComparisonCellKey,
  mergeComparisonSliceWindow,
  mergeCoveredComparisonCells,
  resolveSelectedSingleModelRunDir,
} from "../components/favorites/mobile-browse-types";
import type {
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

test("mobile browser exposes only single mode in #29", () => {
  assert.equal(
    FAVORITES_MOBILE_SELECTED_MODEL_STORAGE_KEY,
    "sdlab:favorites:mobile-selected-model",
  );
  assert.deepEqual(FAVORITES_MOBILE_MODE_ITEMS, [
    { mode: "single", available: true },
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
