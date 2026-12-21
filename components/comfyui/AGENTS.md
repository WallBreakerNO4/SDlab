<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-04-06 | Updated: 2026-08-23 -->

# components/comfyui/ — ComfyUI 业务组件

## 概览

- ComfyUI viewer 的业务组件层：虚拟网格、图片渲染（含 R2 源 + blurhash 占位）、预览交互。
- 术语约定：本目录处理的 `display_*` / `thumb_*` 变体统一称为“展示页缩略图”；不要把首页卡片的“主页缩略图”概念混进这里。
- 画师串收藏：行标签星标（`virtual-grid-row-label.tsx`，Mixer/Legacy 两形态）+ 工具栏收藏面板（`grid-favorites-panel.tsx`）；收藏身份用 `style_key`，`y_index` 内部一律 0-based。

## 去哪儿看

| 场景            | 位置                         | 备注                                           |
| --------------- | ---------------------------- | ---------------------------------------------- |
| 虚拟网格 + 预览 | `virtual-grid.tsx`           | `@tanstack/react-virtual` + Dialog + 复制/切图 |
| Blurhash 占位   | `blurhash-canvas.tsx`        | 从 blurhash 字符串渲染 canvas 占位图           |
| 网格图片组件    | `grid-image.tsx`             | R2 图片 + blurhash 占位 + 加载/错误状态        |
| 页面侧消费      | `app/[locale]/models/[runDir]/page.tsx` | Server Component → `ModelDetailClientPage` → 虚拟网格       |
| 虚拟网格布局/行/滚动 hook | `use-virtual-grid-layout.ts`、`use-virtual-grid-rows.ts`、`use-virtual-grid-scroll.ts` | 计算可视行/列、按需拉取 R2 row manifest、滚动位置管理与恢复 |
| 列显隐 hook              | `use-column-visibility.ts`                                | 网格 X 列显示/隐藏,localStorage 持久化 |
| 变体源选择 hook          | `use-renderable-variant-source.ts`                        | 公开对象直连；私有对象走 grant 代理 + Cache API + object URL 缓存 |
| 单元格预览弹窗           | `virtual-grid-cell-dialog.tsx`                            | 复制 prompt / 下载图片 / 翻页 |
| 单元格/行标签组件        | `virtual-grid-preview-cell.tsx`、`virtual-grid-row-label.tsx` | 预览单元格(`GridImage` + `pickBestVariants`)/ Y 轴行标签（含收藏星标） |
| 窄屏双列画廊            | `mobile-gallery-card.tsx`、`mobile-gallery-layout.ts` | 双列卡片、Artist 优先单行摘要、画廊/紧凑矩阵尺寸与虚拟行映射 |
| 工具栏收藏面板           | `grid-favorites-panel.tsx`                                    | 行号升序列出收藏，点击 `scrollToLineNumber()` + hash 同步 |
| 网格类型与工具           | `virtual-grid-types.ts`、`virtual-grid-utils.ts`          | `ImageVariantSource` / `CachedRow` 等共享类型 + `pickBestVariants()` 等工具 |
| 收藏模型对比消费者       | `components/favorites/`                                   | 复用 `GridImage`、变体选择与 row payload 标准化；见其 `AGENTS.md` |

## 约定（本目录特有）

- 性能：大网格必须虚拟化渲染（只渲染可视行/列）；避免一次性 render 全量 cell。
- 图片源：公开对象统一走 `publicObjectUrl()`；私有对象用 `privateObjectProxyUrl(key, grant)` 访问 `/api/private-object`，不存在客户端签名 URL 链路。
- Blurhash：图片未加载时展示 blurhash canvas 占位；加载完成后平滑切换到真实图片。
- 数据流：`use-virtual-grid-rows.ts` 按可见行直接拉取 `view/v2/{release_id}/rows/{viewer_variant}/{y}.json`；row item 携带 `thumb` / `display` variants，弹窗再通过 `useRenderableVariantSource()` 按需解析 display 图片。
- Mixer bootstrap 的可选 `y_prompt_parts` 按 `yIndex` 提供 Artist/Common Prompt；宽屏 matrix 首列对存在的部分保持上下分区分别渲染与复制，搜索同一行只计一次匹配；窄屏双列画廊卡片与行头置顶紧凑矩阵行头展示 Artist 优先的单行摘要，分区渲染与分别复制由 `ArtistPromptDialog` / 全屏查看器信息抽屉承载。
- 窄屏视图：`gallery` 为默认双列画廊，`matrix` 为行头置顶紧凑矩阵；旧偏好 `single` 在 narrow 桶迁移为 `gallery`，wide 桶仍保留桌面 `single` / `matrix`。
- 移动端触控：卡片、行头与场景条采用 24–36px 紧凑控件，底部 `MobileToolsBar` 主操作保持 44px 热区；非可视 overscan 虚拟行必须 `inert`，DOM 顺序与视觉顺序一致。
- 私有图缓存：`use-renderable-variant-source.ts` 的模块级 object URL cache 用于跨 cell 重挂载复用，hook cleanup 不单独 revoke；所有权在 `VirtualGrid`，由其卸载时调用 `clearPrivateObjectUrlCache()` 统一释放。
- 私有对象边缘缓存：`/api/private-object` 必须先验证 grant 与对象 key，再查询共享 cache；cache URL 去掉 grant 但保留 key。组件只负责携带 grant，不得直接构造去 grant URL 或在授权前读取 cache。
- 工具栏布局：展开/收起前保存滚动锚点，并用 `setScrollViewportWidthImmediate()` 立即提交目标宽度；不要只等 `ResizeObserver` debounce。
- 收藏星标：两种行标签形态（Mixer/Legacy）均渲染，未登录点击弹 `AuthLoginDialog`；style-items 映射在 bootstrap ready 后惰性拉取（不限登录态），失败静默隐藏星标、不阻塞网格。
- 收藏面板 label 取当前 run 网格行标签（style_key↔y_index 客户端 join），不用收藏快照；toggle 乐观更新、失败回滚 + toast，stateful hook 在 `app/models/[runDir]/use-style-favorites.ts`。
- 状态：组件层核心是 row cache 的 `ready/error` 与图片加载中的占位态；缺失 cell 也要能渲染 blurhash 或空态。占位文案统一走 `virtualGrid` namespace：进行中评测里 row 已就绪但没有图片的单元格显示「待生成」（`pending`），已完结显示「缺失」（`missing`），加载中 / 加载失败用 `loading` / `loadFailed`。
- UI primitives：按钮/对话框等交互来自 `components/ui/*`，不要在业务组件里手写 primitives。

## 反模式

- 不要在组件内读取文件系统或绕过页面/API 直接访问数据层。
- 不要移除虚拟化或把网格渲染改成全量 DOM。
- 不要在组件中自行拼接 R2 URL 或磁盘路径。
