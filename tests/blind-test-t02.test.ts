import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildBlindTestEntryUrl,
  shareBlindTestEntry,
  type BlindTestShareDocument,
  type BlindTestShareNavigator,
} from "../lib/blind-test/share";

const SHARE_PARAMS = {
  url: "https://example.com/zh/blind-test",
  title: "画风盲测 — SD Style Lab",
  text: "先看图、凭直觉挑出喜欢的画风，揭晓后再看对应的画师串与评测模型。",
};

type FakeTextarea = {
  tagName: string;
  value: string;
  attrs: Record<string, string>;
  style: Record<string, string>;
  focused: boolean;
  selected: boolean;
  selectionRange: [number, number] | null;
  setAttribute: (name: string, value: string) => void;
  focus: () => void;
  select: () => void;
  setSelectionRange: (start: number, end: number) => void;
};

function makeFakeDocument(options: {
  execCommandResult?: boolean;
  includeExecCommand?: boolean;
} = {}) {
  const appended: FakeTextarea[] = [];
  const removed: FakeTextarea[] = [];
  const executedCommands: string[] = [];

  const documentObj: BlindTestShareDocument = {
    body: {
      appendChild(node) {
        appended.push(node as FakeTextarea);
        return node;
      },
      removeChild(node) {
        removed.push(node as FakeTextarea);
        return node;
      },
    },
    createElement(tagName) {
      const element: FakeTextarea = {
        tagName,
        value: "",
        attrs: {},
        style: {},
        focused: false,
        selected: false,
        selectionRange: null,
        setAttribute(name, value) {
          this.attrs[name] = value;
        },
        focus() {
          this.focused = true;
        },
        select() {
          this.selected = true;
        },
        setSelectionRange(start, end) {
          this.selectionRange = [start, end];
        },
      };
      return element;
    },
  };

  if (options.includeExecCommand !== false) {
    documentObj.execCommand = (command) => {
      executedCommands.push(command);
      return options.execCommandResult ?? true;
    };
  }

  return { documentObj, appended, removed, executedCommands };
}

test("构建盲测入口链接：规范拼接 origin 与 locale 并去除末尾斜杠", () => {
  assert.equal(
    buildBlindTestEntryUrl("https://example.com", "zh"),
    "https://example.com/zh/blind-test",
  );
  assert.equal(
    buildBlindTestEntryUrl("https://example.com/", "en"),
    "https://example.com/en/blind-test",
  );
  assert.equal(
    buildBlindTestEntryUrl("https://example.com///", "zh"),
    "https://example.com/zh/blind-test",
  );
  assert.equal(
    buildBlindTestEntryUrl("http://localhost:3100", "en"),
    "http://localhost:3100/en/blind-test",
  );

  const entryUrl = buildBlindTestEntryUrl("https://example.com", "zh");
  assert.equal(entryUrl.includes("?"), false);
  assert.equal(entryUrl.includes("#"), false);
});

test("分享入口：Web Share 成功返回 shared 且传递标题、介绍与链接", async () => {
  const sharedPayloads: Array<{
    title: string;
    text: string;
    url: string;
  }> = [];
  let clipboardCalled = false;
  const navigatorObj: BlindTestShareNavigator = {
    share: async (payload) => {
      sharedPayloads.push(payload);
    },
    clipboard: {
      writeText: async () => {
        clipboardCalled = true;
      },
    },
  };

  const result = await shareBlindTestEntry({
    ...SHARE_PARAMS,
    navigatorObj,
    documentObj: makeFakeDocument().documentObj,
  });

  assert.deepEqual(result, {
    status: "shared",
    method: "web-share",
    url: SHARE_PARAMS.url,
  });
  assert.deepEqual(sharedPayloads, [SHARE_PARAMS]);
  assert.equal(clipboardCalled, false);
});

test("分享入口：用户取消 Web Share 时静默返回 cancelled", async () => {
  let clipboardCalled = false;
  const navigatorObj: BlindTestShareNavigator = {
    share: async () => {
      const error = new Error("share cancelled");
      error.name = "AbortError";
      throw error;
    },
    clipboard: {
      writeText: async () => {
        clipboardCalled = true;
      },
    },
  };

  const result = await shareBlindTestEntry({
    ...SHARE_PARAMS,
    navigatorObj,
    documentObj: makeFakeDocument().documentObj,
  });

  assert.deepEqual(result, {
    status: "cancelled",
    method: "web-share",
    url: SHARE_PARAMS.url,
  });
  assert.equal(clipboardCalled, false);
});

test("分享入口：Web Share 非取消异常自动降级到剪贴板复制", async () => {
  const written: string[] = [];
  const navigatorObj: BlindTestShareNavigator = {
    share: async () => {
      throw new Error("share unavailable");
    },
    clipboard: {
      writeText: async (text) => {
        written.push(text);
      },
    },
  };

  const result = await shareBlindTestEntry({
    ...SHARE_PARAMS,
    navigatorObj,
    documentObj: makeFakeDocument().documentObj,
  });

  assert.deepEqual(result, {
    status: "copied",
    method: "clipboard",
    url: SHARE_PARAMS.url,
  });
  assert.deepEqual(written, [SHARE_PARAMS.url]);
});

test("分享入口：剪贴板不可用时降级到 execCommand copy 并清理临时节点", async () => {
  const fakeDocument = makeFakeDocument({ execCommandResult: true });
  const navigatorObj: BlindTestShareNavigator = {
    share: undefined,
    clipboard: undefined,
  };

  const result = await shareBlindTestEntry({
    ...SHARE_PARAMS,
    navigatorObj,
    documentObj: fakeDocument.documentObj,
  });

  assert.deepEqual(result, {
    status: "copied",
    method: "exec-command",
    url: SHARE_PARAMS.url,
  });
  assert.deepEqual(fakeDocument.executedCommands, ["copy"]);
  assert.equal(fakeDocument.appended.length, 1);
  assert.equal(fakeDocument.appended[0]?.tagName, "textarea");
  assert.equal(fakeDocument.appended[0]?.value, SHARE_PARAMS.url);
  assert.equal(fakeDocument.appended[0]?.attrs.readonly, "");
  assert.equal(fakeDocument.appended[0]?.selected, true);
  assert.equal(fakeDocument.removed.length, 1);
});

test("分享入口：剪贴板写入报错时降级到 execCommand copy", async () => {
  const fakeDocument = makeFakeDocument({ execCommandResult: true });
  const navigatorObj: BlindTestShareNavigator = {
    share: async () => {
      throw new Error("share failed");
    },
    clipboard: {
      writeText: async () => {
        throw new Error("clipboard denied");
      },
    },
  };

  const result = await shareBlindTestEntry({
    ...SHARE_PARAMS,
    navigatorObj,
    documentObj: fakeDocument.documentObj,
  });

  assert.deepEqual(result, {
    status: "copied",
    method: "exec-command",
    url: SHARE_PARAMS.url,
  });
  assert.deepEqual(fakeDocument.executedCommands, ["copy"]);
  assert.equal(fakeDocument.removed.length, 1);
});

test("分享入口：全部路径失败时返回 failed 且不残留临时节点", async () => {
  const fakeDocument = makeFakeDocument({ execCommandResult: false });
  const navigatorObj: BlindTestShareNavigator = {
    share: async () => {
      throw new Error("share failed");
    },
    clipboard: {
      writeText: async () => {
        throw new Error("clipboard denied");
      },
    },
  };

  const result = await shareBlindTestEntry({
    ...SHARE_PARAMS,
    navigatorObj,
    documentObj: fakeDocument.documentObj,
  });

  assert.deepEqual(result, {
    status: "failed",
    method: "none",
    url: SHARE_PARAMS.url,
  });
  assert.deepEqual(fakeDocument.executedCommands, ["copy"]);
  assert.equal(fakeDocument.appended.length, 1);
  assert.equal(fakeDocument.removed.length, 1);
});

test("分享入口：没有 navigator 与 document 时安全返回 failed", async () => {
  const result = await shareBlindTestEntry({
    ...SHARE_PARAMS,
    navigatorObj: {},
    documentObj: { createElement: undefined as never },
  });

  assert.deepEqual(result, {
    status: "failed",
    method: "none",
    url: SHARE_PARAMS.url,
  });
});

const MESSAGE_KEYS: Array<[namespace: string, key: string]> = [
  ["header", "blindTest"],
  ["home", "discoverStyleCta"],
  ["blindTest", "shareEntryButton"],
  ["blindTest", "shareEntryCopiedButton"],
  ["blindTest", "shareEntryTitle"],
  ["blindTest", "shareCopied"],
  ["blindTest", "shareSuccess"],
  ["blindTest", "shareFailed"],
];

test("中英文翻译文件包含对称且非空的盲测入口与分享文案 key", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const zh = JSON.parse(
    readFileSync(path.join(root, "messages/zh.json"), "utf8"),
  ) as Record<string, Record<string, unknown>>;
  const en = JSON.parse(
    readFileSync(path.join(root, "messages/en.json"), "utf8"),
  ) as Record<string, Record<string, unknown>>;

  for (const [namespace, key] of MESSAGE_KEYS) {
    const zhValue = zh[namespace]?.[key];
    const enValue = en[namespace]?.[key];
    assert.equal(
      typeof zhValue,
      "string",
      `zh.${namespace}.${key} 应为非空字符串`,
    );
    assert.equal(
      typeof enValue,
      "string",
      `en.${namespace}.${key} 应为非空字符串`,
    );
    assert.ok(
      (zhValue as string).trim().length > 0,
      `zh.${namespace}.${key} 不应为空`,
    );
    assert.ok(
      (enValue as string).trim().length > 0,
      `en.${namespace}.${key} 不应为空`,
    );
  }

  for (const namespace of ["header", "home", "blindTest"]) {
    const zhKeys = Object.keys(zh[namespace] ?? {}).sort();
    const enKeys = Object.keys(en[namespace] ?? {}).sort();
    assert.deepEqual(
      zhKeys,
      enKeys,
      `${namespace} namespace 中英文 key 结构应完全一致`,
    );
  }
});
