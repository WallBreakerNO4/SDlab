<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-12-22 | Updated: 2026-12-22 -->

# lib/blind-test/ — 画风盲测领域逻辑与服务端数据层

## 概览

- 本目录承载画风盲测的共享合约与纯逻辑（可见性、抽样、会话/排名、本地存储、游客登录衔接）以及 `server-only` 数据层（目录、抽题、揭晓、图片解析）。
- 盲测只读取既有的已完结评测数据与媒体授权链路，不修改生图流水线、既有收藏模型/对比合约与媒体授权边界。

## 模块索引

| 模块 | 职责 |
| --- | --- |
| `types.ts` | 盲测共享类型与 guard：`StableImageId`、匿名候选/揭晓/解析响应、`serializeStableImageId()` / `parseStableImageId()`、单槽替换校验；任何来源识别字段或未知字段都视为泄漏 |
| `visibility.ts` | `resolveBlindVisibility()`：游客固定 `public`、登录按全局 NSFW 偏好与本局收窄得到 `auth_sfw` / `auth_nsfw`；题材/变体过滤与已完结评测资格判断 |
| `sampler.ts` | 4 槽候选组抽样：题材料轮流换、模型出现次数均衡、复选（recheck）与跨模型探索槽位、单槽替换与可抽目录模型 |
| `session.ts` | 单局提交流程、阶段邀请里程碑、回滚、匿名摘要、偏好汇总与四级稳定排名、同风格跨模型关联 |
| `storage.ts` | 按身份隔离的本地持久化、TTL、读取校验/清洗与私有凭证黑名单；游客/登录存储键与快照 |
| `guest-handoff.ts` | 游客结果交接与待执行收藏意图：登录后恢复结果、执行收藏/对比跳转、过期与存储不可用降级 |
| `draw-request.ts` | 客户端抽题请求构造与 `parseBlindDrawRequest()` 服务端校验 |
| `resilience.ts` | 图片失败重试、候选槽位状态、下一组预加载请求与替换槽位请求构造 |
| `reveal-media.ts` | 共享单元格查找键 `cellKeyOf()`、揭晓样图补足/拆分、bootstrap `yPromptParts` 提取 |
| `result-actions.ts` | 结果页收藏/对比链接与 `y_index` 行跳转、收藏 label 回退与状态工具 |
| `server-data.ts` | `server-only`：`getBlindCatalog()`、`drawBlindTestGroup()`、`replaceBlindTestSlot()`、`revealBlindTestCombos()`、`resolveBlindTestImages()`；分页读取 Supabase、构造公开/私有媒体 URL |
| `share.ts` | 开始页分享/复制入口 URL |
| `grid-navigation.ts` | 挑图网格键盘焦点与列数计算 |

## 红线与约定

- 公开可见性只允许 `category = normal` 且仅消费 `public` 桶变体；不得用非 NSFW 内容替代公开内容，也不得把私有资源暴露给游客。`auth_sfw` 允许 `normal` + `advance`，`auth_nsfw` 才允许 `nsfw`；本局「不含 NSFW」开关只收窄当前局，不改写全站偏好，统一经 `resolveBlindVisibility()` 计算。
- 服务端媒体继续走既有 `lib/run-media-grant` 授权与 `lib/r2-url.ts`：公开对象用 `publicObjectUrl()`，私有对象用 `privateObjectProxyUrl(key, grant, { proof })`；不新建公开图全量代理，不改既有 `private-object` 校验/cache 语义。
- Supabase 读取统一走 `fetchAllPaginated()`（PostgREST 每页 1000 行）并在 `IN` 查询按 50 个 run 分块，避免静默截断；只查询已完结评测，且在构造候选池前按可见性过滤。
- `StableImageId` 只包含定位字段与 `cache_key`，绝不包含 grant、proof、签名 URL 或 token；本地存储复用 `containsForbiddenPrivateCredentials()` 拒绝此类内容，读取时重新校验 schema 与可见性。
- 本地存储按身份隔离（游客与各登录用户独立，每个身份最多一局进行中和最近一次揭晓）；TTL 固定为进行中 7 天、最近揭晓 30 天、待执行收藏意图与游客结果交接 15 分钟；只存稳定图片标识，不跨设备同步。存储探测/写入不可用时保持内存态继续本次流程并显式提示。
- 偏好排名固定为四个稳定层级：先选中的不同题材数降序 → 选中率（交叉相乘避免浮点误差）降序 → 选中次数降序 → 首次选中顺序升序；禁止引入加权公式。同一 `style_key` 在不同模型下独立排名并做关联展示，收藏身份只比较 `style_key`。
- 跨题材复选：同一组合最多在 3 个不同题材中展示；复选从第 5 组（`BLIND_RECHECK_START_GROUP_INDEX`）开始介入并有冷却间隔。跨模型探索仅在自由模式生效：组合需已在本局至少 2 个题材中被选中，且每组最多 1 个跨模型槽位；单组固定 4 张且风格不重复、主题不连续重复。
- `server-data.ts` 依赖 `server-only` 与 `next/headers`，不得被客户端组件导入；客户端只消费 API 合约与纯函数模块。`cellKeyOf()` 是 `run_dir:y_index:x_index:batch_index` 查找键的唯一实现，其他模块不要重复定义。
