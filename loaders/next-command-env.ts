import { loadEnvConfig } from "@next/env";

import { parseNsfwEnabledValue } from "../lib/env/public";

export type NextCommandMode = "build" | "start" | "dev";

export type NextCommandEnvironment = {
  env: NodeJS.ProcessEnv;
  nsfwEnabled: boolean;
};

/**
 * 使用与 Next.js 子进程相同的 @next/env 规则加载 .env*，
 * 再把规范化后的开关显式传入子进程，避免父进程只看 shell 变量。
 */
export function resolveNextCommandEnvironment(
  rootDir: string,
  mode: NextCommandMode,
): NextCommandEnvironment {
  const { combinedEnv } = loadEnvConfig(
    rootDir,
    mode === "dev",
    console,
    true,
  );
  const nsfwEnabled = parseNsfwEnabledValue(
    combinedEnv.NEXT_PUBLIC_NSFW_ENABLED,
  );
  const env = { ...combinedEnv } as NodeJS.ProcessEnv;
  // 这是 @next/env 给当前进程的已处理标记；传给 Next 子进程会让它跳过自己的 .env 加载。
  delete env.__NEXT_PROCESSED_ENV;
  env.NEXT_PUBLIC_NSFW_ENABLED = nsfwEnabled ? "true" : "false";
  return { env, nsfwEnabled };
}
