import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const RUN_ALPHA = "model-alpha";
const RUN_BETA = "model-beta";
const STYLE_KEY_SHARED = "300-nai-styles-table:9";
const STYLE_KEY_OTHER = "300-nai-styles-table:21";
const ALPHA_SHARED_LABEL = "artist:shared_alpha, soft lighting";
const BETA_SHARED_LABEL = "artist:shared_beta, ink sketch";
const OTHER_LABEL = "artist:alpha_other, warm tones";
const FAVORITE_CREATED_AT = "2026-12-01T00:00:00.000Z";
const MOCK_USER_ID = "e2e-t13-mock-user";
const GUEST_PENDING_KEY = "sdlab:blind-test:v1:guest:pending-favorite";
const GUEST_HANDOFF_KEY = "sdlab:blind-test:v1:guest-reveal-handoff";
const USER_LAST_REVEALED_KEY = `sdlab:blind-test:v1:user:${MOCK_USER_ID}:last-revealed`;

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

interface MockResultCombo {
  combo_id: string;
  run_dir: string;
  model_name: string;
  style_key: string;
  y_index: number;
  artist_label: string;
  y_prompt_parts: { artist: string | null; common_prompt: string | null } | null;
  selected_subject_count: number;
  selected_subject_labels: Array<{ zh?: string | null; en?: string | null }>;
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
  isAuthenticated?: boolean;
  initialFavorites?: FavoriteFixture[];
  putStatus?: number;
}

interface BlindTestMocksState {
  getCount: number;
  getCompleted: number;
  putRequests: Array<{ body: MockPutRequestBody }>;
  deleteRequests: string[];
  comparisonDetailRequests: string[];
  revealCalls: Array<{ body: Record<string, unknown> }>;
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

const T13_RESULTS: MockResultCombo[] = [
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
        cacheKey: "t13-alpha-shared-picked",
      }),
    ],
    sample_images: [
      makeImage({
        runDir: RUN_ALPHA,
        yIndex: 9,
        xIndex: 1,
        cacheKey: "t13-alpha-shared-sample",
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
        cacheKey: "t13-beta-shared-picked",
      }),
    ],
    sample_images: [
      makeImage({
        runDir: RUN_BETA,
        yIndex: 14,
        xIndex: 1,
        cacheKey: "t13-beta-shared-sample",
      }),
    ],
  },
  {
    combo_id: `${RUN_ALPHA}::${STYLE_KEY_OTHER}`,
    run_dir: RUN_ALPHA,
    model_name: "Model Alpha",
    style_key: STYLE_KEY_OTHER,
    y_index: 21,
    artist_label: OTHER_LABEL,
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
        cacheKey: "t13-alpha-other-picked",
      }),
    ],
    sample_images: [],
  },
];

const START_SLOT_SPECS = [
  { runDir: RUN_ALPHA, styleKey: STYLE_KEY_SHARED, yIndex: 9 },
  { runDir: RUN_BETA, styleKey: STYLE_KEY_SHARED, yIndex: 14 },
  { runDir: RUN_ALPHA, styleKey: STYLE_KEY_OTHER, yIndex: 21 },
  { runDir: RUN_BETA, styleKey: STYLE_KEY_OTHER, yIndex: 31 },
] as const;

function makeCandidate(groupIndex: number, slotIndex: number) {
  const spec = START_SLOT_SPECS[slotIndex];
  if (!spec) throw new Error(`unexpected slot ${slotIndex}`);
  return {
    slot_index: slotIndex,
    slot_id: `t13-g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:t13-subject-${groupIndex}`,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `t13-blind-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/t13-candidate-${groupIndex}-${slotIndex}.svg`,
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
    subject_key: `desc:t13-subject-${groupIndex}`,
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
    id: MOCK_USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email: "t13-mock@example.com",
    email_confirmed_at: timestamp,
    phone: "",
    confirmed_at: timestamp,
    last_sign_in_at: timestamp,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "T13 Mock", name: "T13 Mock" },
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
    revealCalls: [],
  };
  const favoritesByKey = new Map<string, FavoriteFixture>(
    (options.initialFavorites ?? []).map((favorite) => [
      favorite.style_key,
      { ...favorite },
    ]),
  );

  await page.route("**/api/blind-test/catalog", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        viewer_variant: "public",
        is_authenticated: options.isAuthenticated ?? false,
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
        body: JSON.stringify({ exhausted: true, viewer_variant: "public" }),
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
    const body = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    state.revealCalls.push({ body });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ viewer_variant: "public", results: T13_RESULTS }),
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
        const rawStyleKey = url.pathname.slice(
          "/api/viewer/style-favorites/".length,
        );
        favoritesByKey.delete(decodeURIComponent(rawStyleKey));
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true }),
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

async function authenticateClient(page: Page): Promise<void> {
  const userMenu = page.getByRole("button", { name: "用户菜单" });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (await userMenu.isVisible().catch(() => false)) {
      break;
    }
    await broadcastMockAuthSession(page);
    await page.waitForTimeout(100);
  }
  await expect(userMenu).toBeVisible();
}

async function returnFromOAuth(
  page: Page,
  baseURL: string | undefined,
  mocks: BlindTestMocksState,
): Promise<void> {
  await installMockAuthCookie(page, baseURL);
  await page.goto("/zh/blind-test");
  await authenticateClient(page);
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

async function readStorageValue(
  page: Page,
  key: string,
): Promise<string | null> {
  return page.evaluate((storageKey) => window.localStorage.getItem(storageKey), key);
}

test("游客收藏后暂存意图，整页登录回跳自动恢复结果并完成收藏且刷新不重复 PUT", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const mocks = await installBlindTestMocks(page);
  await page.goto("/zh/blind-test");
  await openBlindTestResults(page);

  const sharedAlpha = resultCard(page, `${RUN_ALPHA}::${STYLE_KEY_SHARED}`);
  const favoriteBtn = sharedAlpha.getByTestId(
    "blind-test-result-favorite-btn",
  );
  await expect(favoriteBtn).toHaveAttribute("data-favorited", "false");
  await favoriteBtn.click();

  await expect(page.getByTestId("auth-login-dialog")).toBeVisible();
  await expect(
    sharedAlpha.getByTestId("blind-test-pending-favorite-badge"),
  ).toBeVisible();
  await expect(
    sharedAlpha.getByTestId("blind-test-pending-favorite-badge"),
  ).toContainText("已暂存收藏意图");
  await expect(favoriteBtn).toHaveAttribute("data-favorited", "false");
  await expect(favoriteBtn).toHaveAttribute("aria-pressed", "false");
  await expect(
    page.getByTestId("blind-test-pending-favorite-banner"),
  ).toBeVisible();
  await expect(
    page.getByTestId("blind-test-pending-favorite-banner"),
  ).toContainText("尚未保存到账号");
  await expect(page.getByTestId("blind-test-guest-login-banner")).toBeVisible();

  const pendingRaw = await readStorageValue(page, GUEST_PENDING_KEY);
  expect(pendingRaw).toBeTruthy();
  const pending = JSON.parse(pendingRaw as string) as {
    style_key: string;
    action: string;
    created_at: number;
    expires_at: number;
  };
  expect(pending.style_key).toBe(STYLE_KEY_SHARED);
  expect(pending.action).toBe("favorite");
  expect(pending.expires_at - pending.created_at).toBe(15 * 60 * 1000);
  expect(await readStorageValue(page, GUEST_HANDOFF_KEY)).toBeTruthy();
  expect(mocks.putRequests).toEqual([]);
  expect(mocks.getCount).toBe(0);

  await returnFromOAuth(page, baseURL, mocks);

  await expect(page.getByTestId("blind-test-results")).toBeVisible();
  await expect.poll(() => mocks.putRequests.length).toBe(1);
  expect(mocks.putRequests[0]?.body).toEqual({
    style_key: STYLE_KEY_SHARED,
    label: ALPHA_SHARED_LABEL,
  });
  await expect.poll(() => readStorageValue(page, GUEST_PENDING_KEY)).toBeNull();
  await expect.poll(() => readStorageValue(page, GUEST_HANDOFF_KEY)).toBeNull();

  const restoredCard = resultCard(page, `${RUN_ALPHA}::${STYLE_KEY_SHARED}`);
  const restoredFavoriteBtn = restoredCard.getByTestId(
    "blind-test-result-favorite-btn",
  );
  await expect(restoredFavoriteBtn).toHaveAttribute("data-favorited", "true");
  await expect(restoredFavoriteBtn).toHaveAttribute("aria-pressed", "true");
  await expect(restoredFavoriteBtn).toContainText("已收藏");
  await expect(
    restoredCard.getByTestId("blind-test-result-compare-btn"),
  ).toHaveAttribute("data-compare-action", "compare");
  await expect(page.getByText("已自动完成收藏")).toBeVisible();

  const getCompletedBeforeReload = mocks.getCompleted;
  await page.reload();
  await authenticateClient(page);
  await expect
    .poll(() => mocks.getCompleted, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(getCompletedBeforeReload + 1);
  await page.waitForTimeout(400);
  expect(mocks.putRequests.length).toBe(1);
  expect(await readStorageValue(page, GUEST_PENDING_KEY)).toBeNull();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-results")).toHaveCount(0);
});

test("游客未收藏时点收藏并对比，整页登录回跳先 PUT 收藏再进入对比页", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const mocks = await installBlindTestMocks(page);
  await page.goto("/zh/blind-test");
  await openBlindTestResults(page);

  const sharedAlpha = resultCard(page, `${RUN_ALPHA}::${STYLE_KEY_SHARED}`);
  await sharedAlpha.getByTestId("blind-test-result-compare-btn").click();
  await expect(page.getByTestId("auth-login-dialog")).toBeVisible();
  await expect(
    sharedAlpha.getByTestId("blind-test-pending-favorite-badge"),
  ).toBeVisible();

  const pendingRaw = await readStorageValue(page, GUEST_PENDING_KEY);
  expect(pendingRaw).toBeTruthy();
  expect(JSON.parse(pendingRaw as string).action).toBe("favorite_and_compare");

  await returnFromOAuth(page, baseURL, mocks);

  await expect(page).toHaveURL(
    /\/zh\/favorites\/300-nai-styles-table%3A9$/,
  );
  expect(mocks.putRequests).toHaveLength(1);
  expect(mocks.putRequests[0]?.body).toEqual({
    style_key: STYLE_KEY_SHARED,
    label: ALPHA_SHARED_LABEL,
  });
  await expect.poll(() => readStorageValue(page, GUEST_PENDING_KEY)).toBeNull();
  await expect.poll(() => readStorageValue(page, GUEST_HANDOFF_KEY)).toBeNull();
  await expect
    .poll(() => mocks.comparisonDetailRequests)
    .toEqual(["/api/viewer/style-comparison/300-nai-styles-table%3A9"]);
});

test("游客点收藏并对比且登录身份已收藏时 0 次 PUT 直达对比页", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const mocks = await installBlindTestMocks(page, {
    initialFavorites: [
      {
        style_key: STYLE_KEY_SHARED,
        label: "Artist Shared",
        created_at: FAVORITE_CREATED_AT,
      },
    ],
  });
  await page.goto("/zh/blind-test");
  await openBlindTestResults(page);

  const sharedAlpha = resultCard(page, `${RUN_ALPHA}::${STYLE_KEY_SHARED}`);
  await sharedAlpha.getByTestId("blind-test-result-compare-btn").click();
  await expect(page.getByTestId("auth-login-dialog")).toBeVisible();

  await returnFromOAuth(page, baseURL, mocks);

  await expect(page).toHaveURL(
    /\/zh\/favorites\/300-nai-styles-table%3A9$/,
  );
  expect(mocks.putRequests).toEqual([]);
  await expect.poll(() => readStorageValue(page, GUEST_PENDING_KEY)).toBeNull();
  await expect.poll(() => readStorageValue(page, GUEST_HANDOFF_KEY)).toBeNull();
  await expect
    .poll(() => mocks.comparisonDetailRequests)
    .toEqual(["/api/viewer/style-comparison/300-nai-styles-table%3A9"]);
});

test("游客结果页主动登录，整页回跳恢复本次当前局结果，刷新不重复带入但可回看最近揭晓", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const mocks = await installBlindTestMocks(page);
  await page.goto("/zh/blind-test");
  await openBlindTestResults(page);

  const revealCountBeforeLogin = mocks.revealCalls.length;
  await page.getByTestId("blind-test-guest-login-btn").click();
  await expect(page.getByTestId("auth-login-dialog")).toBeVisible();
  const handoffRaw = await readStorageValue(page, GUEST_HANDOFF_KEY);
  expect(handoffRaw).toBeTruthy();
  expect(handoffRaw?.includes("/api/private-object")).toBe(false);
  expect(handoffRaw?.includes("grant=")).toBe(false);

  await returnFromOAuth(page, baseURL, mocks);

  await expect(page.getByTestId("blind-test-results")).toBeVisible();
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(3);
  await expect(page.getByTestId("blind-test-guest-login-banner")).toHaveCount(
    0,
  );
  expect(mocks.revealCalls.length).toBe(revealCountBeforeLogin + 1);
  const restoreCall = mocks.revealCalls[mocks.revealCalls.length - 1];
  expect(Array.isArray(restoreCall?.body.combos)).toBe(true);
  expect((restoreCall?.body.combos as unknown[]).length).toBe(1);
  expect(restoreCall?.body.exclude_nsfw_in_session).toBe(false);
  await expect.poll(() => readStorageValue(page, GUEST_HANDOFF_KEY)).toBeNull();
  expect(await readStorageValue(page, USER_LAST_REVEALED_KEY)).toBeTruthy();

  await page.reload();
  await authenticateClient(page);
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-results")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-resume-revealed")).toBeVisible();
  const revealCountAfterReload = mocks.revealCalls.length;
  await page.waitForTimeout(400);
  await expect(page.getByTestId("blind-test-results")).toHaveCount(0);
  expect(mocks.revealCalls.length).toBe(revealCountAfterReload);

  await page.getByTestId("blind-test-view-last-revealed-btn").click();
  await expect(page.getByTestId("blind-test-results")).toBeVisible();
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(3);
  expect(mocks.revealCalls.length).toBe(revealCountAfterReload + 1);
});

test("保留意图超过 15 分钟过期后登录不自动收藏且清理本地过期意图", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const mocks = await installBlindTestMocks(page);
  await page.goto("/zh/blind-test");
  await openBlindTestResults(page);

  const sharedAlpha = resultCard(page, `${RUN_ALPHA}::${STYLE_KEY_SHARED}`);
  await sharedAlpha.getByTestId("blind-test-result-favorite-btn").click();
  await expect(page.getByTestId("auth-login-dialog")).toBeVisible();
  expect(await readStorageValue(page, GUEST_PENDING_KEY)).toBeTruthy();

  await page.evaluate((storageKey) => {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) throw new Error("missing pending favorite intent");
    const intent = JSON.parse(raw) as {
      created_at: number;
      expires_at?: number;
    };
    const expiredCreatedAt = Date.now() - 16 * 60 * 1000;
    intent.created_at = expiredCreatedAt;
    intent.expires_at = expiredCreatedAt + 15 * 60 * 1000;
    window.localStorage.setItem(storageKey, JSON.stringify(intent));
  }, GUEST_PENDING_KEY);

  await returnFromOAuth(page, baseURL, mocks);
  await expect.poll(() => readStorageValue(page, GUEST_PENDING_KEY)).toBeNull();
  await expect.poll(() => mocks.putRequests.length).toBe(0);
  await page.waitForTimeout(400);
  expect(mocks.putRequests).toEqual([]);
});

test("禁用 localStorage 的游客登录前先弹知情确认，可复制画师串并自主选择停留或继续登录", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  const mocks = await installBlindTestMocks(page);
  await page.goto("/zh/blind-test");
  await openBlindTestResults(page);

  await expect(
    page.getByTestId("blind-test-storage-unavailable-notice"),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-guest-login-banner")).toContainText(
    "无法保存或带入",
  );
  const sharedAlpha = resultCard(page, `${RUN_ALPHA}::${STYLE_KEY_SHARED}`);
  const storageDialog = page.getByTestId("blind-test-storage-login-dialog");
  const authDialog = page.getByTestId("auth-login-dialog");

  // 1. 点收藏：先弹知情确认，不直接弹登录框
  await sharedAlpha.getByTestId("blind-test-result-favorite-btn").click();
  await expect(storageDialog).toBeVisible();
  await expect(authDialog).toHaveCount(0);
  await expect(
    storageDialog.getByTestId("blind-test-storage-login-warning"),
  ).toContainText("无法保证恢复本次盲测结果");
  await expect(
    storageDialog.getByTestId("blind-test-storage-login-warning"),
  ).toContainText("无法自动完成收藏");
  await expect(
    storageDialog.getByTestId("blind-test-storage-dialog-copy-current-btn"),
  ).toBeVisible();
  await expect(
    storageDialog.getByTestId("blind-test-storage-dialog-copy-all-btn"),
  ).toBeVisible();

  await storageDialog
    .getByTestId("blind-test-storage-dialog-copy-current-btn")
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(ALPHA_SHARED_LABEL);
  await expect(
    storageDialog.getByTestId("blind-test-storage-dialog-copy-current-btn"),
  ).toContainText("已复制");

  await storageDialog
    .getByTestId("blind-test-storage-dialog-copy-all-btn")
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe([ALPHA_SHARED_LABEL, BETA_SHARED_LABEL, OTHER_LABEL].join("\n"));
  await expect(
    storageDialog.getByTestId("blind-test-storage-dialog-copy-all-btn"),
  ).toContainText("已复制");

  await storageDialog.getByTestId("blind-test-storage-dialog-stay-btn").click();
  await expect(storageDialog).toBeHidden();
  await expect(authDialog).toHaveCount(0);
  await expect(page.getByTestId("blind-test-results")).toBeVisible();
  expect(mocks.putRequests).toEqual([]);

  // 2. 点收藏并对比：同样先弹知情确认
  await sharedAlpha.getByTestId("blind-test-result-compare-btn").click();
  await expect(storageDialog).toBeVisible();
  await expect(authDialog).toHaveCount(0);
  await expect(storageDialog).toContainText(
    "登录后无法自动完成刚才选择的收藏操作",
  );
  await storageDialog.getByTestId("blind-test-storage-dialog-stay-btn").click();
  await expect(storageDialog).toBeHidden();
  await expect(authDialog).toHaveCount(0);

  // 3. 主动登录：弹知情确认并展示可带走画师串预览；继续才打开登录框
  await page.getByTestId("blind-test-guest-login-btn").click();
  await expect(storageDialog).toBeVisible();
  await expect(authDialog).toHaveCount(0);
  await expect(storageDialog).toContainText("登录后将无法带回当前这次盲测结果");
  await expect(
    storageDialog.getByTestId("blind-test-storage-dialog-preview"),
  ).toBeVisible();
  await expect(
    storageDialog.getByTestId("blind-test-storage-dialog-copy-current-btn"),
  ).toHaveCount(0);
  await expect(
    storageDialog.getByTestId("blind-test-storage-dialog-copy-all-btn"),
  ).toBeVisible();

  await storageDialog
    .getByTestId("blind-test-storage-dialog-continue-login-btn")
    .click();
  await expect(storageDialog).toBeHidden();
  await expect(authDialog).toBeVisible();
  await expect(
    authDialog.getByRole("button", { name: /GitHub/ }),
  ).toBeVisible();
  expect(mocks.putRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});
