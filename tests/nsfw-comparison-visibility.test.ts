import assert from "node:assert/strict";
import test from "node:test";

import { normalizeStyleComparisonModelsRpcRows } from "../lib/style-comparison";

function modelRow() {
  return [
    {
      run_dir: "run-1",
      name: "Model",
      created_at: "2026-07-20T00:00:00Z",
      x_columns: [
        { type: "portrait", description: { zh: "肖像", en: "Portrait" } },
        { type: "nsfw", description: { zh: "NSFW 图片", en: "NSFW image" } },
        { type: "advance", description: { zh: "全身像", en: "Full body" } },
        { type: null, description: null },
        { type: "custom", description: { zh: "自定义", en: "Custom" } },
      ],
    },
  ];
}

test("comparison catalog removes NSFW scene metadata and compacts x indexes when disabled", () => {
  const models = normalizeStyleComparisonModelsRpcRows(modelRow(), {
    nsfwEnabled: false,
  });

  assert.ok(models);
  assert.deepEqual(models[0]?.x_columns, [
    { x_index: 0, type: "portrait", description: { zh: "肖像", en: "Portrait" } },
    { x_index: 1, type: "advance", description: { zh: "全身像", en: "Full body" } },
    { x_index: 2, type: null, description: null },
    { x_index: 3, type: "custom", description: { zh: "自定义", en: "Custom" } },
  ]);
});

test("comparison catalog preserves every scene column and index when enabled", () => {
  const models = normalizeStyleComparisonModelsRpcRows(modelRow(), {
    nsfwEnabled: true,
  });

  assert.ok(models);
  assert.deepEqual(
    models[0]?.x_columns.map((column) => [column.x_index, column.type]),
    [
      [0, "portrait"],
      [1, "nsfw"],
      [2, "advance"],
      [3, null],
      [4, "custom"],
    ],
  );
});

test("comparison catalog follows the build flag by default", () => {
  const previous = process.env.NEXT_PUBLIC_NSFW_ENABLED;
  try {
    process.env.NEXT_PUBLIC_NSFW_ENABLED = "false";
    const models = normalizeStyleComparisonModelsRpcRows(modelRow());
    assert.ok(models);
    assert.equal(
      models[0]?.x_columns.some((column) => column.type === "nsfw"),
      false,
    );
    assert.equal(
      models[0]?.x_columns.some((column) => column.type === "advance"),
      true,
    );
  } finally {
    if (previous === undefined) {
      delete process.env.NEXT_PUBLIC_NSFW_ENABLED;
    } else {
      process.env.NEXT_PUBLIC_NSFW_ENABLED = previous;
    }
  }
});
