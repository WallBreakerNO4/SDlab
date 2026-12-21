import {
  expect,
  test,
  type Locator,
  type Page,
} from "@playwright/test";

const VIEW_PREF_STORAGE_KEY = "sd-style-lab:model-detail-view:v1";
const ANCHOR_STORAGE_PREFIX = "sd-style-lab:model-grid-anchor:";
const MOCK_BLURHASH = "LEHV6nWB2yk8pyo0adR*.7kCMdnj";
const MIN_TOUCH = 43.5;
const AUTH_GRANT = "e2e-task24-media-grant";

const LEGACY_RUN = "e2e-task24-legacy";
const MIXER_RUN = "e2e-task24-mixer";
const HEADER_ZH_RUN =
  "e2e-task24-compact-header-in-progress-very-long-run-directory-name-for-mobile-header-wrap-check-2026";
const HEADER_EN_RUN =
  "e2e-task24-compact-header-complete-very-long-run-directory-name-for-mobile-header-wrap-check-2026";
const AUTH_WORKFLOW_RUN = "e2e-task24-authenticated-workflow";
const FAVORITE_SINGLE_RUN = "e2e-task24-favorite-single";
const FAVORITE_MATRIX_RUN = "e2e-task24-favorite-matrix";
const STATUS_IN_PROGRESS_RUN = "e2e-task24-status-in-progress";
const STATUS_COMPLETE_RUN = "e2e-task24-status-complete";
const VIEWPORT_RUN = "e2e-task24-eight-viewports";
const HEAT_FOCUS_RUN = "e2e-task24-heat-focus";
const ZOOM_RUN = "e2e-task24-zoom";

const EIGHT_SCENES = [
  { zh: "暖阳街景", en: "Warm Street" },
  { zh: "霓虹夜巷", en: "Neon Alley" },
  { zh: "晨雾森林", en: "Misty Forest" },
  { zh: "雪原极光", en: "Snow Aurora" },
  { zh: "海岸礁石", en: "Coastal Reef" },
  { zh: "旧城书店", en: "Old Town Bookstore" },
  { zh: "雨夜电车", en: "Rainy Night Tram" },
  { zh: "山顶星空", en: "Summit Stars" },
];

const TWO_SCENES = EIGHT_SCENES.slice(0, 2);

const EIGHT_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];

const SCENE_FILLS = [
  "#7c8799",
  "#c2573f",
  "#3f8f6b",
  "#5b5fc7",
  "#b9913d",
  "#8a4f7d",
  "#3d8ea6",
  "#4f6b3a",
];

function buildSceneSvg(xIndex: number, yIndex: number) {
  const fill = SCENE_FILLS[xIndex % SCENE_FILLS.length] ?? "#7c8799";
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"',
    ' viewBox="0 0 320 480">',
    `<rect width="320" height="480" fill="${fill}"/>`,
    `<text x="20" y="64" font-size="28" fill="#ffffff">${xIndex}-${yIndex}</text>`,
    "</svg>",
  ].join("");
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function delay(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

type PromptPartsOption = {
  yIndex: number;
  artist: string | null;
  commonPrompt: string | null;
};

type Task24MockOptions = {
  runDir: string;
  scenes?: readonly { zh: string; en: string }[];
  rowCount?: number;
  cellDimensions?: { width: number; height: number };
  status?: "in_progress" | "complete";
  modelName?: string;
  descriptionZh?: string;
  descriptionEn?: string;
  links?: {
    homepage?: string;
    huggingface?: string;
    civitai?: string;
  };
  workflowDownloadUrl?: string;
  promptParts?: readonly PromptPartsOption[];
  legacyLabels?: Readonly<Record<number, string>>;
  emptyRowIndexes?: readonly number[];
  failedRowIndexes?: readonly number[];
  styleItems?: readonly { y_index: number; style_key: string }[];
  releaseId?: string;
  accessVariant?: "guest" | "auth_sfw";
};

function makeStyleItems(rowCount: number) {
  return Array.from({ length: rowCount }, (_, yIndex) => ({
    y_index: yIndex,
    style_key: `e2e-style-table:${yIndex}`,
  }));
}

async function installTask24Mock(page: Page, options: Task24MockOptions) {
  const {
    runDir,
    scenes = TWO_SCENES,
    rowCount = 12,
    cellDimensions = { width: 512, height: 768 },
    status = "complete",
    modelName = "Task 24 Mock Model",
    descriptionZh = "用于任务 24 验收的确定性模型数据。",
    descriptionEn = "Deterministic model data for task 24 acceptance.",
    links,
    workflowDownloadUrl,
    promptParts,
    legacyLabels,
    emptyRowIndexes = [],
    failedRowIndexes = [],
    styleItems = [],
    releaseId = `task24-release-${runDir}`,
    accessVariant = "guest",
  } = options;

  const yIndexes = Array.from({ length: rowCount }, (_, index) => index);
  const releaseBase = `runs/${runDir}/view/v2/${releaseId}`;
  const emptyRows = new Set(emptyRowIndexes);
  const failedRows = new Set(failedRowIndexes);
  const placeholderRows = new Set([...emptyRows, ...failedRows]);
  const promptPartsByY = new Map(
    (promptParts ?? []).map((entry) => [entry.yIndex, entry]),
  );

  const labelForY = (yIndex: number) => {
    const parts = promptPartsByY.get(yIndex);
    if (parts) {
      const joined = [parts.artist, parts.commonPrompt]
        .filter(
          (value): value is string =>
            typeof value === "string" && value.trim().length > 0,
        )
        .join(" ")
        .trim();
      if (joined.length > 0) return joined;
    }
    return (
      legacyLabels?.[yIndex] ??
      `@legacy-artist-${yIndex}, detailed shading, soft rim light, directional composition`
    );
  };

  const buildRowPayload = (yIndex: number) => ({
    run_dir: runDir,
    y_index: yIndex,
    cells: scenes.map((_, xIndex) => ({
      x_index: xIndex,
      y_index: yIndex,
      items: emptyRows.has(yIndex)
        ? []
        : [
            {
              batch_index: 0,
              category: "normal",
              width: cellDimensions.width,
              height: cellDimensions.height,
              blurhash: MOCK_BLURHASH,
              meta: {
                seed: String(30_000 + yIndex),
                prompt_id: null,
                prompt_hash: `task24-${runDir}-${xIndex}-${yIndex}`,
                positive_prompt: `mock prompt ${xIndex}-${yIndex}`,
                y_value: labelForY(yIndex),
              },
              thumb: {
                webp: {
                  bucket: "public",
                  cache_key: `thumb-${runDir}-${xIndex}-${yIndex}`,
                  key: `runs/${runDir}/media/${xIndex}-${yIndex}/thumb_webp.webp`,
                },
              },
              display: {
                webp: {
                  bucket: "public",
                  cache_key: `display-${runDir}-${xIndex}-${yIndex}`,
                  key: `runs/${runDir}/media/${xIndex}-${yIndex}/display_webp.webp`,
                },
              },
            },
          ],
    })),
  });

  const bootstrap = {
    run: {
      run_id: `task24-run-${runDir}`,
      created_at: "2026-08-01T00:00:00.000Z",
      run_dir: runDir,
      selection: { total_cells: scenes.length * yIndexes.length },
      model: {
        name: modelName,
        description: { zh: descriptionZh, en: descriptionEn },
        ...(links ? { links } : {}),
      },
      workflow: workflowDownloadUrl
        ? { sha256: "e2e-workflow-sha256", download_url: workflowDownloadUrl }
        : null,
    },
    xLabels: scenes.map((scene) => scene.zh),
    yLabels: yIndexes.map(labelForY),
    ...(promptParts ? { yPromptParts: [...promptParts] } : {}),
    x_columns: scenes.map((scene) => ({
      type: "normal",
      description: { zh: scene.zh, en: scene.en },
    })),
    y_indexes: yIndexes,
    y_labels: yIndexes.map(labelForY),
    prompts: [],
    blurhash_cells: yIndexes
      .filter((yIndex) => !placeholderRows.has(yIndex))
      .flatMap((yIndex) =>
        scenes.map((_, xIndex) => ({
          x_index: xIndex,
          y_index: yIndex,
          batch_index: 0,
          category: "normal",
          width: cellDimensions.width,
          height: cellDimensions.height,
          blurhash: MOCK_BLURHASH,
        })),
      ),
  };

  await page.route(
    new RegExp(`/runs/${escapeRegExp(runDir)}/view/current\\.json(\\?.*)?$`),
    async (route) => {
      await route.fulfill({
        json: {
          schema_version: 2,
          run_dir: runDir,
          release_id: releaseId,
          bootstrap_sfw_key: `${releaseBase}/bootstrap.sfw.json`,
          public_row_prefix: `${releaseBase}/rows/public/`,
          status,
        },
      });
    },
  );

  for (const variant of ["sfw", "nsfw"] as const) {
    await page.route(
      new RegExp(
        `/${escapeRegExp(releaseBase)}/bootstrap\\.${variant}\\.json(\\?.*)?$`,
      ),
      async (route) => {
        await route.fulfill({ json: bootstrap });
      },
    );
  }

  await page.route(
    new RegExp(
      `/${escapeRegExp(releaseBase)}/rows/public/(\\d+)\\.json(\\?.*)?$`,
    ),
    async (route) => {
      const match = route.request().url().match(/\/rows\/public\/(\d+)\.json/);
      const yIndex = match ? Number(match[1]) : 0;
      if (failedRows.has(yIndex)) {
        await route.fulfill({ status: 500, body: "mock row failure" });
        return;
      }
      await route.fulfill({ json: buildRowPayload(yIndex) });
    },
  );

  await page.route(/\/api\/private-object\?/, async (route) => {
    const key =
      new URL(route.request().url()).searchParams.get("key") ?? "";
    const rowMatch = key.match(
      /(?:^|\/)rows\/(?:auth_sfw|auth_nsfw|public)\/(\d+)\.json$/,
    );
    if (!rowMatch) {
      await route.fulfill({ status: 404, json: { error: "not found" } });
      return;
    }
    const yIndex = Number(rowMatch[1]);
    if (failedRows.has(yIndex)) {
      await route.fulfill({ status: 500, body: "mock row failure" });
      return;
    }
    await route.fulfill({ json: buildRowPayload(yIndex) });
  });

  await page.route(
    new RegExp(`/runs/${escapeRegExp(runDir)}/media/.*_webp\\.webp(\\?.*)?$`),
    async (route) => {
      const match = route
        .request()
        .url()
        .match(/\/media\/(\d+)-(\d+)\//);
      const xIndex = match ? Number(match[1]) : 0;
      const yIndex = match ? Number(match[2]) : 0;
      await route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: buildSceneSvg(xIndex, yIndex),
      });
    },
  );

  await page.route(
    new RegExp(
      `/api/comfyui/run/${escapeRegExp(runDir)}/style-items(\\?.*)?$`,
    ),
    async (route) => {
      await route.fulfill({ json: [...styleItems] });
    },
  );

  if (accessVariant === "auth_sfw") {
    await page.route(
      new RegExp(
        `/api/comfyui/run/${escapeRegExp(runDir)}/access(\\?.*)?$`,
      ),
      async (route) => {
        await route.fulfill({
          json: {
            run_dir: runDir,
            release_id: releaseId,
            viewer_variant: "auth_sfw",
            grant: AUTH_GRANT,
            expires_at: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
          },
        });
      },
    );
  }
}

type FavoriteEntry = {
  style_key: string;
  label: string;
  created_at: string;
  runs: Array<{ run_dir: string; name: string | null; y_index: number }>;
};

type MutationBehavior = { delayMs: number; status: number };
type GetBehavior = {
  delayMs: number;
  status: number;
  gate: Promise<void> | null;
};

type FavoritesServer = {
  entries: Map<string, FavoriteEntry>;
  get: GetBehavior;
  put: MutationBehavior;
  delete: MutationBehavior;
  requests: Array<{ method: string; styleKey: string | null }>;
  activeMutations: number;
  maxConcurrentMutations: number;
};

function createFavoritesServer(initialKeys: readonly string[] = []) {
  const entries = new Map<string, FavoriteEntry>();
  for (const key of initialKeys) {
    entries.set(key, {
      style_key: key,
      label: `initial ${key}`,
      created_at: "2026-08-01T00:00:00.000Z",
      runs: [],
    });
  }
  const server: FavoritesServer = {
    entries,
    get: { delayMs: 0, status: 200, gate: null },
    put: { delayMs: 0, status: 200 },
    delete: { delayMs: 0, status: 200 },
    requests: [],
    activeMutations: 0,
    maxConcurrentMutations: 0,
  };
  return server;
}

function createGate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

async function installFavoritesServerRoutes(
  page: Page,
  server: FavoritesServer,
) {
  await page.route("**/api/viewer/style-favorites", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      const behavior = server.get;
      const gate = behavior.gate;
      if (behavior.delayMs > 0) await delay(behavior.delayMs);
      if (gate) await gate;
      if (behavior.status !== 200) {
        await route.fulfill({
          status: behavior.status,
          json: { error: "mock favorite failure" },
        });
        return;
      }
      await route.fulfill({
        json: { favorites: [...server.entries.values()] },
      });
      return;
    }
    if (method === "PUT") {
      const body = route.request().postDataJSON() as {
        style_key?: unknown;
        label?: unknown;
      };
      const styleKey =
        typeof body.style_key === "string" ? body.style_key : null;
      const behavior = server.put;
      server.activeMutations += 1;
      server.maxConcurrentMutations = Math.max(
        server.maxConcurrentMutations,
        server.activeMutations,
      );
      try {
        server.requests.push({ method: "PUT", styleKey });
        if (behavior.delayMs > 0) await delay(behavior.delayMs);
        if (behavior.status !== 200) {
          await route.fulfill({
            status: behavior.status,
            json: { error: "mock favorite failure" },
          });
          return;
        }
        if (styleKey) {
          server.entries.set(styleKey, {
            style_key: styleKey,
            label: typeof body.label === "string" ? body.label : "",
            created_at: new Date().toISOString(),
            runs: [],
          });
        }
        await route.fulfill({ status: 200, json: { ok: true } });
      } finally {
        server.activeMutations -= 1;
      }
      return;
    }
    await route.fulfill({ status: 405, body: "method not allowed" });
  });

  await page.route("**/api/viewer/style-favorites/**", async (route) => {
    const method = route.request().method();
    if (method !== "DELETE") {
      await route.continue();
      return;
    }
    const pathname = new URL(route.request().url()).pathname;
    const encoded = pathname.slice(pathname.lastIndexOf("/") + 1);
    const styleKey = decodeURIComponent(encoded);
    const behavior = server.delete;
    server.activeMutations += 1;
    server.maxConcurrentMutations = Math.max(
      server.maxConcurrentMutations,
      server.activeMutations,
    );
    try {
      server.requests.push({ method: "DELETE", styleKey });
      if (behavior.delayMs > 0) await delay(behavior.delayMs);
      if (behavior.status !== 200) {
        await route.fulfill({
          status: behavior.status,
          json: { error: "mock favorite failure" },
        });
        return;
      }
      server.entries.delete(styleKey);
      await route.fulfill({ status: 200, json: { ok: true } });
    } finally {
      server.activeMutations -= 1;
    }
  });
}

const SYNTHETIC_AUTH_USER = {
  id: "e2e-task24-user",
  aud: "authenticated",
  role: "authenticated",
  email: "task24-e2e@sds.lab",
  email_confirmed_at: "2026-01-01T00:00:00.000Z",
  phone: "",
  confirmed_at: "2026-01-01T00:00:00.000Z",
  last_sign_in_at: "2026-01-01T00:00:00.000Z",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: { full_name: "Task 24 E2E" },
  identities: [],
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  is_anonymous: false,
};
const SYNTHETIC_PKCE_CODE = "e2e-task24-pkce-code";
const SYNTHETIC_PKCE_VERIFIER = "e2e-task24-pkce-verifier";

function getSupabaseAuthStorageKey() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:3324";
  const projectRef = new URL(supabaseUrl).hostname.split(".")[0] ?? "127";
  return `sb-${projectRef}-auth-token`;
}

function encodeBase64CookieValue(value: string) {
  return `base64-${Buffer.from(value, "utf8").toString("base64url")}`;
}

function buildSyntheticSession(nowSeconds: number) {
  return {
    access_token: "e2e-task24-synthetic-access-token",
    refresh_token: "e2e-task24-synthetic-refresh-token",
    expires_at: nowSeconds + 3600,
    expires_in: 3600,
    token_type: "bearer",
    user: SYNTHETIC_AUTH_USER,
  };
}

async function installSyntheticAuthCookies(
  page: Page,
  baseURL: string | undefined,
) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const storageKey = getSupabaseAuthStorageKey();
  const sessionValue = encodeBase64CookieValue(
    JSON.stringify(buildSyntheticSession(nowSeconds)),
  );
  const origin = baseURL ?? "http://localhost:3224";
  await page.context().addCookies([
    {
      name: storageKey,
      value: sessionValue,
      url: origin,
      expires: nowSeconds + 3600,
    },
    {
      name: `${storageKey}-code-verifier`,
      value: encodeBase64CookieValue(JSON.stringify(SYNTHETIC_PKCE_VERIFIER)),
      url: origin,
      expires: nowSeconds + 3600,
    },
  ]);
}

// no-env 构建没有服务端 RUN_MEDIA_GRANT_SECRET，SSR 无法从 cookie 还原 initialUser；
// 除注入合成 session cookie 外，再用 mock 的 PKCE 回调让浏览器端 Supabase 客户端
// 发出 SIGNED_IN，AuthProvider 才能在当前测试环境下进入登录态。
async function installSyntheticAuth(page: Page, baseURL: string | undefined) {
  await installSyntheticAuthCookies(page, baseURL);
  await page.route(/\/auth\/v1\/token(?:\\?|$)/, async (route) => {
    const request = route.request();
    const method = request.method();
    const corsHeaders = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers":
        request.headers()["access-control-request-headers"] ?? "*",
    };
    if (method === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    if (method !== "OPTIONS") {
      // 等 AuthProvider 的 onAuthStateChange 订阅就绪后再返回 PKCE 交换结果，
      // 避免 SIGNED_IN 事件早于订阅触发而丢失。
      await delay(60);
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    const session = buildSyntheticSession(nowSeconds);
    await route.fulfill({
      status: 200,
      headers: {
        ...corsHeaders,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        access_token: session.access_token,
        token_type: session.token_type,
        expires_in: session.expires_in,
        expires_at: session.expires_at,
        refresh_token: session.refresh_token,
        user: session.user,
      }),
    });
  });
}

function withSyntheticAuthCode(path: string) {
  const url = new URL(path, "http://localhost");
  url.searchParams.set("code", SYNTHETIC_PKCE_CODE);
  return `${url.pathname}${url.search}`;
}

async function reloadWithSyntheticAuth(
  page: Page,
  baseURL: string | undefined,
) {
  await installSyntheticAuthCookies(page, baseURL);
  await page.evaluate((code) => {
    const url = new URL(window.location.href);
    url.searchParams.set("code", code);
    window.history.replaceState(null, "", url.toString());
  }, SYNTHETIC_PKCE_CODE);
  await page.reload();
}

function runGrid(page: Page) {
  return page.getByTestId("run-grid");
}

function getRow(page: Page, yIndex: number) {
  return page.locator(
    `[data-testid="run-grid-row"][data-row-index="${yIndex}"]`,
  );
}

async function gotoModel(
  page: Page,
  runDir: string,
  locale: "zh" | "en" = "zh",
) {
  await page.goto(`/${locale}/models/${runDir}`);
  await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
}

async function waitForAnimationFrames(page: Page, frames = 3) {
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

async function clearStoredUiState(page: Page) {
  await page.evaluate(
    ({ viewKey, anchorPrefix }) => {
      try {
        window.localStorage.removeItem(viewKey);
        for (const key of Object.keys(window.localStorage)) {
          if (key.startsWith(anchorPrefix)) {
            window.localStorage.removeItem(key);
          }
        }
      } catch {
        // ignore storage access errors
      }
    },
    { viewKey: VIEW_PREF_STORAGE_KEY, anchorPrefix: ANCHOR_STORAGE_PREFIX },
  );
}

async function readGridRowHeight(page: Page) {
  await expect
    .poll(
      async () => Number((await runGrid(page).getAttribute("data-row-height")) ?? "0"),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
  return Number((await runGrid(page).getAttribute("data-row-height")) ?? "0");
}

async function waitForRowMounted(page: Page, targetRowIndex: number) {
  const selector = `[data-testid="run-grid-row"][data-row-index="${targetRowIndex}"]`;
  await expect
    .poll(() => page.locator(selector).count(), { timeout: 10_000 })
    .toBeGreaterThan(0);
}

async function readStoredScrollAnchor(page: Page, runDir: string) {
  return page.evaluate(
    ({ prefix, targetRunDir }) => {
      try {
        const raw = window.localStorage.getItem(`${prefix}${targetRunDir}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as {
          version?: unknown;
          yIndex?: unknown;
          rowOffsetRatio?: unknown;
        };
        if (
          typeof parsed.version !== "number" ||
          typeof parsed.yIndex !== "number" ||
          typeof parsed.rowOffsetRatio !== "number"
        ) {
          return null;
        }
        return {
          version: parsed.version,
          yIndex: parsed.yIndex,
          rowOffsetRatio: parsed.rowOffsetRatio,
        };
      } catch {
        return null;
      }
    },
    { prefix: ANCHOR_STORAGE_PREFIX, targetRunDir: runDir },
  );
}

async function readTopVisibleRowMetrics(page: Page) {
  return page.evaluate(() => {
    const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
    if (!scroll) return null;
    const scrollRect = scroll.getBoundingClientRect();
    const rows = Array.from(
      document.querySelectorAll('[data-testid="run-grid-row"]'),
    )
      .map((row) => {
        const rect = row.getBoundingClientRect();
        return {
          rowIndex: Number(row.getAttribute("data-row-index")),
          top: rect.top,
          bottom: rect.bottom,
        };
      })
      .filter(
        (row) =>
          row.bottom > scrollRect.top + 1 && row.top < scrollRect.bottom - 1,
      )
      .sort((a, b) => a.top - b.top);
    const covering =
      rows.find(
        (row) =>
          row.top <= scrollRect.top + 1 && row.bottom > scrollRect.top + 1,
      ) ?? rows[0];
    if (!covering) return null;
    return {
      rowIndex: covering.rowIndex,
      inRowOffset: scrollRect.top - covering.top,
      scrollTop: scroll.scrollTop,
      rowHeight: covering.bottom - covering.top,
    };
  });
}

async function getVisibleRowRange(page: Page) {
  return page.evaluate(() => {
    const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
    if (!scroll) return null;
    const scrollRect = scroll.getBoundingClientRect();
    const visibleRows = Array.from(
      document.querySelectorAll('[data-testid="run-grid-row"]'),
    )
      .filter((row) => {
        const rect = row.getBoundingClientRect();
        return rect.bottom > scrollRect.top + 2 && rect.top < scrollRect.bottom - 2;
      })
      .map((row) => Number(row.getAttribute("data-row-index")))
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b);
    return {
      min: visibleRows[0] ?? null,
      max: visibleRows[visibleRows.length - 1] ?? null,
      scrollTop: scroll.scrollTop,
      clientHeight: scroll.clientHeight,
    };
  });
}

async function waitForVisibleRowIncluding(page: Page, yIndex: number) {
  await expect
    .poll(
      async () => {
        const range = await getVisibleRowRange(page);
        if (!range || range.min === null || range.max === null) return false;
        return range.min <= yIndex && range.max >= yIndex;
      },
      { timeout: 10_000, message: `逻辑行 ${yIndex} 应处于可视区域` },
    )
    .toBe(true);
}

async function assertNoPageHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => {
    const plainRect = (element: Element | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        width: rect.width,
        scrollWidth: (element as HTMLElement).scrollWidth,
        clientWidth: (element as HTMLElement).clientWidth,
      };
    };
    return {
      viewportWidth: window.innerWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      main: plainRect(document.querySelector("main")),
      grid: plainRect(document.querySelector('[data-testid="run-grid"]')),
      scroll: plainRect(document.querySelector('[data-testid="run-grid-scroll"]')),
    };
  });

  expect(
    metrics.documentScrollWidth,
    `document 横向溢出: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.viewportWidth + 1);
  expect(
    metrics.bodyScrollWidth,
    `body 横向溢出: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.viewportWidth + 1);

  for (const [label, entry] of [
    ["main", metrics.main],
    ["run-grid", metrics.grid],
    ["run-grid-scroll", metrics.scroll],
  ] as const) {
    expect(entry, `${label} 缺失`).not.toBeNull();
    if (!entry) continue;
    expect(entry.left, `${label} 左侧越界: ${JSON.stringify(metrics)}`).toBeGreaterThanOrEqual(-1);
    expect(
      entry.right,
      `${label} 右侧越界: ${JSON.stringify(metrics)}`,
    ).toBeLessThanOrEqual(metrics.viewportWidth + 1);
    // run-grid-scroll 在矩阵模式下承担内部横向滚动，不要求 scrollWidth 收敛。
    if (label !== "run-grid-scroll") {
      expect(
        entry.scrollWidth,
        `${label} 被超宽元素撑出: ${JSON.stringify(metrics)}`,
      ).toBeLessThanOrEqual(entry.clientWidth + 1);
    }
  }
}

async function assertCardsHaveNoHorizontalOverflow(page: Page) {
  const offenders = await page.evaluate(() => {
    const cards = Array.from(
      document.querySelectorAll(
        '[data-testid="run-grid-gallery-card"], [data-testid="single-column-artist-card"]',
      ),
    );
    const results: Array<{
      tag: string;
      testId: string | null;
      scrollWidth: number;
      clientWidth: number;
    }> = [];
    for (const card of cards) {
      for (const node of [card, ...Array.from(card.querySelectorAll("*"))]) {
        const element = node as HTMLElement;
        if (window.getComputedStyle(element).textOverflow === "ellipsis") {
          continue;
        }
        if (
          typeof element.scrollWidth === "number" &&
          typeof element.clientWidth === "number" &&
          element.scrollWidth > element.clientWidth + 1
        ) {
          results.push({
            tag: element.tagName,
            testId: element.getAttribute("data-testid"),
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
          });
        }
      }
    }
    return results;
  });
  expect(offenders, `卡片内出现横向溢出: ${JSON.stringify(offenders)}`).toEqual(
    [],
  );
}

async function expectMinTouchTarget(locator: Locator, label: string) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  await expect
    .poll(
      async () => {
        const box = await locator.boundingBox();
        return box ? Math.min(box.width, box.height) : 0;
      },
      { timeout: 5_000, message: `${label} 宽高均应 ≥ ${MIN_TOUCH}px` },
    )
    .toBeGreaterThanOrEqual(MIN_TOUCH);
}

async function expectMinHeight(locator: Locator, label: string) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  await expect
    .poll(
      async () => (await locator.boundingBox())?.height ?? 0,
      { timeout: 5_000, message: `${label} 高度应 ≥ ${MIN_TOUCH}px` },
    )
    .toBeGreaterThanOrEqual(MIN_TOUCH);
}

async function focusByTab(
  page: Page,
  selector: string,
  options: { resetToMain?: boolean; maxTabs?: number } = {},
) {
  const { resetToMain = true, maxTabs = 160 } = options;
  const isFocused = () =>
    page.evaluate((targetSelector) => {
      const active = document.activeElement;
      return !!active && active.matches(targetSelector);
    }, selector);

  if (!resetToMain && (await isFocused())) return;

  if (resetToMain) {
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
      const main = document.querySelector("main");
      if (main instanceof HTMLElement) {
        main.setAttribute("tabindex", "-1");
        main.focus({ preventScroll: true });
        main.removeAttribute("tabindex");
      }
    });
  }

  for (let index = 0; index < maxTabs; index += 1) {
    await page.keyboard.press("Tab");
    if (await isFocused()) return;
  }
  throw new Error(`无法通过 Tab 聚焦到 ${selector}`);
}

async function expectActiveHasFocusVisible(page: Page) {
  const result = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) {
      return { ok: false, reason: "no-active-element" };
    }
    const matchesFocusVisible = active.matches(":focus-visible");
    const style = window.getComputedStyle(active);
    const hasVisibleFocusStyle =
      (style.outlineStyle !== "none" &&
        Number.parseFloat(style.outlineWidth) > 0) ||
      (style.boxShadow.trim().length > 0 && style.boxShadow !== "none");
    return {
      ok: matchesFocusVisible && hasVisibleFocusStyle,
      matchesFocusVisible,
      hasVisibleFocusStyle,
      testId: active.getAttribute("data-testid"),
    };
  });
  expect(
    result,
    `聚焦元素没有 focus-visible 样式: ${JSON.stringify(result)}`,
  ).toMatchObject({ ok: true });
}

async function expectToastVisible(page: Page, text: string) {
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: text }).last();
  await expect(toast, `应出现 toast: ${text}`).toBeVisible({ timeout: 5_000 });
}

async function expectNoToastWithText(page: Page, text: string) {
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: text }),
    `不应出现 toast: ${text}`,
  ).toHaveCount(0);
}

async function expectTokenVisibleInside(
  region: Locator,
  token: string,
  label: string,
) {
  await expect(region, `${label}: 区域不可见`).toBeVisible();
  const metrics = await region.evaluate((root, target) => {
    const rootRect = root.getBoundingClientRect();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const text = node.textContent ?? "";
      const index = text.indexOf(target);
      if (index >= 0) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + target.length);
        const rect = range.getBoundingClientRect();
        return {
          found: true,
          token: {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
          region: {
            left: rootRect.left,
            top: rootRect.top,
            right: rootRect.right,
            bottom: rootRect.bottom,
          },
        };
      }
      node = walker.nextNode();
    }
    return { found: false, token: null, region: null };
  }, token);
  expect(metrics.found, `${label}: 应显示 ${token}`).toBe(true);
  expect(metrics.token, `${label}: ${token} 缺少测量矩形`).not.toBeNull();
  expect(metrics.region, `${label}: 区域缺少测量矩形`).not.toBeNull();
  expect(metrics.token!.width, `${label}: ${token} 不可见`).toBeGreaterThan(0);
  expect(metrics.token!.height, `${label}: ${token} 不可见`).toBeGreaterThan(0);
  expect(
    metrics.token!.left,
    `${label}: ${token} 左侧超出区域`,
  ).toBeGreaterThanOrEqual(metrics.region!.left - 1);
  expect(
    metrics.token!.top,
    `${label}: ${token} 顶部超出区域`,
  ).toBeGreaterThanOrEqual(metrics.region!.top - 1);
  expect(
    metrics.token!.right,
    `${label}: ${token} 右侧超出区域`,
  ).toBeLessThanOrEqual(metrics.region!.right + 1);
  expect(
    metrics.token!.bottom,
    `${label}: ${token} 底部超出区域`,
  ).toBeLessThanOrEqual(metrics.region!.bottom + 1);
}

async function expectElementInsideViewport(
  locator: Locator,
  label: string,
  viewport: { width: number; height: number },
) {
  await expect(locator, `${label} 应可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.x, `${label} 左侧越界`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${label} 顶部越界`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label} 右侧越界`).toBeLessThanOrEqual(
    viewport.width + 1,
  );
  expect(box!.y + box!.height, `${label} 底部越界`).toBeLessThanOrEqual(
    viewport.height + 1,
  );
}

async function stubClipboardFailure(page: Page) {
  await page.evaluate(() => {
    const rejectWrite = () => Promise.reject(new Error("mock clipboard failure"));
    try {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: rejectWrite },
      });
    } catch {
      // fall through to patching the existing object
    }
    const clipboard = navigator.clipboard;
    if (clipboard) {
      try {
        Object.defineProperty(clipboard, "writeText", {
          configurable: true,
          value: rejectWrite,
        });
      } catch {
        // fall through to execCommand stub
      }
    }
    document.execCommand = () => false;
  });
}



test.use({ hasTouch: true });
// Playwright trace screencast 在长交互用例收尾时存在 ENOENT 竞态；
// 本 spec 关闭 trace 录制保证稳定，失败时仍保留 screenshot 与 video。
test.use({ trace: "off" });

test.describe("task 24: compact matrix and artist actions", () => {
  test.describe("AC1 单列画师卡片摘要与展开", () => {
    const LEGACY_TAIL = "tailLegacyToken24";
    const LEGACY_FIRST = "masterpiece";
    const LEGACY_LONG_PROMPT = [
      "masterpiece",
      "best quality",
      "ultra detailed",
      "dramatic lighting",
      "soft shadow",
      "@artist-legacy-alpha-24",
      "@artist-legacy-beta-24",
      "@artist-legacy-gamma-24",
      "@artist-legacy-delta-24",
      "@artist-legacy-epsilon-24",
      "@artist-legacy-zeta-24",
      LEGACY_TAIL,
    ].join(", ");

    const MIXER_ARTIST_TAIL = "tailArtistToken24";
    const MIXER_COMMON_TAIL = "tailCommonToken24";
    const MIXER_ARTIST = [
      "1.1::@artist-alpha-24",
      "@artist-beta-24",
      "@artist-gamma-24",
      "@artist-delta-24",
      "@artist-epsilon-24",
      "@artist-zeta-24",
      MIXER_ARTIST_TAIL,
    ].join(", ");
    const MIXER_COMMON = [
      "no lineart",
      "watercolor wash",
      "cinematic lighting",
      "pastel palette",
      "soft focus",
      MIXER_COMMON_TAIL,
    ].join(", ");
    const MIXER_ARTIST_ONLY = [
      "@artist-only-alpha-24",
      "@artist-only-beta-24",
      "@artist-only-gamma-24",
      "tailArtistOnly24",
    ].join(", ");
    const MIXER_COMMON_ONLY = [
      "year 2025",
      "cinematic lighting",
      "film grain",
      "tailCommonOnly24",
    ].join(", ");

    test("Legacy 双列画廊卡片：行号胶囊、摘要截断、弹窗查看与复制、无横向溢出", async ({
      page,
    }) => {
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.setViewportSize({ width: 390, height: 844 });
      await installTask24Mock(page, {
        runDir: LEGACY_RUN,
        scenes: TWO_SCENES,
        rowCount: 4,
        cellDimensions: { width: 512, height: 307 },
        legacyLabels: { 0: LEGACY_LONG_PROMPT },
        styleItems: makeStyleItems(4),
      });
      await gotoModel(page, LEGACY_RUN, "zh");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
      await expect(
        runGrid(page).getByTestId("run-grid-gallery-card").first(),
      ).toBeVisible();

      const card = getRow(page, 0).getByTestId("run-grid-gallery-card");
      await expect(
        card.getByTestId("run-grid-gallery-line-number"),
      ).toHaveText("#1");
      await expect(card.getByTestId("run-grid-favorite-star")).toBeVisible();
      const summaryButton = card.getByTestId("run-grid-gallery-prompt");
      await expect(summaryButton).toContainText(LEGACY_FIRST);
      await expect(summaryButton).toHaveClass(/truncate/);
      expect(
        await summaryButton.evaluate(
          (element) => element.scrollWidth > element.clientWidth,
        ),
        "长 Prompt 摘要应在卡片内单行截断",
      ).toBe(true);
      await assertCardsHaveNoHorizontalOverflow(page);
      await assertNoPageHorizontalOverflow(page);

      await summaryButton.tap();
      const dialog = page.getByTestId("artist-prompt-dialog");
      await expect(dialog).toBeVisible();
      await expectTokenVisibleInside(
        dialog.getByTestId("artist-prompt-dialog-legacy"),
        LEGACY_TAIL,
        "Legacy 完整画师串弹窗",
      );
      await dialog.getByTestId("artist-prompt-dialog-copy-legacy").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(LEGACY_LONG_PROMPT);
      await expectToastVisible(page, "已复制画师串");
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();

      await card.getByTestId("run-grid-gallery-copy").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(LEGACY_LONG_PROMPT);
      await expectToastVisible(page, "已复制画师串");
    });

    test("Mixer 双列画廊卡片：Artist 优先摘要、分区弹窗、缺失部分与独立复制", async ({
      page,
    }) => {
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.setViewportSize({ width: 390, height: 844 });
      await installTask24Mock(page, {
        runDir: MIXER_RUN,
        scenes: TWO_SCENES,
        rowCount: 4,
        cellDimensions: { width: 512, height: 307 },
        promptParts: [
          {
            yIndex: 0,
            artist: MIXER_ARTIST,
            commonPrompt: MIXER_COMMON,
          },
          {
            yIndex: 1,
            artist: MIXER_ARTIST_ONLY,
            commonPrompt: null,
          },
          {
            yIndex: 2,
            artist: null,
            commonPrompt: MIXER_COMMON_ONLY,
          },
        ],
      });
      await gotoModel(page, MIXER_RUN, "zh");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

      const bothCard = getRow(page, 0).getByTestId("run-grid-gallery-card");
      const bothSummary = bothCard.getByTestId("run-grid-gallery-prompt");
      // Mixer 摘要优先展示 Artist 文本。
      await expect(bothSummary).toContainText("artist-alpha-24");
      await expect(bothSummary).not.toContainText("watercolor wash");
      await assertCardsHaveNoHorizontalOverflow(page);
      await assertNoPageHorizontalOverflow(page);

      await bothSummary.tap();
      const dialog = page.getByTestId("artist-prompt-dialog");
      await expect(dialog).toBeVisible();
      const artistSection = dialog.getByTestId("artist-prompt-dialog-artist");
      const commonSection = dialog.getByTestId("artist-prompt-dialog-common");
      await expect(artistSection).toBeVisible();
      await expect(commonSection).toBeVisible();
      const artistBox = await artistSection.boundingBox();
      const commonBox = await commonSection.boundingBox();
      expect(artistBox).not.toBeNull();
      expect(commonBox).not.toBeNull();
      expect(artistBox!.y + artistBox!.height).toBeLessThanOrEqual(
        commonBox!.y + 1,
      );
      await expectTokenVisibleInside(artistSection, MIXER_ARTIST_TAIL, "Mixer Artist");
      await expectTokenVisibleInside(commonSection, MIXER_COMMON_TAIL, "Mixer Common");
      await dialog.getByTestId("artist-prompt-dialog-copy-artist").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(MIXER_ARTIST);
      await expectToastVisible(page, "已复制 Artist");
      await dialog.getByTestId("artist-prompt-dialog-copy-common").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(MIXER_COMMON);
      await expectToastVisible(page, "已复制 Common Prompt");
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();

      await bothCard.getByTestId("run-grid-gallery-copy").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(MIXER_ARTIST);
      await expectToastVisible(page, "已复制 Artist");

      const artistOnlyCard = getRow(page, 1).getByTestId(
        "run-grid-gallery-card",
      );
      await expect(
        artistOnlyCard.getByTestId("run-grid-gallery-prompt"),
      ).toContainText("artist-only-alpha-24");
      await artistOnlyCard.getByTestId("run-grid-gallery-prompt").tap();
      await expect(artistSection).toBeVisible();
      await expect(commonSection).toHaveCount(0);
      await expectTokenVisibleInside(
        artistSection,
        "tailArtistOnly24",
        "缺失 Common 行",
      );
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();

      const commonOnlyCard = getRow(page, 2).getByTestId(
        "run-grid-gallery-card",
      );
      await commonOnlyCard.scrollIntoViewIfNeeded();
      await expect(
        commonOnlyCard.getByTestId("run-grid-gallery-prompt"),
      ).toContainText("year 2025");
      await commonOnlyCard.getByTestId("run-grid-gallery-prompt").tap();
      await expect(dialog).toBeVisible();
      await expect(artistSection).toHaveCount(0);
      await expect(commonSection).toBeVisible();
      await expectTokenVisibleInside(
        commonSection,
        "tailCommonOnly24",
        "缺失 Artist 行",
      );
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await commonOnlyCard.getByTestId("run-grid-gallery-copy").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(MIXER_COMMON_ONLY);
      await expectToastVisible(page, "已复制 Common Prompt");
      await assertCardsHaveNoHorizontalOverflow(page);
    });
  });

  test.describe("AC2 紧凑矩阵、双向 sticky、图片尺寸与完整画师串查看", () => {
    const LONG_PROMPT = [
      "masterpiece",
      "best quality",
      "ultra detailed",
      "dramatic lighting",
      "soft shadow",
      "@artist-matrix-alpha-24",
      "@artist-matrix-beta-24",
      "@artist-matrix-gamma-24",
      "@artist-matrix-delta-24",
      "@artist-matrix-epsilon-24",
      "@artist-matrix-zeta-24",
      "tailMatrixPrompt24",
    ].join(", ");

    test("窄屏 360×800 / 390×844 紧凑矩阵：行标签、双向 sticky、尺寸切换与弹窗", async ({
      page,
    }) => {
      test.slow();
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await installTask24Mock(page, {
        runDir: `${LEGACY_RUN}-compact`,
        scenes: EIGHT_SCENES,
        rowCount: 60,
        cellDimensions: { width: 512, height: 307 },
        legacyLabels: { 0: LONG_PROMPT },
        styleItems: makeStyleItems(60),
      });

      let first = true;
      for (const viewport of [
        { width: 360, height: 800 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(viewport);
        if (!first) {
          await clearStoredUiState(page);
        }
        first = false;
        await gotoModel(page, `${LEGACY_RUN}-compact`, "zh");
        await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
        await page.getByTestId("run-grid-mobile-view-toggle").tap();
        await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
        await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
        await waitForAnimationFrames(page, 3);
        await assertNoPageHorizontalOverflow(page);

        const row0 = getRow(page, 0);
        const label0 = row0.getByTestId("run-grid-y-label");
        await expect(label0).toBeVisible();
        const label0Box = await label0.boundingBox();
        expect(label0Box).not.toBeNull();
        // 行头置顶紧凑矩阵：取消 96px 左侧窄栏，行头贴合可视视口宽度且高约 28px。
        expect(label0Box!.width).toBeGreaterThanOrEqual(viewport.width - 20);
        expect(label0Box!.width).toBeLessThanOrEqual(viewport.width + 1);
        expect(label0Box!.height).toBeGreaterThanOrEqual(26);
        expect(label0Box!.height).toBeLessThanOrEqual(30);
        await expect(row0.getByTestId("run-grid-row-number")).toHaveText("#1");
        await expect(row0.getByTestId("run-grid-row-number")).toBeVisible();
        await expect(row0.getByTestId("run-grid-favorite-star")).toBeVisible();
        await expect(row0.getByTestId("run-grid-row-copy")).toBeVisible();

        const scroll = page.getByTestId("run-grid-scroll");
        await scroll.evaluate((element) => {
          element.scrollLeft = 140;
          element.scrollTop = 420;
        });
        await waitForAnimationFrames(page, 3);

        const stickyMetrics = await page.evaluate(() => {
          const scrollElement = document.querySelector(
            '[data-testid="run-grid-scroll"]',
          );
          const compactHeader = document.querySelector(
            '[data-testid="run-grid-compact-scene-header"]',
          );
          if (!scrollElement || !compactHeader) return null;
          const scrollRect = scrollElement.getBoundingClientRect();
          const headerRect = compactHeader.getBoundingClientRect();
          const sceneHeaders = Array.from(
            compactHeader.querySelectorAll(
              '[data-testid="run-grid-scene-header-cell"]',
            ),
          ).map((cell) => {
            const rect = cell.getBoundingClientRect();
            return {
              top: rect.top,
              bottom: rect.bottom,
              left: rect.left,
              right: rect.right,
            };
          });
          const rowLabels = Array.from(
            document.querySelectorAll(
              '[data-testid="run-grid-row"] [data-testid="run-grid-y-label"]',
            ),
          ).map((label) => {
            const rect = label.getBoundingClientRect();
            const row = label.closest('[data-testid="run-grid-row"]');
            return {
              rowIndex: Number(row?.getAttribute("data-row-index") ?? -1),
              left: rect.left,
              right: rect.right,
              top: rect.top,
              bottom: rect.bottom,
            };
          });
          return {
            scroll: {
              left: scrollRect.left,
              right: scrollRect.right,
              top: scrollRect.top,
              bottom: scrollRect.bottom,
              scrollLeft: scrollElement.scrollLeft,
              scrollTop: scrollElement.scrollTop,
            },
            header: {
              left: headerRect.left,
              right: headerRect.right,
              top: headerRect.top,
              bottom: headerRect.bottom,
            },
            sceneHeaders,
            rowLabels,
          };
        });
        expect(stickyMetrics, "缺少 sticky 测量数据").not.toBeNull();
        expect(stickyMetrics!.scroll.scrollLeft).toBeGreaterThan(0);
        expect(stickyMetrics!.scroll.scrollTop).toBeGreaterThan(0);
        expect(
          Math.abs(stickyMetrics!.header.top - stickyMetrics!.scroll.top),
          `紧凑矩阵场景列头未贴顶: ${JSON.stringify(stickyMetrics)}`,
        ).toBeLessThanOrEqual(2);
        expect(stickyMetrics!.header.bottom - stickyMetrics!.header.top).toBeLessThanOrEqual(
          28,
        );
        expect(stickyMetrics!.sceneHeaders.length).toBeGreaterThan(0);
        for (const header of stickyMetrics!.sceneHeaders) {
          expect(
            Math.abs(header.top - stickyMetrics!.scroll.top),
            `场景列头未贴顶: ${JSON.stringify(stickyMetrics)}`,
          ).toBeLessThanOrEqual(2);
        }
        const visibleLabels = stickyMetrics!.rowLabels.filter(
          (label) =>
            label.bottom > stickyMetrics!.scroll.top + 1 &&
            label.top < stickyMetrics!.scroll.bottom - 1,
        );
        expect(visibleLabels.length).toBeGreaterThan(0);
        for (const label of visibleLabels) {
          expect(
            Math.abs(label.left - stickyMetrics!.scroll.left),
            `行标签列未贴左: ${JSON.stringify(stickyMetrics)}`,
          ).toBeLessThanOrEqual(2);
        }

        const visibleRowIndex = visibleLabels[0]!.rowIndex;
        await expect(
          getRow(page, visibleRowIndex).getByTestId("run-grid-row-number"),
        ).toHaveText(`#${visibleRowIndex + 1}`);
        await expect(
          getRow(page, visibleRowIndex).getByTestId("run-grid-favorite-star"),
        ).toBeVisible();

        await scroll.evaluate((element) => {
          element.scrollLeft = 0;
          element.scrollTop = 0;
        });
        await waitForAnimationFrames(page, 3);
        await expect(
          page.getByTestId("run-grid-image-size-md"),
        ).toHaveAttribute("aria-pressed", "true");
        const row0Image = getRow(page, 0).getByTestId("run-grid-image").first();
        await expect(row0Image).toBeVisible({ timeout: 10_000 });
        await expect(row0Image).toHaveClass(/opacity-100/, { timeout: 10_000 });

        const measurements: Array<{
          size: "sm" | "md" | "lg";
          rowHeight: number;
          width: number;
          height: number;
        }> = [];
        for (const size of ["sm", "md", "lg"] as const) {
          const control = page.getByTestId(`run-grid-image-size-${size}`);
          await control.tap();
          await expect(control).toHaveAttribute("aria-pressed", "true");
          for (const other of ["sm", "md", "lg"] as const) {
            if (other === size) continue;
            await expect(
              page.getByTestId(`run-grid-image-size-${other}`),
            ).toHaveAttribute("aria-pressed", "false");
          }
          await expect(runGrid(page)).toHaveAttribute("data-image-size", size);
          await waitForAnimationFrames(page, 2);
          const rowHeight = await readGridRowHeight(page);
          const imageBox = await getRow(page, 0)
            .getByTestId("run-grid-image")
            .first()
            .boundingBox();
          expect(imageBox, `尺寸 ${size} 缺少图片 boundingBox`).not.toBeNull();
          measurements.push({
            size,
            rowHeight,
            width: imageBox!.width,
            height: imageBox!.height,
          });
          if (size === "sm") {
            const row0 = getRow(page, 0);
            const rowBox = await row0.boundingBox();
            const starBox = await row0
              .getByTestId("run-grid-favorite-star")
              .boundingBox();
            const viewFullBox = await row0
              .getByTestId("run-grid-view-full-prompt")
              .first()
              .boundingBox();
            expect(rowBox, "sm 行 0 缺少 boundingBox").not.toBeNull();
            expect(starBox, "sm 收藏星标缺少 boundingBox").not.toBeNull();
            expect(
              viewFullBox,
              "sm 查看完整画师串按钮缺少 boundingBox",
            ).not.toBeNull();
            expect(rowBox!.height).toBeGreaterThanOrEqual(70);
            for (const [label, box] of [
              ["收藏星标", starBox!],
              ["查看完整画师串按钮", viewFullBox!],
            ] as const) {
              expect(
                box.y,
                `sm 状态${label}顶部超出 run-grid-row: ${JSON.stringify({ rowBox, box })}`,
              ).toBeGreaterThanOrEqual(rowBox!.y - 0.5);
              expect(
                box.y + box.height,
                `sm 状态${label}底部超出 run-grid-row: ${JSON.stringify({ rowBox, box })}`,
              ).toBeLessThanOrEqual(rowBox!.y + rowBox!.height + 0.5);
              expect(
                box.x,
                `sm 状态${label}左侧超出 run-grid-row: ${JSON.stringify({ rowBox, box })}`,
              ).toBeGreaterThanOrEqual(rowBox!.x - 0.5);
              expect(
                box.x + box.width,
                `sm 状态${label}右侧超出 run-grid-row: ${JSON.stringify({ rowBox, box })}`,
              ).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 0.5);
            }
            await row0
              .getByTestId("run-grid-view-full-prompt")
              .first()
              .tap();
            const smDialog = page.getByTestId("artist-prompt-dialog");
            await expect(smDialog).toBeVisible();
            await expect(smDialog).toContainText("tailMatrixPrompt24");
            await expectTokenVisibleInside(
              smDialog,
              "tailMatrixPrompt24",
              "sm 状态矩阵画师串弹窗",
            );
            await page.keyboard.press("Escape");
            await expect(smDialog).not.toBeVisible();
          }
          await assertNoPageHorizontalOverflow(page);
        }
        const [sm, md, lg] = measurements;
        // 行头置顶紧凑矩阵：sm 约 3 列 / md 约 2 列 / lg 约 1.4 列；行高 = 28px 行头 + 4px 单元格内边距 + 图片高。
        expect(sm!.rowHeight).toBeLessThan(md!.rowHeight);
        expect(md!.rowHeight).toBeLessThan(lg!.rowHeight);
        expect(sm!.width).toBeLessThan(md!.width);
        expect(md!.width).toBeLessThan(lg!.width);
        expect(sm!.height).toBeLessThan(md!.height);
        expect(md!.height).toBeLessThan(lg!.height);
        expect(md!.width).toBeGreaterThanOrEqual(viewport.width * 0.42);
        expect(sm!.width).toBeLessThanOrEqual((viewport.width / 3) + 2);
        expect(lg!.width).toBeGreaterThanOrEqual(viewport.width * 0.6);
        for (const entry of [sm!, md!, lg!]) {
          expect(
            Math.abs(entry.rowHeight - (28 + 4 + entry.height)),
            `${entry.size} 行高应等于行头 + 内边距 + 图片高度`,
          ).toBeLessThanOrEqual(2);
        }

        await scroll.evaluate((element) => {
          element.scrollLeft = 0;
          element.scrollTop = 0;
        });
        await waitForAnimationFrames(page, 2);
        await getRow(page, 0)
          .getByTestId("run-grid-view-full-prompt")
          .first()
          .tap();
        const dialog = page.getByTestId("artist-prompt-dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText("tailMatrixPrompt24");
        await expectTokenVisibleInside(dialog, "tailMatrixPrompt24", "矩阵画师串弹窗");
        await assertNoPageHorizontalOverflow(page);

        await dialog.getByTestId("artist-prompt-dialog-copy-legacy").tap();
        await expect
          .poll(() => page.evaluate(() => navigator.clipboard.readText()))
          .toBe(LONG_PROMPT);
        await expectToastVisible(page, "已复制画师串");
        await page.keyboard.press("Escape");
        await expect(dialog).not.toBeVisible();
      }
    });

    test("宽屏 1440×900 矩阵：220px 行标签、画师串弹窗与尺寸调整保持滚动锚点", async ({
      page,
    }) => {
      test.slow();
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.setViewportSize({ width: 1440, height: 900 });
      const runDir = `${LEGACY_RUN}-wide`;
      await installTask24Mock(page, {
        runDir,
        scenes: EIGHT_SCENES,
        rowCount: 60,
        legacyLabels: { 0: LONG_PROMPT },
        styleItems: makeStyleItems(60),
      });
      await gotoModel(page, runDir, "zh");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");

      const label0Box = await getRow(page, 0)
        .getByTestId("run-grid-y-label")
        .boundingBox();
      expect(label0Box).not.toBeNull();
      expect(label0Box!.width).toBeGreaterThanOrEqual(218);
      expect(label0Box!.width).toBeLessThanOrEqual(222);

      await getRow(page, 0)
        .getByTestId("run-grid-view-full-prompt")
        .first()
        .click();
      const dialog = page.getByTestId("artist-prompt-dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("tailMatrixPrompt24");
      await expectTokenVisibleInside(dialog, "tailMatrixPrompt24", "宽屏画师串弹窗");
      await dialog.getByTestId("artist-prompt-dialog-copy-legacy").click();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(LONG_PROMPT);
      await expectToastVisible(page, "已复制画师串");
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();

      const anchorYIndex = 30;
      const scroll = page.getByTestId("run-grid-scroll");
      const mdRowHeight = await readGridRowHeight(page);
      const anchorRatioBaseline = 0.5;
      const assertAnchorStable = async (
        expectedRowHeight: number,
        label: string,
      ) => {
        await expect
          .poll(
            async () =>
              (await readStoredScrollAnchor(page, runDir))?.yIndex ?? -1,
            {
              timeout: 10_000,
              message: `${label}: 锚点行号应保持为 ${anchorYIndex}`,
            },
          )
          .toBe(anchorYIndex);
        await expect
          .poll(
            async () => {
              const anchor = await readStoredScrollAnchor(page, runDir);
              return anchor
                ? Math.abs(anchor.rowOffsetRatio - anchorRatioBaseline)
                : Number.POSITIVE_INFINITY;
            },
            {
              timeout: 10_000,
              message: `${label}: 锚点行内偏移比例应保持稳定`,
            },
          )
          .toBeLessThanOrEqual(0.05);
        const anchor = await readStoredScrollAnchor(page, runDir);
        expect(anchor, `${label}: 缺少锚点 localStorage`).not.toBeNull();
        const scrollTop = await scroll.evaluate(
          (element) => element.scrollTop,
        );
        const expectedOffset =
          (anchor!.yIndex + anchor!.rowOffsetRatio) * expectedRowHeight;
        expect(
          Math.abs(scrollTop - expectedOffset),
          `${label}: 滚动位置偏离锚点恢复值: ${JSON.stringify({
            scrollTop,
            expectedOffset,
            anchor,
          })}`,
        ).toBeLessThanOrEqual(2);
        const topVisible = await readTopVisibleRowMetrics(page);
        expect(topVisible, `${label}: 缺少视口顶行测量`).not.toBeNull();
        expect(
          topVisible!.rowIndex,
          `${label}: 视口顶行应为逻辑行 ${anchorYIndex}: ${JSON.stringify(topVisible)}`,
        ).toBe(anchorYIndex);
        expect(
          topVisible!.inRowOffset,
          `${label}: 行内偏移越界: ${JSON.stringify(topVisible)}`,
        ).toBeGreaterThanOrEqual(-0.5);
        expect(
          topVisible!.inRowOffset,
          `${label}: 行内偏移越界: ${JSON.stringify(topVisible)}`,
        ).toBeLessThanOrEqual(expectedRowHeight + 0.5);
      };
      await scroll.evaluate((element, offset) => {
        element.scrollTop = offset;
      }, mdRowHeight * anchorYIndex + mdRowHeight / 2);
      await waitForRowMounted(page, anchorYIndex);
      await waitForVisibleRowIncluding(page, anchorYIndex);
      await expect(page.getByTestId("run-grid-image-size-md")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await assertAnchorStable(mdRowHeight, "md 初始锚点");

      await page.getByTestId("run-grid-image-size-sm").click();
      await expect(page.getByTestId("run-grid-image-size-sm")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(
        page.getByTestId("run-grid-image-size-sm"),
      ).toHaveAttribute("aria-pressed", "true");
      await expect
        .poll(() => readGridRowHeight(page), { timeout: 10_000 })
        .toBeLessThan(mdRowHeight);
      const smRowHeight = await readGridRowHeight(page);
      await waitForVisibleRowIncluding(page, anchorYIndex);
      await waitForAnimationFrames(page, 2);
      await assertAnchorStable(smRowHeight, "切到 sm 后锚点");
      await assertNoPageHorizontalOverflow(page);

      await page.getByTestId("run-grid-image-size-lg").click();
      await expect(page.getByTestId("run-grid-image-size-lg")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect
        .poll(() => readGridRowHeight(page), { timeout: 10_000 })
        .toBeGreaterThan(mdRowHeight);
      const lgRowHeight = await readGridRowHeight(page);
      expect(lgRowHeight).toBeGreaterThan(smRowHeight);
      await waitForVisibleRowIncluding(page, anchorYIndex);
      await waitForAnimationFrames(page, 2);
      await assertAnchorStable(lgRowHeight, "切到 lg 后锚点");
      await assertNoPageHorizontalOverflow(page);

      await page.getByTestId("run-grid-image-size-md").click();
      await expect(page.getByTestId("run-grid-image-size-md")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect
        .poll(() => readGridRowHeight(page), { timeout: 10_000 })
        .toBe(mdRowHeight);
      await waitForVisibleRowIncluding(page, anchorYIndex);
      await assertAnchorStable(mdRowHeight, "切回 md 后锚点");
      await assertNoPageHorizontalOverflow(page);
    });
  });

  test.describe("AC3 手机宽度紧凑标题栏与可达入口", () => {
    const LONG_TITLE_ZH =
      "Anima Artist Mixer 高精度画风探索与全场景对比评测超长模型标题 2026 Extended Edition";
    const LONG_TITLE_EN =
      "Anima Artist Mixer High Precision Style Exploration And Full Scene Comparison Extended Model Title 2026 Edition";
    const LONG_DESC_ZH = [
      "该模型用于验证窄屏下超长模型简介的折叠与展开行为。",
      "模型介绍链接：[模型使用指南](/guides/demo-guide)",
      "简介内容应当自动换行，不撑出任何整页横向滚动条。",
      "第二行之后仍继续提供足够长的文本，以便触发简介展开按钮。",
      "展开后完整 Markdown 内容应可阅读与收起，触摸与键盘操作都可用。",
      "最后再补一句用于确保在 320px 视口下也稳定超过两行的高度。",
    ].join("\n\n");
    const LONG_DESC_EN = [
      "This model verifies long description collapse and expansion on narrow screens.",
      "Model introduction: [Model Guide](/guides/demo-guide)",
      "The description should wrap automatically without causing page-level horizontal scrolling.",
      "Additional sentences keep the content over two lines so the toggle is reliably shown.",
      "The expanded Markdown region remains readable and collapsible by touch and keyboard.",
      "One more sentence ensures the preview overflows two lines at a 320px viewport width.",
    ].join("\n\n");
    const LONG_DESC_TOGGLE_EN = "Expand model description";

    test("320×568 中文进行中：紧凑标题栏、长简介、外链/工作流可达与登录弹窗", async ({
      page,
    }) => {
      const viewport = { width: 320, height: 568 };
      await page.setViewportSize(viewport);
      const workflowUrl = `/api/comfyui/run/${HEADER_ZH_RUN}/workflow`;
      const links = {
        homepage: "https://example.com/model-homepage",
        huggingface: "https://huggingface.co/example/model",
        civitai: "https://civitai.com/models/240024",
      };
      await installTask24Mock(page, {
        runDir: HEADER_ZH_RUN,
        scenes: TWO_SCENES,
        rowCount: 6,
        cellDimensions: { width: 512, height: 307 },
        status: "in_progress",
        modelName: LONG_TITLE_ZH,
        descriptionZh: LONG_DESC_ZH,
        descriptionEn: LONG_DESC_EN,
        links,
        workflowDownloadUrl: workflowUrl,
      });
      await gotoModel(page, HEADER_ZH_RUN, "zh");

      const header = page.getByTestId("model-detail-header");
      const badge = page.getByTestId("model-detail-status-badge");
      await expect(header).toBeVisible();
      await expect(badge).toBeVisible();
      await expect(badge).toHaveAttribute("data-status", "in_progress");
      await expect(badge).toHaveText("评测中");
      await expect(page.getByTestId("model-in-progress-banner")).toBeHidden();
      await expectElementInsideViewport(header, "model-detail-header", viewport);
      await expectElementInsideViewport(badge, "model-detail-status-badge", viewport);
      await expect(header).toContainText(LONG_TITLE_ZH);
      await expect(header).not.toContainText(HEADER_ZH_RUN);
      const headerBox = await header.boundingBox();
      expect(headerBox).not.toBeNull();
      expect(headerBox!.height).toBeLessThanOrEqual(44);
      await assertNoPageHorizontalOverflow(page);

      const infoTrigger = page.getByTestId("model-detail-info-trigger");
      await expect(infoTrigger).toBeVisible();
      await infoTrigger.tap();
      const sheet = page.getByTestId("model-detail-info-sheet");
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText(LONG_TITLE_ZH);
      await expect(sheet).toContainText(HEADER_ZH_RUN);
      await expect(sheet).toContainText(
        "该模型仍在评测中，完整结果请耐心等待；可先浏览已生成的部分结果。",
      );
      await page.waitForTimeout(300);
      await expectElementInsideViewport(sheet, "model-detail-info-sheet", viewport);
      await assertNoPageHorizontalOverflow(page);

      const descToggle = sheet.getByTestId("model-description-toggle");
      await expect(descToggle).toBeVisible();
      await expect(descToggle).toHaveAttribute("aria-expanded", "false");
      await descToggle.tap();
      await expect(descToggle).toHaveAttribute("aria-expanded", "true");
      const descriptionZh = sheet.getByTestId("model-description-markdown");
      await expect(descriptionZh).toBeVisible();
      const guideLinkZh = descriptionZh.getByRole("link", {
        name: "模型使用指南",
      });
      await expect(guideLinkZh).toBeVisible();
      await expect(guideLinkZh).toHaveAttribute(
        "href",
        "/zh/guides/demo-guide",
      );
      await expect(guideLinkZh).not.toHaveAttribute("target", "_blank");
      await assertNoPageHorizontalOverflow(page);
      await descToggle.tap();
      await expect(descToggle).toHaveAttribute("aria-expanded", "false");
      await descToggle.focus();
      await page.keyboard.press("Enter");
      await expect(descToggle).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Space");
      await expect(descToggle).toHaveAttribute("aria-expanded", "false");

      const homepage = sheet.getByTestId("model-detail-homepage-link");
      const huggingface = sheet.getByTestId("model-detail-huggingface-link");
      const civitai = sheet.getByTestId("model-detail-civitai-link");
      const workflow = sheet.getByTestId("model-detail-workflow-action");
      await expect(homepage).toHaveAttribute("href", links.homepage);
      await expect(huggingface).toHaveAttribute("href", links.huggingface);
      await expect(civitai).toHaveAttribute("href", links.civitai);
      await expect(homepage).toHaveAttribute("target", "_blank");
      for (const [label, locator] of [
        ["homepage", homepage],
        ["huggingface", huggingface],
        ["civitai", civitai],
        ["workflow", workflow],
      ] as const) {
        await expectMinHeight(locator, `model-detail-${label}`);
      }
      await assertNoPageHorizontalOverflow(page);

      await workflow.tap();
      const loginDialog = page.getByTestId("auth-login-dialog");
      await expect(loginDialog).toBeVisible();
      await expect(
        loginDialog.getByRole("button", { name: /GitHub/ }),
      ).toBeVisible();
    });

    test("390×844 英文已完结：状态徽章、无横幅、长简介与触摸热区", async ({
      page,
    }) => {
      const viewport = { width: 390, height: 844 };
      await page.setViewportSize(viewport);
      const workflowUrl = `/api/comfyui/run/${HEADER_EN_RUN}/workflow`;
      const links = {
        homepage: "https://example.com/model-homepage",
        huggingface: "https://huggingface.co/example/model",
        civitai: "https://civitai.com/models/240024",
      };
      await installTask24Mock(page, {
        runDir: HEADER_EN_RUN,
        scenes: TWO_SCENES,
        rowCount: 6,
        cellDimensions: { width: 512, height: 307 },
        status: "complete",
        modelName: LONG_TITLE_EN,
        descriptionZh: LONG_DESC_ZH,
        descriptionEn: LONG_DESC_EN,
        links,
        workflowDownloadUrl: workflowUrl,
      });
      await gotoModel(page, HEADER_EN_RUN, "en");

      const header = page.getByTestId("model-detail-header");
      const badge = page.getByTestId("model-detail-status-badge");
      await expect(header).toBeVisible();
      await expect(badge).toBeVisible();
      await expect(badge).toHaveAttribute("data-status", "complete");
      await expect(badge).toHaveText("Complete");
      await expect(page.getByTestId("model-in-progress-banner")).toHaveCount(0);
      await expectElementInsideViewport(header, "model-detail-header", viewport);
      await expectElementInsideViewport(badge, "model-detail-status-badge", viewport);
      await expect(header).toContainText(LONG_TITLE_EN);
      await expect(header).not.toContainText(HEADER_EN_RUN);
      await assertNoPageHorizontalOverflow(page);

      await page.getByTestId("model-detail-info-trigger").tap();
      const sheet = page.getByTestId("model-detail-info-sheet");
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText(LONG_TITLE_EN);
      await expect(sheet).toContainText(HEADER_EN_RUN);
      await expect(
        sheet.getByTestId("model-detail-info-sheet-status"),
      ).toHaveText("Complete");
      await expect(
        sheet.getByTestId("model-info-in-progress-message"),
      ).toHaveCount(0);
      await assertNoPageHorizontalOverflow(page);

      const descToggle = sheet.getByTestId("model-description-toggle");
      await expect(descToggle).toBeVisible();
      await expect(descToggle).toHaveAccessibleName(LONG_DESC_TOGGLE_EN);
      await expect(descToggle).toHaveAttribute("aria-expanded", "false");
      await descToggle.tap();
      await expect(descToggle).toHaveAttribute("aria-expanded", "true");
      const descriptionEn = sheet.getByTestId("model-description-markdown");
      await expect(descriptionEn).toContainText("expanded Markdown region");
      const guideLinkEn = descriptionEn.getByRole("link", {
        name: "Model Guide",
      });
      await expect(guideLinkEn).toBeVisible();
      await expect(guideLinkEn).toHaveAttribute(
        "href",
        "/en/guides/demo-guide",
      );
      await expect(guideLinkEn).not.toHaveAttribute("target", "_blank");
      await assertNoPageHorizontalOverflow(page);
      await descToggle.tap();
      await expect(descToggle).toHaveAttribute("aria-expanded", "false");

      const homepage = sheet.getByTestId("model-detail-homepage-link");
      const huggingface = sheet.getByTestId("model-detail-huggingface-link");
      const civitai = sheet.getByTestId("model-detail-civitai-link");
      const workflow = sheet.getByTestId("model-detail-workflow-action");
      await expect(homepage).toHaveAttribute("href", links.homepage);
      await expect(huggingface).toHaveAttribute("href", links.huggingface);
      await expect(civitai).toHaveAttribute("href", links.civitai);
      for (const [label, locator] of [
        ["homepage", homepage],
        ["huggingface", huggingface],
        ["civitai", civitai],
        ["workflow", workflow],
      ] as const) {
        await expectMinHeight(locator, `model-detail-${label}`);
      }
      await focusByTab(
        page,
        '[data-testid="model-detail-workflow-action"]',
      );
      await expectActiveHasFocusVisible(page);
      await assertNoPageHorizontalOverflow(page);
    });

    test("已登录渲染工作流 <a download> 且 href 正确", async ({
      page,
      baseURL,
    }) => {
      const viewport = { width: 390, height: 844 };
      await page.setViewportSize(viewport);
      await installSyntheticAuth(page, baseURL);
      const workflowUrl = `/api/comfyui/run/${AUTH_WORKFLOW_RUN}/workflow`;
      await installTask24Mock(page, {
        runDir: AUTH_WORKFLOW_RUN,
        scenes: TWO_SCENES,
        rowCount: 4,
        cellDimensions: { width: 512, height: 307 },
        status: "complete",
        modelName: "Authenticated Workflow Model",
        workflowDownloadUrl: workflowUrl,
        accessVariant: "auth_sfw",
        styleItems: makeStyleItems(4),
      });
      await installFavoritesServerRoutes(page, createFavoritesServer());
      await page.goto(withSyntheticAuthCode(`/zh/models/${AUTH_WORKFLOW_RUN}`));
      await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("model-detail-info-trigger").tap();
      const sheet = page.getByTestId("model-detail-info-sheet");
      await expect(sheet).toBeVisible();

      const workflow = sheet.getByTestId("model-detail-workflow-action");
      await expect(workflow).toBeVisible();
      await expect(workflow).toHaveAttribute("href", workflowUrl, {
        timeout: 15_000,
      });
      await expect(workflow).toHaveAttribute("download", "");
      expect(
        await workflow.evaluate((element) => element.tagName),
      ).toBe("A");
      await expectMinHeight(workflow, "已登录工作流下载入口");
      await focusByTab(page, '[data-testid="model-detail-workflow-action"]');
      await expectActiveHasFocusVisible(page);
      await assertNoPageHorizontalOverflow(page);
    });
  });

  test.describe("AC4 收藏乐观更新、失败回滚与重进保持", () => {
    async function setupFavoriteRacePage(
      page: Page,
      baseURL: string | undefined,
      server: FavoritesServer,
      runDir: string,
    ) {
      await page.setViewportSize({ width: 390, height: 844 });
      await installSyntheticAuth(page, baseURL);
      const rowCount = 12;
      await installTask24Mock(page, {
        runDir,
        scenes: TWO_SCENES,
        rowCount,
        cellDimensions: { width: 512, height: 307 },
        accessVariant: "auth_sfw",
        styleItems: makeStyleItems(rowCount),
        legacyLabels: {
          0: "masterpiece, best quality, @artist-race-24, tailRacePrompt24",
        },
      });
      await installFavoritesServerRoutes(page, server);
    }

    async function waitForFavoritesGetResponse(page: Page) {
      return page.waitForResponse(
        (response) =>
          response.url().includes("/api/viewer/style-favorites") &&
          response.request().method() === "GET",
        { timeout: 15_000 },
      );
    }

    async function runFavoriteLifecycle(
      page: Page,
      baseURL: string | undefined,
      options: {
        runDir: string;
        locale: "zh" | "en";
        mode: "gallery" | "matrix";
        errorToastText: string;
      },
    ) {
      const { runDir, locale, mode, errorToastText } = options;
      await page.setViewportSize({ width: 390, height: 844 });
      await installSyntheticAuth(page, baseURL);
      const rowCount = 12;
      await installTask24Mock(page, {
        runDir,
        scenes: TWO_SCENES,
        rowCount,
        cellDimensions: { width: 512, height: 307 },
        accessVariant: "auth_sfw",
        styleItems: makeStyleItems(rowCount),
        legacyLabels: {
          0: "masterpiece, best quality, @artist-favorite-24, tailFavoritePrompt24",
        },
      });
      const server = createFavoritesServer();
      await installFavoritesServerRoutes(page, server);

      const waitFavoritesLoaded = async (action: () => Promise<unknown>) => {
        const responsePromise = page.waitForResponse(
          (response) =>
            response.url().includes("/api/viewer/style-favorites") &&
            response.request().method() === "GET",
          { timeout: 15_000 },
        );
        await action();
        await responsePromise;
      };

      await waitFavoritesLoaded(() =>
        page.goto(withSyntheticAuthCode(`/${locale}/models/${runDir}`)),
      );
      await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
      if (mode === "matrix") {
        await page.getByTestId("run-grid-mobile-view-toggle").tap();
        await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
        await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
      } else {
        await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
      }
      const rowStar = () => getRow(page, 0).getByTestId("run-grid-favorite-star");
      await expect(rowStar()).toBeVisible();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");

      server.put = { delayMs: 250, status: 500 };
      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");
      await expectToastVisible(page, errorToastText);
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");
      expect(server.entries.has("e2e-style-table:0")).toBe(false);

      server.put = { delayMs: 0, status: 200 };
      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");
      await expect
        .poll(() => server.entries.has("e2e-style-table:0"), { timeout: 5_000 })
        .toBe(true);
      await expect
        .poll(() => server.requests.some((request) => request.method === "PUT"))
        .toBe(true);

      await waitFavoritesLoaded(() => reloadWithSyntheticAuth(page, baseURL));
      await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
      if (mode === "matrix") {
        await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      } else {
        await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
      }
      await expect(rowStar()).toBeVisible();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");

      server.delete = { delayMs: 250, status: 500 };
      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");
      await expectToastVisible(page, errorToastText);
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");
      expect(server.entries.has("e2e-style-table:0")).toBe(true);
    }

    test("双列画廊卡片收藏乐观更新、失败回滚与重进保持（中文）", async ({
      page,
      baseURL,
    }) => {
      await runFavoriteLifecycle(page, baseURL, {
        runDir: FAVORITE_SINGLE_RUN,
        locale: "zh",
        mode: "gallery",
        errorToastText: "收藏操作失败，请稍后重试。",
      });
    });

    test("紧凑矩阵收藏乐观更新、失败回滚与重进保持（英文）", async ({
      page,
      baseURL,
    }) => {
      await runFavoriteLifecycle(page, baseURL, {
        runDir: FAVORITE_MATRIX_RUN,
        locale: "en",
        mode: "matrix",
        errorToastText: "Failed to update favorite. Please try again.",
      });
    });

    test("双向快速连击 + 双失败：添加后立刻取消保持未收藏", async ({
      page,
      baseURL,
    }) => {
      const runDir = `${FAVORITE_SINGLE_RUN}-race-add-fail`;
      const server = createFavoritesServer();
      server.put = { delayMs: 300, status: 500 };
      server.delete = { delayMs: 300, status: 500 };
      await setupFavoriteRacePage(page, baseURL, server, runDir);
      const getResponse = waitForFavoritesGetResponse(page);
      await page.goto(withSyntheticAuthCode(`/zh/models/${runDir}`));
      await getResponse;
      await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
      const rowStar = () => getRow(page, 0).getByTestId("run-grid-favorite-star");
      await expect(rowStar()).toBeVisible();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");

      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => server.requests.length).toBe(1);
      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");
      await expect.poll(() => server.activeMutations).toBe(0);
      await waitForAnimationFrames(page, 2);
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");
      expect(server.requests.map((request) => request.method)).toEqual(["PUT"]);
      expect(server.entries.has("e2e-style-table:0")).toBe(false);
      expect(server.maxConcurrentMutations).toBe(1);
    });

    test("双向快速连击 + 双失败：取消后立刻重加保持已收藏", async ({
      page,
      baseURL,
    }) => {
      const runDir = `${FAVORITE_SINGLE_RUN}-race-remove-fail`;
      const server = createFavoritesServer(["e2e-style-table:0"]);
      server.put = { delayMs: 300, status: 500 };
      server.delete = { delayMs: 300, status: 500 };
      await setupFavoriteRacePage(page, baseURL, server, runDir);
      const getResponse = waitForFavoritesGetResponse(page);
      await page.goto(withSyntheticAuthCode(`/zh/models/${runDir}`));
      await getResponse;
      await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
      const rowStar = () => getRow(page, 0).getByTestId("run-grid-favorite-star");
      await expect(rowStar()).toBeVisible();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");

      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");
      await expect.poll(() => server.requests.length).toBe(1);
      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => server.activeMutations).toBe(0);
      await waitForAnimationFrames(page, 2);
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");
      expect(server.requests.map((request) => request.method)).toEqual([
        "DELETE",
      ]);
      expect(server.entries.has("e2e-style-table:0")).toBe(true);
      expect(server.maxConcurrentMutations).toBe(1);
    });

    test("快速连击请求严格串行：PUT 完成后才发 DELETE，最终状态与服务端一致", async ({
      page,
      baseURL,
    }) => {
      const runDir = `${FAVORITE_SINGLE_RUN}-race-serial`;
      const server = createFavoritesServer();
      server.put = { delayMs: 300, status: 200 };
      server.delete = { delayMs: 100, status: 200 };
      await setupFavoriteRacePage(page, baseURL, server, runDir);
      const getResponse = waitForFavoritesGetResponse(page);
      await page.goto(withSyntheticAuthCode(`/zh/models/${runDir}`));
      await getResponse;
      await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
      const rowStar = () => getRow(page, 0).getByTestId("run-grid-favorite-star");
      await expect(rowStar()).toBeVisible();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");

      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");
      await expect
        .poll(
          () =>
            server.requests.filter((request) => request.method === "PUT")
              .length,
        )
        .toBe(1);
      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");
      await expect
        .poll(() => server.requests.map((request) => request.method), {
          timeout: 5_000,
        })
        .toEqual(["PUT", "DELETE"]);
      await expect
        .poll(() => server.entries.has("e2e-style-table:0"), {
          timeout: 5_000,
        })
        .toBe(false);
      await expect
        .poll(() => server.activeMutations, { timeout: 5_000 })
        .toBe(0);
      await waitForAnimationFrames(page, 2);
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");
      expect(server.maxConcurrentMutations).toBe(1);

      const reloadGet = waitForFavoritesGetResponse(page);
      await reloadWithSyntheticAuth(page, baseURL);
      await reloadGet;
      await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
      await expect(rowStar()).toBeVisible();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");
    });

    test("初始 GET 晚到 + 服务端已有收藏 + 本地添加失败：回滚为已收藏且不误删", async ({
      page,
      baseURL,
    }) => {
      const runDir = `${FAVORITE_SINGLE_RUN}-race-late-get`;
      const server = createFavoritesServer(["e2e-style-table:0"]);
      const gate = createGate();
      server.get.gate = gate.promise;
      server.put = { delayMs: 80, status: 500 };
      await setupFavoriteRacePage(page, baseURL, server, runDir);
      const getRequestPromise = page.waitForRequest(
        (request) =>
          request.method() === "GET" &&
          request.url().includes("/api/viewer/style-favorites"),
        { timeout: 15_000 },
      );
      await page.goto(withSyntheticAuthCode(`/zh/models/${runDir}`));
      await getRequestPromise;
      await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
      const rowStar = () => getRow(page, 0).getByTestId("run-grid-favorite-star");
      await expect(rowStar()).toBeVisible();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");

      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");
      await expectToastVisible(page, "收藏操作失败，请稍后重试。");
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");
      expect(server.entries.has("e2e-style-table:0")).toBe(true);

      gate.release();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true", {
        timeout: 5_000,
      });
      expect(server.entries.has("e2e-style-table:0")).toBe(true);
    });

    test("延迟失败期间导航离开页面：组件卸载后不在目标页弹出失败 toast", async ({
      page,
      baseURL,
    }) => {
      const runDir = `${FAVORITE_SINGLE_RUN}-race-unmount`;
      const server = createFavoritesServer();
      server.put = { delayMs: 1_500, status: 500 };
      await setupFavoriteRacePage(page, baseURL, server, runDir);
      const getResponse = waitForFavoritesGetResponse(page);
      await page.goto(withSyntheticAuthCode(`/zh/models/${runDir}`));
      await getResponse;
      await expect(runGrid(page)).toBeVisible({ timeout: 15_000 });
      const rowStar = () => getRow(page, 0).getByTestId("run-grid-favorite-star");
      await expect(rowStar()).toBeVisible();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "false");

      await rowStar().tap();
      await expect(rowStar()).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => server.requests.length).toBe(1);

      await page.getByTestId("model-detail-back-link").click();
      await expect(page).toHaveURL(/\/zh(?:\?.*)?$/);
      await expect(runGrid(page)).toHaveCount(0);
      await page.waitForTimeout(1_700);
      await expectNoToastWithText(page, "收藏操作失败，请稍后重试。");
    });
  });

  test.describe("AC5 Prompt 复制成功/失败反馈与 Mixer 拆分", () => {
    const MIXER_ARTIST =
      "1.1::@artist-alpha-24, @artist-beta-24, @artist-tail-24,";
    const MIXER_COMMON = "no lineart, watercolor wash, common-tail-24,";
    const MIXER_ARTIST_ONLY = "@artist-only-alpha-24, @artist-only-tail-24,";
    const MIXER_COMMON_ONLY = "year 2025, cinematic lighting, common-only-tail-24,";
    const LEGACY_PROMPT =
      "masterpiece, best quality, @artist-legacy-copy-24, legacy-tail-24";
    const MIXER_RUN_COPY = `${MIXER_RUN}-copy`;
    const LEGACY_RUN_COPY = `${LEGACY_RUN}-copy`;

    test("Mixer 单列复制：Artist/Common 独立复制、保留尾逗号与缺失入口", async ({
      page,
    }) => {
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.setViewportSize({ width: 390, height: 844 });
      await installTask24Mock(page, {
        runDir: MIXER_RUN_COPY,
        scenes: TWO_SCENES,
        rowCount: 4,
        cellDimensions: { width: 512, height: 307 },
        promptParts: [
          {
            yIndex: 0,
            artist: MIXER_ARTIST,
            commonPrompt: MIXER_COMMON,
          },
          {
            yIndex: 1,
            artist: MIXER_ARTIST_ONLY,
            commonPrompt: null,
          },
          {
            yIndex: 2,
            artist: null,
            commonPrompt: MIXER_COMMON_ONLY,
          },
        ],
      });
      await gotoModel(page, MIXER_RUN_COPY, "zh");

      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
      const bothCard = getRow(page, 0).getByTestId("run-grid-gallery-card");
      await bothCard.scrollIntoViewIfNeeded();
      await bothCard.getByTestId("run-grid-gallery-copy").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(MIXER_ARTIST);
      await expectToastVisible(page, "已复制 Artist");

      await bothCard.getByTestId("run-grid-gallery-prompt").tap();
      const dialog = page.getByTestId("artist-prompt-dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByTestId("artist-prompt-dialog-copy-common").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(MIXER_COMMON);
      await expectToastVisible(page, "已复制 Common Prompt");
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();

      const artistOnlyCard = getRow(page, 1).getByTestId(
        "run-grid-gallery-card",
      );
      await artistOnlyCard.scrollIntoViewIfNeeded();
      await expect(
        artistOnlyCard.getByTestId("run-grid-gallery-prompt"),
      ).toContainText("artist-only-alpha-24");
      await artistOnlyCard.getByTestId("run-grid-gallery-copy").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(MIXER_ARTIST_ONLY);
      await expectToastVisible(page, "已复制 Artist");
      await expectNoToastWithText(page, "已复制 Common Prompt");

      const commonOnlyCard = getRow(page, 2).getByTestId(
        "run-grid-gallery-card",
      );
      await commonOnlyCard.scrollIntoViewIfNeeded();
      await expect(
        commonOnlyCard.getByTestId("run-grid-gallery-prompt"),
      ).toContainText("year 2025");
      await commonOnlyCard.getByTestId("run-grid-gallery-copy").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(MIXER_COMMON_ONLY);
      await expectToastVisible(page, "已复制 Common Prompt");
    });

    test("Legacy 单列与矩阵复制成功反馈", async ({ page }) => {
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.setViewportSize({ width: 390, height: 844 });
      await installTask24Mock(page, {
        runDir: LEGACY_RUN_COPY,
        scenes: EIGHT_SCENES,
        rowCount: 8,
        cellDimensions: { width: 512, height: 307 },
        legacyLabels: { 0: LEGACY_PROMPT },
      });
      await gotoModel(page, LEGACY_RUN_COPY, "zh");

      const card = getRow(page, 0).getByTestId("run-grid-gallery-card");
      const singleCopy = card.getByTestId("run-grid-gallery-copy");
      await expect(singleCopy).toBeVisible();
      await singleCopy.tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(LEGACY_PROMPT);
      await expectToastVisible(page, "已复制画师串");

      await page.getByTestId("run-grid-mobile-view-toggle").tap();
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await page.getByTestId("run-grid-scroll").evaluate((element) => {
        element.scrollTop = 0;
        element.scrollLeft = 0;
      });
      await waitForAnimationFrames(page, 2);
      await getRow(page, 0)
        .getByTestId("run-grid-view-full-prompt")
        .first()
        .tap();
      const dialog = page.getByTestId("artist-prompt-dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByTestId("artist-prompt-dialog-copy-legacy").tap();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(LEGACY_PROMPT);
      await expectToastVisible(page, "已复制画师串");
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();

      await page.setViewportSize({ width: 1440, height: 900 });
      await clearStoredUiState(page);
      await gotoModel(page, LEGACY_RUN_COPY, "zh");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      const rowLabelCopy = getRow(page, 0).getByTitle("点击复制");
      await expect(rowLabelCopy).toBeVisible();
      await rowLabelCopy.click();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(LEGACY_PROMPT);
      await expectToastVisible(page, "已复制画师串");
    });

    test("复制失败：中文单列与弹窗显示明确错误 toast 且无成功提示", async ({
      page,
    }) => {
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.setViewportSize({ width: 390, height: 844 });
      await installTask24Mock(page, {
        runDir: `${MIXER_RUN}-copy-fail-zh`,
        scenes: EIGHT_SCENES,
        rowCount: 4,
        cellDimensions: { width: 512, height: 307 },
        promptParts: [
          {
            yIndex: 0,
            artist: MIXER_ARTIST,
            commonPrompt: MIXER_COMMON,
          },
        ],
      });
      await gotoModel(page, `${MIXER_RUN}-copy-fail-zh`, "zh");
      await stubClipboardFailure(page);

      const card = getRow(page, 0).getByTestId("run-grid-gallery-card");
      await card.scrollIntoViewIfNeeded();
      await card.getByTestId("run-grid-gallery-copy").tap();
      await expectToastVisible(page, "复制失败，请手动复制");
      await expectNoToastWithText(page, "已复制 Artist");
      await expectNoToastWithText(page, "已复制画师串");

      await card.getByTestId("run-grid-gallery-prompt").tap();
      const galleryDialog = page.getByTestId("artist-prompt-dialog");
      await expect(galleryDialog).toBeVisible();
      await galleryDialog.getByTestId("artist-prompt-dialog-copy-artist").tap();
      await expectToastVisible(page, "复制失败，请手动复制");
      await expectNoToastWithText(page, "已复制 Artist");
      await expectNoToastWithText(page, "已复制 Common Prompt");
      await page.keyboard.press("Escape");
      await expect(galleryDialog).not.toBeVisible();

      await page.getByTestId("run-grid-mobile-view-toggle").tap();
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await page.getByTestId("run-grid-scroll").evaluate((element) => {
        element.scrollTop = 0;
        element.scrollLeft = 0;
      });
      await waitForAnimationFrames(page, 2);
      await getRow(page, 0)
        .getByTestId("run-grid-view-full-prompt")
        .first()
        .tap();
      const dialog = page.getByTestId("artist-prompt-dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByTestId("artist-prompt-dialog-copy-artist").tap();
      await expectToastVisible(page, "复制失败，请手动复制");
      await expectNoToastWithText(page, "已复制 Artist");
      await expectNoToastWithText(page, "已复制 Common Prompt");
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
    });

    test("复制失败：英文文案与 Legacy 单列/矩阵失败反馈", async ({
      page,
    }) => {
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.setViewportSize({ width: 390, height: 844 });
      const runDir = `${LEGACY_RUN}-copy-fail-en`;
      await installTask24Mock(page, {
        runDir,
        scenes: EIGHT_SCENES,
        rowCount: 4,
        cellDimensions: { width: 512, height: 307 },
        legacyLabels: { 0: LEGACY_PROMPT },
      });
      await gotoModel(page, runDir, "en");
      await stubClipboardFailure(page);

      const card = getRow(page, 0).getByTestId("run-grid-gallery-card");
      await card
        .getByTestId("run-grid-gallery-copy")
        .tap();
      await expectToastVisible(page, "Copy failed, please copy manually");
      await expectNoToastWithText(page, "Artist tags copied");

      await page.getByTestId("run-grid-mobile-view-toggle").tap();
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await page.getByTestId("run-grid-scroll").evaluate((element) => {
        element.scrollTop = 0;
        element.scrollLeft = 0;
      });
      await waitForAnimationFrames(page, 2);
      await getRow(page, 0)
        .getByTestId("run-grid-view-full-prompt")
        .first()
        .tap();
      const dialog = page.getByTestId("artist-prompt-dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByTestId("artist-prompt-dialog-copy-legacy").tap();
      await expectToastVisible(page, "Copy failed, please copy manually");
      await expectNoToastWithText(page, "Artist tags copied");
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
    });
  });

  test.describe("AC6 待生成与缺失的语义与视觉区分", () => {
    for (const locale of ["zh", "en"] as const) {
      test(`${locale === "zh" ? "中文" : "英文"}：待生成/缺失/加载失败与视觉区分`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const inProgressRun = `${STATUS_IN_PROGRESS_RUN}-${locale}`;
        const completeRun = `${STATUS_COMPLETE_RUN}-${locale}`;
        await installTask24Mock(page, {
          runDir: inProgressRun,
          scenes: TWO_SCENES,
          rowCount: 6,
          cellDimensions: { width: 512, height: 307 },
          status: "in_progress",
          emptyRowIndexes: [1],
          failedRowIndexes: [2],
        });
        await installTask24Mock(page, {
          runDir: completeRun,
          scenes: TWO_SCENES,
          rowCount: 6,
          cellDimensions: { width: 512, height: 307 },
          status: "complete",
          emptyRowIndexes: [1],
          failedRowIndexes: [2],
        });

        await gotoModel(page, inProgressRun, locale);
        await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
        const pendingText = locale === "zh" ? "待生成" : "Pending";
        const missingText = locale === "zh" ? "缺失" : "Missing";
        const errorText = locale === "zh" ? "加载失败" : "Load Failed";

        const pendingCell = getRow(page, 1)
          .getByTestId("run-grid-placeholder")
          .first();
        await expect(pendingCell).toBeVisible();
        await expect(pendingCell).toHaveText(pendingText);
        await expect(pendingCell).toHaveAttribute(
          "data-placeholder-state",
          "pending",
        );
        const errorCellInProgress = getRow(page, 2)
          .getByTestId("run-grid-placeholder")
          .first();
        await expect(errorCellInProgress).toBeVisible();
        await expect(errorCellInProgress).toHaveText(errorText);
        await expect(errorCellInProgress).toHaveAttribute(
          "data-placeholder-state",
          "error",
        );
        const pendingStyle = await pendingCell.evaluate((element) => {
          const style = window.getComputedStyle(element);
          return {
            borderTopStyle: style.borderTopStyle,
            backgroundColor: style.backgroundColor,
            color: style.color,
          };
        });
        await expect(page.getByTestId("model-in-progress-banner")).toBeVisible();

        await gotoModel(page, completeRun, locale);
        await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
        const missingCell = getRow(page, 1)
          .getByTestId("run-grid-placeholder")
          .first();
        await expect(missingCell).toBeVisible();
        await expect(missingCell).toHaveText(missingText);
        await expect(missingCell).toHaveAttribute(
          "data-placeholder-state",
          "missing",
        );
        const errorCellComplete = getRow(page, 2)
          .getByTestId("run-grid-placeholder")
          .first();
        await expect(errorCellComplete).toBeVisible();
        await expect(errorCellComplete).toHaveText(errorText);
        await expect(errorCellComplete).toHaveAttribute(
          "data-placeholder-state",
          "error",
        );
        const missingStyle = await missingCell.evaluate((element) => {
          const style = window.getComputedStyle(element);
          return {
            borderTopStyle: style.borderTopStyle,
            backgroundColor: style.backgroundColor,
            color: style.color,
          };
        });
        await expect(page.getByTestId("model-in-progress-banner")).toHaveCount(0);

        expect(
          pendingStyle.borderTopStyle,
          `pending 与 missing 边框样式应区分: ${JSON.stringify({ pendingStyle, missingStyle })}`,
        ).not.toBe(missingStyle.borderTopStyle);
        expect(
          pendingStyle.backgroundColor,
          `pending 与 missing 背景色应区分: ${JSON.stringify({ pendingStyle, missingStyle })}`,
        ).not.toBe(missingStyle.backgroundColor);
        expect(
          pendingStyle.color,
          `pending 与 missing 文字色应区分: ${JSON.stringify({ pendingStyle, missingStyle })}`,
        ).not.toBe(missingStyle.color);
        await assertNoPageHorizontalOverflow(page);
      });
    }
  });

  test.describe("AC7 八视口、触摸热区、键盘焦点与 150% 缩放", () => {
    for (const locale of ["zh", "en"] as const) {
      test(`${locale === "zh" ? "中文" : "英文"}：八视口核心操作后无整页横向溢出`, async ({
        page,
      }) => {
        test.slow();
        await installTask24Mock(page, {
          runDir: `${VIEWPORT_RUN}-${locale}`,
          scenes: EIGHT_SCENES,
          rowCount: 40,
          cellDimensions: { width: 512, height: 307 },
          legacyLabels: {
            0: "masterpiece, best quality, @viewport-artist-24, @viewport-artist-two-24, @viewport-artist-three-24, tailViewportPrompt24",
          },
          styleItems: makeStyleItems(40),
        });

        let firstIteration = true;
        for (const viewport of EIGHT_VIEWPORTS) {
          await page.setViewportSize(viewport);
          if (!firstIteration) {
            await clearStoredUiState(page);
          }
          firstIteration = false;
          await gotoModel(page, `${VIEWPORT_RUN}-${locale}`, locale);
          const narrow = viewport.width < 720;
          await expect(runGrid(page)).toHaveAttribute(
            "data-width-bucket",
            narrow ? "narrow" : "wide",
          );
          await expect(runGrid(page)).toHaveAttribute(
            "data-view-mode",
            narrow ? "gallery" : "matrix",
          );
          await waitForAnimationFrames(page, 2);
          await assertNoPageHorizontalOverflow(page);

          if (narrow) {
            const galleryCard = getRow(page, 0).getByTestId(
              "run-grid-gallery-card",
            );
            await expect(galleryCard).toBeVisible();
            await galleryCard.getByTestId("run-grid-gallery-prompt").tap();
            const galleryDialog = page.getByTestId("artist-prompt-dialog");
            await expect(galleryDialog).toBeVisible();
            await expect(galleryDialog).toContainText("tailViewportPrompt24");
            await assertNoPageHorizontalOverflow(page);
            await page.keyboard.press("Escape");
            await expect(galleryDialog).not.toBeVisible();

            await page.getByTestId("run-grid-mobile-view-toggle").tap();
            await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
            await expect(
              page.getByTestId("run-grid-compact-matrix-hint"),
            ).toBeVisible();
            await assertNoPageHorizontalOverflow(page);
          } else {
            await page.getByTestId("run-grid-view-single").tap();
            await expect(runGrid(page)).toHaveAttribute("data-view-mode", "single");
            await assertNoPageHorizontalOverflow(page);

            const card = getRow(page, 0).getByTestId("single-column-artist-card");
            await expect(card).toBeVisible();
            const toggle = card.getByTestId("single-column-prompt-toggle");
            await expect(toggle).toBeVisible();
            await toggle.tap();
            await expect(toggle).toHaveAttribute("aria-expanded", "true");
            await waitForAnimationFrames(page, 2);
            await assertNoPageHorizontalOverflow(page);
            await toggle.tap();
            await expect(toggle).toHaveAttribute("aria-expanded", "false");

            await page.getByTestId("run-grid-view-matrix").tap();
            await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
            await assertNoPageHorizontalOverflow(page);
          }

          for (const size of ["sm", "lg", "md"] as const) {
            const control = page.getByTestId(`run-grid-image-size-${size}`);
            await control.tap();
            await expect(control).toHaveAttribute("aria-pressed", "true");
            await waitForAnimationFrames(page, 1);
            await assertNoPageHorizontalOverflow(page);
          }

          await page.getByTestId("run-grid-scroll").evaluate((element) => {
            element.scrollTop = 0;
            element.scrollLeft = 0;
          });
          await waitForAnimationFrames(page, 2);
          await getRow(page, 0)
            .getByTestId("run-grid-view-full-prompt")
            .first()
            .tap();
          const dialog = page.getByTestId("artist-prompt-dialog");
          await expect(dialog).toBeVisible();
          await assertNoPageHorizontalOverflow(page);
          await page.keyboard.press("Escape");
          await expect(dialog).not.toBeVisible();
          await assertNoPageHorizontalOverflow(page);
        }
      });
    }

    test("紧凑画廊/矩阵键盘可达、focus-visible 可见与底部栏 44px 热区", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const runDir = HEAT_FOCUS_RUN;
      await installTask24Mock(page, {
        runDir,
        scenes: TWO_SCENES,
        rowCount: 12,
        cellDimensions: { width: 512, height: 307 },
        modelName: "Heat Target Model",
        links: {
          homepage: "https://example.com/heat-home",
          huggingface: "https://huggingface.co/example/heat",
          civitai: "https://civitai.com/models/240024",
        },
        workflowDownloadUrl: `/api/comfyui/run/${runDir}/workflow`,
        legacyLabels: {
          0: "masterpiece, best quality, @heat-artist-24, tailHeatPrompt24",
        },
        styleItems: makeStyleItems(12),
      });
      await gotoModel(page, runDir, "zh");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

      const expectCompactMinTarget = async (
        locator: Locator,
        label: string,
        minSize = 24,
      ) => {
        await expect(locator, `${label} 不可见`).toBeVisible();
        const box = await locator.boundingBox();
        expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
        expect(box!.height, `${label} 高度不足 ${minSize}px`).toBeGreaterThanOrEqual(
          minSize - 0.5,
        );
        expect(box!.width, `${label} 宽度不足 ${minSize}px`).toBeGreaterThanOrEqual(
          minSize - 0.5,
        );
      };

      for (const testId of [
        "run-grid-mobile-view-toggle",
        "run-grid-mobile-search-trigger",
        "run-grid-mobile-favorites-trigger",
        "run-grid-mobile-tools",
      ]) {
        await expectMinTouchTarget(page.getByTestId(testId), testId);
      }

      const card = getRow(page, 0).getByTestId("run-grid-gallery-card");
      await card.scrollIntoViewIfNeeded();
      await expectCompactMinTarget(
        card.getByTestId("run-grid-gallery-prompt"),
        "画廊摘要按钮",
      );
      await expectCompactMinTarget(
        card.getByTestId("run-grid-gallery-copy"),
        "画廊复制按钮",
      );
      await expectCompactMinTarget(
        card.getByTestId("run-grid-favorite-star"),
        "画廊收藏星标",
      );

      await focusByTab(page, '[data-testid="run-grid-gallery-prompt"]');
      await expectActiveHasFocusVisible(page);
      await page.keyboard.press("Enter");
      const galleryDialog = page.getByTestId("artist-prompt-dialog");
      await expect(galleryDialog).toBeVisible();
      await expect(galleryDialog).toContainText("tailHeatPrompt24");
      await page.keyboard.press("Escape");
      await expect(galleryDialog).not.toBeVisible();

      await focusByTab(page, '[data-testid="run-grid-gallery-copy"]');
      await expectActiveHasFocusVisible(page);
      await focusByTab(
        page,
        '[data-testid="run-grid-row"][data-row-index="0"] [data-testid="run-grid-favorite-star"]',
      );
      await expectActiveHasFocusVisible(page);

      await focusByTab(page, '[data-testid="model-detail-info-trigger"]');
      await expectActiveHasFocusVisible(page);
      await page.keyboard.press("Enter");
      const sheet = page.getByTestId("model-detail-info-sheet");
      await expect(sheet).toBeVisible();
      await expect(sheet.getByTestId("model-detail-homepage-link")).toBeVisible();
      await expect(sheet.getByTestId("model-detail-workflow-action")).toBeVisible();
      await expectMinTouchTarget(
        sheet.getByTestId("model-detail-workflow-action"),
        "详情抽屉工作流入口",
      );
      await page.keyboard.press("Escape");
      await expect(sheet).not.toBeVisible();

      await focusByTab(page, '[data-testid="run-grid-mobile-view-toggle"]');
      await expectActiveHasFocusVisible(page);
      await page.keyboard.press("Enter");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");

      for (const size of ["sm", "md", "lg"] as const) {
        await expectCompactMinTarget(
          page.getByTestId(`run-grid-image-size-${size}`),
          `图片尺寸 ${size}`,
          32,
        );
      }
      await page.getByTestId("run-grid-scroll").evaluate((element) => {
        element.scrollTop = 0;
        element.scrollLeft = 0;
      });
      await waitForAnimationFrames(page, 2);
      await expectCompactMinTarget(
        getRow(page, 0).getByTestId("run-grid-view-full-prompt").first(),
        "紧凑矩阵查看完整画师串",
      );
      await expectCompactMinTarget(
        getRow(page, 0).getByTestId("run-grid-favorite-star"),
        "紧凑矩阵收藏星标",
      );
      await expectCompactMinTarget(
        getRow(page, 0).getByTestId("run-grid-row-copy"),
        "紧凑矩阵复制按钮",
      );

      await focusByTab(page, '[data-testid="run-grid-image-size-sm"]');
      await expectActiveHasFocusVisible(page);
      await page.keyboard.press("Space");
      await expect(page.getByTestId("run-grid-image-size-sm")).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      await focusByTab(
        page,
        '[data-testid="run-grid-row"][data-row-index="0"] [data-testid="run-grid-view-full-prompt"]',
      );
      await expectActiveHasFocusVisible(page);
      await page.keyboard.press("Enter");
      const dialog = page.getByTestId("artist-prompt-dialog");
      await expect(dialog).toBeVisible();
      await expectMinTouchTarget(
        dialog.getByTestId("artist-prompt-dialog-copy-legacy"),
        "弹窗复制按钮",
      );
      await expectMinTouchTarget(
        dialog.getByTestId("artist-prompt-dialog-favorite"),
        "弹窗收藏星标",
      );
      await focusByTab(
        page,
        '[data-testid="artist-prompt-dialog-favorite"]',
        { resetToMain: false, maxTabs: 20 },
      );
      await expectActiveHasFocusVisible(page);
      await focusByTab(
        page,
        '[data-testid="artist-prompt-dialog-copy-legacy"]',
        { resetToMain: false, maxTabs: 20 },
      );
      await expectActiveHasFocusVisible(page);
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
    });

    test("150% 文本缩放：无整页横向溢出且核心操作可用", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const runDir = ZOOM_RUN;
      await installTask24Mock(page, {
        runDir,
        scenes: EIGHT_SCENES,
        rowCount: 12,
        cellDimensions: { width: 512, height: 307 },
        links: {
          homepage: "https://example.com/zoom-home",
          huggingface: "https://huggingface.co/example/zoom",
          civitai: "https://civitai.com/models/240024",
        },
        workflowDownloadUrl: `/api/comfyui/run/${runDir}/workflow`,
        legacyLabels: {
          0: "masterpiece, best quality, @zoom-artist-24, tailZoomPrompt24",
        },
        styleItems: makeStyleItems(12),
      });
      await gotoModel(page, runDir, "zh");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

      await page.evaluate(() => {
        document.documentElement.style.fontSize = "24px";
      });
      await waitForAnimationFrames(page, 3);
      await assertNoPageHorizontalOverflow(page);

      await expect(page.getByTestId("model-detail-header")).toBeVisible();
      await page.getByTestId("model-detail-info-trigger").tap();
      const sheet = page.getByTestId("model-detail-info-sheet");
      await expect(sheet).toBeVisible();
      await expect(sheet.getByTestId("model-detail-workflow-action")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(sheet).not.toBeVisible();

      const card = getRow(page, 0).getByTestId("run-grid-gallery-card");
      const promptButton = card.getByTestId("run-grid-gallery-prompt");
      await expect(promptButton).toBeVisible();
      await promptButton.tap();
      const galleryDialog = page.getByTestId("artist-prompt-dialog");
      await expect(galleryDialog).toBeVisible();
      await expect(galleryDialog).toContainText("tailZoomPrompt24");
      await page.keyboard.press("Escape");
      await expect(galleryDialog).not.toBeVisible();
      await assertNoPageHorizontalOverflow(page);

      await page.getByTestId("run-grid-mobile-view-toggle").tap();
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await waitForAnimationFrames(page, 2);
      await assertNoPageHorizontalOverflow(page);

      const sm = page.getByTestId("run-grid-image-size-sm");
      await sm.tap();
      await expect(sm).toHaveAttribute("aria-pressed", "true");
      await waitForAnimationFrames(page, 2);
      await assertNoPageHorizontalOverflow(page);

      await page.getByTestId("run-grid-scroll").evaluate((element) => {
        element.scrollTop = 0;
        element.scrollLeft = 0;
      });
      await waitForAnimationFrames(page, 2);
      await getRow(page, 0)
        .getByTestId("run-grid-view-full-prompt")
        .first()
        .tap();
      const dialog = page.getByTestId("artist-prompt-dialog");
      await expect(dialog).toBeVisible();
      await assertNoPageHorizontalOverflow(page);
      await expect(dialog.getByTestId("artist-prompt-dialog-copy-legacy")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
    });

    test("150% 浏览器页面缩放：真实几何缩放、无整页横向溢出且核心操作可用", async ({
      page,
    }) => {
      test.slow();
      const runDir = `${ZOOM_RUN}-page-zoom`;
      await installTask24Mock(page, {
        runDir,
        scenes: EIGHT_SCENES,
        rowCount: 12,
        cellDimensions: { width: 512, height: 307 },
        descriptionZh: [
          "该模型用于验证 150% 浏览器页面缩放下的折叠与展开行为。",
          "简介内容应当自动换行，不撑出任何整页横向滚动条。",
          "第三段确保在缩放后的窄布局宽度下仍然稳定超过两行。",
          "第四段用于展开后检查可达性与滚动区域。",
        ].join("\n\n"),
        descriptionEn: [
          "This model verifies collapse and expansion behavior at 150% browser page zoom.",
          "The description should wrap without causing page-level horizontal scrolling.",
          "A third paragraph keeps the content taller than two lines in the zoomed layout.",
          "A fourth paragraph exercises reachability and the scrollable region.",
        ].join("\n\n"),
        links: {
          homepage: "https://example.com/zoom-home",
          huggingface: "https://huggingface.co/example/zoom",
          civitai: "https://civitai.com/models/240024",
        },
        workflowDownloadUrl: `/api/comfyui/run/${runDir}/workflow`,
        legacyLabels: {
          0: "masterpiece, best quality, @zoom-artist-24, tailZoomPrompt24",
        },
        styleItems: makeStyleItems(12),
      });

      let firstIteration = true;
      for (const viewport of [
        { width: 1440, height: 900 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(viewport);
        if (!firstIteration) {
          await clearStoredUiState(page);
        }
        firstIteration = false;
        await gotoModel(page, runDir, "zh");
        await waitForAnimationFrames(page, 2);
        await assertNoPageHorizontalOverflow(page);

        const probeSelector =
          viewport.width < 720
            ? '[data-testid="run-grid-scene-prev"]'
            : '[data-testid="run-grid-view-matrix"]';
        const measureZoom = () =>
          page.evaluate((selector) => {
            const probe = document.querySelector(selector);
            if (!(probe instanceof HTMLElement)) return null;
            const rect = probe.getBoundingClientRect();
            return {
              probeWidth: rect.width,
              probeHeight: rect.height,
              layoutWidth: Number.parseFloat(
                window.getComputedStyle(document.documentElement).width,
              ),
              innerWidth: window.innerWidth,
              zoom: window.getComputedStyle(document.documentElement).zoom,
            };
          }, probeSelector);

        const beforeZoom = await measureZoom();
        expect(beforeZoom, "缺少缩放前测量").not.toBeNull();
        expect(beforeZoom!.probeHeight).toBeGreaterThanOrEqual(
          viewport.width < 720 ? 31.5 : 43.5,
        );

        await page.evaluate(() => {
          document.documentElement.style.zoom = "1.5";
        });
        await expect
          .poll(async () => (await measureZoom())?.layoutWidth ?? Infinity, {
            timeout: 5_000,
          })
          .toBeLessThan(beforeZoom!.layoutWidth * 0.75);
        await waitForAnimationFrames(page, 3);
        const afterZoom = await measureZoom();
        expect(afterZoom, "缺少缩放后测量").not.toBeNull();
        expect(afterZoom!.zoom).toBe("1.5");
        expect(afterZoom!.probeHeight).toBeGreaterThan(
          beforeZoom!.probeHeight * 1.4,
        );
        expect(afterZoom!.probeHeight).toBeLessThan(
          beforeZoom!.probeHeight * 1.6,
        );
        expect(afterZoom!.probeWidth).toBeGreaterThan(
          beforeZoom!.probeWidth * 1.4,
        );
        expect(afterZoom!.probeWidth).toBeLessThan(
          beforeZoom!.probeWidth * 1.6,
        );
        expect(afterZoom!.layoutWidth).toBeLessThan(
          beforeZoom!.layoutWidth * 0.75,
        );
        expect(afterZoom!.innerWidth).toBe(beforeZoom!.innerWidth);
        await assertNoPageHorizontalOverflow(page);

        await expect(page.getByTestId("model-detail-header")).toBeVisible();
        const narrowViewport = viewport.width < 720;
        if (narrowViewport) {
          await page.getByTestId("model-detail-info-trigger").tap();
          const sheet = page.getByTestId("model-detail-info-sheet");
          await expect(sheet).toBeVisible();
          await expect(
            sheet.getByTestId("model-detail-workflow-action"),
          ).toBeVisible();
          const descToggle = sheet.getByTestId("model-description-toggle");
          await expect(descToggle).toBeVisible();
          await descToggle.tap();
          await expect(descToggle).toHaveAttribute("aria-expanded", "true");
          await waitForAnimationFrames(page, 2);
          await assertNoPageHorizontalOverflow(page);
          await descToggle.tap();
          await expect(descToggle).toHaveAttribute("aria-expanded", "false");
          await page.keyboard.press("Escape");
          await expect(sheet).not.toBeVisible();

          const galleryCard = getRow(page, 0).getByTestId(
            "run-grid-gallery-card",
          );
          await galleryCard.getByTestId("run-grid-gallery-prompt").tap();
          const galleryDialog = page.getByTestId("artist-prompt-dialog");
          await expect(galleryDialog).toBeVisible();
          await expect(galleryDialog).toContainText("tailZoomPrompt24");
          await page.keyboard.press("Escape");
          await expect(galleryDialog).not.toBeVisible();

          await page.getByTestId("run-grid-mobile-view-toggle").tap();
          await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
          await waitForAnimationFrames(page, 2);
          await assertNoPageHorizontalOverflow(page);
        } else {
          await expect(
            page.getByTestId("model-detail-workflow-action"),
          ).toBeVisible();

          const descToggle = page.getByTestId("model-description-toggle");
          await expect(descToggle).toBeVisible();
          await descToggle.tap();
          await expect(descToggle).toHaveAttribute("aria-expanded", "true");
          await waitForAnimationFrames(page, 2);
          await assertNoPageHorizontalOverflow(page);
          await descToggle.tap();
          await expect(descToggle).toHaveAttribute("aria-expanded", "false");

          if ((await runGrid(page).getAttribute("data-view-mode")) !== "single") {
            await page.getByTestId("run-grid-view-single").tap();
            await expect(runGrid(page)).toHaveAttribute(
              "data-view-mode",
              "single",
            );
          }
          const card = getRow(page, 0).getByTestId("single-column-artist-card");
          await expect(card).toBeVisible();
          const promptToggle = card.getByTestId("single-column-prompt-toggle");
          await promptToggle.tap();
          await expect(promptToggle).toHaveAttribute("aria-expanded", "true");
          await waitForAnimationFrames(page, 2);
          await assertNoPageHorizontalOverflow(page);
          await promptToggle.tap();
          await expect(promptToggle).toHaveAttribute("aria-expanded", "false");

          await page.getByTestId("run-grid-view-matrix").tap();
          await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
          await waitForAnimationFrames(page, 2);
          await assertNoPageHorizontalOverflow(page);
        }
        const mdRowHeight = await readGridRowHeight(page);
        await page.getByTestId("run-grid-image-size-sm").tap();
        await expect(page.getByTestId("run-grid-image-size-sm")).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await expect
          .poll(() => readGridRowHeight(page), { timeout: 10_000 })
          .toBeLessThan(mdRowHeight);
        const smRowHeight = await readGridRowHeight(page);
        await waitForAnimationFrames(page, 2);
        await assertNoPageHorizontalOverflow(page);
        await page.getByTestId("run-grid-image-size-lg").tap();
        await expect(page.getByTestId("run-grid-image-size-lg")).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await expect
          .poll(() => readGridRowHeight(page), { timeout: 10_000 })
          .toBeGreaterThan(mdRowHeight);
        const lgRowHeight = await readGridRowHeight(page);
        expect(lgRowHeight).toBeGreaterThan(smRowHeight);
        await waitForAnimationFrames(page, 2);
        await assertNoPageHorizontalOverflow(page);
        await page.getByTestId("run-grid-image-size-md").tap();
        await expect(page.getByTestId("run-grid-image-size-md")).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await waitForAnimationFrames(page, 2);
        await assertNoPageHorizontalOverflow(page);

        await page.getByTestId("run-grid-scroll").evaluate((element) => {
          element.scrollTop = 0;
          element.scrollLeft = 0;
        });
        await waitForAnimationFrames(page, 2);
        await getRow(page, 0)
          .getByTestId("run-grid-view-full-prompt")
          .first()
          .tap();
        const dialog = page.getByTestId("artist-prompt-dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText("tailZoomPrompt24");
        await expectTokenVisibleInside(
          dialog,
          "tailZoomPrompt24",
          "150% 页面缩放画师串弹窗",
        );
        await assertNoPageHorizontalOverflow(page);
        await page.keyboard.press("Escape");
        await expect(dialog).not.toBeVisible();
      }
    });

    test("AC7：CDP 150% 真实浏览器页面缩放（DPR 与 CSS viewport 同步缩放）后核心操作可用且无溢出", async ({
      page,
    }) => {
      test.slow();
      const runDir = `${ZOOM_RUN}-cdp-browser-zoom`;
      const longLegacy =
        "masterpiece, best quality, @cdp-zoom-artist-01, @cdp-zoom-artist-02, @cdp-zoom-artist-03, @cdp-zoom-artist-04, @cdp-zoom-artist-05, @cdp-zoom-artist-06, @cdp-zoom-artist-07, @cdp-zoom-artist-08, tailCdpZoom24";

      await installTask24Mock(page, {
        runDir,
        scenes: EIGHT_SCENES,
        rowCount: 16,
        cellDimensions: { width: 512, height: 307 },
        descriptionZh: [
          "第 1 段用于验证 150% 浏览器页面缩放后简介折叠、展开与重排的稳定性。",
          "第 2 段确保简介内容在缩减后的 CSS 视口下自然换行且无横向溢出。",
          "第 3 段保证简介稳定超过两行并呈现折叠展开按钮。",
          "第 4 段用于验证展开后的可达性与滚动区域。",
        ].join("\n\n"),
        links: {
          homepage: "https://example.com/cdp-zoom-homepage",
        },
        workflowDownloadUrl: `/api/comfyui/run/${runDir}/workflow`,
        legacyLabels: {
          0: longLegacy,
        },
        styleItems: makeStyleItems(16),
      });

      const cases = [
        {
          label: "桌面 1440×900 缩放到 150%（960×600, DPR 1.5）",
          screenWidth: 1440,
          screenHeight: 900,
          zoomedWidth: 960,
          zoomedHeight: 600,
          mobile: false,
          expectedBucket: "wide" as const,
        },
        {
          label: "平板 768×1024 缩放到 150%（512×683, DPR 1.5）",
          screenWidth: 768,
          screenHeight: 1024,
          zoomedWidth: 512,
          zoomedHeight: 683,
          mobile: true,
          expectedBucket: "narrow" as const,
        },
        {
          label: "手机 480×844 缩放到 150%（320×563, DPR 1.5）",
          screenWidth: 480,
          screenHeight: 844,
          zoomedWidth: 320,
          zoomedHeight: 563,
          mobile: true,
          expectedBucket: "narrow" as const,
        },
      ];

      const cdpSession = await page.context().newCDPSession(page);
      let firstIteration = true;
      try {
        for (const item of cases) {
          await cdpSession.send("Emulation.setDeviceMetricsOverride", {
            width: item.screenWidth,
            height: item.screenHeight,
            deviceScaleFactor: 1,
            mobile: item.mobile,
            screenWidth: item.screenWidth,
            screenHeight: item.screenHeight,
          });
          if (!firstIteration) {
            await clearStoredUiState(page);
          }
          firstIteration = false;
          await gotoModel(page, runDir, "zh");
          await waitForAnimationFrames(page, 2);

          await cdpSession.send("Emulation.setDeviceMetricsOverride", {
            width: item.zoomedWidth,
            height: item.zoomedHeight,
            deviceScaleFactor: 1.5,
            mobile: item.mobile,
            screenWidth: item.screenWidth,
            screenHeight: item.screenHeight,
          });

          await expect
            .poll(
              () =>
                page.evaluate(() => ({
                  innerWidth: window.innerWidth,
                  innerHeight: window.innerHeight,
                  dpr: window.devicePixelRatio,
                })),
              { timeout: 5_000, message: `${item.label} 缩放指标未生效` },
            )
            .toEqual({
              innerWidth: item.zoomedWidth,
              innerHeight: item.zoomedHeight,
              dpr: 1.5,
            });

          await expect(runGrid(page)).toHaveAttribute(
            "data-width-bucket",
            item.expectedBucket,
          );
          await waitForAnimationFrames(page, 3);
          await assertNoPageHorizontalOverflow(page);

          await expect(page.getByTestId("model-detail-header")).toBeVisible();
          if (item.expectedBucket === "narrow") {
            await expect(runGrid(page)).toHaveAttribute(
              "data-view-mode",
              "gallery",
            );
            await page.getByTestId("model-detail-info-trigger").click();
            const sheet = page.getByTestId("model-detail-info-sheet");
            await expect(sheet).toBeVisible();
            await expect(
              sheet.getByTestId("model-detail-workflow-action"),
            ).toBeVisible();
            const descToggle = sheet.getByTestId("model-description-toggle");
            await expect(descToggle).toBeVisible();
            await descToggle.click();
            await expect(descToggle).toHaveAttribute("aria-expanded", "true");
            await assertNoPageHorizontalOverflow(page);
            await descToggle.click();
            await expect(descToggle).toHaveAttribute("aria-expanded", "false");
            await page.keyboard.press("Escape");
            await expect(sheet).not.toBeVisible();

            const galleryCard = getRow(page, 0).getByTestId(
              "run-grid-gallery-card",
            );
            await galleryCard.getByTestId("run-grid-gallery-prompt").click();
            const galleryDialog = page.getByTestId("artist-prompt-dialog");
            await expect(galleryDialog).toBeVisible();
            await expect(galleryDialog).toContainText("tailCdpZoom24");
            await page.keyboard.press("Escape");
            await expect(galleryDialog).not.toBeVisible();

            await page.getByTestId("run-grid-mobile-view-toggle").click();
            await expect(runGrid(page)).toHaveAttribute(
              "data-view-mode",
              "matrix",
            );
            await waitForAnimationFrames(page, 2);
            await assertNoPageHorizontalOverflow(page);
          } else {
            await expect(
              page.getByTestId("model-detail-workflow-action"),
            ).toBeVisible();

            const descToggle = page.getByTestId("model-description-toggle");
            await expect(descToggle).toBeVisible();
            await descToggle.click();
            await expect(descToggle).toHaveAttribute("aria-expanded", "true");
            await assertNoPageHorizontalOverflow(page);
            await descToggle.click();
            await expect(descToggle).toHaveAttribute("aria-expanded", "false");

            if (
              (await runGrid(page).getAttribute("data-view-mode")) !== "single"
            ) {
              await page.getByTestId("run-grid-view-single").click();
              await expect(runGrid(page)).toHaveAttribute(
                "data-view-mode",
                "single",
              );
            }
            const card = getRow(page, 0).getByTestId("single-column-artist-card");
            await expect(card).toBeVisible();
            const promptToggle = card.getByTestId("single-column-prompt-toggle");
            await promptToggle.click();
            await expect(promptToggle).toHaveAttribute("aria-expanded", "true");
            await assertNoPageHorizontalOverflow(page);
            await promptToggle.click();
            await expect(promptToggle).toHaveAttribute("aria-expanded", "false");

            await page.getByTestId("run-grid-view-matrix").click();
            await expect(runGrid(page)).toHaveAttribute(
              "data-view-mode",
              "matrix",
            );
            await waitForAnimationFrames(page, 2);
            await assertNoPageHorizontalOverflow(page);
          }

          const mdRowHeight = await readGridRowHeight(page);
          await page.getByTestId("run-grid-image-size-sm").click();
          await expect
            .poll(() => readGridRowHeight(page), { timeout: 10_000 })
            .toBeLessThan(mdRowHeight);
          await assertNoPageHorizontalOverflow(page);

          await page.getByTestId("run-grid-image-size-lg").click();
          await expect
            .poll(() => readGridRowHeight(page), { timeout: 10_000 })
            .toBeGreaterThan(mdRowHeight);
          await assertNoPageHorizontalOverflow(page);

          await page.getByTestId("run-grid-image-size-md").click();
          await expect(
            page.getByTestId("run-grid-image-size-md"),
          ).toHaveAttribute("aria-pressed", "true");

          await getRow(page, 0)
            .getByTestId("run-grid-view-full-prompt")
            .first()
            .click();
          const dialog = page.getByTestId("artist-prompt-dialog");
          await expect(dialog).toBeVisible();
          await expect(dialog).toContainText("tailCdpZoom24");
          await assertNoPageHorizontalOverflow(page);
          await page.keyboard.press("Escape");
          await expect(dialog).not.toBeVisible();
        }
      } finally {
        await cdpSession
          .send("Emulation.clearDeviceMetricsOverride")
          .catch(() => {});
        await cdpSession.detach().catch(() => {});
      }
    });
  });
});

test.describe("task 24: 移动端双列画廊与行头置顶矩阵核心验收", () => {
  test("390×844 默认双列画廊同屏 ≥4 张图、详情抽屉完整信息、紧凑矩阵多场景对照", async ({
    page,
  }) => {
    test.slow();
    const runDir = "e2e-task24-mobile-core";
    const workflowUrl = `/api/comfyui/run/${runDir}/workflow`;
    const links = {
      homepage: "https://example.com/mobile-core-home",
      huggingface: "https://huggingface.co/example/mobile-core",
      civitai: "https://civitai.com/models/240024",
    };
    await page.setViewportSize({ width: 390, height: 844 });
    await installTask24Mock(page, {
      runDir,
      scenes: EIGHT_SCENES,
      rowCount: 12,
      cellDimensions: { width: 512, height: 768 },
      modelName: "移动端核心验收模型",
      descriptionZh: "完整模型简介：包含多场景对比与画风探索说明。",
      links,
      workflowDownloadUrl: workflowUrl,
      styleItems: makeStyleItems(12),
    });
    await gotoModel(page, runDir, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "narrow");
    await expect(page.locator("main")).toHaveAttribute(
      "data-hide-mobile-footer",
      "true",
    );
    await expect(page.locator('[data-site-footer="true"]')).toBeHidden();

    const header = page.getByTestId("model-detail-header");
    await expect(header).toBeVisible();
    const headerBox = await header.boundingBox();
    expect(headerBox).not.toBeNull();
    expect(headerBox!.height).toBeLessThanOrEqual(44);
    await expect(page.getByTestId("model-detail-status-badge")).toHaveText(
      "已完结",
    );
    await expect(page.getByTestId("model-detail-info-trigger")).toBeVisible();
    await assertNoPageHorizontalOverflow(page);

    const collectVisibleGalleryCards = () =>
      page.evaluate(() => {
        const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
        if (!scroll) return [];
        const scrollRect = scroll.getBoundingClientRect();
        return Array.from(
          document.querySelectorAll('[data-testid="run-grid-gallery-card"]'),
        )
          .filter((card) => {
            const rect = card.getBoundingClientRect();
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              rect.bottom > scrollRect.top + 40 &&
              rect.top < scrollRect.bottom - 40
            );
          })
          .map((card) => {
            const rect = card.getBoundingClientRect();
            return {
              left: Math.round(rect.left),
              top: Math.round(rect.top),
              rowIndex: card.getAttribute("data-row-index"),
            };
          });
      });

    await expect
      .poll(async () => (await collectVisibleGalleryCards()).length, {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(4);
    const galleryCards = await collectVisibleGalleryCards();
    expect(new Set(galleryCards.map((card) => card.left)).size).toBeGreaterThanOrEqual(2);
    expect(new Set(galleryCards.map((card) => card.top)).size).toBeGreaterThanOrEqual(2);
    const overscanInertState = await page.evaluate(() => {
      const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
      if (!scroll) return { mounted: 0, withoutInert: 0 };
      const scrollRect = scroll.getBoundingClientRect();
      const overscanRows = Array.from(
        document.querySelectorAll('[data-testid="run-grid-gallery-row"]'),
      ).filter((row) => {
        const rect = row.getBoundingClientRect();
        return rect.bottom <= scrollRect.top || rect.top >= scrollRect.bottom;
      });
      return {
        mounted: overscanRows.length,
        withoutInert: overscanRows.filter((row) => !row.hasAttribute("inert"))
          .length,
      };
    });
    expect(overscanInertState.mounted).toBeGreaterThan(0);
    expect(overscanInertState.withoutInert).toBe(0);
    await expect(page.getByTestId("run-grid-gallery-card").first()).toBeVisible();
    await expect(page.getByTestId("run-grid-image").first()).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );

    // 点击「详情」打开模型信息抽屉：简介、外链和工作流下载入口完整保留。
    await page.getByTestId("model-detail-info-trigger").tap();
    const sheet = page.getByTestId("model-detail-info-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("移动端核心验收模型");
    await expect(sheet).toContainText(runDir);
    await expect(sheet).toContainText("完整模型简介");
    await expect(sheet.getByTestId("model-detail-homepage-link")).toHaveAttribute(
      "href",
      links.homepage,
    );
    await expect(
      sheet.getByTestId("model-detail-huggingface-link"),
    ).toHaveAttribute("href", links.huggingface);
    await expect(sheet.getByTestId("model-detail-civitai-link")).toHaveAttribute(
      "href",
      links.civitai,
    );
    await expect(sheet.getByTestId("model-detail-workflow-action")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).not.toBeVisible();

    // 一键切换到行头置顶紧凑矩阵：2 列 2 行多场景对照，3 列密度同屏 ≥6 张。
    await page.getByTestId("run-grid-mobile-view-toggle").tap();
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(page.getByTestId("run-grid-compact-scene-header")).toBeVisible();
    await expect(page.getByTestId("run-grid-compact-matrix-hint")).toContainText(
      "场景",
    );

    const collectVisibleMatrixImages = () =>
      page.evaluate(() => {
        const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
        if (!scroll) return [];
        const scrollRect = scroll.getBoundingClientRect();
        return Array.from(
          document.querySelectorAll('img[data-testid="run-grid-image"]'),
        )
          .filter((image) => {
            const rect = image.getBoundingClientRect();
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              rect.bottom > scrollRect.top + 26 &&
              rect.top < scrollRect.bottom - 8 &&
              rect.left >= scrollRect.left - 1 &&
              rect.right <= scrollRect.right + 1
            );
          })
          .map((image) => ({
            xIndex: image.getAttribute("data-x-index"),
            left: Math.round(image.getBoundingClientRect().left),
            top: Math.round(image.getBoundingClientRect().top),
          }));
      });

    await expect
      .poll(async () => (await collectVisibleMatrixImages()).length, {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(4);
    const matrixMd = await collectVisibleMatrixImages();
    expect(new Set(matrixMd.map((image) => image.xIndex)).size).toBeGreaterThanOrEqual(2);
    expect(new Set(matrixMd.map((image) => image.left)).size).toBeGreaterThanOrEqual(2);
    expect(new Set(matrixMd.map((image) => image.top)).size).toBeGreaterThanOrEqual(2);
    await assertNoPageHorizontalOverflow(page);

    await page.getByTestId("run-grid-image-size-sm").tap();
    await expect(page.getByTestId("run-grid-image-size-sm")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect
      .poll(async () => (await collectVisibleMatrixImages()).length, {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(6);
    const matrixSm = await collectVisibleMatrixImages();
    expect(new Set(matrixSm.map((image) => image.xIndex)).size).toBeGreaterThanOrEqual(3);
    await assertNoPageHorizontalOverflow(page);
  });

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
  ]) {
    test(`桌面 ${viewport.width}×${viewport.height} 矩阵与标题栏零回归`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const runDir = `e2e-task24-desktop-regression-${viewport.width}`;
      await installTask24Mock(page, {
        runDir,
        scenes: EIGHT_SCENES,
        rowCount: 8,
        cellDimensions: { width: 512, height: 307 },
        modelName: "桌面回归模型",
        descriptionZh: "桌面端保持完整标题栏与矩阵布局。",
        links: { homepage: "https://example.com/desktop-home" },
        workflowDownloadUrl: `/api/comfyui/run/${runDir}/workflow`,
      });
      await gotoModel(page, runDir, "zh");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");
      await expect(page.locator('[data-site-footer="true"]')).toBeVisible();

      const header = page.getByTestId("model-detail-header");
      await expect(header).toBeVisible();
      await expect(header.getByRole("heading", { level: 1 })).toHaveText(
        "桌面回归模型",
      );
      await expect(page.getByTestId("model-detail-status-badge")).toHaveText(
        "已完结",
      );
      await expect(page.getByTestId("model-description-markdown")).toBeVisible();
      await expect(page.getByTestId("model-detail-homepage-link")).toBeVisible();
      await expect(page.getByTestId("model-detail-workflow-action")).toBeVisible();
      await expect(page.getByTestId("model-detail-info-trigger")).toHaveCount(0);
      await expect(page.getByTestId("run-grid-mobile-bar")).toHaveCount(0);
      await expect(page.getByTestId("run-grid-corner")).toBeVisible();
      const label0Box = await getRow(page, 0)
        .getByTestId("run-grid-y-label")
        .boundingBox();
      expect(label0Box).not.toBeNull();
      expect(label0Box!.width).toBeGreaterThanOrEqual(218);
      expect(label0Box!.width).toBeLessThanOrEqual(222);
      await expect(page.getByTestId("run-grid-view-single")).toBeVisible();
      await expect(page.getByTestId("run-grid-view-matrix")).toBeVisible();
      await assertNoPageHorizontalOverflow(page);

      await page.getByTestId("run-grid-view-single").click();
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "single");
      await expect(page.getByTestId("single-column-artist-card").first()).toBeVisible();
      await assertNoPageHorizontalOverflow(page);
      await page.getByTestId("run-grid-view-matrix").click();
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    });
  }
});
