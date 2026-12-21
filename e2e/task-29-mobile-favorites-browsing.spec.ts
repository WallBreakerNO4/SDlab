import { expect, test, type Locator, type Page } from "@playwright/test";

const BLURHASH = "LEHV6nWB2yk8pyo0adR*.7kCMdnj";
const RUN_ALPHA = "run-alpha";
const RUN_BETA = "run-beta";
const RUN_WIP = "run-wip";
const SHARED_LABEL = "Shared Text Style";
const SNAPSHOT_LABEL = "Snapshot Only Label";
const STYLE_KEY = "colA:0";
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
  status: "complete" | "in_progress";
  x_columns: XColumnFixture[];
};

type FavoriteFixture = {
  style_key: string;
  label: string;
  created_at: string;
};

type PlacementFixture = {
  run_dir: string;
  y_index: number;
};

type CellSpec = {
  x_index: number;
  batch_indexes: number[];
};

type SliceRequestRecord = {
  style_keys: string[];
  run_dirs: string[];
  startedAt: number;
};

type SliceCompletionRecord = {
  run_dirs: string[];
  outcome: "fulfilled" | "aborted";
  completedAt: number;
};

type DeferredSliceGate = {
  promise: Promise<void>;
  release: () => void;
  started: Promise<void>;
  markStarted: () => void;
};

type PrivateObjectRequestRecord = {
  key: string;
  grant: string;
  proof: string | null;
};

type ParsedMediaKey = {
  runDir: string;
  yIndex: number;
  xIndex: number;
  batchIndex: number;
  variant: "thumb" | "display";
};

type FavoritesMockState = {
  favorites: FavoriteFixture[];
  sliceRequests: SliceRequestRecord[];
  sliceCompletions: SliceCompletionRecord[];
  onSliceCompletion?: (completion: SliceCompletionRecord) => void;
  sliceGatesByRunDir: Record<string, DeferredSliceGate>;
  deletedStyleKeys: string[];
  rowRequests: PrivateObjectRequestRecord[];
  mediaRequests: PrivateObjectRequestRecord[];
  invalidPrivateRequests: string[];
  sliceDelayMs: number;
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
];

const FAVORITES: FavoriteFixture[] = [
  {
    style_key: "colA:0",
    label: SHARED_LABEL,
    created_at: "2026-04-06T00:00:00.000Z",
  },
  {
    style_key: "colB:0",
    label: SHARED_LABEL,
    created_at: "2026-04-05T00:00:00.000Z",
  },
  {
    style_key: "colA:7",
    label: SNAPSHOT_LABEL,
    created_at: "2026-04-04T00:00:00.000Z",
  },
  {
    style_key: "colA:8",
    label: "Padding Style 8",
    created_at: "2026-04-03T00:00:00.000Z",
  },
  {
    style_key: "colA:9",
    label: "Padding Style 9",
    created_at: "2026-04-02T00:00:00.000Z",
  },
  {
    style_key: "colA:10",
    label: "Padding Style 10",
    created_at: "2026-04-01T00:00:00.000Z",
  },
  {
    style_key: "colA:11",
    label: "Padding Style 11",
    created_at: "2026-03-31T00:00:00.000Z",
  },
  {
    style_key: "colA:12",
    label: "Padding Style 12",
    created_at: "2026-03-30T00:00:00.000Z",
  },
  {
    style_key: "colA:13",
    label: "Padding Style 13",
    created_at: "2026-03-29T00:00:00.000Z",
  },
];

const PLACEMENTS: Record<string, PlacementFixture[]> = {
  "colA:0": [
    { run_dir: RUN_ALPHA, y_index: 4 },
    { run_dir: RUN_BETA, y_index: 19 },
  ],
  "colB:0": [{ run_dir: RUN_ALPHA, y_index: 11 }],
  "colA:7": [
    { run_dir: RUN_ALPHA, y_index: 2 },
    { run_dir: RUN_BETA, y_index: 0 },
  ],
  "colA:8": [
    { run_dir: RUN_ALPHA, y_index: 5 },
    { run_dir: RUN_BETA, y_index: 1 },
  ],
  "colA:9": [
    { run_dir: RUN_ALPHA, y_index: 6 },
    { run_dir: RUN_BETA, y_index: 2 },
  ],
  "colA:10": [
    { run_dir: RUN_ALPHA, y_index: 7 },
    { run_dir: RUN_BETA, y_index: 3 },
  ],
  "colA:11": [
    { run_dir: RUN_ALPHA, y_index: 8 },
    { run_dir: RUN_BETA, y_index: 4 },
  ],
  "colA:12": [
    { run_dir: RUN_ALPHA, y_index: 9 },
    { run_dir: RUN_BETA, y_index: 5 },
  ],
  "colA:13": [
    { run_dir: RUN_ALPHA, y_index: 10 },
    { run_dir: RUN_BETA, y_index: 6 },
  ],
};

function releaseIdFor(runDir: string): string {
  return `${runDir}-release`;
}

function grantFor(runDir: string): string {
  return `grant-${runDir}`;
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

function createDeferredSliceGate(): DeferredSliceGate {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRowCellSpecs(runDir: string, yIndex: number): CellSpec[] {
  if (runDir === RUN_ALPHA && yIndex === 4) {
    return [
      { x_index: 0, batch_indexes: [0, 1] },
      { x_index: 1, batch_indexes: [0, 1] },
    ];
  }
  return [
    { x_index: 0, batch_indexes: [0] },
    { x_index: 1, batch_indexes: [0] },
  ];
}

function buildBlurhashes(runDir: string, yIndex: number) {
  return getRowCellSpecs(runDir, yIndex).flatMap(
    (cell): [number, number, string][] =>
      cell.batch_indexes.map((batchIndex): [number, number, string] => [
        cell.x_index,
        batchIndex,
        BLURHASH,
      ]),
  );
}

function buildRowPayload(runDir: string, yIndex: number) {
  const cells = getRowCellSpecs(runDir, yIndex).map((cellSpec) => ({
    x_index: cellSpec.x_index,
    y_index: yIndex,
    items: cellSpec.batch_indexes.map((batchIndex) => ({
      batch_index: batchIndex,
      category: "normal",
      width: 512,
      height: 768,
      blurhash: BLURHASH,
      meta: {
        seed: String(29000 + yIndex * 10 + cellSpec.x_index * 2 + batchIndex),
        prompt_id: null,
        prompt_hash: `t29-${runDir}-${yIndex}-${cellSpec.x_index}-${batchIndex}`,
        positive_prompt: `task29 prompt ${runDir} ${cellSpec.x_index}-${yIndex}#${batchIndex}`,
        y_value: `Row ${yIndex}`,
      },
      thumb: {
        webp: {
          bucket: "private",
          cache_key: `t29-${runDir}-${yIndex}-${cellSpec.x_index}-${batchIndex}-thumb`,
          key: `runs/${runDir}/media/${cellSpec.x_index}-${yIndex}/batch${batchIndex}/thumb_webp.webp`,
        },
      },
      display: {
        webp: {
          bucket: "private",
          cache_key: `t29-${runDir}-${yIndex}-${cellSpec.x_index}-${batchIndex}-display`,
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
    /\/media\/(\d+)-(\d+)\/batch(\d+)\/(thumb|display)_webp\.webp$/,
  );
  const x = match ? match[1] : "0";
  const y = match ? match[2] : "0";
  const batch = match ? match[3] : "0";
  const variant = match ? match[4] : "thumb";
  const fill = variant === "display" ? "#245c73" : "#5b5fc7";
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="390" height="570" viewBox="0 0 390 570">',
    `<rect width="390" height="570" fill="${fill}"/>`,
    `<text x="16" y="48" font-size="20" fill="#ffffff">${variant}-${x}-${y}-b${batch}</text>`,
    "</svg>",
  ].join("");
}

function hasKnownPlacement(runDir: string, yIndex: number): boolean {
  return Object.values(PLACEMENTS).some((placements) =>
    placements.some(
      (placement) =>
        placement.run_dir === runDir && placement.y_index === yIndex,
    ),
  );
}

async function installFavoritesMocks(page: Page) {
  const state: FavoritesMockState = {
    favorites: FAVORITES.map((favorite) => ({ ...favorite })),
    sliceRequests: [],
    sliceCompletions: [],
    sliceGatesByRunDir: {},
    deletedStyleKeys: [],
    rowRequests: [],
    mediaRequests: [],
    invalidPrivateRequests: [],
    sliceDelayMs: 0,
  };

  await page.route(
    /\/api\/viewer\/style-comparison(?:\?.*)?$/,
    async (route) => {
      if (route.request().method() !== "GET") {
        await route.fulfill({ status: 405, json: { error: "method" } });
        return;
      }
      await route.fulfill({
        status: 200,
        json: {
          favorites: state.favorites,
          models: MODELS,
          next_cursor: null,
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
      state.sliceRequests.push({
        style_keys: styleKeys,
        run_dirs: runDirs,
        startedAt: Date.now(),
      });
      const gatedRunDir = runDirs.find(
        (runDir) => state.sliceGatesByRunDir[runDir],
      );
      if (gatedRunDir) {
        const gate = state.sliceGatesByRunDir[gatedRunDir];
        gate.markStarted();
        await gate.promise;
      }
      if (state.sliceDelayMs > 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, state.sliceDelayMs),
        );
      }

      const access = runDirs
        .filter((runDir) => MODELS.some((model) => model.run_dir === runDir))
        .map((runDir) => ({
          run_dir: runDir,
          release_id: releaseIdFor(runDir),
          viewer_variant: "auth_sfw",
          grant: grantFor(runDir),
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        }));
      const placements: Record<
        string,
        Array<{
          run_dir: string;
          y_index: number;
          blurhashes: [number, number, string][];
        }>
      > = {};
      for (const styleKey of styleKeys) {
        placements[styleKey] = (PLACEMENTS[styleKey] ?? [])
          .filter((placement) => runDirs.includes(placement.run_dir))
          .map((placement) => ({
            run_dir: placement.run_dir,
            y_index: placement.y_index,
            blurhashes: buildBlurhashes(
              placement.run_dir,
              placement.y_index,
            ),
          }));
      }
      let outcome: SliceCompletionRecord["outcome"] = "fulfilled";
      try {
        await route.fulfill({ status: 200, json: { access, placements } });
      } catch {
        outcome = "aborted";
      }
      const completion: SliceCompletionRecord = {
        run_dirs: runDirs,
        outcome,
        completedAt: Date.now(),
      };
      state.sliceCompletions.push(completion);
      state.onSliceCompletion?.(completion);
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
      const favorite = state.favorites.find(
        (item) => item.style_key === styleKey,
      );
      if (!favorite) {
        await route.fulfill({ status: 404, json: { error: "not found" } });
        return;
      }
      await route.fulfill({
        status: 200,
        json: { favorite, models: MODELS },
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
      state.favorites = state.favorites.filter(
        (item) => item.style_key !== styleKey,
      );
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
      state.rowRequests.push({ key, grant, proof });
      if (
        releaseId !== releaseIdFor(runDir) ||
        viewerVariant !== "auth_sfw" ||
        !hasKnownPlacement(runDir, yIndex)
      ) {
        await route.fulfill({ status: 404, json: { error: "not found" } });
        return;
      }
      await route.fulfill({
        status: 200,
        json: buildRowPayload(runDir, yIndex),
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
      if (
        !parsed ||
        !hasKnownPlacement(parsed.runDir, parsed.yIndex) ||
        grant !== grantFor(parsed.runDir) ||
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

  return { state };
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
    id: "e2e-task29-mock-user",
    aud: "authenticated",
    role: "authenticated",
    email: "task29-mock@example.com",
    email_confirmed_at: timestamp,
    phone: "",
    confirmed_at: timestamp,
    last_sign_in_at: timestamp,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "Task29 Mock", name: "Task29 Mock" },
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

async function centerTargetInContainer(
  page: Page,
  containerTestId: string,
  target: Locator,
  options: { minScroll?: number; scrollLeft?: number } = {},
) {
  await target.evaluate(
    (targetEl, params) => {
      const containerEl = document.querySelector<HTMLElement>(
        `[data-testid="${params.containerTestId}"]`,
      );
      if (!containerEl) throw new Error("scroll container not found");
      const containerRect = containerEl.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      const targetTopInContent =
        targetRect.top - containerRect.top + containerEl.scrollTop;
      const desired = Math.max(
        params.minScroll,
        targetTopInContent +
          targetRect.height / 2 -
          containerEl.clientHeight / 2,
      );
      containerEl.scrollTop = desired;
      if (typeof params.scrollLeft === "number") {
        containerEl.scrollLeft = params.scrollLeft;
      }
    },
    {
      containerTestId,
      minScroll: options.minScroll ?? 0,
      scrollLeft: options.scrollLeft,
    },
  );
  await waitForAnimationFrames(page, 3);
}

async function waitForScrollSettled(page: Page, container: Locator) {
  let last = Number.NaN;
  let stable = 0;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const current = await container.evaluate((el) => Math.round(el.scrollTop));
    if (current === last) {
      stable += 1;
      if (stable >= 2) return current;
    } else {
      stable = 0;
      last = current;
    }
    await page.waitForTimeout(50);
  }
  return last;
}

async function dispatchTouchSwipe(locator: Locator, dx: number, dy = 0) {
  await locator.evaluate(
    (element, delta) => {
      const rect = element.getBoundingClientRect();
      const startX = rect.left + rect.width / 2;
      const startY = rect.top + rect.height / 2;
      const makeTouch = (x: number, y: number) =>
        new Touch({
          identifier: 7,
          target: element,
          clientX: x,
          clientY: y,
          pageX: x + window.scrollX,
          pageY: y + window.scrollY,
          screenX: x,
          screenY: y,
        });
      const start = makeTouch(startX, startY);
      const end = makeTouch(startX + delta.dx, startY + delta.dy);
      element.dispatchEvent(
        new TouchEvent("touchstart", {
          bubbles: true,
          cancelable: true,
          touches: [start],
          targetTouches: [start],
          changedTouches: [start],
        }),
      );
      element.dispatchEvent(
        new TouchEvent("touchmove", {
          bubbles: true,
          cancelable: true,
          touches: [end],
          targetTouches: [end],
          changedTouches: [end],
        }),
      );
      element.dispatchEvent(
        new TouchEvent("touchend", {
          bubbles: true,
          cancelable: true,
          touches: [],
          targetTouches: [],
          changedTouches: [end],
        }),
      );
    },
    { dx, dy },
  );
}

async function tapViewerStage(page: Page) {
  await page.getByTestId("viewer-stage").tap({ position: { x: 40, y: 80 } });
}

function favoriteCard(page: Page, styleKey: string): Locator {
  return page.locator(
    `[data-testid="favorites-mobile-card"][data-style-key="${styleKey}"]`,
  );
}

async function scrollMobileCardToTop(page: Page, styleKey: string) {
  await page.evaluate((key) => {
    const container = document.querySelector<HTMLElement>(
      '[data-testid="favorites-mobile-scroll"]',
    );
    if (!container) throw new Error("favorites-mobile-scroll not found");
    const card = container.querySelector<HTMLElement>(
      `[data-testid="favorites-mobile-card"][data-style-key="${key}"]`,
    );
    if (!card) throw new Error(`favorites-mobile-card ${key} not found`);
    const containerRect = container.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    container.scrollTop += cardRect.top - containerRect.top;
  }, styleKey);
  await waitForAnimationFrames(page, 4);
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

async function expectViewerDisplayLoaded(
  mocks: { state: FavoritesMockState },
  dialog: Locator,
  item: { runDir: string; yIndex: number; xIndex: number; batchIndex: number },
) {
  const key = expectedMediaKey(
    item.runDir,
    item.yIndex,
    item.xIndex,
    item.batchIndex,
    "display",
  );
  const expectedProof = proofFor(
    item.runDir,
    item.yIndex,
    item.xIndex,
    item.batchIndex,
  );
  await expect
    .poll(
      () =>
        mocks.state.mediaRequests.some(
          (request) =>
            request.key === key &&
            request.grant === grantFor(item.runDir) &&
            request.proof === expectedProof,
        ),
      {
        message: `应请求 ${key} 且携带 item 级 proof ${expectedProof}`,
        timeout: 10_000,
      },
    )
    .toBe(true);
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

test.describe("task 29: guest login gate", () => {
  test("zh/en 在 320x568 与 844x390 显示登录门控、无横向溢出、按钮热区达标并可打开登录弹窗", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const viewports = [
      { width: 320, height: 568 },
      { width: 844, height: 390 },
    ];
    const cases = [
      {
        locale: "zh",
        heading: "登录以查看收藏",
        button: "登录 / 注册",
      },
      {
        locale: "en",
        heading: "Sign in to view favorites",
        button: "Sign in / Register",
      },
    ] as const;

    for (const item of cases) {
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        await page.goto(`/${item.locale}/favorites`);
        await expect(
          page.getByRole("heading", { name: item.heading }),
        ).toBeVisible();
        const loginButton = page.getByRole("button", {
          name: item.button,
          exact: true,
        });
        await expect(loginButton).toBeVisible();
        await expectNoHorizontalOverflow(
          page,
          `游客登录门控 ${item.locale} ${viewport.width}x${viewport.height}`,
        );
        await expectTouchTargetAtLeast44(
          loginButton,
          `游客登录门控按钮 ${item.locale} ${viewport.width}x${viewport.height}`,
        );

        await loginButton.click();
        const dialog = page.getByTestId("auth-login-dialog");
        await expect(dialog).toBeVisible();
        await expect(
          dialog.getByRole("button", { name: /GitHub/ }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      }
    }
  });
});

test.describe("task 29: mobile single-model favorites browsing", () => {
  test.use({
    viewport: MOBILE_VIEWPORT,
    hasTouch: true,
    isMobile: true,
  });

  test("窄屏顶部信息前置、模型切换、进行中评测排除、style_key 防错配与取消收藏", async ({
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

    const header = page.getByTestId("favorites-mobile-header");
    const list = page.getByTestId("favorites-mobile-list");
    const scroll = page.getByTestId("favorites-mobile-scroll");
    const colA0 = favoriteCard(page, "colA:0");
    const colB0 = favoriteCard(page, "colB:0");
    const colA7 = favoriteCard(page, "colA:7");

    await expect(header).toBeVisible();
    await expect(list).toBeVisible();
    await expect(colA0).toBeVisible();
    await expect(header.getByRole("heading", { name: "模型对比" })).toBeVisible();
    await expect(header).toContainText(
      "比较同一画师提示词在不同模型下的生成结果。",
    );
    await expect(page.getByTestId("favorites-mobile-summary")).toHaveText(
      "9 条收藏 · 2 个已完结评测",
    );
    await expect(page.getByTestId("favorites-mobile-mode-bar")).toBeVisible();
    const singleModeButton = page
      .getByTestId("favorites-mobile-mode-bar")
      .getByRole("button", { name: "单模型浏览" });
    await expect(singleModeButton).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("comparison-in-progress-note")).toHaveText(
      "评测中的模型暂不参与对比，完结后自动加入。",
    );
    await expect(
      page.getByTestId("favorites-mobile-model-switcher"),
    ).toBeVisible();

    const headerBox = await header.boundingBox();
    const listBox = await list.boundingBox();
    const firstCardBox = await colA0.boundingBox();
    expect(headerBox, "favorites-mobile-header 缺少 boundingBox").not.toBeNull();
    expect(listBox, "favorites-mobile-list 缺少 boundingBox").not.toBeNull();
    expect(firstCardBox, "首张卡片缺少 boundingBox").not.toBeNull();
    expect(headerBox!.y).toBeLessThan(listBox!.y);
    expect(headerBox!.y + headerBox!.height).toBeLessThanOrEqual(
      listBox!.y + 1,
    );
    expect(headerBox!.y + headerBox!.height).toBeLessThanOrEqual(
      firstCardBox!.y + 1,
    );

    const scrollMetrics = await scroll.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(
      scrollMetrics.scrollHeight - scrollMetrics.clientHeight,
      "390x844 下收藏列表应可纵向滚动超过 200px",
    ).toBeGreaterThan(200);

    await expectTouchTargetAtLeast44(singleModeButton, "单模型模式按钮");
    const menuTrigger = page.getByTestId("favorites-mobile-model-menu-trigger");
    await expectTouchTargetAtLeast44(menuTrigger, "模型切换菜单按钮");

    // 打开模型菜单：进行中评测禁用 + 徽章
    await menuTrigger.tap();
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
    await expect(
      wipItem.getByTestId("comparison-model-status-badge"),
    ).toHaveText("评测中");
    await expect(
      page.getByRole("menuitemcheckbox", { name: /Model Alpha/ }),
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(wipItem).toBeHidden();

    // 初始 slice 请求：仅单模型 run-alpha，不含 run-wip
    await expect
      .poll(() => mocks.state.sliceRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    expect(mocks.state.sliceRequests[0].run_dirs).toEqual([RUN_ALPHA]);
    expect(mocks.state.sliceRequests[0].style_keys.length).toBeLessThanOrEqual(
      6,
    );
    expect(mocks.state.sliceRequests[0].style_keys).toEqual(
      FAVORITES.slice(0, 6).map((favorite) => favorite.style_key),
    );

    // Model Alpha 下初始内容
    await expect(colA0).toContainText(SHARED_LABEL);
    await expect(
      colA0.getByRole("link", { name: SHARED_LABEL, exact: true }),
    ).toHaveAttribute("href", "/zh/favorites/colA%3A0");
    await expect(colA0.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 5 行",
    );
    const colA0Jump = colA0.getByTestId("favorites-mobile-jump-link");
    await expect(colA0Jump).toHaveAttribute("href", "/zh/models/run-alpha#5");
    await expect(colA0Jump).toHaveAttribute(
      "aria-label",
      "跳转到 Model Alpha 的第 5 行",
    );
    await expect(colA0Jump).toContainText("跳转到 Model Alpha 的第 5 行");
    const colA0Image = colA0.getByTestId("run-grid-image");
    await expect(colA0Image).toHaveAttribute(
      "alt",
      "Shared Text Style × Model Alpha",
    );
    await expect(colA0Image).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(colA0Image).toHaveAttribute("src", /^blob:/);

    await expect(colB0).toContainText(SHARED_LABEL);
    await expect(colB0.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 12 行",
    );
    await expect(
      colB0.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-alpha#12");
    await expect(
      colB0.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("aria-label", "跳转到 Model Alpha 的第 12 行");

    await expect(colA7).toContainText(SNAPSHOT_LABEL);
    await expect(colA7.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 3 行",
    );
    await expect(
      colA7.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-alpha#3");
    await expect(
      colA7.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("aria-label", "跳转到 Model Alpha 的第 3 行");

    // 私有 row / 媒体请求必须携带 grant
    await expect
      .poll(() => mocks.state.rowRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    await expect
      .poll(() => mocks.state.mediaRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    expect(mocks.state.invalidPrivateRequests).toEqual([]);
    for (const request of [
      ...mocks.state.rowRequests,
      ...mocks.state.mediaRequests,
    ]) {
      expect(request.grant, `私有请求缺少 grant: ${request.key}`).toBeTruthy();
      const runDir = request.key.match(/^runs\/([^/]+)\//)?.[1] ?? "";
      expect(request.grant, `私有请求 grant 不匹配: ${request.key}`).toBe(
        grantFor(runDir),
      );
    }
    expect(
      mocks.state.mediaRequests.some((request) =>
        request.key.startsWith(`runs/${RUN_ALPHA}/media/`),
      ),
      "应请求 run-alpha 的私有媒体",
    ).toBe(true);
    expect(
      mocks.state.mediaRequests.some((request) =>
        request.key.includes(`runs/${RUN_WIP}/`),
      ),
    ).toBe(false);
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

    // 触摸切换到 Model Beta
    const alphaOption = page.locator(
      `[data-testid="favorites-mobile-model-option"][data-run-dir="${RUN_ALPHA}"]`,
    );
    const betaOption = page.locator(
      `[data-testid="favorites-mobile-model-option"][data-run-dir="${RUN_BETA}"]`,
    );
    await expectTouchTargetAtLeast44(betaOption, "Model Beta 切换按钮");
    await betaOption.tap();
    await expect(betaOption).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(() =>
        mocks.state.sliceRequests.some(
          (request) =>
            request.run_dirs.length === 1 &&
            request.run_dirs[0] === RUN_BETA,
        ),
      )
      .toBe(true);

    await expect(colA0.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 20 行",
    );
    const colA0BetaJump = colA0.getByTestId("favorites-mobile-jump-link");
    await expect(colA0BetaJump).toHaveAttribute(
      "href",
      "/zh/models/run-beta#20",
    );
    await expect(colA0BetaJump).toHaveAttribute(
      "aria-label",
      "跳转到 Model Beta 的第 20 行",
    );
    const colA0BetaImage = colA0.getByTestId("run-grid-image");
    await expect(colA0BetaImage).toHaveAttribute(
      "alt",
      "Shared Text Style × Model Beta",
    );
    await expect(colA0BetaImage).toHaveClass(/opacity-100/, {
      timeout: 10_000,
    });
    await expect(
      mocks.state.mediaRequests.some((request) =>
        request.key.startsWith(`runs/${RUN_BETA}/media/`),
      ),
      "切换到 Model Beta 后应请求 run-beta 的私有媒体",
    ).toBe(true);

    // 同文本不同 style_key：colB:0 在 run-beta 无 placement，必须显示暂无图片
    await expect(colB0.getByTestId("favorites-mobile-image-frame")).toContainText(
      "暂无图片",
    );
    await expect(colB0.getByTestId("favorites-mobile-line-badge")).toHaveCount(
      0,
    );
    await expect(colB0.getByTestId("favorites-mobile-jump-link")).toHaveCount(
      0,
    );
    await expect(
      colB0.getByTestId("favorites-mobile-image-trigger"),
    ).toHaveCount(0);

    // 文本快照不同但 style_key 对应准确
    await expect(colA7.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 1 行",
    );
    await expect(
      colA7.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-beta#1");
    await expect(
      colA7.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("aria-label", "跳转到 Model Beta 的第 1 行");

    // 切回 Model Alpha，内容、行号与链接全部恢复
    await expectTouchTargetAtLeast44(alphaOption, "Model Alpha 切换按钮");
    await alphaOption.tap();
    await expect(alphaOption).toHaveAttribute("aria-pressed", "true");
    await expect(colA0.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 5 行",
    );
    await expect(
      colA0.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-alpha#5");
    await expect(colA0.getByTestId("run-grid-image")).toHaveAttribute(
      "alt",
      "Shared Text Style × Model Alpha",
    );
    await expect(colA0.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    await expect(colB0.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 12 行",
    );
    await expect(
      colB0.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-alpha#12");
    await expect(colA7.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 3 行",
    );
    await expect(
      colA7.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-alpha#3");

    // 取消收藏：发出 DELETE 并从列表移除
    const deleteRequest = page.waitForRequest(
      (request) =>
        request.method() === "DELETE" &&
        request.url().includes("/api/viewer/style-favorites/"),
      { timeout: 10_000 },
    );
    const deleteResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        response.url().includes("/api/viewer/style-favorites/"),
      { timeout: 10_000 },
    );
    await colA7.getByRole("button", { name: "取消收藏" }).tap();
    expect((await deleteRequest).url()).toContain(
      encodeURIComponent("colA:7"),
    );
    expect((await deleteResponse).ok()).toBe(true);
    expect(mocks.state.deletedStyleKeys).toContain("colA:7");
    await expect(colA7).toHaveCount(0);
    await expect(page.getByTestId("favorites-mobile-summary")).toHaveText(
      "8 条收藏 · 2 个已完结评测",
    );

    // 单模型模式所有 slice 请求都只含 1 个模型且排除进行中评测
    expect(mocks.state.sliceRequests.length).toBeGreaterThan(0);
    for (const request of mocks.state.sliceRequests) {
      expect(request.run_dirs).toHaveLength(1);
      expect(request.run_dirs).not.toContain(RUN_WIP);
    }
    expect(
      new Set(mocks.state.sliceRequests.flatMap((request) => request.run_dirs)),
    ).toEqual(new Set([RUN_ALPHA, RUN_BETA]));
  });

  test("收藏卡片接入共享全屏查看器，关闭与 Escape 恢复滚动位置与焦点", async ({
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

    const scroll = page.getByTestId("favorites-mobile-scroll");
    const trigger = favoriteCard(page, STYLE_KEY).getByTestId(
      "favorites-mobile-image-trigger",
    );
    await expect(trigger).toBeVisible({ timeout: 10_000 });
    await expect(favoriteCard(page, STYLE_KEY).getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );

    await centerTargetInContainer(page, "favorites-mobile-scroll", trigger, {
      minScroll: 220,
    });
    await expectTargetInsideScrollContainer(
      scroll,
      trigger,
      "首页卡片图片触发按钮",
    );
    const scrollTopBefore = await scroll.evaluate((el) => el.scrollTop);
    expect(scrollTopBefore, "打开查看器前应滚动超过 150px").toBeGreaterThan(
      150,
    );

    await trigger.tap();
    const dialog = page.getByTestId("favorites-fullscreen-viewer");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-viewer-source", "favorites");
    await expectViewerWithoutModelDetailControls(page);
    await expect(page.getByTestId("viewer-indicator")).toHaveText(/1\s*\/\s*4/);
    await expect(page.getByTestId("viewer-next-btn")).toBeVisible();
    await expect(page.getByTestId("viewer-prev-btn")).toBeVisible();
    await expect(dialog.locator("img").first()).toBeVisible();
    await expectViewerDisplayLoaded(mocks, dialog, {
      runDir: RUN_ALPHA,
      yIndex: 4,
      xIndex: 0,
      batchIndex: 0,
    });

    const viewerJumpLink = dialog.locator('a[href="/zh/models/run-alpha#5"]');
    await expect(viewerJumpLink).toBeVisible();
    await expect(viewerJumpLink).toContainText("前往模型第 5 行");

    // 下一张按钮
    await page.getByTestId("viewer-next-btn").tap();
    await expect(page.getByTestId("viewer-indicator")).toHaveText(/2\s*\/\s*4/);
    await expectViewerDisplayLoaded(mocks, dialog, {
      runDir: RUN_ALPHA,
      yIndex: 4,
      xIndex: 0,
      batchIndex: 1,
    });
    // 触摸左滑 -> 下一张
    await dispatchTouchSwipe(page.getByTestId("viewer-stage"), -140);
    await expect(page.getByTestId("viewer-indicator")).toHaveText(/3\s*\/\s*4/);
    await expectViewerDisplayLoaded(mocks, dialog, {
      runDir: RUN_ALPHA,
      yIndex: 4,
      xIndex: 1,
      batchIndex: 0,
    });
    // 触摸右滑 -> 上一张
    await dispatchTouchSwipe(page.getByTestId("viewer-stage"), 140);
    await expect(page.getByTestId("viewer-indicator")).toHaveText(/2\s*\/\s*4/);
    await expectViewerDisplayLoaded(mocks, dialog, {
      runDir: RUN_ALPHA,
      yIndex: 4,
      xIndex: 0,
      batchIndex: 1,
    });
    // 上一张按钮 -> 回到首张
    await page.getByTestId("viewer-prev-btn").tap();
    await expect(page.getByTestId("viewer-indicator")).toHaveText(/1\s*\/\s*4/);
    await expectViewerDisplayLoaded(mocks, dialog, {
      runDir: RUN_ALPHA,
      yIndex: 4,
      xIndex: 0,
      batchIndex: 0,
    });

    // 轻触 stage 显隐控制层
    await tapViewerStage(page);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "false");
    await expect(page.getByTestId("viewer-top-bar")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    await tapViewerStage(page);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expect(page.getByTestId("viewer-top-bar")).toHaveAttribute(
      "aria-hidden",
      "false",
    );

    // 关闭按钮路径：恢复滚动位置与触发焦点
    await page.getByTestId("viewer-close-btn").tap();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => {
        const currentTop = await scroll.evaluate((el) => el.scrollTop);
        return Math.abs(currentTop - scrollTopBefore);
      })
      .toBeLessThanOrEqual(2);
    await expect(trigger).toBeFocused();

    // 再次打开后 Escape 关闭：同样恢复滚动位置与触发焦点
    await trigger.tap();
    await expect(dialog).toBeVisible();
    await expectViewerWithoutModelDetailControls(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => {
        const currentTop = await scroll.evaluate((el) => el.scrollTop);
        return Math.abs(currentTop - scrollTopBefore);
      })
      .toBeLessThanOrEqual(2);
    await expect(trigger).toBeFocused();
    expect(mocks.state.invalidPrivateRequests).toEqual([]);
  });

  test("首屏仅请求可见窗口、滚动到后 3 条按需加载且旧窗口 placements 保留", async ({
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

    const colA0 = favoriteCard(page, "colA:0");
    await expect(page.getByTestId("favorites-mobile-card")).toHaveCount(9);
    await expect(colA0.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 5 行",
    );
    await expect(colA0.getByTestId("favorites-mobile-jump-link")).toHaveAttribute(
      "href",
      "/zh/models/run-alpha#5",
    );
    await expect(colA0.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    expect(mocks.state.sliceRequests[0].style_keys.length).toBeLessThanOrEqual(
      6,
    );
    expect(mocks.state.sliceRequests[0].style_keys).toEqual(
      FAVORITES.slice(0, 6).map((favorite) => favorite.style_key),
    );

    // 尚未滚动到的第 7–9 条卡片处于 loading，绝不显示「暂无图片」。
    const colA11 = favoriteCard(page, "colA:11");
    const colA12 = favoriteCard(page, "colA:12");
    const colA13 = favoriteCard(page, "colA:13");
    for (const card of [colA11, colA12, colA13]) {
      await expect(card).toHaveCount(1);
      await expect(card).toBeVisible();
      await expect(card.getByTestId("comparison-image-skeleton")).toBeVisible();
      await expect(
        card.getByTestId("favorites-mobile-image-frame"),
      ).not.toContainText("暂无图片");
      await expect(card.getByTestId("favorites-mobile-line-badge")).toHaveCount(
        0,
      );
    }

    // 扩大请求延迟，确保能观察到按需窗口内新卡片的 loading 状态。
    mocks.state.sliceDelayMs = 1_200;
    await scrollMobileCardToTop(page, "colB:0");
    await expect
      .poll(() =>
        mocks.state.sliceRequests.some((request) =>
          request.style_keys.includes("colA:11"),
        ),
      )
      .toBe(true);

    await expect(colA11.getByTestId("comparison-image-skeleton")).toBeVisible();
    await expect(
      colA11.getByTestId("favorites-mobile-image-frame"),
    ).not.toContainText("暂无图片");
    await expect(colA11.getByTestId("favorites-mobile-line-badge")).toHaveCount(0);

    await expect(colA11.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 9 行",
      { timeout: 10_000 },
    );
    await expect(
      colA11.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-alpha#9");
    await expect(colA11.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    // 窗口 1 的 placements 在后续窗口请求后仍保留。
    await expect(colA0.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 5 行",
    );
    await expect(colA0.getByTestId("favorites-mobile-jump-link")).toHaveAttribute(
      "href",
      "/zh/models/run-alpha#5",
    );

    // 继续滚动到窗口后段，加载第 8、9 条收藏（colA:12 / colA:13）。
    await scrollMobileCardToTop(page, "colA:10");
    await expect
      .poll(() =>
        mocks.state.sliceRequests.some(
          (request) =>
            request.style_keys.includes("colA:12") &&
            request.style_keys.includes("colA:13"),
        ),
      )
      .toBe(true);

    for (const card of [colA12, colA13]) {
      await expect(card).toBeVisible();
      await expect(card.getByTestId("comparison-image-skeleton")).toBeVisible();
      await expect(
        card.getByTestId("favorites-mobile-image-frame"),
      ).not.toContainText("暂无图片");
      await expect(card.getByTestId("favorites-mobile-line-badge")).toHaveCount(
        0,
      );
    }
    await expect(colA12.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 10 行",
      { timeout: 10_000 },
    );
    await expect(
      colA12.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-alpha#10");
    await expect(colA12.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );
    await expect(colA13.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 11 行",
      { timeout: 10_000 },
    );
    await expect(
      colA13.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-alpha#11");
    await expect(colA13.getByTestId("run-grid-image")).toHaveClass(
      /opacity-100/,
      { timeout: 10_000 },
    );

    // 滚回顶部：第 1 条收藏的行号、跳转链接与图片必须完整保留。
    await page
      .getByTestId("favorites-mobile-scroll")
      .evaluate((element) => {
        element.scrollTop = 0;
      });
    await waitForAnimationFrames(page, 3);
    const colA0Back = favoriteCard(page, "colA:0");
    await expect(colA0Back).toBeVisible({ timeout: 10_000 });
    await expect(colA0Back.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 5 行",
    );
    await expect(
      colA0Back.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-alpha#5");
    await expect(
      colA0Back.getByTestId("favorites-mobile-image-frame"),
    ).not.toContainText("暂无图片");
    const colA0BackImage = colA0Back.getByTestId("run-grid-image");
    await expect(colA0BackImage).toHaveAttribute(
      "alt",
      "Shared Text Style × Model Alpha",
    );
    await expect(colA0BackImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
    mocks.state.sliceDelayMs = 0;
  });

  test("移动卡片自身的上一张/下一张按钮在 4 张图之间切换并保持索引归一化", async ({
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

    const card = favoriteCard(page, STYLE_KEY);
    await expect(card).toBeVisible({ timeout: 10_000 });
    const initialImage = card.getByTestId("run-grid-image");
    await expect(initialImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(initialImage).toHaveAttribute("src", /^blob:/);
    await expect(card).toContainText("1 / 4");
    await expect(card).toContainText("暖阳街景");
    const initialSrc = await initialImage.getAttribute("src");

    const nextButton = card.getByRole("button", { name: "下一张图片" });
    await expectTouchTargetAtLeast44(nextButton, "卡片下一张图片按钮");
    await nextButton.tap();
    await expect(card).toContainText("2 / 4");
    const secondImage = card.getByTestId("run-grid-image");
    await expect
      .poll(() => secondImage.getAttribute("src"), { timeout: 10_000 })
      .not.toBe(initialSrc);
    await expect(secondImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect
      .poll(() =>
        mocks.state.mediaRequests.some((request) =>
          request.key.includes(`runs/${RUN_ALPHA}/media/0-4/batch1/`),
        ),
      )
      .toBe(true);

    const prevButton = card.getByRole("button", { name: "上一张图片" });
    await expectTouchTargetAtLeast44(prevButton, "卡片上一张图片按钮");
    await prevButton.tap();
    await expect(card).toContainText("1 / 4");
    const restoredImage = card.getByTestId("run-grid-image");
    await expect(restoredImage).toHaveAttribute("src", /^blob:/);
    await expect(restoredImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
  });

  test("模型快速切换时较早的 Alpha 响应延迟不会覆盖 Beta 界面", async ({
    page,
    baseURL,
  }) => {
    test.slow();
    const mocks = await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);
    const alphaGate = createDeferredSliceGate();
    mocks.state.sliceGatesByRunDir[RUN_ALPHA] = alphaGate;
    const completionOrder: string[] = [];
    mocks.state.onSliceCompletion = (completion) => {
      if (completion.run_dirs.length === 1) {
        completionOrder.push(completion.run_dirs[0]);
      }
    };
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );

    await expect
      .poll(() =>
        mocks.state.sliceRequests.some(
          (request) =>
            request.run_dirs.length === 1 &&
            request.run_dirs[0] === RUN_ALPHA,
        ),
      )
      .toBe(true);
    // Alpha 请求已进入 mock 并挂起，尚未返回。
    await alphaGate.started;
    expect(completionOrder).toEqual([]);

    const alphaRequest = mocks.state.sliceRequests.find(
      (request) =>
        request.run_dirs.length === 1 && request.run_dirs[0] === RUN_ALPHA,
    );
    expect(alphaRequest, "应记录 Alpha slice 发起时间").toBeTruthy();

    const betaOption = page.locator(
      `[data-testid="favorites-mobile-model-option"][data-run-dir="${RUN_BETA}"]`,
    );
    await expectTouchTargetAtLeast44(betaOption, "Model Beta 切换按钮");
    await betaOption.tap();
    await expect(betaOption).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(() =>
        mocks.state.sliceRequests.some(
          (request) =>
            request.run_dirs.length === 1 &&
            request.run_dirs[0] === RUN_BETA,
        ),
      )
      .toBe(true);
    const betaRequest = mocks.state.sliceRequests.find(
      (request) =>
        request.run_dirs.length === 1 && request.run_dirs[0] === RUN_BETA,
    );
    expect(betaRequest, "应记录 Beta slice 发起时间").toBeTruthy();
    expect(alphaRequest!.startedAt).toBeLessThanOrEqual(betaRequest!.startedAt);

    const colA0 = favoriteCard(page, "colA:0");
    await expect(colA0.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 20 行",
      { timeout: 10_000 },
    );
    await expect(
      colA0.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-beta#20");
    const betaImage = colA0.getByTestId("run-grid-image");
    await expect(betaImage).toHaveAttribute(
      "alt",
      "Shared Text Style × Model Beta",
    );
    await expect(betaImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(
      favoriteCard(page, "colB:0").getByTestId("favorites-mobile-image-frame"),
    ).toContainText("暂无图片");
    await expect.poll(() => completionOrder.includes(RUN_BETA)).toBe(true);

    // 释放被挂起的 Alpha 响应，确认它确实晚于 Beta 完成。
    delete mocks.state.sliceGatesByRunDir[RUN_ALPHA];
    alphaGate.release();
    await expect
      .poll(
        () => {
          const betaIndex = completionOrder.indexOf(RUN_BETA);
          return (
            betaIndex >= 0 &&
            completionOrder.some(
              (entry, index) => entry === RUN_ALPHA && index > betaIndex,
            )
          );
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    expect(completionOrder.indexOf(RUN_ALPHA)).toBeGreaterThan(
      completionOrder.indexOf(RUN_BETA),
    );
    const betaCompletion = mocks.state.sliceCompletions.find(
      (completion) =>
        completion.run_dirs.length === 1 &&
        completion.run_dirs[0] === RUN_BETA,
    );
    const alphaCompletion = mocks.state.sliceCompletions.find(
      (completion) =>
        completion.run_dirs.length === 1 &&
        completion.run_dirs[0] === RUN_ALPHA,
    );
    expect(betaCompletion, "应记录 Beta 响应完成事件").toBeTruthy();
    expect(alphaCompletion, "应记录 Alpha 响应完成事件").toBeTruthy();
    expect(alphaCompletion!.completedAt).toBeGreaterThanOrEqual(
      betaCompletion!.completedAt,
    );
    if (alphaCompletion!.outcome === "fulfilled") {
      // 迟到 fulfill 已被浏览器接收时，界面仍不得被旧 Alpha 响应覆盖。
      await waitForAnimationFrames(page, 3);
    } else {
      expect(alphaCompletion!.outcome).toBe("aborted");
    }

    await expect(colA0.getByTestId("favorites-mobile-line-badge")).toHaveText(
      "第 20 行",
    );
    await expect(
      colA0.getByTestId("favorites-mobile-jump-link"),
    ).toHaveAttribute("href", "/zh/models/run-beta#20");
    await expect(colA0.getByTestId("favorites-mobile-image-frame")).not.toContainText(
      "暂无图片",
    );
    const betaImageAfter = colA0.getByTestId("run-grid-image");
    await expect(betaImageAfter).toHaveAttribute(
      "alt",
      "Shared Text Style × Model Beta",
    );
    await expect(betaImageAfter).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect(
      favoriteCard(page, "colB:0").getByTestId("favorites-mobile-image-frame"),
    ).toContainText("暂无图片");
    expect(mocks.state.invalidPrivateRequests).toEqual([]);
  });
});

test.describe("task 29: single favorite detail mobile and desktop", () => {
  test.describe("mobile detail scene groups at 390x844", () => {
    test.use({
      viewport: MOBILE_VIEWPORT,
      hasTouch: true,
      isMobile: true,
    });

    test("按场景分组仅展示 SFW 场景与已完结模型，打开共享全屏查看器并恢复滚动与焦点", async ({
      page,
      baseURL,
    }) => {
      test.slow();
      const mocks = await installFavoritesMocks(page);
      await installMockAuthCookie(page, baseURL);
      const detailPath = `/zh/favorites/${encodeURIComponent(STYLE_KEY)}`;
      const scroll = page.getByTestId("favorite-detail-mobile-scroll");
      await gotoLoggedIn(page, detailPath, scroll);
      await expect(scroll).toBeVisible();
      await expectNoHorizontalOverflow(page, "移动端单收藏详情页");

      const header = page.getByTestId("favorite-detail-mobile-header");
      await expect(header).toBeVisible();
      await expect(
        header.getByRole("heading", { name: SHARED_LABEL }),
      ).toBeVisible();
      await expect(header).toContainText("返回收藏");
      await expect(header).toContainText("显示 2 个模型");
      await expect(page.getByTestId("comparison-in-progress-note")).toHaveText(
        "评测中的模型暂不参与对比，完结后自动加入。",
      );

      // 仅 2 个 SFW 场景分组，按 x_columns 顺序，不含 NSFW 场景
      const groups = page.getByTestId("favorite-detail-scene-group");
      await expect(groups).toHaveCount(2);
      await expect(groups.nth(0)).toHaveAttribute("data-x-index", "0");
      await expect(groups.nth(1)).toHaveAttribute("data-x-index", "1");
      const group0 = groups.nth(0);
      const group1 = groups.nth(1);
      await expect(
        group0.getByRole("heading", { level: 2 }),
      ).toHaveText("暖阳街景");
      await expect(group0).toContainText("场景 1 / 2");
      await expect(
        group1.getByRole("heading", { level: 2 }),
      ).toHaveText("霓虹夜巷");
      await expect(group1).toContainText("场景 2 / 2");
      const scenes = page.getByTestId("favorite-detail-mobile-scenes");
      const scenesText = await scenes.innerText();
      expect(scenesText).not.toContain("隐藏场景");
      expect(scenesText).not.toContain("Model WIP");
      const group0Box = await group0.boundingBox();
      const group1Box = await group1.boundingBox();
      expect(group0Box).not.toBeNull();
      expect(group1Box).not.toBeNull();
      expect(group0Box!.y).toBeLessThan(group1Box!.y);

      // 每组仅展示 run-alpha（#5）与 run-beta（#20），绝不含 run-wip
      await expect(page.locator('[data-run-dir="run-wip"]')).toHaveCount(0);
      for (const group of [group0, group1]) {
        const cards = group.getByTestId("favorite-detail-scene-model-card");
        await expect(cards).toHaveCount(2);
        await expect(cards.nth(0)).toHaveAttribute("data-run-dir", RUN_ALPHA);
        await expect(cards.nth(1)).toHaveAttribute("data-run-dir", RUN_BETA);

        const alphaCard = cards.nth(0);
        const alphaLink = alphaCard.locator('a[href$="/zh/models/run-alpha#5"]');
        await expect(alphaLink).toBeVisible();
        await expect(alphaLink).toHaveText("Model Alpha");
        await expect(
          alphaCard.getByTestId("favorite-detail-line-badge"),
        ).toHaveText("第 5 行");
        await expect(
          alphaCard.getByTestId("favorite-detail-mobile-image-trigger"),
        ).toBeVisible();

        const betaCard = cards.nth(1);
        const betaLink = betaCard.locator('a[href$="/zh/models/run-beta#20"]');
        await expect(betaLink).toBeVisible();
        await expect(betaLink).toHaveText("Model Beta");
        await expect(
          betaCard.getByTestId("favorite-detail-line-badge"),
        ).toHaveText("第 20 行");
        await expect(
          betaCard.getByTestId("favorite-detail-mobile-image-trigger"),
        ).toBeVisible();
      }

      const firstGroupAlphaImage = group0
        .getByTestId("favorite-detail-scene-model-card")
        .nth(0)
        .getByTestId("run-grid-image");
      await expect(firstGroupAlphaImage).toHaveAttribute(
        "alt",
        "Shared Text Style × Model Alpha",
      );
      await expect(firstGroupAlphaImage).toHaveClass(/opacity-100/, {
        timeout: 10_000,
      });

      // 详情页 slice 只请求已完结模型，不含 run-wip
      expect(mocks.state.sliceRequests.length).toBeGreaterThan(0);
      expect(mocks.state.sliceRequests[0].style_keys).toEqual([STYLE_KEY]);
      expect(mocks.state.sliceRequests[0].run_dirs).toEqual([
        RUN_ALPHA,
        RUN_BETA,
      ]);
      for (const request of mocks.state.sliceRequests) {
        expect(request.run_dirs).not.toContain(RUN_WIP);
      }

      // 滚动到场景 2
      const sceneJumps = page.getByTestId("favorite-detail-scene-jump");
      await expect(sceneJumps).toHaveCount(2);
      await sceneJumps.nth(1).tap();
      await expect
        .poll(async () => {
          const [containerBox, groupBox] = await Promise.all([
            scroll.boundingBox(),
            group1.boundingBox(),
          ]);
          if (!containerBox || !groupBox) return 999;
          return Math.abs(groupBox.y - containerBox.y);
        })
        .toBeLessThanOrEqual(40);
      const scrollTopBefore = await waitForScrollSettled(page, scroll);
      expect(scrollTopBefore, "滚动到场景 2 后 scrollTop 应有明显偏移").toBeGreaterThan(
        150,
      );

      const scene2AlphaTrigger = group1
        .locator(
          `[data-testid="favorite-detail-scene-model-card"][data-run-dir="${RUN_ALPHA}"]`,
        )
        .getByTestId("favorite-detail-mobile-image-trigger");
      await expect(scene2AlphaTrigger).toBeVisible();
      await expectTargetInsideScrollContainer(
        scroll,
        scene2AlphaTrigger,
        "场景 2 run-alpha 图片按钮",
      );
      const scrollTopAtClick = await scroll.evaluate((el) => el.scrollTop);
      expect(
        Math.abs(scrollTopAtClick - scrollTopBefore),
      ).toBeLessThanOrEqual(2);

      await scene2AlphaTrigger.tap();
      const dialog = page.getByTestId("favorites-fullscreen-viewer");
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute("data-viewer-source", "favorites");
      await expectViewerWithoutModelDetailControls(page);
      await expect(page.getByTestId("viewer-indicator")).toHaveText(
        /1\s*\/\s*2/,
      );
      await expect(dialog).toContainText("霓虹夜巷");
      const viewerJumpLink = dialog.locator(
        'a[href="/zh/models/run-alpha#5"]',
      );
      await expect(viewerJumpLink).toBeVisible();
      await expect(viewerJumpLink).toContainText("前往模型第 5 行");
      await expect(dialog.locator("img").first()).toBeVisible();
      await expectViewerDisplayLoaded(mocks, dialog, {
        runDir: RUN_ALPHA,
        yIndex: 4,
        xIndex: 1,
        batchIndex: 0,
      });

      await page.getByTestId("viewer-next-btn").tap();
      await expect(page.getByTestId("viewer-indicator")).toHaveText(
        /2\s*\/\s*2/,
      );
      await expectViewerDisplayLoaded(mocks, dialog, {
        runDir: RUN_ALPHA,
        yIndex: 4,
        xIndex: 1,
        batchIndex: 1,
      });
      await dispatchTouchSwipe(page.getByTestId("viewer-stage"), 140);
      await expect(page.getByTestId("viewer-indicator")).toHaveText(
        /1\s*\/\s*2/,
      );
      await expectViewerDisplayLoaded(mocks, dialog, {
        runDir: RUN_ALPHA,
        yIndex: 4,
        xIndex: 1,
        batchIndex: 0,
      });

      await page.getByTestId("viewer-close-btn").tap();
      await expect(dialog).toBeHidden();
      await expect
        .poll(async () => {
          const currentTop = await scroll.evaluate((el) => el.scrollTop);
          return Math.abs(currentTop - scrollTopBefore);
        })
        .toBeLessThanOrEqual(2);
      await expect(scene2AlphaTrigger).toBeFocused();
      expect(mocks.state.invalidPrivateRequests).toEqual([]);
    });
  });

  test.describe("desktop detail table at 1440x900", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("表格列数对齐且过滤进行中评测 Model WIP", async ({
      page,
      baseURL,
    }) => {
      const mocks = await installFavoritesMocks(page);
      await installMockAuthCookie(page, baseURL);
      const detailPath = `/zh/favorites/${encodeURIComponent(STYLE_KEY)}`;
      const table = page.locator("table");
      await gotoLoggedIn(page, detailPath, table);
      await expect(table).toBeVisible();
      await expectNoHorizontalOverflow(page, "桌面单收藏详情页");

      const headerCells = table.locator("thead th");
      await expect(headerCells).toHaveCount(3);
      const headerTexts = await headerCells.allInnerTexts();
      expect(headerTexts[0]).toContain("测试场景");
      expect(headerTexts[1]).toContain("Model Alpha");
      expect(headerTexts[2]).toContain("Model Beta");
      await expect(table).not.toContainText("Model WIP");
      await expect(table.locator('a[href*="run-wip"]')).toHaveCount(0);
      await expect(
        table.locator('a[href$="/zh/models/run-alpha"]'),
      ).toBeVisible();
      await expect(
        table.locator('a[href$="/zh/models/run-beta"]'),
      ).toBeVisible();

      const rows = table.locator("tbody tr");
      await expect(rows).toHaveCount(2);
      const headerX = await headerCells.evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().x),
      );
      for (let rowIndex = 0; rowIndex < 2; rowIndex += 1) {
        const cells = rows.nth(rowIndex).locator("th, td");
        await expect(cells).toHaveCount(3);
        const cellX = await cells.evaluateAll((elements) =>
          elements.map((element) => element.getBoundingClientRect().x),
        );
        for (let columnIndex = 0; columnIndex < 3; columnIndex += 1) {
          expect(
            Math.abs(cellX[columnIndex] - headerX[columnIndex]),
            `第 ${rowIndex + 1} 行第 ${columnIndex + 1} 列应与表头对齐`,
          ).toBeLessThanOrEqual(1.5);
        }
      }

      await expect(
        page.getByTestId("favorite-comparison-image-frame"),
      ).toHaveCount(4);
      expect(mocks.state.sliceRequests.length).toBeGreaterThan(0);
      for (const request of mocks.state.sliceRequests) {
        expect(request.run_dirs).not.toContain(RUN_WIP);
      }
      await expect(page.getByTestId("comparison-in-progress-note")).toBeVisible();
    });
  });
});

test.describe("task 29: bilingual, viewports, accessibility, zoom and desktop regression", () => {
  test.describe("english mobile at 390x844", () => {
    test.use({
      viewport: MOBILE_VIEWPORT,
      hasTouch: true,
      isMobile: true,
    });

    test("英文收藏主页与详情页文案、模型切换正确且不溢出", async ({
      page,
      baseURL,
    }) => {
      test.slow();
      const mocks = await installFavoritesMocks(page);
      await installMockAuthCookie(page, baseURL);
      await gotoLoggedIn(
        page,
        "/en/favorites",
        page.getByTestId("favorites-mobile-scroll"),
      );

      const header = page.getByTestId("favorites-mobile-header");
      await expect(header).toBeVisible();
      await expect(
        header.getByRole("heading", { name: "Model Comparison" }),
      ).toBeVisible();
      await expect(header).toContainText(
        "Compare the same artist prompt across models.",
      );
      await expect(page.getByTestId("favorites-mobile-summary")).toHaveText(
        "9 favorites · 2 completed evaluations",
      );
      const singleMode = page
        .getByTestId("favorites-mobile-mode-bar")
        .getByRole("button", { name: "Single model" });
      await expect(singleMode).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("comparison-in-progress-note")).toHaveText(
        "Models under evaluation don't take part in comparisons yet; they join automatically once complete.",
      );
      await expect(header).toContainText("Current evaluation");
      await expect(header).toContainText("Model Alpha");
      await expectNoHorizontalOverflow(page, "英文移动端收藏主页");

      await page.getByTestId("favorites-mobile-model-menu-trigger").tap();
      const wipItem = page.getByRole("menuitemcheckbox", {
        name: /Model WIP/,
      });
      await expect(wipItem).toBeVisible();
      await expect(
        wipItem.getByTestId("comparison-model-status-badge"),
      ).toHaveText("In progress");
      expect(
        await wipItem.evaluate((element) =>
          element.hasAttribute("data-disabled"),
        ),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(wipItem).toBeHidden();

      const colA0 = favoriteCard(page, "colA:0");
      const colB0 = favoriteCard(page, "colB:0");
      await expect(colA0.getByTestId("favorites-mobile-line-badge")).toHaveText(
        "Row 5",
      );
      const colA0Jump = colA0.getByTestId("favorites-mobile-jump-link");
      await expect(colA0Jump).toHaveAttribute("href", "/en/models/run-alpha#5");
      await expect(colA0Jump).toHaveAttribute(
        "aria-label",
        "Jump to row 5 in Model Alpha",
      );
      await expect(colA0).toContainText("View all scenes");
      await expect(colA0).toContainText("Warm Street");
      await expect(
        colA0.getByRole("button", { name: "Remove from favorites" }),
      ).toBeVisible();
      await expectNoCjkText(header, "英文收藏页顶部信息");
      await expectNoCjkText(colA0, "英文收藏卡片");

      const betaOption = page.locator(
        `[data-testid="favorites-mobile-model-option"][data-run-dir="${RUN_BETA}"]`,
      );
      await expectTouchTargetAtLeast44(betaOption, "英文 Model Beta 切换按钮");
      await betaOption.tap();
      await expect(betaOption).toHaveAttribute("aria-pressed", "true");
      await expect(colA0.getByTestId("favorites-mobile-line-badge")).toHaveText(
        "Row 20",
      );
      await expect(
        colA0.getByTestId("favorites-mobile-jump-link"),
      ).toHaveAttribute("href", "/en/models/run-beta#20");
      await expect(
        colA0.getByTestId("favorites-mobile-jump-link"),
      ).toHaveAttribute("aria-label", "Jump to row 20 in Model Beta");
      await expect(
        colB0.getByTestId("favorites-mobile-image-frame"),
      ).toContainText("No image");
      await expect(
        colB0.getByTestId("favorites-mobile-line-badge"),
      ).toHaveCount(0);
      await expectNoHorizontalOverflow(page, "英文移动端收藏主页切换后");

      // 英文移动端详情页
      const detailPath = `/en/favorites/${encodeURIComponent(STYLE_KEY)}`;
      const detailScroll = page.getByTestId("favorite-detail-mobile-scroll");
      await gotoLoggedIn(page, detailPath, detailScroll);
      await expect(detailScroll).toBeVisible();
      await expectNoHorizontalOverflow(page, "英文移动端单收藏详情页");

      const detailHeader = page.getByTestId("favorite-detail-mobile-header");
      await expect(
        detailHeader.getByRole("heading", { name: SHARED_LABEL }),
      ).toBeVisible();
      await expect(detailHeader).toContainText("Back to favorites");
      await expect(detailHeader).toContainText("Showing 2 models");
      await expect(page.getByTestId("comparison-in-progress-note")).toHaveText(
        "Models under evaluation don't take part in comparisons yet; they join automatically once complete.",
      );
      const groups = page.getByTestId("favorite-detail-scene-group");
      await expect(groups).toHaveCount(2);
      await expect(groups.nth(0)).toContainText("Scene 1 / 2");
      await expect(
        groups.nth(0).getByRole("heading", { level: 2 }),
      ).toHaveText("Warm Street");
      await expect(groups.nth(1)).toContainText("Scene 2 / 2");
      await expect(
        groups.nth(1).getByRole("heading", { level: 2 }),
      ).toHaveText("Neon Alley");
      const firstAlphaCard = groups
        .nth(0)
        .getByTestId("favorite-detail-scene-model-card")
        .nth(0);
      await expect(firstAlphaCard).toContainText("Model Alpha");
      await expect(firstAlphaCard).toContainText("Row 5");
      await expect(
        firstAlphaCard.locator('a[href$="/en/models/run-alpha#5"]'),
      ).toBeVisible();
      const firstBetaCard = groups
        .nth(0)
        .getByTestId("favorite-detail-scene-model-card")
        .nth(1);
      await expect(firstBetaCard).toContainText("Model Beta");
      await expect(firstBetaCard).toContainText("Row 20");
      await expect(
        firstBetaCard.locator('a[href$="/en/models/run-beta#20"]'),
      ).toBeVisible();
      await expectNoCjkText(detailHeader, "英文详情页顶部信息");
      await expectNoCjkText(groups.nth(0), "英文详情页场景分组");
      expect(mocks.state.sliceRequests.every((request) => !request.run_dirs.includes(RUN_WIP))).toBe(true);
    });
  });

  test("八视口中英文收藏主页与详情页均无横向溢出，窄屏关键高频操作热区 >= 44px", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);

    for (const locale of ["zh", "en"] as const) {
      for (const viewport of EIGHT_VIEWPORTS) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });
        const mobileLayout = viewport.width < 768;
        const homeUrl = `/${locale}/favorites`;
        const homeReady = mobileLayout
          ? page.getByTestId("favorites-mobile-scroll")
          : page.getByTestId("comparison-matrix-scroll");
        await gotoLoggedIn(page, homeUrl, homeReady);
        await expect(homeReady).toBeVisible();
        await expectNoHorizontalOverflow(
          page,
          `${locale} 收藏主页 ${viewport.name}`,
        );

        if (mobileLayout) {
          const jumpLink = page.locator(
            `[data-testid="favorites-mobile-card"][data-style-key="${STYLE_KEY}"] [data-testid="favorites-mobile-jump-link"]`,
          );
          await expect(jumpLink).toBeVisible({ timeout: 10_000 });
          const singleMode = page
            .getByTestId("favorites-mobile-mode-bar")
            .getByRole("button", {
              name: locale === "zh" ? "单模型浏览" : "Single model",
            });
          const modelMenu = page.getByTestId(
            "favorites-mobile-model-menu-trigger",
          );
          const modelOption = page.locator(
            `[data-testid="favorites-mobile-model-option"][data-run-dir="${RUN_ALPHA}"]`,
          );
          const removeButton = page
            .locator(
              `[data-testid="favorites-mobile-card"][data-style-key="${STYLE_KEY}"]`,
            )
            .getByRole("button");
          const controls: Array<[Locator, string]> = [
            [singleMode, "单模型模式按钮"],
            [modelMenu, "模型切换菜单按钮"],
            [modelOption, "模型切换按钮"],
            [jumpLink, "模型行跳转链接"],
            [
              removeButton.filter({
                hasText: locale === "zh" ? "取消收藏" : "Remove from favorites",
              }),
              "取消收藏按钮",
            ],
          ];
          for (const [locator, label] of controls) {
            await expectTouchTargetAtLeast44(
              locator,
              `${locale} ${viewport.name} ${label}`,
            );
          }
        } else {
          await expect(
            page.getByTestId("comparison-image-frame").first(),
          ).toBeVisible({ timeout: 10_000 });
        }

        const detailUrl = `/${locale}/favorites/${encodeURIComponent(STYLE_KEY)}`;
        const detailReady = mobileLayout
          ? page.getByTestId("favorite-detail-mobile-scroll")
          : page.locator("table");
        await gotoLoggedIn(page, detailUrl, detailReady);
        await expect(detailReady).toBeVisible();

        if (mobileLayout) {
          const groups = page.getByTestId("favorite-detail-scene-group");
          await expect(groups).toHaveCount(2, { timeout: 10_000 });
          const backLink = page
            .getByTestId("favorite-detail-mobile-header")
            .locator("a")
            .first();
          const sceneJump = page.getByTestId("favorite-detail-scene-jump").first();
          const modelLink = page
            .getByTestId("favorite-detail-scene-model-card")
            .first()
            .locator("a")
            .first();
          const detailControls: Array<[Locator, string]> = [
            [backLink, "返回收藏链接"],
            [sceneJump, "场景跳转按钮"],
            [modelLink, "模型详情跳转链接"],
          ];
          for (const [locator, label] of detailControls) {
            await expectTouchTargetAtLeast44(
              locator,
              `${locale} ${viewport.name} 详情页 ${label}`,
            );
          }
        } else {
          await expect(page.locator("table thead th")).toHaveCount(3);
        }
        await expectNoHorizontalOverflow(
          page,
          `${locale} 收藏详情页 ${viewport.name}`,
        );
      }
    }
  });

  test("键盘 Tab 可到达关键控件并在 :focus-visible 下显示焦点指示", async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);
    await gotoLoggedIn(
      page,
      "/zh/favorites",
      page.getByTestId("favorites-mobile-scroll"),
    );
    await expect(
      favoriteCard(page, STYLE_KEY).getByTestId("favorites-mobile-jump-link"),
    ).toBeVisible({ timeout: 10_000 });

    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    });

    const targetTestIds = [
      "favorites-mobile-model-menu-trigger",
      "favorites-mobile-model-option",
      "favorites-mobile-image-trigger",
      "favorites-mobile-jump-link",
    ];
    const hits = new Map<
      string,
      Array<{ focusVisible: boolean; hasIndicator: boolean }>
    >();

    for (let index = 0; index < 120; index += 1) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (!element || element === document.body) return null;
        const style = window.getComputedStyle(element);
        const hasIndicator =
          (style.outlineStyle !== "none" &&
            Number.parseFloat(style.outlineWidth || "0") > 0) ||
          (style.boxShadow !== "none" && style.boxShadow.trim() !== "");
        return {
          testId: element.getAttribute("data-testid"),
          focusVisible: element.matches(":focus-visible"),
          hasIndicator,
        };
      });
      if (!info || !info.testId) continue;
      if (!targetTestIds.includes(info.testId)) continue;
      const entries = hits.get(info.testId) ?? [];
      entries.push({
        focusVisible: info.focusVisible,
        hasIndicator: info.hasIndicator,
      });
      hits.set(info.testId, entries);
      if (targetTestIds.every((testId) => hits.has(testId))) break;
    }

    for (const testId of targetTestIds) {
      const entries = hits.get(testId);
      expect(entries, `Tab 应到达 ${testId}`).toBeTruthy();
      expect(entries!.length).toBeGreaterThan(0);
      for (const entry of entries!) {
        expect(entry.focusVisible, `${testId} 应匹配 :focus-visible`).toBe(true);
        expect(entry.hasIndicator, `${testId} 应有可见焦点指示`).toBe(true);
      }
    }
  });

  test("浏览器文本缩放 125% 下无横向溢出且关键操作可见可点", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    await installFavoritesMocks(page);
    await installMockAuthCookie(page, baseURL);
    await page.addInitScript(() => {
      try {
        window.localStorage.removeItem("sdlab:favorites:mobile-selected-model");
      } catch {
        /* storage unavailable */
      }
    });

    const cases = [
      { viewport: { width: 390, height: 844 }, fontSize: "125%" },
      { viewport: { width: 320, height: 568 }, fontSize: "125%" },
    ];

    for (const item of cases) {
      await page.setViewportSize(item.viewport);
      await gotoLoggedIn(
        page,
        "/zh/favorites",
        page.getByTestId("favorites-mobile-scroll"),
      );
      await page.evaluate((fontSize) => {
        document.documentElement.style.fontSize = fontSize;
      }, item.fontSize);
      await waitForAnimationFrames(page, 3);
      await expectNoHorizontalOverflow(
        page,
        `文本缩放 ${item.fontSize} ${item.viewport.width}x${item.viewport.height}`,
      );

      const modeButton = page
        .getByTestId("favorites-mobile-mode-bar")
        .getByRole("button", { name: "单模型浏览" });
      const menuTrigger = page.getByTestId("favorites-mobile-model-menu-trigger");
      const alphaOption = page.locator(
        `[data-testid="favorites-mobile-model-option"][data-run-dir="${RUN_ALPHA}"]`,
      );
      const controls: Array<[Locator, string]> = [
        [modeButton, "单模型模式按钮"],
        [menuTrigger, "模型切换菜单按钮"],
        [alphaOption, "Model Alpha 切换按钮"],
      ];
      for (const [locator, label] of controls) {
        await expect(locator, `${label} 应可见`).toBeVisible();
        const box = await locator.boundingBox();
        expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
        expect(box!.x, `${label} 左侧超出视口`).toBeGreaterThanOrEqual(-1);
        expect(
          box!.x + box!.width,
          `${label} 右侧超出视口`,
        ).toBeLessThanOrEqual(item.viewport.width + 1);
        await expectTouchTargetAtLeast44(
          locator,
          `${label} ${item.viewport.width}x${item.viewport.height} ${item.fontSize}`,
        );
      }

      await menuTrigger.click();
      const betaMenuItem = page.getByRole("menuitemcheckbox", {
        name: /Model Beta/,
      });
      await expect(betaMenuItem).toBeVisible();
      await betaMenuItem.click();
      await expect(
        page.locator(
          `[data-testid="favorites-mobile-model-option"][data-run-dir="${RUN_BETA}"]`,
        ),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        favoriteCard(page, STYLE_KEY).getByTestId(
          "favorites-mobile-line-badge",
        ),
      ).toHaveText("第 20 行");
      await expectNoHorizontalOverflow(
        page,
        `文本缩放切换模型后 ${item.viewport.width}x${item.viewport.height}`,
      );
    }
  });

  test.describe("desktop favorites homepage regression at 1440x900", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("矩阵与图片框正常、1-based 跳转链接准确，打开共享全屏查看器并恢复滚动与焦点", async ({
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

      const frames = page.getByTestId("comparison-image-frame");
      await expect(frames).toHaveCount(12);
      await expect(frames.first()).toBeVisible();
      const firstFrameBox = await frames.first().boundingBox();
      expect(firstFrameBox).not.toBeNull();
      expect(firstFrameBox!.width).toBeGreaterThan(190);
      expect(firstFrameBox!.width).toBeLessThan(202);
      expect(firstFrameBox!.height).toBeGreaterThan(285);
      expect(firstFrameBox!.height).toBeLessThan(297);
      await expect(
        frames.first().getByTestId("run-grid-image"),
      ).toHaveClass(/opacity-100/, { timeout: 10_000 });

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
      await expect(frames.nth(3)).toContainText("暂无图片");
      await expect(frames.nth(3).locator('a[href*="/models/"]')).toHaveCount(0);

      const targetButton = frames.nth(4).locator('button[type="button"]').first();
      await expect(targetButton).toBeVisible({ timeout: 10_000 });
      await centerTargetInContainer(page, "comparison-matrix-scroll", targetButton, {
        minScroll: 200,
        scrollLeft: 40,
      });
      await expectTargetInsideScrollContainer(
        matrix,
        targetButton,
        "桌面矩阵第 3 行图片按钮",
      );
      const beforeClick = await matrix.evaluate((el) => ({
        top: el.scrollTop,
        left: el.scrollLeft,
      }));
      expect(beforeClick.top, "桌面矩阵打开前应处于滚动状态").toBeGreaterThan(
        150,
      );

      await targetButton.click({ position: { x: 20, y: 20 } });
      const dialog = page.getByTestId("favorites-fullscreen-viewer");
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute("data-viewer-source", "favorites");
      await expectViewerWithoutModelDetailControls(page);
      await expect(page.getByTestId("viewer-indicator")).toHaveText(
        /1\s*\/\s*2/,
      );
      const viewerJumpLink = dialog.locator(
        'a[href="/zh/models/run-alpha#3"]',
      );
      await expect(viewerJumpLink).toBeVisible();
      await expect(viewerJumpLink).toContainText("前往模型第 3 行");
      await expect(dialog.locator("img").first()).toBeVisible();
      await expectViewerDisplayLoaded(mocks, dialog, {
        runDir: RUN_ALPHA,
        yIndex: 2,
        xIndex: 0,
        batchIndex: 0,
      });

      await page.getByTestId("viewer-next-btn").click();
      await expect(page.getByTestId("viewer-indicator")).toHaveText(
        /2\s*\/\s*2/,
      );
      await expectViewerDisplayLoaded(mocks, dialog, {
        runDir: RUN_ALPHA,
        yIndex: 2,
        xIndex: 1,
        batchIndex: 0,
      });
      await page.getByTestId("viewer-close-btn").click();
      await expect(dialog).toBeHidden();
      await expect
        .poll(async () => {
          const current = await matrix.evaluate((el) => ({
            top: el.scrollTop,
            left: el.scrollLeft,
          }));
          return (
            Math.abs(current.top - beforeClick.top) +
            Math.abs(current.left - beforeClick.left)
          );
        })
        .toBeLessThanOrEqual(2);
      await expect(targetButton).toBeFocused();
      expect(mocks.state.invalidPrivateRequests).toEqual([]);
    });
  });
});
