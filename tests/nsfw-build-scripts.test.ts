import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

test("package commands prepare prompt assets through the env-aware runner", () => {
  const packageJson = JSON.parse(
    readFileSync(join(process.cwd(), "package.json"), "utf8"),
  ) as { scripts: Record<string, string> };
  const runnerSource = readFileSync(
    join(process.cwd(), "loaders", "run-next-command.ts"),
    "utf8",
  );
  const nextConfig = readFileSync(
    join(process.cwd(), "next.config.ts"),
    "utf8",
  );

  for (const mode of ["build", "start", "dev"]) {
    assert.match(
      packageJson.scripts[mode] ?? "",
      new RegExp(`loaders/run-next-command\\.ts ${mode}`),
    );
  }
  assert.match(
    packageJson.scripts["dev:local"] ?? "",
    /run-next-command\.ts dev/,
  );

  assert.doesNotMatch(runnerSource, /isNsfwEnabled/);
  assert.doesNotMatch(
    runnerSource,
    /\/proc|restorePromptAssetSuppression|beginPromptAssetSuppression|restore-prompt-assets-watcher/,
  );
  assert.match(
    runnerSource,
    /resolveNextCommandEnvironment\(rootDir,\s*mode\)/,
  );
  assert.match(
    runnerSource,
    /if \(mode !== "start"\)\s*\{\s*generatePromptAssets\(\{\s*rootDir,\s*nsfwEnabled\s*\}\)/,
  );
  assert.match(runnerSource, /runNextSync\(nextArgs,\s*env\)/);

  assert.match(
    nextConfig,
    /return phase === PHASE_PRODUCTION_BUILD \|\| phase === PHASE_DEVELOPMENT_SERVER;/,
  );
  assert.match(
    nextConfig,
    /generatePromptAssets\(\{\s*rootDir,\s*nsfwEnabled\s*\}\)/,
  );
  assert.match(nextConfig, /PROMPT_ASSETS_PREPARED_ENV/);
  assert.match(
    nextConfig,
    /export default function nextConfig\(phase: string\): NextConfig \{\s*return createNextConfig\(phase\);\s*\}/,
  );
  assert.match(
    nextConfig,
    /NEXT_PUBLIC_NSFW_ENABLED:\s*nsfwEnabled\s*\?\s*"true"\s*:\s*"false"/,
  );
});
