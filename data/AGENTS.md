<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-04-06 | Updated: 2026-09-04 -->

# data/ — 输入资产（只读）

## 概览

- 这里存放可复现的输入资产：模型配置（YAML + API/Workflow JSON + 图片）、prompt YAML/CSV、以及静态页面 Markdown。默认都当"版本化资产"看待，不要在实现任务时随手改。

## 结构与用途

- `data/models/` 下各模型目录（如 `example/`、`Anima-base-1.0-Artist-Mixer/`、`nai-diffusion-4-5-full/`）
  - `config.yaml`：`runner_config.py` 读取的 run 配置；`image-run-config/v1` 默认 ComfyUI，`v2` 通过 `backend` 支持 ComfyUI/NovelAI
  - `api.json`：ComfyUI API JSON，供生图脚本直接读取
  - `workflow.json`：ComfyUI 工作流导出文件，用于保留可视化工作流版本
  - `image.*`：封面图源文件
  - `images/*`：主页缩略图源资产；与展示页 `display_*` / `thumb_*` 变体不是同一类资源
  - `Anima-base-1.0-Artist-Mixer/config.yaml`：启用 `workflow.anima_artist_mixer`，把 general prompt 与 artists chain 分别注入 `AnimaArtistPack`
  - `nai-diffusion-4-5-*` / `nai-diffusion-5-*`：NovelAI 后端模型目录；无 `api.json` / `workflow.json`（直连 API 生图），`nai-diffusion-5-*` 目前仅含 `config.yaml`，V5 描述写明电池政策与 Anlas 守卫

- `data/prompts/X/common_prompts.*`
  - X 轴结构化 prompt 资产（YAML + CSV）；主链路直接消费 YAML

- `data/prompts/Y/300_NAI_Styles_Table*`
  - Y 轴 prompt 资产（YAML + CSV）；由 CSV 转换并经 Danbooru 标注而来，主链路直接消费 YAML
  - YAML 使用 `prompt-y-table/v3`，每个 `tags[]` 都有 `type: general | artists`

- `data/info-page.md` / `data/info-page.en.md`
  - 静态页面 Markdown 源文件，由 `app/[locale]/info/page.tsx` 根据 locale 选择渲染
- `data/privacy-policy-page.md` / `data/privacy-policy-page.en.md`
  - 静态页面 Markdown 源文件，由 `app/[locale]/privacy-policy/page.tsx` 根据 locale 选择渲染
- `data/prompt-codex/`
  - Prompt 法典源 YAML（所长 NovelAI 个人法典 2026.5.20 版），文件体量巨大（数十 MB）；属于「源材料」而非主链路直接消费资产。
  - 运行时（`components/prompt/`）只消费由其派生的 `public/data/prompts/*.json` 静态子集（构建期按 NSFW 开关生成、目录 git 忽略），不直接读取本目录 YAML。
- `data/model-guides/`
  - 模型使用指南源 Markdown（`*.md` + `*.en.md` 变体），frontmatter 含 `model_key` / `locale` / `title` / 可选 `draft`。
  - 构建期由 `loaders/model-guide-data-builder.ts`（`pnpm guides:build`）编译为 `lib/generated/model-guides.ts`；`draft: true` 的草稿不进入公开指南索引。

## 约定

- `data/models/*/config.yaml`、`data/prompts/**/*.yaml` 都是主链路直接消费的资产；改 schema 前先检查 `runner_config.py`、`prompt_grid.py` 和测试契约。
- `workflow.anima_artist_mixer: true` 仅适用于 `backend=comfyui` + `model.family=anima`；目标 `api.json` 必须包含符合 runner 校验的 `AnimaArtistCrossAttn` / `AnimaArtistPack` 引用链。
- NovelAI 模型目录（`backend=novelai`）无需 workflow/api.json；`model.key` 必须落在 `scripts/generation/novelai_client.py` 的模型白名单内，V5 机型自动触发生成前电量预检。
- `data/prompt-codex/*.yaml` 是 Prompt 法典浏览器的源资产，但 Web 侧运行时不直接读取；改 schema 需要同步更新 `lib/prompt-types.ts` 与 `loaders/prompt-data-builder.ts` 的生成契约（构建/开发入口会按开关重新生成 `public/data/prompts/*.json`）。
- CSV 更像"源材料"，YAML 更像"已编译资产"；默认优先更新转换脚本，再决定是否重生成 YAML。

## 反模式

- 不要把运行输出（`run.json`/`metadata.jsonl`/图片）写进 `data/`；默认输出根目录是 `outputs/`，也可通过 `--run-dir` 指定
- 不要把模型配置目录当临时草稿；它们属于可执行配置，不是随手记事本

<!-- MANUAL: 以下为手工维护内容，deepinit 重生成时原样保留 -->

## 产权分账（产品 / 生产线）

`data/` 是两侧资产的相邻存放区；没有任何文件被两侧同时读取，产权按子目录一分为二：

| 路径 | 归属 | 消费者 |
| --- | --- | --- |
| `models/` | 生图流水线 | 仅 Python 生图链路 |
| `prompts/` | 生图流水线 | 仅 Python 生图链路（X/Y prompt 资产） |
| `prompt-codex/` | 网站 | 仅 Web 构建（→ `public/data/prompts/*.json` 按开关生成，git 忽略） |
| `model-guides/` | 网站 | 仅 Web 构建（→ `lib/generated/model-guides.ts`） |
| `info-page*.md`、`privacy-policy-page*.md` | 网站 | 仅 Web 页面渲染 |

新增资产时先声明归属：生图输入进流水线侧，网站内容进网站侧。
