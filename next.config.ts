import path from "node:path";
import { fileURLToPath } from "node:url";

import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
} from "next/constants";
import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

import { parseNsfwEnabledValue } from "./lib/env/public";
import {
  generatePromptAssets,
  PROMPT_ASSETS_PREPARED_ENV,
} from "./loaders/prompt-data-builder";

// 仅在 next dev 时启动 Miniflare，提供 R2/KV 等 Cloudflare binding
// build 阶段跳过，避免触发 Wrangler remote proxy（401）
// NODE_ENV 由 next dev / next build 自动设置，比 argv 解析可靠
if (process.env.NODE_ENV === "development") {
  initOpenNextCloudflareForDev();
}

const repoRoot = path.dirname(fileURLToPath(import.meta.url));
const markdownLoaderPath = path.join(
  repoRoot,
  "loaders",
  "markdown-source-loader.cjs",
);
const markdownPattern =
  /(^|[\\/])data[\\/](?:.*-page(?:\.en)?|model-guides[\\/].+)\.md$/i;
const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

export function shouldPreparePromptAssetsForPhase(phase: string): boolean {
  return phase === PHASE_PRODUCTION_BUILD || phase === PHASE_DEVELOPMENT_SERVER;
}

export type NextConfigFactoryOptions = {
  rootDir?: string;
  env?: NodeJS.ProcessEnv;
};

export function createNextConfig(
  phase: string,
  options: NextConfigFactoryOptions = {},
): NextConfig {
  const rootDir = options.rootDir ?? repoRoot;
  const env = options.env ?? process.env;
  const nsfwEnabled = parseNsfwEnabledValue(env.NEXT_PUBLIC_NSFW_ENABLED);
  // 直接执行 next build/dev 时生成与开关一致的静态子集；
  // 生产 start（phase-production-server）沿用构建产物，不按启动环境重建；
  // 经 pnpm 入口执行时子进程已带着准备好的标记跳过重复生成。
  if (
    shouldPreparePromptAssetsForPhase(phase) &&
    env[PROMPT_ASSETS_PREPARED_ENV] !== "1"
  ) {
    generatePromptAssets({ rootDir, nsfwEnabled });
  }

  const nextConfig: NextConfig = {
    // 显式关闭浏览器端 source map，避免源码泄露与扫描流量
    productionBrowserSourceMaps: false,
    env: {
      NEXT_PUBLIC_R2_PUBLIC_BASE_URL: env.R2_PUBLIC_BASE_URL,
      NEXT_PUBLIC_NSFW_ENABLED: nsfwEnabled ? "true" : "false",
    },
    images: {
      remotePatterns: [
        {
          protocol: "https",
          hostname: "images.unsplash.com",
        },
      ],
    },
    webpack(config) {
      config.module.rules.push({
        test: markdownPattern,
        use: [markdownLoaderPath],
      });

      return config;
    },
    turbopack: {
      rules: {
        "*.md": {
          condition: {
            path: markdownPattern,
          },
          loaders: [markdownLoaderPath],
          as: "*.js",
        },
      },
    },
  };

  return withNextIntl(nextConfig);
}

export default function nextConfig(phase: string): NextConfig {
  return createNextConfig(phase);
}
