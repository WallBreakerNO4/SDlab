import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateCompactMatrixMetrics,
  calculateGalleryCardMetrics,
  expandVirtualRowIndexesToYIndexes,
  getListIndexesForVirtualRow,
  getVirtualRowCount,
  getVirtualRowIndexForListIndex,
  lineNumberToVirtualRowIndex,
  GALLERY_COLUMN_COUNT,
} from "../components/comfyui/mobile-gallery-layout";
import {
  buildScrollAnchor,
  resolvePromptSummary,
  resolveScrollOffsetFromAnchor,
} from "../components/comfyui/virtual-grid-utils";
import {
  classifyContainerWidth,
  getDefaultViewModeForBucket,
  normalizeViewModeForBucket,
  readStoredModelDetailViewPrefs,
  resolveStoredViewModeForBucket,
  MODEL_DETAIL_VIEW_PREFS_STORAGE_KEY,
} from "../app/models/[runDir]/use-model-detail-view";

test("默认视图桶：narrow 为双列画廊 gallery，wide 为矩阵 matrix", () => {
  assert.equal(getDefaultViewModeForBucket("narrow"), "gallery");
  assert.equal(getDefaultViewModeForBucket("wide"), "matrix");
});

test("720–767px 移动视口强制 narrow，平板与桌面仍按容器宽度分桶", () => {
  assert.equal(classifyContainerWidth(740, true), "narrow");
  assert.equal(classifyContainerWidth(767, true), "narrow");
  assert.equal(classifyContainerWidth(752, false), "wide");
  assert.equal(classifyContainerWidth(720, false), "wide");
  assert.equal(classifyContainerWidth(420, false), "narrow");
});

test("旧偏好 single 在窄屏平滑迁移为 gallery，宽屏保留 single 桌面模式", () => {
  const storage = new Map<string, string>();
  const previousWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem(key: string) {
        return storage.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        storage.set(key, value);
      },
    },
  };
  try {
    storage.set(
      MODEL_DETAIL_VIEW_PREFS_STORAGE_KEY,
      JSON.stringify({ version: 1, narrow: "single", wide: "single" }),
    );
    const prefs = readStoredModelDetailViewPrefs();
    assert.equal(prefs.narrow, "gallery");
    assert.equal(prefs.wide, "single");
    assert.equal(resolveStoredViewModeForBucket(prefs, "narrow"), "gallery");
    assert.equal(resolveStoredViewModeForBucket(prefs, "wide"), "single");
  } finally {
    if (previousWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
  }
});

test("normalizeViewModeForBucket 保证画廊只出现在窄屏、桌面 gallery 回退 single", () => {
  assert.equal(normalizeViewModeForBucket("single", "narrow"), "gallery");
  assert.equal(normalizeViewModeForBucket("gallery", "narrow"), "gallery");
  assert.equal(normalizeViewModeForBucket("matrix", "narrow"), "matrix");
  assert.equal(normalizeViewModeForBucket("gallery", "wide"), "single");
  assert.equal(normalizeViewModeForBucket("single", "wide"), "single");
});

test("画廊卡片与紧凑矩阵共用 Artist → Common → Legacy 摘要和复制回落", () => {
  const labels = {
    copyArtist: "复制 Artist",
    copyCommonPrompt: "复制 Common",
    copyPrompt: "复制 Prompt",
  };
  const artist = resolvePromptSummary({
    artist: "artist prompt",
    commonPrompt: "common prompt",
    legacyLabel: "legacy prompt",
    labels,
  });
  assert.equal(artist.summary, "artist prompt");
  assert.deepEqual(artist.copyAction, {
    value: "artist prompt",
    kind: "artist",
    label: labels.copyArtist,
  });

  const common = resolvePromptSummary({
    artist: null,
    commonPrompt: "common prompt",
    legacyLabel: "legacy prompt",
    labels,
  });
  assert.equal(common.copyAction?.kind, "common");

  const legacy = resolvePromptSummary({
    artist: null,
    commonPrompt: null,
    legacyLabel: "legacy prompt",
    labels,
  });
  assert.equal(legacy.copyAction?.kind, null);
  assert.equal(legacy.copyAction?.value, "legacy prompt");

  const empty = resolvePromptSummary({
    artist: null,
    commonPrompt: null,
    legacyLabel: "-",
    labels,
  });
  assert.equal(empty.hasSummary, false);
  assert.equal(empty.copyAction, null);
});

test("双列画廊虚拟行分组与行号 ↔ 虚拟行双向映射", () => {
  assert.equal(GALLERY_COLUMN_COUNT, 2);
  assert.equal(getVirtualRowCount(0, "gallery"), 0);
  assert.equal(getVirtualRowCount(5, "gallery"), 3);
  assert.equal(getVirtualRowCount(5, "matrix"), 5);

  assert.deepEqual(getListIndexesForVirtualRow(0, 5, "gallery"), [0, 1]);
  assert.deepEqual(getListIndexesForVirtualRow(1, 5, "gallery"), [2, 3]);
  assert.deepEqual(getListIndexesForVirtualRow(2, 5, "gallery"), [4]);
  assert.deepEqual(getListIndexesForVirtualRow(1, 5, "matrix"), [1]);

  assert.equal(getVirtualRowIndexForListIndex(0, "gallery"), 0);
  assert.equal(getVirtualRowIndexForListIndex(1, "gallery"), 0);
  assert.equal(getVirtualRowIndexForListIndex(2, "gallery"), 1);
  assert.equal(getVirtualRowIndexForListIndex(7, "gallery"), 3);
  assert.equal(getVirtualRowIndexForListIndex(7, "matrix"), 7);

  // 1-based 行号 7 -> listIndex 6 -> gallery 虚拟行 3
  assert.equal(lineNumberToVirtualRowIndex(1, "gallery"), 0);
  assert.equal(lineNumberToVirtualRowIndex(2, "gallery"), 0);
  assert.equal(lineNumberToVirtualRowIndex(3, "gallery"), 1);
  assert.equal(lineNumberToVirtualRowIndex(7, "gallery"), 3);
  assert.equal(lineNumberToVirtualRowIndex(7, "matrix"), 6);
});

test("可视虚拟行展开为可见 y_indexes（画廊每行最多 2 个且不越界）", () => {
  assert.deepEqual(
    expandVirtualRowIndexesToYIndexes([10, 20, 30, 40, 50], [0, 1], "gallery"),
    [10, 20, 30, 40],
  );
  assert.deepEqual(
    expandVirtualRowIndexesToYIndexes([10, 20, 30], [1], "gallery"),
    [30],
  );
  assert.deepEqual(
    expandVirtualRowIndexesToYIndexes([10, 20, 30], [1], "matrix"),
    [20],
  );
});

test("画廊滚动锚点按虚拟行保存 yIndex，并在画廊/矩阵间可逆映射", () => {
  const yIndexes = [0, 1, 2, 3, 4];
  const rowHeight = 300;

  assert.deepEqual(
    buildScrollAnchor(450, yIndexes, rowHeight, "gallery"),
    { version: 1, yIndex: 2, rowOffsetRatio: 0.5 },
  );
  assert.equal(
    resolveScrollOffsetFromAnchor(
      { version: 1, yIndex: 3, rowOffsetRatio: 0 },
      yIndexes,
      rowHeight,
      "gallery",
    ),
    300,
  );
  // 切回矩阵时同一 yIndex 锚定到其独立行。
  assert.equal(
    resolveScrollOffsetFromAnchor(
      { version: 1, yIndex: 3, rowOffsetRatio: 0 },
      yIndexes,
      rowHeight,
      "matrix",
    ),
    900,
  );
});

test("390px 双列画廊卡片尺寸与同屏至少 2×2 = 4 张图", () => {
  const metrics = calculateGalleryCardMetrics(390, 768 / 512);
  assert.equal(metrics.cardWidth, 189);
  assert.equal(metrics.previewHeight, 275);
  assert.equal(metrics.infoBarHeight, 28);
  assert.equal(metrics.rowHeight, 275 + 28 + 6);

  const square = calculateGalleryCardMetrics(390, 1);
  assert.equal(square.previewHeight, 189);
  const landscape = calculateGalleryCardMetrics(390, 307 / 512);
  assert.equal(landscape.previewHeight, 140);

  // 844px 视口扣除 48px 顶栏 + 40px 标题栏 + 40px 工具栏 + 48px 底栏。
  const scrollViewportHeight = 844 - 48 - 40 - 40 - 48;
  const visibleRows = Math.floor(scrollViewportHeight / metrics.rowHeight);
  assert.ok(visibleRows >= 2, `visibleRows=${visibleRows}`);
  assert.ok(visibleRows * GALLERY_COLUMN_COUNT >= 4);
  const landscapeRows = Math.floor(
    scrollViewportHeight / landscape.rowHeight,
  );
  assert.ok(landscapeRows * 2 >= 6);
});

test("390px 行头置顶紧凑矩阵列宽、行高与同屏可见图数", () => {
  const ratio = 768 / 512;
  const sm = calculateCompactMatrixMetrics({
    viewportWidth: 390,
    preferredAspectRatio: ratio,
    imageSize: "sm",
  });
  const md = calculateCompactMatrixMetrics({
    viewportWidth: 390,
    preferredAspectRatio: ratio,
    imageSize: "md",
  });
  const lg = calculateCompactMatrixMetrics({
    viewportWidth: 390,
    preferredAspectRatio: ratio,
    imageSize: "lg",
  });

  // sm 约 3 列 / md 约 2 列 / lg 约 1.4 列
  assert.equal(sm.columnWidth, 130);
  assert.ok(sm.fullColumns >= 2.9 && sm.fullColumns <= 3.1);
  assert.equal(md.columnWidth, 195);
  assert.equal(md.fullColumns, 2);
  assert.equal(lg.columnWidth, 261);
  assert.ok(lg.fullColumns > 1.3 && lg.fullColumns < 1.6);

  assert.equal(md.rowHeaderHeight, 28);
  assert.equal(md.sceneHeaderHeight, 26);
  assert.ok(md.rowHeight > md.rowHeaderHeight);
  assert.ok(sm.rowHeight < md.rowHeight);
  assert.ok(md.rowHeight < lg.rowHeight);

  const scrollViewportHeight = 844 - 48 - 40 - 40 - 48;
  const contentHeight = scrollViewportHeight - md.sceneHeaderHeight;
  const visibleMdRows = Math.floor(contentHeight / md.rowHeight);
  assert.ok(visibleMdRows >= 2, `md visibleRows=${visibleMdRows}`);
  assert.ok(visibleMdRows * 2 >= 4);

  const visibleSmRows = Math.floor(
    (scrollViewportHeight - sm.sceneHeaderHeight) / sm.rowHeight,
  );
  assert.ok(visibleSmRows * 3 >= 6);
});
