import type { Page } from "@playwright/test";

import type { EvaluationStatus } from "../lib/comfyui-types";

export const MOCK_MODEL_VIEW_RUN_DIR = "mock-run-model-view";
export const MOCK_MODEL_VIEW_RELEASE_ID = "mock-model-view-release";
export const MOCK_MODEL_VIEW_BLURHASH = "LEHV6nWB2yk8pyo0adR*.7kCMdnj";

export const PUBLIC_ROW_URL_PATTERN =
  /\/rows\/public\/(\d+)\.json(?:\?.*)?$/;
export const DISPLAY_VARIANT_URL_PATTERN =
  /\/(?:display_webp\.webp|display_avif\.avif)(?:\?.*)?$/;
export const THUMB_VARIANT_URL_PATTERN =
  /\/(?:thumb_webp\.webp|thumb_avif\.avif)(?:\?.*)?$/;

export function getFirstModelLink(page: Page) {
  return page.locator('main a[href*="/models/"]').first();
}

type MockXColumn = {
  type?: string;
  description: {
    zh: string;
    en?: string;
  };
};

type MockYPromptParts = {
  yIndex: number;
  artist: string | null;
  commonPrompt: string | null;
};

type MockImageVariant = "thumb" | "display";
type MockCellCategory = "normal" | "advance" | "nsfw";
type MockCellDimensions = { width: number; height: number };

const DEFAULT_CELL_DIMENSIONS: MockCellDimensions = {
  width: 512,
  height: 768,
};

type InstallModelViewMockOptions = {
  runDir?: string;
  rowCount?: number;
  /** 显式 y_indexes 列表（可非连续）；缺省为 0..rowCount-1。 */
  yIndexes?: number[];
  /** 单元格图片尺寸；缺省 512 × 768。 */
  cellDimensions?: MockCellDimensions;
  thumbDelayMs?: number;
  /** row manifest fulfill 前的固定延迟（毫秒）；缺省 0。 */
  rowDelayMs?: number;
  description?: {
    zh: string;
    en?: string;
  };
  beforeDisplayFulfill?: () => Promise<void>;
  /** 每次 row manifest 请求触及路由后、fulfill 前的可选钩子（可按 yIndex/attempt 门控慢响应）。 */
  beforeRowFulfill?: (params: {
    yIndex: number;
    attempt: number;
  }) => Promise<void> | void;
  /** 返回 true 时该次 row manifest 返回 HTTP 500（attempt 从 1 开始）。 */
  shouldFailRow?: (params: { yIndex: number; attempt: number }) => boolean;
  /** 收到 row manifest 请求时立即回调（早于 beforeRowFulfill）。 */
  onRowRequested?: (params: { yIndex: number; attempt: number }) => void;
  /** 每次 thumb 请求触及路由后、fulfill 前的可选钩子（可按 xIndex/yIndex/attempt 门控错序响应）。 */
  beforeThumbFulfill?: (params: {
    xIndex: number;
    yIndex: number;
    url: string;
    attempt: number;
  }) => Promise<void> | void;
  /** 返回 true 时该次 thumb 请求返回 HTTP 500（attempt 从 1 开始）。 */
  shouldFailThumb?: (params: {
    xIndex: number;
    yIndex: number;
    url: string;
    attempt: number;
  }) => boolean;
  /** 收到 thumb 请求时立即回调（早于 beforeThumbFulfill）。 */
  onThumbRequested?: (params: {
    xIndex: number;
    yIndex: number;
    url: string;
    attempt: number;
  }) => void;
  /** 当前指针里的评测状态；缺省模拟缺状态字段的历史发布数据。 */
  runStatus?: EvaluationStatus;
  /** 行已就绪但没有图片的 y_index 列表（连同 BlurHash 一起置空）。 */
  emptyRowIndexes?: number[];
  /** row manifest 返回 500 的 y_index 列表，用于验证「加载失败」占位。 */
  failedRowIndexes?: number[];
  /** 显式不生成 BlurHash 的 y_index 列表；不影响 emptyRowIndexes / failedRowIndexes 既有行为。 */
  omitBlurhashRowIndexes?: number[];
  /** X 轴场景列；缺省为原有的 2 列 `列 1`/`Column 1`、`列 2`/`Column 2`。 */
  xColumns?: MockXColumn[];
  /** 单元格分类；缺省 `normal`，用于验证未登录态非 normal 分类的锁定门控。 */
  cellCategory?: MockCellCategory;
  /** Mixer Y 轴 prompt 拆分；缺省不向 bootstrap 写入 yPromptParts/y_prompt_parts。 */
  yPromptParts?: MockYPromptParts[];
  /** 自定义媒体响应内容；缺省返回固定 MOCK_IMAGE_BODY。 */
  buildImageBody?: (params: {
    xIndex: number;
    yIndex: number;
    variant: MockImageVariant;
  }) => string;
};

const MOCK_IMAGE_BODY = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="24"',
  ' viewBox="0 0 16 24"><rect width="16" height="24" fill="#7c8799"/></svg>',
].join("");

const DEFAULT_X_COLUMNS: MockXColumn[] = Array.from(
  { length: 2 },
  (_, index) => ({
    type: "normal",
    description: { zh: `列 ${index + 1}`, en: `Column ${index + 1}` },
  }),
);

const MEDIA_CELL_URL_PATTERN =
  /\/media\/(\d+)-(\d+)\/(thumb|display)_(?:webp|avif)\.(?:webp|avif)$/;

function buildBootstrap(
  runDir: string,
  rowCount: number,
  description: { zh: string; en?: string },
  xColumns: readonly MockXColumn[],
  emptyRowIndexes: ReadonlySet<number> = new Set(),
  yPromptParts: readonly MockYPromptParts[] | undefined,
  yIndexesOverride: readonly number[] | undefined,
  cellCategory: MockCellCategory,
  cellDimensions: MockCellDimensions,
  omitBlurhashRowIndexes: ReadonlySet<number> = new Set(),
) {
  const yIndexes =
    yIndexesOverride !== undefined
      ? [...yIndexesOverride]
      : Array.from({ length: rowCount }, (_, index) => index);
  const yLabels = yIndexes.map((yIndex) => `第 ${yIndex} 行`);
  const blurhashRowCount = yIndexes.reduce(
    (count, yIndex) =>
      emptyRowIndexes.has(yIndex) || omitBlurhashRowIndexes.has(yIndex)
        ? count
        : count + 1,
    0,
  );
  const blurhashCells = new Array(blurhashRowCount * xColumns.length);
  let blurhashCursor = 0;
  for (const yIndex of yIndexes) {
    if (emptyRowIndexes.has(yIndex) || omitBlurhashRowIndexes.has(yIndex)) {
      continue;
    }
    for (let xIndex = 0; xIndex < xColumns.length; xIndex += 1) {
      blurhashCells[blurhashCursor] = {
        x_index: xIndex,
        y_index: yIndex,
        batch_index: 0,
        category: cellCategory,
        width: cellDimensions.width,
        height: cellDimensions.height,
        blurhash: MOCK_MODEL_VIEW_BLURHASH,
      };
      blurhashCursor += 1;
    }
  }

  return {
    run: {
      run_id: "mock-model-view-run-id",
      created_at: "2026-07-19T00:00:00.000Z",
      run_dir: runDir,
      selection: { total_cells: xColumns.length * yIndexes.length },
      model: {
        name: "Mock Model View Run",
        description,
      },
      workflow: null,
    },
    xLabels: xColumns.map((column) => column.description.zh),
    yLabels,
    ...(yPromptParts ? { yPromptParts: [...yPromptParts] } : {}),
    x_columns: xColumns.map((column) => ({
      ...(column.type !== undefined ? { type: column.type } : {}),
      description: { ...column.description },
    })),
    y_indexes: yIndexes,
    y_labels: yLabels,
    prompts: [],
    blurhash_cells: blurhashCells,
  };
}

function buildRowPayload(
  runDir: string,
  yIndex: number,
  xColumnCount: number,
  emptyCell = false,
  cellCategory: MockCellCategory = "normal",
  cellDimensions: MockCellDimensions = DEFAULT_CELL_DIMENSIONS,
) {
  return {
    run_dir: runDir,
    y_index: yIndex,
    cells: Array.from({ length: xColumnCount }, (_, xIndex) => ({
      x_index: xIndex,
      y_index: yIndex,
      items: emptyCell
        ? []
        : [
            {
              batch_index: 0,
              category: cellCategory,
              width: cellDimensions.width,
              height: cellDimensions.height,
              blurhash: MOCK_MODEL_VIEW_BLURHASH,
              meta: {
                seed: String(30_000 + yIndex),
                prompt_hash: `model-view-prompt-${xIndex}-${yIndex}`,
                positive_prompt: `mock prompt ${xIndex}-${yIndex}`,
                y_value: `第 ${yIndex} 行`,
              },
              thumb: {
                webp: {
                  bucket: "public",
                  cache_key: `thumb-${xIndex}-${yIndex}`,
                  key: `runs/${runDir}/media/${xIndex}-${yIndex}/thumb_webp.webp`,
                },
              },
              display: {
                webp: {
                  bucket: "public",
                  cache_key: `display-${xIndex}-${yIndex}`,
                  key: `runs/${runDir}/media/${xIndex}-${yIndex}/display_webp.webp`,
                },
              },
            },
          ],
    })),
  };
}

export async function installModelViewMock(
  page: Page,
  {
    runDir = MOCK_MODEL_VIEW_RUN_DIR,
    rowCount = 80,
    yIndexes,
    cellDimensions = DEFAULT_CELL_DIMENSIONS,
    thumbDelayMs = 0,
    rowDelayMs = 0,
    description = {
      zh: "用于详情页 E2E 的确定性数据。",
      en: "Deterministic model detail E2E data.",
    },
    beforeDisplayFulfill,
    beforeRowFulfill,
    shouldFailRow,
    onRowRequested,
    beforeThumbFulfill,
    shouldFailThumb,
    onThumbRequested,
    runStatus,
    emptyRowIndexes = [],
    failedRowIndexes = [],
    omitBlurhashRowIndexes = [],
    xColumns = DEFAULT_X_COLUMNS,
    cellCategory = "normal",
    yPromptParts,
    buildImageBody,
  }: InstallModelViewMockOptions = {},
) {
  const emptyRows = new Set(emptyRowIndexes);
  const failedRows = new Set(failedRowIndexes);
  const omitBlurhashRows = new Set(omitBlurhashRowIndexes);
  const rowAttempts = new Map<number, number>();
  const thumbAttempts = new Map<string, number>();
  const bootstrap = buildBootstrap(
    runDir,
    rowCount,
    description,
    xColumns,
    emptyRows,
    yPromptParts,
    yIndexes,
    cellCategory,
    cellDimensions,
    omitBlurhashRows,
  );
  const releaseBase = `runs/${runDir}/view/v2/${MOCK_MODEL_VIEW_RELEASE_ID}`;

  await page.route(
    new RegExp(`/runs/${runDir}/view/current\\.json(\\?.*)?$`),
    async (route) => {
      await route.fulfill({
        json: {
          schema_version: 2,
          run_dir: runDir,
          release_id: MOCK_MODEL_VIEW_RELEASE_ID,
          bootstrap_sfw_key: `${releaseBase}/bootstrap.sfw.json`,
          public_row_prefix: `${releaseBase}/rows/public/`,
          ...(runStatus ? { status: runStatus } : {}),
        },
      });
    },
  );

  await page.route(
    new RegExp(`/${releaseBase}/bootstrap\\.sfw\\.json(\\?.*)?$`),
    async (route) => {
      await route.fulfill({ json: bootstrap });
    },
  );

  await page.route(
    new RegExp(`/${releaseBase}/rows/public/\\d+\\.json(\\?.*)?$`),
    async (route) => {
      const match = route.request().url().match(PUBLIC_ROW_URL_PATTERN);
      const yIndex = match ? Number(match[1]) : 0;
      const resolvedYIndex = Number.isFinite(yIndex) ? yIndex : 0;
      const attempt = (rowAttempts.get(resolvedYIndex) ?? 0) + 1;
      rowAttempts.set(resolvedYIndex, attempt);
      onRowRequested?.({ yIndex: resolvedYIndex, attempt });
      if (beforeRowFulfill) {
        await beforeRowFulfill({ yIndex: resolvedYIndex, attempt });
      }
      if (rowDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, rowDelayMs));
      }
      if (
        failedRows.has(resolvedYIndex) ||
        shouldFailRow?.({ yIndex: resolvedYIndex, attempt })
      ) {
        await route.fulfill({ status: 500, body: "mock row failure" });
        return;
      }
      await route.fulfill({
        json: buildRowPayload(
          runDir,
          resolvedYIndex,
          xColumns.length,
          emptyRows.has(resolvedYIndex),
          cellCategory,
          cellDimensions,
        ),
      });
    },
  );

  await page.route(
    new RegExp(`/runs/${runDir}/media/.*_webp\\.webp(\\?.*)?$`),
    async (route) => {
      const url = route.request().url();
      const pathname = new URL(url).pathname;
      const isDisplay = DISPLAY_VARIANT_URL_PATTERN.test(url);
      const mediaMatch = pathname.match(MEDIA_CELL_URL_PATTERN);
      const imageParams = {
        xIndex: mediaMatch ? Number(mediaMatch[1]) : 0,
        yIndex: mediaMatch ? Number(mediaMatch[2]) : 0,
        variant: (mediaMatch ? mediaMatch[3] : isDisplay ? "display" : "thumb") as
          | "thumb"
          | "display",
      };
      if (isDisplay) {
        if (beforeDisplayFulfill) {
          await beforeDisplayFulfill();
        }
      } else {
        const thumbKey = `${imageParams.xIndex}:${imageParams.yIndex}`;
        const attempt = (thumbAttempts.get(thumbKey) ?? 0) + 1;
        thumbAttempts.set(thumbKey, attempt);
        const params = {
          xIndex: imageParams.xIndex,
          yIndex: imageParams.yIndex,
          url,
          attempt,
        };
        onThumbRequested?.(params);
        if (beforeThumbFulfill) {
          await beforeThumbFulfill(params);
        }
        if (thumbDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, thumbDelayMs));
        }
        if (shouldFailThumb?.(params)) {
          await route.fulfill({ status: 500, body: "mock thumb failure" });
          return;
        }
      }
      await route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: buildImageBody ? buildImageBody(imageParams) : MOCK_IMAGE_BODY,
      });
    },
  );

  await page.route(`**/api/comfyui/run/${runDir}/style-items`, async (route) => {
    await route.fulfill({ json: [] });
  });
}
