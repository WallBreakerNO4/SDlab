<!-- Generated: 2026-04-06 | Updated: 2026-09-04 -->

# Agent Guide (sd-style-lab/images-script)

本文件给仓库级 agent 使用；子目录 `AGENTS.md` 只补充局部知识，不重复根规则。

## 概览

- **项目身份（先读）**：本仓库托管一个产品与其内部生产线——产品是面向用户的网站（Next.js 站点，负责展示 runs / grid / 图片）；Python 脚本（`main.py`、`scripts/`，ComfyUI / NovelAI 生图、上传 R2、写入 Supabase）是作者自用的内部工具，不是用户可见功能。介绍或修改本仓库时，主体永远是网站；完整边界见文末「项目身份与受众」。
- 网站数据链路以 Supabase + R2 为准；Web 侧没有本地文件降级读取。
- 术语约定：由上传脚本生成的 `display_*` / `thumb_*` 变体统一称为“展示页缩略图”；run 级 `image.*` 统一称为“封面图”，同级 `images/*` 统一称为“主页缩略图”。三者不是同一套资源，讨论与实现时必须明确区分。
- 脚本侧识别并上传封面图/主页缩略图资产；网页首页通过 `/api/comfyui/runs` 消费 `assets.cover` / `assets.homepage_cards`，run 详情页通过 view bootstrap JSON 消费展示页缩略图。
- Next 16 / React 19 约定：本仓库的动态页面与 route handler 普遍使用 `params: Promise<...>` 形态；客户端页面侧常见 `use(params)`，服务端 route 侧常见 `await context.params`。
- 认证链路走 Supabase SSR：浏览器端 `lib/supabase-browser.ts`，服务端 `lib/supabase-auth.ts`，会话刷新在 `middleware.ts`。
- Web 部署目标是 OpenNext + Cloudflare：本地 `next dev` 会启 Miniflare，部分服务端能力通过 Workers bindings 读取。
- 分层知识文件覆盖主要强边界目录；像 `app/api/comfyui/run/[runDir]/` 这类 leaf route 继承父级规则，不单开 `AGENTS.md`。
- Prompt 法典浏览器（路由 `/[locale]/prompts`）是面向用户的功能：客户端从 `public/data/prompts/*.json` 加载结构化 Prompt，渲染 Tag/Choice/多角色卡片并按目标模型格式化复制；源资产在 `data/prompt-codex/*.yaml`，运行时不直接读源 YAML。
- ComfyUI 生图链路支持 Anima Artist Mixer：`workflow.anima_artist_mixer` 会把 Y 轴 general 标签留在正向 prompt，artists 标签单独写入 `artist_chain`；hash、回放与 strict retry 都把两者视为同一份生图输入。
- Mixer metadata 会额外持久化 `y_common_prompt`；展示页 bootstrap 通过可选 `yPromptParts` 向前端提供 Artist/Common Prompt 拆分，首列分别复制，缺失部分不渲染。
- NovelAI 生图链路（config v2 + `backend=novelai`）独立于 ComfyUI：`novelai_generate.py` 复用 runner 的网格/metadata/重试/协调模块，`novelai_client.py` 封装 SDK 与 Anlas 守卫；守卫决策见 `docs/adr/0001`、`docs/adr/0002`、`docs/adr/0003`。
- 画师提示词收藏（Style Favorites）：登录用户可在详情页收藏 Y 轴画师串、在 `/[locale]/favorites` 查看并跨模型跳转；收藏身份用 `style_key`（`{collection_id}:{item_index}`），跨 run 匹配只比较 style_key，永不比较 prompt 字符串；`y_index` 一律 0-based，仅收藏页拼跳转 URL 时 `#{y_index + 1}`。
- Style Comparison（模型对比收藏）：`/[locale]/favorites` 以收藏画师串为行、已完结评测为列展示同风格结果，`/[locale]/favorites/[styleKey]` 提供单收藏详情；进行中评测在对比页是禁用条目并带「评测中」标记，矩阵列与 slice 只含已完结评测。目录 API 使用 keyset cursor 且每页最多 40 条，slice 每次最多 40 个 style key / 12 个 run，模型目录缓存 5 分钟。
- Model Guide（模型使用指南）：与 `model_key` 绑定的 Markdown 使用经验文章，路由 `/[locale]/guides/[modelKey]`；源资产 `data/model-guides/*.md`（含 `.en.md` 变体），构建期经 `loaders/model-guide-data-builder.ts`（`pnpm guides:build`）编译为 `lib/generated/model-guides.ts`；frontmatter `draft: true` 的草稿不进入公开索引、页面、SEO metadata 与 sitemap。
- Style Blind Test（画风盲测）：路由 `/[locale]/blind-test`，游客与登录用户凭图挑选画风，揭晓前隐藏模型/画师串/prompt 等来源身份信息；结果按四级稳定排名展示并支持收藏、模型对比与评测行跳转；本地进度按身份隔离且只存稳定图片标识，不存私有访问凭证；红线与组件分工见 `lib/blind-test/AGENTS.md`、`components/blind-test/AGENTS.md`。

## 结构

```text
./
├── app/                    # App Router 页面与 API route
│   ├── [locale]/           # 区域化页面入口（layout + 首页 + info + privacy-policy + models + prompts + favorites + guides + blind-test）
│   ├── api/comfyui/        # runs/access/workflow/style-items
│   ├── api/viewer/         # 浏览者偏好 + 画师串收藏 + 模型对比目录/切片
│   ├── api/blind-test/     # 画风盲测 catalog/draw/reveal/resolve
│   ├── api/private-object/ # 使用 media grant 读取私有 R2 对象
│   ├── api/public-object/  # 读取公开 R2 对象
│   ├── api/telemetry/      # web-vitals 上报端点
│   ├── auth/               # Supabase PKCE callback
│   └── models/[runDir]/    # 模型详情页共享组件（由 [locale]/models/[runDir] 消费）
├── components/             # 业务组件 + UI primitives + auth provider
│   ├── comfyui/            # 虚拟网格/图片预览/blurhash/收藏星标与面板
│   ├── favorites/          # 收藏列表、跨模型对比矩阵与单收藏详情 UI
│   ├── home/               # 首页模型卡片/封面图/预览弹窗
│   ├── blind-test/         # 画风盲测 UI（见 components/blind-test/AGENTS.md）
│   ├── prompt/             # Prompt 法典浏览器 UI（见 components/prompt/AGENTS.md）
│   └── ui/                 # shadcn/radix primitives
├── i18n/                   # next-intl 国际化配置（路由/请求/导航）
├── messages/               # 翻译消息 JSON（zh.json / en.json）
├── lib/                    # Supabase/R2/路径安全/共享类型
│   ├── blind-test/         # 画风盲测领域逻辑与服务端数据层（见 lib/blind-test/AGENTS.md）
│   ├── env/                # 环境变量集中读取
│   └── generated/          # 构建期生成模块（model-guides 等）
├── scripts/                # Python 生图、上传、CLI、辅助转换
│   ├── generation/         # 核心 runner + ComfyUI/NovelAI 客户端
│   ├── r2_upload/          # R2 上传 + Supabase 写入
│   ├── cli/                # 交互菜单与入口注册
│   └── other/              # CSV/YAML 资产转换工具
├── tests/                  # pytest + Node node:test（合约与可观测输出）
├── e2e/                    # Playwright 端到端
├── supabase/               # 本地配置与迁移
├── docs/                   # 设计决策记录（ADR）+ agent 协作文档（见 docs/AGENTS.md）
├── DBbackup/               # 本地数据库备份 SQL（git 忽略，见 DBbackup/AGENTS.md）
├── data/                   # 只读输入资产
│   ├── models/             # 模型配置（config.yaml；ComfyUI 另含 api.json + workflow.json）
│   ├── prompts/            # X/Y prompt 资产（YAML + CSV）
│   ├── prompt-codex/       # Prompt 法典源 YAML（所长 NovelAI 个人法典）
│   └── model-guides/       # 模型引导文章 Markdown（含 .en.md 变体）
├── hooks/                  # 共享前端行为
├── loaders/                # 自定义 Webpack loader + 数据构建脚本（见 loaders/AGENTS.md）
├── public/                 # 静态资源（favicon + 生成的 data/prompts 法典 JSON 子集）
├── types/                  # Next 生成类型（只读）
├── middleware.ts           # I18N 路由 + Supabase session refresh
├── CONTEXT.md              # 领域术语表（domain 文档，与 docs/adr/ 配套）
└── main.py                 # Python 顶层入口（委托到 scripts）
```

## 去哪儿看

| 任务                  | 位置                                                                                                 | 备注                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Python 顶层入口       | `main.py`                                                                                            | 菜单/主 runner 的统一入口                                                         |
| 生图主入口            | `scripts/generation/comfyui_part1_generate.py`                                                       | dry-run / retry / 落盘合约                                                        |
| 生图配置加载          | `scripts/generation/runner_config.py`                                                                | `--config` YAML schema + repo-relative 资产校验；也识别封面图/主页缩略图源资产    |
| Prompt 网格/画师链    | `scripts/generation/prompt_grid.py`                                                                  | Y 轴 general/artists 拆分、权重 profile、prompt + artist chain hash               |
| Workflow 参数注入     | `scripts/generation/workflow_patch.py`                                                               | 标准 CLIPTextEncode 与 AnimaArtistPack 两种注入拓扑                               |
| 并发 runner           | `scripts/generation/runner_coordinator.py`                                                           | ThreadPoolExecutor 双池                                                           |
| NovelAI 生图链路      | `scripts/generation/novelai_generate.py`、`novelai_client.py`                                        | `backend=novelai` 直连生图 + Anlas 守卫；决策见 `docs/adr/0001`/`0002`/`0003`      |
| ComfyUI 通信          | `scripts/generation/comfyui_client.py`                                                               | HTTP / WS / 错误码                                                                |
| R2 上传入口           | `scripts/r2_upload/upload_images_to_r2.py`                                                           | 编码、上传、写 Supabase                                                           |
| 上传规划              | `scripts/r2_upload/upload_planner.py`                                                                | 多变体规划 + 并发编码；也处理 run 级静态图片资产上传                              |
| 资产转换脚本          | `scripts/other/convert_*.py`                                                                         | 文件名保留 `json` 后缀，实际输出 YAML 资产                            |
| run 配置示例          | `data/models/example/config.yaml`                                                                    | `image-run-config/v1` 示例                                                        |
| 网站首页              | `app/[locale]/page.tsx`                                                                              | 读取 `/api/comfyui/runs`；消费 `assets.cover` / `assets.homepage_cards`           |
| 模型详情页            | `app/[locale]/models/[runDir]/page.tsx`                                                              | 拉取 view bootstrap JSON + 虚拟网格 + workflow 下载                               |
| 模型指南页            | `app/[locale]/guides/[modelKey]/page.tsx`                                                            | 构建期索引 + Markdown 渲染；draft 草稿不发布；locale 缺失时重定向/404                |
| 指南数据层            | `lib/model-guides.ts`、`lib/model-guides-sitemap.ts`、`lib/generated/model-guides.ts`                | frontmatter 契约校验、`buildGuideIndex()` / `resolveGuideLocale()` / sitemap 条目    |
| 指南源资产            | `data/model-guides/`                                                                                 | 只读 Markdown（含 `.en.md` 变体）；修改后需 `pnpm guides:build` 重建产物             |
| 画风盲测页            | `app/[locale]/blind-test/page.tsx` + `components/blind-test/blind-test-client.tsx`                   | 游客/登录用户凭图选画风；揭晓前隐藏来源身份；本地进度按身份保存与恢复             |
| 画风盲测 API          | `app/api/blind-test/**/route.ts`                                                                     | `catalog` / `draw` / `reveal` / `resolve`；Node runtime、固定短错误、`no-store`        |
| 画风盲测数据层与领域逻辑 | `lib/blind-test/`                                                                                  | 抽样、会话/排名、可见性、本地存储/登录衔接与服务端数据层；见 `lib/blind-test/AGENTS.md` |
| App API 总约定        | `app/api/AGENTS.md`                                                                                  | `app/api/**/route.ts` 共享约束                                                    |
| ComfyUI API           | `app/api/comfyui/**/route.ts`                                                                        | runs 列表 / access 授权 / workflow 下载                                           |
| Auth 回调特例         | `app/auth/AGENTS.md`                                                                                 | PKCE callback 直接交换 session                                                    |
| 站点壳层 / 登录入口   | `app/[locale]/layout.tsx`、`components/site-header.tsx`                                              | ThemeProvider + AuthProvider + NextIntlClientProvider + 登录弹窗入口              |
| 国际化路由配置        | `i18n/routing.ts`                                                                                    | `defineRouting({ locales, defaultLocale, localePrefix })`                         |
| 翻译消息文件          | `messages/zh.json`、`messages/en.json`                                                               | 各 namespace 的翻译 key-value                                                     |
| Cloudflare / OpenNext | `next.config.ts`、`open-next.config.ts`、`cloudflare-env.d.ts`、`wrangler.jsonc`                     | 本地 Miniflare + Workers bindings / vars                                          |
| 服务端 Supabase       | `lib/supabase-auth.ts`                                                                               | `server-only` + cookie session                                                    |
| 浏览器端 Supabase     | `lib/supabase-browser.ts`                                                                            | AuthProvider 使用                                                                 |
| runDir 校验           | `lib/comfyui-types.ts`                                                                               | API 侧 `isValidRunDir()` type guard                                               |
| 路径安全              | `lib/comfyui-path.ts`                                                                                | 共享路径工具与相对路径逃逸防护                                                    |
| R2 URL 构建           | `lib/r2-url.ts`                                                                                      | 公开/私有 URL 与变体白名单                                                        |
| 会话刷新 + I18N       | `middleware.ts`                                                                                      | Edge middleware：next-intl 路由 + Supabase session refresh                        |
| Webpack loader        | `loaders/markdown-source-loader.cjs`                                                                 | 构建时将 `.md` 内联为 JS 字符串；见 `loaders/AGENTS.md`                           |
| SEO metadata 工具     | `lib/metadata-utils.ts`                                                                              | `buildSeoMetadata()`：统一生成 OG/Twitter Card/canonical/hreflang 标签            |
| 模型 SEO 元数据       | `lib/model-metadata.ts`                                                                              | 从 Supabase 查询模型 name/description/cover 用于 og:image，带 1h cache            |
| 站点根 URL            | `lib/site-origin.ts`                                                                                 | `SITE_ORIGIN` 常量，供 sitemap/robots/metadata 共享                               |
| JSON-LD 结构化数据    | `components/json-ld.tsx`                                                                             | `JsonLdWebsite` + `JsonLdBreadcrumbList` 客户端组件                               |
| robots.txt            | `app/robots.ts`                                                                                      | 爬虫规则 + sitemap 引用                                                           |
| sitemap.xml           | `app/sitemap.ts`                                                                                     | 多语言 sitemap + hreflang alternates，动态包含模型详情页与模型指南页                 |
| 错误页                | `app/[locale]/error.tsx`                                                                             | 客户端错误页 + i18n + 重试/回首页                                                 |
| 404 页                | `app/[locale]/not-found.tsx`                                                                         | 客户端 404 页 + i18n + 回首页链接                                                 |
| Prompt 法典浏览器     | `app/[locale]/prompts/page.tsx` + `components/prompt/`                                               | 登录门控 + ModelProvider/ChoiceProvider + 客户端加载 `public/data/prompts/*.json` |
| Prompt 法典浏览器组件 | `components/prompt/AGENTS.md`                                                                        | TOC + 虚拟滚动条目 + Tag/Choice/多角色渲染 + 格式化复制                           |
| Prompt 法典数据产物   | `public/data/prompts/index.json`、`public/data/prompts/files/*.json`                                 | 构建/开发入口按构建期 NSFW 开关由源 YAML `data/prompt-codex/*.yaml` 生成（目录 git 忽略），生产 start 仅复用构建产物；运行时只消费 JSON |
| 浏览者 NSFW 偏好 API  | `app/api/viewer/preferences/nsfw/route.ts`                                                           | GET 读 cookie / PATCH 写 Supabase `user_preferences` + cookie                     |
| Web Vitals 上报       | `app/api/telemetry/web-vitals/route.ts`                                                              | 接收 `console.log` 记录，204 空响应，不落库                                       |
| 画师串收藏页          | `app/[locale]/favorites/page.tsx` + `components/favorites/favorites-page.tsx`                        | 登录门控 + 快照 label + 跨模型跳转 + noindex                                      |
| 单收藏模型对比页      | `app/[locale]/favorites/[styleKey]/page.tsx` + `components/favorites/favorite-comparison-detail.tsx` | 同一 `style_key` 跨已发布模型对比；noindex                                        |
| 收藏 API              | `app/api/viewer/style-favorites/route.ts`、`app/api/viewer/style-favorites/[styleKey]/route.ts`      | GET 列表 / PUT upsert / DELETE；未登录 401                                        |
| 模型对比 API          | `app/api/viewer/style-comparison/**/route.ts`                                                        | 收藏目录/单收藏详情/slice；见 `app/api/viewer/AGENTS.md`                          |
| 模型对比数据层        | `lib/style-comparison.ts`、`lib/style-comparison-server.ts`                                          | 类型/guard、游标与 slice 校验、已发布模型 5min 缓存                               |
| style-items API       | `app/api/comfyui/run/[runDir]/style-items/route.ts`                                                  | 公开返回 `[{ y_index, style_key }]`（0-based），供网格星标与跳转                  |
| 收藏数据层            | `lib/style-favorites.ts`                                                                             | 类型/guard + 薄 fetch/mutate 函数                                                 |
| 网格收藏 hook         | `app/models/[runDir]/use-style-favorites.ts`                                                         | 乐观更新 + 失败回滚 + toast                                                       |
| 历史 run 收藏回填     | `scripts/other/backfill_run_style_items.py`                                                          | 确定性重放 run.json + Y 资产 → `run_style_items`                                  |

## 代码图

| 符号                              | 类型      | 位置                                             | 角色                                                               |
| --------------------------------- | --------- | ------------------------------------------------ | ------------------------------------------------------------------ |
| `main`                            | function  | `main.py`                                        | Python CLI 总入口                                                  |
| `run`                             | function  | `scripts/generation/comfyui_part1_generate.py`   | 生图主流程                                                         |
| `run_retry`                       | function  | `scripts/generation/comfyui_part1_generate.py`   | retry / replay 入口                                                |
| `novelai_worker`                  | function  | `scripts/generation/novelai_client.py`           | NovelAI 单格生成：守卫校验 + V5 电量守卫（等待回充/硬停）+ SDK 调用   |
| `GET`                             | function  | `app/api/comfyui/runs/route.ts`                  | runs 列表 API                                                      |
| `GET`                             | function  | `app/api/comfyui/run/[runDir]/access/route.ts`   | 媒体授权 API                                                       |
| `GET`                             | function  | `app/api/comfyui/run/[runDir]/workflow/route.ts` | workflow 下载 API                                                  |
| `publicObjectUrl`                 | function  | `lib/r2-url.ts`                                  | 公开变体 URL                                                       |
| `privateObjectProxyUrl`           | function  | `lib/r2-url.ts`                                  | 使用媒体 grant 构建私有对象代理 URL                                |
| `isValidRunDir`                   | function  | `lib/comfyui-types.ts`                           | runDir 形态校验                                                    |
| `assertSafeRelativeImagePath`     | function  | `lib/comfyui-path.ts`                            | 相对图片路径校验                                                   |
| `scan_run_assets`                 | function  | `scripts/r2_upload/run_assets.py`                | 发布时现场扫描封面图/主页缩略图，与生图侧规则契约对齐              |
| `buildSeoMetadata`                | function  | `lib/metadata-utils.ts`                          | SEO metadata 构建                                                  |
| `getModelMetadata`                | function  | `lib/model-metadata.ts`                          | 模型 SEO metadata                                                  |
| `JsonLdWebsite`                   | component | `components/json-ld.tsx`                         | WebSite schema                                                     |
| `JsonLdBreadcrumbList`            | component | `components/json-ld.tsx`                         | BreadcrumbList schema                                              |
| `SITE_ORIGIN`                     | const     | `lib/site-origin.ts`                             | 站点根 URL                                                         |
| `formatPrompt`                    | function  | `lib/prompt-formatter.ts`                        | 结构化 Prompt → 目标模型文本（novelai / comfyui + anima 权重模式） |
| `listRunSummaries`                | function  | `lib/run-list.ts`                                | 首页 run 列表查询，`unstable_cache` 5min + tag `run-list`，按 `published_at` 降序并归一化 `status` |
| `requireViewerForPreferenceWrite` | function  | `lib/server-user-preferences.ts`                 | 浏览者偏好写入的前置鉴权                                           |
| `PromptBrowserPage`               | component | `components/prompt/prompt-browser-page.tsx`      | 法典浏览器页面骨架                                                 |
| `patch_workflow`                  | function  | `scripts/generation/workflow_patch.py`           | 注入标准 prompt 或 Anima Artist Mixer 参数                         |
| `fetchStyleFavorites`             | function  | `lib/style-favorites.ts`                         | 收藏列表薄 fetch（另有 upsert/delete 薄函数）                      |
| `useStyleFavorites`               | hook      | `app/models/[runDir]/use-style-favorites.ts`     | 网格收藏态 + 乐观 toggle                                           |
| `GridFavoritesPanel`              | component | `components/comfyui/grid-favorites-panel.tsx`    | 工具栏收藏面板（行号升序 + 跳转）                                  |
| `parseStyleComparisonSliceBody`   | function  | `lib/style-comparison.ts`                        | 对比 slice 请求校验（40 style keys / 12 run dirs）                 |
| `getCachedPublishedRuns`          | function  | `lib/style-comparison-server.ts`                 | 已发布模型目录查询与 5 分钟缓存                                    |
| `buildPrivateObjectCacheUrl`      | function  | `lib/style-comparison.ts`                        | 私有对象边缘 cache URL 去除 grant、保留 key                        |
| `buildGuideIndex`                 | function  | `lib/model-guides.ts`                            | 由构建产物构建 `modelKey → locale → guide` 索引                  |
| `buildGuideSitemapEntries`        | function  | `lib/model-guides-sitemap.ts`                    | 仅为实际存在的指南语言生成 sitemap 条目与 hreflang               |
| `BlindTestClient`                 | component | `components/blind-test/blind-test-client.tsx`    | 画风盲测页面编排与客户端状态机                                     |
| `drawNextBlindGroup`              | function  | `lib/blind-test/sampler.ts`                      | 按题材轮换/模型均衡/复选/跨模型约束抽取 4 张候选组                 |
| `aggregateBlindResults`           | function  | `lib/blind-test/session.ts`                      | 偏好汇总四级稳定排名与同风格跨模型关联                             |
| `resolveBlindVisibility`          | function  | `lib/blind-test/visibility.ts`                   | 游客 / 登录 SFW / NSFW 可见性与本局收窄解析                        |
| `getBlindCatalog`                 | function  | `lib/blind-test/server-data.ts`                  | 盲测目录数据层（同模块含抽样/替换/揭晓/解析服务端逻辑）            |

## 约定（项目特有）

- 语言边界：Node/Next 不直接调用 Python；网站只消费 Supabase + R2，不读取 Python 内部实现。
- Python：I/O 统一 `pathlib.Path`；生图产物固定为 `run.json` + `metadata.jsonl` + `images/`；写盘后保持 flush/fsync 语义。
- Python 运行资产：`scripts/generation/runner_config.py` 会把 run 目录下的 `image.*` 识别为封面图、`images/*` 识别为主页缩略图源资产并写进生图快照；上传链路不再消费该快照，而是在发布时按同一识别规则现场扫描 `run.json` `config_path` 指向的资产目录（多个 `image.*` 报错），把扫描结果写入 R2 + Supabase 快照。
- Anima Artist Mixer：`workflow.anima_artist_mixer: true` 仅允许 `backend=comfyui` 且 `model.family=anima`；workflow 必须是 KSampler 的 model/positive 同时连到启用的 `AnimaArtistCrossAttn`，再由 `AnimaArtistPack` 接收 `base_prompt` 与 `artist_chain`。
- NovelAI 链路：`backend=novelai` 不消费 workflow/api.json；Anlas 守卫只做免费资格参数校验（面积 ≤ 1024×1024、步数 ≤ 28、单张）与 V5 电量守卫，绝不依据 Anlas 余额推断计费（ADR 0002）；V5 电量低于阈值默认暂停生成、轮询等待回充后自动继续（默认等待上限 24h，超时回退真中止），`--battery-hard-stop` 显式启用旧真中止模式；硬停时未提交格子保持 incomplete，用 `--retry-incomplete` 恢复（ADR 0003）。
- 重发已发布 run 默认自动取代网站当前快照；仅当新快照已产出格数少于网站当前快照（快照回退）时拒绝并要求 `-F/--force-publish`（仍限单个 `--run-dir`）。内容无变化的重复发布幂等跳过；强制发布仍复用内容寻址资源，并在 Supabase 写入完成后最后覆盖 `view/current.json`。
- 发布时按快照内容自动判定评测状态：计划单元格全部有图 → `complete`，否则 `in_progress`；`--complete` 人工收口，已完结状态不回退（含历史快照缺状态字段按已完结处理）。状态与 `generated_cells` 写入 `view/current.json` 与 `run_list_items`；首页按 `published_at` 降序并为进行中评测显示「评测中」徽章。
- API：`app/api/**/route.ts` 保持 `runtime = "nodejs"`；错误响应返回固定短文案，不透出绝对路径、stack、凭证。
- Supabase：ComfyUI API 统一用 `createSupabaseAuthClient()`；浏览器端认证统一用 `createSupabaseBrowserClient()`；`app/auth/callback/route.ts` 为 PKCE 交换 session 的例外。
- Middleware 例外：`middleware.ts` 不能 import `lib/supabase-auth.ts`，因为后者依赖 `server-only` + `next/headers`。
- Cloudflare：本地 `next dev` 通过 `initOpenNextCloudflareForDev()` 提供 Miniflare 绑定；服务端访问 R2 bucket 走 `getCloudflareContext()`。
- 路径与 URL：API 入口的 `runDir` 先用 `lib/comfyui-types.ts:isValidRunDir()` 判形态；共享路径处理再走 `lib/comfyui-path.ts`；R2 URL 统一走 `lib/r2-url.ts`。
- 前端：大网格必须虚拟化；图片优先消费 R2 display/thumb 变体并配合 blurhash 占位，这套变体统一称为“展示页缩略图”。
- 前端首页：`/api/comfyui/runs` 输出封面图/主页缩略图字段；不要把 run 详情页的展示页缩略图直接挪作首页卡片素材。
- 模型对比：收藏目录分页上限固定为 40；slice 请求最多 40 个 `style_key`、12 个 `run_dir`；`run_style_items.y_index` 与所有前端 placement 均保持 0-based；进行中评测不进入矩阵列与 slice 请求，只能在对比页以禁用条目呈现，缺失状态字段的历史数据按已完结处理。
- 详情页评测状态：`view/current.json` 的可选 `status` 决定进行中横幅；进行中评测里「行已就绪但无图」的单元格显示「待生成」，已完结评测维持「缺失」。
- 模型对比缓存：`getCachedPublishedRuns()` 通过 `unstable_cache` 缓存已发布模型目录 5 分钟；私有对象 route 必须先验证 grant 和 key 范围，再查询去 grant 的共享边缘 cache，cache URL 必须保留对象 `key`。
- Prompt 法典浏览器：运行时只消费 `public/data/prompts/*.json` 构建产物；源 YAML `data/prompt-codex/*.yaml` 是只读输入资产，不要在 Web 侧直接读取。目标模型/权重模式/Choice 选择的状态边界分别在 `lib/prompt-model-context.tsx` 与 `lib/prompt-choice-context.tsx`，格式化文本统一走 `lib/prompt-formatter.ts:formatPrompt()`。
- SEO：所有页面 `generateMetadata` 统一使用 `lib/metadata-utils.ts:buildSeoMetadata()` 构建 OG/Twitter Card/canonical/hreflang 标签，不要手写重复模板。模型详情页的 `og:image` 通过 `lib/model-metadata.ts:getModelMetadata()` 从 Supabase 查询封面图 URL。JSON-LD 结构化数据使用 `components/json-ld.tsx` 的客户端组件注入，不消耗 Worker CPU。
- E2E 已登录态：global setup 用 `SUPABASE_SERVICE_ROLE_KEY` 经 admin generate_link + 手工截 fragment token + `@supabase/ssr` cookie 编码生成 storageState；缺 Supabase 环境变量时已登录用例自动 skip（详见 `e2e/AGENTS.md`）。
- E2E baseURL 固定 `http://localhost`（R2 CORS 只放行 `http://localhost:3000` 与生产域名）；start 模式 e2e 必须用默认 3000 端口。
- 工具链：Python 用 `uv` + `pytest`（>=3.13）；Web 用 `pnpm` + Next 16 + React 19；E2E 用 Playwright。
- Supabase CLI：本仓库统一使用 `pnpm dlx supabase ...` 运行 Supabase 命令。
- CI：仓库没有 `.github/workflows/`；变更后的验证依赖本地 `uv` / `pnpm` 命令串联完成。
- 协作文档与 git commit message 默认使用中文；涉及环境变量示例时优先更新 `.env.example`，不要直接读取/修改真实 `.env`。

## 分支与合并策略

- 分支模型：`dev` 为日常开发分支，`main` 为稳定发布分支。所有功能与修复先合入 `dev`，再由 `dev` 合并到 `main`。
- **合并时机由用户决定**：agent 不得在开发完成后自行触发 `dev` → `main` 合并。是否合并、何时合并、本次合并涵盖哪些内容，一律由用户明确指示后才能执行。合并时需清晰地描述这个开发分支做了什么，而不是简单地用一个“将 dev 合并到 main 中”敷衍了事。
- `dev` → `main` 合并必须使用 `--no-ff` 选项，以保留一条明确的合并提交记录，便于追溯每一次发布窗口的内容与时间：
  ```bash
  git checkout main
  git merge --no-ff dev -m "merge: 合并 dev 到 main（<本次发布主题简述>）"
  ```
- 合并完成后，必须把该 `--no-ff` 合并提交同步回 `dev` 分支，使 `dev` 与 `main` 在合并点之后保持一致，避免后续再次合并时产生重复或冲突：
  ```bash
  git checkout dev
  git merge --ff-only main
  # 若 main 上除合并提交外无其他直推提交，等价于：git merge --ff-only main
  ```
- 禁止对 `main` 直接推送非合并提交；`main` 上的所有内容都应来自 `dev` 的 `--no-ff` 合并。
- 禁止用 fast-forward 合并 `dev` 到 `main`，否则会丢失合并节点，无法回溯发布边界。
- 禁止 agent 未经用户指示自行执行 `dev` → `main` 合并或同步回 `dev` 的操作；上述流程仅作为用户发起合并时的执行规范。

## 反模式

- 不改/不提交：真实环境文件（如 `.env` / `.env.local` / 其他私密配置）、`.venv/`、`node_modules/`、`.next/`、`.open-next/`、`outputs/`、遗留的 `comfyui_api_outputs/`。
- 不要把运行输出写进 `data/`；`data/` 只放可复现输入资产。
- 不要手改 `types/routes.d.ts`、`types/validator.ts` 等 Next 生成文件。
- 不要在页面/组件/route 中绕过 `lib/comfyui-path.ts` 或 `lib/r2-url.ts` 直接拼路径。
- 不要把 ComfyUI 整段响应、R2 key 细节、Supabase 凭证写进错误消息或日志。
- 修 bug 不要顺手大重构；测试失败不要删测或放宽断言来过。
- 未经用户明确要求，不修改 `package.json` / `pyproject.toml` 增加依赖。
- 不要把 `outputs/`、遗留的 `comfyui_api_outputs/`、`.next/`、`.open-next/`、`dist/`、`build/`、`.pytest_cache/`、`.ruff_cache/`、`.wrangler/`、`supabase/.temp/` 之类生成/缓存目录当源码或层级打分依据。

## 常用命令

```bash
# Python
uv sync
uv sync --no-dev
uv run python main.py --help
uv run python main.py --config data/models/example/config.yaml
uv run python main.py --config data/models/example/config.yaml --dry-run
uv run python main.py --config data/models/Anima-base-1.0-Artist-Mixer/config.yaml --dry-run
uv run python main.py --config data/models/nai-diffusion-5-full/config.yaml --dry-run
uv run pytest -q
uv run pytest -q tests/test_prompt_grid.py
# NovelAI 定向回归
uv run pytest -q tests/test_novelai_generate.py tests/test_novelai_anlas_guard.py tests/test_novelai_retry.py

# R2 上传
uv run python -m scripts.r2_upload.upload_images_to_r2 --help
uv run python -m scripts.r2_upload.upload_images_to_r2 --dry-run --run-dir outputs/run-xxx
uv run python -m scripts.r2_upload.upload_images_to_r2 --local --run-dir outputs/run-xxx

# Web
pnpm dev
pnpm build
pnpm start
pnpm lint
pnpm test

# 模型指南构建产物（predev / prebuild 会自动执行）
pnpm guides:build

# E2E / Supabase
pnpm test:e2e
E2E_SERVER=start pnpm test:e2e -- -g "task 13"
pnpm dlx supabase start
pnpm dlx supabase db reset      # 本地重放全部迁移 + 种子
pnpm dlx supabase migration new <name>
# 迁移纪律：新迁移必须先在本地 `db reset` 验证通过，再推远端
pnpm dlx supabase db push
```

## 分层文档

- `app/AGENTS.md`、`app/api/AGENTS.md`、`app/api/comfyui/AGENTS.md`、`app/api/viewer/AGENTS.md`、`app/auth/AGENTS.md`、`app/[locale]/AGENTS.md`、`app/models/[runDir]/AGENTS.md`：页面/API/Auth/I18N 的分层规则与 PKCE 特例。
- `components/AGENTS.md`、`components/ui/AGENTS.md`、`components/comfyui/AGENTS.md`、`components/favorites/AGENTS.md`、`components/home/AGENTS.md`、`components/prompt/AGENTS.md`、`components/blind-test/AGENTS.md`：业务组件、UI primitives、虚拟网格/图片渲染、收藏对比、Prompt 法典浏览器与画风盲测 UI 约定。
- `i18n/AGENTS.md`、`messages/AGENTS.md`：国际化路由配置与翻译消息约定。
- `lib/AGENTS.md`、`lib/env/AGENTS.md`、`lib/blind-test/AGENTS.md`：Supabase/R2/路径安全/共享类型边界、环境变量读取与画风盲测领域/数据层红线。
- `scripts/AGENTS.md`、`scripts/generation/AGENTS.md`、`scripts/r2_upload/AGENTS.md`、`scripts/cli/AGENTS.md`、`scripts/other/AGENTS.md`：Python 内部工具代码域与子系统边界。
- `tests/AGENTS.md`、`e2e/AGENTS.md`、`supabase/AGENTS.md`、`data/AGENTS.md`、`hooks/AGENTS.md`、`types/AGENTS.md`、`public/AGENTS.md`：测试、迁移、资产、hooks、生成类型、静态资源的局部规则。
- `docs/AGENTS.md`、`DBbackup/AGENTS.md`：设计决策记录（`docs/adr/`）与 agent 协作文档（`docs/agents/`）的维护约定，领域术语表在根目录 `CONTEXT.md`；本地数据库备份说明（git 忽略）。

## Agent skills

### Issue tracker

Issue 与 spec 统一追踪在本仓库的 GitHub Issues，操作走 `gh` CLI。详见 `docs/agents/issue-tracker.md`。

### Triage labels

五个标准分诊角色使用中文标签：`待分诊` / `待补充信息` / `可交Agent处理` / `需人工处理` / `不予修复`。详见 `docs/agents/triage-labels.md`。

### Domain docs

single-context 布局：根目录 `CONTEXT.md` + `docs/adr/`。详见 `docs/agents/domain.md`。

<!-- MANUAL: 以下为手工维护内容，deepinit 重生成时原样保留 -->

## 任务边界（agent 必读）

你是一个 coding agent，你的上下文有限，因此你只需要专注于用户分配给你的任务，或者按照 skill 的方法分配给你的那一项任务。不要做超出这项任务的事。

## 项目身份与受众（agent 必读）

本仓库同时托管**一个产品**与其**内部生产线**：

| 区域 | 身份 | 受众 | agent 行为准则 |
| --- | --- | --- | --- |
| 网站（`app/`、`components/`、`lib/`、`i18n/`、`messages/`、`public/` 等） | 产品主体 | 最终用户 | 一切关于产品 / 功能 / 展示的表述以网站为准；改动面向用户体验 |
| 生图流水线（`main.py`、`scripts/`） | 内部工具 | 仅作者本人 | 不描述为用户可见功能；不为其设计 UI、用户体系、i18n、SEO 等产品能力 |
| 契约区（`supabase/`、`data/` 分账、`docs/`、`CONTEXT.md`） | 两侧共用 | — | 变更按接口变更处理，两侧一起过；`data/` 产权分账见 `data/AGENTS.md` |

**硬规则**：介绍本仓库或为网站做改动时，主体永远是网站；生图脚本只作为内容的来源提及，不得当作产品的一部分。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
