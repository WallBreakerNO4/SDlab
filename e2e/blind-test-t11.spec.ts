import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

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

const FORBIDDEN_SOURCE_STRINGS = [
  "Alpha Anime XL",
  "Beta Painter V2",
  "alpha_one",
  "beta_two",
  "gamma_three",
  "delta_four",
  RUN_ALPHA,
  RUN_BETA,
];

const GUEST_IN_PROGRESS_KEY = "sdlab:blind-test:v1:guest:in-progress";
const GUEST_LAST_REVEALED_KEY = "sdlab:blind-test:v1:guest:last-revealed";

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

interface DrawCall {
  groupIndex: number;
  body: Record<string, unknown>;
}

interface ResolveCall {
  body: Record<string, unknown>;
  images: StableIdInput[];
}

interface RevealCall {
  body: Record<string, unknown>;
  combos: RankedComboInput[];
}

interface MockControls {
  drawCalls: DrawCall[];
  resolveCalls: ResolveCall[];
  revealCalls: RevealCall[];
  unavailablePickedOnRevealCall: number | null;
  failResolve: boolean;
}

function makeCandidate(groupIndex: number, slotIndex: number) {
  const spec = SLOT_SPECS[slotIndex];
  if (!spec) throw new Error(`unexpected slot ${slotIndex}`);
  return {
    slot_index: slotIndex,
    slot_id: `t11-g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:subject-${groupIndex}`,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `t11-blind-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/t11-candidate-${groupIndex}-${slotIndex}.svg`,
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
    subject_key: `desc:subject-${groupIndex}`,
    candidates: SLOT_SPECS.map((_, slotIndex) =>
      makeCandidate(groupIndex, slotIndex),
    ),
  };
}

function pickStableId(value: StableIdInput): StableIdInput {
  return {
    run_dir: value.run_dir,
    y_index: value.y_index,
    x_index: value.x_index,
    batch_index: value.batch_index,
    cache_key: value.cache_key,
  };
}

function resolveItems(images: StableIdInput[]) {
  return images.map((raw) => {
    const stableId = pickStableId(raw);
    const slotMatch = /-s(\d+)$/.exec(stableId.cache_key);
    const slotIndex = slotMatch ? slotMatch[1] : "0";
    return {
      status: "available",
      stable_id: stableId,
      image: {
        display_url: `/mock-blind-assets/t11-candidate-${stableId.x_index}-${slotIndex}.svg`,
        thumb_url: null,
        width: 600,
        height: 800,
        blurhash: null,
        is_private: false,
      },
    };
  });
}

function makeRevealedCombo(
  combo: RankedComboInput,
  index: number,
  options?: { unavailablePicked?: boolean },
) {
  const modelName = MODEL_NAMES[combo.run_dir] ?? combo.run_dir;
  const artistLabel = STYLE_LABELS[combo.style_key] ?? combo.style_key;
  const pickedImages = combo.picked_images.map((stableId, pickedIndex) => {
    if (options?.unavailablePicked && pickedIndex === 0) {
      return {
        stable_id: stableId,
        display_url: null,
        thumb_url: null,
        width: null,
        height: null,
        blurhash: null,
        is_private: false,
        unavailable: true,
        unavailable_reason: "permission_or_not_found",
      };
    }
    return {
      stable_id: stableId,
      display_url: `/mock-blind-assets/t11-result-picked-${index}-${pickedIndex}.svg`,
      thumb_url: null,
      width: 600,
      height: 800,
      blurhash: null,
      is_private: false,
    };
  });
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
          cache_key: `t11-sample-${index}`,
        },
        display_url: `/mock-blind-assets/t11-result-sample-${index}.svg`,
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

async function installBlindTestMocks(page: Page): Promise<MockControls> {
  const controls: MockControls = {
    drawCalls: [],
    resolveCalls: [],
    revealCalls: [],
    unavailablePickedOnRevealCall: null,
    failResolve: false,
  };

  await page.route("**/api/blind-test/**", async (route) => {
    const { pathname } = new URL(route.request().url());

    if (pathname === "/api/blind-test/catalog") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          viewer_variant: "public",
          is_authenticated: false,
          global_show_nsfw: false,
          nsfw_enabled: true,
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
      return;
    }

    if (pathname === "/api/blind-test/draw") {
      const body = (route.request().postDataJSON() ?? {}) as Record<
        string,
        unknown
      >;
      const groupIndex =
        typeof body.group_index === "number" ? body.group_index : 0;
      controls.drawCalls.push({ groupIndex, body });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          exhausted: false,
          viewer_variant: "public",
          group: makeGroup(groupIndex),
        }),
      });
      return;
    }

    if (pathname === "/api/blind-test/resolve") {
      const body = (route.request().postDataJSON() ?? {}) as Record<
        string,
        unknown
      >;
      const images = Array.isArray(body.images)
        ? (body.images as StableIdInput[])
        : [];
      controls.resolveCalls.push({ body, images });
      if (controls.failResolve) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "resolve_failed" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          viewer_variant: "public",
          items: resolveItems(images),
        }),
      });
      return;
    }

    if (pathname === "/api/blind-test/reveal") {
      const body = (route.request().postDataJSON() ?? {}) as Record<
        string,
        unknown
      >;
      const combos = Array.isArray(body.combos)
        ? (body.combos as RankedComboInput[])
        : [];
      const callIndex = controls.revealCalls.length;
      controls.revealCalls.push({ body, combos });
      const unavailablePicked =
        controls.unavailablePickedOnRevealCall === callIndex;
      const results = combos.map((combo, index) =>
        makeRevealedCombo(combo, index, {
          unavailablePicked: unavailablePicked && index === 0,
        }),
      );
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ viewer_variant: "public", results }),
      });
      return;
    }

    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: "not_mocked" }),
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

async function collectPerceivableSurface(page: Page): Promise<string> {
  const mainText = await page
    .locator("main")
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
    .locator("main *")
    .evaluateAll((elements) =>
      elements.flatMap((element) =>
        Array.from(element.attributes)
          .filter((attribute) => attribute.name.startsWith("data-"))
          .map((attribute) => attribute.value),
      ),
    );

  return [
    mainText,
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

async function submitGroup(page: Page, slots: number[]) {
  for (const slot of slots) {
    await page.getByTestId(`blind-test-card-${slot}`).click();
  }
  await page.getByTestId("blind-test-submit-btn").click();
}

async function readBlindStorageEntries(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const entries: Record<string, string> = {};
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith("sdlab:blind-test:v1")) {
        entries[key] = localStorage.getItem(key) ?? "";
      }
    }
    return entries;
  });
}

function buildAuthSession(userId: string) {
  return {
    access_token: `e2e-access-${userId}`,
    refresh_token: `e2e-refresh-${userId}`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: 4102444800,
    user: {
      id: userId,
      aud: "authenticated",
      role: "authenticated",
      email: `${userId}@sds.lab`,
      email_confirmed_at: "2026-01-01T00:00:00.000000Z",
      phone: "",
      confirmed_at: "2026-01-01T00:00:00.000000Z",
      last_sign_in_at: "2026-01-01T00:00:00.000000Z",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { email: `${userId}@sds.lab` },
      identities: [],
      created_at: "2026-01-01T00:00:00.000000Z",
      updated_at: "2026-01-01T00:00:00.000000Z",
      is_anonymous: false,
    },
  };
}

async function announceAuthEvent(
  page: Page,
  event: "SIGNED_IN" | "SIGNED_OUT",
  session: Record<string, unknown> | null,
): Promise<void> {
  await page.evaluate(
    ({ eventName, sessionValue }) => {
      const channel = new BroadcastChannel("sb-127-auth-token");
      channel.postMessage({ event: eventName, session: sessionValue });
      channel.close();
    },
    { eventName: event, sessionValue: session },
  );
}

test("游客玩 2 组后退出、刷新并断点续玩，本地存档不含私有凭证", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-local-only-note")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toHaveCount(
    0,
  );

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();

  await submitGroup(page, [0]);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();

  await submitGroup(page, [1]);
  await expect(page.getByRole("heading", { name: "第 3 组" })).toBeVisible();

  await page.getByTestId("blind-test-card-0").click();
  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await expectNoSourceLeak(page);

  const storageEntries = await readBlindStorageEntries(page);
  expect(storageEntries[GUEST_IN_PROGRESS_KEY]).toBeTruthy();
  const serializedStorage = Object.values(storageEntries).join("\n");
  for (const forbidden of [
    "grant",
    "proof",
    "/api/private-object",
    "display_url",
    "thumb_url",
  ]) {
    expect(serializedStorage).not.toContain(forbidden);
  }
  const persisted = JSON.parse(storageEntries[GUEST_IN_PROGRESS_KEY]!) as {
    session: { submissions: unknown[] };
    current_group: { group_index: number } | null;
    selected_slots: number[];
  };
  expect(persisted.session.submissions).toHaveLength(2);
  expect(persisted.current_group?.group_index).toBe(2);
  expect(persisted.selected_slots).toEqual([0]);

  await page.getByTestId("blind-test-exit-btn").click();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toContainText(
    "已完成 2 组",
  );
  await expect(page.getByTestId("blind-test-local-only-note")).toBeVisible();
  await expectNoSourceLeak(page);

  await page.reload();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toContainText(
    "已完成 2 组",
  );
  await expect(page.getByTestId("blind-test-local-only-note")).toBeVisible();
  await expectNoSourceLeak(page);

  const resolveCallsBefore = controls.resolveCalls.length;
  await page.getByTestId("blind-test-resume-btn").click();
  await expect(page.getByRole("heading", { name: "第 3 组" })).toBeVisible();

  expect(controls.resolveCalls.length).toBeGreaterThan(resolveCallsBefore);
  const resolveCall = controls.resolveCalls[controls.resolveCalls.length - 1]!;
  expect(Object.keys(resolveCall.body).sort()).toEqual([
    "exclude_nsfw_in_session",
    "images",
  ]);
  expect(resolveCall.images.length).toBeGreaterThan(0);
  for (const image of resolveCall.images) {
    expect(Object.keys(image).sort()).toEqual([
      "batch_index",
      "cache_key",
      "run_dir",
      "x_index",
      "y_index",
    ]);
  }

  await expect(page.getByTestId("blind-test-selected-count")).toHaveText(
    "已选 1 张",
  );
  await expect(page.getByTestId("blind-test-card-0")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("blind-test-resume-notice")).toHaveCount(0);
  await expectNoSourceLeak(page);
});

test("最近揭晓刷新后可恢复查看，并会被下一次正式揭晓取代", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await submitGroup(page, [0]);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await submitGroup(page, [1]);
  await expect(page.getByRole("heading", { name: "第 3 组" })).toBeVisible();

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(page.getByRole("heading", { name: "本局盲测结果" })).toBeVisible();
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(2);
  expect(controls.revealCalls).toHaveLength(1);

  const storageAfterFirstReveal = await readBlindStorageEntries(page);
  expect(storageAfterFirstReveal[GUEST_IN_PROGRESS_KEY]).toBeUndefined();
  expect(storageAfterFirstReveal[GUEST_LAST_REVEALED_KEY]).toBeTruthy();

  await page.reload();
  await expect(page.getByTestId("blind-test-resume-revealed")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("blind-test-resume-revealed")).toContainText(
    "共完成 2 组",
  );
  await expectNoSourceLeak(page);

  await page.getByTestId("blind-test-view-last-revealed-btn").click();
  await expect(page.getByRole("heading", { name: "本局盲测结果" })).toBeVisible();
  expect(controls.revealCalls).toHaveLength(2);
  const firstRestoreCombos = controls.revealCalls[1]!.combos
    .map((combo) => combo.combo_id)
    .sort();
  expect(firstRestoreCombos).toEqual([
    "alpha-anime-xl::col:0",
    "beta-painter-v2::col:1",
  ]);
  expect(controls.revealCalls[1]!.body.exclude_nsfw_in_session).toBe(false);
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(2);
  await expect(page.getByTestId("blind-test-result-card").nth(0)).toContainText(
    "artist:alpha_one",
  );

  await page.getByTestId("blind-test-restart-btn").click();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-revealed")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toHaveCount(
    0,
  );

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await submitGroup(page, [2]);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await submitGroup(page, [3]);
  await expect(page.getByRole("heading", { name: "第 3 组" })).toBeVisible();

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(page.getByRole("heading", { name: "本局盲测结果" })).toBeVisible();
  expect(controls.revealCalls).toHaveLength(3);

  const storageAfterSecondReveal = await readBlindStorageEntries(page);
  expect(storageAfterSecondReveal[GUEST_IN_PROGRESS_KEY]).toBeUndefined();
  const persistedRevealed = JSON.parse(
    storageAfterSecondReveal[GUEST_LAST_REVEALED_KEY]!,
  ) as { combos: Array<{ combo_id: string }> };
  expect(
    persistedRevealed.combos.map((combo) => combo.combo_id).sort(),
  ).toEqual(["alpha-anime-xl::col:2", "beta-painter-v2::col:3"]);

  await page.reload();
  await expect(page.getByTestId("blind-test-resume-revealed")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toHaveCount(
    0,
  );
  await page.getByTestId("blind-test-view-last-revealed-btn").click();
  await expect(page.getByRole("heading", { name: "本局盲测结果" })).toBeVisible();
  expect(controls.revealCalls).toHaveLength(4);
  const secondRestoreCombos = controls.revealCalls[3]!.combos
    .map((combo) => combo.combo_id)
    .sort();
  expect(secondRestoreCombos).toEqual([
    "alpha-anime-xl::col:2",
    "beta-painter-v2::col:3",
  ]);

  const cards = page.getByTestId("blind-test-result-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText("artist:gamma_three");
  await expect(cards.nth(1)).toContainText("artist:delta_four");
  await expect(page.getByTestId("blind-test-results")).not.toContainText(
    "artist:alpha_one",
  );
  await expect(page.getByTestId("blind-test-results")).not.toContainText(
    "artist:beta_two",
  );
});

test("恢复最近揭晓时失效亲选图展示不可用原因且不拿样图冒充", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const controls = await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await submitGroup(page, [0]);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(page.getByRole("heading", { name: "本局盲测结果" })).toBeVisible();
  expect(controls.revealCalls).toHaveLength(1);

  await page.getByTestId("blind-test-restart-btn").click();
  await expect(page.getByTestId("blind-test-resume-revealed")).toBeVisible();

  controls.unavailablePickedOnRevealCall = controls.revealCalls.length;
  await page.reload();
  await expect(page.getByTestId("blind-test-resume-revealed")).toBeVisible();
  await page.getByTestId("blind-test-view-last-revealed-btn").click();
  await expect(page.getByRole("heading", { name: "本局盲测结果" })).toBeVisible();
  expect(controls.revealCalls).toHaveLength(2);

  const cards = page.getByTestId("blind-test-result-card");
  await expect(cards).toHaveCount(1);
  await expect(cards.nth(0).locator("figure")).toHaveCount(2);

  const pickedFigure = cards.nth(0).locator("figure").nth(0);
  await expect(
    pickedFigure.getByTestId("blind-test-result-image-unavailable"),
  ).toHaveText("该图片当前不可用");
  await expect(
    pickedFigure.getByTestId("blind-test-picked-image-unavailable-reason"),
  ).toBeVisible();
  await expect(
    pickedFigure.getByTestId("blind-test-picked-image-unavailable-reason"),
  ).toContainText("不会用其他样图替代");
  await expect(pickedFigure.getByText("亲选", { exact: true })).toBeVisible();
  await expect(pickedFigure.locator("img")).toHaveCount(0);

  const sampleFigure = cards.nth(0).locator("figure").nth(1);
  await expect(sampleFigure.getByText("样图", { exact: true })).toBeVisible();
  await expect(sampleFigure.locator("img")).toHaveCount(1);
  await expect(
    sampleFigure.getByTestId("blind-test-result-image-unavailable"),
  ).toHaveCount(0);
});

test("游客与登录账号的本地存档严格隔离，切换身份互不可见", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();

  // 游客玩 1 组并退出
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await submitGroup(page, [0]);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await page.getByTestId("blind-test-exit-btn").click();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toContainText(
    "已完成 1 组",
  );

  const guestEntries = await readBlindStorageEntries(page);
  const guestRaw = guestEntries[GUEST_IN_PROGRESS_KEY];
  expect(guestRaw).toBeTruthy();

  // 登录为 user-a：看不到游客存档
  await announceAuthEvent(
    page,
    "SIGNED_IN",
    buildAuthSession("e2e-blind-user-a"),
  );
  await expect(page.getByTestId("blind-test-resume-in-progress")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("blind-test-local-only-note")).toBeVisible();

  const storageAtUserA = await readBlindStorageEntries(page);
  expect(storageAtUserA[GUEST_IN_PROGRESS_KEY]).toBe(guestRaw);
  expect(
    Object.keys(storageAtUserA).filter((key) => key.includes(":user:")),
  ).toHaveLength(0);

  // user-a 玩 2 组并退出
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await submitGroup(page, [0]);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await submitGroup(page, [1]);
  await expect(page.getByRole("heading", { name: "第 3 组" })).toBeVisible();
  await page.getByTestId("blind-test-exit-btn").click();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toContainText(
    "已完成 2 组",
  );

  const userAKey =
    "sdlab:blind-test:v1:user:e2e-blind-user-a:in-progress";
  const storageAfterUserA = await readBlindStorageEntries(page);
  expect(storageAfterUserA[userAKey]).toBeTruthy();
  expect(storageAfterUserA[GUEST_IN_PROGRESS_KEY]).toBe(guestRaw);

  // 切换登录为 user-b：看不到游客与 user-a 的存档
  await announceAuthEvent(
    page,
    "SIGNED_IN",
    buildAuthSession("e2e-blind-user-b"),
  );
  await expect(page.getByTestId("blind-test-resume-in-progress")).toHaveCount(
    0,
  );
  const storageAtUserB = await readBlindStorageEntries(page);
  expect(storageAtUserB[GUEST_IN_PROGRESS_KEY]).toBe(guestRaw);
  expect(storageAtUserB[userAKey]).toBeTruthy();

  // 退出登录切回游客：恢复看到游客原本的 1 组存档
  await announceAuthEvent(page, "SIGNED_OUT", null);
  await expect(page.getByTestId("blind-test-resume-in-progress")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toContainText(
    "已完成 1 组",
  );
  const storageBackToGuest = await readBlindStorageEntries(page);
  expect(storageBackToGuest[GUEST_IN_PROGRESS_KEY]).toBe(guestRaw);
  expect(storageBackToGuest[userAKey]).toBeTruthy();
});

test("主动删除进行中进度与最近揭晓记录后入口立即消失且刷新不恢复", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();

  // 先正式揭晓一局，产生最近揭晓记录
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await submitGroup(page, [0]);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(page.getByRole("heading", { name: "本局盲测结果" })).toBeVisible();
  await page.getByTestId("blind-test-restart-btn").click();
  await expect(page.getByTestId("blind-test-resume-revealed")).toBeVisible();

  // 再新开一局玩 1 组退出，保留上次最近揭晓，同时存在进行中局与最近揭晓
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await submitGroup(page, [0]);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await page.getByTestId("blind-test-exit-btn").click();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-revealed")).toBeVisible();

  const beforeDelete = await readBlindStorageEntries(page);
  expect(beforeDelete[GUEST_IN_PROGRESS_KEY]).toBeTruthy();
  expect(beforeDelete[GUEST_LAST_REVEALED_KEY]).toBeTruthy();

  await page.getByTestId("blind-test-delete-progress-btn").click();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("blind-test-resume-revealed")).toBeVisible();
  const afterDeleteProgress = await readBlindStorageEntries(page);
  expect(afterDeleteProgress[GUEST_IN_PROGRESS_KEY]).toBeUndefined();
  expect(afterDeleteProgress[GUEST_LAST_REVEALED_KEY]).toBeTruthy();

  await page.getByTestId("blind-test-delete-revealed-btn").click();
  await expect(page.getByTestId("blind-test-resume-revealed")).toHaveCount(0);
  const afterDeleteRevealed = await readBlindStorageEntries(page);
  expect(afterDeleteRevealed[GUEST_LAST_REVEALED_KEY]).toBeUndefined();
  await expect(page.getByTestId("blind-test-local-only-note")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(page.getByTestId("blind-test-resume-in-progress")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("blind-test-resume-revealed")).toHaveCount(0);
  await expect(page.getByTestId("blind-test-local-only-note")).toBeVisible();
  const afterReload = await readBlindStorageEntries(page);
  expect(afterReload[GUEST_IN_PROGRESS_KEY]).toBeUndefined();
  expect(afterReload[GUEST_LAST_REVEALED_KEY]).toBeUndefined();
});

test("禁用 localStorage 时提示无法保存进度，但可完整完成一次性盲测且无页面报错", async ({
  page,
}) => {
  test.setTimeout(60_000);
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
  await installBlindTestMocks(page);

  await page.goto("/zh/blind-test");
  await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-storage-unavailable-notice"),
  ).toBeVisible();
  await expect(
    page.getByTestId("blind-test-storage-unavailable-notice"),
  ).toContainText("无法保存本地进度");
  await expect(page.getByTestId("blind-test-resume-in-progress")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("blind-test-resume-revealed")).toHaveCount(0);

  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByRole("heading", { name: "第 1 组" })).toBeVisible();
  await expect(
    page.getByTestId("blind-test-storage-unavailable-notice"),
  ).toBeVisible();

  await submitGroup(page, [0]);
  await expect(page.getByRole("heading", { name: "第 2 组" })).toBeVisible();
  await expect(
    page.getByTestId("blind-test-storage-unavailable-notice"),
  ).toBeVisible();

  await page.getByTestId("blind-test-reveal-btn").click();
  await expect(page.getByTestId("blind-test-summary")).toBeVisible();
  await expect(
    page.getByTestId("blind-test-storage-unavailable-notice"),
  ).toBeVisible();

  await page.getByTestId("blind-test-summary-reveal-btn").click();
  await expect(page.getByRole("heading", { name: "本局盲测结果" })).toBeVisible();
  await expect(
    page.getByTestId("blind-test-storage-unavailable-notice"),
  ).toBeVisible();
  await expect(page.getByTestId("blind-test-result-card")).toHaveCount(1);
  await expect(page.getByTestId("blind-test-result-card")).toContainText(
    "Alpha Anime XL",
  );

  await expect(page.getByTestId("blind-test-restart-btn")).toBeVisible();
  expect(pageErrors).toEqual([]);
});
