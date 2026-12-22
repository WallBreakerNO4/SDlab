import { expect, test, type Page } from "@playwright/test";

const RUN_ALPHA = "alpha-anime-xl";
const RUN_BETA = "beta-painter-v2";

const MODEL_NAMES: Record<string, string> = {
  [RUN_ALPHA]: "Alpha Anime XL",
  [RUN_BETA]: "Beta Painter V2",
};

const STYLE_LABELS: Record<string, string> = {
  "col:0": "artist:alpha_one, soft lighting",
  "col:1": "artist:beta_two, ink sketch",
  "col:2": "artist:gamma_three, watercolor",
  "col:3": "artist:delta_four, cinematic",
};

const SLOT_SPECS = [
  { runDir: RUN_ALPHA, styleKey: "col:0", yIndex: 0 },
  { runDir: RUN_BETA, styleKey: "col:1", yIndex: 1 },
  { runDir: RUN_ALPHA, styleKey: "col:2", yIndex: 2 },
  { runDir: RUN_BETA, styleKey: "col:3", yIndex: 3 },
] as const;

const EXHAUSTED_AFTER_GROUP_INDEX = 4;

const TEST_USER = {
  id: "00000000-0000-4000-8000-000000000038",
  aud: "authenticated",
  role: "authenticated",
  email: "t09@sds.lab",
  email_confirmed_at: "2026-01-01T00:00:00.000000Z",
  phone: "",
  confirmed_at: "2026-01-01T00:00:00.000000Z",
  last_sign_in_at: "2026-01-01T00:00:00.000000Z",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {
    email: "t09@sds.lab",
    full_name: "T09 E2E",
    name: "T09 E2E",
  },
  identities: [],
  created_at: "2026-01-01T00:00:00.000000Z",
  updated_at: "2026-01-01T00:00:00.000000Z",
  is_anonymous: false,
};

type BlindViewerVisibility = "public" | "auth_sfw" | "auth_nsfw";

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

interface CatalogRequestRecord {
  excludeNsfw: boolean;
}

interface CatalogResponseRecord {
  viewerVariant: BlindViewerVisibility;
  isAuthenticated: boolean;
  globalShowNsfw: boolean;
  nsfwEnabled: boolean;
}

interface DrawCallRecord {
  groupIndex: number;
  body: Record<string, unknown>;
  visibility: BlindViewerVisibility;
}

interface DrawGroupRecord {
  groupIndex: number;
  visibility: BlindViewerVisibility;
  isPrivateFlags: boolean[];
  displayUrls: string[];
}

interface RevealCallRecord {
  body: Record<string, unknown>;
  visibility: BlindViewerVisibility;
  combos: RankedComboInput[];
}

interface MockControls {
  state: MockAuthState;
  catalogRequests: CatalogRequestRecord[];
  catalogResponses: CatalogResponseRecord[];
  drawCalls: DrawCallRecord[];
  drawGroups: DrawGroupRecord[];
  revealCalls: RevealCallRecord[];
  preferenceGets: number;
  preferencePatches: Array<{ show_nsfw: boolean }>;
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

function makeCandidate(
  groupIndex: number,
  slotIndex: number,
  visibility: BlindViewerVisibility,
) {
  const spec = SLOT_SPECS[slotIndex];
  if (!spec) throw new Error(`unexpected slot ${slotIndex}`);
  const slug = visibilitySlug(visibility);
  const isPrivate = visibility !== "public";
  return {
    slot_index: slotIndex,
    slot_id: `${slug}-g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:subject-${groupIndex}`,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `blind-${slug}-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/${slug}-g${groupIndex}-s${slotIndex}.svg`,
      thumb_url: null,
      width: 600,
      height: 800,
      blurhash: null,
      is_private: isPrivate,
    },
  };
}

function makeGroup(groupIndex: number, visibility: BlindViewerVisibility) {
  return {
    group_index: groupIndex,
    subject_key: `desc:subject-${groupIndex}`,
    candidates: SLOT_SPECS.map((_, slotIndex) =>
      makeCandidate(groupIndex, slotIndex, visibility),
    ),
  };
}

function makeRevealedCombo(combo: RankedComboInput, index: number) {
  const modelName = MODEL_NAMES[combo.run_dir] ?? combo.run_dir;
  const artistLabel = STYLE_LABELS[combo.style_key] ?? combo.style_key;
  const pickedImages = combo.picked_images.map((stableId, pickedIndex) => ({
    stable_id: stableId,
    display_url: `/mock-blind-assets/result-picked-${index}-${pickedIndex}.svg`,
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
    selected_subject_labels: combo.selected_subject_keys.map(() => ({
      zh: "站立",
      en: "Standing",
    })),
    selected_count: combo.selected_count,
    shown_count: combo.shown_count,
    selection_rate: combo.selection_rate,
    picked_images: pickedImages,
    sample_images: [
      {
        stable_id: {
          run_dir: combo.run_dir,
          y_index: combo.y_index,
          x_index: 50 + index,
          batch_index: 0,
          cache_key: `sample-${index}`,
        },
        display_url: `/mock-blind-assets/result-sample-${index}.svg`,
        thumb_url: null,
        width: 600,
        height: 800,
        blurhash: null,
        is_private: false,
      },
    ],
  };
}

function makeSvgBody(pathname: string): string {
  let hash = 0;
  for (const char of pathname) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="hsl(${hash}, 55%, 45%)"/><circle cx="300" cy="400" r="120" fill="rgba(255,255,255,0.25)"/></svg>`;
}

function buildAuthSession() {
  return {
    access_token: "e2e-access-token",
    refresh_token: "e2e-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: 4102444800,
    user: TEST_USER,
  };
}

async function announceSignedIn(page: Page): Promise<void> {
  await page.evaluate((session) => {
    return new Promise<void>((resolve) => {
      const channel = new BroadcastChannel("sb-127-auth-token");
      channel.postMessage({ event: "SIGNED_IN", session });
      window.setTimeout(() => {
        channel.close();
        resolve();
      }, 20);
    });
  }, buildAuthSession());
}

async function announceSignedOut(page: Page): Promise<void> {
  await page.evaluate(() => {
    return new Promise<void>((resolve) => {
      const channel = new BroadcastChannel("sb-127-auth-token");
      channel.postMessage({ event: "SIGNED_OUT", session: null });
      window.setTimeout(() => {
        channel.close();
        resolve();
      }, 20);
    });
  });
}

async function installBlindTestMocks(
  page: Page,
  initial: Partial<MockAuthState> = {},
): Promise<MockControls> {
  const state: MockAuthState = {
    signedIn: initial.signedIn ?? false,
    showNsfw: initial.showNsfw ?? false,
    nsfwEnabled: initial.nsfwEnabled ?? true,
  };
  const controls: MockControls = {
    state,
    catalogRequests: [],
    catalogResponses: [],
    drawCalls: [],
    drawGroups: [],
    revealCalls: [],
    preferenceGets: 0,
    preferencePatches: [],
  };

  await page.route(
    /\/api\/blind-test\/catalog(?:\?.*)?$/,
    async (route) => {
      const url = new URL(route.request().url());
      const raw = url.searchParams.get("excludeNsfw");
      const excludeNsfw =
        raw !== null && (raw.toLowerCase() === "1" || raw.toLowerCase() === "true");
      controls.catalogRequests.push({ excludeNsfw });
      const isAuthenticated = state.signedIn;
      const globalShowNsfw =
        isAuthenticated && state.showNsfw && state.nsfwEnabled;
      const viewerVariant = resolveVisibility(state, excludeNsfw);
      controls.catalogResponses.push({
        viewerVariant,
        isAuthenticated,
        globalShowNsfw,
        nsfwEnabled: state.nsfwEnabled,
      });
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
            show_nsfw: state.signedIn && state.showNsfw && state.nsfwEnabled,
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
    const visibility = resolveVisibility(
      state,
      body.exclude_nsfw_in_session === true,
    );
    controls.drawCalls.push({ groupIndex, body, visibility });

    if (groupIndex >= EXHAUSTED_AFTER_GROUP_INDEX) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          exhausted: true,
          viewer_variant: visibility,
        }),
      });
      return;
    }

    const group = makeGroup(groupIndex, visibility);
    controls.drawGroups.push({
      groupIndex,
      visibility,
      isPrivateFlags: group.candidates.map(
        (candidate) => candidate.image.is_private,
      ),
      displayUrls: group.candidates.map(
        (candidate) => candidate.image.display_url,
      ),
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        exhausted: false,
        viewer_variant: visibility,
        group,
      }),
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
    const items = rawImages.map((raw) => {
      const stableId = raw as StableIdInput;
      const slugMatch = /^blind-(public|auth-sfw|nsfw)-g/.exec(
        stableId.cache_key,
      );
      const originalSlug = slugMatch?.[1] ?? "public";
      const originalVisibility: BlindViewerVisibility =
        originalSlug === "nsfw"
          ? "auth_nsfw"
          : originalSlug === "auth-sfw"
            ? "auth_sfw"
            : "public";
      const visible =
        visibility === "auth_nsfw" ||
        (visibility === "auth_sfw" && originalVisibility !== "auth_nsfw") ||
        (visibility === "public" && originalVisibility === "public");
      if (!visible) {
        return {
          status: "unavailable",
          stable_id: { ...stableId },
          reason: "permission_or_not_found",
        };
      }
      const slotMatch = /-s(\d+)$/.exec(stableId.cache_key);
      const slotIndex = slotMatch ? slotMatch[1] : "0";
      return {
        status: "available",
        stable_id: { ...stableId },
        image: {
          display_url: `/mock-blind-assets/${originalSlug}-g${stableId.x_index}-s${slotIndex}.svg`,
          thumb_url: null,
          width: 600,
          height: 800,
          blurhash: null,
          is_private: originalVisibility !== "public",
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
    controls.revealCalls.push({ body, visibility, combos });
    const results = combos.map((combo, index) =>
      makeRevealedCombo(combo, index),
    );
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ viewer_variant: visibility, results }),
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

  return controls;
}

async function startFromHome(page: Page): Promise<void> {
  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
}

test("游客完整成局：不出现本局内容开关且所有出题保持公开可见", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const controls = await installBlindTestMocks(page);
  await startFromHome(page);

  await expect(page.getByTestId("blind-test-session-scope")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-exclude-nsfw-switch")).toHaveCount(
    0,
  );

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /public-g0-s0/);
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /public-g1-s0/);

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();

  const guestGroupIndexes = controls.drawCalls.map((call) => call.groupIndex);
  expect(guestGroupIndexes.filter((index) => index === 0)).toHaveLength(1);
  expect(guestGroupIndexes.filter((index) => index === 1)).toHaveLength(1);
  expect(
    guestGroupIndexes.every((index) => index >= 0 && index <= 2),
  ).toBe(true);
  expect(
    guestGroupIndexes.filter((index) => index === 2).length,
  ).toBeLessThanOrEqual(1);
  for (const call of controls.drawCalls) {
    expect(call.visibility).toBe("public");
    expect(call.body.exclude_nsfw_in_session).toBe(false);
  }
  expect(
    controls.drawGroups.every(
      (group) =>
        group.visibility === "public" &&
        group.groupIndex <= 2 &&
        group.isPrivateFlags.every((isPrivate) => isPrivate === false),
    ),
  ).toBe(true);
  expect(
    controls.drawGroups.filter((group) => group.groupIndex === 0),
  ).toHaveLength(1);
  expect(
    controls.drawGroups.filter((group) => group.groupIndex === 1),
  ).toHaveLength(1);
  expect(controls.revealCalls).toHaveLength(1);
  expect(controls.revealCalls[0]!.body.exclude_nsfw_in_session).toBe(false);
  expect(controls.revealCalls[0]!.visibility).toBe("public");
  expect(
    controls.revealCalls[0]!.combos.map((combo) => combo.combo_id),
  ).toContain(`${SLOT_SPECS[0].runDir}::${SLOT_SPECS[0].styleKey}`);
  expect(controls.preferenceGets).toBe(0);
  expect(controls.preferencePatches).toHaveLength(0);
});

test("未开启全站 NSFW 的登录用户不显示本局内容开关", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const controls = await installBlindTestMocks(page);
  await startFromHome(page);

  controls.state.signedIn = true;
  controls.state.showNsfw = false;
  await announceSignedIn(page);
  await expect(
    page.getByRole("button", { name: "用户菜单" }),
  ).toBeVisible();
  await expect
    .poll(() => controls.catalogResponses.length)
    .toBeGreaterThanOrEqual(2);
  await expect
    .poll(() => controls.preferenceGets)
    .toBeGreaterThanOrEqual(1);

  const lastCatalog =
    controls.catalogResponses[controls.catalogResponses.length - 1];
  expect(lastCatalog).toBeTruthy();
  expect(lastCatalog!.isAuthenticated).toBe(true);
  expect(lastCatalog!.globalShowNsfw).toBe(false);
  expect(lastCatalog!.nsfwEnabled).toBe(true);
  expect(lastCatalog!.viewerVariant).toBe("auth_sfw");
  await expect(page.getByTestId("blind-test-session-scope")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-exclude-nsfw-switch")).toHaveCount(
    0,
  );
});

test("已开 NSFW 的登录用户使用本局不含 NSFW 开关，单局收窄且不跨局记忆也不改全站偏好", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const controls = await installBlindTestMocks(page, {
    signedIn: true,
    showNsfw: true,
    nsfwEnabled: true,
  });
  await startFromHome(page);

  const scope = page.getByTestId("blind-test-session-scope");
  const toggle = page.getByTestId("blind-test-exclude-nsfw-switch");
  await expect(scope).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(controls.preferenceGets).toBe(0);
  expect(controls.preferencePatches).toHaveLength(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(() =>
      controls.catalogRequests.some((request) => request.excludeNsfw),
    )
    .toBe(true);
  await expect
    .poll(() => controls.catalogResponses.length)
    .toBeGreaterThanOrEqual(2);
  await expect(toggle).toBeVisible();
  expect(controls.catalogResponses[1]).toEqual({
    viewerVariant: "auth_sfw",
    isAuthenticated: true,
    globalShowNsfw: true,
    nsfwEnabled: true,
  });
  expect(controls.preferenceGets).toBe(0);
  expect(controls.preferencePatches).toHaveLength(0);

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /auth-sfw-g0-s0/);
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /auth-sfw-g1-s0/);

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();

  const sessionDrawIndexes = controls.drawCalls.map((call) => call.groupIndex);
  expect(sessionDrawIndexes.filter((index) => index === 0)).toHaveLength(1);
  expect(sessionDrawIndexes.filter((index) => index === 1)).toHaveLength(1);
  expect(
    sessionDrawIndexes.every((index) => index >= 0 && index <= 2),
  ).toBe(true);
  expect(
    sessionDrawIndexes.filter((index) => index === 2).length,
  ).toBeLessThanOrEqual(1);
  for (const call of controls.drawCalls) {
    expect(call.body.exclude_nsfw_in_session).toBe(true);
    expect(call.visibility).toBe("auth_sfw");
  }
  expect(controls.revealCalls).toHaveLength(1);
  expect(controls.revealCalls[0]!.body.exclude_nsfw_in_session).toBe(true);
  expect(controls.revealCalls[0]!.visibility).toBe("auth_sfw");
  expect(controls.preferenceGets).toBe(0);
  expect(controls.preferencePatches).toHaveLength(0);

  await page.getByTestId("blind-test-restart-btn").click();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-exclude-nsfw-switch")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /nsfw-g0-s0/);
  await expect
    .poll(() => {
      const group0Calls = controls.drawCalls.filter(
        (call) => call.groupIndex === 0,
      );
      const latest = group0Calls[group0Calls.length - 1];
      if (!latest) return null;
      return {
        excludeNsfwInSession: latest.body.exclude_nsfw_in_session,
        visibility: latest.visibility,
      };
    })
    .toEqual({
      excludeNsfwInSession: false,
      visibility: "auth_nsfw",
    });
  expect(controls.preferenceGets).toBe(0);
  expect(controls.preferencePatches).toHaveLength(0);
});

test("局中登录：页面不重置、已提交记录保留且后续出题按登录态可见范围抽取", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const controls = await installBlindTestMocks(page);
  await startFromHome(page);

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect
    .poll(() =>
      controls.drawCalls.some(
        (call) => call.groupIndex === 2 && call.visibility === "public",
      ),
    )
    .toBe(true);

  controls.state.signedIn = true;
  controls.state.showNsfw = true;
  await announceSignedIn(page);
  await expect
    .poll(() => controls.catalogRequests.length)
    .toBeGreaterThanOrEqual(2);
  await expect
    .poll(() => controls.preferenceGets)
    .toBeGreaterThanOrEqual(1);

  // 登录事件不会卸载盲测客户端，当前组与已提交历史仍在
  await expect(page.getByTestId("blind-test-stage")).toBeVisible();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /public-g1-s0/);

  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 3 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /nsfw-g2-s0/);
  const group2Calls = controls.drawCalls.filter(
    (call) => call.groupIndex === 2,
  );
  expect(
    group2Calls.some((call) => call.visibility === "public"),
    "登录前公开预加载应已被丢弃",
  ).toBe(true);
  const postLoginDraw = group2Calls[group2Calls.length - 1];
  expect(postLoginDraw).toBeTruthy();
  expect(postLoginDraw!.visibility).toBe("auth_nsfw");
  expect(postLoginDraw!.body.exclude_nsfw_in_session).toBe(false);

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();

  expect(controls.revealCalls).toHaveLength(1);
  const combos = controls.revealCalls[0]!.combos;
  const firstCombo = combos.find(
    (combo) =>
      combo.combo_id ===
      `${SLOT_SPECS[0].runDir}::${SLOT_SPECS[0].styleKey}`,
  );
  expect(firstCombo).toBeTruthy();
  expect(
    firstCombo!.picked_images.map((image) => image.cache_key),
  ).toContain("blind-public-g0-s0");
  expect(controls.revealCalls[0]!.visibility).toBe("auth_nsfw");
});

test("局中登出：丢弃超权未提交组并按公开范围重抽，同时保留第 1 组已提交偏好", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const controls = await installBlindTestMocks(page);
  await startFromHome(page);

  controls.state.signedIn = true;
  controls.state.showNsfw = true;
  await announceSignedIn(page);
  await expect(
    page.getByRole("button", { name: "用户菜单" }),
  ).toBeVisible();
  await expect
    .poll(() => controls.preferenceGets)
    .toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId("blind-test-exclude-nsfw-switch")).toBeVisible();

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /nsfw-g0-s0/);
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /nsfw-g1-s0/);
  expect(
    controls.drawCalls.some(
      (call) => call.groupIndex === 1 && call.visibility === "auth_nsfw",
    ),
  ).toBe(true);

  const drawCountBeforeLogout = controls.drawCalls.length;
  controls.state.signedIn = false;
  controls.state.showNsfw = false;
  await announceSignedOut(page);
  await expect
    .poll(() => controls.drawCalls.length)
    .toBeGreaterThan(drawCountBeforeLogout);
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /public-g1-s0/);
  await expect(page.getByText("第 2 组")).toBeVisible();

  await expect
    .poll(() => {
      const group1Calls = controls.drawCalls.filter(
        (call) => call.groupIndex === 1,
      );
      const latest = group1Calls[group1Calls.length - 1];
      return latest?.visibility ?? null;
    })
    .toBe("public");
  const redrawCalls = controls.drawCalls.filter(
    (call) => call.groupIndex === 1,
  );
  expect(redrawCalls.length).toBeGreaterThanOrEqual(2);
  expect(
    redrawCalls.some((call) => call.visibility === "auth_nsfw"),
  ).toBe(true);
  const redrawCall = redrawCalls[redrawCalls.length - 1];
  expect(redrawCall).toBeTruthy();
  expect(redrawCall!.groupIndex).toBe(1);
  expect(redrawCall!.visibility).toBe("public");
  expect(redrawCall!.body.exclude_nsfw_in_session).toBe(false);
  const redrawGroups = controls.drawGroups.filter(
    (group) => group.groupIndex === 1,
  );
  const redrawGroup = redrawGroups[redrawGroups.length - 1];
  expect(redrawGroup).toBeTruthy();
  expect(redrawGroup!.visibility).toBe("public");
  expect(redrawGroup!.isPrivateFlags.every((isPrivate) => !isPrivate)).toBe(
    true,
  );
  expect(
    redrawGroup!.displayUrls.every((url) => !url.includes("nsfw")),
  ).toBe(true);

  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 3 组")).toBeVisible();
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();

  expect(controls.revealCalls).toHaveLength(1);
  const firstCombo = controls.revealCalls[0]!.combos.find(
    (combo) =>
      combo.combo_id ===
      `${SLOT_SPECS[0].runDir}::${SLOT_SPECS[0].styleKey}`,
  );
  expect(firstCombo).toBeTruthy();
  expect(
    firstCombo!.picked_images.map((image) => image.cache_key),
  ).toContain("blind-nsfw-g0-s0");
});

test("局中关闭全站 NSFW：开始页开关消失，继续同一局时按 SFW 范围重抽并保留历史", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const controls = await installBlindTestMocks(page);
  await startFromHome(page);

  controls.state.signedIn = true;
  controls.state.showNsfw = true;
  await announceSignedIn(page);
  await expect(
    page.getByRole("button", { name: "用户菜单" }),
  ).toBeVisible();
  await expect
    .poll(() => controls.preferenceGets)
    .toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId("blind-test-exclude-nsfw-switch")).toBeVisible();

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByText("第 1 组")).toBeVisible();
  await page.getByTestId("blind-test-card-0").click();
  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /nsfw-g1-s0/);

  await page.getByTestId("blind-test-exit-btn").click();
  await expect(page.getByTestId("blind-test-start")).toBeVisible();
  const resumeButton = page.getByTestId("blind-test-resume-btn");
  await expect(resumeButton).toBeVisible();
  await expect(page.getByTestId("blind-test-exclude-nsfw-switch")).toBeVisible();

  await page.getByRole("button", { name: "用户菜单" }).click();
  const nsfwMenuItem = page.getByRole("menuitemcheckbox", {
    name: "显示 NSFW",
  });
  await expect(nsfwMenuItem).toBeVisible();
  await expect(nsfwMenuItem).toHaveAttribute("aria-checked", "true");
  await nsfwMenuItem.click();
  await expect
    .poll(() => controls.preferencePatches.length)
    .toBeGreaterThanOrEqual(1);
  expect(controls.preferencePatches[0]).toEqual({ show_nsfw: false });
  await expect(page.getByTestId("blind-test-exclude-nsfw-switch")).toHaveCount(
    0,
  );
  await expect(resumeButton).toBeVisible();

  const drawCountBeforeResume = controls.drawCalls.length;
  await resumeButton.click();
  await expect(page.getByText("第 2 组")).toBeVisible();
  await expect
    .poll(() => controls.drawCalls.length)
    .toBeGreaterThan(drawCountBeforeResume);
  await expect(
    page.getByTestId("blind-test-card-0").locator("img"),
  ).toHaveAttribute("src", /auth-sfw-g1-s0/);
  const allCardSources = await page
    .locator('main img[alt^="候选图片"]')
    .evaluateAll((images) =>
      images.map((image) => image.getAttribute("src") ?? ""),
    );
  expect(allCardSources.every((src) => !src.includes("nsfw"))).toBe(true);

  const resumedGroup1Calls = controls.drawCalls.filter(
    (call) => call.groupIndex === 1,
  );
  expect(
    resumedGroup1Calls.some((call) => call.visibility === "auth_nsfw"),
  ).toBe(true);
  const resumedDraw = resumedGroup1Calls[resumedGroup1Calls.length - 1];
  expect(resumedDraw).toBeTruthy();
  expect(resumedDraw!.groupIndex).toBe(1);
  expect(resumedDraw!.visibility).toBe("auth_sfw");
  expect(resumedDraw!.body.exclude_nsfw_in_session).toBe(false);

  await page.getByTestId("blind-test-submit-btn").click();
  await expect(page.getByText("第 3 组")).toBeVisible();
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(
    page.getByRole("heading", { name: "本局盲测结果" }),
  ).toBeVisible();

  expect(controls.revealCalls).toHaveLength(1);
  const firstCombo = controls.revealCalls[0]!.combos.find(
    (combo) =>
      combo.combo_id ===
      `${SLOT_SPECS[0].runDir}::${SLOT_SPECS[0].styleKey}`,
  );
  expect(firstCombo).toBeTruthy();
  expect(
    firstCombo!.picked_images.map((image) => image.cache_key),
  ).toContain("blind-nsfw-g0-s0");
});
