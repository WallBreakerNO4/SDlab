/**
 * Prompt 数据构建脚本
 * 读取 data/prompt-codex/*.yaml → 生成 public/data/prompts/ 下的 JSON 文件
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as yaml from "js-yaml";

import { parseNsfwEnabledValue } from "../lib/env/public";
import { isNsfwPromptFileId } from "../lib/prompt-visibility";
import type {
  Entry,
  FileData,
  FileIndex,
  FileInfo,
  Prompt,
  TocNode,
} from "../lib/prompt-types";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const PROMPT_ASSETS_PREPARED_ENV = "SDLAB_PROMPT_ASSETS_PREPARED";
const PROMPT_SOURCE_RELATIVE = path.join("data", "prompt-codex");
const PROMPT_OUTPUT_RELATIVE = path.join("public", "data", "prompts");

function buildTocTree(obj: Record<string, unknown>, level = 0): TocNode[] {
  const result: TocNode[] = [];
  for (const key of Object.keys(obj || {})) {
    const node = obj[key] as Record<string, unknown> | undefined;
    const hasEntries =
      node && Array.isArray(node.entries) && node.entries.length > 0;
    const childKeys = Object.keys(node || {}).filter((k) => k !== "entries");
    const hasChildren = childKeys.length > 0;

    const tocNode: TocNode = { title: key, level };

    if (hasChildren) {
      const children: TocNode[] = [];
      for (const childKey of childKeys) {
        const childNode = node![childKey] as Record<string, unknown> | undefined;
        const childHasContent =
          (childNode &&
            Array.isArray(childNode.entries) &&
            childNode.entries.length > 0) ||
          Object.keys(childNode || {}).some((k) => k !== "entries");
        if (childHasContent) {
          const built = buildTocTree({ [childKey]: childNode }, level + 1);
          children.push(...built);
        }
      }
      if (children.length > 0) {
        tocNode.children = children;
      }
    }

    if (hasEntries || tocNode.children) {
      result.push(tocNode);
    }
  }
  return result;
}

function collectEntries(
  obj: Record<string, unknown>,
  pathSegments: string[] = [],
  fileId: string,
  entries: Entry[] = [],
): Entry[] {
  if (obj && Array.isArray(obj.entries)) {
    for (let i = 0; i < obj.entries.length; i++) {
      const raw = obj.entries[i] as Record<string, unknown>;
      const entry: Entry = {
        id: `${fileId}--${pathSegments.join("--")}--${i}`,
        name: (raw.name as string) || "",
        path: [...pathSegments],
        prompt: (raw.prompt as Prompt) || {
          base: [],
          characters: [],
          comments: [],
        },
        notes: raw.notes as string | undefined,
      };
      if (raw.variants && (raw.variants as unknown[]).length > 0) {
        entry.variants = (raw.variants as unknown[]).map((v: unknown) => {
          const vObj = v as Record<string, unknown>;
          return {
            name: vObj.name as string,
            prompt: (vObj.prompt as Prompt) || {
              base: [],
              characters: [],
              comments: [],
            },
            notes: vObj.notes as string | undefined,
          };
        });
      }
      entries.push(entry);
    }
  }

  for (const key of Object.keys(obj || {})) {
    if (key === "entries") continue;
    const child = obj[key] as Record<string, unknown> | undefined;
    if (typeof child === "object" && child !== null) {
      collectEntries(child, [...pathSegments, key], fileId, entries);
    }
  }

  return entries;
}

function cleanFileId(filename: string): string {
  const base = filename
    .replace(/\.yaml$/i, "")
    .replace(/NovelAI个人法典/g, "")
    .replace(/NovalAI个人法典/g, "")
    .replace(/所长/g, "")
    .replace(/一般所长整理/g, "")
    .replace(/（[^）]*版[^）]*）/g, "")
    .trim();

  if (base.includes("常规")) return "normal";
  // 不分上下的色色文件统一用 nsfw
  if (base.includes("色色")) return "nsfw";
  return base
    .replace(/\s+/g, "-")
    .replace(/[^a-zA-Z0-9一-龥_-]/g, "")
    .toLowerCase();
}

function cleanTitle(filename: string): string {
  const base = filename.replace(/\.yaml$/i, "");

  if (base.includes("常规")) return "常规法典";
  if (base.includes("色色")) return "色色法典";

  return base
    .replace(/（[^）]*版[^）]*）/g, "")
    .replace(/所长/g, "")
    .trim();
}

export type GeneratePromptAssetsOptions = {
  rootDir: string;
  nsfwEnabled: boolean;
  sourceDir?: string;
  outputDir?: string;
};

/** 按开关从 YAML 重新生成 public/data/prompts 静态子集，并清理陈旧文件。 */
export function generatePromptAssets(
  options: GeneratePromptAssetsOptions,
): FileIndex {
  const sourceDir =
    options.sourceDir ?? path.join(options.rootDir, PROMPT_SOURCE_RELATIVE);
  const outputDir =
    options.outputDir ?? path.join(options.rootDir, PROMPT_OUTPUT_RELATIVE);

  const yamlFiles = fs
    .readdirSync(sourceDir)
    .filter((f) => f.endsWith(".yaml"))
    .sort();

  const filesInfo: FileInfo[] = [];
  const outputFiles: Array<{ filename: string; data: FileData }> = [];

  for (const filename of yamlFiles) {
    const fileId = cleanFileId(filename);
    if (!options.nsfwEnabled && isNsfwPromptFileId(fileId)) continue;

    const content = fs.readFileSync(path.join(sourceDir, filename), "utf-8");
    const data = yaml.load(content) as Record<string, unknown>;
    const toc = buildTocTree(data);
    const entries = collectEntries(data, [], fileId);
    const outFilename = `${fileId}.json`;
    outputFiles.push({
      filename: outFilename,
      data: { toc, entries },
    });
    filesInfo.push({
      id: fileId,
      title: cleanTitle(filename),
      filename: outFilename,
      entryCount: entries.length,
    });
  }

  const index: FileIndex = { files: filesInfo };
  const outputParent = path.dirname(outputDir);
  fs.mkdirSync(outputParent, { recursive: true });
  const stagingDir = fs.mkdtempSync(
    path.join(outputParent, ".prompts-staging-"),
  );
  try {
    fs.mkdirSync(path.join(stagingDir, "files"), { recursive: true });
    for (const file of outputFiles) {
      fs.writeFileSync(
        path.join(stagingDir, "files", file.filename),
        JSON.stringify(file.data),
        "utf-8",
      );
    }
    fs.writeFileSync(
      path.join(stagingDir, "index.json"),
      JSON.stringify(index),
      "utf-8",
    );
    fs.rmSync(outputDir, { recursive: true, force: true });
    fs.renameSync(stagingDir, outputDir);
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }

  return index;
}

const entryUrl =
  process.argv[1] !== undefined
    ? pathToFileURL(path.resolve(process.argv[1])).href
    : null;
if (entryUrl === import.meta.url) {
  try {
    const index = generatePromptAssets({
      rootDir: REPO_ROOT,
      nsfwEnabled: parseNsfwEnabledValue(
        process.env.NEXT_PUBLIC_NSFW_ENABLED,
      ),
    });
    console.log(`输出: index.json (${index.files.length} 个文件)`);
  } catch (error) {
    console.error("构建失败:", error);
    process.exitCode = 1;
  }
}
