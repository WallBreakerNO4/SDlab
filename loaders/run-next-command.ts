import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  resolveNextCommandEnvironment,
  type NextCommandMode,
} from "./next-command-env";
import {
  generatePromptAssets,
  PROMPT_ASSETS_PREPARED_ENV,
} from "./prompt-data-builder";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const NEXT_BIN = path.join(
  REPO_ROOT,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "next.cmd" : "next",
);

function runNextSync(args: string[], env: NodeJS.ProcessEnv): number {
  const result = spawnSync(NEXT_BIN, args, {
    cwd: REPO_ROOT,
    env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.signal) return 1;
  return result.status ?? 1;
}

function runNextAsync(args: string[], env: NodeJS.ProcessEnv): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(NEXT_BIN, args, {
      cwd: REPO_ROOT,
      env,
      stdio: "inherit",
    });

    const forwardSigint = () => {
      if (child.exitCode === null) child.kill("SIGINT");
    };
    const forwardSigterm = () => {
      if (child.exitCode === null) child.kill("SIGTERM");
    };
    const cleanup = () => {
      process.off("SIGINT", forwardSigint);
      process.off("SIGTERM", forwardSigterm);
    };

    process.on("SIGINT", forwardSigint);
    process.on("SIGTERM", forwardSigterm);
    child.once("error", (error) => {
      cleanup();
      reject(error);
    });
    child.once("exit", (code, signal) => {
      cleanup();
      resolve(signal ? 0 : (code ?? 1));
    });
  });
}

export function prepareNextCommand(
  rootDir: string,
  mode: NextCommandMode,
): NodeJS.ProcessEnv {
  const { env, nsfwEnabled } = resolveNextCommandEnvironment(rootDir, mode);
  // 生产 start 复用构建产物，不按启动环境重建 Prompt 静态子集。
  if (mode !== "start") {
    generatePromptAssets({ rootDir, nsfwEnabled });
    env[PROMPT_ASSETS_PREPARED_ENV] = "1";
  }
  return env;
}

async function main(): Promise<void> {
  const mode = process.argv[2];
  if (mode !== "build" && mode !== "start" && mode !== "dev") {
    console.error(
      "Usage: run-next-command.ts <build|start|dev> [next args...]",
    );
    process.exitCode = 2;
    return;
  }
  const passthrough = process.argv.slice(3);
  const nextArgs = [mode, ...passthrough] as [string, ...string[]];
  const env = prepareNextCommand(REPO_ROOT, mode);

  process.exitCode =
    mode === "build"
      ? runNextSync(nextArgs, env)
      : await runNextAsync(nextArgs, env);
}

const entryUrl =
  process.argv[1] !== undefined
    ? pathToFileURL(path.resolve(process.argv[1])).href
    : null;
if (entryUrl === import.meta.url) {
  void main().catch((error: unknown) => {
    console.error("[run-next-command]", error);
    process.exitCode = 1;
  });
}
