import { expect, test, type Locator, type Page } from "@playwright/test";

const RUN_ALPHA = "model-alpha";
const RUN_BETA = "model-beta";

const MODEL_NAMES: Record<string, string> = {
  [RUN_ALPHA]: "Model Alpha",
  [RUN_BETA]: "Model Beta",
};

interface SlotSpec {
  runDir: string;
  styleKey: string;
  yIndex: number;
  label: string;
}

const BASE_SLOTS: readonly SlotSpec[] = [
  {
    runDir: RUN_ALPHA,
    styleKey: "300-nai-styles-table:9",
    yIndex: 9,
    label: "artist:shared_alpha, soft lighting",
  },
  {
    runDir: RUN_BETA,
    styleKey: "300-nai-styles-table:14",
    yIndex: 14,
    label: "artist:shared_beta, ink sketch",
  },
  {
    runDir: RUN_ALPHA,
    styleKey: "300-nai-styles-table:21",
    yIndex: 21,
    label: "artist:alpha_other, warm tones",
  },
  {
    runDir: RUN_BETA,
    styleKey: "300-nai-styles-table:31",
    yIndex: 31,
    label: "artist:beta_other, cinematic",
  },
];

const REPLACEMENT_SLOTS: readonly SlotSpec[] = [
  {
    runDir: RUN_ALPHA,
    styleKey: "300-nai-styles-table:40",
    yIndex: 40,
    label: "artist:replacement_alpha, studio ink",
  },
  {
    runDir: RUN_BETA,
    styleKey: "300-nai-styles-table:41",
    yIndex: 41,
    label: "artist:replacement_beta, studio ink",
  },
  {
    runDir: RUN_ALPHA,
    styleKey: "300-nai-styles-table:42",
    yIndex: 42,
    label: "artist:replacement_alpha, studio ink",
  },
  {
    runDir: RUN_BETA,
    styleKey: "300-nai-styles-table:43",
    yIndex: 43,
    label: "artist:replacement_beta, studio ink",
  },
];

const STYLE_LABELS: Record<string, string> = Object.fromEntries(
  [...BASE_SLOTS, ...REPLACEMENT_SLOTS].map((slot) => [
    slot.styleKey,
    slot.label,
  ]),
);

const STYLE_KEY_FAVORITE = BASE_SLOTS[0]!.styleKey;
const ALPHA_SHARED_LABEL = BASE_SLOTS[0]!.label;

const GUEST_PENDING_KEY = "sdlab:blind-test:v1:guest:pending-favorite";
const GUEST_HANDOFF_KEY = "sdlab:blind-test:v1:guest-reveal-handoff";

const MOCK_USER_ID = "e2e-t14-mock-user";

const FORBIDDEN_SOURCE_STRINGS = [
  "Model Alpha",
  "Model Beta",
  RUN_ALPHA,
  RUN_BETA,
  ...BASE_SLOTS.flatMap((slot) => [slot.styleKey, slot.label]),
  ...REPLACEMENT_SLOTS.flatMap((slot) => [slot.styleKey, slot.label]),
];

const SUBJECT_LABELS = [
  { zh: "站立", en: "Standing" },
  { zh: "夜景", en: "Night" },
  { zh: "行走", en: "Walking" },
  { zh: "回眸", en: "Looking back" },
  { zh: "坐姿", en: "Sitting" },
  { zh: "奔跑", en: "Running" },
] as const;

type BlindViewerVisibility = "public" | "auth_sfw" | "auth_nsfw";

type CandidateVariant = "base" | "replacement";

interface StableIdInput {
  run_dir: string;
  y_index: number;
  x_index: number;
  batch_index: number;
  cache_key: string;
}

interface RankedComboInput {
  combo_id: string;
  run_dir: string;
  style_key: string;
  y_index: number;
  selected_subject_keys: string[];
  selected_subject_count: number;
  selected_count: number;
  shown_count: number;
  selection_rate: number;
  first_selected_order: number;
  picked_images: StableIdInput[];
}

interface MockAuthState {
  signedIn: boolean;
  showNsfw: boolean;
  nsfwEnabled: boolean;
}

interface DrawCall {
  groupIndex: number;
  body: Record<string, unknown>;
  replaceSlot: Record<string, unknown> | null;
}

interface RevealCall {
  body: Record<string, unknown>;
  combos: RankedComboInput[];
  visibility: BlindViewerVisibility;
}

interface ResolveCall {
  body: Record<string, unknown>;
  visibility: BlindViewerVisibility;
}

interface AssetRequest {
  pathname: string;
  search: string;
  retry: number | null;
  callIndex: number;
}

interface MockPutRequestBody {
  style_key?: unknown;
  label?: unknown;
  [key: string]: unknown;
}

interface MockControls {
  state: MockAuthState;
  catalogRequests: Array<{ excludeNsfw: boolean }>;
  preferenceGets: number;
  preferencePatches: Array<{ show_nsfw: boolean }>;
  drawCalls: DrawCall[];
  resolveCalls: ResolveCall[];
  revealCalls: RevealCall[];
  assetRequests: AssetRequest[];
  getCompleted: number;
  putRequests: Array<{ body: MockPutRequestBody }>;
  comparisonDetailRequests: string[];
  drawResponder: DrawResponder | null;
  assetResponder: AssetResponder | null;
}

interface MockOptions {
  signedIn?: boolean;
  showNsfw?: boolean;
  nsfwEnabled?: boolean;
}

type DrawMockResult =
  | { kind: "json"; status: number; body: unknown }
  | { kind: "abort" };

type AssetMockResult = { status?: number; abort?: boolean };

interface DrawResponderContext {
  body: Record<string, unknown>;
  groupIndex: number;
  callIndex: number;
  replaceSlot: Record<string, unknown> | null;
}

type DrawResponder = (
  ctx: DrawResponderContext,
) => DrawMockResult | Promise<DrawMockResult>;

type AssetResponder = (
  request: AssetRequest,
) => AssetMockResult | Promise<AssetMockResult>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveVisibility(
  state: MockAuthState,
  excludeNsfwInSession: boolean,
): BlindViewerVisibility {
  if (!state.signedIn) return "public";
  if (state.nsfwEnabled && state.showNsfw && !excludeNsfwInSession) {
    return "auth_nsfw";
  }
  return "auth_sfw";
}

function visibilitySlug(visibility: BlindViewerVisibility): string {
  if (visibility === "public") return "public";
  if (visibility === "auth_sfw") return "auth-sfw";
  return "nsfw";
}

function slotSpecFor(slotIndex: number, variant: CandidateVariant): SlotSpec {
  if (variant === "base") {
    const spec = BASE_SLOTS[slotIndex];
    if (!spec) throw new Error(`unexpected slot ${slotIndex}`);
    return spec;
  }
  const replacement = REPLACEMENT_SLOTS[slotIndex];
  if (!replacement) throw new Error(`unexpected slot ${slotIndex}`);
  return replacement;
}

function labelForSubjectKey(subjectKey: string) {
  const match = /-(\d+)$/.exec(subjectKey);
  const index = match ? Number(match[1]) : 0;
  return SUBJECT_LABELS[index % SUBJECT_LABELS.length]!;
}

function makeCandidate(
  groupIndex: number,
  slotIndex: number,
  variant: CandidateVariant = "base",
  visibility: BlindViewerVisibility = "public",
) {
  const spec = slotSpecFor(slotIndex, variant);
  const slug = visibilitySlug(visibility);
  return {
    slot_index: slotIndex,
    slot_id: `t14-${slug}-${variant}-g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:subject-${groupIndex}`,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `t14-${slug}-${variant}-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/t14-${slug}-${variant}-candidate-${groupIndex}-${slotIndex}.svg`,
      thumb_url: null,
      width: 600,
      height: 800,
      blurhash: null,
      is_private: visibility !== "public",
    },
  };
}

function makeGroup(
  groupIndex: number,
  visibility: BlindViewerVisibility = "public",
) {
  return {
    group_index: groupIndex,
    subject_key: `desc:subject-${groupIndex}`,
    candidates: BASE_SLOTS.map((_, slotIndex) =>
      makeCandidate(groupIndex, slotIndex, "base", visibility),
    ),
  };
}

function makeRevealedCombo(combo: RankedComboInput, index: number) {
  const modelName = MODEL_NAMES[combo.run_dir] ?? combo.run_dir;
  const artistLabel = STYLE_LABELS[combo.style_key] ?? combo.style_key;
  const pickedImages = combo.picked_images.map((stableId, pickedIndex) => ({
    stable_id: stableId,
    display_url: `/mock-blind-assets/t14-result-picked-${index}-${pickedIndex}.svg`,
    thumb_url: null,
    width: 600,
    height: 800,
    blurhash: null,
    is_private: false,
  }));
  const sampleImages = [0, 1, 2].map((sampleIndex) => ({
    stable_id: {
      run_dir: combo.run_dir,
      y_index: combo.y_index,
      x_index: 50 + index * 4 + sampleIndex,
      batch_index: 0,
      cache_key: `t14-result-sample-${index}-${sampleIndex}`,
    },
    display_url: `/mock-blind-assets/t14-result-sample-${index}-${sampleIndex}.svg`,
    thumb_url: null,
    width: 600,
    height: 800,
    blurhash: null,
    is_private: false,
  }));
  return {
    combo_id: combo.combo_id,
    run_dir: combo.run_dir,
    model_name: modelName,
    style_key: combo.style_key,
    y_index: combo.y_index,
    artist_label: artistLabel,
    y_prompt_parts: null,
    selected_subject_count: combo.selected_subject_count,
    selected_subject_labels: combo.selected_subject_keys.map((subjectKey) => {
      const label = labelForSubjectKey(subjectKey);
      return { zh: label.zh, en: label.en };
    }),
    selected_count: combo.selected_count,
    shown_count: combo.shown_count,
    selection_rate: combo.selection_rate,
    picked_images: pickedImages,
    sample_images: sampleImages,
  };
}

function makeSvgBody(pathname: string): string {
  let hash = 0;
  for (const char of pathname) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="hsl(${hash}, 55%, 45%)"/><circle cx="300" cy="400" r="120" fill="rgba(255,255,255,0.25)"/></svg>`;
}

async function installBlindTestMocks(
  page: Page,
  options: MockOptions = {},
): Promise<MockControls> {
  const state: MockAuthState = {
    signedIn: options.signedIn ?? false,
    showNsfw: options.showNsfw ?? false,
    nsfwEnabled: options.nsfwEnabled ?? true,
  };
  const controls: MockControls = {
    state,
    catalogRequests: [],
    preferenceGets: 0,
    preferencePatches: [],
    drawCalls: [],
    resolveCalls: [],
    revealCalls: [],
    assetRequests: [],
    getCompleted: 0,
    putRequests: [],
    comparisonDetailRequests: [],
    drawResponder: null,
    assetResponder: null,
  };
  const favoritesByKey = new Map<
    string,
    { style_key: string; label: string; created_at: string }
  >();

  await page.route(
    /\/api\/blind-test\/catalog(?:\?.*)?$/,
    async (route) => {
      const url = new URL(route.request().url());
      const raw = url.searchParams.get("excludeNsfw");
      const excludeNsfw =
        raw !== null &&
        (raw.toLowerCase() === "1" || raw.toLowerCase() === "true");
      controls.catalogRequests.push({ excludeNsfw });
      const isAuthenticated = state.signedIn;
      const globalShowNsfw =
        isAuthenticated && state.showNsfw && state.nsfwEnabled;
      const viewerVariant = resolveVisibility(state, excludeNsfw);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          viewer_variant: viewerVariant,
          is_authenticated: isAuthenticated,
          global_show_nsfw: globalShowNsfw,
          nsfw_enabled: state.nsfwEnabled,
          models: [
            {
              run_dir: RUN_ALPHA,
              name: MODEL_NAMES[RUN_ALPHA],
              published_at: "2026-01-02T00:00:00.000Z",
            },
            {
              run_dir: RUN_BETA,
              name: MODEL_NAMES[RUN_BETA],
              published_at: "2026-01-01T00:00:00.000Z",
            },
          ],
          can_start: true,
        }),
      });
    },
  );

  await page.route(
    /\/api\/viewer\/preferences\/nsfw(?:\?.*)?$/,
    async (route) => {
      if (route.request().method() === "GET") {
        controls.preferenceGets += 1;
        await route.fulfill({
          status: 200,
          json: {
            show_nsfw:
              state.signedIn && state.showNsfw && state.nsfwEnabled,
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
        typeof rawBody === "object" &&
        rawBody !== null &&
        (rawBody as { show_nsfw?: unknown }).show_nsfw === true;
      controls.preferencePatches.push({ show_nsfw: showNsfw });
      state.showNsfw = showNsfw;
      await route.fulfill({ status: 200, json: { show_nsfw: showNsfw } });
    },
  );

  await page.route(/\/api\/blind-test\/draw$/, async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    const rawGroupIndex = body.group_index;
    const groupIndex = typeof rawGroupIndex === "number" ? rawGroupIndex : 0;
    const rawReplaceSlot = body.replace_slot;
    const replaceSlot = isRecord(rawReplaceSlot) ? rawReplaceSlot : null;
    const callIndex = controls.drawCalls.filter(
      (call) =>
        call.groupIndex === groupIndex &&
        (call.replaceSlot !== null) === (replaceSlot !== null),
    ).length;
    controls.drawCalls.push({ groupIndex, body, replaceSlot });

    let result: DrawMockResult;
    if (controls.drawResponder) {
      result = await controls.drawResponder({
        body,
        groupIndex,
        callIndex,
        replaceSlot,
      });
    } else {
      const visibility = resolveVisibility(
        state,
        body.exclude_nsfw_in_session === true,
      );
      if (replaceSlot) {
        const slotIndex =
          typeof replaceSlot.slot_index === "number"
            ? replaceSlot.slot_index
            : 0;
        result = {
          kind: "json",
          status: 200,
          body: {
            replaced: true,
            viewer_variant: visibility,
            candidate: makeCandidate(
              groupIndex,
              slotIndex,
              "replacement",
              visibility,
            ),
          },
        };
      } else {
        result = {
          kind: "json",
          status: 200,
          body: {
            exhausted: false,
            viewer_variant: visibility,
            group: makeGroup(groupIndex, visibility),
          },
        };
      }
    }

    if (result.kind === "abort") {
      await route.abort("failed");
      return;
    }
    await route.fulfill({
      status: result.status,
      contentType: "application/json",
      body: JSON.stringify(result.body),
    });
  });

  await page.route(/\/api\/blind-test\/resolve$/, async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    const rawImages = Array.isArray(body.images) ? body.images : [];
    const visibility = resolveVisibility(
      state,
      body.exclude_nsfw_in_session === true,
    );
    controls.resolveCalls.push({ body, visibility });
    const slug = visibilitySlug(visibility);
    const items = rawImages.map((raw) => {
      const stableId = raw as StableIdInput;
      return {
        status: "available",
        stable_id: {
          run_dir: stableId.run_dir,
          y_index: stableId.y_index,
          x_index: stableId.x_index,
          batch_index: stableId.batch_index,
          cache_key: stableId.cache_key,
        },
        image: {
          display_url: `/mock-blind-assets/t14-${slug}-resolved-${stableId.cache_key}.svg`,
          thumb_url: null,
          width: 600,
          height: 800,
          blurhash: null,
          is_private: visibility !== "public",
        },
      };
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ viewer_variant: visibility, items }),
    });
  });

  await page.route(/\/api\/blind-test\/reveal$/, async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    const combos = Array.isArray(body.combos)
      ? (body.combos as RankedComboInput[])
      : [];
    const visibility = resolveVisibility(
      state,
      body.exclude_nsfw_in_session === true,
    );
    controls.revealCalls.push({ body, combos, visibility });
    const results = combos.map((combo, index) =>
      makeRevealedCombo(combo, index),
    );
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ viewer_variant: visibility, results }),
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
        controls.getCompleted += 1;
        return;
      }

      if (
        request.method() === "PUT" &&
        url.pathname === "/api/viewer/style-favorites"
      ) {
        const rawBody =
          (request.postDataJSON() as unknown as MockPutRequestBody) ?? {};
        controls.putRequests.push({ body: rawBody });
        const styleKey =
          typeof rawBody.style_key === "string" ? rawBody.style_key : "";
        const label = typeof rawBody.label === "string" ? rawBody.label : "";
        favoritesByKey.set(styleKey, {
          style_key: styleKey,
          label,
          created_at: "2026-12-01T00:00:00.000Z",
        });
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true }),
        });
        return;
      }

      if (
        request.method() === "DELETE" &&
        url.pathname.startsWith("/api/viewer/style-favorites/")
      ) {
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
    controls.comparisonDetailRequests.push(url.pathname);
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
    const url = new URL(route.request().url());
    const rawRetry = url.searchParams.get("_bt_retry");
    const retry = rawRetry === null ? null : Number(rawRetry);
    const callIndex = controls.assetRequests.filter(
      (request) => request.pathname === url.pathname,
    ).length;
    const request: AssetRequest = {
      pathname: url.pathname,
      search: url.search,
      retry,
      callIndex,
    };
    controls.assetRequests.push(request);

    const result: AssetMockResult = controls.assetResponder
      ? await controls.assetResponder(request)
      : { status: 200 };
    if (result.abort) {
      await route.abort("failed");
      return;
    }
    const status = result.status ?? 200;
    if (status !== 200) {
      await route.fulfill({
        status,
        contentType: "text/plain",
        body: "asset error",
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: makeSvgBody(url.pathname),
    });
  });

  return controls;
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
    email: "t14-mock@example.com",
    email_confirmed_at: timestamp,
    phone: "",
    confirmed_at: timestamp,
    last_sign_in_at: timestamp,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "T14 Mock", name: "T14 Mock" },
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

async function waitForSignedIn(page: Page): Promise<void> {
  const userMenu = page.getByRole("button", { name: "用户菜单" });
  await expect
    .poll(
      async () => {
        if (await userMenu.isVisible().catch(() => false)) return true;
        await broadcastMockAuthSession(page);
        return userMenu.isVisible().catch(() => false);
      },
      { timeout: 10_000, intervals: [100, 200, 300] },
    )
    .toBe(true);
  await expect(userMenu).toBeVisible();
}

async function completeOAuthReturn(
  page: Page,
  baseURL: string | undefined,
  mocks: MockControls,
): Promise<void> {
  const revealCountBefore = mocks.revealCalls.length;
  await installMockAuthCookie(page, baseURL);
  await page.goto("/zh/blind-test");
  await waitForSignedIn(page);
  await expect
    .poll(() => mocks.getCompleted, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(1);
  await expect
    .poll(() => mocks.revealCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(revealCountBefore);
}

async function collectPerceivableSurface(page: Page): Promise<string> {
  const bodyText = await page
    .locator("body")
    .evaluate((element) => element.textContent ?? "");
  const altValues = await page
    .locator("img[alt]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("alt") ?? ""),
    );
  const ariaLabelValues = await page
    .locator("[aria-label]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("aria-label") ?? ""),
    );
  const titleValues = await page
    .locator("[title]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("title") ?? ""),
    );
  const dataAttributeValues = await page
    .locator("body *")
    .evaluateAll((elements) =>
      elements.flatMap((element) =>
        Array.from(element.attributes)
          .filter((attribute) => attribute.name.startsWith("data-"))
          .map((attribute) => attribute.value),
      ),
    );

  return [
    bodyText,
    ...altValues,
    ...ariaLabelValues,
    ...titleValues,
    ...dataAttributeValues,
  ]
    .join("\n")
    .toLowerCase();
}

async function expectNoSourceLeak(page: Page): Promise<void> {
  const surface = await collectPerceivableSurface(page);
  for (const forbidden of FORBIDDEN_SOURCE_STRINGS) {
    expect(
      surface,
      `揭晓前界面泄漏来源信息：${forbidden}`,
    ).not.toContain(forbidden.toLowerCase());
  }
}

async function expectCandidateImagesLoaded(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        page
          .locator('[data-testid^="blind-test-card-"] img')
          .evaluateAll((images) =>
            images.length === 4 &&
            images.every(
              (image) =>
                image instanceof HTMLImageElement &&
                image.complete &&
                image.naturalWidth > 0,
            ),
          ),
      { timeout: 8_000 },
    )
    .toBe(true);
}

async function readCardImageSrc(page: Page, slotIndex: number): Promise<string> {
  return (
    (await page
      .getByTestId(`blind-test-card-${slotIndex}`)
      .locator("img")
      .getAttribute("src")) ?? ""
  );
}

async function readCardSources(page: Page): Promise<string[]> {
  const sources: string[] = [];
  for (const slotIndex of [0, 1, 2, 3]) {
    sources.push(await readCardImageSrc(page, slotIndex));
  }
  return sources;
}

async function getCardBoxes(page: Page) {
  const boxes = [];
  for (const slotIndex of [0, 1, 2, 3]) {
    const box = await page
      .getByTestId(`blind-test-card-${slotIndex}`)
      .boundingBox();
    expect(box, `候选卡片 ${slotIndex} 缺少 boundingBox`).not.toBeNull();
    boxes.push(box!);
  }
  return boxes;
}

function expectNear(
  actual: number,
  expected: number,
  label: string,
  tolerance = 6,
): void {
  expect(
    Math.abs(actual - expected),
    `${label}: ${actual} 与 ${expected} 偏差过大`,
  ).toBeLessThanOrEqual(tolerance);
}

async function expectGridLayout(page: Page, rows: number, cols: number) {
  const boxes = await getCardBoxes(page);
  if (rows === 1 && cols === 4) {
    for (let index = 1; index < boxes.length; index += 1) {
      expectNear(boxes[index]!.y, boxes[0]!.y, `第 ${index} 张应同排`);
      expect(boxes[index]!.x).toBeGreaterThan(boxes[index - 1]!.x + 10);
    }
    return;
  }
  if (rows === 2 && cols === 2) {
    expectNear(boxes[0]!.y, boxes[1]!.y, "第一行两张应同排");
    expectNear(boxes[2]!.y, boxes[3]!.y, "第二行两张应同排");
    expect(boxes[2]!.y).toBeGreaterThan(boxes[0]!.y + 20);
    expectNear(boxes[0]!.x, boxes[2]!.x, "第一列两张应同列");
    expectNear(boxes[1]!.x, boxes[3]!.x, "第二列两张应同列");
    expect(boxes[1]!.x).toBeGreaterThan(boxes[0]!.x + 20);
    return;
  }
  throw new Error(`unsupported layout ${rows}x${cols}`);
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const main = document.querySelector("main");
    return {
      viewportWidth: window.innerWidth,
      docOverflow: doc.scrollWidth - window.innerWidth,
      mainOverflow: main ? main.scrollWidth - main.clientWidth : 0,
    };
  });
  expect(
    metrics.docOverflow,
    `${label} 页面横向溢出：${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(1);
  expect(
    metrics.mainOverflow,
    `${label} main 横向溢出：${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(1);
}

async function expectTouchTarget(
  locator: Locator,
  label: string,
  minHeight = 43.5,
) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.height, `${label} 高度不足 ${minHeight}px`).toBeGreaterThanOrEqual(
    minHeight,
  );
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

async function dispatchTouchSwipe(locator: Locator, dx: number) {
  await locator.evaluate(
    (element, deltaX) => {
      const rect = element.getBoundingClientRect();
      const startX = rect.left + rect.width / 2;
      const startY = rect.top + rect.height / 2;
      const makeTouch = (x: number) =>
        new Touch({
          identifier: 7,
          target: element,
          clientX: x,
          clientY: startY,
          pageX: x + window.scrollX,
          pageY: startY + window.scrollY,
          screenX: x,
          screenY: startY,
        });
      const start = makeTouch(startX);
      const end = makeTouch(startX + deltaX);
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
    dx,
  );
}

async function dispatchPinch(
  page: Page,
  startDistance: number,
  moveDistance: number,
) {
  const stage = page.getByTestId("viewer-stage");
  await stage.evaluate(
    (element, distances) => {
      const rect = element.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const makeTouch = (identifier: number, x: number) =>
        new Touch({
          identifier,
          target: element,
          clientX: x,
          clientY: centerY,
          pageX: x + window.scrollX,
          pageY: centerY + window.scrollY,
          screenX: x,
          screenY: centerY,
        });
      const firstStart = makeTouch(
        21,
        centerX - distances.startDistance / 2,
      );
      const secondStart = makeTouch(
        22,
        centerX + distances.startDistance / 2,
      );
      element.dispatchEvent(
        new TouchEvent("touchstart", {
          bubbles: true,
          cancelable: true,
          touches: [firstStart, secondStart],
          targetTouches: [firstStart, secondStart],
          changedTouches: [firstStart, secondStart],
        }),
      );
      const firstMove = makeTouch(21, centerX - distances.moveDistance / 2);
      const secondMove = makeTouch(22, centerX + distances.moveDistance / 2);
      element.dispatchEvent(
        new TouchEvent("touchmove", {
          bubbles: true,
          cancelable: true,
          touches: [firstMove, secondMove],
          targetTouches: [firstMove, secondMove],
          changedTouches: [firstMove, secondMove],
        }),
      );
      element.dispatchEvent(
        new TouchEvent("touchend", {
          bubbles: true,
          cancelable: true,
          touches: [],
          targetTouches: [],
          changedTouches: [firstMove, secondMove],
        }),
      );
    },
    { startDistance, moveDistance },
  );
}

async function readStorageValue(
  page: Page,
  key: string,
): Promise<string | null> {
  return page.evaluate(
    (storageKey) => window.localStorage.getItem(storageKey),
    key,
  );
}

function resultCard(page: Page, comboId: string): Locator {
  return page.locator(
    `[data-testid="blind-test-result-card"][data-combo-id="${comboId}"]`,
  );
}

async function activeTestId(page: Page): Promise<string | null> {
  return page.evaluate(
    () => document.activeElement?.getAttribute("data-testid") ?? null,
  );
}

async function expectEnglishOnly(
  root: Locator,
  label: string,
): Promise<void> {
  const text = await root.innerText();
  expect(text, `${label} 含中文字符`).not.toMatch(/[\u4e00-\u9fff]/);
  expect(text, `${label} 含未翻译 key`).not.toMatch(/\bblindTest\./);
}

async function expectReducedMotion(
  page: Page,
  targets: Array<{ locator: Locator; label: string }>,
): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const target of targets) {
    await expect(target.locator, `${target.label} 不可见`).toBeVisible();
    const raw = await target.locator.evaluate((element) => {
      const style = getComputedStyle(element);
      return style.transitionDuration;
    });
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const seconds = trimmed.endsWith("ms")
        ? parseFloat(trimmed) / 1000
        : parseFloat(trimmed);
      expect(
        Number.isFinite(seconds) ? seconds : 0,
        `${target.label} 过渡时长应 ≤ 0.01s，实际 ${raw}`,
      ).toBeLessThanOrEqual(0.01);
    }
  }
}

interface ThemeSnapshot {
  bg: string;
  tokenBackground: string;
  tokenForeground: string;
}

async function readThemeSnapshot(page: Page): Promise<ThemeSnapshot> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const rootStyle = getComputedStyle(root);
    return {
      bg: getComputedStyle(document.body).backgroundColor,
      tokenBackground: rootStyle.getPropertyValue("--background").trim(),
      tokenForeground: rootStyle.getPropertyValue("--foreground").trim(),
    };
  });
}

function isWhitishColor(color: string): boolean {
  const trimmed = color.trim().toLowerCase();
  if (trimmed === "white" || trimmed === "#fff" || trimmed === "#ffffff") {
    return true;
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(trimmed);
  if (rgb) {
    const parts = rgb[1]!
      .split(/[,\s/]+/)
      .filter(Boolean)
      .map((part) => Number.parseFloat(part));
    return (
      parts.length >= 3 &&
      parts[0]! > 235 &&
      parts[1]! > 235 &&
      parts[2]! > 235
    );
  }
  const oklch = /^oklch\(\s*([\d.]+%?)/.exec(trimmed);
  if (oklch) {
    const raw = oklch[1]!;
    const lightness = raw.endsWith("%")
      ? Number.parseFloat(raw) / 100
      : Number.parseFloat(raw);
    return lightness > 0.9;
  }
  return false;
}

test("场景1：桌面 1280x800 游客完整旅程与登录后模型对比衔接", async ({
  page,
  baseURL,
  context,
}) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1280, height: 800 });
  const mocks = await installBlindTestMocks(page);
  const header = page.locator('[data-site-header="true"]');
  const footer = page.locator('[data-site-footer="true"]');

  // 1. 首页双入口 → 开始页
  await page.goto("/zh");
  const heroCta = page.getByTestId("home-hero-blind-test-cta");
  await expect(heroCta).toBeVisible();
  await expect(heroCta).toContainText("发现喜欢的画风");
  const desktopNav = page.getByTestId("desktop-nav-blind-test");
  await expect(desktopNav).toBeVisible();
  await expect(desktopNav).toContainText("画风盲测");
  await desktopNav.click();
  await expect(page).toHaveURL(/\/zh\/blind-test$/);

  const start = page.getByTestId("blind-test-start");
  await expect(start).toBeVisible();
  await expect(start.locator("p").first()).toHaveText(
    "先看图、凭直觉挑出喜欢的画风，揭晓后再看对应的画师串与评测模型。",
  );
  const startButton = page.getByTestId("blind-test-start-btn");
  await expect(startButton).toHaveText("开始盲测");
  await expect(startButton).toBeEnabled();
  await startButton.click();

  // 2. 第 1 组：4×1 横排、沉浸态、多选 2 张
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expect(header).toBeHidden();
  await expect(footer).toBeHidden();
  await expect(
    page.locator('[data-blind-test-immersive="true"]'),
  ).toHaveCount(1);
  await expectCandidateImagesLoaded(page);
  await expectGridLayout(page, 1, 4);
  await expectNoSourceLeak(page);
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-card-2").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );
  await expectNoSourceLeak(page);
  await page.getByTestId("blind-test-submit-btn").click();

  // 第 2 组：都不喜欢
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  await page.getByTestId("blind-test-dislike-all-btn").click();

  // 第 3 组：跳过整组
  await expect(page.getByRole("heading", { name: "第 3 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  await page.getByTestId("blind-test-skip-btn").click();

  // 第 4 组：回退改选第 3 组，恢复时图片源完全一致且不重组
  await expect(page.getByRole("heading", { name: "第 4 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  const group4Sources = await readCardSources(page);
  const group3BaseDraws = mocks.drawCalls.filter(
    (call) => call.groupIndex === 3 && call.replaceSlot === null,
  ).length;
  await page.getByTestId("blind-test-rollback-btn").click();
  await expect(page.getByTestId("blind-test-rollback-banner")).toBeVisible();
  await expect(page.getByRole("heading", { name: "第 3 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 0 张",
  );
  await page.getByTestId("blind-test-card-1").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByRole("heading", { name: "第 4 组" })).toBeVisible();
  await expect(page.getByTestId("blind-test-rollback-banner")).toHaveCount(0);
  await expectCandidateImagesLoaded(page);
  expect(await readCardSources(page)).toEqual(group4Sources);
  expect(
    mocks.drawCalls.filter(
      (call) => call.groupIndex === 3 && call.replaceSlot === null,
    ).length,
  ).toBe(group3BaseDraws);
  await expectNoSourceLeak(page);
  await page.getByTestId("blind-test-card-1").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await page.getByTestId("blind-test-submit-btn").click();

  // 第 5 组：不选择，提前查看结果进入匿名摘要
  await expect(page.getByRole("heading", { name: "第 5 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);
  await page.getByTestId("blind-test-reveal-btn").click();

  // 3. 匿名摘要 → 正式揭晓
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByText("当前探索进度摘要")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("16");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText("3");
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText("1");
  await expectNoSourceLeak(page);
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(
    page.locator('[data-blind-test-immersive="true"]'),
  ).toHaveCount(0);
  expect(mocks.revealCalls).toHaveLength(0);
  await page.getByTestId("blind-test-summary-reveal-btn").click();

  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(
    page.locator('[data-blind-test-immersive="true"]'),
  ).toHaveCount(0);
  const endedBadge = page.getByTestId("blind-test-session-ended");
  await expect(endedBadge).toBeVisible();
  await expect(endedBadge).toContainText("本局已正式揭晓并结束");
  expect(mocks.revealCalls).toHaveLength(1);
  const submittedCombos = mocks.revealCalls[0]!.combos;
  expect(submittedCombos).toHaveLength(3);
  expect(submittedCombos.map((combo) => combo.combo_id).sort()).toEqual(
    [
      `${RUN_ALPHA}::${BASE_SLOTS[0]!.styleKey}`,
      `${RUN_ALPHA}::${BASE_SLOTS[2]!.styleKey}`,
      `${RUN_BETA}::${BASE_SLOTS[1]!.styleKey}`,
    ].sort(),
  );
  const repeatedCombo = submittedCombos.find(
    (combo) => combo.combo_id === `${RUN_BETA}::${BASE_SLOTS[1]!.styleKey}`,
  );
  expect(repeatedCombo?.selected_subject_count).toBe(2);
  expect(repeatedCombo?.selected_subject_keys).toEqual([
    "desc:subject-2",
    "desc:subject-3",
  ]);

  // 4. 结果卡片、推荐理由、亲选图、样图折叠与画师串复制
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(3);
  const alphaCard = resultCard(
    page,
    `${RUN_ALPHA}::${BASE_SLOTS[0]!.styleKey}`,
  );
  const betaCard = resultCard(
    page,
    `${RUN_BETA}::${BASE_SLOTS[1]!.styleKey}`,
  );
  await expect(alphaCard).toBeVisible();
  await expect(alphaCard.getByTestId("blind-test-result-model")).toHaveText(
    "Model Alpha",
  );
  const alphaReason = alphaCard.getByTestId("blind-test-result-reason");
  await expect(alphaReason).toContainText("在「站立」共 1 个题材中被选中");
  await expect(alphaReason).not.toContainText("%");
  const alphaPrimary = alphaCard.getByTestId("blind-test-primary-images");
  await expect(alphaPrimary.locator("figure")).toHaveCount(3);
  await expect(
    alphaPrimary.locator('figure[data-image-kind="picked"]'),
  ).toHaveCount(1);
  await expect(
    alphaPrimary.locator('figure[data-image-kind="picked"]'),
  ).toContainText("亲选");

  await expect(betaCard).toBeVisible();
  const betaReason = betaCard.getByTestId("blind-test-result-reason");
  await expect(betaReason).toContainText("行走");
  await expect(betaReason).toContainText("回眸");
  await expect(betaReason).not.toContainText("%");
  const extraToggle = betaCard.getByTestId(
    "blind-test-toggle-extra-samples-btn",
  );
  await expect(extraToggle).toBeVisible();
  await expect(extraToggle).toContainText("展开其余");
  await extraToggle.click();
  await expect(extraToggle).toHaveAttribute("aria-expanded", "true");
  const betaExtraSamples = betaCard.getByTestId("blind-test-extra-samples");
  await expect(betaExtraSamples).toBeVisible();
  await expect(betaExtraSamples.locator("figure")).toHaveCount(2);
  await extraToggle.click();
  await expect(extraToggle).toHaveAttribute("aria-expanded", "false");
  await expect(betaCard.getByTestId("blind-test-extra-samples")).toHaveCount(0);

  const copyArtistButton = alphaCard.getByTestId(
    "blind-test-copy-artist-btn",
  );
  await copyArtistButton.click();
  await expect(copyArtistButton).toContainText("已复制");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(ALPHA_SHARED_LABEL);

  // 5. 收藏并对比 → 登录弹窗 → OAuth 回跳自动恢复并完成意图 → 单收藏对比页
  const compareBtn = alphaCard.getByTestId("blind-test-result-compare-btn");
  await expect(compareBtn).toHaveAttribute(
    "data-compare-action",
    "favorite_and_compare",
  );
  await expect(compareBtn).toContainText("收藏并对比");
  await compareBtn.click();
  await expect(page.getByTestId("auth-login-dialog")).toBeVisible();

  const pendingRaw = await readStorageValue(page, GUEST_PENDING_KEY);
  expect(pendingRaw).toBeTruthy();
  expect(JSON.parse(pendingRaw as string)).toMatchObject({
    style_key: STYLE_KEY_FAVORITE,
    action: "favorite_and_compare",
  });
  expect(await readStorageValue(page, GUEST_HANDOFF_KEY)).toBeTruthy();
  expect(mocks.putRequests).toEqual([]);

  await completeOAuthReturn(page, baseURL, mocks);
  const restoreCall = mocks.revealCalls[mocks.revealCalls.length - 1];
  expect(restoreCall?.combos).toHaveLength(3);
  await expect.poll(() => mocks.putRequests.length).toBe(1);
  expect(mocks.putRequests[0]?.body).toEqual({
    style_key: STYLE_KEY_FAVORITE,
    label: ALPHA_SHARED_LABEL,
  });
  await expect
    .poll(() => readStorageValue(page, GUEST_PENDING_KEY))
    .toBeNull();
  await expect
    .poll(() => readStorageValue(page, GUEST_HANDOFF_KEY))
    .toBeNull();
  await expect(page).toHaveURL(
    /\/zh\/favorites\/300-nai-styles-table%3A9$/,
    { timeout: 10_000 },
  );
  await expect
    .poll(() => mocks.comparisonDetailRequests)
    .toEqual(["/api/viewer/style-comparison/300-nai-styles-table%3A9"]);
  await expect(
    page.getByRole("heading", { name: ALPHA_SHARED_LABEL }),
  ).toBeVisible();
  await expect(page.getByText("显示 0 个模型")).toBeVisible();
});

test("场景2：移动 390x844 ↔ 844x390 游客完整旅程、手势与横竖屏切换", async ({
  page,
  baseURL,
  context,
}) => {
  test.setTimeout(150_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  const mocks = await installBlindTestMocks(page);
  const header = page.locator('[data-site-header="true"]');
  const footer = page.locator('[data-site-footer="true"]');

  // 1. 手机菜单入口 → 开始页
  await page.goto("/zh");
  await expect(page.getByTestId("home-hero-blind-test-cta")).toBeVisible();
  await expectNoHorizontalOverflow(page, "移动首页");
  const navTrigger = page
    .locator("header")
    .getByTestId("mobile-nav-trigger");
  await expect(navTrigger).toBeVisible();
  await navTrigger.click();
  const mobileSheet = page.getByTestId("mobile-nav-sheet");
  await expect(mobileSheet).toBeVisible();
  const mobileNavLink = page.getByTestId("mobile-nav-blind-test");
  await expect(mobileNavLink).toContainText("画风盲测");
  await mobileNavLink.click();
  await expect(page).toHaveURL(/\/zh\/blind-test$/);
  const startButton = page.getByTestId("blind-test-start-btn");
  await expect(startButton).toBeVisible();
  await expectNoHorizontalOverflow(page, "移动开始页");
  await expectTouchTarget(startButton, "移动开始按钮");
  await startButton.click();

  // 2. 手机挑图、独立放大与全屏手势
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expect(header).toBeHidden();
  await expect(footer).toBeHidden();
  await expect(
    page.locator('[data-blind-test-immersive="true"]'),
  ).toHaveCount(1);
  await expectCandidateImagesLoaded(page);
  await expectGridLayout(page, 2, 2);
  const portraitImageMetrics = await page
    .locator('[data-testid^="blind-test-card-"] img')
    .evaluateAll((elements) =>
      elements.map((element) => {
        const image = element as HTMLImageElement;
        const style = getComputedStyle(image);
        const rect = image.getBoundingClientRect();
        const card = image.closest('[data-testid^="blind-test-card-"]');
        const cardRect = card?.getBoundingClientRect();
        return {
          objectFit: style.objectFit,
          complete: image.complete,
          naturalWidth: image.naturalWidth,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          cardLeft: cardRect?.left ?? 0,
          cardRight: cardRect?.right ?? 0,
          cardTop: cardRect?.top ?? 0,
          cardBottom: cardRect?.bottom ?? 0,
        };
      }),
    );
  for (const metric of portraitImageMetrics) {
    expect(metric.objectFit).toBe("contain");
    expect(metric.complete).toBe(true);
    expect(metric.naturalWidth).toBeGreaterThan(0);
    expect(metric.right).toBeLessThanOrEqual(390.5);
    expect(metric.left).toBeGreaterThanOrEqual(-0.5);
    expect(metric.top).toBeGreaterThanOrEqual(-0.5);
    expect(metric.bottom).toBeLessThanOrEqual(844.5);
    expect(metric.left).toBeGreaterThanOrEqual(metric.cardLeft - 2);
    expect(metric.right).toBeLessThanOrEqual(metric.cardRight + 2);
    expect(metric.top).toBeGreaterThanOrEqual(metric.cardTop - 2);
    expect(metric.bottom).toBeLessThanOrEqual(metric.cardBottom + 2);
  }
  await expectNoHorizontalOverflow(page, "移动竖屏挑图");
  const portraitCardBoxes = await getCardBoxes(page);
  for (const box of portraitCardBoxes) {
    expect(box.y).toBeGreaterThanOrEqual(-0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(844.5);
  }
  await expectTouchTarget(
    page.getByTestId("blind-test-submit-btn"),
    "移动提交按钮",
  );

  const card0 = page.getByTestId("blind-test-card-0");
  const card1 = page.getByTestId("blind-test-card-1");
  await card0.click();
  await expect(card0).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("blind-test-card-badge-0")).toBeVisible();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  const zoomBtn0 = page.getByTestId("blind-test-zoom-btn-0");
  await expectTouchTarget(zoomBtn0, "独立放大按钮");
  await zoomBtn0.click();
  const viewer = page.getByTestId("blind-test-fullscreen-viewer");
  await expect(viewer).toBeVisible();
  await expect(page.getByTestId("viewer-indicator")).toHaveText("1 / 4");
  await expectNoSourceLeak(page);
  await expect(card0).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  const viewerStage = page.getByTestId("viewer-stage");
  await dispatchTouchSwipe(viewerStage, -160);
  await expect(page.getByTestId("viewer-indicator")).toHaveText("2 / 4");
  await dispatchPinch(page, 80, 180);
  await expect
    .poll(async () =>
      Number(await viewer.getAttribute("data-viewer-zoom-scale")),
    )
    .toBeGreaterThan(1);
  await expect(viewer).toHaveAttribute("data-viewer-zoomed", "true");
  await page.getByTestId("viewer-zoom-reset-btn").click();
  await expect
    .poll(async () =>
      Number(await viewer.getAttribute("data-viewer-zoom-scale")),
    )
    .toBeLessThanOrEqual(1.001);
  const viewerToggle = page.getByTestId(
    "blind-test-viewer-toggle-select-btn",
  );
  await expect(viewerToggle).toHaveAttribute("aria-pressed", "false");
  await viewerToggle.click();
  await expect(viewerToggle).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByTestId("blind-test-viewer-selected-summary"),
  ).toHaveText("本组已选 2 张");
  await page.getByTestId("viewer-close-btn").click();
  await expect(viewer).toHaveCount(0);
  await expect(card0).toHaveAttribute("aria-pressed", "true");
  await expect(card1).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );

  // 3. 横竖屏切换稳定性
  await page.setViewportSize({ width: 844, height: 390 });
  await expectGridLayout(page, 1, 4);
  await expectCandidateImagesLoaded(page);
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );
  await expect(card0).toHaveAttribute("aria-pressed", "true");
  await expect(card1).toHaveAttribute("aria-pressed", "true");
  await expectNoHorizontalOverflow(page, "移动横屏挑图");
  const exitButton = page.getByTestId("blind-test-exit-btn");
  await expect(exitButton).toBeVisible();
  const exitBox = await exitButton.boundingBox();
  expect(exitBox).not.toBeNull();
  expect(exitBox!.y).toBeGreaterThanOrEqual(-0.5);
  expect(exitBox!.y + exitBox!.height).toBeLessThanOrEqual(390.5);
  const landscapeSubmit = page.getByTestId("blind-test-submit-btn");
  await expect(landscapeSubmit).toBeVisible();
  await expectTouchTarget(landscapeSubmit, "横屏提交按钮");
  const landscapeSubmitBox = await landscapeSubmit.boundingBox();
  expect(landscapeSubmitBox).not.toBeNull();
  expect(landscapeSubmitBox!.y).toBeGreaterThanOrEqual(-0.5);
  expect(landscapeSubmitBox!.y + landscapeSubmitBox!.height).toBeLessThanOrEqual(
    390.5,
  );
  const landscapeCardBoxes = await getCardBoxes(page);
  for (const box of landscapeCardBoxes) {
    expect(box.y).toBeGreaterThanOrEqual(-0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(390.5);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expectGridLayout(page, 2, 2);
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );
  await expect(card0).toHaveAttribute("aria-pressed", "true");
  await expect(card1).toHaveAttribute("aria-pressed", "true");
  await expectNoHorizontalOverflow(page, "移动切回竖屏挑图");

  // 4. 独立「都不喜欢」与「跳过整组」各自触发
  const dislikeAllButton = page.getByTestId("blind-test-dislike-all-btn");
  const skipButton = page.getByTestId("blind-test-skip-btn");
  await expect(dislikeAllButton).toHaveText("都不喜欢");
  await expect(skipButton).toHaveText("跳过整组");
  await expectTouchTarget(dislikeAllButton, "都不喜欢按钮");
  await expectTouchTarget(skipButton, "跳过整组按钮");
  const dislikeBox = await dislikeAllButton.boundingBox();
  const skipBox = await skipButton.boundingBox();
  expect(dislikeBox).not.toBeNull();
  expect(skipBox).not.toBeNull();
  expect(boxesOverlap(dislikeBox!, skipBox!)).toBe(false);

  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoHorizontalOverflow(page, "移动第 2 组挑图");
  await dislikeAllButton.click();
  await expect(page.getByRole("heading", { name: "第 3 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await skipButton.click();
  await expect(page.getByRole("heading", { name: "第 4 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await page.getByTestId("blind-test-card-0").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await page.getByTestId("blind-test-reveal-btn").click();

  // 5. 匿名摘要 → 正式揭晓 → 手机结果页
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("12");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText("2");
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText("0");
  await expectNoSourceLeak(page);
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(
    page.locator('[data-blind-test-immersive="true"]'),
  ).toHaveCount(0);
  await expectNoHorizontalOverflow(page, "移动匿名摘要");
  await page.getByTestId("blind-test-summary-reveal-btn").click();

  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-results")).toBeVisible();
  await expectNoHorizontalOverflow(page, "移动结果页");
  await expect(footer).toBeVisible();
  const layoutMetrics = await page.evaluate(() => {
    const main = document.querySelector("main");
    const footerElement = document.querySelector('[data-site-footer="true"]');
    return {
      mainBottom: main?.getBoundingClientRect().bottom ?? 0,
      footerTop: footerElement?.getBoundingClientRect().top ?? 0,
    };
  });
  expect(layoutMetrics.mainBottom).toBeLessThanOrEqual(
    layoutMetrics.footerTop + 1,
  );

  const alphaCard = resultCard(
    page,
    `${RUN_ALPHA}::${BASE_SLOTS[0]!.styleKey}`,
  );
  await expect(alphaCard).toBeVisible();
  const alphaPrimary = alphaCard.getByTestId("blind-test-primary-images");
  await expect(alphaPrimary.locator("figure")).toHaveCount(3);
  await expect(
    alphaPrimary.locator('figure[data-image-kind="picked"]'),
  ).toHaveCount(1);
  await expect(
    alphaPrimary.locator('figure[data-image-kind="picked"]'),
  ).toContainText("亲选");

  const extraToggle = alphaCard.getByTestId(
    "blind-test-toggle-extra-samples-btn",
  );
  await expectTouchTarget(extraToggle, "移动展开样图按钮");
  await extraToggle.click();
  await expect(extraToggle).toHaveAttribute("aria-expanded", "true");
  const extraSamples = alphaCard.getByTestId("blind-test-extra-samples");
  await expect(extraSamples).toBeVisible();
  await expect(extraSamples.locator("figure")).toHaveCount(1);
  await extraToggle.click();
  await expect(extraToggle).toHaveAttribute("aria-expanded", "false");
  await expect(alphaCard.getByTestId("blind-test-extra-samples")).toHaveCount(
    0,
  );

  const copyArtistButton = alphaCard.getByTestId(
    "blind-test-copy-artist-btn",
  );
  await expectTouchTarget(copyArtistButton, "移动复制画师串按钮");
  await copyArtistButton.click();
  await expect(copyArtistButton).toContainText("已复制");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(ALPHA_SHARED_LABEL);

  const favoriteButton = alphaCard.getByTestId(
    "blind-test-result-favorite-btn",
  );
  const compareButton = alphaCard.getByTestId(
    "blind-test-result-compare-btn",
  );
  const modelRowLink = alphaCard.getByTestId(
    "blind-test-result-model-row-link",
  );
  await expectTouchTarget(favoriteButton, "移动收藏按钮");
  await expectTouchTarget(compareButton, "移动收藏并对比按钮");
  await expectTouchTarget(modelRowLink, "移动查看评测位置按钮");
  await favoriteButton.scrollIntoViewIfNeeded();
  const footerBox = await footer.boundingBox();
  const favoriteBox = await favoriteButton.boundingBox();
  expect(footerBox).not.toBeNull();
  expect(favoriteBox).not.toBeNull();
  expect(favoriteBox!.y + favoriteBox!.height).toBeLessThanOrEqual(
    footerBox!.y + 1,
  );

  await favoriteButton.click();
  await expect(page.getByTestId("auth-login-dialog")).toBeVisible();
  const pendingRaw = await readStorageValue(page, GUEST_PENDING_KEY);
  expect(pendingRaw).toBeTruthy();
  expect(JSON.parse(pendingRaw as string)).toMatchObject({
    style_key: STYLE_KEY_FAVORITE,
    action: "favorite",
  });
  expect(await readStorageValue(page, GUEST_HANDOFF_KEY)).toBeTruthy();

  await completeOAuthReturn(page, baseURL, mocks);
  await expect(page.getByTestId("blind-test-results")).toBeVisible();
  await expect.poll(() => mocks.putRequests.length).toBe(1);
  expect(mocks.putRequests[0]?.body).toEqual({
    style_key: STYLE_KEY_FAVORITE,
    label: ALPHA_SHARED_LABEL,
  });
  await expect
    .poll(() => readStorageValue(page, GUEST_PENDING_KEY))
    .toBeNull();
  await expect
    .poll(() => readStorageValue(page, GUEST_HANDOFF_KEY))
    .toBeNull();

  const restoredCard = resultCard(
    page,
    `${RUN_ALPHA}::${BASE_SLOTS[0]!.styleKey}`,
  );
  const restoredFavoriteButton = restoredCard.getByTestId(
    "blind-test-result-favorite-btn",
  );
  await expect(restoredFavoriteButton).toHaveAttribute(
    "data-favorited",
    "true",
  );
  await expect(restoredFavoriteButton).toContainText("已收藏");
  const restoredCompareButton = restoredCard.getByTestId(
    "blind-test-result-compare-btn",
  );
  await expect(restoredCompareButton).toHaveAttribute(
    "data-compare-action",
    "compare",
  );
  await restoredCompareButton.click();
  await expect(page).toHaveURL(
    /\/zh\/favorites\/300-nai-styles-table%3A9$/,
    { timeout: 10_000 },
  );
  await expect
    .poll(() => mocks.comparisonDetailRequests)
    .toEqual(["/api/viewer/style-comparison/300-nai-styles-table%3A9"]);
  await expect(page.getByTestId("favorite-detail-mobile-header")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: ALPHA_SHARED_LABEL }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page, "移动单收藏对比详情");
});

test("场景3：英文桌面与移动双语、明暗主题、减少动态效果与无障碍零泄露", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const mocks = await installBlindTestMocks(page);

  const viewportCases = [
    { label: "英文桌面", width: 1280, height: 800 },
    { label: "英文移动", width: 390, height: 844 },
  ] as const;

  for (const viewport of viewportCases) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    await page.goto("/en/blind-test");
    const origin = await page.evaluate(() => window.location.origin);
    await context.addCookies([{ name: "theme", value: "light", url: origin }]);
    await page.evaluate(() => window.localStorage.clear());
    await page.goto("/en/blind-test");

    const blindPage = page.getByTestId("blind-test-page");
    await expect(
      page.getByRole("heading", { name: "Style Blind Test" }),
    ).toBeVisible();
    const startButton = page.getByTestId("blind-test-start-btn");
    await expect(startButton).toHaveText("Start blind test");
    await expect(page.getByTestId("blind-test-start")).toContainText(
      "Choose images you like purely by eye, then reveal the matching artist styles and models.",
    );
    await expectEnglishOnly(blindPage, `${viewport.label} 开始页`);
    await expectNoHorizontalOverflow(page, `${viewport.label} 开始页`);

    // 明暗主题：默认浅色，切换暗色后应用语义背景且非纯白
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains("dark")),
      )
      .toBe(false);
    const lightTheme = await readThemeSnapshot(page);
    if (viewport.width >= 768) {
      await page
        .locator("header")
        .getByRole("button", { name: "Toggle Theme" })
        .click();
    } else {
      await page.locator("header").getByTestId("mobile-nav-trigger").click();
      const sheet = page.getByTestId("mobile-nav-sheet");
      await expect(sheet).toBeVisible();
      await sheet.getByRole("button", { name: "Toggle Theme" }).click();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    }
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.documentElement.classList.contains("dark"),
        ),
      )
      .toBe(true);
    await expect
      .poll(async () => (await readThemeSnapshot(page)).bg)
      .not.toBe(lightTheme.bg);
    const darkTheme = await readThemeSnapshot(page);
    expect(isWhitishColor(darkTheme.bg)).toBe(false);
    expect(darkTheme.bg).not.toBe("rgba(0, 0, 0, 0)");
    expect(darkTheme.tokenBackground).not.toBe(lightTheme.tokenBackground);
    expect(darkTheme.tokenForeground).not.toBe(lightTheme.tokenForeground);
    await expectNoHorizontalOverflow(page, `${viewport.label} 暗色开始页`);

    // 单模型选择器英文与键盘切换
    const pickerToggle = page.getByTestId("blind-test-model-picker-toggle");
    await expect(pickerToggle).toContainText("Or test a specific model");
    await pickerToggle.click();
    const pickerPanel = page.getByTestId("blind-test-model-picker-panel");
    await expect(pickerPanel).toBeVisible();
    await expect(pickerPanel).toContainText(
      "Draws only from this model's completed evaluation without mixing other models.",
    );
    await expect(
      page.getByTestId("blind-test-start-model-btn"),
    ).toContainText("Start with selected model");
    await expectEnglishOnly(blindPage, `${viewport.label} 模型选择器`);
    const firstOption = page.getByTestId(
      `blind-test-model-option-${RUN_ALPHA}`,
    );
    const secondOption = page.getByTestId(
      `blind-test-model-option-${RUN_BETA}`,
    );
    await expect(firstOption).toBeVisible();
    await expect(secondOption).toBeVisible();
    await firstOption.click();
    await expect(firstOption).toHaveAttribute("aria-checked", "true");
    await firstOption.focus();
    await expect.poll(() => activeTestId(page)).toBe(
      `blind-test-model-option-${RUN_ALPHA}`,
    );
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => activeTestId(page)).toBe(
      `blind-test-model-option-${RUN_BETA}`,
    );
    await expect(secondOption).toHaveAttribute("aria-checked", "true");
    await expect(firstOption).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => activeTestId(page)).toBe(
      `blind-test-model-option-${RUN_ALPHA}`,
    );
    await expect(firstOption).toHaveAttribute("aria-checked", "true");
    await expect(secondOption).toHaveAttribute("aria-checked", "false");
    await pickerToggle.click();
    await expect(pickerPanel).toHaveCount(0);

    // 挑图页、减少动态效果与盲态读屏标签
    await startButton.click();
    await expect(page.getByTestId("blind-test-stage")).toBeVisible();
    await expectCandidateImagesLoaded(page);
    await expect(
      page.getByRole("heading", { name: "Group 1" }),
    ).toBeVisible();
    await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
      "0 selected",
    );
    await expect(page.getByTestId("blind-test-submit-btn")).toContainText(
      "Submit & next group",
    );
    await expect(page.getByTestId("blind-test-dislike-all-btn")).toHaveText(
      "Dislike all",
    );
    await expect(page.getByTestId("blind-test-skip-btn")).toHaveText(
      "Skip group",
    );
    await expect(page.getByTestId("blind-test-rollback-btn")).toContainText(
      "Back one group",
    );
    await expect(page.getByTestId("blind-test-reveal-btn")).toHaveText(
      "View results early",
    );
    await expectEnglishOnly(blindPage, `${viewport.label} 挑图页`);
    await expectNoSourceLeak(page);
    await expectNoHorizontalOverflow(page, `${viewport.label} 挑图页`);

    const candidateAlts = await page
      .locator('[data-testid^="blind-test-card-"] img')
      .evaluateAll((elements) =>
        elements
          .map((element) => element.getAttribute("alt") ?? "")
          .sort(),
      );
    expect(candidateAlts).toEqual([
      "Candidate image 1",
      "Candidate image 2",
      "Candidate image 3",
      "Candidate image 4",
    ]);
    for (const slotIndex of [0, 1, 2, 3]) {
      await expect(
        page.getByTestId(`blind-test-card-${slotIndex}`),
      ).toHaveAttribute(
        "aria-label",
        `Select candidate image ${slotIndex + 1}`,
      );
      await expect(
        page.getByTestId(`blind-test-zoom-btn-${slotIndex}`),
      ).toHaveAttribute(
        "aria-label",
        `Zoom candidate image ${slotIndex + 1}`,
      );
    }

    await expectReducedMotion(page, [
      {
        locator: page.getByTestId("blind-test-card-0"),
        label: "候选卡片",
      },
      {
        locator: page.getByTestId("blind-test-submit-btn"),
        label: "提交按钮",
      },
      {
        locator: page.getByTestId("blind-test-zoom-btn-0"),
        label: "放大按钮",
      },
      {
        locator: page.getByTestId("blind-test-exit-btn"),
        label: "退出按钮",
      },
    ]);

    // 全屏查看器英文、盲态与零泄露
    await page.getByTestId("blind-test-zoom-btn-0").click();
    const viewer = page.getByTestId("blind-test-fullscreen-viewer");
    await expect(viewer).toBeVisible();
    await expect(page.getByTestId("viewer-indicator")).toHaveText("1 / 4");
    await expectEnglishOnly(viewer, `${viewport.label} 全屏查看器`);
    await expectNoSourceLeak(page);
    await expect(
      page.getByTestId("blind-test-viewer-toggle-select-btn"),
    ).toContainText("Select this image");
    await expect(viewer.locator("img").first()).toHaveAttribute(
      "alt",
      "Candidate image 1",
    );
    await page.getByTestId("viewer-close-btn").click();
    await expect(viewer).toHaveCount(0);

    // 选择一张、提交后进入匿名摘要，再正式揭晓
    await page.getByTestId("blind-test-card-0").click();
    await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
      "1 selected",
    );
    await page.getByTestId("blind-test-submit-btn").click();
    await expect(
      page.getByRole("heading", { name: "Group 2" }),
    ).toBeVisible();
    await expectCandidateImagesLoaded(page);
    await expectEnglishOnly(blindPage, `${viewport.label} 第 2 组挑图页`);
    await expectNoSourceLeak(page);
    await expectNoHorizontalOverflow(page, `${viewport.label} 第 2 组挑图页`);
    await page.getByTestId("blind-test-reveal-btn").click();

    await expect(page.getByTestId("blind-test-summary")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Your progress so far" }),
    ).toBeVisible();
    await expect(
      page.getByTestId("blind-test-summary-reveal-btn"),
    ).toHaveText("Reveal results");
    await expectEnglishOnly(blindPage, `${viewport.label} 匿名摘要`);
    await expectNoSourceLeak(page);
    await expectNoHorizontalOverflow(page, `${viewport.label} 匿名摘要`);
    await page.getByTestId("blind-test-summary-reveal-btn").click();

    await expect(
      page.getByRole("heading", { name: "Blind Test Results" }),
    ).toBeVisible();
    await expect(page.getByTestId("blind-test-results")).toBeVisible();
    const resultCardAlpha = resultCard(
      page,
      `${RUN_ALPHA}::${BASE_SLOTS[0]!.styleKey}`,
    );
    await expect(resultCardAlpha).toBeVisible();
    await expect(
      resultCardAlpha.getByTestId("blind-test-result-model"),
    ).toHaveText("Model Alpha");
    await expect(
      resultCardAlpha.getByTestId("blind-test-result-reason"),
    ).toContainText("Standing");
    await expect(
      resultCardAlpha.getByTestId("blind-test-result-reason"),
    ).not.toContainText("%");
    await expect(
      resultCardAlpha.getByTestId("blind-test-copy-artist-btn"),
    ).toContainText("Copy artist prompt");
    await expect(
      resultCardAlpha.getByTestId("blind-test-toggle-extra-samples-btn"),
    ).toContainText("Show");
    await expect(
      resultCardAlpha.getByTestId("blind-test-result-favorite-btn"),
    ).toContainText("Favorite style");
    await expect(
      resultCardAlpha.getByTestId("blind-test-result-compare-btn"),
    ).toContainText("Favorite & compare");
    await expect(
      resultCardAlpha.getByTestId("blind-test-result-model-row-link"),
    ).toContainText("View in benchmark");
    await expectEnglishOnly(blindPage, `${viewport.label} 结果页`);
    await expectNoHorizontalOverflow(page, `${viewport.label} 结果页`);
  }

  expect(mocks.preferencePatches).toEqual([]);
});

test("场景4：登录用户横切面（本局不含 NSFW、坏图替换、断点续玩、断网提前结算）", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const mocks = await installBlindTestMocks(page, {
    signedIn: true,
    showNsfw: true,
    nsfwEnabled: true,
  });
  await installMockAuthCookie(page, baseURL);

  const failingPath =
    "/mock-blind-assets/t14-auth-sfw-base-candidate-0-0.svg";
  mocks.assetResponder = (request) => {
    if (request.pathname === failingPath) {
      return { status: 500 };
    }
    return { status: 200 };
  };
  mocks.drawResponder = ({ body, groupIndex, replaceSlot }) => {
    const visibility = resolveVisibility(
      mocks.state,
      body.exclude_nsfw_in_session === true,
    );
    if (replaceSlot) {
      const slotIndex =
        typeof replaceSlot.slot_index === "number" ? replaceSlot.slot_index : 0;
      return {
        kind: "json",
        status: 200,
        body: {
          replaced: true,
          viewer_variant: visibility,
          candidate: makeCandidate(
            groupIndex,
            slotIndex,
            "replacement",
            visibility,
          ),
        },
      };
    }
    if (groupIndex >= 2) {
      return {
        kind: "json",
        status: 500,
        body: { error: "t14 draw outage" },
      };
    }
    return {
      kind: "json",
      status: 200,
      body: {
        exhausted: false,
        viewer_variant: visibility,
        group: makeGroup(groupIndex, visibility),
      },
    };
  };

  // 1. 已登录且已开启全站 NSFW，勾选本局不含 NSFW 后开局
  await page.goto("/zh/blind-test");
  await waitForSignedIn(page);
  const scopeToggle = page.getByTestId("blind-test-exclude-nsfw-switch");
  await expect(scopeToggle).toBeVisible();
  await expect(scopeToggle).toHaveAttribute("aria-checked", "false");
  await scopeToggle.click();
  await expect(scopeToggle).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(() =>
      mocks.catalogRequests.some((request) => request.excludeNsfw),
    )
    .toBe(true);
  const startButton = page.getByTestId("blind-test-start-btn");
  await expect(startButton).toBeEnabled();
  await startButton.click();

  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await expect
    .poll(
      () =>
        mocks.drawCalls.filter(
          (call) => call.groupIndex === 0 && call.replaceSlot === null,
        ).length,
    )
    .toBeGreaterThanOrEqual(1);
  const initialDraw = mocks.drawCalls.find(
    (call) => call.groupIndex === 0 && call.replaceSlot === null,
  );
  expect(initialDraw?.body.exclude_nsfw_in_session).toBe(true);
  expect(mocks.preferencePatches).toEqual([]);
  await expectNoSourceLeak(page);

  // 2. 槽位 0 连续坏图 → 自动重试 2 次 → replace_slot 单槽替换
  await expect(page.getByTestId("blind-test-card-1")).toHaveAttribute(
    "data-image-status",
    "loaded",
  );
  await expect(page.getByTestId("blind-test-card-2")).toHaveAttribute(
    "data-image-status",
    "loaded",
  );
  await expect(page.getByTestId("blind-test-card-3")).toHaveAttribute(
    "data-image-status",
    "loaded",
  );
  const untouchedBefore = [
    await readCardImageSrc(page, 1),
    await readCardImageSrc(page, 2),
    await readCardImageSrc(page, 3),
  ];
  await expect
    .poll(
      () =>
        mocks.assetRequests.filter(
          (request) => request.pathname === failingPath,
        ).length,
      { timeout: 8_000 },
    )
    .toBeGreaterThanOrEqual(3);
  await expect
    .poll(
      () =>
        mocks.drawCalls.filter((call) => call.replaceSlot !== null).length,
      { timeout: 8_000 },
    )
    .toBe(1);
  const failingRequests = mocks.assetRequests.filter(
    (request) => request.pathname === failingPath,
  );
  expect(failingRequests.slice(0, 3).map((request) => request.retry)).toEqual([
    null,
    1,
    2,
  ]);
  const replaceCall = mocks.drawCalls.find(
    (call) => call.replaceSlot !== null,
  );
  expect(replaceCall?.groupIndex).toBe(0);
  expect(replaceCall?.replaceSlot?.group_index).toBe(0);
  expect(replaceCall?.replaceSlot?.slot_index).toBe(0);
  expect(replaceCall?.replaceSlot?.subject_key).toBe("desc:subject-0");
  expect(replaceCall?.replaceSlot?.keep_style_keys).toEqual([
    BASE_SLOTS[1]!.styleKey,
    BASE_SLOTS[2]!.styleKey,
    BASE_SLOTS[3]!.styleKey,
  ]);
  expect(replaceCall?.replaceSlot?.excluded_image_keys).toContain(
    `${RUN_ALPHA}:${BASE_SLOTS[0]!.yIndex}:0:0:t14-auth-sfw-base-g0-s0`,
  );
  expect(replaceCall?.body.exclude_nsfw_in_session).toBe(true);
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "data-image-status",
    "loaded",
    { timeout: 8_000 },
  );
  await expectCandidateImagesLoaded(page);
  expect(await readCardImageSrc(page, 0)).toContain(
    "/mock-blind-assets/t14-auth-sfw-replacement-candidate-0-0.svg",
  );
  expect(await readCardImageSrc(page, 1)).toBe(untouchedBefore[0]);
  expect(await readCardImageSrc(page, 2)).toBe(untouchedBefore[1]);
  expect(await readCardImageSrc(page, 3)).toBe(untouchedBefore[2]);
  const group1Sources = await readCardSources(page);
  expect(group1Sources.every((source) => source.includes("auth-sfw"))).toBe(
    true,
  );
  expect(
    group1Sources.every((source) => !source.includes("nsfw-g")),
  ).toBe(true);
  await expectNoSourceLeak(page);
  await page.getByTestId("blind-test-card-1").click();
  await page.getByTestId("blind-test-card-3").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );
  await expect(page.getByTestId("blind-test-submit-btn")).toBeEnabled();
  await page.getByTestId("blind-test-submit-btn").click();

  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  const group2Sources = await readCardSources(page);
  expect(group2Sources.every((source) => source.includes("t14-auth-sfw"))).toBe(
    true,
  );
  const group2Draw = mocks.drawCalls.find(
    (call) => call.groupIndex === 1 && call.replaceSlot === null,
  );
  expect(group2Draw?.body.exclude_nsfw_in_session).toBe(true);

  // 3. 断点续玩：退出、刷新后经 resolve 恢复当前组与第 1 组历史
  await page.getByTestId("blind-test-exit-btn").click();
  await expect(page.getByTestId("blind-test-start")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-btn")).toContainText(
    "继续本局",
  );
  await expect(page.getByTestId("blind-test-resume-progress")).toContainText(
    "第 2 组",
  );
  await page.reload();
  await waitForSignedIn(page);
  await expect(page.getByTestId("blind-test-resume-in-progress")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-btn")).toContainText(
    "继续本局",
  );
  await expect(page.getByTestId("blind-test-resume-progress")).toContainText(
    "第 2 组",
  );
  const resolveCountBefore = mocks.resolveCalls.length;
  await page.getByTestId("blind-test-resume-btn").click();
  await expect
    .poll(() => mocks.resolveCalls.length)
    .toBeGreaterThan(resolveCountBefore);
  const resolveCall = mocks.resolveCalls[mocks.resolveCalls.length - 1];
  expect(resolveCall?.body.exclude_nsfw_in_session).toBe(true);
  const resolvedImages = Array.isArray(resolveCall?.body.images)
    ? (resolveCall.body.images as StableIdInput[])
    : [];
  expect(
    resolvedImages.some((image) =>
      image.cache_key.includes("t14-auth-sfw-base-g0-s1"),
    ),
  ).toBe(true);
  expect(
    resolvedImages.some((image) =>
      image.cache_key.includes("t14-auth-sfw-base-g1-s0"),
    ),
  ).toBe(true);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expectNoSourceLeak(page);

  await expect(page.getByTestId("blind-test-rollback-btn")).toBeEnabled();
  await page.getByTestId("blind-test-rollback-btn").click();
  await expect(page.getByTestId("blind-test-rollback-banner")).toBeVisible();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await expectCandidateImagesLoaded(page);
  await expect(page.getByTestId("blind-test-card-1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-card-3")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 2 张",
  );
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await expect(page.getByTestId("blind-test-rollback-banner")).toHaveCount(0);
  await expectCandidateImagesLoaded(page);

  // 4. 提交第 2 组后下一组持续网络失败 → 保留进度、重试仍失败 → 提前结算揭晓
  await page.getByTestId("blind-test-card-0").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await page.getByTestId("blind-test-submit-btn").click();
  const networkError = page.getByTestId("blind-test-network-error");
  await expect(networkError).toBeVisible({ timeout: 10_000 });
  await expect(networkError).toContainText("网络异常，进度已保留");
  await expect(
    page.getByTestId("blind-test-network-progress-note"),
  ).toContainText("已保留已完成 2 组的挑选进度。");
  const retryButton = page.getByTestId("blind-test-network-retry-btn");
  const settleButton = page.getByTestId("blind-test-early-settle-btn");
  await expect(retryButton).toHaveText("重试继续");
  await expect(settleButton).toHaveText("提前结算");
  await expect(page.getByTestId("blind-test-stage")).toHaveCount(0);
  await expectNoSourceLeak(page);

  const outageCallsBefore = mocks.drawCalls.filter(
    (call) => call.groupIndex === 2 && call.replaceSlot === null,
  ).length;
  await retryButton.click();
  await expect
    .poll(
      () =>
        mocks.drawCalls.filter(
          (call) => call.groupIndex === 2 && call.replaceSlot === null,
        ).length,
    )
    .toBeGreaterThan(outageCallsBefore);
  await expect(networkError).toBeVisible();
  await expect(networkError).toContainText("网络异常，进度已保留");
  await settleButton.click();

  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(page.getByTestId("blind-test-summary-viewed")).toHaveText("8");
  await expect(page.getByTestId("blind-test-summary-selected")).toHaveText("3");
  await expect(page.getByTestId("blind-test-summary-repeated")).toHaveText("0");
  await expectNoSourceLeak(page);
  expect(mocks.revealCalls).toHaveLength(0);
  await page.getByTestId("blind-test-summary-reveal-btn").click();

  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-results")).toBeVisible();
  await expect(page.getByTestId("blind-test-session-ended")).toBeVisible();
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(3);
  expect(mocks.revealCalls).toHaveLength(1);
  const revealCombos = mocks.revealCalls[0]!.combos;
  expect(revealCombos.map((combo) => combo.combo_id).sort()).toEqual(
    [
      `${RUN_BETA}::${BASE_SLOTS[1]!.styleKey}`,
      `${RUN_BETA}::${BASE_SLOTS[3]!.styleKey}`,
      `${RUN_ALPHA}::${BASE_SLOTS[0]!.styleKey}`,
    ].sort(),
  );
  const pickedCacheKeys = revealCombos.flatMap((combo) =>
    combo.picked_images.map((image) => image.cache_key),
  );
  expect(pickedCacheKeys).toEqual(
    expect.arrayContaining([
      "t14-auth-sfw-base-g0-s1",
      "t14-auth-sfw-base-g0-s3",
      "t14-auth-sfw-base-g1-s0",
    ]),
  );
  const revealBody = JSON.stringify(mocks.revealCalls[0]!.body);
  expect(revealBody).not.toContain("t14-auth-sfw-base-g0-s0");
  expect(mocks.preferencePatches).toEqual([]);
});
