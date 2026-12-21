import { expect, test, type Locator, type Page } from "@playwright/test";

const BLURHASH = "LEHV6nWB2yk8pyo0adR*.7kCMdnj";
const RUN_WIP = "run-wip";
const RUN_ALPHA = "run-alpha";
const RUN_BETA = "run-beta";
const RUN_GAMMA = "run-gamma";
const RUN_DELTA = "run-delta";
const RUN_EPSILON = "run-epsilon";
const SHARED_LABEL = "Shared Text Style";
const SNAPSHOT_LABEL = "Snapshot Only Label";
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const MOBILE_VIEWPORT = { width: 390, height: 844 } as const;

const EIGHT_VIEWPORTS = [
  { name: "320x568", width: 320, height: 568 },
  { name: "360x800", width: 360, height: 800 },
  { name: "390x844", width: 390, height: 844 },
  { name: "430x932", width: 430, height: 932 },
  { name: "844x390", width: 844, height: 390 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "1440x900", width: 1440, height: 900 },
] as const;

const LOCALE_COPY = {
  zh: {
    singleMode: "单模型浏览",
    pairMode: "双模型对比",
    matrixMode: "完整矩阵",
    scene0: "暖阳街景",
    scene1: "霓虹夜巷",
    syncCell: "单张",
    syncColumn: "整列",
    syncAll: "全部",
    helpTitle: "同步切换",
    helpDescriptionNeedle: "点击图片两侧的箭头时的联动方式",
    helpClose: "关闭帮助说明",
    inProgressNote: "评测中的模型暂不参与对比，完结后自动加入。",
    inProgressBadge: "评测中",
    loadMore: "加载更多",
    remove: "取消收藏",
    matrixScrollHint: "可左右滑动查看全部已完结评测",
  },
  en: {
    singleMode: "Single model",
    pairMode: "Side-by-side",
    matrixMode: "Full matrix",
    scene0: "Warm Street",
    scene1: "Neon Alley",
    syncCell: "Single",
    syncColumn: "Column",
    syncAll: "All",
    helpTitle: "Sync switching",
    helpDescriptionNeedle: "Controls how the arrow buttons switch images",
    helpClose: "Close help",
    inProgressNote:
      "Models under evaluation don't take part in comparisons yet; they join automatically once complete.",
    inProgressBadge: "In progress",
    loadMore: "Load more",
    remove: "Remove from favorites",
    matrixScrollHint: "Swipe horizontally to browse all completed evaluations",
  },
} as const;

type Locale = keyof typeof LOCALE_COPY;

type XColumnFixture = {
  x_index: number;
  type: string;
  description: { zh: string; en: string };
};

type ModelFixture = {
  run_dir: string;
  name: string;
  created_at: string;
  published_at: string;
  status?: "complete" | "in_progress";
  x_columns: XColumnFixture[];
};

type FavoriteFixture = {
  style_key: string;
  label: string;
  created_at: string;
};

type CatalogRequestRecord = {
  limit: number | null;
  cursor: string | null;
};

type ViewerVariant = "auth_sfw" | "auth_nsfw";

type SliceRequestRecord = {
  style_keys: string[];
  run_dirs: string[];
  viewer_variant: ViewerVariant;
  startedAt: number;
};

type PrivateObjectRequestRecord = {
  key: string;
  grant: string;
  proof: string | null;
};

type MockRowCellSpec = {
  x_index: number;
  batch_indexes: number[];
};

type DeferredGate = {
  promise: Promise<void>;
  release: () => void;
  started: Promise<void>;
  markStarted: () => void;
};

function createDeferredGate(): DeferredGate {
  let release = () => {};
  let markStarted = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  return { promise, release, started, markStarted };
}

type ParsedMediaKey = {
  runDir: string;
  yIndex: number;
  xIndex: number;
  batchIndex: number;
  variant: "thumb" | "display";
};

type FavoritesMockState = {
  catalogRequests: CatalogRequestRecord[];
  sliceRequests: SliceRequestRecord[];
  rowRequests: PrivateObjectRequestRecord[];
  mediaRequests: PrivateObjectRequestRecord[];
  invalidPrivateRequests: string[];
  deletedStyleKeys: string[];
  nsfwPreferencePatches: Array<{ show_nsfw: boolean }>;
  heldSfwSliceCount: number;
  holdNextSfwSlice: boolean;
  sliceDelayMs: number;
};

type CatalogNextPage = {
  favorites: FavoriteFixture[];
  next_cursor: string | null;
};

type MockOptions = {
  models?: ModelFixture[];
  favorites?: FavoriteFixture[];
  nextCursor?: string | null;
  nextPages?: Record<string, CatalogNextPage>;
  placements?: Record<string, Record<string, number>>;
  rowCellsFor?: (
    runDir: string,
    yIndex: number,
    viewerVariant: ViewerVariant,
  ) => MockRowCellSpec[];
  sfwSliceGate?: DeferredGate;
};

const X_COLUMNS: XColumnFixture[] = [
  {
    x_index: 0,
    type: "normal",
    description: { zh: "暖阳街景", en: "Warm Street" },
  },
  {
    x_index: 1,
    type: "normal",
    description: { zh: "霓虹夜巷", en: "Neon Alley" },
  },
  {
    x_index: 2,
    type: "nsfw",
    description: { zh: "隐藏场景", en: "Hidden Scene" },
  },
];

const MODELS: ModelFixture[] = [
  {
    run_dir: RUN_WIP,
    name: "Model WIP",
    created_at: "2026-01-03T00:00:00.000Z",
    published_at: "2026-04-01T00:00:00.000Z",
    status: "in_progress",
    x_columns: X_COLUMNS,
  },
  {
    run_dir: RUN_ALPHA,
    name: "Model Alpha",
    created_at: "2026-01-01T00:00:00.000Z",
    published_at: "2026-03-01T00:00:00.000Z",
    status: "complete",
    x_columns: X_COLUMNS,
  },
  {
    run_dir: RUN_BETA,
    name: "Model Beta",
    created_at: "2026-01-02T00:00:00.000Z",
    published_at: "2026-02-01T00:00:00.000Z",
    status: "complete",
    x_columns: X_COLUMNS,
  },
  {
    // 历史数据：故意省略 status 字段，按已完结处理。
    run_dir: RUN_GAMMA,
    name: "Model Gamma",
    created_at: "2025-12-01T00:00:00.000Z",
    published_at: "2026-01-15T00:00:00.000Z",
    x_columns: X_COLUMNS,
  },
  {
    run_dir: RUN_DELTA,
    name: "Model Delta",
    created_at: "2025-11-01T00:00:00.000Z",
    published_at: "2026-01-10T00:00:00.000Z",
    status: "complete",
    x_columns: X_COLUMNS,
  },
  {
    run_dir: RUN_EPSILON,
    name: "Model Epsilon",
    created_at: "2025-10-01T00:00:00.000Z",
    published_at: "2026-01-05T00:00:00.000Z",
    status: "complete",
    x_columns: X_COLUMNS,
  },
];

const FAVORITES: FavoriteFixture[] = [
  {
    style_key: "colA:0",
    label: SHARED_LABEL,
    created_at: "2026-04-06T00:00:00.000Z",
  },
  {
    style_key: "colA:7",
    label: SNAPSHOT_LABEL,
    created_at: "2026-04-05T00:00:00.000Z",
  },
  {
    // 与 colA:0 同文本不同 style_key：跨模型匹配只能按 style_key。
    style_key: "colB:0",
    label: SHARED_LABEL,
    created_at: "2026-04-04T00:00:00.000Z",
  },
];

const PLACEMENTS: Record<string, Record<string, number>> = {
  "colA:0": {
    [RUN_WIP]: 99,
    [RUN_ALPHA]: 4,
    [RUN_BETA]: 19,
    [RUN_GAMMA]: 7,
    [RUN_DELTA]: 2,
    [RUN_EPSILON]: 0,
  },
  "colA:7": {
    [RUN_ALPHA]: 2,
    [RUN_BETA]: 0,
    [RUN_GAMMA]: 11,
    [RUN_DELTA]: 6,
    [RUN_EPSILON]: 3,
  },
  "colB:0": {
    [RUN_ALPHA]: 11,
    [RUN_BETA]: 5,
    [RUN_GAMMA]: 3,
    [RUN_DELTA]: 8,
    [RUN_EPSILON]: 6,
  },
};

const COMPLETE_RUN_DIRS = [
  RUN_ALPHA,
  RUN_BETA,
  RUN_GAMMA,
  RUN_DELTA,
  RUN_EPSILON,
];

function releaseIdFor(runDir: string): string {
  return `${runDir}-release`;
}

function grantFor(
  runDir: string,
  viewerVariant: ViewerVariant = "auth_sfw",
): string {
  return viewerVariant === "auth_nsfw"
    ? `grant-${runDir}-nsfw`
    : `grant-${runDir}`;
}

function resolveRequestViewerVariant(
  cookieHeader: string | undefined,
): ViewerVariant {
  const parts = (cookieHeader ?? "")
    .split(";")
    .map((part) => part.trim());
  return parts.includes("sdslab_show_nsfw=1") ? "auth_nsfw" : "auth_sfw";
}

function proofFor(
  runDir: string,
  yIndex: number,
  xIndex: number,
  batchIndex: number,
): string {
  return `proof-${runDir}-y${yIndex}-x${xIndex}-b${batchIndex}`;
}

function parseMediaKey(key: string): ParsedMediaKey | null {
  const match = key.match(
    /^runs\/([^/]+)\/media\/(\d+)-(\d+)\/batch(\d+)\/(thumb|display)_webp\.webp$/,
  );
  if (!match) return null;
  return {
    runDir: match[1],
    xIndex: Number(match[2]),
    yIndex: Number(match[3]),
    batchIndex: Number(match[4]),
    variant: match[5] as "thumb" | "display",
  };
}

function expectedMediaKey(
  runDir: string,
  yIndex: number,
  xIndex: number,
  batchIndex: number,
  variant: "thumb" | "display",
): string {
  return `runs/${runDir}/media/${xIndex}-${yIndex}/batch${batchIndex}/${variant}_webp.webp`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function defaultRowCells(
  viewerVariant: ViewerVariant,
): MockRowCellSpec[] {
  const cells: MockRowCellSpec[] = [
    { x_index: 0, batch_indexes: [0] },
    { x_index: 1, batch_indexes: [0] },
  ];
  if (viewerVariant === "auth_nsfw") {
    cells.push({ x_index: 2, batch_indexes: [0] });
  }
  return cells;
}

function buildBlurhashesForCells(cells: MockRowCellSpec[]) {
  return cells.flatMap((cell) =>
    cell.batch_indexes.map(
      (batchIndex) => [cell.x_index, batchIndex, BLURHASH] as [number, number, string],
    ),
  );
}

function buildRowPayload(
  runDir: string,
  yIndex: number,
  cellsSpec: MockRowCellSpec[],
) {
  const cells = cellsSpec.map((cellSpec) => ({
    x_index: cellSpec.x_index,
    y_index: yIndex,
    items: cellSpec.batch_indexes.map((batchIndex) => ({
      batch_index: batchIndex,
      category: cellSpec.x_index === 2 ? "nsfw" : "normal",
      width: 512,
      height: 768,
      blurhash: BLURHASH,
      meta: {
        seed: String(
          30000 + yIndex * 10 + cellSpec.x_index * 10 + batchIndex,
        ),
        prompt_id: null,
        prompt_hash: `t30-${runDir}-${yIndex}-${cellSpec.x_index}-b${batchIndex}`,
        positive_prompt: `task30 prompt ${runDir} ${cellSpec.x_index}-${yIndex} b${batchIndex}`,
        y_value: `Row ${yIndex}`,
      },
      thumb: {
        webp: {
          bucket: "private",
          cache_key: `t30-${runDir}-${yIndex}-${cellSpec.x_index}-b${batchIndex}-thumb`,
          key: `runs/${runDir}/media/${cellSpec.x_index}-${yIndex}/batch${batchIndex}/thumb_webp.webp`,
        },
      },
      display: {
        webp: {
          bucket: "private",
          cache_key: `t30-${runDir}-${yIndex}-${cellSpec.x_index}-b${batchIndex}-display`,
          key: `runs/${runDir}/media/${cellSpec.x_index}-${yIndex}/batch${batchIndex}/display_webp.webp`,
        },
      },
      private_key_proof: proofFor(
        runDir,
        yIndex,
        cellSpec.x_index,
        batchIndex,
      ),
    })),
  }));
  return { run_dir: runDir, y_index: yIndex, cells };
}

function buildPrivateSvg(key: string): string {
  const match = key.match(
    /^runs\/([^/]+)\/media\/(\d+)-(\d+)\/batch(\d+)\/(thumb|display)_webp\.webp$/,
  );
  const runDir = match ? match[1] : "unknown";
  const x = match ? match[2] : "0";
  const y = match ? match[3] : "0";
  const batch = match ? match[4] : "0";
  const variant = match ? match[5] : "thumb";
  const fill = variant === "display" ? "#245c73" : "#5b5fc7";
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="390" height="570" viewBox="0 0 390 570">',
    `<rect width="390" height="570" fill="${fill}"/>`,
    `<text x="12" y="30" font-size="16" fill="#ffffff">${runDir}</text>`,
    `<text x="12" y="56" font-size="18" fill="#ffffff">${variant}-${x}-${y}-b${batch}</text>`,
    "</svg>",
  ].join("");
}

function hasKnownPlacement(
  placements: Record<string, Record<string, number>>,
  runDir: string,
  yIndex: number,
): boolean {
  return Object.values(placements).some(
    (byRunDir) => byRunDir[runDir] === yIndex,
  );
}

function encodeCatalogCursor(createdAt: string, styleKey: string): string {
  return Buffer.from(
    JSON.stringify({ created_at: createdAt, style_key: styleKey }),
    "utf8",
  ).toString("base64url");
}

function buildContractDataset() {
  const completeModels: ModelFixture[] = Array.from(
    { length: 14 },
    (_, index) => {
      const suffix = String(index).padStart(2, "0");
      return {
        run_dir: `run-contract-${suffix}`,
        name: `Contract Model ${suffix}`,
        created_at: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
        published_at: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
        status: "complete" as const,
        x_columns: X_COLUMNS,
      };
    },
  );
  const wipModel: ModelFixture = {
    run_dir: "run-contract-wip",
    name: "Contract Model WIP",
    created_at: "2026-02-01T00:00:00.000Z",
    published_at: "2026-02-01T00:00:00.000Z",
    status: "in_progress",
    x_columns: X_COLUMNS,
  };
  const favorites: FavoriteFixture[] = Array.from(
    { length: 45 },
    (_, index) => ({
      style_key: `contract:${index}`,
      label: `Contract Style ${index}`,
      created_at: new Date(Date.UTC(2026, 0, 1) - index * 60_000).toISOString(),
    }),
  );
  const placements: Record<string, Record<string, number>> = {};
  for (let styleIndex = 0; styleIndex < favorites.length; styleIndex += 1) {
    const byRunDir: Record<string, number> = {};
    for (
      let modelIndex = 0;
      modelIndex < completeModels.length;
      modelIndex += 1
    ) {
      byRunDir[completeModels[modelIndex].run_dir] =
        styleIndex + modelIndex * 50;
    }
    placements[favorites[styleIndex].style_key] = byRunDir;
  }
  const firstPage = favorites.slice(0, 40);
  const secondPage = favorites.slice(40);
  const cursor = encodeCatalogCursor(
    favorites[39].created_at,
    favorites[39].style_key,
  );
  return {
    models: [wipModel, ...completeModels],
    completeRunDirs: new Set(completeModels.map((model) => model.run_dir)),
    favorites,
    firstPage,
    secondPage,
    placements,
    cursor,
  };
}

async function installFavoritesMocks(page: Page, options: MockOptions = {}) {
  const models = options.models ?? MODELS;
  const placements = options.placements ?? PLACEMENTS;
  const firstPageFavorites = options.favorites ?? FAVORITES;
  const nextCursorDefault = options.nextCursor ?? null;
  const nextPages = options.nextPages ?? {};
  const knownModelRunDirs = new Set(models.map((model) => model.run_dir));
  const favoriteByKey = new Map<string, FavoriteFixture>();
  for (const favorite of firstPageFavorites) {
    favoriteByKey.set(favorite.style_key, favorite);
  }
  for (const page of Object.values(nextPages)) {
    for (const favorite of page.favorites) {
      favoriteByKey.set(favorite.style_key, favorite);
    }
  }
  const resolveRowCells = (
    runDir: string,
    yIndex: number,
    viewerVariant: ViewerVariant,
  ): MockRowCellSpec[] =>
    options.rowCellsFor?.(runDir, yIndex, viewerVariant) ??
    defaultRowCells(viewerVariant);

  const state: FavoritesMockState = {
    catalogRequests: [],
    sliceRequests: [],
    rowRequests: [],
    mediaRequests: [],
    invalidPrivateRequests: [],
    deletedStyleKeys: [],
    nsfwPreferencePatches: [],
    heldSfwSliceCount: 0,
    holdNextSfwSlice: false,
    sliceDelayMs: 0,
  };

  await page.route(
    /\/api\/viewer\/preferences\/nsfw(?:\?.*)?$/,
    async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          json: {
            show_nsfw:
              resolveRequestViewerVariant(
                route.request().headers()["cookie"],
              ) === "auth_nsfw",
          },
        });
        return;
      }
      if (route.request().method() !== "PATCH") {
        await route.fulfill({ status: 405, json: { error: "method" } });
        return;
      }
      const rawBody: unknown = route.request().postDataJSON();
      const showNsfw =
        isRecord(rawBody) && rawBody.show_nsfw === true;
      state.nsfwPreferencePatches.push({ show_nsfw: showNsfw });
      const hostname = new URL(route.request().url()).hostname;
      await page.context().addCookies([
        {
          name: "sdslab_show_nsfw",
          value: showNsfw ? "1" : "0",
          domain: hostname,
          path: "/",
          httpOnly: false,
          secure: false,
          sameSite: "Lax",
        },
      ]);
      await route.fulfill({ status: 200, json: { show_nsfw: showNsfw } });
    },
  );

  await page.route(
    /\/api\/viewer\/style-comparison(?:\?.*)?$/,
    async (route) => {
      if (route.request().method() !== "GET") {
        await route.fulfill({ status: 405, json: { error: "method" } });
        return;
      }
      const url = new URL(route.request().url());
      const rawLimit = url.searchParams.get("limit");
      const parsedLimit = rawLimit === null ? null : Number(rawLimit);
      const cursor = url.searchParams.get("cursor");
      state.catalogRequests.push({
        limit:
          parsedLimit !== null && Number.isFinite(parsedLimit)
            ? parsedLimit
            : null,
        cursor,
      });
      if (!cursor) {
        await route.fulfill({
          status: 200,
          json: {
            favorites: firstPageFavorites,
            models,
            next_cursor: nextCursorDefault,
          },
        });
        return;
      }
      const nextPage = nextPages[cursor];
      if (!nextPage) {
        await route.fulfill({ status: 400, json: { error: "invalid cursor" } });
        return;
      }
      await route.fulfill({
        status: 200,
        json: {
          favorites: nextPage.favorites,
          next_cursor: nextPage.next_cursor,
        },
      });
    },
  );

  await page.route(
    /\/api\/viewer\/style-comparison\/slice(?:\?.*)?$/,
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fulfill({ status: 405, json: { error: "method" } });
        return;
      }
      const rawBody: unknown = route.request().postDataJSON();
      const body = isRecord(rawBody) ? rawBody : {};
      const styleKeys = Array.isArray(body.style_keys)
        ? body.style_keys.filter(
            (value): value is string => typeof value === "string",
          )
        : [];
      const runDirs = Array.isArray(body.run_dirs)
        ? body.run_dirs.filter(
            (value): value is string => typeof value === "string",
          )
        : [];
      const viewerVariant = resolveRequestViewerVariant(
        route.request().headers()["cookie"],
      );
      state.sliceRequests.push({
        style_keys: styleKeys,
        run_dirs: runDirs,
        viewer_variant: viewerVariant,
        startedAt: Date.now(),
      });
      if (
        viewerVariant === "auth_sfw" &&
        state.holdNextSfwSlice &&
        options.sfwSliceGate
      ) {
        state.holdNextSfwSlice = false;
        state.heldSfwSliceCount += 1;
        options.sfwSliceGate.markStarted();
        await options.sfwSliceGate.promise;
      }
      if (state.sliceDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, state.sliceDelayMs));
      }
      const access = runDirs
        .filter((runDir) => knownModelRunDirs.has(runDir))
        .map((runDir) => ({
          run_dir: runDir,
          release_id: releaseIdFor(runDir),
          viewer_variant: viewerVariant,
          grant: grantFor(runDir, viewerVariant),
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        }));
      const placementsPayload: Record<
        string,
        Array<{
          run_dir: string;
          y_index: number;
          blurhashes: [number, number, string][];
        }>
      > = {};
      for (const styleKey of styleKeys) {
        const byRunDir = placements[styleKey] ?? {};
        placementsPayload[styleKey] = runDirs
          .filter((runDir) => byRunDir[runDir] !== undefined)
          .map((runDir) => ({
            run_dir: runDir,
            y_index: byRunDir[runDir],
            blurhashes: buildBlurhashesForCells(
              resolveRowCells(runDir, byRunDir[runDir], viewerVariant),
            ),
          }));
      }
      try {
        await route.fulfill({
          status: 200,
          json: { access, placements: placementsPayload },
        });
      } catch {
        // 页面导航导致请求已中止
      }
    },
  );

  await page.route(
    /\/api\/viewer\/style-comparison\/(?!slice(?:\?|$))[^/?]+(?:\?.*)?$/,
    async (route) => {
      if (route.request().method() !== "GET") {
        await route.fulfill({ status: 405, json: { error: "method" } });
        return;
      }
      const url = new URL(route.request().url());
      const encoded = url.pathname.slice(
        "/api/viewer/style-comparison/".length,
      );
      const styleKey = decodeURIComponent(encoded);
      const favorite = favoriteByKey.get(styleKey);
      if (!favorite) {
        await route.fulfill({ status: 404, json: { error: "not found" } });
        return;
      }
      await route.fulfill({
        status: 200,
        json: { favorite, models },
      });
    },
  );

  await page.route(
    /\/api\/viewer\/style-favorites\/[^/?]+(?:\?.*)?$/,
    async (route) => {
      if (route.request().method() !== "DELETE") {
        await route.fulfill({ status: 405, json: { error: "method" } });
        return;
      }
      const url = new URL(route.request().url());
      const encoded = url.pathname.slice("/api/viewer/style-favorites/".length);
      const styleKey = decodeURIComponent(encoded);
      state.deletedStyleKeys.push(styleKey);
      await route.fulfill({ status: 200, json: { ok: true } });
    },
  );

  await page.route(/\/api\/private-object(?:\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const key = url.searchParams.get("key") ?? "";
    const grant = url.searchParams.get("grant");
    const proof = url.searchParams.get("proof");
    if (!key.startsWith("runs/") || !grant) {
      state.invalidPrivateRequests.push(route.request().url());
      await route.fulfill({ status: 400, json: { error: "missing grant" } });
      return;
    }

    const rowMatch = key.match(
      /^runs\/([^/]+)\/view\/v2\/([^/]+)\/rows\/([^/]+)\/(\d+)\.json$/,
    );
    if (rowMatch) {
      const runDir = rowMatch[1];
      const releaseId = rowMatch[2];
      const viewerVariant = rowMatch[3];
      const yIndex = Number(rowMatch[4]);
      if (
        !knownModelRunDirs.has(runDir) ||
        releaseId !== releaseIdFor(runDir) ||
        (viewerVariant !== "auth_sfw" && viewerVariant !== "auth_nsfw") ||
        !hasKnownPlacement(placements, runDir, yIndex)
      ) {
        await route.fulfill({ status: 404, json: { error: "not found" } });
        return;
      }
      if (grant !== grantFor(runDir, viewerVariant)) {
        state.invalidPrivateRequests.push(route.request().url());
        await route.fulfill({
          status: 403,
          json: { error: "invalid grant" },
        });
        return;
      }
      state.rowRequests.push({ key, grant, proof });
      await route.fulfill({
        status: 200,
        json: buildRowPayload(
          runDir,
          yIndex,
          resolveRowCells(runDir, yIndex, viewerVariant),
        ),
      });
      return;
    }

    if (key.includes("/media/")) {
      const parsed = parseMediaKey(key);
      const expectedProof = parsed
        ? proofFor(
            parsed.runDir,
            parsed.yIndex,
            parsed.xIndex,
            parsed.batchIndex,
          )
        : null;
      const allowedGrants = parsed
        ? [
            grantFor(parsed.runDir),
            grantFor(parsed.runDir, "auth_nsfw"),
          ]
        : [];
      if (
        !parsed ||
        !knownModelRunDirs.has(parsed.runDir) ||
        !hasKnownPlacement(placements, parsed.runDir, parsed.yIndex) ||
        !allowedGrants.includes(grant ?? "") ||
        proof !== expectedProof
      ) {
        state.invalidPrivateRequests.push(route.request().url());
        await route.fulfill({
          status: 403,
          json: { error: "invalid grant or proof" },
        });
        return;
      }
      state.mediaRequests.push({ key, grant, proof });
      await route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: buildPrivateSvg(key),
      });
      return;
    }

    await route.fulfill({ status: 404, json: { error: "not found" } });
  });

  return { state, models, placements };
}

function resolveBaseUrl(baseURL: string | undefined): string {
  return baseURL ?? `http://localhost:${process.env.E2E_PORT ?? "3100"}`;
}

function getMockSupabaseProjectRef(): string {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return "127";
  return new URL(supabaseUrl).hostname.split(".")[0] || "127";
}

function buildMockAuthState() {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const timestamp = new Date(nowSeconds * 1000).toISOString();
  const user = {
    id: "e2e-task30-mock-user",
    aud: "authenticated",
    role: "authenticated",
    email: "task30-mock@example.com",
    email_confirmed_at: timestamp,
    phone: "",
    confirmed_at: timestamp,
    last_sign_in_at: timestamp,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "Task30 Mock", name: "Task30 Mock" },
    identities: [],
    created_at: timestamp,
    updated_at: timestamp,
    is_anonymous: false,
  };
  const session = {
    access_token: "mock-access-token",
    token_type: "bearer",
    expires_in: 60 * 60 * 24 * 365,
    expires_at: nowSeconds + 60 * 60 * 24 * 365,
    refresh_token: "mock-refresh-token",
    user,
  };
  return {
    user,
    session,
    storageKey: `sb-${getMockSupabaseProjectRef()}-auth-token`,
  };
}

async function installMockAuthCookie(page: Page, baseURL: string | undefined) {
  const { session, storageKey } = buildMockAuthState();
  const domain = new URL(resolveBaseUrl(baseURL)).hostname;
  const encoded = `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`;
  await page.context().addCookies([
    {
      name: storageKey,
      value: encoded,
      domain,
      path: "/",
      expires: -1,
      httpOnly: false,
      secure: false,
      sameSite: "Lax",
    },
  ]);
  await page.route(/\/auth\/v1\/user(?:\?.*)?$/, async (route) => {
    const origin = route.request().headers()["origin"];
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": origin ?? "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
        },
      });
      return;
    }
    const { user } = buildMockAuthState();
    await route.fulfill({
      status: 200,
      headers: {
        "access-control-allow-origin": origin ?? "*",
        "content-type": "application/json",
      },
      body: JSON.stringify(user),
    });
  });
}

async function broadcastMockAuthSession(page: Page) {
  const { session, storageKey } = buildMockAuthState();
  await page.evaluate(
    ({ key, payload }) =>
      new Promise<void>((resolve) => {
        const channel = new BroadcastChannel(key);
        channel.postMessage({ event: "SIGNED_IN", session: payload });
        window.setTimeout(() => {
          channel.close();
          resolve();
        }, 20);
      }),
    { key: storageKey, payload: session },
  );
}

async function gotoLoggedIn(page: Page, path: string, ready: Locator) {
  await page.goto(path);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await ready.isVisible().catch(() => false)) return;
    await broadcastMockAuthSession(page);
    await page.waitForTimeout(100);
  }
  await expect(ready).toBeVisible();
}

async function waitForAnimationFrames(page: Page, frames = 2) {
  await page.evaluate(
    (frameCount) =>
      new Promise<void>((resolve) => {
        let remaining = frameCount;
        const step = () => {
          remaining -= 1;
          if (remaining <= 0) {
            resolve();
            return;
          }
          window.requestAnimationFrame(step);
        };
        window.requestAnimationFrame(step);
      }),
    frames,
  );
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  await expect
    .poll(
      async () => {
        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        if (metrics.scrollWidth <= metrics.innerWidth + 1) return "ok";
        return `${metrics.scrollWidth}>${metrics.innerWidth}`;
      },
      { message: `${label}: documentElement 不应横向溢出`, timeout: 5_000 },
    )
    .toBe("ok");
}

async function expectTouchTargetAtLeast44(locator: Locator, label: string) {
  await expect(locator, `${label} 应可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.width, `${label} 宽度不足 44px`).toBeGreaterThanOrEqual(43.5);
  expect(box!.height, `${label} 高度不足 44px`).toBeGreaterThanOrEqual(43.5);
}

async function expectCompactTouchTarget(locator: Locator, label: string) {
  await expect(locator, `${label} 应可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.width, `${label} 宽度不足 36px`).toBeGreaterThanOrEqual(35.5);
  expect(box!.height, `${label} 高度不足 36px`).toBeGreaterThanOrEqual(35.5);
}

async function expectNoCjkText(locator: Locator, label: string) {
  const text = await locator.innerText();
  expect(text, `${label} 不应包含中文残留: ${text}`).not.toMatch(CJK_RE);
}

async function expectTargetInsideScrollContainer(
  container: Locator,
  target: Locator,
  label: string,
) {
  const [containerBox, targetBox] = await Promise.all([
    container.boundingBox(),
    target.boundingBox(),
  ]);
  expect(containerBox, `${label}: 容器不可见`).not.toBeNull();
  expect(targetBox, `${label}: 目标不可见`).not.toBeNull();
  expect(targetBox!.y, `${label}: 目标顶部被裁剪`).toBeGreaterThanOrEqual(
    containerBox!.y - 1,
  );
  expect(
    targetBox!.y + targetBox!.height,
    `${label}: 目标底部被裁剪`,
  ).toBeLessThanOrEqual(containerBox!.y + containerBox!.height + 1);
  expect(targetBox!.x, `${label}: 目标左侧被裁剪`).toBeGreaterThanOrEqual(
    containerBox!.x - 1,
  );
  expect(
    targetBox!.x + targetBox!.width,
    `${label}: 目标右侧被裁剪`,
  ).toBeLessThanOrEqual(containerBox!.x + containerBox!.width + 1);
}

function expectViewerWithoutModelDetailControls(page: Page) {
  return Promise.all([
    expect(page.getByTestId("viewer-axis-switch")).toHaveCount(0),
    expect(page.getByTestId("viewer-axis-scene")).toHaveCount(0),
    expect(page.getByTestId("viewer-axis-artist")).toHaveCount(0),
    expect(page.getByTestId("viewer-info-toggle")).toHaveCount(0),
    expect(page.getByTestId("viewer-info-panel")).toHaveCount(0),
  ]);
}

async function expectMediaRequest(
  mocks: { state: FavoritesMockState },
  item: {
    runDir: string;
    yIndex: number;
    xIndex: number;
    batchIndex: number;
    variant: "thumb" | "display";
    viewerVariant?: ViewerVariant;
  },
) {
  const key = expectedMediaKey(
    item.runDir,
    item.yIndex,
    item.xIndex,
    item.batchIndex,
    item.variant,
  );
  const expectedProof = proofFor(
    item.runDir,
    item.yIndex,
    item.xIndex,
    item.batchIndex,
  );
  const expectedGrant = grantFor(
    item.runDir,
    item.viewerVariant ?? "auth_sfw",
  );
  await expect
    .poll(
      () =>
        mocks.state.mediaRequests.some(
          (request) =>
            request.key === key &&
            request.grant === expectedGrant &&
            request.proof === expectedProof,
        ),
      {
        message: `应请求 ${key} 且携带 grant ${expectedGrant} 与 item 级 proof ${expectedProof}`,
        timeout: 10_000,
      },
    )
    .toBe(true);
}

async function expectViewerDisplayLoaded(
  mocks: { state: FavoritesMockState },
  dialog: Locator,
  item: {
    runDir: string;
    yIndex: number;
    xIndex: number;
    batchIndex: number;
    viewerVariant?: ViewerVariant;
  },
) {
  const key = expectedMediaKey(
    item.runDir,
    item.yIndex,
    item.xIndex,
    item.batchIndex,
    "display",
  );
  await expectMediaRequest(mocks, { ...item, variant: "display" });
  const displayImg = dialog.locator("img").last();
  await expect(displayImg, `display 图片应完成加载: ${key}`).toHaveClass(
    /opacity-100/,
    { timeout: 10_000 },
  );
  await expect
    .poll(
      () =>
        displayImg
          .evaluate(
            (element) =>
              element instanceof HTMLImageElement &&
              element.complete &&
              element.naturalWidth > 0,
          )
          .catch(() => false),
      { message: `display 图片应真实解码完成: ${key}`, timeout: 10_000 },
    )
    .toBe(true);
}

function expectPrivateRequestsValid(mocks: { state: FavoritesMockState }) {
  expect(mocks.state.invalidPrivateRequests).toEqual([]);
  for (const request of [
    ...mocks.state.rowRequests,
    ...mocks.state.mediaRequests,
  ]) {
    expect(request.grant, `私有请求缺少 grant: ${request.key}`).toBeTruthy();
    const runDir = request.key.match(/^runs\/([^/]+)\//)?.[1] ?? "";
    const rowVariant = request.key.match(
      /\/rows\/(auth_sfw|auth_nsfw)\//,
    )?.[1] as ViewerVariant | undefined;
    if (rowVariant) {
      expect(request.grant, `私有请求 grant 不匹配: ${request.key}`).toBe(
        grantFor(runDir, rowVariant),
      );
    } else {
      expect(
        [grantFor(runDir), grantFor(runDir, "auth_nsfw")],
        `私有媒体请求 grant 不匹配: ${request.key}`,
      ).toContain(request.grant);
    }
  }
  for (const request of mocks.state.mediaRequests) {
    const parsed = parseMediaKey(request.key);
    expect(parsed, `无法解析私有媒体 key: ${request.key}`).not.toBeNull();
    expect(
      request.proof,
      `私有媒体请求 proof 应为 item 级精确值: ${request.key}`,
    ).toBe(
      proofFor(
        parsed!.runDir,
        parsed!.yIndex,
        parsed!.xIndex,
        parsed!.batchIndex,
      ),
    );
  }
  expect(
    mocks.state.mediaRequests.some((request) => request.proof !== null),
    "应存在已通过 proof 校验的私有媒体请求",
  ).toBe(true);
}

function pairCard(page: Page, styleKey: string): Locator {
  return page.locator(
    `[data-testid="favorites-mobile-card"][data-style-key="${styleKey}"]`,
  );
}

function pairSlot(
  page: Page,
  styleKey: string,
  slot: "left" | "right",
): Locator {
  return page.locator(
    `[data-testid="favorites-pair-slot"][data-style-key="${styleKey}"][data-pair-slot="${slot}"]`,
  );
}

function matrixFrame(page: Page, styleKey: string, runDir: string): Locator {
  return page.locator(
    `[data-testid="comparison-image-frame"][data-style-key="${styleKey}"][data-run-dir="${runDir}"]`,
  );
}

function matrixModelHeader(page: Page, runDir: string): Locator {
  return page.locator(
    `[data-testid="comparison-matrix-model-header"][data-run-dir="${runDir}"]`,
  );
}

async function openPairMode(page: Page, locale: Locale = "zh", touch = true) {
  const button = page
    .getByTestId("favorites-mobile-mode-bar")
    .getByRole("button", { name: LOCALE_COPY[locale].pairMode, exact: true });
  await expect(button).toBeVisible();
  if (touch) await button.tap();
  else await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByTestId("favorites-mobile-pair-selector"),
  ).toBeVisible();
  await expect(
    page.getByTestId("favorites-pair-model-a-trigger"),
  ).toBeVisible();
}

async function openMatrixMode(page: Page, locale: Locale = "zh", touch = true) {
  const button = page
    .getByTestId("favorites-mobile-mode-bar")
    .getByRole("button", { name: LOCALE_COPY[locale].matrixMode, exact: true });
  await expect(button).toBeVisible();
  if (touch) await button.tap();
  else await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("comparison-matrix-scroll")).toBeVisible();
}

async function selectSyncMode(
  page: Page,
  locale: Locale,
  mode: "cell" | "column" | "all",
  touch = true,
) {
  const label =
    mode === "cell"
      ? LOCALE_COPY[locale].syncCell
      : mode === "column"
        ? LOCALE_COPY[locale].syncColumn
        : LOCALE_COPY[locale].syncAll;
  const radio = page
    .getByTestId("comparison-sync-controls")
    .getByRole("radio", { name: label, exact: true });
  await expect(radio).toBeVisible();
  if (touch) await radio.tap();
  else await radio.click();
  await expect(radio).toHaveAttribute("aria-checked", "true");
}

async function expectPairSlotPresentation(
  page: Page,
  options: {
    styleKey: string;
    slot: "left" | "right";
    runDir: string;
    modelName: string;
    yIndex: number;
    label: string;
    locale: Locale;
    sceneX: 0 | 1;
    sceneText: string;
  },
) {
  const {
    styleKey,
    slot,
    runDir,
    modelName,
    yIndex,
    label,
    locale,
    sceneX,
    sceneText,
  } = options;
  const slotLocator = pairSlot(page, styleKey, slot);
  await expect(slotLocator).toHaveAttribute("data-run-dir", runDir);
  await expect(slotLocator).toHaveAttribute("data-style-key", styleKey);
  const line = yIndex + 1;
  const modelLink = slotLocator.getByTestId("favorites-pair-model-name");
  await expect(modelLink).toHaveText(modelName);
  await expect(modelLink).toHaveAttribute(
    "href",
    `/${locale}/models/${runDir}`,
  );
  const badge = slotLocator.getByTestId("favorites-pair-line-badge");
  await expect(badge).toHaveText(
    locale === "zh" ? `第 ${line} 行` : `Row ${line}`,
  );
  const jumpLink = slotLocator.getByTestId("favorites-pair-jump-link");
  const jumpLabel =
    locale === "zh"
      ? `跳转到 ${modelName} 的第 ${line} 行`
      : `Jump to row ${line} in ${modelName}`;
  await expect(jumpLink).toHaveAttribute(
    "href",
    `/${locale}/models/${runDir}#${line}`,
  );
  await expect(jumpLink).toHaveAttribute("aria-label", jumpLabel);
  const sceneLabel = slotLocator.getByTestId("favorites-pair-scene-label");
  await expect(sceneLabel).toHaveAttribute("data-scene-x", String(sceneX));
  await expect(sceneLabel).toHaveText(sceneText);
  const trigger = slotLocator.getByTestId("favorites-pair-image-trigger");
  const triggerLabel =
    locale === "zh"
      ? `打开全屏查看：${label}（${modelName}）`
      : `Open fullscreen image: ${label} (${modelName})`;
  await expect(trigger).toHaveAttribute("aria-label", triggerLabel);
  const image = slotLocator.getByTestId("run-grid-image");
  await expect(image).toHaveAttribute("alt", `${label} × ${modelName}`);
  await expect(image).toHaveClass(/opacity-100/, { timeout: 10_000 });
  await expect(image).toHaveAttribute("src", /^blob:/);
}

async function expectPairCardSceneStates(
  page: Page,
  styleKey: string,
  expected: {
    left: { x: string; text: string; counter: string };
    right: { x: string; text: string; counter: string };
  },
) {
  for (const slot of ["left", "right"] as const) {
    const slotLocator = pairSlot(page, styleKey, slot);
    const sceneLabel = slotLocator.getByTestId("favorites-pair-scene-label");
    await expect(sceneLabel).toHaveAttribute("data-scene-x", expected[slot].x);
    await expect(sceneLabel).toHaveText(expected[slot].text);
    await expect(
      slotLocator.getByTestId("favorites-pair-slide-counter"),
    ).toHaveText(expected[slot].counter);
  }
}

async function focusByTab(page: Page, target: Locator, maxPresses = 160) {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  for (let attempt = 0; attempt < maxPresses; attempt += 1) {
    await page.keyboard.press("Tab");
    const focused = await target
      .evaluate((element) => element === document.activeElement)
      .catch(() => false);
    if (focused) return true;
  }
  return false;
}

async function expectVisibleFocusIndicator(locator: Locator, label: string) {
  const info = await locator.evaluate((element) => {
    const style = window.getComputedStyle(element);
    const hasOutline =
      style.outlineStyle !== "none" &&
      Number.parseFloat(style.outlineWidth || "0") > 0;
    const hasBoxShadow =
      style.boxShadow !== "none" && style.boxShadow.trim() !== "";
    return {
      focusVisible: element.matches(":focus-visible"),
      hasIndicator: hasOutline || hasBoxShadow,
    };
  });
  expect(info.focusVisible, `${label} 应匹配 :focus-visible`).toBe(true);
  expect(info.hasIndicator, `${label} 应有可见焦点指示`).toBe(true);
}

async function expectHelpPopoverContent(
  page: Page,
  locale: Locale,
  viaTouch: boolean,
) {
  const copy = LOCALE_COPY[locale];
  const trigger = page.getByTestId("comparison-sync-help-trigger");
  await expect(trigger).toBeVisible();
  if (viaTouch) await trigger.tap();
  else await trigger.click();
  const content = page.getByTestId("comparison-sync-help-content");
  await expect(content).toBeVisible();
  await expect(content).toContainText(copy.helpTitle);
  await expect(content).toContainText(copy.helpDescriptionNeedle);
  await expectNoHorizontalOverflow(page, `${locale} 同步帮助 Popover 打开时`);
  // 点击打开后移开鼠标不应关闭（证明不依赖 hover）。
  await page.mouse.move(2, 2);
  await waitForAnimationFrames(page, 2);
  await expect(content).toBeVisible();
  const closeButton = page.getByTestId("comparison-sync-help-close");
  await expect(closeButton).toBeVisible();
  await expect(closeButton).toHaveAttribute("aria-label", copy.helpClose);
  if (viaTouch) await closeButton.tap();
  else await closeButton.click();
  await expect(content).toBeHidden();
}

async function expectHelpPopoverKeyboard(page: Page, locale: Locale) {
  const trigger = page.getByTestId("comparison-sync-help-trigger");
  const focused = await focusByTab(page, trigger);
  expect(focused, "Tab 应能将焦点移动到帮助按钮").toBe(true);
  await expectVisibleFocusIndicator(trigger, "帮助按钮");
  await page.keyboard.press("Enter");
  const content = page.getByTestId("comparison-sync-help-content");
  await expect(content).toBeVisible();
  await expect(content).toContainText(LOCALE_COPY[locale].helpTitle);
  await page.keyboard.press("Escape");
  await expect(content).toBeHidden();
  await expect(trigger).toBeFocused();
}

test.describe("task 30: mobile cross-model pair comparison", () => {
  test.use({
    viewport: MOBILE_VIEWPORT,
    hasTouch: true,
    isMobile: true,
  });

  test("双模型并排对比：默认 Alpha/Beta、同场景并排、模型归属与图片私有请求严格对应，可打开全屏查看器并恢复滚动与焦点", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const mocks = await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await expect
      .poll(() => mocks.state.sliceRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    const sliceStartIndex = mocks.state.sliceRequests.length;

    await openPairMode(page, "zh", true);
    await expect
      .poll(
        () =>
          mocks.state.sliceRequests.length > sliceStartIndex &&
          mocks.state.sliceRequests
            .slice(sliceStartIndex)
            .every(
              (request) =>
                request.run_dirs.length === 2 &&
                request.run_dirs[0] === RUN_ALPHA &&
                request.run_dirs[1] === RUN_BETA,
            ),
        {
          message: "双模型模式 slice 请求应只包含 Alpha 与 Beta",
          timeout: 10_000,
        },
      )
      .toBe(true);

    const triggerA = page.getByTestId("favorites-pair-model-a-trigger");
    const triggerB = page.getByTestId("favorites-pair-model-b-trigger");
    await expect(triggerA).toContainText("Model Alpha");
    await expect(triggerB).toContainText("Model Beta");

    // 并排布局：左右槽在同一行且宽度一致
    const leftSlot = pairSlot(page, "colA:0", "left");
    const rightSlot = pairSlot(page, "colA:0", "right");
    const [leftBox, rightBox] = await Promise.all([
      leftSlot.boundingBox(),
      rightSlot.boundingBox(),
    ]);
    expect(leftBox).not.toBeNull();
    expect(rightBox).not.toBeNull();
    expect(Math.abs(leftBox!.y - rightBox!.y)).toBeLessThanOrEqual(1);
    expect(leftBox!.x + leftBox!.width).toBeLessThanOrEqual(rightBox!.x + 1);
    expect(Math.abs(leftBox!.width - rightBox!.width)).toBeLessThanOrEqual(2);

    // 每张收藏左右两槽并排展示同一 SFW 场景（x=0），行号由 0-based y_index + 1 得出
    await expect(pairCard(page, "colA:0")).toContainText(SHARED_LABEL);
    await expect(pairCard(page, "colA:0")).not.toContainText("隐藏场景");
    await expectPairSlotPresentation(page, {
      styleKey: "colA:0",
      slot: "left",
      runDir: RUN_ALPHA,
      modelName: "Model Alpha",
      yIndex: 4,
      label: SHARED_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectPairSlotPresentation(page, {
      styleKey: "colA:0",
      slot: "right",
      runDir: RUN_BETA,
      modelName: "Model Beta",
      yIndex: 19,
      label: SHARED_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "0", text: "暖阳街景", counter: "1/2" },
      right: { x: "0", text: "暖阳街景", counter: "1/2" },
    });

    await expectPairSlotPresentation(page, {
      styleKey: "colA:7",
      slot: "left",
      runDir: RUN_ALPHA,
      modelName: "Model Alpha",
      yIndex: 2,
      label: SNAPSHOT_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectPairSlotPresentation(page, {
      styleKey: "colA:7",
      slot: "right",
      runDir: RUN_BETA,
      modelName: "Model Beta",
      yIndex: 0,
      label: SNAPSHOT_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });

    // 同文本不同 style_key 必须按各自 style_key 匹配 y_index（colB:0: 12 / 6 行）
    await expectPairSlotPresentation(page, {
      styleKey: "colB:0",
      slot: "left",
      runDir: RUN_ALPHA,
      modelName: "Model Alpha",
      yIndex: 11,
      label: SHARED_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectPairSlotPresentation(page, {
      styleKey: "colB:0",
      slot: "right",
      runDir: RUN_BETA,
      modelName: "Model Beta",
      yIndex: 5,
      label: SHARED_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });

    // 媒体请求按各自 run_dir + y_index + item proof 精确对应
    await expectMediaRequest(mocks, {
      runDir: RUN_ALPHA,
      yIndex: 4,
      xIndex: 0,
      batchIndex: 0,
      variant: "thumb",
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_BETA,
      yIndex: 19,
      xIndex: 0,
      batchIndex: 0,
      variant: "thumb",
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_ALPHA,
      yIndex: 2,
      xIndex: 0,
      batchIndex: 0,
      variant: "thumb",
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_BETA,
      yIndex: 0,
      xIndex: 0,
      batchIndex: 0,
      variant: "thumb",
    });
    expect(
      mocks.state.mediaRequests.some(
        (request) =>
          request.key.startsWith(`runs/${RUN_ALPHA}/media/0-4/`) ||
          request.key.startsWith(`runs/${RUN_BETA}/media/0-19/`),
      ),
      "左右槽媒体请求应命中各自模型与行号",
    ).toBe(true);
    expectPrivateRequestsValid(mocks);

    // 打开全屏查看器（从第 1 张卡左槽 Alpha 图片进入）
    const scroll = page.getByTestId("favorites-mobile-scroll");
    const alphaTrigger = pairSlot(page, "colA:0", "left").getByTestId(
      "favorites-pair-image-trigger",
    );
    await scroll.evaluate((element) => {
      element.scrollTop = 200;
    });
    await waitForAnimationFrames(page, 3);
    const scrollTopBefore = await scroll.evaluate(
      (element) => element.scrollTop,
    );
    expect(scrollTopBefore, "打开查看器前页面应有滚动偏移").toBeGreaterThan(
      120,
    );
    await expectTargetInsideScrollContainer(
      scroll,
      alphaTrigger,
      "双模型左槽图片触发按钮",
    );

    await alphaTrigger.tap();
    const dialog = page.getByTestId("favorites-fullscreen-viewer");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-viewer-source", "favorites");
    await expectViewerWithoutModelDetailControls(page);
    await expect(page.getByTestId("viewer-indicator")).toHaveText(/1\s*\/\s*2/);
    await expect(dialog).toContainText("Model Alpha");
    await expect(dialog).toContainText("暖阳街景");
    const viewerJumpLink = dialog.locator('a[href="/zh/models/run-alpha#5"]');
    await expect(viewerJumpLink).toBeVisible();
    await expect(viewerJumpLink).toContainText("前往模型第 5 行");
    await expect(dialog.locator("img").first()).toBeVisible();
    await expectViewerDisplayLoaded(mocks, dialog, {
      runDir: RUN_ALPHA,
      yIndex: 4,
      xIndex: 0,
      batchIndex: 0,
    });

    await page.getByTestId("viewer-close-btn").tap();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => {
        const currentTop = await scroll.evaluate(
          (element) => element.scrollTop,
        );
        return Math.abs(currentTop - scrollTopBefore);
      })
      .toBeLessThanOrEqual(2);
    await expect(alphaTrigger).toBeFocused();

    // Escape 路径同样恢复滚动与焦点
    await alphaTrigger.tap();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => {
        const currentTop = await scroll.evaluate(
          (element) => element.scrollTop,
        );
        return Math.abs(currentTop - scrollTopBefore);
      })
      .toBeLessThanOrEqual(2);
    await expect(alphaTrigger).toBeFocused();

    // 双模型模式下所有 slice 请求均只含选中的两个模型且排除进行中评测
    for (const request of mocks.state.sliceRequests.slice(sliceStartIndex)) {
      expect(request.run_dirs).toEqual([RUN_ALPHA, RUN_BETA]);
      expect(request.run_dirs).not.toContain(RUN_WIP);
    }
    for (const request of mocks.state.sliceRequests) {
      expect(request.run_dirs).not.toContain(RUN_WIP);
    }
    expectPrivateRequestsValid(mocks);
  });

  test("多模型切换、历史缺 status 数据兼容、进行中禁用、互换与自动互换", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const mocks = await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await openPairMode(page, "zh", true);
    await expect(
      pairSlot(page, "colA:0", "left").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });

    // 打开左槽模型菜单：Model WIP 禁用且带「评测中」徽章
    const triggerA = page.getByTestId("favorites-pair-model-a-trigger");
    const triggerB = page.getByTestId("favorites-pair-model-b-trigger");
    await triggerA.tap();
    const wipItem = page.getByRole("menuitemcheckbox", {
      name: /Model WIP/,
    });
    await expect(wipItem).toBeVisible();
    expect(
      await wipItem.evaluate((element) =>
        element.hasAttribute("data-disabled"),
      ),
      "Model WIP 应为禁用菜单项",
    ).toBe(true);
    await expect(wipItem).toHaveAttribute("aria-checked", "false");
    await expect(
      wipItem.getByTestId("comparison-model-status-badge"),
    ).toHaveText("评测中");
    await expect(
      page.getByRole("menuitemcheckbox", { name: /Model Alpha/ }),
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(wipItem).toBeHidden();
    await expect(triggerA).toContainText("Model Alpha");

    // 右槽切换到缺 status 的历史模型 Gamma
    const beforeGamma = mocks.state.sliceRequests.length;
    await triggerB.tap();
    const gammaItem = page.getByRole("menuitemcheckbox", {
      name: /Model Gamma/,
    });
    await expect(gammaItem).toBeVisible();
    await gammaItem.click();
    await expect(triggerB).toContainText("Model Gamma");
    await expect
      .poll(
        () =>
          mocks.state.sliceRequests
            .slice(beforeGamma)
            .some(
              (request) =>
                request.run_dirs.includes(RUN_GAMMA) &&
                request.run_dirs.includes(RUN_ALPHA) &&
                !request.run_dirs.includes(RUN_WIP),
            ),
        {
          message: "切换右槽到 Gamma 应立即发起含 run-gamma 的 slice 请求",
          timeout: 10_000,
        },
      )
      .toBe(true);
    for (const request of mocks.state.sliceRequests.slice(beforeGamma)) {
      expect(request.run_dirs).not.toContain(RUN_WIP);
    }

    await expectPairSlotPresentation(page, {
      styleKey: "colA:0",
      slot: "right",
      runDir: RUN_GAMMA,
      modelName: "Model Gamma",
      yIndex: 7,
      label: SHARED_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectPairSlotPresentation(page, {
      styleKey: "colA:7",
      slot: "right",
      runDir: RUN_GAMMA,
      modelName: "Model Gamma",
      yIndex: 11,
      label: SNAPSHOT_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_GAMMA,
      yIndex: 7,
      xIndex: 0,
      batchIndex: 0,
      variant: "thumb",
    });

    // 互换：左右模型、行号与图片精准互换
    const leftImage = pairSlot(page, "colA:0", "left").getByTestId(
      "run-grid-image",
    );
    const rightImage = pairSlot(page, "colA:0", "right").getByTestId(
      "run-grid-image",
    );
    await expect(leftImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(rightImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
    const srcBeforeSwap = {
      left: await leftImage.getAttribute("src"),
      right: await rightImage.getAttribute("src"),
    };
    expect(srcBeforeSwap.left).toMatch(/^blob:/);
    expect(srcBeforeSwap.right).toMatch(/^blob:/);
    expect(srcBeforeSwap.left).not.toBe(srcBeforeSwap.right);

    await page.getByTestId("favorites-pair-swap-button").tap();
    await expect(triggerA).toContainText("Model Gamma");
    await expect(triggerB).toContainText("Model Alpha");
    await expectPairSlotPresentation(page, {
      styleKey: "colA:0",
      slot: "left",
      runDir: RUN_GAMMA,
      modelName: "Model Gamma",
      yIndex: 7,
      label: SHARED_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectPairSlotPresentation(page, {
      styleKey: "colA:0",
      slot: "right",
      runDir: RUN_ALPHA,
      modelName: "Model Alpha",
      yIndex: 4,
      label: SHARED_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectPairSlotPresentation(page, {
      styleKey: "colA:7",
      slot: "left",
      runDir: RUN_GAMMA,
      modelName: "Model Gamma",
      yIndex: 11,
      label: SNAPSHOT_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectPairSlotPresentation(page, {
      styleKey: "colA:7",
      slot: "right",
      runDir: RUN_ALPHA,
      modelName: "Model Alpha",
      yIndex: 2,
      label: SNAPSHOT_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expect
      .poll(() => leftImage.getAttribute("src"), { timeout: 10_000 })
      .toBe(srcBeforeSwap.right);
    await expect
      .poll(() => rightImage.getAttribute("src"), { timeout: 10_000 })
      .toBe(srcBeforeSwap.left);

    // 在左槽选择当前右槽模型 Alpha：自动互换，绝不出现左右同一模型
    await triggerA.tap();
    await page.getByRole("menuitemcheckbox", { name: /Model Alpha/ }).click();
    await expect(triggerA).toContainText("Model Alpha");
    await expect(triggerB).toContainText("Model Gamma");
    await expectPairSlotPresentation(page, {
      styleKey: "colA:0",
      slot: "left",
      runDir: RUN_ALPHA,
      modelName: "Model Alpha",
      yIndex: 4,
      label: SHARED_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expectPairSlotPresentation(page, {
      styleKey: "colA:0",
      slot: "right",
      runDir: RUN_GAMMA,
      modelName: "Model Gamma",
      yIndex: 7,
      label: SHARED_LABEL,
      locale: "zh",
      sceneX: 0,
      sceneText: "暖阳街景",
    });
    await expect(pairSlot(page, "colA:0", "left")).toHaveAttribute(
      "data-run-dir",
      RUN_ALPHA,
    );
    await expect(pairSlot(page, "colA:0", "right")).toHaveAttribute(
      "data-run-dir",
      RUN_GAMMA,
    );
    expect(
      await pairSlot(page, "colA:0", "left").getAttribute("data-run-dir"),
    ).not.toBe(
      await pairSlot(page, "colA:0", "right").getAttribute("data-run-dir"),
    );
    expect(mocks.state.sliceRequests.length).toBeGreaterThan(0);
    for (const request of mocks.state.sliceRequests) {
      expect(request.run_dirs).not.toContain(RUN_WIP);
    }
    expectPrivateRequestsValid(mocks);
  });

  test("同步规则 all/column/cell 在双模型并排模式下准确联动，帮助 Popover 支持触摸与键盘", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const mocks = await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await openPairMode(page, "zh", true);
    await expect(
      pairSlot(page, "colA:0", "left").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(
      pairSlot(page, "colA:0", "right").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(
      pairSlot(page, "colA:7", "left").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(
      pairSlot(page, "colA:7", "right").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });

    // 初始全部为场景 1（x=0）
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "0", text: "暖阳街景", counter: "1/2" },
      right: { x: "0", text: "暖阳街景", counter: "1/2" },
    });
    await expectPairCardSceneStates(page, "colA:7", {
      left: { x: "0", text: "暖阳街景", counter: "1/2" },
      right: { x: "0", text: "暖阳街景", counter: "1/2" },
    });

    // all：点击第 1 张卡片左槽「下一张」→ 所有槽同步到场景 2
    await selectSyncMode(page, "zh", "all", true);
    await pairSlot(page, "colA:0", "left")
      .getByTestId("favorites-pair-next-slide")
      .tap();
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "1", text: "霓虹夜巷", counter: "2/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });
    await expectPairCardSceneStates(page, "colA:7", {
      left: { x: "1", text: "霓虹夜巷", counter: "2/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });

    // column：切到整列后点击第 1 张卡左槽「上一张」→ 左列切回场景 1，右列保持场景 2
    await selectSyncMode(page, "zh", "column", true);
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "1", text: "霓虹夜巷", counter: "2/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });
    await pairSlot(page, "colA:0", "left")
      .getByTestId("favorites-pair-prev-slide")
      .tap();
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "0", text: "暖阳街景", counter: "1/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });
    await expectPairCardSceneStates(page, "colA:7", {
      left: { x: "0", text: "暖阳街景", counter: "1/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });

    // cell：切到单张后点击第 1 张卡左槽「下一张」→ 仅该格变为场景 2
    await selectSyncMode(page, "zh", "cell", true);
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "0", text: "暖阳街景", counter: "1/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });
    await pairSlot(page, "colA:0", "left")
      .getByTestId("favorites-pair-next-slide")
      .tap();
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "1", text: "霓虹夜巷", counter: "2/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });
    await expectPairCardSceneStates(page, "colA:7", {
      left: { x: "0", text: "暖阳街景", counter: "1/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });

    // 移动端帮助 Popover：触摸打开、说明文本可见、关闭
    await expectHelpPopoverContent(page, "zh", true);
    // 键盘：Tab 聚焦（可见焦点）、Enter 打开、Escape 关闭并恢复焦点
    await expectHelpPopoverKeyboard(page, "zh");

    for (const request of mocks.state.sliceRequests) {
      expect(request.run_dirs).not.toContain(RUN_WIP);
    }
    expectPrivateRequestsValid(mocks);
  });
});

test.describe("task 30: desktop sync help popover at 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("桌面端 1440×900 帮助 Popover 支持点击与键盘开关、替代 hover-only HoverCard", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const mocks = await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("comparison-matrix-scroll"),
    );
    await expect(page.getByTestId("comparison-matrix-scroll")).toBeVisible();
    await expect(
      page.getByTestId("comparison-image-frame").first(),
    ).toBeVisible({ timeout: 10_000 });

    await expectHelpPopoverContent(page, "zh", false);
    await expectHelpPopoverKeyboard(page, "zh");
    await expectNoHorizontalOverflow(page, "桌面端帮助 Popover");
    expect(mocks.state.invalidPrivateRequests).toEqual([]);
  });
});

test.describe("task 30: mobile full comparison matrix", () => {
  test.use({
    viewport: MOBILE_VIEWPORT,
    hasTouch: true,
    isMobile: true,
  });

  async function verifyMobileMatrix(
    page: Page,
    baseURL: string | undefined,
    viewport: { width: number; height: number },
  ) {
    await page.setViewportSize(viewport);
    const mocks = await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await openMatrixMode(page, "zh", true);
    const matrix = page.getByTestId("comparison-matrix-scroll");
    await expect(matrix).toBeVisible();
    await expect(
      page.getByTestId("comparison-image-frame").first(),
    ).toBeVisible({ timeout: 10_000 });
    await expectNoHorizontalOverflow(
      page,
      `移动端完整矩阵 ${viewport.width}x${viewport.height}`,
    );

    // 局部横向滚动存在且可滚动，不撑宽整页
    const initialMetrics = await matrix.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      scrollLeft: element.scrollLeft,
    }));
    expect(
      initialMetrics.scrollWidth,
      "矩阵容器应具备局部横向溢出",
    ).toBeGreaterThan(initialMetrics.clientWidth);
    const maxScrollLeft =
      initialMetrics.scrollWidth - initialMetrics.clientWidth;
    expect(maxScrollLeft).toBeGreaterThan(0);
    await matrix.evaluate((element) => {
      element.scrollLeft = 176;
    });
    await waitForAnimationFrames(page, 4);
    expect(
      await matrix.evaluate((element) => element.scrollLeft),
      "矩阵容器应可横向滚动",
    ).toBeGreaterThan(0);
    await expectNoHorizontalOverflow(
      page,
      `移动端完整矩阵横向滚动后 ${viewport.width}x${viewport.height}`,
    );

    // 全部 5 个已完结列均可通过横向滚动渲染（含缺 status 的 Gamma），绝无 WIP
    const seenHeaders = new Map<string, string>();
    const scrollOffsets = [
      0,
      Math.round(maxScrollLeft * 0.25),
      Math.round(maxScrollLeft * 0.5),
      Math.round(maxScrollLeft * 0.75),
      maxScrollLeft,
    ];
    for (const offset of scrollOffsets) {
      await matrix.evaluate((element, value) => {
        element.scrollLeft = value;
      }, offset);
      await waitForAnimationFrames(page, 4);
      await page.waitForTimeout(80);
      const headers = page.getByTestId("comparison-matrix-model-header");
      const count = await headers.count();
      for (let index = 0; index < count; index += 1) {
        const header = headers.nth(index);
        const runDir = await header.getAttribute("data-run-dir");
        if (runDir) seenHeaders.set(runDir, await header.innerText());
      }
      expect(
        await page
          .locator(
            '[data-testid="comparison-matrix-model-header"][data-run-dir="run-wip"]',
          )
          .count(),
        "矩阵不应渲染进行中评测列",
      ).toBe(0);
    }
    expect(new Set(seenHeaders.keys())).toEqual(new Set(COMPLETE_RUN_DIRS));
    expect(seenHeaders.get(RUN_GAMMA)).toContain("Model Gamma");
    expect(seenHeaders.get(RUN_ALPHA)).toContain("暖阳街景");
    expect(page.getByTestId("comparison-matrix-scroll")).not.toContainText(
      "Model WIP",
    );

    // 回到最左，测试矩阵多模型菜单：WIP 禁用 + 徽章，取消/恢复已完结列
    await matrix.evaluate((element) => {
      element.scrollLeft = 0;
      element.scrollTop = 0;
    });
    await waitForAnimationFrames(page, 4);
    const menuTrigger = page.getByTestId(
      "favorites-mobile-matrix-model-menu-trigger",
    );
    await expect(menuTrigger).toContainText("显示 5 个模型");
    await menuTrigger.tap();
    const matrixWipItem = page.getByRole("menuitemcheckbox", {
      name: /Model WIP/,
    });
    await expect(matrixWipItem).toBeVisible();
    expect(
      await matrixWipItem.evaluate((element) =>
        element.hasAttribute("data-disabled"),
      ),
      "矩阵模型菜单中 Model WIP 应为禁用项",
    ).toBe(true);
    await expect(matrixWipItem).toHaveAttribute("aria-checked", "false");
    await expect(
      matrixWipItem.getByTestId("comparison-model-status-badge"),
    ).toHaveText("评测中");
    const betaMenuItem = page.getByRole("menuitemcheckbox", {
      name: /Model Beta/,
    });
    await expect(betaMenuItem).toHaveAttribute("aria-checked", "true");
    await betaMenuItem.click();
    await expect(betaMenuItem).toHaveAttribute("aria-checked", "false");
    await expect(menuTrigger).toContainText("显示 4 个模型");
    await expect(matrixModelHeader(page, RUN_BETA)).toHaveCount(0);
    await betaMenuItem.click();
    await expect(betaMenuItem).toHaveAttribute("aria-checked", "true");
    await expect(menuTrigger).toContainText("显示 5 个模型");
    await expect(matrixModelHeader(page, RUN_BETA)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(matrixWipItem).toBeHidden();

    // 打开矩阵图片查看器，关闭后恢复矩阵 scrollTop/scrollLeft 与触发焦点
    await matrix.evaluate((element) => {
      element.scrollLeft = 0;
      element.scrollTop = 0;
    });
    await waitForAnimationFrames(page, 4);
    const betaRow2Trigger = matrixFrame(page, "colA:7", RUN_BETA).getByTestId(
      "favorites-matrix-image-trigger",
    );
    await expect(betaRow2Trigger).toBeVisible({ timeout: 10_000 });
    await betaRow2Trigger.evaluate((element) => {
      const container = document.querySelector<HTMLElement>(
        '[data-testid="comparison-matrix-scroll"]',
      );
      if (!container) throw new Error("comparison-matrix-scroll not found");
      const containerRect = container.getBoundingClientRect();
      const targetRect = element.getBoundingClientRect();
      const targetTopInContent =
        targetRect.top - containerRect.top + container.scrollTop;
      container.scrollLeft = 176;
      container.scrollTop = Math.max(0, Math.round(targetTopInContent) - 12);
    });
    await waitForAnimationFrames(page, 4);
    await page.waitForTimeout(100);
    await expectTargetInsideScrollContainer(
      matrix,
      betaRow2Trigger,
      "矩阵 Beta 第 2 行图片触发按钮",
    );
    const beforeOpen = await matrix.evaluate((element) => ({
      top: element.scrollTop,
      left: element.scrollLeft,
    }));
    expect(beforeOpen.left, "矩阵打开查看器前应已横向滚动").toBeGreaterThan(0);
    expect(beforeOpen.top, "矩阵打开查看器前应已纵向滚动").toBeGreaterThan(30);
    await betaRow2Trigger.tap();
    const dialog = page.getByTestId("favorites-fullscreen-viewer");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-viewer-source", "favorites");
    await expectViewerWithoutModelDetailControls(page);
    await expect(page.getByTestId("viewer-indicator")).toHaveText(/1\s*\/\s*2/);
    await expect(dialog).toContainText("Model Beta");
    await expect(dialog).toContainText("暖阳街景");
    const viewerJumpLink = dialog.locator('a[href="/zh/models/run-beta#1"]');
    await expect(viewerJumpLink).toBeVisible();
    await expectViewerDisplayLoaded(mocks, dialog, {
      runDir: RUN_BETA,
      yIndex: 0,
      xIndex: 0,
      batchIndex: 0,
    });
    await page.getByTestId("viewer-close-btn").tap();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => {
        const current = await matrix.evaluate((element) => ({
          top: element.scrollTop,
          left: element.scrollLeft,
        }));
        return (
          Math.abs(current.top - beforeOpen.top) +
          Math.abs(current.left - beforeOpen.left)
        );
      })
      .toBeLessThanOrEqual(2);
    await expect(betaRow2Trigger).toBeFocused();

    // 移动端完整矩阵同步切换（all）有效且列头场景描述随图更新
    await matrix.evaluate((element) => {
      element.scrollLeft = 0;
      element.scrollTop = 0;
    });
    await waitForAnimationFrames(page, 4);
    await selectSyncMode(page, "zh", "all", true);
    const alphaHeader = matrixModelHeader(page, RUN_ALPHA);
    const betaHeader = matrixModelHeader(page, RUN_BETA);
    await expect(alphaHeader).toContainText("暖阳街景");
    await expect(betaHeader).toContainText("暖阳街景");
    const alphaFrame = matrixFrame(page, "colA:0", RUN_ALPHA);
    const betaFrame = matrixFrame(page, "colA:0", RUN_BETA);
    await expect(
      alphaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("1 / 2");
    await expect(
      betaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("1 / 2");
    await alphaFrame.getByTestId("favorites-matrix-next-slide").tap();
    await expect(
      alphaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("2 / 2");
    await expect(
      betaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("2 / 2");
    await expect(alphaHeader).toContainText("霓虹夜巷");
    await expect(betaHeader).toContainText("霓虹夜巷");
    await expectMediaRequest(mocks, {
      runDir: RUN_ALPHA,
      yIndex: 4,
      xIndex: 1,
      batchIndex: 0,
      variant: "thumb",
    });

    for (const request of mocks.state.sliceRequests) {
      expect(request.run_dirs).not.toContain(RUN_WIP);
    }
    expectPrivateRequestsValid(mocks);
  }

  test("390×844 完整矩阵：局部横滚、多模型选择、同步列头更新与查看器滚动恢复", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    await verifyMobileMatrix(page, baseURL, { width: 390, height: 844 });
  });

  test("320×568 完整矩阵：局部横滚、多模型选择、同步列头更新与查看器滚动恢复", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    await verifyMobileMatrix(page, baseURL, { width: 320, height: 568 });
  });
});

test.describe("task 30: shared comparison data contract limits", () => {
  test.use({
    viewport: MOBILE_VIEWPORT,
    hasTouch: true,
    isMobile: true,
  });

  test("目录 keyset cursor 40 与分页加载、slice 上限 40 style_keys / 12 run_dirs 且排除进行中评测", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const dataset = buildContractDataset();
    const mocks = await installFavoritesMocks(page, {
      models: dataset.models,
      favorites: dataset.firstPage,
      nextCursor: dataset.cursor,
      nextPages: {
        [dataset.cursor]: {
          favorites: dataset.secondPage,
          next_cursor: null,
        },
      },
      placements: dataset.placements,
    });
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await openMatrixMode(page, "zh", true);
    const matrix = page.getByTestId("comparison-matrix-scroll");
    await expect(matrix).toBeVisible();
    await expect(page.getByTestId("favorites-mobile-summary")).toHaveText(
      "40 条收藏 · 14 个已完结评测",
    );
    await expect
      .poll(() => mocks.state.catalogRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    const firstCatalogRequest = mocks.state.catalogRequests[0];
    expect(firstCatalogRequest.cursor).toBeNull();
    expect(firstCatalogRequest.limit).not.toBeNull();
    expect(firstCatalogRequest.limit!).toBeLessThanOrEqual(40);
    expect(firstCatalogRequest.limit!).toBeGreaterThan(0);

    const decodedCursor = JSON.parse(
      Buffer.from(dataset.cursor, "base64url").toString("utf8"),
    ) as { created_at?: unknown; style_key?: unknown };
    expect(decodedCursor.style_key).toBe(dataset.favorites[39].style_key);
    expect(decodedCursor.created_at).toBe(dataset.favorites[39].created_at);

    const loadMore = page.getByRole("button", {
      name: LOCALE_COPY.zh.loadMore,
      exact: true,
    });
    await expect(loadMore).toBeVisible();
    await loadMore.tap();
    await expect
      .poll(() => mocks.state.catalogRequests.length, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(2);
    const cursorRequest = mocks.state.catalogRequests.find(
      (request) => request.cursor !== null,
    );
    expect(cursorRequest, "加载更多应携带 cursor 请求下一页").toBeTruthy();
    expect(cursorRequest!.cursor).toBe(dataset.cursor);
    expect(cursorRequest!.limit).not.toBeNull();
    expect(cursorRequest!.limit!).toBeLessThanOrEqual(40);
    await expect(page.getByTestId("favorites-mobile-summary")).toHaveText(
      "45 条收藏 · 14 个已完结评测",
    );
    await expect(loadMore).toBeHidden();

    // 横向滚动触发后续模型窗口的 slice 请求
    const metrics = await matrix.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    const maxScrollLeft = metrics.scrollWidth - metrics.clientWidth;
    expect(maxScrollLeft).toBeGreaterThan(0);
    await matrix.evaluate(
      (element, left) => {
        element.scrollLeft = left;
      },
      Math.round(maxScrollLeft * 0.5),
    );
    await waitForAnimationFrames(page, 4);
    await matrix.evaluate((element, left) => {
      element.scrollLeft = left;
    }, maxScrollLeft);
    await expect
      .poll(
        () =>
          mocks.state.sliceRequests.some((request) =>
            request.run_dirs.includes("run-contract-13"),
          ),
        { message: "横向滚动到末尾应请求后续模型窗口", timeout: 10_000 },
      )
      .toBe(true);

    // 矩阵模型菜单包含 14 个已完结 + 1 个禁用进行中模型
    const menuTrigger = page.getByTestId(
      "favorites-mobile-matrix-model-menu-trigger",
    );
    await menuTrigger.tap();
    const allMenuItems = page.getByRole("menuitemcheckbox");
    await expect(allMenuItems).toHaveCount(15);
    const contractWipItem = page.getByRole("menuitemcheckbox", {
      name: /Contract Model WIP/,
    });
    await expect(contractWipItem).toBeVisible();
    expect(
      await contractWipItem.evaluate((element) =>
        element.hasAttribute("data-disabled"),
      ),
    ).toBe(true);
    await expect(
      contractWipItem.getByTestId("comparison-model-status-badge"),
    ).toHaveText("评测中");
    await expect(
      page.getByRole("menuitemcheckbox", { name: /Contract Model 00/ }),
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(contractWipItem).toBeHidden();

    for (const request of mocks.state.catalogRequests) {
      expect(request.limit, "所有目录请求 limit 必须存在").not.toBeNull();
      expect(request.limit!).toBeGreaterThan(0);
      expect(request.limit!).toBeLessThanOrEqual(40);
    }
    expect(mocks.state.sliceRequests.length).toBeGreaterThan(0);
    for (const request of mocks.state.sliceRequests) {
      expect(
        request.style_keys.length,
        "slice style_keys 不能为空",
      ).toBeGreaterThan(0);
      expect(
        request.style_keys.length,
        "slice style_keys 不得超过 40",
      ).toBeLessThanOrEqual(40);
      expect(
        request.run_dirs.length,
        "slice run_dirs 不能为空",
      ).toBeGreaterThan(0);
      expect(
        request.run_dirs.length,
        "slice run_dirs 不得超过 12",
      ).toBeLessThanOrEqual(12);
      expect(request.run_dirs).not.toContain("run-contract-wip");
      for (const runDir of request.run_dirs) {
        expect(
          dataset.completeRunDirs.has(runDir),
          `slice 不应请求非已完结模型 ${runDir}`,
        ).toBe(true);
      }
      for (const styleKey of request.style_keys) {
        expect(styleKey).toMatch(/^contract:\d+$/);
      }
    }
    expectPrivateRequestsValid(mocks);
  });
});

test.describe("task 30: bilingual, eight viewports, zoom, keyboard and desktop", () => {
  test("八视口 × 中英文：移动 pair/matrix 无整页横向溢出、英文无中文残留、触控热区 ≥44px；宽屏桌面矩阵不含进行中且帮助 Popover 可点击", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(320_000);
    const mocks = await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);

    for (const locale of ["zh", "en"] as const) {
      const copy = LOCALE_COPY[locale];
      for (const viewport of EIGHT_VIEWPORTS) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });
        const mobileLayout = viewport.width < 768;
        const ready = mobileLayout
          ? page.getByTestId("favorites-mobile-scroll")
          : page.getByTestId("comparison-matrix-scroll");
        await gotoLoggedIn(page, `/${locale}/favorites`, ready);
        await expect(ready).toBeVisible();
        await expectNoHorizontalOverflow(
          page,
          `${locale} 收藏主页 ${viewport.name}`,
        );

        if (mobileLayout) {
          const modeBar = page.getByTestId("favorites-mobile-mode-bar");
          const singleModeButton = modeBar.getByRole("button", {
            name: copy.singleMode,
            exact: true,
          });
          const pairModeButton = modeBar.getByRole("button", {
            name: copy.pairMode,
            exact: true,
          });
          const matrixModeButton = modeBar.getByRole("button", {
            name: copy.matrixMode,
            exact: true,
          });
          for (const [button, label] of [
            [singleModeButton, "单模型模式按钮"],
            [pairModeButton, "双模型模式按钮"],
            [matrixModeButton, "完整矩阵模式按钮"],
          ] as const) {
            await expectTouchTargetAtLeast44(
              button,
              `${locale} ${viewport.name} ${label}`,
            );
          }

          // pair 模式
          await openPairMode(page, locale, false);
          await expectNoHorizontalOverflow(
            page,
            `${locale} 双模型模式 ${viewport.name}`,
          );
          const pairTriggerA = page.getByTestId(
            "favorites-pair-model-a-trigger",
          );
          const pairTriggerB = page.getByTestId(
            "favorites-pair-model-b-trigger",
          );
          const swapButton = page.getByTestId("favorites-pair-swap-button");
          const helpTrigger = page.getByTestId("comparison-sync-help-trigger");
          for (const [control, label] of [
            [pairTriggerA, "模型 A 选择器"],
            [pairTriggerB, "模型 B 选择器"],
            [swapButton, "模型互换按钮"],
            [helpTrigger, "同步帮助按钮"],
          ] as const) {
            await expectTouchTargetAtLeast44(
              control,
              `${locale} ${viewport.name} ${label}`,
            );
          }
          for (const mode of ["cell", "column", "all"] as const) {
            const radio = page
              .getByTestId("comparison-sync-controls")
              .getByRole("radio", {
                name:
                  mode === "cell"
                    ? copy.syncCell
                    : mode === "column"
                      ? copy.syncColumn
                      : copy.syncAll,
                exact: true,
              });
            await expectTouchTargetAtLeast44(
              radio,
              `${locale} ${viewport.name} 同步选项 ${mode}`,
            );
          }
          await expect(
            pairSlot(page, "colA:0", "left").getByTestId(
              "favorites-pair-scene-label",
            ),
          ).toHaveAttribute("data-scene-x", "0", { timeout: 10_000 });
          await expect(
            pairSlot(page, "colA:0", "left").getByTestId(
              "favorites-pair-scene-label",
            ),
          ).toHaveText(copy.scene0);
          await expect(
            pairSlot(page, "colA:0", "right").getByTestId(
              "favorites-pair-scene-label",
            ),
          ).toHaveText(copy.scene0);
          if (locale === "en") {
            await expectNoCjkText(
              page.locator("main"),
              `英文双模型模式 ${viewport.name}`,
            );
          }

          // matrix 模式
          await openMatrixMode(page, locale, false);
          await expectNoHorizontalOverflow(
            page,
            `${locale} 完整矩阵模式 ${viewport.name}`,
          );
          const matrixMenuTrigger = page.getByTestId(
            "favorites-mobile-matrix-model-menu-trigger",
          );
          await expectCompactTouchTarget(
            matrixMenuTrigger,
            `${locale} ${viewport.name} 矩阵模型菜单`,
          );
          const matrixHeader = page.getByTestId("favorites-mobile-header");
          const matrixHeaderBox = await matrixHeader.boundingBox();
          expect(matrixHeaderBox, `${locale} ${viewport.name} 矩阵顶栏缺少 boundingBox`).not.toBeNull();
          expect(
            matrixHeaderBox!.height,
            `${locale} ${viewport.name} 矩阵顶栏应压紧到 100px 以内`,
          ).toBeLessThanOrEqual(100);
          await expect(matrixHeader).not.toContainText(copy.matrixScrollHint);
          await expect(
            page.getByTestId("comparison-in-progress-note"),
          ).toHaveText(copy.inProgressNote);
          await expect(
            page.locator(
              '[data-testid="comparison-matrix-model-header"][data-run-dir="run-wip"]',
            ),
          ).toHaveCount(0);
          await expect(
            page.locator(
              '[data-testid="comparison-image-frame"][data-run-dir="run-wip"]',
            ),
          ).toHaveCount(0);
          await expect(matrixModelHeader(page, RUN_ALPHA)).toContainText(
            copy.scene0,
            { timeout: 10_000 },
          );
          await expect(matrixModelHeader(page, RUN_GAMMA)).toContainText(
            "Model Gamma",
          );
          if (locale === "en") {
            await expectNoCjkText(
              page.locator("main"),
              `英文完整矩阵模式 ${viewport.name}`,
            );
            await expect(matrixModelHeader(page, RUN_ALPHA)).toContainText(
              copy.scene0,
            );
            await expect(matrixModelHeader(page, RUN_ALPHA)).not.toContainText(
              "暖阳街景",
            );
          }
        } else {
          const matrix = page.getByTestId("comparison-matrix-scroll");
          await expect(matrix).toBeVisible();
          await expect(
            page.getByTestId("comparison-in-progress-note"),
          ).toHaveText(copy.inProgressNote);
          await expect(
            page.getByTestId("comparison-image-frame").first(),
          ).toBeVisible({ timeout: 10_000 });
          await expect(
            matrix.locator('a[href*="/models/run-wip"]'),
          ).toHaveCount(0);
          await expect(matrix).not.toContainText("Model WIP");
          await expect(
            matrix.locator('a[href$="/models/run-alpha"]'),
          ).toBeVisible();
          await expect(
            matrix.locator('a[href$="/models/run-gamma"]'),
          ).toBeVisible();
          await expectNoHorizontalOverflow(
            page,
            `${locale} 桌面矩阵 ${viewport.name}`,
          );

          // Popover 帮助可点击打开/关闭
          const helpTrigger = page.getByTestId("comparison-sync-help-trigger");
          await expect(helpTrigger).toBeVisible();
          await helpTrigger.click();
          const content = page.getByTestId("comparison-sync-help-content");
          await expect(content).toBeVisible();
          await expect(content).toContainText(copy.helpTitle);
          await expect(content).toContainText(copy.helpDescriptionNeedle);
          await expectNoHorizontalOverflow(
            page,
            `${locale} 桌面帮助 Popover ${viewport.name}`,
          );
          await page.getByTestId("comparison-sync-help-close").click();
          await expect(content).toBeHidden();
          if (locale === "en") {
            await expectNoCjkText(matrix, `英文桌面矩阵 ${viewport.name}`);
          }
        }
        for (const request of mocks.state.sliceRequests) {
          expect(request.run_dirs).not.toContain(RUN_WIP);
        }
      }
    }
    expectPrivateRequestsValid(mocks);
  });

  test.describe("mobile zoom and keyboard accessibility", () => {
    test.use({
      viewport: MOBILE_VIEWPORT,
      hasTouch: true,
      isMobile: true,
    });

    test("文本缩放 125% 下 320×568 与 390×844 的 pair/matrix 模式无横向溢出且高频控件可见可达", async ({
      page,
      baseURL,
    }) => {
      test.setTimeout(180_000);
      await installFavoritesMocks(page);
      await installMockAuthCookie(page, baseURL);

      const cases = [
        { width: 320, height: 568 },
        { width: 390, height: 844 },
      ] as const;
      for (const viewport of cases) {
        await page.setViewportSize(viewport);
        await gotoLoggedIn(
          page,
          "/zh/favorites",
          page.getByTestId("favorites-mobile-scroll"),
        );
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "125%";
        });
        await waitForAnimationFrames(page, 3);
        await expectNoHorizontalOverflow(
          page,
          `文本缩放 125% 初始 ${viewport.width}x${viewport.height}`,
        );

        await openPairMode(page, "zh", true);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "125%";
        });
        await waitForAnimationFrames(page, 3);
        await expectNoHorizontalOverflow(
          page,
          `文本缩放 125% 双模型 ${viewport.width}x${viewport.height}`,
        );
        await expect(
          pairSlot(page, "colA:0", "left").getByTestId(
            "favorites-pair-scene-label",
          ),
        ).toHaveAttribute("data-scene-x", "0", { timeout: 10_000 });

        const pairControls: Array<[Locator, string]> = [
          [
            page
              .getByTestId("favorites-mobile-mode-bar")
              .getByRole("button", { name: "双模型对比", exact: true }),
            "双模型模式按钮",
          ],
          [page.getByTestId("favorites-pair-model-a-trigger"), "模型 A 选择器"],
          [page.getByTestId("favorites-pair-model-b-trigger"), "模型 B 选择器"],
          [page.getByTestId("favorites-pair-swap-button"), "模型互换按钮"],
          [page.getByTestId("comparison-sync-help-trigger"), "同步帮助按钮"],
        ];
        for (const [control, label] of pairControls) {
          await expect(control, `${label} 应可见`).toBeVisible();
          const box = await control.boundingBox();
          expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
          expect(box!.x, `${label} 左侧超出视口`).toBeGreaterThanOrEqual(-1);
          expect(
            box!.x + box!.width,
            `${label} 右侧超出视口`,
          ).toBeLessThanOrEqual(viewport.width + 1);
          await expectTouchTargetAtLeast44(
            control,
            `${label} ${viewport.width}x${viewport.height} 125%`,
          );
        }
        const syncAllRadio = page
          .getByTestId("comparison-sync-controls")
          .getByRole("radio", { name: "全部", exact: true });
        await expect(syncAllRadio).toBeVisible();
        await expectTouchTargetAtLeast44(
          syncAllRadio,
          `同步选项全部 ${viewport.width}x${viewport.height} 125%`,
        );

        await openMatrixMode(page, "zh", true);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "125%";
        });
        await waitForAnimationFrames(page, 3);
        await expectNoHorizontalOverflow(
          page,
          `文本缩放 125% 完整矩阵 ${viewport.width}x${viewport.height}`,
        );
        const matrixMenuTrigger = page.getByTestId(
          "favorites-mobile-matrix-model-menu-trigger",
        );
        await expect(matrixMenuTrigger).toBeVisible();
        const matrixMenuBox = await matrixMenuTrigger.boundingBox();
        expect(matrixMenuBox).not.toBeNull();
        expect(matrixMenuBox!.x).toBeGreaterThanOrEqual(-1);
        expect(matrixMenuBox!.x + matrixMenuBox!.width).toBeLessThanOrEqual(
          viewport.width + 1,
        );
        await expectTouchTargetAtLeast44(
          matrixMenuTrigger,
          `矩阵模型菜单 ${viewport.width}x${viewport.height} 125%`,
        );
        const matrixHelpTrigger = page.getByTestId(
          "comparison-sync-help-trigger",
        );
        await expect(matrixHelpTrigger).toBeVisible();
        await expectTouchTargetAtLeast44(
          matrixHelpTrigger,
          `矩阵帮助按钮 ${viewport.width}x${viewport.height} 125%`,
        );
        const matrixSyncAll = page
          .getByTestId("comparison-sync-controls")
          .getByRole("radio", { name: "全部", exact: true });
        await expect(matrixSyncAll).toBeVisible();
        await expectTouchTargetAtLeast44(
          matrixSyncAll,
          `矩阵同步选项全部 ${viewport.width}x${viewport.height} 125%`,
        );
        const matrixModeButton = page
          .getByTestId("favorites-mobile-mode-bar")
          .getByRole("button", { name: "完整矩阵", exact: true });
        await expectTouchTargetAtLeast44(
          matrixModeButton,
          `完整矩阵模式按钮 ${viewport.width}x${viewport.height} 125%`,
        );
      }
    });

    test("键盘 Tab 焦点可达性：模式按钮、模型选择器、互换、同步选项与帮助按钮均有可见焦点样式", async ({
      page,
      baseURL,
    }) => {
      test.slow();
      await installFavoritesMocks(page);
      await installMockAuthCookie(page, baseURL);
      await gotoLoggedIn(
        page,
        "/zh/favorites",
        page.getByTestId("favorites-mobile-scroll"),
      );
      await openPairMode(page, "zh", true);
      await expect(
        pairSlot(page, "colA:0", "left").getByTestId("run-grid-image"),
      ).toHaveClass(/opacity-100/, { timeout: 10_000 });

      const collectFocusTargets = async () => {
        await page.evaluate(() => {
          const active = document.activeElement;
          if (active instanceof HTMLElement) active.blur();
        });
        const required = new Set([
          "mode:单模型浏览",
          "mode:双模型对比",
          "mode:完整矩阵",
          "testid:favorites-pair-model-a-trigger",
          "testid:favorites-pair-model-b-trigger",
          "testid:favorites-pair-swap-button",
          "sync:全部",
          "testid:comparison-sync-help-trigger",
        ]);
        const hits = new Map<
          string,
          Array<{ focusVisible: boolean; hasIndicator: boolean }>
        >();
        for (let index = 0; index < 160; index += 1) {
          await page.keyboard.press("Tab");
          const info = await page.evaluate(() => {
            const element = document.activeElement as HTMLElement | null;
            if (!element || element === document.body) return null;
            const style = window.getComputedStyle(element);
            const hasIndicator =
              (style.outlineStyle !== "none" &&
                Number.parseFloat(style.outlineWidth || "0") > 0) ||
              (style.boxShadow !== "none" && style.boxShadow.trim() !== "");
            let key: string | null = null;
            const testId = element.getAttribute("data-testid");
            if (testId) {
              key = `testid:${testId}`;
            } else if (
              element.getAttribute("data-slot") === "toggle-group-item"
            ) {
              const label =
                element.getAttribute("aria-label") ??
                element.textContent?.trim() ??
                "";
              key = `sync:${label}`;
            } else if (
              element.closest('[data-testid="favorites-mobile-mode-bar"]')
            ) {
              key = `mode:${
                element.getAttribute("aria-label") ??
                element.textContent?.trim() ??
                ""
              }`;
            }
            return {
              key,
              focusVisible: element.matches(":focus-visible"),
              hasIndicator,
            };
          });
          if (!info || !info.key) continue;
          if (!required.has(info.key)) continue;
          const entries = hits.get(info.key) ?? [];
          entries.push({
            focusVisible: info.focusVisible,
            hasIndicator: info.hasIndicator,
          });
          hits.set(info.key, entries);
          if ([...required].every((target) => hits.has(target))) break;
        }
        return { required, hits };
      };

      const pairResult = await collectFocusTargets();
      for (const key of pairResult.required) {
        const entries = pairResult.hits.get(key);
        expect(entries, `Tab 应到达 ${key}`).toBeTruthy();
        expect(entries!.length).toBeGreaterThan(0);
        for (const entry of entries!) {
          expect(entry.focusVisible, `${key} 应匹配 :focus-visible`).toBe(true);
          expect(entry.hasIndicator, `${key} 应有可见焦点指示`).toBe(true);
        }
      }

      // 同步切换是 radiogroup 漫游焦点：Tab 到达当前选中项，方向键移动到其余选项
      const syncAllRadio = page
        .getByTestId("comparison-sync-controls")
        .getByRole("radio", { name: "全部", exact: true });
      await syncAllRadio.focus();
      await page.keyboard.press("ArrowLeft");
      const syncColumnRadio = page
        .getByTestId("comparison-sync-controls")
        .getByRole("radio", { name: "整列", exact: true });
      await expect(syncColumnRadio).toBeFocused();
      await expectVisibleFocusIndicator(syncColumnRadio, "同步选项 整列");
      await page.keyboard.press("ArrowLeft");
      const syncCellRadio = page
        .getByTestId("comparison-sync-controls")
        .getByRole("radio", { name: "单张", exact: true });
      await expect(syncCellRadio).toBeFocused();
      await expectVisibleFocusIndicator(syncCellRadio, "同步选项 单张");

      // matrix 模式同样检查矩阵模型菜单等控件
      await openMatrixMode(page, "zh", true);
      await expect(matrixModelHeader(page, RUN_ALPHA)).toContainText(
        "暖阳街景",
        { timeout: 10_000 },
      );
      await page.evaluate(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
      });
      const matrixRequired = new Set([
        "mode:单模型浏览",
        "mode:双模型对比",
        "mode:完整矩阵",
        "sync:全部",
        "testid:comparison-sync-help-trigger",
        "testid:favorites-mobile-matrix-model-menu-trigger",
      ]);
      const matrixHits = new Map<
        string,
        Array<{ focusVisible: boolean; hasIndicator: boolean }>
      >();
      for (let index = 0; index < 160; index += 1) {
        await page.keyboard.press("Tab");
        const info = await page.evaluate(() => {
          const element = document.activeElement as HTMLElement | null;
          if (!element || element === document.body) return null;
          const style = window.getComputedStyle(element);
          const hasIndicator =
            (style.outlineStyle !== "none" &&
              Number.parseFloat(style.outlineWidth || "0") > 0) ||
            (style.boxShadow !== "none" && style.boxShadow.trim() !== "");
          let key: string | null = null;
          const testId = element.getAttribute("data-testid");
          if (testId) {
            key = `testid:${testId}`;
          } else if (
            element.getAttribute("data-slot") === "toggle-group-item"
          ) {
            const label =
              element.getAttribute("aria-label") ??
              element.textContent?.trim() ??
              "";
            key = `sync:${label}`;
          } else if (
            element.closest('[data-testid="favorites-mobile-mode-bar"]')
          ) {
            key = `mode:${
              element.getAttribute("aria-label") ??
              element.textContent?.trim() ??
              ""
            }`;
          }
          return {
            key,
            focusVisible: element.matches(":focus-visible"),
            hasIndicator,
          };
        });
        if (!info || !info.key) continue;
        if (!matrixRequired.has(info.key)) continue;
        const entries = matrixHits.get(info.key) ?? [];
        entries.push({
          focusVisible: info.focusVisible,
          hasIndicator: info.hasIndicator,
        });
        matrixHits.set(info.key, entries);
        if ([...matrixRequired].every((target) => matrixHits.has(target)))
          break;
      }
      for (const key of matrixRequired) {
        const entries = matrixHits.get(key);
        expect(entries, `矩阵模式 Tab 应到达 ${key}`).toBeTruthy();
        expect(entries!.length).toBeGreaterThan(0);
        for (const entry of entries!) {
          expect(entry.focusVisible, `${key} 应匹配 :focus-visible`).toBe(true);
          expect(entry.hasIndicator, `${key} 应有可见焦点指示`).toBe(true);
        }
      }
    });
  });

  test.describe("desktop regression at 1440x900", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("桌面矩阵展示全部已完结列与图片框、1-based 跳转链接准确", async ({
      page,
      baseURL,
    }) => {
      test.slow();
      const mocks = await installFavoritesMocks(page);
      await installMockAuthCookie(page, baseURL);
      const matrix = page.getByTestId("comparison-matrix-scroll");
      await gotoLoggedIn(page, "/zh/favorites", matrix);
      await expect(matrix).toBeVisible();
      await expectNoHorizontalOverflow(page, "桌面收藏主页");
      await expect(page.getByTestId("comparison-in-progress-note")).toHaveText(
        LOCALE_COPY.zh.inProgressNote,
      );
      await expect(matrix).not.toContainText("Model WIP");
      await expect(matrix.locator('a[href*="/models/run-wip"]')).toHaveCount(0);
      for (const runDir of COMPLETE_RUN_DIRS) {
        await expect(
          matrix.locator(`a[href$="/zh/models/${runDir}"]`),
        ).toBeVisible();
      }

      const frames = page.getByTestId("comparison-image-frame");
      await expect(frames).toHaveCount(15);
      await expect(frames.first()).toBeVisible();
      const firstFrameBox = await frames.first().boundingBox();
      expect(firstFrameBox).not.toBeNull();
      expect(firstFrameBox!.width).toBeGreaterThan(190);
      expect(firstFrameBox!.width).toBeLessThan(202);
      expect(firstFrameBox!.height).toBeGreaterThan(285);
      expect(firstFrameBox!.height).toBeLessThan(297);
      await expect(frames.first().getByTestId("run-grid-image")).toHaveClass(
        /opacity-100/,
        { timeout: 10_000 },
      );

      const colA0AlphaLink = frames
        .nth(0)
        .locator('a[href="/zh/models/run-alpha#5"]');
      await expect(colA0AlphaLink).toBeVisible();
      await expect(colA0AlphaLink).toHaveAttribute(
        "aria-label",
        "跳转到 Model Alpha 的第 5 行",
      );
      await expect(colA0AlphaLink).toHaveAttribute(
        "title",
        "跳转到 Model Alpha 的第 5 行",
      );
      const colA0BetaLink = frames
        .nth(1)
        .locator('a[href="/zh/models/run-beta#20"]');
      await expect(colA0BetaLink).toBeVisible();
      await expect(colA0BetaLink).toHaveAttribute(
        "aria-label",
        "跳转到 Model Beta 的第 20 行",
      );
      await expectMediaRequest(mocks, {
        runDir: RUN_ALPHA,
        yIndex: 4,
        xIndex: 0,
        batchIndex: 0,
        variant: "thumb",
      });
      expectPrivateRequestsValid(mocks);
    });
  });
});

test.describe("task 30: review regression coverage", () => {
  test.use({
    viewport: MOBILE_VIEWPORT,
    hasTouch: true,
    isMobile: true,
  });

  test("窗口外列与未进入首屏的收藏在 all→column→cell 同步迁移后维持场景 2", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const favorites: FavoriteFixture[] = Array.from({ length: 9 }, (_, index) => ({
      style_key: `out:${index}`,
      label: `Outside Style ${index}`,
      created_at: new Date(Date.UTC(2026, 3, 20) - index * 60_000).toISOString(),
    }));
    const placements: Record<string, Record<string, number>> = {};
    for (const favorite of favorites) {
      const byRunDir: Record<string, number> = {};
      for (const runDir of COMPLETE_RUN_DIRS) {
        byRunDir[runDir] = Number(favorite.style_key.split(":")[1]);
      }
      placements[favorite.style_key] = byRunDir;
    }
    const mocks = await installFavoritesMocks(page, { favorites, placements });
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await openPairMode(page, "zh", true);
    await expect(
      pairSlot(page, "out:0", "left").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(
      pairSlot(page, "out:0", "right").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });

    await selectSyncMode(page, "zh", "all", true);
    await pairSlot(page, "out:0", "left")
      .getByTestId("favorites-pair-next-slide")
      .tap();
    const sceneTwo = {
      left: { x: "1", text: "霓虹夜巷", counter: "2/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    };
    await expectPairCardSceneStates(page, "out:0", sceneTwo);
    await selectSyncMode(page, "zh", "column", true);
    await expectPairCardSceneStates(page, "out:0", sceneTwo);
    await selectSyncMode(page, "zh", "cell", true);
    await expectPairCardSceneStates(page, "out:0", sceneTwo);

    const mobileScroll = page.getByTestId("favorites-mobile-scroll");
    await mobileScroll.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await waitForAnimationFrames(page, 4);
    await expect(
      pairSlot(page, "out:7", "left").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(
      pairSlot(page, "out:7", "right").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expectPairCardSceneStates(page, "out:7", sceneTwo);
    await expectPairCardSceneStates(page, "out:8", sceneTwo);

    await openMatrixMode(page, "zh", true);
    const matrix = page.getByTestId("comparison-matrix-scroll");
    await expect(matrix).toBeVisible();
    await expect(
      matrixFrame(page, "out:0", RUN_ALPHA),
    ).toBeVisible({ timeout: 10_000 });

    await matrix.evaluate((element) => {
      element.scrollLeft = 0;
      element.scrollTop = element.scrollHeight;
    });
    await waitForAnimationFrames(page, 4);
    const lateRowFrame = matrixFrame(page, "out:7", RUN_ALPHA);
    await expect(lateRowFrame).toHaveAttribute("data-scene-x", "1", {
      timeout: 10_000,
    });
    await expect(
      lateRowFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("2 / 2");

    await matrix.evaluate((element) => {
      element.scrollTop = 0;
      element.scrollLeft = element.scrollWidth - element.clientWidth;
    });
    await waitForAnimationFrames(page, 4);
    const outsideColumnFrame = matrixFrame(page, "out:0", RUN_EPSILON);
    await expect(outsideColumnFrame).toBeVisible({ timeout: 10_000 });
    await expect(outsideColumnFrame).toHaveAttribute("data-scene-x", "1");
    await expect(
      outsideColumnFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("2 / 2");

    await selectSyncMode(page, "zh", "column", true);
    await expect(matrixModelHeader(page, RUN_EPSILON)).toContainText(
      "霓虹夜巷",
    );
    await matrix.evaluate((element) => {
      element.scrollLeft = 0;
    });
    await waitForAnimationFrames(page, 4);
    const leftColumnFrame = matrixFrame(page, "out:0", RUN_ALPHA);
    await expect(leftColumnFrame).toBeVisible({ timeout: 10_000 });
    await expect(leftColumnFrame).toHaveAttribute("data-scene-x", "1");
    await expect(
      leftColumnFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("2 / 2");
    await expect(matrixModelHeader(page, RUN_ALPHA)).toContainText("霓虹夜巷");

    expectPrivateRequestsValid(mocks);
  });

  test("非对称 batch、缺失场景与乱序 row cells 按场景对齐而不静默回退", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const favorites: FavoriteFixture[] = [
      {
        style_key: "asym:0",
        label: "Asymmetric Style",
        created_at: "2026-04-06T00:00:00.000Z",
      },
    ];
    const placements: Record<string, Record<string, number>> = {
      "asym:0": {
        [RUN_ALPHA]: 0,
        [RUN_BETA]: 0,
        [RUN_GAMMA]: 0,
        [RUN_DELTA]: 0,
        [RUN_EPSILON]: 0,
      },
    };
    const mocks = await installFavoritesMocks(page, {
      favorites,
      placements,
      rowCellsFor: (runDir, _yIndex, viewerVariant) => {
        if (runDir === RUN_ALPHA) {
          return viewerVariant === "auth_nsfw"
            ? [
                { x_index: 0, batch_indexes: [0, 1] },
                { x_index: 1, batch_indexes: [0] },
                { x_index: 2, batch_indexes: [0] },
              ]
            : [
                { x_index: 0, batch_indexes: [0, 1] },
                { x_index: 1, batch_indexes: [0] },
              ];
        }
        if (runDir === RUN_BETA) {
          return viewerVariant === "auth_nsfw"
            ? [
                { x_index: 1, batch_indexes: [0] },
                { x_index: 2, batch_indexes: [0] },
              ]
            : [{ x_index: 1, batch_indexes: [0] }];
        }
        if (runDir === RUN_GAMMA) {
          return viewerVariant === "auth_nsfw"
            ? [
                { x_index: 1, batch_indexes: [0] },
                { x_index: 0, batch_indexes: [0] },
                { x_index: 2, batch_indexes: [0] },
              ]
            : [
                { x_index: 1, batch_indexes: [0] },
                { x_index: 0, batch_indexes: [0] },
              ];
        }
        return defaultRowCells(viewerVariant);
      },
    });
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await openPairMode(page, "zh", true);
    await page.getByTestId("favorites-pair-model-b-trigger").tap();
    await page.getByRole("menuitemcheckbox", { name: /Model Gamma/ }).click();
    await expect(
      page.getByTestId("favorites-pair-model-b-trigger"),
    ).toContainText("Model Gamma");

    const leftSlot = pairSlot(page, "asym:0", "left");
    const rightSlot = pairSlot(page, "asym:0", "right");
    await expect(leftSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    await expect(rightSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    await expectPairCardSceneStates(page, "asym:0", {
      left: { x: "0", text: "暖阳街景", counter: "1/2" },
      right: { x: "0", text: "暖阳街景", counter: "1/2" },
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_ALPHA,
      yIndex: 0,
      xIndex: 0,
      batchIndex: 0,
      variant: "thumb",
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_GAMMA,
      yIndex: 0,
      xIndex: 0,
      batchIndex: 0,
      variant: "thumb",
    });

    await leftSlot.getByTestId("favorites-pair-next-slide").tap();
    await expectPairCardSceneStates(page, "asym:0", {
      left: { x: "1", text: "霓虹夜巷", counter: "2/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_ALPHA,
      yIndex: 0,
      xIndex: 1,
      batchIndex: 0,
      variant: "thumb",
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_GAMMA,
      yIndex: 0,
      xIndex: 1,
      batchIndex: 0,
      variant: "thumb",
    });
    expect(
      mocks.state.mediaRequests.some((request) =>
        request.key.startsWith(`runs/${RUN_ALPHA}/media/0-0/batch1/`),
      ),
      "场景 2 不应错配到模型 A 场景 1 的第 2 个 batch",
    ).toBe(false);

    await leftSlot.getByTestId("favorites-pair-prev-slide").tap();
    await expectPairCardSceneStates(page, "asym:0", {
      left: { x: "0", text: "暖阳街景", counter: "1/2" },
      right: { x: "0", text: "暖阳街景", counter: "1/2" },
    });
    await page.getByTestId("favorites-pair-model-b-trigger").tap();
    await page.getByRole("menuitemcheckbox", { name: /Model Beta/ }).click();
    await expect(
      page.getByTestId("favorites-pair-model-b-trigger"),
    ).toContainText("Model Beta");

    const betaSlot = pairSlot(page, "asym:0", "right");
    await expect(betaSlot.locator('[data-state="missing"]')).toContainText(
      "暂无图片",
      { timeout: 10_000 },
    );
    await expect(
      betaSlot.getByTestId("favorites-pair-scene-label"),
    ).toHaveAttribute("data-scene-x", "0");
    await expect(
      betaSlot.getByTestId("favorites-pair-scene-label"),
    ).toHaveText("暖阳街景");
    await expect(
      betaSlot.getByTestId("favorites-pair-image-trigger"),
    ).toHaveCount(0);
    await expect(betaSlot.getByTestId("favorites-pair-prev-slide")).toBeVisible();
    await expect(betaSlot.getByTestId("favorites-pair-next-slide")).toBeVisible();
    await expect(
      betaSlot.getByTestId("favorites-pair-slide-counter"),
    ).toHaveText("1/2");
    expect(
      mocks.state.mediaRequests.some((request) =>
        request.key.startsWith(`runs/${RUN_BETA}/media/1-0/`),
      ),
      "模型 B 缺失场景 1 时不应静默展示场景 2 图片",
    ).toBe(false);
    await expect(leftSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
    );

    await leftSlot.getByTestId("favorites-pair-next-slide").tap();
    await expectPairCardSceneStates(page, "asym:0", {
      left: { x: "1", text: "霓虹夜巷", counter: "2/2" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/2" },
    });
    await expect(betaSlot.getByTestId("favorites-pair-image-trigger")).toBeVisible(
      { timeout: 10_000 },
    );
    await expect(betaSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    await expectMediaRequest(mocks, {
      runDir: RUN_BETA,
      yIndex: 0,
      xIndex: 1,
      batchIndex: 0,
      variant: "thumb",
    });
    expectPrivateRequestsValid(mocks);
  });

  test("移动矩阵最右列切 pair 再切回 matrix 的首次 slice 请求回到最左列窗口", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const mocks = await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await openMatrixMode(page, "zh", true);
    const matrix = page.getByTestId("comparison-matrix-scroll");
    await expect(matrix).toBeVisible();
    await expect(
      matrixFrame(page, "colA:0", RUN_ALPHA),
    ).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(() => mocks.state.sliceRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    await matrix.evaluate((element) => {
      element.scrollLeft = element.scrollWidth - element.clientWidth;
    });
    await waitForAnimationFrames(page, 4);
    await expect
      .poll(() => matrix.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);

    await openPairMode(page, "zh", true);
    await expect(
      pairSlot(page, "colA:0", "left").getByTestId("run-grid-image"),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect
      .poll(
        () => {
          const last = mocks.state.sliceRequests.at(-1);
          return (
            last !== undefined &&
            last.run_dirs.length === 2 &&
            last.run_dirs[0] === RUN_ALPHA &&
            last.run_dirs[1] === RUN_BETA
          );
        },
        { message: "pair 模式的 slice 请求应在标记前完成记录", timeout: 10_000 },
      )
      .toBe(true);
    await waitForAnimationFrames(page, 2);

    const beforeReturn = mocks.state.sliceRequests.length;
    await openMatrixMode(page, "zh", true);
    await expect
      .poll(() => mocks.state.sliceRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(beforeReturn);
    const returnedRequests = mocks.state.sliceRequests.slice(beforeReturn);
    const firstReturnMatrixSlice = returnedRequests[0];
    expect(firstReturnMatrixSlice.run_dirs).toEqual([
      RUN_ALPHA,
      RUN_BETA,
      RUN_GAMMA,
    ]);
    const matrixAgain = page.getByTestId("comparison-matrix-scroll");
    await expect(matrixAgain).toBeVisible();
    expect(await matrixAgain.evaluate((element) => element.scrollLeft)).toBe(0);
    await expect(matrixModelHeader(page, RUN_ALPHA)).toBeVisible({
      timeout: 10_000,
    });
    expectPrivateRequestsValid(mocks);
  });

  test("SFW 切 NSFW 使用 auth_nsfw grant 展示第 3 场景且迟到的旧 SFW 响应不会覆盖", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const gate = createDeferredGate();
    const mocks = await installFavoritesMocks(page, { sfwSliceGate: gate });
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await expect(
      page.getByTestId("favorites-mobile-image-trigger").first(),
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByTestId("run-grid-image").first(),
    ).toHaveClass(/opacity-100/, { timeout: 10_000 });

    mocks.state.holdNextSfwSlice = true;
    await openPairMode(page, "zh", true);
    await expect
      .poll(() => mocks.state.heldSfwSliceCount, { timeout: 10_000 })
      .toBe(1);

    await page.getByRole("button", { name: "用户菜单" }).click();
    const nsfwItem = page.getByRole("menuitemcheckbox", {
      name: "显示 NSFW",
    });
    await expect(nsfwItem).toBeVisible();
    await nsfwItem.click();
    await expect
      .poll(() => mocks.state.nsfwPreferencePatches.length, { timeout: 10_000 })
      .toBe(1);
    expect(mocks.state.nsfwPreferencePatches[0]).toEqual({ show_nsfw: true });
    await expect
      .poll(
        () =>
          mocks.state.sliceRequests.some(
            (request) =>
              request.viewer_variant === "auth_nsfw" &&
              request.run_dirs.includes(RUN_ALPHA) &&
              request.run_dirs.includes(RUN_BETA),
          ),
        { message: "切换 NSFW 后应发起 auth_nsfw slice 请求", timeout: 10_000 },
      )
      .toBe(true);

    const leftSlot = pairSlot(page, "colA:0", "left");
    await expect
      .poll(
        () =>
          mocks.state.rowRequests.some(
            (request) =>
              request.key.includes("/rows/auth_nsfw/4.json") &&
              request.grant === grantFor(RUN_ALPHA, "auth_nsfw"),
          ),
        { message: "NSFW 行请求应使用 auth_nsfw 视图与 grant", timeout: 10_000 },
      )
      .toBe(true);
    await expect(
      leftSlot.getByTestId("favorites-pair-image-trigger"),
    ).toBeVisible({ timeout: 10_000 });
    await expect(leftSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "0", text: "暖阳街景", counter: "1/3" },
      right: { x: "0", text: "暖阳街景", counter: "1/3" },
    });

    await leftSlot.getByTestId("favorites-pair-next-slide").tap();
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "1", text: "霓虹夜巷", counter: "2/3" },
      right: { x: "1", text: "霓虹夜巷", counter: "2/3" },
    });
    await leftSlot.getByTestId("favorites-pair-next-slide").tap();
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "2", text: "隐藏场景", counter: "3/3" },
      right: { x: "2", text: "隐藏场景", counter: "3/3" },
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_ALPHA,
      yIndex: 4,
      xIndex: 2,
      batchIndex: 0,
      variant: "thumb",
      viewerVariant: "auth_nsfw",
    });
    await expect(leftSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    expect(
      mocks.state.rowRequests.some(
        (request) =>
          request.key.includes("/rows/auth_nsfw/4.json") &&
          request.grant === grantFor(RUN_ALPHA, "auth_nsfw"),
      ),
    ).toBe(true);

    gate.release();
    await waitForAnimationFrames(page, 4);
    await page.waitForTimeout(400);
    await expectPairCardSceneStates(page, "colA:0", {
      left: { x: "2", text: "隐藏场景", counter: "3/3" },
      right: { x: "2", text: "隐藏场景", counter: "3/3" },
    });
    await expect(leftSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
    );
    expectPrivateRequestsValid(mocks);
  });

  test("空 x_columns legacy 模型在 pair 与 matrix 中共享场景并集，缺失场景明确显示暂无图片", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const favorites: FavoriteFixture[] = [
      {
        style_key: "legacy:0",
        label: "Legacy Style",
        created_at: "2026-04-06T00:00:00.000Z",
      },
    ];
    const models: ModelFixture[] = [
      {
        run_dir: RUN_ALPHA,
        name: "Model Alpha",
        created_at: "2026-01-01T00:00:00.000Z",
        published_at: "2026-03-01T00:00:00.000Z",
        status: "complete",
        x_columns: [],
      },
      {
        run_dir: RUN_BETA,
        name: "Model Beta",
        created_at: "2026-01-02T00:00:00.000Z",
        published_at: "2026-02-01T00:00:00.000Z",
        status: "complete",
        x_columns: [],
      },
    ];
    const placements: Record<string, Record<string, number>> = {
      "legacy:0": {
        [RUN_ALPHA]: 0,
        [RUN_BETA]: 0,
      },
    };
    const mocks = await installFavoritesMocks(page, {
      models,
      favorites,
      placements,
      rowCellsFor: (runDir) => {
        if (runDir === RUN_ALPHA) {
          return [
            { x_index: 1, batch_indexes: [0] },
            { x_index: 0, batch_indexes: [0] },
          ];
        }
        if (runDir === RUN_BETA) {
          return [{ x_index: 1, batch_indexes: [0] }];
        }
        return [];
      },
    });
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );

    await openPairMode(page, "zh", true);
    const alphaSlot = pairSlot(page, "legacy:0", "left");
    const betaSlot = pairSlot(page, "legacy:0", "right");
    await expect(alphaSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    await expect(
      alphaSlot.getByTestId("favorites-pair-scene-label"),
    ).toHaveAttribute("data-scene-x", "0");
    await expect(
      betaSlot.getByTestId("favorites-pair-scene-label"),
    ).toHaveAttribute("data-scene-x", "0");
    await expect(alphaSlot.getByTestId("favorites-pair-slide-counter")).toHaveText(
      "1/2",
    );
    await expect(
      betaSlot.getByTestId("favorites-pair-slide-counter"),
    ).toHaveText("1/2");
    await expect(betaSlot.locator('[data-state="missing"]')).toContainText(
      "暂无图片",
      { timeout: 10_000 },
    );
    await expect(
      betaSlot.getByTestId("favorites-pair-image-trigger"),
    ).toHaveCount(0);
    expect(
      mocks.state.mediaRequests.some((request) =>
        request.key.startsWith(`runs/${RUN_BETA}/media/0-0/`),
      ),
      "legacy 模型 B 缺失场景 0 时不应显示场景 1 或请求场景 0",
    ).toBe(false);
    expect(
      mocks.state.mediaRequests.some((request) =>
        request.key.startsWith(`runs/${RUN_BETA}/media/1-0/`),
      ),
      "场景 0 下不应错配到模型 B 的场景 1",
    ).toBe(false);

    await alphaSlot.getByTestId("favorites-pair-next-slide").tap();
    await expectPairCardSceneStates(page, "legacy:0", {
      left: { x: "1", text: "", counter: "2/2" },
      right: { x: "1", text: "", counter: "2/2" },
    });
    await expect(alphaSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    await expect(betaSlot.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    await expectMediaRequest(mocks, {
      runDir: RUN_ALPHA,
      yIndex: 0,
      xIndex: 1,
      batchIndex: 0,
      variant: "thumb",
    });
    await expectMediaRequest(mocks, {
      runDir: RUN_BETA,
      yIndex: 0,
      xIndex: 1,
      batchIndex: 0,
      variant: "thumb",
    });

    await openMatrixMode(page, "zh", true);
    const matrix = page.getByTestId("comparison-matrix-scroll");
    await expect(matrix).toBeVisible();
    const alphaFrame = matrixFrame(page, "legacy:0", RUN_ALPHA);
    const betaFrame = matrixFrame(page, "legacy:0", RUN_BETA);
    await expect(alphaFrame).toBeVisible({ timeout: 10_000 });
    await expect(
      alphaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("2 / 2");
    await expect(
      betaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("2 / 2");
    await alphaFrame.getByTestId("favorites-matrix-prev-slide").tap();
    await expect(alphaFrame).toHaveAttribute("data-scene-x", "0");
    await expect(betaFrame).toHaveAttribute("data-scene-x", "0");
    await expect(alphaFrame.getByTestId("favorites-matrix-image-trigger")).toBeVisible(
      { timeout: 10_000 },
    );
    await expect(
      betaFrame.getByTestId("favorites-matrix-image-trigger"),
    ).toHaveCount(0);
    const betaMissing = betaFrame.locator('[data-state="missing"]');
    await expect(betaMissing).toContainText("暂无图片", { timeout: 10_000 });
    await expect(betaMissing).toHaveAttribute("data-scene-x", "0");
    await expect(
      alphaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("1 / 2");
    await expect(
      betaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("1 / 2");

    await alphaFrame.getByTestId("favorites-matrix-next-slide").tap();
    await expect(alphaFrame).toHaveAttribute("data-scene-x", "1");
    await expect(betaFrame).toHaveAttribute("data-scene-x", "1");
    await expect(alphaFrame.getByTestId("favorites-matrix-image-trigger")).toBeVisible(
      { timeout: 10_000 },
    );
    await expect(betaFrame.getByTestId("favorites-matrix-image-trigger")).toBeVisible(
      { timeout: 10_000 },
    );
    await expect(
      alphaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("2 / 2");
    await expect(
      betaFrame.getByTestId("favorites-matrix-slide-counter"),
    ).toHaveText("2 / 2");
    expectPrivateRequestsValid(mocks);
  });

  test("非对称声明集合的 matrix 列头在缺目标场景时不回退到第 1 列", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const favorites: FavoriteFixture[] = [
      {
        style_key: "asym-header:0",
        label: "Asymmetric Header Style",
        created_at: "2026-04-06T00:00:00.000Z",
      },
    ];
    const models: ModelFixture[] = [
      {
        run_dir: RUN_ALPHA,
        name: "Model Alpha",
        created_at: "2026-01-01T00:00:00.000Z",
        published_at: "2026-03-01T00:00:00.000Z",
        status: "complete",
        x_columns: [
          {
            x_index: 0,
            type: "normal",
            description: { zh: "暖阳街景", en: "Warm Street" },
          },
          {
            x_index: 1,
            type: "normal",
            description: { zh: "霓虹夜巷", en: "Neon Alley" },
          },
        ],
      },
      {
        run_dir: RUN_BETA,
        name: "Model Beta",
        created_at: "2026-01-02T00:00:00.000Z",
        published_at: "2026-02-01T00:00:00.000Z",
        status: "complete",
        // 仅声明 x=1（无 x=0）
        x_columns: [
          {
            x_index: 1,
            type: "normal",
            description: { zh: "霓虹夜巷", en: "Neon Alley" },
          },
        ],
      },
    ];
    const placements: Record<string, Record<string, number>> = {
      "asym-header:0": {
        [RUN_ALPHA]: 0,
        [RUN_BETA]: 0,
      },
    };
    const mocks = await installFavoritesMocks(page, {
      models,
      favorites,
      placements,
      rowCellsFor: (runDir) => {
        if (runDir === RUN_ALPHA) {
          return [
            { x_index: 0, batch_indexes: [0] },
            { x_index: 1, batch_indexes: [0] },
          ];
        }
        if (runDir === RUN_BETA) {
          return [{ x_index: 1, batch_indexes: [0] }];
        }
        return [];
      },
    });
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await openMatrixMode(page, "zh", true);
    const alphaHeader = matrixModelHeader(page, RUN_ALPHA);
    const betaHeader = matrixModelHeader(page, RUN_BETA);
    await expect(alphaHeader).toContainText("暖阳街景", { timeout: 10_000 });
    await expect(betaHeader).toContainText("暖阳街景");
    await expect(betaHeader).not.toContainText("霓虹夜巷");
    const betaFrame = matrixFrame(page, "asym-header:0", RUN_BETA);
    await expect(betaFrame).toHaveAttribute("data-scene-x", "0");
    await expect(betaFrame.locator('[data-state="missing"]')).toContainText(
      "暂无图片",
      { timeout: 10_000 },
    );
    expectPrivateRequestsValid(mocks);
  });
});
