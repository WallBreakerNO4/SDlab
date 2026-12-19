# SDlab

面向 AI 图像生成模型的**画风对比展示站点**：以 X / Y prompt 网格批量整理各模型在不同画师风格与参数下的产出，发布到线上供浏览、比较与收藏。

线上站点：<https://sdlab.wall-breaker-no4.xyz>

> 除网站外，本仓库还托管作者自用的**生图流水线**。它负责批量生图并发布内容，属于内部工具，不是产品的一部分。

## 网站功能

- **模型网格**：按 run 浏览完整的 X/Y prompt 生成结果，支持虚拟滚动、大图预览与工作流下载
- **画师串收藏**：收藏感兴趣的 Y 轴画师串，并跨模型对比同一风格（`/favorites`）
- **Prompt 法典**：结构化提示词浏览器，按目标模型与权重模式格式化后复制（`/prompts`）
- **模型指南**：与模型绑定的使用经验文章（`/guides`）
- 中／英双语、亮／暗主题、NSFW 偏好开关

## 目录导览

| 路径 | 说明 |
| --- | --- |
| `app/`、`components/`、`lib/`、`i18n/`、`messages/` | 网站：页面、组件、数据层与国际化 |
| `main.py`、`scripts/`、`pyproject.toml` | 生图流水线：生成、上传与 CLI（内部工具，非用户面） |
| `supabase/` | 数据库迁移与本地配置（两侧共享的数据契约） |
| `data/` | 输入资产：生图配置、prompt 资产与网站内容源 |
| `docs/` | 设计决策（ADR）与协作文档 |
| `e2e/`、`tests/` | 端到端与单元测试 |

## 技术栈

- **网站**：Next.js 16（App Router）/ React 19 / Tailwind CSS 4 / next-intl；部署于 Cloudflare（OpenNext），数据来自 Supabase 与 Cloudflare R2
- **流水线**：Python 3.13+ / uv；对接 ComfyUI 与 NovelAI

## 本地运行

```bash
pnpm install
pnpm dev                        # 网站开发服务器

uv sync
uv run python main.py --help    # 生图流水线 CLI
```

环境变量见 `.env.example`；测试：`pnpm test`、`pnpm test:e2e`、`uv run pytest -q`。

## 构建期 NSFW 开关

默认行为不变；设置 `NEXT_PUBLIC_NSFW_ENABLED=false` 后重新构建即可关闭。`pnpm dev` / `pnpm build`、`pnpm dlx opennextjs-cloudflare build` 以及直接 `next build` / `next dev` 会按开关从 `data/prompt-codex/*.yaml` 一次性生成 `public/data/prompts` 静态子集：该目录在 Git 中忽略，每次生成会清理陈旧文件且不修改源 YAML；OpenNext 在项目构建后复制该子集。`pnpm start` 与直接 `next start` 仅复用构建产物，不会按启动环境重建或扩大静态子集。入口使用官方 `@next/env` 按与 Next.js 相同的规则读取 `.env`、`.env.local`、`.env.development` / `.env.production`（shell 环境变量优先）。

- 全站仅展示 `normal` / `advance`，偏好开关隐藏，用户已有 NSFW 偏好保留但不会被写入或清理。
- 私有对象代理拒绝旧 `auth_nsfw` grant、NSFW bootstrap/行清单及缺少证明的私有图片；仅对 `auth_sfw` 行清单中明确标记为 `advance` 的图片签发确定性分类证明（绑定 run、release 与同一来源对象的标准变体，无独立过期；访问权限始终由有效 grant 决定），新打开的详情页与对比页仍可显示历史 `advance` 图片。
- Prompt 法典的 `nsfw.json` 与 `index.json` 中 NSFW 项不会进入生成的 `public/data/prompts` 子集及最终 Next/OpenNext 静态资产。该开关在构建期固定，切换后重新运行构建或开发命令（或移除该变量后重新构建）即可恢复。
