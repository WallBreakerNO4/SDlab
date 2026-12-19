import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { generatePromptAssets } from "../loaders/prompt-data-builder";
import {
  filterPromptIndexForNsfw,
  isNsfwPromptFile,
} from "../lib/prompt-visibility";
import type { FileIndex } from "../lib/prompt-types";

const FULL_INDEX: FileIndex = {
  files: [
    { id: "normal", title: "常规法典", filename: "normal.json", entryCount: 2 },
    { id: "nsfw", title: "色色法典", filename: "nsfw.json", entryCount: 3 },
    { id: "custom", title: "自定义", filename: "custom.json", entryCount: 1 },
  ],
};

test("prompt index filtering removes only the NSFW entry when disabled", () => {
  assert.equal(isNsfwPromptFile(FULL_INDEX.files[1]!), true);
  assert.equal(isNsfwPromptFile(FULL_INDEX.files[0]!), false);
  assert.equal(
    isNsfwPromptFile({ id: "alias", filename: "nsfw.json" }),
    true,
  );

  assert.deepEqual(filterPromptIndexForNsfw(FULL_INDEX, false), {
    files: [FULL_INDEX.files[0], FULL_INDEX.files[2]],
  });
  assert.deepEqual(filterPromptIndexForNsfw(FULL_INDEX, true), FULL_INDEX);
  assert.equal(FULL_INDEX.files.length, 3);
});

function promptYaml(entryName: string, tagText: string): string {
  return `常规:
  entries:
    - name: ${entryName}
      prompt:
        base:
          - type: tag
            text: ${tagText}
            weight: 1
        characters: []
        comments: []
`;
}

function createPromptRoot() {
  const root = mkdtempSync(join(tmpdir(), "sdlab-prompt-assets-"));
  const sourceDir = join(root, "data", "prompt-codex");
  mkdirSync(sourceDir, { recursive: true });
  const normalYaml = join(sourceDir, "常规.yaml");
  const nsfwYaml = join(sourceDir, "色色.yaml");
  writeFileSync(normalYaml, promptYaml("normal-entry", "1girl"), "utf8");
  writeFileSync(
    nsfwYaml,
    promptYaml("nsfw-entry", "nsfw-tag").replace(/^常规:/m, "色色:"),
    "utf8",
  );
  const publicDataDir = join(root, "public", "data");
  const outputDir = join(publicDataDir, "prompts");
  return { root, sourceDir, normalYaml, nsfwYaml, publicDataDir, outputDir };
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

function listDirectory(dir: string): string[] {
  return readdirSync(dir).sort();
}

function snapshotDirectory(dir: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (current: string, prefix: string) => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      const relative = prefix ? `${prefix}/${name}` : name;
      if (statSync(full).isDirectory()) {
        walk(full, relative);
      } else {
        result[relative] = readFileSync(full, "binary");
      }
    }
  };
  walk(dir, "");
  return result;
}

test("generating with true, false, then true updates the static subset without losing data", () => {
  const fixture = createPromptRoot();
  const sourceBefore = {
    normalContent: readFileSync(fixture.normalYaml, "utf8"),
    nsfwContent: readFileSync(fixture.nsfwYaml, "utf8"),
    normalMtime: statSync(fixture.normalYaml).mtimeMs,
    nsfwMtime: statSync(fixture.nsfwYaml).mtimeMs,
    sourceFiles: listDirectory(fixture.sourceDir),
  };

  generatePromptAssets({ rootDir: fixture.root, nsfwEnabled: true });
  const fullIndex = readJson<FileIndex>(join(fixture.outputDir, "index.json"));
  assert.deepEqual(
    fullIndex.files.map((file) => file.id),
    ["normal", "nsfw"],
  );
  assert.deepEqual(listDirectory(join(fixture.outputDir, "files")), [
    "normal.json",
    "nsfw.json",
  ]);
  const normalContent = readFileSync(
    join(fixture.outputDir, "files", "normal.json"),
    "utf8",
  );
  const nsfwContent = readFileSync(
    join(fixture.outputDir, "files", "nsfw.json"),
    "utf8",
  );
  assert.match(normalContent, /normal-entry/);
  assert.match(nsfwContent, /nsfw-entry/);

  generatePromptAssets({ rootDir: fixture.root, nsfwEnabled: false });
  const disabledIndex = readJson<FileIndex>(
    join(fixture.outputDir, "index.json"),
  );
  assert.deepEqual(
    disabledIndex.files.map((file) => file.id),
    ["normal"],
  );
  assert.deepEqual(listDirectory(join(fixture.outputDir, "files")), [
    "normal.json",
  ]);
  assert.equal(
    existsSync(join(fixture.outputDir, "files", "nsfw.json")),
    false,
  );
  assert.equal(
    readFileSync(join(fixture.outputDir, "files", "normal.json"), "utf8"),
    normalContent,
  );

  generatePromptAssets({ rootDir: fixture.root, nsfwEnabled: true });
  assert.deepEqual(
    readJson<FileIndex>(join(fixture.outputDir, "index.json")).files.map(
      (file) => file.id,
    ),
    ["normal", "nsfw"],
  );
  assert.equal(
    readFileSync(join(fixture.outputDir, "files", "normal.json"), "utf8"),
    normalContent,
  );
  assert.equal(
    readFileSync(join(fixture.outputDir, "files", "nsfw.json"), "utf8"),
    nsfwContent,
  );

  assert.equal(
    readFileSync(fixture.normalYaml, "utf8"),
    sourceBefore.normalContent,
  );
  assert.equal(
    readFileSync(fixture.nsfwYaml, "utf8"),
    sourceBefore.nsfwContent,
  );
  assert.equal(statSync(fixture.normalYaml).mtimeMs, sourceBefore.normalMtime);
  assert.equal(statSync(fixture.nsfwYaml).mtimeMs, sourceBefore.nsfwMtime);
  assert.deepEqual(listDirectory(fixture.sourceDir), sourceBefore.sourceFiles);
});

test("generation removes stale files from previous outputs in both modes", () => {
  const fixture = createPromptRoot();
  const filesDir = join(fixture.outputDir, "files");
  mkdirSync(filesDir, { recursive: true });
  writeFileSync(join(fixture.outputDir, "index.json"), "stale-index", "utf8");
  writeFileSync(join(filesDir, "normal.json"), "stale-normal", "utf8");
  writeFileSync(join(filesDir, "nsfw.json"), "stale-nsfw", "utf8");
  writeFileSync(join(filesDir, "stale.json"), "stale-extra", "utf8");

  generatePromptAssets({ rootDir: fixture.root, nsfwEnabled: false });
  assert.deepEqual(
    readJson<FileIndex>(join(fixture.outputDir, "index.json")).files.map(
      (file) => file.id,
    ),
    ["normal"],
  );
  assert.deepEqual(listDirectory(filesDir), ["normal.json"]);
  assert.match(
    readFileSync(join(filesDir, "normal.json"), "utf8"),
    /normal-entry/,
  );

  writeFileSync(join(filesDir, "stale.json"), "stale-again", "utf8");
  generatePromptAssets({ rootDir: fixture.root, nsfwEnabled: true });
  assert.deepEqual(listDirectory(filesDir), ["normal.json", "nsfw.json"]);
  assert.deepEqual(listDirectory(fixture.publicDataDir), ["prompts"]);
});

test("repeated generation is idempotent and leaves no staging files", () => {
  const fixture = createPromptRoot();

  generatePromptAssets({ rootDir: fixture.root, nsfwEnabled: false });
  const firstDisabled = snapshotDirectory(fixture.outputDir);
  generatePromptAssets({ rootDir: fixture.root, nsfwEnabled: false });
  assert.deepEqual(snapshotDirectory(fixture.outputDir), firstDisabled);

  generatePromptAssets({ rootDir: fixture.root, nsfwEnabled: true });
  const firstEnabled = snapshotDirectory(fixture.outputDir);
  generatePromptAssets({ rootDir: fixture.root, nsfwEnabled: true });
  assert.deepEqual(snapshotDirectory(fixture.outputDir), firstEnabled);

  assert.deepEqual(listDirectory(fixture.publicDataDir), ["prompts"]);
});
