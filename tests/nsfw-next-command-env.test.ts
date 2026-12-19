import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

const REPO_ROOT = process.cwd();
const ENV_MODULE_URL = pathToFileURL(
  join(REPO_ROOT, "loaders", "next-command-env.ts"),
).href;

type SyntheticEnvResult = {
  nsfwEnabled: boolean;
  flag: string | undefined;
  processedEnv: string | null;
};

function resolveSyntheticEnv(options: {
  files: Record<string, string>;
  mode: "build" | "start" | "dev";
  shellFlag?: string;
  nodeEnv?: string;
}): SyntheticEnvResult {
  const rootDir = mkdtempSync(join(tmpdir(), "sdlab-next-command-env-"));
  try {
    for (const [fileName, content] of Object.entries(options.files)) {
      writeFileSync(join(rootDir, fileName), content, "utf8");
    }

    const script = [
      `import { resolveNextCommandEnvironment } from ${JSON.stringify(ENV_MODULE_URL)};`,
      `const result = resolveNextCommandEnvironment(${JSON.stringify(rootDir)}, ${JSON.stringify(options.mode)});`,
      "process.stdout.write(JSON.stringify({",
      "  nsfwEnabled: result.nsfwEnabled,",
      "  flag: result.env.NEXT_PUBLIC_NSFW_ENABLED,",
      "  processedEnv: result.env.__NEXT_PROCESSED_ENV ?? null,",
      "}));",
    ].join("\n");

    const childEnv: Record<string, string> = {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
    };
    if (options.shellFlag !== undefined) {
      childEnv.NEXT_PUBLIC_NSFW_ENABLED = options.shellFlag;
    }
    if (options.nodeEnv !== undefined) {
      childEnv.NODE_ENV = options.nodeEnv;
    }

    const child = spawnSync(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", script],
      {
        cwd: REPO_ROOT,
        env: childEnv as NodeJS.ProcessEnv,
        encoding: "utf8",
      },
    );
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(child.stdout) as SyntheticEnvResult;
  } finally {
    rmSync(rootDir, { recursive: true, force: true });
  }
}

test("synthetic .env NEXT_PUBLIC_NSFW_ENABLED=false disables the build runner", () => {
  const result = resolveSyntheticEnv({
    files: { ".env": "NEXT_PUBLIC_NSFW_ENABLED=false\n" },
    mode: "build",
  });

  assert.deepEqual(result, {
    nsfwEnabled: false,
    flag: "false",
    processedEnv: null,
  });
});

test("Next env file precedence and dev mode selection match the child process", () => {
  const buildFromProduction = resolveSyntheticEnv({
    files: {
      ".env": "NEXT_PUBLIC_NSFW_ENABLED=true\n",
      ".env.production": "NEXT_PUBLIC_NSFW_ENABLED=false\n",
      ".env.development": "NEXT_PUBLIC_NSFW_ENABLED=true\n",
    },
    mode: "build",
  });
  assert.deepEqual(buildFromProduction, {
    nsfwEnabled: false,
    flag: "false",
    processedEnv: null,
  });

  const devFromDevelopment = resolveSyntheticEnv({
    files: {
      ".env": "NEXT_PUBLIC_NSFW_ENABLED=true\n",
      ".env.development": "NEXT_PUBLIC_NSFW_ENABLED=false\n",
    },
    mode: "dev",
  });
  assert.deepEqual(devFromDevelopment, {
    nsfwEnabled: false,
    flag: "false",
    processedEnv: null,
  });

  const localOverride = resolveSyntheticEnv({
    files: {
      ".env": "NEXT_PUBLIC_NSFW_ENABLED=true\n",
      ".env.local": "NEXT_PUBLIC_NSFW_ENABLED=false\n",
    },
    mode: "start",
  });
  assert.deepEqual(localOverride, {
    nsfwEnabled: false,
    flag: "false",
    processedEnv: null,
  });
});

test("shell environment wins over synthetic .env and parsed values are canonicalized", () => {
  const result = resolveSyntheticEnv({
    files: { ".env": "NEXT_PUBLIC_NSFW_ENABLED=false\n" },
    mode: "build",
    shellFlag: " TRUE ",
  });

  assert.deepEqual(result, {
    nsfwEnabled: true,
    flag: "true",
    processedEnv: null,
  });
});

test("synthetic config defaults NSFW to enabled and honors test env file selection", () => {
  const defaultResult = resolveSyntheticEnv({
    files: {},
    mode: "build",
  });
  assert.deepEqual(defaultResult, {
    nsfwEnabled: true,
    flag: "true",
    processedEnv: null,
  });

  const testModeResult = resolveSyntheticEnv({
    files: {
      ".env.test": "NEXT_PUBLIC_NSFW_ENABLED=false\n",
      ".env.production": "NEXT_PUBLIC_NSFW_ENABLED=true\n",
    },
    mode: "build",
    nodeEnv: "test",
  });
  assert.deepEqual(testModeResult, {
    nsfwEnabled: false,
    flag: "false",
    processedEnv: null,
  });
});
