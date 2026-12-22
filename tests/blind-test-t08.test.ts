import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  moveGridFocus,
  resolveGridColumnCount,
} from "../lib/blind-test/grid-navigation";

test("二维网格方向键焦点移动按列数计算并保持边界", () => {
  // 2 列 2 行
  assert.equal(moveGridFocus(0, "ArrowRight", 2, 4), 1);
  assert.equal(moveGridFocus(1, "ArrowRight", 2, 4), 1);
  assert.equal(moveGridFocus(0, "ArrowLeft", 2, 4), 0);
  assert.equal(moveGridFocus(1, "ArrowLeft", 2, 4), 0);
  assert.equal(moveGridFocus(0, "ArrowDown", 2, 4), 2);
  assert.equal(moveGridFocus(2, "ArrowDown", 2, 4), 2);
  assert.equal(moveGridFocus(2, "ArrowUp", 2, 4), 0);
  assert.equal(moveGridFocus(1, "ArrowUp", 2, 4), 1);
  assert.equal(moveGridFocus(3, "ArrowLeft", 2, 4), 2);

  // 4 列 1 行
  assert.equal(moveGridFocus(0, "ArrowRight", 4, 4), 1);
  assert.equal(moveGridFocus(3, "ArrowRight", 4, 4), 3);
  assert.equal(moveGridFocus(3, "ArrowLeft", 4, 4), 2);
  assert.equal(moveGridFocus(0, "ArrowDown", 4, 4), 0);
  assert.equal(moveGridFocus(2, "ArrowUp", 4, 4), 2);

  // 无焦点或空列表
  assert.equal(moveGridFocus(null, "ArrowLeft", 2, 4), 0);
  assert.equal(moveGridFocus(null, "ArrowRight", 2, 4), 0);
  assert.equal(moveGridFocus(0, "ArrowRight", 2, 0), null);
  assert.equal(moveGridFocus(0, "Enter", 2, 4), null);
});

test("从计算后的 grid-template-columns 解析列数", () => {
  assert.equal(resolveGridColumnCount("180px 180px"), 2);
  assert.equal(resolveGridColumnCount("200px 200px 200px 200px"), 4);
  assert.equal(resolveGridColumnCount("none"), 2);
  assert.equal(resolveGridColumnCount(""), 2);
  assert.equal(resolveGridColumnCount("none", 4), 4);
});

const NEW_MESSAGE_KEYS = [
  "exitPickingButton",
  "exitPickingAria",
  "resumeSessionTitle",
  "resumeSessionDescription",
  "resumeSessionProgress",
  "resumeSessionProgressExhausted",
  "resumeSessionButton",
  "candidateZoomAria",
  "viewerTitle",
  "viewerSrDescription",
  "viewerSelectButton",
  "viewerSelectedButton",
  "viewerSelectedSummary",
  "keyboardHint",
];

test("T08 新增盲测文案在中英文中对称且非空", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const zh = JSON.parse(
    readFileSync(path.join(root, "messages/zh.json"), "utf8"),
  ) as Record<string, Record<string, unknown>>;
  const en = JSON.parse(
    readFileSync(path.join(root, "messages/en.json"), "utf8"),
  ) as Record<string, Record<string, unknown>>;

  for (const key of NEW_MESSAGE_KEYS) {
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

  const zhKeys = Object.keys(zh.blindTest ?? {}).sort();
  const enKeys = Object.keys(en.blindTest ?? {}).sort();
  assert.deepEqual(zhKeys, enKeys, "blindTest namespace 中英文 key 必须一致");
});
