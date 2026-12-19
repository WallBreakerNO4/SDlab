import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from "next/constants";

const REPO_ROOT = process.cwd();
const RUNNER_MODULE_URL = pathToFileURL(
  join(REPO_ROOT, "loaders", "run-next-command.ts"),
).href;
const NEXT_CONFIG_MODULE_URL = pathToFileURL(
  join(REPO_ROOT, "next.config.ts"),
).href;

function promptYaml(section: string, entryName: string, tagText: string) {
  return `${section}:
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

function createSyntheticRoot() {
  const root = mkdtempSync(join(tmpdir(), "sdlab-start-reuse-build-"));
  const sourceDir = join(root, "data", "prompt-codex");
  mkdirSync(sourceDir, { recursive: true });
  writeFileSync(
    join(sourceDir, "常规.yaml"),
    promptYaml("常规", "normal-entry", "1girl"),
    "utf8",
  );
  writeFileSync(
    join(sourceDir, "色色.yaml"),
    promptYaml("色色", "nsfw-entry", "nsfw-tag"),
    "utf8",
  );
  return root;
}

function promptsDir(root: string): string {
  return join(root, "public", "data", "prompts");
}

function promptFileIds(root: string): string[] {
  const index = JSON.parse(
    readFileSync(join(promptsDir(root), "index.json"), "utf8"),
  ) as { files: Array<{ id: string }> };
  return index.files.map((file) => file.id);
}

function snapshotPrompts(root: string): Record<string, string> | null {
  const dir = promptsDir(root);
  if (!existsSync(dir)) return null;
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

function runChild(script: string, extraEnv: Record<string, string> = {}) {
  const child = spawnSync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", script],
    {
      cwd: REPO_ROOT,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        NODE_ENV: "test",
        ...extraEnv,
      } as NodeJS.ProcessEnv,
      encoding: "utf8",
    },
  );
  assert.equal(child.status, 0, child.stderr);
  return child.stdout;
}

function runNextCommand(
  root: string,
  mode: "build" | "start" | "dev",
  extraEnv: Record<string, string> = {},
) {
  const script = [
    `import { prepareNextCommand } from ${JSON.stringify(RUNNER_MODULE_URL)};`,
    `const env = prepareNextCommand(${JSON.stringify(root)}, ${JSON.stringify(mode)});`,
    "process.stdout.write(JSON.stringify({",
    "  flag: env.NEXT_PUBLIC_NSFW_ENABLED ?? null,",
    "  prepared: env.SDLAB_PROMPT_ASSETS_PREPARED ?? null,",
    "}));",
  ].join("\n");
  return JSON.parse(runChild(script, extraEnv)) as {
    flag: string | null;
    prepared: string | null;
  };
}

function runNextConfigPhase(
  root: string,
  phase: string,
  env: Record<string, string> = {},
) {
  const script = [
    `import { createNextConfig } from ${JSON.stringify(NEXT_CONFIG_MODULE_URL)};`,
    `const config = createNextConfig(${JSON.stringify(phase)}, {`,
    `  rootDir: ${JSON.stringify(root)},`,
    `  env: ${JSON.stringify(env)},`,
    "});",
    "process.stdout.write(JSON.stringify({",
    "  flag: config.env?.NEXT_PUBLIC_NSFW_ENABLED ?? null,",
    "}));",
  ].join("\n");
  return JSON.parse(runChild(script)) as { flag: string | null };
}

function cleanup(root: string) {
  rmSync(root, { recursive: true, force: true });
}

test("disabled build followed by default start keeps the built SFW prompt assets", () => {
  const root = createSyntheticRoot();
  try {
    writeFileSync(
      join(root, ".env"),
      "NEXT_PUBLIC_NSFW_ENABLED=false\n",
      "utf8",
    );
    runNextCommand(root, "build");
    assert.deepEqual(promptFileIds(root), ["normal"]);
    const builtSnapshot = snapshotPrompts(root);
    assert.ok(builtSnapshot);
    assert.equal(builtSnapshot["files/nsfw.json"], undefined);

    rmSync(join(root, ".env"));
    runNextCommand(root, "start");
    assert.deepEqual(snapshotPrompts(root), builtSnapshot);

    runNextConfigPhase(root, PHASE_PRODUCTION_SERVER, {});
    assert.deepEqual(snapshotPrompts(root), builtSnapshot);
  } finally {
    cleanup(root);
  }
});

test("enabled build followed by disabled start keeps the built full prompt assets", () => {
  const root = createSyntheticRoot();
  try {
    runNextCommand(root, "build");
    assert.deepEqual(promptFileIds(root), ["normal", "nsfw"]);
    const builtSnapshot = snapshotPrompts(root);
    assert.ok(builtSnapshot);
    assert.equal(typeof builtSnapshot["files/nsfw.json"], "string");

    writeFileSync(
      join(root, ".env"),
      "NEXT_PUBLIC_NSFW_ENABLED=false\n",
      "utf8",
    );
    runNextCommand(root, "start");
    assert.deepEqual(snapshotPrompts(root), builtSnapshot);

    runNextConfigPhase(root, PHASE_PRODUCTION_SERVER, {
      NEXT_PUBLIC_NSFW_ENABLED: "false",
    });
    assert.deepEqual(snapshotPrompts(root), builtSnapshot);
  } finally {
    cleanup(root);
  }
});

test("direct next build and dev phases prepare assets while other phases reuse them", () => {
  const root = createSyntheticRoot();
  try {
    runNextConfigPhase(root, PHASE_PRODUCTION_SERVER, {
      NEXT_PUBLIC_NSFW_ENABLED: "true",
    });
    assert.equal(snapshotPrompts(root), null);

    runNextConfigPhase(root, PHASE_PRODUCTION_BUILD, {
      NEXT_PUBLIC_NSFW_ENABLED: "false",
    });
    assert.deepEqual(promptFileIds(root), ["normal"]);
    const builtSnapshot = snapshotPrompts(root);

    runNextConfigPhase(root, PHASE_PRODUCTION_SERVER, {
      NEXT_PUBLIC_NSFW_ENABLED: "true",
    });
    assert.deepEqual(snapshotPrompts(root), builtSnapshot);

    const devRoot = createSyntheticRoot();
    try {
      runNextConfigPhase(devRoot, PHASE_DEVELOPMENT_SERVER, {
        NEXT_PUBLIC_NSFW_ENABLED: "false",
      });
      assert.deepEqual(promptFileIds(devRoot), ["normal"]);
    } finally {
      cleanup(devRoot);
    }
  } finally {
    cleanup(root);
  }
});
