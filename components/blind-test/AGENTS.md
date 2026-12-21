<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-12-22 | Updated: 2026-12-22 -->

# components/blind-test/ — 画风盲测客户端 UI

## 概览

- 本目录实现 `/[locale]/blind-test` 的客户端体验：开始页与选项、挑图舞台与沉浸壳层、全屏查看器、匿名摘要、结果揭晓以及收藏/对比/游客登录衔接。
- 全部数据经 `/api/blind-test/**` 获取，翻译来自 `blindTest` namespace，导航统一使用 `@/i18n/navigation`。

## 组件树与状态分工

| 组件 | 职责 |
| --- | --- |
| `blind-test-client.tsx` | 页面总编排（`BlindTestClient`）：`start` / `picking` / `summary` / `results` 阶段、目录加载、会话流程与下一组预加载、单槽替换队列、本地保存/恢复、登录与待执行收藏衔接、结果收藏状态接线 |
| `blind-test-start.tsx` | 开始页：目录 loading/ready/error、开始按钮与分享/复制入口；通过插槽承载恢复提示、单模型选项与本局范围开关 |
| `blind-test-model-selector.tsx` | 可折叠单模型选择器与键盘导航，按目录模型发起 `model` 模式 |
| `blind-test-session-scope.tsx` | 本局「不含 NSFW」开关，仅在登录 + 全局已开 NSFW + 构建期启用 NSFW 时展示 |
| `blind-test-stage.tsx` | 沉浸挑图舞台：候选卡片、blurhash 占位、加载/失败/重试、键盘焦点与选择、上一组回滚/编辑、提交/都不喜欢/跳过、替换槽位与网络错误恢复；挑图与耗尽态用 `data-blind-test-immersive="true"` 触发壳层隐藏 |
| `blind-test-viewer.tsx` | 全屏挑图查看器：复用共享 `FullscreenImageViewer`，固定禁用信息面板与轴向切换，只展示匿名候选图与选择操作 |
| `blind-test-summary.tsx` | 匿名摘要：仅展示看过的图片数、选中组合数、反复选中组合数等匿名统计；阶段邀请/手动/耗尽原因，不解除身份隐藏 |
| `blind-test-results.tsx` | 结果揭晓：前 3 名 + 其余折叠、同风格跨模型关联跳转与高亮、选中图/样图拆分展示与不可用占位 |
| `blind-test-result-actions.tsx` | 结果卡片收藏/对比动作：未登录先走登录衔接；对比跳 `/favorites/{styleKey}`，行跳转走 `y_index + 1` |
| `blind-test-storage-login-dialog.tsx` | 本地存储不可用时的登录引导与画师串复制弹窗 |
| `use-blind-test-favorites.ts` | 基于 `style_key` 的收藏状态 hook：GET 初始化、乐观 mutation + 回滚、收藏并对比后的路由跳转 |

## 红线与约定

- 揭晓前（挑图舞台、全屏查看器、匿名摘要）只消费匿名候选字段，严禁渲染模型名、`run_dir`、画师串、prompt 或题材来源文案；`BlindTestViewer` 必须保持 `allowInfoPanel: false` 与 `canSwitchAxis: false`，不得向共享查看器传入或渲染来源元数据。
- 沉浸式壳层隐藏由挑图/耗尽舞台根节点上的 `data-blind-test-immersive="true"` + `app/globals.css` 的 `body:has(...)` 规则完成；不要在开始页、摘要页或结果页添加该标记。
- 结果页跳转只通过 `lib/blind-test/result-actions.ts` 构建：对比页按 `encodeURIComponent(style_key)` 编码，模型详情行 URL 使用 `#${y_index + 1}`；内部 `y_index` 保持 0-based，收藏身份只比较 `style_key`。
- 游客与登录用户本地存储严格按身份隔离：游客揭晓结果切到登录身份后通过 `guest-handoff` 交接恢复，待执行收藏意图 15 分钟内有效；存储不可用时不写本地、保持当前会话可用并打开 `BlindTestStorageLoginDialog`，不要静默失败或伪造持久化。
- 图片加载失败与候选耗尽遵循 `lib/blind-test/resilience.ts` 的有界重试/替换槽位规则；组内图片全部可展示前禁止提交，预加载与替换槽位回调都要把坏图 key 累积进排除集合并复用统一 helper。
- 登录态与 NSFW 偏好只消费 `AuthProvider` / `UserPreferencesProvider`；收藏读写走既有 `lib/style-favorites.ts` 合约，不在客户端创建 Supabase client，也不要绕过既有收藏 API。
- 用户文案统一放 `messages/zh.json` / `messages/en.json` 的 `blindTest` namespace；导航用 `@/i18n/navigation` 的 `Link` / `useRouter`。
