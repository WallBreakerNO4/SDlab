import assert from "node:assert/strict";
import test from "node:test";

import {
  isStyleFavoriteLabel,
  LABEL_MAX_LENGTH,
} from "../lib/style-favorites";
import {
  applyFavoriteStyleKeyState,
  buildBlindResultComparisonHref,
  buildBlindResultModelRowHref,
  createFavoriteStyleKeySet,
  isComboFavorited,
  resolveCompareActionKind,
  resolveStyleFavoriteLabel,
} from "../lib/blind-test/result-actions";

test("模型对比链接将 style_key 作为单个路径段编码", () => {
  assert.equal(
    buildBlindResultComparisonHref("300-nai-styles-table:9"),
    "/favorites/300-nai-styles-table%3A9",
  );
  assert.equal(
    buildBlindResultComparisonHref("col/with space:9?x=1&y=2"),
    "/favorites/col%2Fwith%20space%3A9%3Fx%3D1%26y%3D2",
  );
  assert.equal(
    buildBlindResultComparisonHref("设置:12"),
    "/favorites/%E8%AE%BE%E7%BD%AE%3A12",
  );
});

test("查看评测位置链接把 0-based y_index 转成 1-based hash 并编码 runDir", () => {
  assert.equal(
    buildBlindResultModelRowHref("model-alpha", 0),
    "/models/model-alpha#1",
  );
  assert.equal(
    buildBlindResultModelRowHref("model-alpha", 9),
    "/models/model-alpha#10",
  );
  assert.equal(
    buildBlindResultModelRowHref("run/alpha 01", 14),
    "/models/run%2Falpha%2001#15",
  );
  // 非法数值安全归一化为第一行，避免产出 NaN / 负数 hash
  assert.equal(
    buildBlindResultModelRowHref("model-alpha", -3),
    "/models/model-alpha#1",
  );
  assert.equal(
    buildBlindResultModelRowHref("model-alpha", 2.8),
    "/models/model-alpha#3",
  );
  assert.equal(
    buildBlindResultModelRowHref("model-alpha", Number.NaN),
    "/models/model-alpha#1",
  );
  assert.equal(
    buildBlindResultModelRowHref("model-alpha", Number.POSITIVE_INFINITY),
    "/models/model-alpha#1",
  );
});

test("收藏 label 按 label > artist_label > y_prompt_parts.artist > style_key 解析并裁剪空白", () => {
  const styleKey = "300-nai-styles-table:9";
  assert.equal(
    resolveStyleFavoriteLabel({
      style_key: styleKey,
      label: "  snapshot label  ",
      artist_label: "artist label",
      y_prompt_parts: { artist: "artist part" },
    }),
    "snapshot label",
  );
  assert.equal(
    resolveStyleFavoriteLabel({
      style_key: styleKey,
      label: "   ",
      artist_label: "  artist label  ",
      y_prompt_parts: { artist: "artist part" },
    }),
    "artist label",
  );
  assert.equal(
    resolveStyleFavoriteLabel({
      style_key: styleKey,
      label: null,
      artist_label: "\t ",
      y_prompt_parts: { artist: "  artist part  " },
    }),
    "artist part",
  );
  assert.equal(
    resolveStyleFavoriteLabel({
      style_key: styleKey,
      label: " ",
      artist_label: "",
      y_prompt_parts: { artist: "   " },
    }),
    styleKey,
  );
  assert.equal(
    resolveStyleFavoriteLabel({
      style_key: `  ${styleKey}  `,
      y_prompt_parts: null,
    }),
    styleKey,
  );
  const fallback = resolveStyleFavoriteLabel({
    style_key: styleKey,
    artist_label: null,
    y_prompt_parts: { artist: null },
  });
  assert.equal(isStyleFavoriteLabel(fallback), true);
});

test("收藏 label 超过上限时安全截断并满足 isStyleFavoriteLabel", () => {
  const overlong = `${"a".repeat(LABEL_MAX_LENGTH)}tail`;
  const truncated = resolveStyleFavoriteLabel({
    style_key: "300-nai-styles-table:9",
    artist_label: overlong,
  });
  assert.equal(truncated, "a".repeat(LABEL_MAX_LENGTH));
  assert.equal(truncated.length, LABEL_MAX_LENGTH);
  assert.equal(isStyleFavoriteLabel(truncated), true);

  // 截断点落在空白上时再次 trim，结果仍为有效 label
  const cutOnWhitespace = resolveStyleFavoriteLabel({
    style_key: "300-nai-styles-table:10",
    artist_label: `${"b".repeat(LABEL_MAX_LENGTH - 1)}   tail`,
  });
  assert.equal(cutOnWhitespace, "b".repeat(LABEL_MAX_LENGTH - 1));
  assert.equal(isStyleFavoriteLabel(cutOnWhitespace), true);

  const exactLimit = "c".repeat(LABEL_MAX_LENGTH);
  assert.equal(
    resolveStyleFavoriteLabel({
      style_key: "300-nai-styles-table:11",
      artist_label: ` ${exactLimit} `,
    }),
    exactLimit,
  );

  const overlongFallback = resolveStyleFavoriteLabel({
    style_key: `300-nai-styles-table:${"1".repeat(LABEL_MAX_LENGTH)}`,
    label: " ".repeat(10),
    artist_label: "   ",
    y_prompt_parts: { artist: null },
  });
  assert.equal(overlongFallback.length, LABEL_MAX_LENGTH);
  assert.equal(isStyleFavoriteLabel(overlongFallback), true);
});

test("对比入口动作：已收藏为 compare，未收藏为 favorite_and_compare", () => {
  assert.equal(resolveCompareActionKind(true), "compare");
  assert.equal(resolveCompareActionKind(false), "favorite_and_compare");
});

test("收藏态集合不可变更新，并按 style_key 跨模型共享", () => {
  const initial = createFavoriteStyleKeySet([
    { style_key: "300-nai-styles-table:21" },
  ]);
  assert.equal(initial.size, 1);
  assert.equal(initial.has("300-nai-styles-table:21"), true);

  const added = applyFavoriteStyleKeyState(
    initial,
    "300-nai-styles-table:9",
    true,
  );
  assert.notEqual(added, initial);
  assert.equal(initial.has("300-nai-styles-table:9"), false);
  assert.equal(added.has("300-nai-styles-table:9"), true);
  assert.equal(added.has("300-nai-styles-table:21"), true);

  const same = applyFavoriteStyleKeyState(
    added,
    "300-nai-styles-table:9",
    true,
  );
  assert.notEqual(same, added);
  assert.deepEqual(Array.from(same).sort(), Array.from(added).sort());

  const removed = applyFavoriteStyleKeyState(
    added,
    "300-nai-styles-table:9",
    false,
  );
  assert.notEqual(removed, added);
  assert.equal(added.has("300-nai-styles-table:9"), true);
  assert.equal(removed.has("300-nai-styles-table:9"), false);
  assert.equal(removed.has("300-nai-styles-table:21"), true);

  const sharedStyleKey = "300-nai-styles-table:9";
  const modelAlphaCombo = {
    combo_id: `model-alpha::${sharedStyleKey}`,
    run_dir: "model-alpha",
    style_key: sharedStyleKey,
    artist_label: "artist:shared_alpha, soft lighting",
  };
  const modelBetaCombo = {
    combo_id: `model-beta::${sharedStyleKey}`,
    run_dir: "model-beta",
    style_key: sharedStyleKey,
    artist_label: "artist:shared_beta, ink sketch",
  };

  const sharedKeys = applyFavoriteStyleKeyState(
    new Set<string>(),
    sharedStyleKey,
    true,
  );
  assert.equal(isComboFavorited(sharedKeys, modelAlphaCombo), true);
  assert.equal(isComboFavorited(sharedKeys, modelBetaCombo), true);

  const sameLabelOtherStyleKey = {
    combo_id: "model-alpha::300-nai-styles-table:21",
    run_dir: "model-alpha",
    style_key: "300-nai-styles-table:21",
    artist_label: "artist:shared_alpha, soft lighting",
  };
  assert.equal(isComboFavorited(sharedKeys, sameLabelOtherStyleKey), false);
});
