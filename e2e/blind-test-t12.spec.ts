import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const RUN_ALPHA = "model-alpha";
const RUN_BETA = "model-beta";
const STYLE_KEY_SHARED = "300-nai-styles-table:9";
const STYLE_KEY_FAVORITE = "300-nai-styles-table:21";
const FAVORITE_LABEL = "Artist Other";
const ALPHA_SHARED_LABEL = "artist:shared_alpha, soft lighting";
const BETA_SHARED_LABEL = "artist:shared_beta, ink sketch";
const FAVORITE_CREATED_AT = "2026-12-01T00:00:00.000Z";

interface MockStableId {
  run_dir: string;
  y_index: number;
  x_index: number;
  batch_index: number;
  cache_key: string;
}

interface MockImage {
  stable_id: MockStableId;
  display_url: string | null;
  thumb_url: string | null;
  width: number | null;
  height: number | null;
  blurhash: string | null;
  is_private: boolean;
}

interface MockSubjectLabel {
  zh?: string | null;
  en?: string | null;
}

interface MockPromptParts {
  artist: string | null;
  common_prompt: string | null;
}

interface MockResultCombo {
  combo_id: string;
  run_dir: string;
  model_name: string;
  style_key: string;
  y_index: number;
  artist_label: string;
  y_prompt_parts?: MockPromptParts | null;
  selected_subject_count: number;
  selected_subject_labels: MockSubjectLabel[];
  selected_count: number;
  shown_count: number;
  selection_rate: number;
  picked_images: MockImage[];
  sample_images: MockImage[];
}

interface FavoriteFixture {
  style_key: string;
  label: string;
  created_at: string;
}

interface MockPutRequestBody {
  style_key?: unknown;
  label?: unknown;
  [key: string]: unknown;
}

interface BlindTestMocksOptions {
  results?: MockResultCombo[];
  initialFavorites?: FavoriteFixture[];
  isAuthenticated?: boolean;
  putStatus?: number;
  deleteStatus?: number;
  putGate?: Promise<void>;
}

interface BlindTestMocksState {
  getCount: number;
  getCompleted: number;
  putRequests: Array<{ body: MockPutRequestBody }>;
  deleteRequests: string[];
  comparisonDetailRequests: string[];
}

function makeImage(input: {
  runDir: string;
  yIndex: number;
  xIndex: number;
  cacheKey: string;
}): MockImage {
  return {
    stable_id: {
      run_dir: input.runDir,
      y_index: input.yIndex,
      x_index: input.xIndex,
      batch_index: 0,
      cache_key: input.cacheKey,
    },
    display_url: `/mock-blind-assets/${input.cacheKey}.svg`,
    thumb_url: null,
    width: 600,
    height: 800,
    blurhash: null,
    is_private: false,
  };
}

const T12_RESULTS: MockResultCombo[] = [
  {
    combo_id: `${RUN_ALPHA}::${STYLE_KEY_SHARED}`,
    run_dir: RUN_ALPHA,
    model_name: "Model Alpha",
    style_key: STYLE_KEY_SHARED,
    y_index: 9,
    artist_label: ALPHA_SHARED_LABEL,
    y_prompt_parts: {
      artist: "artist:shared_alpha",
      common_prompt: "soft lighting",
    },
    selected_subject_count: 2,
    selected_subject_labels: [
      { zh: "站立", en: "Standing" },
      { zh: "夜景", en: "Night" },
    ],
    selected_count: 2,
    shown_count: 3,
    selection_rate: 2 / 3,
    picked_images: [
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 9,
        xIndex: 0,
        cacheKey: "t12-alpha-shared-picked",
      }),
    ],
    sample_images: [
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 9,
        xIndex: 1,
        cacheKey: "t12-alpha-shared-sample",
      }),
    ],
  },
  {
    combo_id: `${RUN_BETA}::${STYLE_KEY_SHARED}`,
    run_dir: RUN_BETA,
    model_name: "Model Beta",
    style_key: STYLE_KEY_SHARED,
    y_index: 14,
    artist_label: BETA_SHARED_LABEL,
    y_prompt_parts: {
      artist: "artist:shared_beta",
      common_prompt: "ink sketch",
    },
    selected_subject_count: 1,
    selected_subject_labels: [{ zh: "夜景", en: "Night" }],
    selected_count: 1,
    shown_count: 2,
    selection_rate: 0.5,
    picked_images: [
      makeImage({
        runDir: RUN_BETA,
        yIndex: 14,
        xIndex: 0,
        cacheKey: "t12-beta-shared-picked",
      }),
    ],
    sample_images: [
      makeImage({
        runDir: RUN_BETA,
        yIndex: 14,
        xIndex: 1,
        cacheKey: "t12-beta-shared-sample",
      }),
    ],
  },
  {
    combo_id: `${RUN_ALPHA}::${STYLE_KEY_FAVORITE}`,
    run_dir: RUN_ALPHA,
    model_name: "Model Alpha",
    style_key: STYLE_KEY_FAVORITE,
    y_index: 21,
    artist_label: "artist:alpha_other, warm tones",
    y_prompt_parts: null,
    selected_subject_count: 1,
    selected_subject_labels: [{ zh: "站立", en: "Standing" }],
    selected_count: 1,
    shown_count: 1,
    selection_rate: 1,
    picked_images: [
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 21,
        xIndex: 0,
        cacheKey: "t12-alpha-other-picked",
      }),
    ],
    sample_images: [],
  },
];

const START_SLOT_SPECS = [
  { runDir: RUN_ALPHA, styleKey: STYLE_KEY_SHARED, yIndex: 9 },
  { runDir: RUN_BETA, styleKey: STYLE_KEY_SHARED, yIndex: 14 },
  { runDir: RUN_ALPHA, styleKey: STYLE_KEY_FAVORITE, yIndex: 21 },
  { runDir: RUN_BETA, styleKey: STYLE_KEY_FAVORITE, yIndex: 31 },
] as const;

function makeCandidate(groupIndex: number, slotIndex: number) {
  const spec = START_SLOT_SPECS[slotIndex];
  if (!spec) throw new Error(`unexpected slot ${slotIndex}`);
  return {
    slot_index: slotIndex,
    slot_id: `t12-g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:t12-subject-${groupIndex}`,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `t12-blind-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/t12-candidate-${groupIndex}-${slotIndex}.svg`,
      thumb_url: null,
      width: 600,
      height: 800,
      blurhash: null,
      is_private: false,
    },
  };
}

function makeGroup(groupIndex: number) {
  return {
    group_index: groupIndex,
    subject_key: `desc:t12-subject-${groupIndex}`,
    candidates: START_SLOT_SPECS.map((_, slotIndex) =>
      makeCandidate(groupIndex, slotIndex),
    ),
  };
}

function makeSvgBody(pathname: string): string {
  let hash = 0;
  for (const char of pathname) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="hsl(${hash}, 55%, 45%)"/><circle cx="300" cy="400" r="120" fill="rgba(255,255,255,0.25)"/></svg>`;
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
    id: "e2e-t12-mock-user",
    aud: "authenticated",
    role: "authenticated",
    email: "t12-mock@example.com",
    email_confirmed_at: timestamp,
    phone: "",
    confirmed_at: timestamp,
    last_sign_in_at: timestamp,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "T12 Mock", name: "T12 Mock" },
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

async function installMockAuthCookie(
  page: Page,
  baseURL: string | undefined,
): Promise<void> {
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

async function broadcastMockAuthSession(page: Page): Promise<void> {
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

async function installBlindTestMocks(
  page: Page,
  options: BlindTestMocksOptions = {},
): Promise<BlindTestMocksState> {
  const state: BlindTestMocksState = {
    getCount: 0,
    getCompleted: 0,
    putRequests: [],
    deleteRequests: [],
    comparisonDetailRequests: [],
  };
  const favoritesByKey = new Map<string, FavoriteFixture>(
    (options.initialFavorites ?? []).map((favorite) => [
      favorite.style_key,
      { ...favorite },
    ]),
  );
  const results = options.results ?? T12_RESULTS;

  await page.route("**/api/blind-test/catalog", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        viewer_variant: "public",
        is_authenticated: options.isAuthenticated ?? true,
        global_show_nsfw: false,
        nsfw_enabled: true,
        models: [
          {
            run_dir: RUN_ALPHA,
            name: "Model Alpha",
            published_at: "2026-01-02T00:00:00.000Z",
          },
          {
            run_dir: RUN_BETA,
            name: "Model Beta",
            published_at: "2026-01-01T00:00:00.000Z",
          },
        ],
        can_start: true,
      }),
    });
  });

  await page.route("**/api/blind-test/draw", async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as {
      group_index?: number;
    };
    const groupIndex =
      typeof body.group_index === "number" ? body.group_index : 0;
    if (groupIndex >= 1) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          exhausted: true,
          viewer_variant: "public",
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        exhausted: false,
        viewer_variant: "public",
        group: makeGroup(groupIndex),
      }),
    });
  });

  await page.route("**/api/blind-test/reveal", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        viewer_variant: "public",
        results,
      }),
    });
  });

  await page.route(
    /\/api\/viewer\/style-favorites(?:\/.*)?(?:\?.*)?$/,
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        request.method() === "GET" &&
        url.pathname === "/api/viewer/style-favorites"
      ) {
        state.getCount += 1;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            favorites: Array.from(favoritesByKey.values()).map((favorite) => ({
              style_key: favorite.style_key,
              label: favorite.label,
              created_at: favorite.created_at,
              runs: [],
            })),
          }),
        });
        state.getCompleted += 1;
        return;
      }

      if (
        request.method() === "PUT" &&
        url.pathname === "/api/viewer/style-favorites"
      ) {
        const rawBody =
          (request.postDataJSON() as unknown as MockPutRequestBody) ?? {};
        state.putRequests.push({ body: rawBody });
        if (options.putGate) {
          await options.putGate;
        }
        const status = options.putStatus ?? 200;
        if (status >= 200 && status < 300) {
          const styleKey =
            typeof rawBody.style_key === "string" ? rawBody.style_key : "";
          const label =
            typeof rawBody.label === "string" ? rawBody.label : "";
          favoritesByKey.set(styleKey, {
            style_key: styleKey,
            label,
            created_at: FAVORITE_CREATED_AT,
          });
        }
        await route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify(
            status >= 200 && status < 300
              ? { ok: true }
              : { error: "mock put failure" },
          ),
        });
        return;
      }

      if (
        request.method() === "DELETE" &&
        url.pathname.startsWith("/api/viewer/style-favorites/")
      ) {
        state.deleteRequests.push(url.pathname);
        const status = options.deleteStatus ?? 200;
        if (status >= 200 && status < 300) {
          const rawStyleKey = url.pathname.slice(
            "/api/viewer/style-favorites/".length,
          );
          favoritesByKey.delete(decodeURIComponent(rawStyleKey));
        }
        await route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify({ ok: status < 400 }),
        });
        return;
      }

      await route.fulfill({ status: 404, json: { error: "unexpected route" } });
    },
  );

  await page.route("**/api/viewer/style-comparison/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/viewer/style-comparison/slice") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ access: [], placements: {} }),
      });
      return;
    }
    if (request.method() !== "GET") {
      await route.fulfill({ status: 404, json: { error: "unexpected route" } });
      return;
    }
    const rawStyleKey = url.pathname.slice(
      "/api/viewer/style-comparison/".length,
    );
    const styleKey = decodeURIComponent(rawStyleKey);
    state.comparisonDetailRequests.push(url.pathname);
    const favorite = favoritesByKey.get(styleKey);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        favorite: favorite
          ? { style_key: favorite.style_key, label: favorite.label }
          : { style_key: styleKey, label: styleKey },
        models: [],
      }),
    });
  });

  await page.route("**/mock-blind-assets/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: makeSvgBody(pathname),
    });
  });

  return state;
}

async function gotoLoggedInWithFavoritesLoaded(
  page: Page,
  baseURL: string | undefined,
  mocks: BlindTestMocksState,
): Promise<void> {
  await installMockAuthCookie(page, baseURL);
  await page.goto("/zh/blind-test");
  const userMenu = page.getByRole("button", { name: "用户菜单" });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (await userMenu.isVisible().catch(() => false)) {
      break;
    }
    await broadcastMockAuthSession(page);
    await page.waitForTimeout(100);
  }
  await expect(userMenu).toBeVisible();
  await expect
    .poll(() => mocks.getCompleted, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(1);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => resolve());
        });
      }),
  );
}

async function openBlindTestResults(page: Page): Promise<void> {
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByTestId("blind-test-card-0")).toBeVisible();
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByTestId("blind-test-exhausted")).toBeVisible();
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(page.getByTestId("blind-test-results")).toBeVisible();
}

function resultCard(page: Page, comboId: string): Locator {
  return page.locator(
    `[data-testid="blind-test-result-card"][data-combo-id="${comboId}"]`,
  );
}

const FAVORITE_FIXTURE: FavoriteFixture = {
  style_key: STYLE_KEY_FAVORITE,
  label: FAVORITE_LABEL,
  created_at: FAVORITE_CREATED_AT,
};

test("登录用户收藏后同 style_key 跨模型共享状态，取消收藏同步回退", async ({
  page,
  baseURL,
}) => {
  const mocks = await installBlindTestMocks(page, {
    initialFavorites: [FAVORITE_FIXTURE],
  });
  await gotoLoggedInWithFavoritesLoaded(page, baseURL, mocks);
  await openBlindTestResults(page);

  const sharedAlpha = resultCard(
    page,
    `${RUN_ALPHA}::${STYLE_KEY_SHARED}`,
  );
  const sharedBeta = resultCard(page, `${RUN_BETA}::${STYLE_KEY_SHARED}`);
  const otherFavorite = resultCard(
    page,
    `${RUN_ALPHA}::${STYLE_KEY_FAVORITE}`,
  );

  const alphaFavorite = sharedAlpha.getByTestId(
    "blind-test-result-favorite-btn",
  );
  const betaFavorite = sharedBeta.getByTestId(
    "blind-test-result-favorite-btn",
  );
  const alphaCompare = sharedAlpha.getByTestId(
    "blind-test-result-compare-btn",
  );
  const betaCompare = sharedBeta.getByTestId("blind-test-result-compare-btn");
  const otherFavoriteBtn = otherFavorite.getByTestId(
    "blind-test-result-favorite-btn",
  );

  await expect(alphaFavorite).toBeEnabled();
  await expect(betaFavorite).toBeEnabled();
  await expect(alphaFavorite).toHaveAttribute("data-favorited", "false");
  await expect(betaFavorite).toHaveAttribute("data-favorited", "false");
  await expect(alphaCompare).toHaveAttribute(
    "data-compare-action",
    "favorite_and_compare",
  );
  await expect(alphaCompare).toContainText("收藏并对比");
  await expect(betaCompare).toHaveAttribute(
    "data-compare-action",
    "favorite_and_compare",
  );
  await expect(otherFavoriteBtn).toHaveAttribute("data-favorited", "true");
  await expect(
    otherFavorite.getByTestId("blind-test-result-compare-btn"),
  ).toHaveAttribute("data-compare-action", "compare");

  const [putRequest] = await Promise.all([
    page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        request.method() === "PUT" &&
        url.pathname === "/api/viewer/style-favorites"
      );
    }),
    alphaFavorite.click(),
  ]);
  const putBody = putRequest.postDataJSON() as MockPutRequestBody;
  expect(putBody).toEqual({
    style_key: STYLE_KEY_SHARED,
    label: ALPHA_SHARED_LABEL,
  });
  expect(Object.keys(putBody).sort()).toEqual(["label", "style_key"]);
  expect("run_dir" in putBody).toBe(false);
  await expect.poll(() => mocks.putRequests.length).toBe(1);
  expect(mocks.putRequests[0]?.body).toEqual({
    style_key: STYLE_KEY_SHARED,
    label: ALPHA_SHARED_LABEL,
  });

  await expect(alphaFavorite).toHaveAttribute("data-favorited", "true");
  await expect(betaFavorite).toHaveAttribute("data-favorited", "true");
  await expect(alphaFavorite).toHaveAttribute("aria-pressed", "true");
  await expect(betaFavorite).toHaveAttribute("aria-pressed", "true");
  await expect(alphaFavorite).toContainText("已收藏");
  await expect(betaFavorite).toContainText("已收藏");
  await expect(alphaCompare).toHaveAttribute("data-compare-action", "compare");
  await expect(betaCompare).toHaveAttribute("data-compare-action", "compare");
  await expect(alphaCompare).toContainText("模型对比");
  await expect(betaCompare).toContainText("模型对比");
  await expect(otherFavoriteBtn).toHaveAttribute("data-favorited", "true");
  await expect(page.getByText("已收藏该画师串")).toBeVisible();

  const [deleteRequest] = await Promise.all([
    page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        request.method() === "DELETE" &&
        url.pathname.startsWith("/api/viewer/style-favorites/")
      );
    }),
    betaFavorite.click(),
  ]);
  expect(new URL(deleteRequest.url()).pathname).toBe(
    "/api/viewer/style-favorites/300-nai-styles-table%3A9",
  );
  await expect.poll(() => mocks.deleteRequests).toEqual([
    "/api/viewer/style-favorites/300-nai-styles-table%3A9",
  ]);
  expect(mocks.putRequests.length).toBe(1);

  await expect(alphaFavorite).toHaveAttribute("data-favorited", "false");
  await expect(betaFavorite).toHaveAttribute("data-favorited", "false");
  await expect(alphaFavorite).toContainText("收藏画师串");
  await expect(betaFavorite).toContainText("收藏画师串");
  await expect(alphaCompare).toHaveAttribute(
    "data-compare-action",
    "favorite_and_compare",
  );
  await expect(betaCompare).toHaveAttribute(
    "data-compare-action",
    "favorite_and_compare",
  );
  await expect(alphaCompare).toContainText("收藏并对比");
  await expect(betaCompare).toContainText("收藏并对比");
  await expect(otherFavoriteBtn).toHaveAttribute("data-favorited", "true");
  await expect(page.getByText("已取消收藏")).toBeVisible();
});

test("已收藏组合直接进入单收藏模型对比页且不重复写入收藏", async ({
  page,
  baseURL,
}) => {
  const mocks = await installBlindTestMocks(page, {
    initialFavorites: [FAVORITE_FIXTURE],
  });
  await gotoLoggedInWithFavoritesLoaded(page, baseURL, mocks);
  await openBlindTestResults(page);

  const otherFavorite = resultCard(
    page,
    `${RUN_ALPHA}::${STYLE_KEY_FAVORITE}`,
  );
  const compareBtn = otherFavorite.getByTestId(
    "blind-test-result-compare-btn",
  );
  await expect(compareBtn).toHaveAttribute("data-compare-action", "compare");
  await expect(compareBtn).toContainText("模型对比");
  await expect(compareBtn).toHaveAttribute(
    "href",
    "/zh/favorites/300-nai-styles-table%3A21",
  );

  await compareBtn.click();
  await expect(page).toHaveURL(
    /\/zh\/favorites\/300-nai-styles-table%3A21$/,
  );
  expect(mocks.putRequests).toEqual([]);
  expect(mocks.deleteRequests).toEqual([]);
  await expect
    .poll(() => mocks.comparisonDetailRequests)
    .toEqual(["/api/viewer/style-comparison/300-nai-styles-table%3A21"]);
});

test("未收藏组合点击收藏并对比先写入收藏再进入对比页", async ({
  page,
  baseURL,
}) => {
  let releasePut = () => {};
  const putGate = new Promise<void>((resolve) => {
    releasePut = resolve;
  });
  const mocks = await installBlindTestMocks(page, {
    initialFavorites: [FAVORITE_FIXTURE],
    putGate,
  });
  await gotoLoggedInWithFavoritesLoaded(page, baseURL, mocks);
  await openBlindTestResults(page);

  const sharedAlpha = resultCard(
    page,
    `${RUN_ALPHA}::${STYLE_KEY_SHARED}`,
  );
  const compareBtn = sharedAlpha.getByTestId(
    "blind-test-result-compare-btn",
  );
  await expect(compareBtn).toBeEnabled();
  await expect(compareBtn).toHaveAttribute(
    "data-compare-action",
    "favorite_and_compare",
  );
  await expect(compareBtn).toContainText("收藏并对比");

  await compareBtn.click();
  try {
    await expect.poll(() => mocks.putRequests.length).toBe(1);
    expect(mocks.putRequests[0]?.body).toEqual({
      style_key: STYLE_KEY_SHARED,
      label: ALPHA_SHARED_LABEL,
    });
    expect(Object.keys(mocks.putRequests[0]?.body ?? {}).sort()).toEqual([
      "label",
      "style_key",
    ]);
    expect("run_dir" in (mocks.putRequests[0]?.body ?? {})).toBe(false);
    // PUT 尚未成功返回前不提前跳转
    expect(new URL(page.url()).pathname).toBe("/zh/blind-test");
    await expect(compareBtn).toBeDisabled();
    await expect(compareBtn).toContainText("正在收藏…");
  } finally {
    releasePut();
  }

  await expect(page).toHaveURL(
    /\/zh\/favorites\/300-nai-styles-table%3A9$/,
  );
  await expect
    .poll(() => mocks.comparisonDetailRequests)
    .toEqual(["/api/viewer/style-comparison/300-nai-styles-table%3A9"]);
});

test("收藏并对比写入失败时保持未收藏且不跳转", async ({ page, baseURL }) => {
  const mocks = await installBlindTestMocks(page, {
    initialFavorites: [FAVORITE_FIXTURE],
    putStatus: 500,
  });
  await gotoLoggedInWithFavoritesLoaded(page, baseURL, mocks);
  await openBlindTestResults(page);

  const sharedAlpha = resultCard(
    page,
    `${RUN_ALPHA}::${STYLE_KEY_SHARED}`,
  );
  const sharedBeta = resultCard(page, `${RUN_BETA}::${STYLE_KEY_SHARED}`);
  const compareBtn = sharedAlpha.getByTestId(
    "blind-test-result-compare-btn",
  );
  await expect(compareBtn).toBeEnabled();
  await expect(compareBtn).toHaveAttribute(
    "data-compare-action",
    "favorite_and_compare",
  );

  await compareBtn.click();
  await expect.poll(() => mocks.putRequests.length).toBe(1);
  await expect(
    page.getByText("收藏失败，无法进入模型对比，请稍后重试。"),
  ).toBeVisible();

  expect(new URL(page.url()).pathname).toBe("/zh/blind-test");
  expect(mocks.comparisonDetailRequests).toEqual([]);
  await expect(compareBtn).toBeEnabled();
  await expect(compareBtn).toHaveAttribute(
    "data-compare-action",
    "favorite_and_compare",
  );
  await expect(compareBtn).toContainText("收藏并对比");
  await expect(
    sharedAlpha.getByTestId("blind-test-result-favorite-btn"),
  ).toHaveAttribute("data-favorited", "false");
  await expect(
    sharedAlpha.getByTestId("blind-test-result-favorite-btn"),
  ).toContainText("收藏画师串");
  await expect(
    sharedBeta.getByTestId("blind-test-result-favorite-btn"),
  ).toHaveAttribute("data-favorited", "false");
});

test("登录用户从结果卡片跳转到模型评测行（0-based y_index 转 1-based hash）", async ({
  page,
  baseURL,
}) => {
  const mocks = await installBlindTestMocks(page, {
    initialFavorites: [FAVORITE_FIXTURE],
  });
  await gotoLoggedInWithFavoritesLoaded(page, baseURL, mocks);
  await openBlindTestResults(page);

  const sharedAlpha = resultCard(
    page,
    `${RUN_ALPHA}::${STYLE_KEY_SHARED}`,
  );
  const modelRowLink = sharedAlpha.getByTestId(
    "blind-test-result-model-row-link",
  );
  await expect(modelRowLink).toHaveAttribute(
    "href",
    "/zh/models/model-alpha#10",
  );
  await modelRowLink.click();
  await expect(page).toHaveURL(/\/zh\/models\/model-alpha#10$/);
});

test("游客结果页不发收藏请求，点击收藏或收藏并对比弹登录框，查看评测位置正常跳转", async ({
  page,
}) => {
  const mocks = await installBlindTestMocks(page, {
    isAuthenticated: false,
  });
  await page.goto("/zh/blind-test");
  await openBlindTestResults(page);

  expect(mocks.getCount).toBe(0);
  expect(mocks.getCompleted).toBe(0);
  expect(mocks.putRequests).toEqual([]);
  expect(mocks.deleteRequests).toEqual([]);

  const sharedAlpha = resultCard(
    page,
    `${RUN_ALPHA}::${STYLE_KEY_SHARED}`,
  );
  const favoriteBtn = sharedAlpha.getByTestId(
    "blind-test-result-favorite-btn",
  );
  const compareBtn = sharedAlpha.getByTestId(
    "blind-test-result-compare-btn",
  );
  await expect(favoriteBtn).toHaveAttribute("data-favorited", "false");
  await expect(favoriteBtn).toContainText("收藏画师串");
  await expect(compareBtn).toHaveAttribute(
    "data-compare-action",
    "favorite_and_compare",
  );
  await expect(compareBtn).toContainText("收藏并对比");

  await favoriteBtn.click();
  const dialog = page.getByTestId("auth-login-dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: /GitHub/ }),
  ).toBeVisible();
  expect(mocks.putRequests).toEqual([]);
  expect(mocks.getCount).toBe(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await compareBtn.click();
  await expect(dialog).toBeVisible();
  expect(mocks.putRequests).toEqual([]);
  expect(mocks.getCount).toBe(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  const modelRowLink = sharedAlpha.getByTestId(
    "blind-test-result-model-row-link",
  );
  await expect(modelRowLink).toHaveAttribute(
    "href",
    "/zh/models/model-alpha#10",
  );
  await modelRowLink.click();
  await expect(page).toHaveURL(/\/zh\/models\/model-alpha#10$/);
});
