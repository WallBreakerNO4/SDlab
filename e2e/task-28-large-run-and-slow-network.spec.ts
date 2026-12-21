import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";

import {
  installModelViewMock,
  MOCK_MODEL_VIEW_BLURHASH,
  MOCK_MODEL_VIEW_RELEASE_ID,
  MOCK_MODEL_VIEW_RUN_DIR,
} from "./model-view-test-helpers";

const VIEW_PREF_STORAGE_KEY = "sd-style-lab:model-detail-view:v1";
const ANCHOR_STORAGE_KEY = `sd-style-lab:model-grid-anchor:${MOCK_MODEL_VIEW_RUN_DIR}`;

const FOUR_SCENES = [
  { type: "normal", description: { zh: "暖阳街景", en: "Warm Street" } },
  { type: "normal", description: { zh: "霓虹夜巷", en: "Neon Alley" } },
  { type: "normal", description: { zh: "晨雾森林", en: "Misty Forest" } },
  { type: "normal", description: { zh: "雪原极光", en: "Snow Aurora" } },
];

const THREE_SCENES = FOUR_SCENES.slice(0, 3);

const SCENE_FILLS = ["#7c8799", "#c2573f", "#3f8f6b", "#5b5fc7"];

const MOBILE_VIEWPORT = { width: 390, height: 844 };
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };

const EIGHT_VIEWPORTS = [
  { name: "320x568", width: 320, height: 568, mode: "gallery" },
  { name: "360x800", width: 360, height: 800, mode: "gallery" },
  { name: "390x844", width: 390, height: 844, mode: "gallery" },
  { name: "430x932", width: 430, height: 932, mode: "gallery" },
  { name: "844x390", width: 844, height: 390, mode: "matrix" },
  { name: "768x1024", width: 768, height: 1024, mode: "matrix" },
  { name: "1024x768", width: 1024, height: 768, mode: "matrix" },
  { name: "1440x900", width: 1440, height: 900, mode: "matrix" },
] as const;

function buildSceneSvg({
  xIndex,
  yIndex,
  variant,
}: {
  xIndex: number;
  yIndex: number;
  variant: "thumb" | "display";
}) {
  const fill = SCENE_FILLS[xIndex % SCENE_FILLS.length] ?? "#7c8799";
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"',
    ' viewBox="0 0 320 480">',
    `<rect width="320" height="480" fill="${fill}"/>`,
    `<text x="20" y="64" font-size="28" fill="#ffffff">${variant}-${xIndex}-${yIndex}</text>`,
    "</svg>",
  ].join("");
}

type RowRequestLog = { yIndex: number; attempt: number };
type ThumbRequestLog = {
  xIndex: number;
  yIndex: number;
  url: string;
  attempt: number;
};

type Deferred = { promise: Promise<void>; resolve: () => void };

function createDeferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

type PrivateMediaLog = {
  xIndex: number;
  yIndex: number;
  variant: "thumb" | "display";
  attempt: number;
  key: string;
  grant: string | null;
  proof: string | null;
};

type PrivateMediaRouteParams = PrivateMediaLog & { route: Route };

const TASK28_PRIVATE_MEDIA_PROOF = "task28-private-proof";
const TASK28_PRIVATE_GRANT = "task28-private-grant";
const TASK28_PRIVATE_CACHE_NAME =
  "sd-style-lab:private-images:v1:e2e-task28-mock-user";

function buildPrivateTask28RowPayload(yIndex: number, xCount: number) {
  return {
    run_dir: MOCK_MODEL_VIEW_RUN_DIR,
    y_index: yIndex,
    cells: Array.from({ length: xCount }, (_, xIndex) => ({
      x_index: xIndex,
      y_index: yIndex,
      items: [
        {
          batch_index: 0,
          category: "normal",
          width: 512,
          height: 768,
          blurhash: MOCK_MODEL_VIEW_BLURHASH,
          meta: {
            seed: String(30_000 + yIndex),
            prompt_id: null,
            prompt_hash: `task28-private-${xIndex}-${yIndex}`,
            positive_prompt: `task28 private prompt ${xIndex}-${yIndex}`,
            y_value: `第 ${yIndex} 行`,
          },
          thumb: {
            webp: {
              bucket: "private",
              cache_key: `task28-private-thumb-${xIndex}-${yIndex}`,
              key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/thumb_webp.webp`,
            },
          },
          display: {
            webp: {
              bucket: "private",
              cache_key: `task28-private-display-${xIndex}-${yIndex}`,
              key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/display_webp.webp`,
            },
          },
          private_key_proof: TASK28_PRIVATE_MEDIA_PROOF,
        },
      ],
    })),
  };
}

function getTask28MockSupabaseProjectRef() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return "127";
  return new URL(supabaseUrl).hostname.split(".")[0] || "127";
}

function buildTask28MockAuthState() {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const user = {
    id: "e2e-task28-mock-user",
    aud: "authenticated",
    role: "authenticated",
    email: "task28-mock@example.com",
    email_confirmed_at: new Date(nowSeconds * 1000).toISOString(),
    phone: "",
    confirmed_at: new Date(nowSeconds * 1000).toISOString(),
    last_sign_in_at: new Date(nowSeconds * 1000).toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "Task28 Mock" },
    identities: [],
    created_at: new Date(nowSeconds * 1000).toISOString(),
    updated_at: new Date(nowSeconds * 1000).toISOString(),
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
  const storageKey = `sb-${getTask28MockSupabaseProjectRef()}-auth-token`;
  return { user, session, storageKey };
}

async function installTask28MockAuthCookie(page: Page) {
  const { session, storageKey } = buildTask28MockAuthState();
  const encoded = `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`;
  await page.context().addCookies([
    {
      name: storageKey,
      value: encoded,
      domain: "localhost",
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
    const { user } = buildTask28MockAuthState();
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

async function broadcastTask28MockAuthSession(page: Page) {
  const { session, storageKey } = buildTask28MockAuthState();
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

async function ensureTask28MockAuthUser(page: Page) {
  await expect
    .poll(
      async () => {
        await broadcastTask28MockAuthSession(page);
        return page
          .getByRole("banner")
          .getByRole("button", { name: /用户菜单|User menu/ })
          .count();
      },
      { timeout: 8_000, intervals: [200, 400] },
    )
    .toBeGreaterThan(0);
}

async function fulfillPrivateMediaSafely(
  route: Route,
  response: Parameters<Route["fulfill"]>[0],
) {
  try {
    await route.fulfill(response);
  } catch {
    // 消费者取消订阅后会 abort 在途请求，迟到响应无需再写回。
  }
}

async function installTask28PrivateMediaRoutes(
  page: Page,
  options: {
    xCount: number;
    rowRequests?: RowRequestLog[];
    mediaRequests?: PrivateMediaLog[];
    onMediaRoute?: (params: PrivateMediaRouteParams) => Promise<void> | void;
  },
) {
  await page.route(
    new RegExp(`/api/comfyui/run/${MOCK_MODEL_VIEW_RUN_DIR}/access(?:\\?|$)`),
    async (route) => {
      await route.fulfill({
        json: {
          run_dir: MOCK_MODEL_VIEW_RUN_DIR,
          release_id: MOCK_MODEL_VIEW_RELEASE_ID,
          viewer_variant: "auth_sfw",
          grant: TASK28_PRIVATE_GRANT,
          expires_at: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
        },
      });
    },
  );

  const rowAttempts = new Map<number, number>();
  const mediaAttempts = new Map<string, number>();
  await page.route(/\/api\/private-object\?/, async (route) => {
    const url = new URL(route.request().url());
    const key = url.searchParams.get("key") ?? "";
    const grant = url.searchParams.get("grant");
    const proof = url.searchParams.get("proof");
    if (key.endsWith(".json")) {
      const rowMatch = key.match(
        /\/rows\/(?:auth_sfw|auth_nsfw|public)\/(\d+)\.json$/,
      );
      if (!rowMatch) {
        await route.fulfill({ status: 404, json: { error: "not found" } });
        return;
      }
      const yIndex = Number(rowMatch[1]);
      const resolvedYIndex = Number.isFinite(yIndex) ? yIndex : 0;
      const attempt = (rowAttempts.get(resolvedYIndex) ?? 0) + 1;
      rowAttempts.set(resolvedYIndex, attempt);
      options.rowRequests?.push({ yIndex: resolvedYIndex, attempt });
      await route.fulfill({
        json: buildPrivateTask28RowPayload(resolvedYIndex, options.xCount),
      });
      return;
    }

    const mediaMatch = key.match(
      /\/media\/(\d+)-(\d+)\/(thumb|display)_webp\.webp$/,
    );
    if (!mediaMatch) {
      await route.fulfill({ status: 404, json: { error: "not found" } });
      return;
    }
    const xIndex = Number(mediaMatch[1]);
    const yIndex = Number(mediaMatch[2]);
    const variant = mediaMatch[3] as "thumb" | "display";
    const attemptKey = `${variant}:${xIndex}:${yIndex}`;
    const attempt = (mediaAttempts.get(attemptKey) ?? 0) + 1;
    mediaAttempts.set(attemptKey, attempt);
    const log: PrivateMediaLog = {
      xIndex,
      yIndex,
      variant,
      attempt,
      key,
      grant,
      proof,
    };
    options.mediaRequests?.push(log);
    if (options.onMediaRoute) {
      await options.onMediaRoute({ ...log, route });
      return;
    }
    await fulfillPrivateMediaSafely(route, {
      status: 200,
      contentType: "image/svg+xml",
      body: buildSceneSvg({ xIndex, yIndex, variant }),
    });
  });
}

async function waitForPrivateRowImageLoaded(page: Page, rowIndex: number) {
  const image = rowLocator(page, rowIndex)
    .locator('img[data-testid="run-grid-image"]')
    .first();
  await expect(
    image,
    `行 ${rowIndex} 私有图片应出现`,
  ).toBeVisible({ timeout: 10_000 });
  await expect(image).toHaveAttribute("src", /^blob:/);
  await expect(image).toHaveClass(/opacity-100/, { timeout: 10_000 });
  return image;
}

function runGrid(page: Page) {
  return page.getByTestId("run-grid");
}

function scrollEl(page: Page) {
  return page.getByTestId("run-grid-scroll");
}

function rowLocator(page: Page, yIndex: number) {
  return page.locator(
    `[data-testid="run-grid-row"][data-row-index="${yIndex}"]`,
  );
}

function sceneOption(page: Page, xIndex: number) {
  return page.locator(
    `[data-testid="run-grid-scene-option"][data-x-index="${xIndex}"]`,
  );
}

async function clearModelDetailStorage(context: BrowserContext) {
  await context.addInitScript(
    ({ prefKey, anchorKey }) => {
      try {
        window.localStorage.removeItem(prefKey);
        window.localStorage.removeItem(anchorKey);
      } catch {
        // ignore storage access errors
      }
    },
    {
      prefKey: VIEW_PREF_STORAGE_KEY,
      anchorKey: ANCHOR_STORAGE_KEY,
    },
  );
}

async function gotoModelDetail(
  page: Page,
  locale: "zh" | "en" = "zh",
  suffix = "",
) {
  await page.goto(`/${locale}/models/${MOCK_MODEL_VIEW_RUN_DIR}${suffix}`);
  await expect(runGrid(page)).toBeVisible();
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

async function settleAfterLateResponse(page: Page) {
  await waitForAnimationFrames(page, 3);
  // 短暂稳定窗口用于捕捉迟到响应在后续帧中被错误渲染的情况，不是条件等待。
  await page.waitForTimeout(250);
  await waitForAnimationFrames(page, 3);
}

async function readRowHeight(page: Page) {
  await expect
    .poll(
      async () =>
        Number((await runGrid(page).getAttribute("data-row-height")) ?? "0"),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
  return Number((await runGrid(page).getAttribute("data-row-height")) ?? "0");
}

async function readRowsPerVirtualRow(page: Page) {
  return Number(
    (await runGrid(page).getAttribute("data-rows-per-virtual-row")) ?? "1",
  );
}

async function scrollToVirtualRow(page: Page, virtualRow: number) {
  const rowHeight = await readRowHeight(page);
  await scrollEl(page).evaluate(
    (element, offset) => {
      element.scrollTop = offset;
    },
    rowHeight * virtualRow,
  );
}

async function readGridScroll(page: Page) {
  return scrollEl(page).evaluate((element) => ({
    top: element.scrollTop,
    left: element.scrollLeft,
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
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
        return (
          rect.bottom > scrollRect.top + 2 && rect.top < scrollRect.bottom - 2
        );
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
  await waitForAnimationFrames(page, 3);
}

async function waitForRowMounted(page: Page, yIndex: number) {
  await expect
    .poll(() => rowLocator(page, yIndex).count(), { timeout: 10_000 })
    .toBeGreaterThan(0);
}

async function waitForRowImageLoaded(
  page: Page,
  xIndex: number,
  yIndex: number,
) {
  const image = rowLocator(page, yIndex)
    .locator(`img[data-testid="run-grid-image"][data-x-index="${xIndex}"]`)
    .first();
  await expect(
    image,
    `行 ${yIndex} 场景 ${xIndex} 图片应出现`,
  ).toBeVisible({ timeout: 10_000 });
  await expect(image).toHaveAttribute(
    "src",
    new RegExp(`/media/${xIndex}-${yIndex}/thumb_webp\\.webp`),
  );
  await expect(image).toHaveClass(/opacity-100/, { timeout: 10_000 });
  return image;
}

async function readSceneEpoch(page: Page) {
  const raw = await runGrid(page).getAttribute("data-scene-epoch");
  expect(raw, "run-grid 缺少 data-scene-epoch").not.toBeNull();
  expect(raw?.trim().length, "data-scene-epoch 不应为空").toBeGreaterThan(0);
  return raw ?? "";
}

async function expectObservabilityAttrs(page: Page) {
  const prefetchWindow = await runGrid(page).getAttribute("data-prefetch-window");
  expect(prefetchWindow, "run-grid 缺少 data-prefetch-window").not.toBeNull();
  expect(
    prefetchWindow?.trim().length,
    "data-prefetch-window 不应为空",
  ).toBeGreaterThan(0);
  await readSceneEpoch(page);
}

type GridImageState = {
  xIndex: string | null;
  yIndex: string | null;
  sceneEpoch: string | null;
  src: string | null;
  className: string;
  rowIndex: string | null;
};

async function collectGridImages(page: Page): Promise<GridImageState[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLImageElement>(
        'img[data-testid="run-grid-image"]',
      ),
    ).map((image) => {
      const src = image.getAttribute("src");
      const match = src?.match(/\/media\/(\d+)-(\d+)\/thumb_webp\.webp/);
      return {
        xIndex: image.getAttribute("data-x-index"),
        yIndex: match ? match[2] : null,
        sceneEpoch: image.getAttribute("data-scene-epoch"),
        src,
        className: image.className,
        rowIndex:
          image
            .closest('[data-testid="run-grid-row"]')
            ?.getAttribute("data-row-index") ?? null,
      };
    }),
  );
}

type SurfaceMetrics = {
  viewportWidth: number;
  documentScrollWidth: number;
  bodyScrollWidth: number;
  main: {
    left: number;
    right: number;
    scrollWidth: number;
    clientWidth: number;
  } | null;
  grid: {
    left: number;
    right: number;
    scrollWidth: number;
    clientWidth: number;
  } | null;
  scroll: { left: number; right: number } | null;
};

async function assertNoPageHorizontalOverflow(page: Page, label: string) {
  await waitForAnimationFrames(page, 2);
  const metrics: SurfaceMetrics = await page.evaluate(() => {
    const rectOf = (element: Element | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    };
    const main = document.querySelector("main");
    const grid = document.querySelector('[data-testid="run-grid"]');
    const scroll = document.querySelector('[data-testid="run-grid-scroll"]');
    const mainRect = rectOf(main);
    const gridRect = rectOf(grid);
    return {
      viewportWidth: window.innerWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      main:
        main && mainRect
          ? {
              ...mainRect,
              scrollWidth: main.scrollWidth,
              clientWidth: main.clientWidth,
            }
          : null,
      grid:
        grid && gridRect
          ? {
              ...gridRect,
              scrollWidth: grid.scrollWidth,
              clientWidth: grid.clientWidth,
            }
          : null,
      scroll: rectOf(scroll),
    };
  });

  expect(
    metrics.documentScrollWidth,
    `${label} document 横向溢出: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.viewportWidth + 1);

  expect(metrics.main, `${label} 缺少 <main>`).not.toBeNull();
  expect(metrics.grid, `${label} 缺少 run-grid`).not.toBeNull();
  expect(metrics.scroll, `${label} 缺少 run-grid-scroll`).not.toBeNull();

  for (const [surfaceLabel, entry] of [
    ["main", metrics.main],
    ["run-grid", metrics.grid],
    ["run-grid-scroll", metrics.scroll],
  ] as const) {
    expect(entry, `${label} ${surfaceLabel} 缺失`).not.toBeNull();
    if (!entry) continue;
    expect(
      entry.left,
      `${label} ${surfaceLabel} 左侧越界: ${JSON.stringify(metrics)}`,
    ).toBeGreaterThanOrEqual(-1);
    expect(
      entry.right,
      `${label} ${surfaceLabel} 右侧越界: ${JSON.stringify(metrics)}`,
    ).toBeLessThanOrEqual(metrics.viewportWidth + 1);
  }

  expect(
    metrics.main!.scrollWidth,
    `${label} <main> 被超宽元素撑出: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.main!.clientWidth + 1);
  expect(
    metrics.grid!.scrollWidth,
    `${label} run-grid 被超宽元素撑出: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.grid!.clientWidth + 1);
}

async function expectMinTouchTarget(locator: Locator, label: string) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.width, `${label} 宽度不足 44px`).toBeGreaterThanOrEqual(43.5);
  expect(box!.height, `${label} 高度不足 44px`).toBeGreaterThanOrEqual(43.5);
}

async function tapInZoomedViewport(
  cdp: Awaited<ReturnType<BrowserContext["newCDPSession"]>>,
  locator: Locator,
) {
  await locator.evaluate((element) => {
    element.scrollIntoView({ block: "center", inline: "center" });
  });
  await waitForAnimationFrames(locator.page(), 2);
  const reachable = await locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const viewport = window.visualViewport;
    const offsetLeft = viewport?.offsetLeft ?? 0;
    const offsetTop = viewport?.offsetTop ?? 0;
    const touchX = cx - offsetLeft;
    const touchY = cy - offsetTop;
    const inVisualViewport =
      !viewport ||
      (touchX >= 0 &&
        touchX <= viewport.width &&
        touchY >= 0 &&
        touchY <= viewport.height);
    const hit = document.elementFromPoint(cx, cy);
    return {
      touchX,
      touchY,
      inVisualViewport,
      hitSelf: hit === element || (hit !== null && element.contains(hit)),
    };
  });
  expect(
    reachable.inVisualViewport,
    "页面缩放下按钮应位于可视视口内",
  ).toBe(true);
  expect(reachable.hitSelf, "页面缩放下按钮中心应命中按钮自身").toBe(true);
  // 页面缩放后 CDP 触摸坐标以 visualViewport 为原点（相对布局坐标减去 offset）。
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: reachable.touchX, y: reachable.touchY }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function focusByTab(page: Page, selector: string, maxSteps = 300) {
  const isFocused = () =>
    page.evaluate((targetSelector) => {
      const active = document.activeElement;
      return !!active && active.matches(targetSelector);
    }, selector);

  if (await isFocused()) return;

  await page.evaluate(() => {
    const main = document.querySelector("main");
    if (main instanceof HTMLElement) {
      main.setAttribute("tabindex", "-1");
      main.focus({ preventScroll: true });
      main.removeAttribute("tabindex");
    } else {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    }
  });

  for (let index = 0; index < maxSteps; index += 1) {
    await page.keyboard.press("Tab");
    if (await isFocused()) return;
  }
  throw new Error(`无法通过 Tab 聚焦到 ${selector}`);
}

async function expectActiveHasVisibleFocus(page: Page) {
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
      ok: matchesFocusVisible || hasVisibleFocusStyle,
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

async function readActiveTrigger(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) return null;
    return {
      testId: active.getAttribute("data-testid"),
      ariaLabel: active.getAttribute("aria-label"),
      xIndex: active.getAttribute("data-x-index"),
      rowIndex:
        active
          .closest('[data-testid="run-grid-row"]')
          ?.getAttribute("data-row-index") ?? null,
    };
  });
}

async function markPageToken(page: Page) {
  await page.evaluate(() => {
    (
      window as unknown as { __t28PageToken?: string }
    ).__t28PageToken = "alive";
  });
}

async function readPageToken(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { __t28PageToken?: string }).__t28PageToken ??
      null,
  );
}

function distinctRowIndexes(requests: readonly RowRequestLog[]) {
  return new Set(requests.map((request) => request.yIndex));
}

function countAttemptsByRow(requests: readonly RowRequestLog[]) {
  const counts = new Map<number, number>();
  for (const request of requests) {
    counts.set(request.yIndex, (counts.get(request.yIndex) ?? 0) + 1);
  }
  return counts;
}

function countAttemptsByThumb(requests: readonly ThumbRequestLog[]) {
  const counts = new Map<string, number>();
  for (const request of requests) {
    const key = `${request.xIndex}:${request.yIndex}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function expectOnlyRowAttemptDelta(
  before: ReadonlyMap<number, number>,
  after: ReadonlyMap<number, number>,
  targetYIndex: number,
) {
  const keys = new Set([...before.keys(), ...after.keys()]);
  for (const key of keys) {
    const delta = (after.get(key) ?? 0) - (before.get(key) ?? 0);
    if (key === targetYIndex) {
      expect(delta, `行 ${key} 应只增加 1 次请求`).toBe(1);
    } else {
      expect(delta, `行 ${key} 不应因重试重新请求`).toBe(0);
    }
  }
}

function expectOnlyThumbAttemptDelta(
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
  targetKey: string,
) {
  const keys = new Set([...before.keys(), ...after.keys()]);
  for (const key of keys) {
    const delta = (after.get(key) ?? 0) - (before.get(key) ?? 0);
    if (key === targetKey) {
      expect(delta, `单元格 ${key} 应只增加 1 次请求`).toBe(1);
    } else {
      expect(delta, `单元格 ${key} 不应因重试重新请求`).toBe(0);
    }
  }
}

test.describe("task 28: AC1/AC2 大型评测按需加载与有限预取", () => {
  test.describe("窄屏单列 390x844 触摸", () => {
    test.use({
      hasTouch: true,
      isMobile: true,
      viewport: MOBILE_VIEWPORT,
    });

    test("2500 行 × 4 场景初始仅请求可视行与当前场景图片，滚动后按需增量加载且请求有界", async ({
      page,
      context,
    }) => {
      test.slow();
      await clearModelDetailStorage(context);
      const rowRequests: RowRequestLog[] = [];
      const thumbRequests: ThumbRequestLog[] = [];

      await installModelViewMock(page, {
        rowCount: 2500,
        xColumns: FOUR_SCENES,
        buildImageBody: buildSceneSvg,
        onRowRequested: (params) => rowRequests.push({ ...params }),
        onThumbRequested: (params) => thumbRequests.push({ ...params }),
      });

      await gotoModelDetail(page, "zh");
      await expect(runGrid(page)).toHaveAttribute("data-row-count", "2500");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
      await expect(runGrid(page)).toHaveAttribute(
        "data-width-bucket",
        "narrow",
      );
      await expectObservabilityAttrs(page);

      await waitForRowImageLoaded(page, 0, 0);
      await page.waitForLoadState("networkidle");
      await waitForAnimationFrames(page, 3);

      const initialRange = await getVisibleRowRange(page);
      expect(initialRange, "缺少初始可视行范围").not.toBeNull();
      expect(initialRange!.min).not.toBeNull();
      expect(initialRange!.max).not.toBeNull();

      const initialRequestedRows = distinctRowIndexes(rowRequests);
      expect(initialRequestedRows.size).toBeGreaterThan(0);
      expect(
        initialRequestedRows.size,
        `初始 row manifest 请求应严格有界，实际 ${JSON.stringify([...initialRequestedRows])}`,
      ).toBeLessThanOrEqual(12);
      for (const yIndex of initialRequestedRows) {
        expect(
          yIndex,
          `初始请求行 ${yIndex} 应在首屏可视行及有限邻接窗口内`,
        ).toBeGreaterThanOrEqual(Math.max(0, initialRange!.min! - 2));
        expect(
          yIndex,
          `初始请求行 ${yIndex} 应在首屏可视行及有限邻接窗口内`,
        ).toBeLessThanOrEqual(initialRange!.max! + 2);
      }

      expect(thumbRequests.length).toBeGreaterThan(0);
      expect(
        thumbRequests.filter((request) => request.xIndex !== 0),
        "初始 thumb 请求应全部属于当前选中场景 xIndex=0",
      ).toEqual([]);
      for (const request of thumbRequests) {
        expect(request.url).toContain(
          `/media/0-${request.yIndex}/thumb_webp.webp`,
        );
        expect(
          initialRequestedRows.has(request.yIndex),
          `thumb 请求行 ${request.yIndex} 应属于已请求 row manifest 的行`,
        ).toBe(true);
      }
      expect(
        await page.locator('[data-testid="run-grid-row"]').count(),
        "虚拟化 DOM 行数应有界",
      ).toBeLessThanOrEqual(30);

      const rowsPerVirtualRow = await readRowsPerVirtualRow(page);
      await scrollToVirtualRow(page, Math.floor(40 / rowsPerVirtualRow));

      await expect
        .poll(
          () =>
            rowRequests.some(
              (request) =>
                request.yIndex >= 35 &&
                !initialRequestedRows.has(request.yIndex),
            ),
          { timeout: 10_000, message: "滚动后应按需请求新进入可视区的行" },
        )
        .toBe(true);

      await waitForVisibleRowIncluding(page, 40);
      const afterScrollRange = await getVisibleRowRange(page);
      expect(afterScrollRange).not.toBeNull();
      expect(afterScrollRange!.min).not.toBeNull();
      expect(afterScrollRange!.max).not.toBeNull();

      const visibleTarget =
        afterScrollRange!.max !== null ? afterScrollRange!.max : 40;
      await waitForRowImageLoaded(page, 0, visibleTarget);
      await page.waitForLoadState("networkidle");
      await waitForAnimationFrames(page, 3);

      const finalRequestedRows = distinctRowIndexes(rowRequests);
      const addedRows = [...finalRequestedRows].filter(
        (yIndex) => !initialRequestedRows.has(yIndex),
      );
      expect(addedRows.length).toBeGreaterThan(0);
      expect(
        addedRows.length,
        `滚动后新增请求行应有界，实际 ${JSON.stringify(addedRows)}`,
      ).toBeLessThanOrEqual(24);
      for (const yIndex of addedRows) {
        expect(yIndex).toBeGreaterThanOrEqual(
          Math.max(0, afterScrollRange!.min! - 12),
        );
        expect(yIndex).toBeLessThanOrEqual(afterScrollRange!.max! + 12);
      }
      expect(
        finalRequestedRows.size,
        `累计 row manifest 请求应保持有界，实际 ${finalRequestedRows.size}`,
      ).toBeLessThanOrEqual(40);
      expect(
        thumbRequests.filter((request) => request.xIndex !== 0),
        "向下滚动不应触发其他场景图片请求",
      ).toEqual([]);
      expect(
        await page.locator('[data-testid="run-grid-row"]').count(),
      ).toBeLessThanOrEqual(30);
    });
  });

  test.describe("桌面矩阵 1440x900", () => {
    test.use({ viewport: DESKTOP_VIEWPORT });

    test("2500 行矩阵初始与滚动后 row manifest 与 thumb 请求均严格有界并按需加载", async ({
      page,
      context,
    }) => {
      test.slow();
      await clearModelDetailStorage(context);
      const rowRequests: RowRequestLog[] = [];
      const thumbRequests: ThumbRequestLog[] = [];

      await installModelViewMock(page, {
        rowCount: 2500,
        xColumns: FOUR_SCENES,
        buildImageBody: buildSceneSvg,
        onRowRequested: (params) => rowRequests.push({ ...params }),
        onThumbRequested: (params) => thumbRequests.push({ ...params }),
      });

      await gotoModelDetail(page, "zh");
      await expect(runGrid(page)).toHaveAttribute("data-row-count", "2500");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await expect(runGrid(page)).toHaveAttribute("data-width-bucket", "wide");
      await expectObservabilityAttrs(page);

      await waitForRowImageLoaded(page, 0, 0);
      await page.waitForLoadState("networkidle");
      await waitForAnimationFrames(page, 3);

      const initialRange = await getVisibleRowRange(page);
      expect(initialRange, "缺少矩阵初始可视行范围").not.toBeNull();
      expect(initialRange!.min).not.toBeNull();
      expect(initialRange!.max).not.toBeNull();

      const initialRequestedRows = distinctRowIndexes(rowRequests);
      expect(initialRequestedRows.size).toBeGreaterThan(0);
      expect(
        initialRequestedRows.size,
        `矩阵初始 row manifest 请求应严格有界，实际 ${JSON.stringify([...initialRequestedRows])}`,
      ).toBeLessThanOrEqual(12);
      for (const yIndex of initialRequestedRows) {
        expect(yIndex).toBeGreaterThanOrEqual(
          Math.max(0, initialRange!.min! - 12),
        );
        expect(yIndex).toBeLessThanOrEqual(initialRange!.max! + 12);
      }
      expect(thumbRequests.length).toBeGreaterThan(0);
      for (const request of thumbRequests) {
        expect(
          initialRequestedRows.has(request.yIndex),
          `矩阵 thumb 请求行 ${request.yIndex} 应属于已请求 row manifest 的行`,
        ).toBe(true);
      }
      expect(
        new Set(thumbRequests.map((request) => request.yIndex)).size,
      ).toBeLessThanOrEqual(12);
      expect(thumbRequests.length).toBeLessThanOrEqual(12 * 4);
      expect(
        await page.locator('[data-testid="run-grid-row"]').count(),
      ).toBeLessThanOrEqual(30);

      const rowHeight = await readRowHeight(page);
      await scrollEl(page).evaluate((element, offset) => {
        element.scrollTop = offset;
      }, rowHeight * 40);

      await expect
        .poll(
          () =>
            rowRequests.some(
              (request) =>
                request.yIndex >= 35 &&
                !initialRequestedRows.has(request.yIndex),
            ),
          { timeout: 10_000, message: "矩阵滚动后应按需请求新行" },
        )
        .toBe(true);

      await waitForVisibleRowIncluding(page, 40);
      const afterScrollRange = await getVisibleRowRange(page);
      expect(afterScrollRange).not.toBeNull();
      expect(afterScrollRange!.min).not.toBeNull();
      expect(afterScrollRange!.max).not.toBeNull();

      const visibleTarget =
        afterScrollRange!.max !== null ? afterScrollRange!.max : 40;
      await waitForRowImageLoaded(page, 0, visibleTarget);
      await page.waitForLoadState("networkidle");
      await waitForAnimationFrames(page, 3);

      const finalRequestedRows = distinctRowIndexes(rowRequests);
      const addedRows = [...finalRequestedRows].filter(
        (yIndex) => !initialRequestedRows.has(yIndex),
      );
      expect(addedRows.length).toBeGreaterThan(0);
      expect(
        addedRows.length,
        `矩阵滚动后新增请求行应有界，实际 ${JSON.stringify(addedRows)}`,
      ).toBeLessThanOrEqual(24);
      for (const yIndex of addedRows) {
        expect(yIndex).toBeGreaterThanOrEqual(
          Math.max(0, afterScrollRange!.min! - 12),
        );
        expect(yIndex).toBeLessThanOrEqual(afterScrollRange!.max! + 12);
      }
      expect(
        finalRequestedRows.size,
        `矩阵累计 row manifest 请求应保持有界，实际 ${finalRequestedRows.size}`,
      ).toBeLessThanOrEqual(40);
      for (const request of thumbRequests) {
        expect(
          finalRequestedRows.has(request.yIndex),
          `thumb 请求行 ${request.yIndex} 不应脱离已请求 row 集合`,
        ).toBe(true);
      }
      expect(
        new Set(thumbRequests.map((request) => request.yIndex)).size,
      ).toBeLessThanOrEqual(40);
      expect(
        await page.locator('[data-testid="run-grid-row"]').count(),
      ).toBeLessThanOrEqual(30);
    });
  });
});

test.describe("task 28: AC1/AC2 长距离滚动实例 LRU 淘汰与自然 DOM/Tab 顺序", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: MOBILE_VIEWPORT,
  });

  test("连续滚动跨越 160+ 行后早期远端行按需重新请求，DOM 行序自然升序且 Tab 不进入 inert 行", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const rowRequests: RowRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 2500,
      xColumns: FOUR_SCENES,
      buildImageBody: buildSceneSvg,
      onRowRequested: (params) => rowRequests.push({ ...params }),
    });

    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-row-count", "2500");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await waitForRowImageLoaded(page, 0, 0);
    await page.waitForLoadState("networkidle");
    await waitForAnimationFrames(page, 2);
    const rowHeight = await readRowHeight(page);

    const initialRows = distinctRowIndexes(rowRequests);
    expect(initialRows.has(0)).toBe(true);
    const earlyRow = 0;
    const earlyAttemptsBefore =
      countAttemptsByRow(rowRequests).get(earlyRow) ?? 0;

    const rowsPerVirtualRow = await readRowsPerVirtualRow(page);
    const stepRows = 4;
    const totalSteps = 48; // 累计覆盖 192 行 > INSTANCE_ROW_CACHE_MAX_ENTRIES (160)
    for (let step = 1; step <= totalSteps; step += 1) {
      const targetRow = step * stepRows;
      await scrollEl(page).evaluate((element, offset) => {
        element.scrollTop = offset;
      }, rowHeight * Math.floor(targetRow / rowsPerVirtualRow));
      const nearStart = Math.max(0, targetRow - 1);
      const nearEnd = Math.min(2499, targetRow + 3);
      await expect
        .poll(
          () =>
            rowRequests.some(
              (request) =>
                request.yIndex >= nearStart && request.yIndex <= nearEnd,
            ),
          {
            timeout: 10_000,
            message: `滚动到行 ${targetRow} 附近应按需请求新行`,
          },
        )
        .toBe(true);
      const targetRowLocator = rowLocator(page, targetRow);
      await expect
        .poll(
          async () => {
            if ((await targetRowLocator.count()) === 0) return false;
            const loadingPlaceholders = await targetRowLocator
              .locator(
                '[data-testid="run-grid-placeholder"][data-placeholder-state="loading"]',
              )
              .count();
            return loadingPlaceholders === 0;
          },
          { timeout: 10_000, message: `行 ${targetRow} 应加载落盘` },
        )
        .toBe(true);
      await waitForAnimationFrames(page, 2);
    }

    const visitedRows = distinctRowIndexes(rowRequests);
    expect(
      visitedRows.size,
      `连续滚动应触及超过实例缓存上限 160 的不同行，实际 ${visitedRows.size}`,
    ).toBeGreaterThan(160);

    const midDomRows = await page
      .locator('[data-testid="run-grid-row"]')
      .evaluateAll((rows) =>
        rows.map((row) => Number(row.getAttribute("data-row-index"))),
      );
    expect(midDomRows.length).toBeGreaterThan(0);
    expect(
      midDomRows.every(
        (value, index) => index === 0 || value > midDomRows[index - 1],
      ),
      `DOM 行索引应严格升序: ${JSON.stringify(midDomRows)}`,
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.querySelectorAll("button button").length,
      ),
      "DOM 中不应存在嵌套 button",
    ).toBe(0);

    // Tab 顺序：从当前可视行首按钮连续 Tab，行号单调不减且绝不进入 inert 行。
    const visibleRange = await getVisibleRowRange(page);
    expect(visibleRange?.min).not.toBeNull();
    const startRow = visibleRange!.min!;
    const startButton = rowLocator(page, startRow).locator("button").first();
    await expect(startButton).toBeVisible({ timeout: 10_000 });
    await startButton.focus();
    const focusedRowSequence: number[] = [];
    for (let index = 0; index < 12; index += 1) {
      await page.keyboard.press("Tab");
      const focusInfo = await page.evaluate(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement)) return null;
        const row = active.closest('[data-testid="run-grid-row"]');
        if (!row) return { inRow: false as const };
        return {
          inRow: true as const,
          rowIndex: Number(row.getAttribute("data-row-index")),
          inert: Boolean(active.closest("[inert]")),
        };
      });
      if (!focusInfo || !focusInfo.inRow) break;
      expect(focusInfo.inert, "Tab 不应聚焦到 inert 的 overscan 行").toBe(false);
      focusedRowSequence.push(focusInfo.rowIndex);
    }
    expect(focusedRowSequence.length).toBeGreaterThan(0);
    for (let index = 1; index < focusedRowSequence.length; index += 1) {
      expect(
        focusedRowSequence[index],
        `Tab 焦点行序应遵循自然行序: ${JSON.stringify(focusedRowSequence)}`,
      ).toBeGreaterThanOrEqual(focusedRowSequence[index - 1]);
    }

    // 滚回早期远端行：实例 LRU 已淘汰该行，必须按需重新请求（attempt 增加）。
    await scrollEl(page).evaluate((element) => {
      element.scrollTop = 0;
    });
    await waitForVisibleRowIncluding(page, earlyRow);
    await expect
      .poll(() => countAttemptsByRow(rowRequests).get(earlyRow) ?? 0, {
        timeout: 10_000,
        message:
          "滚回早期远端行后应重新发起 row manifest 请求（证明实例 LRU 淘汰生效）",
      })
      .toBeGreaterThan(earlyAttemptsBefore);
    await page.waitForLoadState("networkidle");
    await waitForRowImageLoaded(page, 0, earlyRow);
    const topDomRows = await page
      .locator('[data-testid="run-grid-row"]')
      .evaluateAll((rows) =>
        rows.map((row) => Number(row.getAttribute("data-row-index"))),
      );
    expect(topDomRows[0]).toBe(earlyRow);
    expect(
      topDomRows.every(
        (value, index) => index === 0 || value > topDomRows[index - 1],
      ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.querySelectorAll("button button").length,
      ),
    ).toBe(0);
  });
});

test.describe("task 28: AC3 慢响应稳定占位与零布局跳动", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: MOBILE_VIEWPORT,
  });

  test("row/thumb 慢响应门控期间 BlurHash 占位稳定，完成后内容对应正确行与场景且高度/scrollTop 不漂移", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const targetYIndex = 2;
    const rowGate = createDeferred();
    const thumbGate = createDeferred();
    const rowRequests: RowRequestLog[] = [];
    const thumbRequests: ThumbRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 40,
      xColumns: FOUR_SCENES,
      buildImageBody: buildSceneSvg,
      rowDelayMs: 40,
      onRowRequested: (params) => rowRequests.push({ ...params }),
      onThumbRequested: (params) => thumbRequests.push({ ...params }),
      beforeRowFulfill: async ({ yIndex }) => {
        if (yIndex === targetYIndex) {
          await rowGate.promise;
        }
      },
      beforeThumbFulfill: async ({ xIndex, yIndex }) => {
        if (xIndex === 0 && yIndex === targetYIndex) {
          await thumbGate.promise;
        }
      },
    });

    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    const sceneEpoch = await readSceneEpoch(page);
    const rowHeight = await readRowHeight(page);
    const rowsPerVirtualRow = await readRowsPerVirtualRow(page);

    await scrollEl(page).evaluate((element, offset) => {
      element.scrollTop = offset;
    }, rowHeight * Math.floor(targetYIndex / rowsPerVirtualRow) + 8);
    await waitForVisibleRowIncluding(page, targetYIndex);
    await waitForRowMounted(page, targetYIndex);
    await expect
      .poll(() =>
        rowRequests.some(
          (request) => request.yIndex === targetYIndex && request.attempt === 1,
        ),
      )
      .toBe(true);

    const targetRow = rowLocator(page, targetYIndex);
    const targetCard = targetRow
      .getByTestId("run-grid-gallery-card")
      .first();
    await expect(targetRow).toBeVisible();
    await expect(
      targetRow.getByTestId("blurhash-canvas").first(),
      "慢响应等待期间应显示 BlurHash 稳定占位",
    ).toBeVisible();

    const rowBoxWhileWaiting = await targetRow.boundingBox();
    const cardBoxWhileWaiting = await targetCard.boundingBox();
    const scrollWhileWaiting = await readGridScroll(page);
    expect(rowBoxWhileWaiting).not.toBeNull();
    expect(cardBoxWhileWaiting).not.toBeNull();
    expect(scrollWhileWaiting.top).toBeGreaterThan(0);
    await waitForAnimationFrames(page, 3);
    const rowBoxAfterFrames = await targetRow.boundingBox();
    const cardBoxAfterFrames = await targetCard.boundingBox();
    const scrollAfterFrames = await readGridScroll(page);
    expect(Math.abs((rowBoxAfterFrames?.height ?? 0) - rowBoxWhileWaiting!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs((cardBoxAfterFrames?.height ?? 0) - cardBoxWhileWaiting!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(scrollAfterFrames.top - scrollWhileWaiting.top)).toBeLessThanOrEqual(2);
    expect(
      await targetRow
        .locator('img[data-testid="run-grid-image"]')
        .evaluateAll(
          (images) =>
            images.filter((image) => image.className.includes("opacity-100"))
              .length,
        ),
      "慢响应阶段不应把未完成图片标为已加载",
    ).toBe(0);

    rowGate.resolve();
    await expect
      .poll(
        () =>
          thumbRequests.some(
            (request) =>
              request.xIndex === 0 &&
              request.yIndex === targetYIndex &&
              request.attempt === 1,
          ),
        { timeout: 10_000, message: "row 放行后应请求当前场景 thumb" },
      )
      .toBe(true);

    const targetImage = targetRow
      .locator('img[data-testid="run-grid-image"]')
      .first();
    await expect(targetImage).toHaveAttribute(
      "src",
      new RegExp(`/media/0-${targetYIndex}/thumb_webp\\.webp`),
    );
    await expect(targetRow.getByTestId("blurhash-canvas").first()).toBeVisible();
    await expect(targetImage).not.toHaveClass(/opacity-100/);

    const rowBoxDuringThumbWait = await targetRow.boundingBox();
    const cardBoxDuringThumbWait = await targetCard.boundingBox();
    const scrollDuringThumbWait = await readGridScroll(page);
    expect(rowBoxDuringThumbWait).not.toBeNull();
    expect(cardBoxDuringThumbWait).not.toBeNull();
    expect(
      Math.abs(rowBoxDuringThumbWait!.height - rowBoxWhileWaiting!.height),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(cardBoxDuringThumbWait!.height - cardBoxWhileWaiting!.height),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(scrollDuringThumbWait.top - scrollWhileWaiting.top),
    ).toBeLessThanOrEqual(2);

    thumbGate.resolve();
    const loadedImage = await waitForRowImageLoaded(page, 0, targetYIndex);
    await expect(loadedImage).toHaveAttribute("data-x-index", "0");
    await expect(loadedImage).toHaveAttribute(
      "data-scene-epoch",
      sceneEpoch,
    );
    await expect(targetRow).toBeVisible();
    await expect
      .poll(
        async () => {
          const range = await getVisibleRowRange(page);
          if (!range || range.min === null || range.max === null) return false;
          return range.min <= targetYIndex && range.max >= targetYIndex;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    await waitForAnimationFrames(page, 3);

    const rowBoxAfterLoad = await targetRow.boundingBox();
    const cardBoxAfterLoad = await targetCard.boundingBox();
    const scrollAfterLoad = await readGridScroll(page);
    expect(rowBoxAfterLoad).not.toBeNull();
    expect(cardBoxAfterLoad).not.toBeNull();
    expect(
      Math.abs(rowBoxAfterLoad!.height - rowBoxWhileWaiting!.height),
      "加载完成前后行容器高度差应 ≤ 1px",
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(cardBoxAfterLoad!.height - cardBoxWhileWaiting!.height),
      "加载完成前后卡片高度差应 ≤ 1px",
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(scrollAfterLoad.top - scrollWhileWaiting.top),
      "加载完成前后 scrollTop 漂移应 ≤ 2px",
    ).toBeLessThanOrEqual(2);

    const images = await collectGridImages(page);
    for (const image of images) {
      expect(image.xIndex).toBe("0");
      expect(image.src).toContain(`/media/0-${image.rowIndex}/thumb_webp.webp`);
    }
    await expect(
      targetRow.locator('[data-testid="run-grid-placeholder"]'),
    ).toHaveCount(0);
  });
});

test.describe("task 28: AC4 快速切换场景错序响应与版本一致性", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: MOBILE_VIEWPORT,
  });

  test("A/B 迟到响应（成功与迟到 500）不会覆盖已加载的场景 C，epoch 与图片保持一致", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const sceneAGate = createDeferred();
    const sceneBGate = createDeferred();
    const thumbRequests: ThumbRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 10,
      xColumns: FOUR_SCENES,
      buildImageBody: buildSceneSvg,
      onThumbRequested: (params) => thumbRequests.push({ ...params }),
      shouldFailThumb: ({ xIndex, attempt }) =>
        xIndex === 1 && attempt === 1,
      beforeThumbFulfill: async ({ xIndex }) => {
        if (xIndex === 0) {
          await sceneAGate.promise;
        } else if (xIndex === 1) {
          await sceneBGate.promise;
        }
      },
    });

    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");
    const epochBefore = await readSceneEpoch(page);

    await expect
      .poll(
        () => thumbRequests.some((request) => request.xIndex === 0),
        { timeout: 10_000, message: "首屏应发起场景 A thumb 请求" },
      )
      .toBe(true);
    expect(
      thumbRequests.filter((request) => request.xIndex > 0),
      "切换场景前不应请求其他场景图片",
    ).toEqual([]);

    await sceneOption(page, 1).click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("scene"))
      .toBe("1");
    await expect
      .poll(
        () => thumbRequests.some((request) => request.xIndex === 1),
        { timeout: 10_000, message: "切到场景 B 后应发起其 thumb 请求" },
      )
      .toBe(true);

    await sceneOption(page, 2).click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("scene"))
      .toBe("2");
    await waitForRowImageLoaded(page, 2, 0);
    const epochAtSceneC = await readSceneEpoch(page);
    expect(epochAtSceneC).not.toBe(epochBefore);
    const sceneCImage = rowLocator(page, 0)
      .locator('img[data-testid="run-grid-image"]')
      .first();
    await expect(sceneCImage).toHaveAttribute(
      "src",
      /\/media\/2-0\/thumb_webp\.webp/,
    );
    await expect(sceneCImage).toHaveAttribute(
      "data-scene-epoch",
      epochAtSceneC,
    );
    await expect(sceneCImage).toHaveClass(/opacity-100/);

    // 人为放行挂起更久的 A（成功）与 B（迟到 500 失败）。
    sceneAGate.resolve();
    sceneBGate.resolve();
    await settleAfterLateResponse(page);

    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    expect(new URL(page.url()).searchParams.get("scene")).toBe("2");
    expect(await readSceneEpoch(page)).toBe(epochAtSceneC);
    await expect(sceneCImage).toHaveAttribute(
      "src",
      /\/media\/2-0\/thumb_webp\.webp/,
    );
    await expect(sceneCImage).toHaveClass(/opacity-100/);
    await expect(sceneCImage).toHaveAttribute(
      "data-scene-epoch",
      epochAtSceneC,
    );

    const imagesAfterLate = await collectGridImages(page);
    expect(imagesAfterLate.length).toBeGreaterThan(0);
    for (const image of imagesAfterLate) {
      expect(image.xIndex).toBe("2");
      expect(image.src).toMatch(/\/media\/2-\d+\/thumb_webp\.webp/);
      expect(image.sceneEpoch).toBe(epochAtSceneC);
      expect(image.className).toContain("opacity-100");
    }
    await expect(page.locator('[data-testid="run-grid-image-error"]')).toHaveCount(0);
    await expect(
      page.locator(
        '[data-testid="run-grid-placeholder"][data-placeholder-state="error"]',
      ),
    ).toHaveCount(0);
  });

  test("场景 C 仍在慢加载时放行旧场景 A 迟到响应，不渲染 A 也不将其标为 loaded，放行 C 后才展示 C", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const sceneAGate = createDeferred();
    const sceneCGate = createDeferred();
    const thumbRequests: ThumbRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 10,
      xColumns: FOUR_SCENES,
      buildImageBody: buildSceneSvg,
      onThumbRequested: (params) => thumbRequests.push({ ...params }),
      beforeThumbFulfill: async ({ xIndex }) => {
        if (xIndex === 0) {
          await sceneAGate.promise;
        } else if (xIndex === 2) {
          await sceneCGate.promise;
        }
      },
    });

    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    await expect
      .poll(
        () => thumbRequests.some((request) => request.xIndex === 0),
        { timeout: 10_000, message: "首屏应发起场景 A thumb 请求" },
      )
      .toBe(true);

    await sceneOption(page, 1).click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await sceneOption(page, 2).click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("scene"))
      .toBe("2");
    await expect
      .poll(
        () => thumbRequests.some((request) => request.xIndex === 2),
        { timeout: 10_000, message: "切到场景 C 后应发起其慢 thumb 请求" },
      )
      .toBe(true);
    const epochAtSceneC = await readSceneEpoch(page);

    // C 仍被门控，先放行旧场景 A 的迟到成功响应。
    sceneAGate.resolve();
    await settleAfterLateResponse(page);

    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    expect(new URL(page.url()).searchParams.get("scene")).toBe("2");
    expect(await readSceneEpoch(page)).toBe(epochAtSceneC);
    expect(
      await page.locator('img[src*="/media/0-"]').count(),
      "迟到场景 A 响应不应渲染场景 A 图片",
    ).toBe(0);
    const pendingImages = await collectGridImages(page);
    for (const image of pendingImages) {
      expect(image.xIndex).toBe("2");
      expect(image.src).toMatch(/\/media\/2-\d+\/thumb_webp\.webp/);
      expect(
        image.className,
        "场景 C 尚未放行，不应出现 opacity-100 的已加载图片",
      ).not.toContain("opacity-100");
    }
    await expect(page.locator('[data-testid="run-grid-image-error"]')).toHaveCount(0);
    await expect(
      page.locator('[data-testid="blurhash-canvas"]').first(),
      "场景 C 慢加载期间应保持 BlurHash 占位",
    ).toBeVisible();

    sceneCGate.resolve();
    await waitForRowImageLoaded(page, 2, 0);
    await settleAfterLateResponse(page);

    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    expect(new URL(page.url()).searchParams.get("scene")).toBe("2");
    expect(await readSceneEpoch(page)).toBe(epochAtSceneC);
    const loadedImages = await collectGridImages(page);
    expect(loadedImages.length).toBeGreaterThan(0);
    for (const image of loadedImages) {
      expect(image.xIndex).toBe("2");
      expect(image.src).toMatch(/\/media\/2-\d+\/thumb_webp\.webp/);
      expect(image.sceneEpoch).toBe(epochAtSceneC);
    }
    expect(
      loadedImages.some((image) => image.className.includes("opacity-100")),
    ).toBe(true);
    expect(await page.locator('img[src*="/media/0-"]').count()).toBe(0);
  });
});

async function installPrivateSceneSwitchMock(
  page: Page,
  options: { gateC: boolean },
) {
  const sceneAGate = createDeferred();
  const sceneBGate = createDeferred();
  const sceneCGate = createDeferred();
  const mediaRequests: PrivateMediaLog[] = [];
  await installModelViewMock(page, {
    rowCount: 3,
    xColumns: THREE_SCENES,
    buildImageBody: buildSceneSvg,
  });
  await installTask28PrivateMediaRoutes(page, {
    xCount: THREE_SCENES.length,
    mediaRequests,
    onMediaRoute: async ({ xIndex, yIndex, variant, route }) => {
      if (variant === "thumb") {
        if (xIndex === 0) {
          await sceneAGate.promise;
        } else if (xIndex === 1) {
          await sceneBGate.promise;
        } else if (xIndex === 2 && options.gateC) {
          await sceneCGate.promise;
        }
      }
      if (xIndex === 1) {
        await fulfillPrivateMediaSafely(route, {
          status: 500,
          body: "mock private scene failure",
        });
        return;
      }
      await fulfillPrivateMediaSafely(route, {
        status: 200,
        contentType: "image/svg+xml",
        body: buildSceneSvg({ xIndex, yIndex, variant }),
      });
    },
  });
  await installTask28MockAuthCookie(page);
  return { sceneAGate, sceneBGate, sceneCGate, mediaRequests };
}

test.describe("task 28: AC4 私有图片 Promise 门控错序保护", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: MOBILE_VIEWPORT,
  });

  test("私有图片 A 迟到成功与 B 迟到 500 不会覆盖已加载的场景 C，epoch 与图片保持一致", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const { sceneAGate, sceneBGate, mediaRequests } =
      await installPrivateSceneSwitchMock(page, { gateC: false });

    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await ensureTask28MockAuthUser(page);
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");
    await expect
      .poll(
        () =>
          mediaRequests.some(
            (request) =>
              request.variant === "thumb" &&
              request.xIndex === 0 &&
              request.yIndex === 0,
          ),
        { timeout: 10_000, message: "登录后应发起私有场景 A thumb 请求" },
      )
      .toBe(true);
    const epochBefore = await readSceneEpoch(page);

    await sceneOption(page, 1).click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect
      .poll(
        () =>
          mediaRequests.some(
            (request) =>
              request.variant === "thumb" &&
              request.xIndex === 1 &&
              request.yIndex === 0,
          ),
        { timeout: 10_000, message: "切到场景 B 后应发起私有场景 B thumb 请求" },
      )
      .toBe(true);

    await sceneOption(page, 2).click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    const loadedC = await waitForPrivateRowImageLoaded(page, 0);
    await expect(loadedC).toHaveAttribute("data-x-index", "2");
    const epochAtSceneC = await readSceneEpoch(page);
    expect(epochAtSceneC).not.toBe(epochBefore);
    await waitForAnimationFrames(page, 3);

    // 放行挂起更久的旧场景 A（成功）与 B（迟到 500）。
    sceneAGate.resolve();
    sceneBGate.resolve();
    await settleAfterLateResponse(page);

    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    expect(await readSceneEpoch(page)).toBe(epochAtSceneC);
    const sceneCImage = rowLocator(page, 0)
      .locator('img[data-testid="run-grid-image"]')
      .first();
    await expect(sceneCImage).toHaveAttribute("src", /^blob:/);
    await expect(sceneCImage).toHaveAttribute("data-x-index", "2");
    await expect(sceneCImage).toHaveAttribute(
      "data-scene-epoch",
      epochAtSceneC,
    );
    await expect(sceneCImage).toHaveClass(/opacity-100/);

    const imagesAfterLate = await collectGridImages(page);
    for (const image of imagesAfterLate) {
      expect(image.xIndex).toBe("2");
      expect(image.src).toMatch(/^blob:/);
      expect(image.sceneEpoch).toBe(epochAtSceneC);
    }
    await expect(
      page.locator('[data-testid="run-grid-image-error"]'),
    ).toHaveCount(0);
  });

  test("场景 C 仍在慢加载时放行旧场景 A/B 迟到响应，不渲染也不污染 C，放行 C 后才展示 C", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const { sceneAGate, sceneBGate, sceneCGate, mediaRequests } =
      await installPrivateSceneSwitchMock(page, { gateC: true });

    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await ensureTask28MockAuthUser(page);
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");
    await expect
      .poll(
        () =>
          mediaRequests.some(
            (request) =>
              request.variant === "thumb" &&
              request.xIndex === 0 &&
              request.yIndex === 0,
          ),
        { timeout: 10_000, message: "登录后应发起私有场景 A thumb 请求" },
      )
      .toBe(true);

    await sceneOption(page, 1).click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect
      .poll(
        () =>
          mediaRequests.some(
            (request) =>
              request.variant === "thumb" &&
              request.xIndex === 1 &&
              request.yIndex === 0,
          ),
        { timeout: 10_000, message: "切到场景 B 后应发起私有场景 B thumb 请求" },
      )
      .toBe(true);

    await sceneOption(page, 2).click();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    await expect
      .poll(
        () =>
          mediaRequests.some(
            (request) =>
              request.variant === "thumb" &&
              request.xIndex === 2 &&
              request.yIndex === 0,
          ),
        { timeout: 10_000, message: "切到场景 C 后应发起慢私有 thumb 请求" },
      )
      .toBe(true);
    const epochAtSceneC = await readSceneEpoch(page);

    sceneAGate.resolve();
    sceneBGate.resolve();
    await settleAfterLateResponse(page);

    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    expect(await readSceneEpoch(page)).toBe(epochAtSceneC);
    expect(await page.locator('img[data-x-index="0"]').count()).toBe(0);
    expect(await page.locator('img[data-x-index="1"]').count()).toBe(0);
    const pendingImages = await collectGridImages(page);
    for (const image of pendingImages) {
      expect(image.xIndex).toBe("2");
      expect(image.className).not.toContain("opacity-100");
    }
    await expect(
      page.locator('[data-testid="run-grid-image-error"]'),
    ).toHaveCount(0);
    await expect(
      page.locator('[data-testid="blurhash-canvas"]').first(),
    ).toBeVisible();

    sceneCGate.resolve();
    const loadedC = await waitForPrivateRowImageLoaded(page, 0);
    await expect(loadedC).toHaveAttribute("data-x-index", "2");
    await expect(loadedC).toHaveClass(/opacity-100/);
    await settleAfterLateResponse(page);

    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "2");
    expect(await readSceneEpoch(page)).toBe(epochAtSceneC);
    const loadedImages = await collectGridImages(page);
    expect(loadedImages.length).toBeGreaterThan(0);
    for (const image of loadedImages) {
      expect(image.xIndex).toBe("2");
      expect(image.src).toMatch(/^blob:/);
      expect(image.sceneEpoch).toBe(epochAtSceneC);
    }
    expect(await page.locator('img[data-x-index="0"]').count()).toBe(0);
  });
});

test.describe("task 28: AC5 私有图片 HTTP 200 坏字节原地重试绕过 Cache API", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: MOBILE_VIEWPORT,
  });

  test("私有图 HTTP 200 坏字节触发 img onError，点击原地重试绕过 Cache API 重发网络请求并恢复，DOM 无嵌套 button", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const rowRequests: RowRequestLog[] = [];
    const mediaRequests: PrivateMediaLog[] = [];

    await installModelViewMock(page, {
      rowCount: 6,
      xColumns: THREE_SCENES,
      buildImageBody: buildSceneSvg,
    });
    await installTask28PrivateMediaRoutes(page, {
      xCount: THREE_SCENES.length,
      rowRequests,
      mediaRequests,
      onMediaRoute: async ({
        xIndex,
        yIndex,
        variant,
        attempt,
        route,
      }) => {
        if (
          variant === "thumb" &&
          xIndex === 0 &&
          yIndex === 0 &&
          attempt === 1
        ) {
          await fulfillPrivateMediaSafely(route, {
            status: 200,
            contentType: "image/png",
            body: "not-a-png",
          });
          return;
        }
        await fulfillPrivateMediaSafely(route, {
          status: 200,
          contentType: "image/svg+xml",
          body: buildSceneSvg({ xIndex, yIndex, variant }),
        });
      },
    });
    await installTask28MockAuthCookie(page);

    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await ensureTask28MockAuthUser(page);
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "0");
    await expect
      .poll(
        () =>
          mediaRequests.some(
            (request) =>
              request.variant === "thumb" &&
              request.xIndex === 0 &&
              request.yIndex === 0,
          ),
        { timeout: 10_000, message: "登录后应发起私有场景 A thumb 请求" },
      )
      .toBe(true);

    const targetRow = rowLocator(page, 0);
    const imageError = targetRow.getByTestId("run-grid-image-error");
    await expect(imageError).toBeVisible({ timeout: 10_000 });
    await expect(imageError).toContainText("图片加载失败");
    const retryButton = imageError.getByTestId("run-grid-image-retry-btn");
    await expect(retryButton).toHaveText(/重试/);
    await expectMinTouchTarget(retryButton, "私有图片重试按钮");
    expect(
      await page.evaluate(
        () => document.querySelectorAll("button button").length,
      ),
      "DOM 中不应存在嵌套 button",
    ).toBe(0);

    const attemptsBefore = mediaRequests.filter(
      (request) =>
        request.variant === "thumb" &&
        request.xIndex === 0 &&
        request.yIndex === 0,
    );
    expect(attemptsBefore).toHaveLength(1);
    expect(attemptsBefore[0].grant).toBe(TASK28_PRIVATE_GRANT);
    expect(attemptsBefore[0].proof).toBe(TASK28_PRIVATE_MEDIA_PROOF);
    await page.waitForLoadState("networkidle");
    await waitForAnimationFrames(page, 2);
    const rowRequestsBefore = rowRequests.length;
    await markPageToken(page);

    const cacheKey = "task28-private-thumb-0-0";
    const cachedBefore = await page.evaluate(
      async ({ cacheName, targetKey }) => {
        const cache = await window.caches.open(cacheName);
        const url = new URL(
          `/__private-image-cache__/${encodeURIComponent(targetKey)}`,
          window.location.origin,
        ).toString();
        const response = await cache.match(url);
        return response ? await response.text() : null;
      },
      { cacheName: TASK28_PRIVATE_CACHE_NAME, targetKey: cacheKey },
    );
    expect(cachedBefore, "首次 200 坏字节响应应已写入 Cache API").toBe(
      "not-a-png",
    );

    await retryButton.click();
    await expect
      .poll(
        () =>
          mediaRequests.filter(
            (request) =>
              request.variant === "thumb" &&
              request.xIndex === 0 &&
              request.yIndex === 0,
          ).length,
        { timeout: 10_000, message: "原地重试应绕过 Cache API 重新发起网络请求" },
      )
      .toBe(2);
    await expect(imageError).toBeHidden();
    const loadedImage = await waitForPrivateRowImageLoaded(page, 0);
    await expect(loadedImage).toHaveAttribute("data-x-index", "0");
    await waitForAnimationFrames(page, 2);

    expect(rowRequests.length, "图片重试不应重新请求 row manifest").toBe(
      rowRequestsBefore,
    );
    expect(await readPageToken(page)).toBe("alive");
    expect(
      await page.evaluate(
        () => document.querySelectorAll("button button").length,
      ),
    ).toBe(0);

    const cachedAfter = await page.evaluate(
      async ({ cacheName, targetKey }) => {
        const cache = await window.caches.open(cacheName);
        const url = new URL(
          `/__private-image-cache__/${encodeURIComponent(targetKey)}`,
          window.location.origin,
        ).toString();
        const response = await cache.match(url);
        return response ? await response.text() : null;
      },
      { cacheName: TASK28_PRIVATE_CACHE_NAME, targetKey: cacheKey },
    );
    expect(cachedAfter, "重试成功后应覆写该条 Cache API 单键缓存").toContain(
      "<svg",
    );
  });
});

test.describe("task 28: AC5 行与单张图片失败原地重试", () => {
  test.describe("行失败重试：中文单列", () => {
    test.use({
      hasTouch: true,
      isMobile: true,
      viewport: MOBILE_VIEWPORT,
    });

    test("深链 #15 + scene=1 行失败显示错误与 ≥44px 重试按钮，点击重试仅重拉该行且不刷新/不丢锚点", async ({
      page,
      context,
    }) => {
      test.slow();
      await clearModelDetailStorage(context);
      const targetYIndex = 14;
      const rowRequests: RowRequestLog[] = [];

      await installModelViewMock(page, {
        rowCount: 40,
        xColumns: FOUR_SCENES,
        buildImageBody: buildSceneSvg,
        onRowRequested: (params) => rowRequests.push({ ...params }),
        shouldFailRow: ({ yIndex, attempt }) =>
          yIndex === targetYIndex && attempt === 1,
      });

      await gotoModelDetail(page, "zh", "?scene=1#15");
      await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
      await waitForVisibleRowIncluding(page, targetYIndex);
      await waitForRowMounted(page, targetYIndex);

      const targetRow = rowLocator(page, targetYIndex);
      const rowError = targetRow.getByTestId("run-grid-row-error").first();
      await expect(rowError).toBeVisible({ timeout: 10_000 });
      const placeholder = rowError.getByTestId("run-grid-placeholder").first();
      await expect(placeholder).toHaveAttribute(
        "data-placeholder-state",
        "error",
      );
      await expect(placeholder).toContainText("加载失败");
      const retryButton = rowError.getByTestId("run-grid-row-retry-btn").first();
      await expect(retryButton).toBeVisible();
      await expect(retryButton).toHaveText(/重试/);
      await expectMinTouchTarget(retryButton, "行重试按钮");

      await expect
        .poll(
          () =>
            rowRequests.filter((request) => request.yIndex === targetYIndex)
              .length,
        )
        .toBe(1);
      await page.waitForLoadState("networkidle");
      await waitForAnimationFrames(page, 2);

      const attemptsBefore = countAttemptsByRow(rowRequests);
      const scrollBefore = await readGridScroll(page);
      expect(scrollBefore.top).toBeGreaterThan(0);
      await markPageToken(page);

      await retryButton.click();
      await expect
        .poll(
          () =>
            rowRequests.filter((request) => request.yIndex === targetYIndex)
              .length,
          { timeout: 10_000 },
        )
        .toBe(2);
      await expect(rowError).toBeHidden();
      await waitForRowImageLoaded(page, 1, targetYIndex);
      await waitForAnimationFrames(page, 2);

      expectOnlyRowAttemptDelta(
        attemptsBefore,
        countAttemptsByRow(rowRequests),
        targetYIndex,
      );
      expect(await readPageToken(page)).toBe("alive");
      const urlAfter = new URL(page.url());
      expect(urlAfter.searchParams.get("scene")).toBe("1");
      expect(urlAfter.hash).toBe("#15");
      const scrollAfter = await readGridScroll(page);
      expect(
        Math.abs(scrollAfter.top - scrollBefore.top),
        "行重试不应丢失滚动锚点",
      ).toBeLessThanOrEqual(2);
      await waitForVisibleRowIncluding(page, targetYIndex);
    });
  });

  test.describe("行失败重试：英文矩阵", () => {
    test.use({ viewport: DESKTOP_VIEWPORT });

    test("深链 #15 + scene=1 显示 Load Failed/Retry，键盘 Tab+Enter 重试仅重拉该行且不刷新/不丢锚点", async ({
      page,
      context,
    }) => {
      test.slow();
      await clearModelDetailStorage(context);
      const targetYIndex = 14;
      const rowRequests: RowRequestLog[] = [];

      await installModelViewMock(page, {
        rowCount: 40,
        xColumns: FOUR_SCENES,
        buildImageBody: buildSceneSvg,
        onRowRequested: (params) => rowRequests.push({ ...params }),
        shouldFailRow: ({ yIndex, attempt }) =>
          yIndex === targetYIndex && attempt === 1,
      });

      await gotoModelDetail(page, "en", "?scene=1#15");
      await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await waitForVisibleRowIncluding(page, targetYIndex);
      await waitForRowMounted(page, targetYIndex);

      const targetRow = rowLocator(page, targetYIndex);
      const rowError = targetRow.getByTestId("run-grid-row-error").first();
      await expect(rowError).toBeVisible({ timeout: 10_000 });
      const placeholder = rowError.getByTestId("run-grid-placeholder").first();
      await expect(placeholder).toHaveAttribute(
        "data-placeholder-state",
        "error",
      );
      await expect(placeholder).toContainText("Load Failed");
      const retryButton = rowError.getByTestId("run-grid-row-retry-btn").first();
      await expect(retryButton).toBeVisible();
      await expect(retryButton).toHaveText(/Retry/);
      await expectMinTouchTarget(retryButton, "行重试按钮");

      await expect
        .poll(
          () =>
            rowRequests.filter((request) => request.yIndex === targetYIndex)
              .length,
        )
        .toBe(1);
      await page.waitForLoadState("networkidle");
      await waitForAnimationFrames(page, 2);

      const attemptsBefore = countAttemptsByRow(rowRequests);
      const scrollBefore = await readGridScroll(page);
      expect(scrollBefore.top).toBeGreaterThan(0);
      await markPageToken(page);

      await focusByTab(page, '[data-testid="run-grid-row-retry-btn"]');
      await expect(
        page.locator('[data-testid="run-grid-row-retry-btn"]').first(),
      ).toBeFocused();
      await expectActiveHasVisibleFocus(page);
      await page.keyboard.press("Enter");
      await expect
        .poll(
          () =>
            rowRequests.filter((request) => request.yIndex === targetYIndex)
              .length,
          { timeout: 10_000 },
        )
        .toBe(2);
      await expect(rowError).toBeHidden();
      await waitForRowImageLoaded(page, 1, targetYIndex);
      await waitForAnimationFrames(page, 2);

      expectOnlyRowAttemptDelta(
        attemptsBefore,
        countAttemptsByRow(rowRequests),
        targetYIndex,
      );
      expect(await readPageToken(page)).toBe("alive");
      const urlAfter = new URL(page.url());
      expect(urlAfter.searchParams.get("scene")).toBe("1");
      expect(urlAfter.hash).toBe("#15");
      const scrollAfter = await readGridScroll(page);
      expect(Math.abs(scrollAfter.top - scrollBefore.top)).toBeLessThanOrEqual(
        2,
      );
      await waitForVisibleRowIncluding(page, targetYIndex);
    });
  });

  test.describe("单张图片失败重试：单列", () => {
    test.use({
      hasTouch: true,
      isMobile: true,
      viewport: MOBILE_VIEWPORT,
    });

    test("单列图片首次 500 显示错误与 ≥44px 重试，点击重试仅重拉该图、不重拉 row、可打开查看器且不丢深链锚点", async ({
      page,
      context,
    }) => {
      test.slow();
      await clearModelDetailStorage(context);
      const targetXIndex = 0;
      const targetYIndex = 4;
      const rowRequests: RowRequestLog[] = [];
      const thumbRequests: ThumbRequestLog[] = [];

      await installModelViewMock(page, {
        rowCount: 20,
        xColumns: FOUR_SCENES,
        buildImageBody: buildSceneSvg,
        onRowRequested: (params) => rowRequests.push({ ...params }),
        onThumbRequested: (params) => thumbRequests.push({ ...params }),
        shouldFailThumb: ({ xIndex, yIndex, attempt }) =>
          xIndex === targetXIndex &&
          yIndex === targetYIndex &&
          attempt === 1,
      });

      await gotoModelDetail(page, "zh", "?scene=0#5");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
      await waitForVisibleRowIncluding(page, targetYIndex);
      await waitForRowMounted(page, targetYIndex);

      const targetRow = rowLocator(page, targetYIndex);
      const imageError = targetRow.getByTestId("run-grid-image-error");
      await expect(imageError).toBeVisible({ timeout: 10_000 });
      await expect(imageError).toContainText("图片加载失败");
      const retryButton = imageError.getByTestId("run-grid-image-retry-btn");
      await expect(retryButton).toBeVisible();
      await expect(retryButton).toHaveText(/重试/);
      await expectMinTouchTarget(retryButton, "图片重试按钮");

      await expect
        .poll(
          () =>
            thumbRequests.filter(
              (request) =>
                request.xIndex === targetXIndex &&
                request.yIndex === targetYIndex,
            ).length,
        )
        .toBe(1);
      await page.waitForLoadState("networkidle");
      await waitForAnimationFrames(page, 2);

      const rowAttemptsBefore = countAttemptsByRow(rowRequests);
      const thumbAttemptsBefore = countAttemptsByThumb(thumbRequests);
      const scrollBefore = await readGridScroll(page);
      expect(scrollBefore.top).toBeGreaterThan(0);
      await markPageToken(page);

      await retryButton.click();
      await expect
        .poll(
          () =>
            thumbRequests.filter(
              (request) =>
                request.xIndex === targetXIndex &&
                request.yIndex === targetYIndex,
            ).length,
          { timeout: 10_000 },
        )
        .toBe(2);
      await expect(imageError).toBeHidden();
      const loadedImage = await waitForRowImageLoaded(
        page,
        targetXIndex,
        targetYIndex,
      );
      await waitForAnimationFrames(page, 2);

      expectOnlyThumbAttemptDelta(
        thumbAttemptsBefore,
        countAttemptsByThumb(thumbRequests),
        `${targetXIndex}:${targetYIndex}`,
      );
      expect(
        [...countAttemptsByRow(rowRequests).entries()].sort((a, b) =>
          String(a[0]).localeCompare(String(b[0])),
        ),
        "图片重试不应重新请求 row manifest",
      ).toEqual(
        [...rowAttemptsBefore.entries()].sort((a, b) =>
          String(a[0]).localeCompare(String(b[0])),
        ),
      );
      expect(await readPageToken(page)).toBe("alive");
      let urlAfter = new URL(page.url());
      expect(urlAfter.searchParams.get("scene")).toBe("0");
      expect(urlAfter.hash).toBe("#5");
      const scrollAfter = await readGridScroll(page);
      expect(Math.abs(scrollAfter.top - scrollBefore.top)).toBeLessThanOrEqual(
        2,
      );

      await loadedImage.click();
      const dialog = page.getByTestId("cell-dialog");
      await expect(dialog).toBeVisible();
      const displayImage = dialog.getByTestId("cell-dialog-display-image");
      await expect(displayImage).toHaveAttribute(
        "src",
        new RegExp(
          `/media/${targetXIndex}-${targetYIndex}/display_webp\\.webp`,
        ),
      );
      await expect(displayImage).toHaveClass(/opacity-100/, {
        timeout: 10_000,
      });
      await page.getByTestId("viewer-close-btn").click();
      await expect(dialog).toBeHidden();
      expect(await readPageToken(page)).toBe("alive");
      urlAfter = new URL(page.url());
      expect(urlAfter.searchParams.get("scene")).toBe("0");
      expect(urlAfter.hash).toBe("#5");
    });
  });

  test.describe("单张图片失败重试：矩阵", () => {
    test.use({ viewport: DESKTOP_VIEWPORT });

    test("矩阵图片首次 500 显示错误与 ≥44px 重试，点击重试仅重拉该图、不重拉 row、可打开查看器且不丢深链锚点", async ({
      page,
      context,
    }) => {
      test.slow();
      await clearModelDetailStorage(context);
      const targetXIndex = 1;
      const targetYIndex = 9;
      const rowRequests: RowRequestLog[] = [];
      const thumbRequests: ThumbRequestLog[] = [];

      await installModelViewMock(page, {
        rowCount: 20,
        xColumns: FOUR_SCENES,
        buildImageBody: buildSceneSvg,
        onRowRequested: (params) => rowRequests.push({ ...params }),
        onThumbRequested: (params) => thumbRequests.push({ ...params }),
        shouldFailThumb: ({ xIndex, yIndex, attempt }) =>
          xIndex === targetXIndex &&
          yIndex === targetYIndex &&
          attempt === 1,
      });

      await gotoModelDetail(page, "zh", "?scene=1#10");
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
      await waitForVisibleRowIncluding(page, targetYIndex);
      await waitForRowMounted(page, targetYIndex);

      const targetRow = rowLocator(page, targetYIndex);
      const imageError = targetRow.getByTestId("run-grid-image-error");
      await expect(imageError).toBeVisible({ timeout: 10_000 });
      await expect(imageError).toContainText("图片加载失败");
      const retryButton = imageError.getByTestId("run-grid-image-retry-btn");
      await expect(retryButton).toBeVisible();
      await expect(retryButton).toHaveText(/重试/);
      await expectMinTouchTarget(retryButton, "图片重试按钮");

      await expect
        .poll(
          () =>
            thumbRequests.filter(
              (request) =>
                request.xIndex === targetXIndex &&
                request.yIndex === targetYIndex,
            ).length,
        )
        .toBe(1);
      await page.waitForLoadState("networkidle");
      await waitForAnimationFrames(page, 2);

      const rowAttemptsBefore = countAttemptsByRow(rowRequests);
      const thumbAttemptsBefore = countAttemptsByThumb(thumbRequests);
      const scrollBefore = await readGridScroll(page);
      expect(scrollBefore.top).toBeGreaterThan(0);
      await markPageToken(page);

      await retryButton.click();
      await expect
        .poll(
          () =>
            thumbRequests.filter(
              (request) =>
                request.xIndex === targetXIndex &&
                request.yIndex === targetYIndex,
            ).length,
          { timeout: 10_000 },
        )
        .toBe(2);
      await expect(imageError).toBeHidden();
      const loadedImage = await waitForRowImageLoaded(
        page,
        targetXIndex,
        targetYIndex,
      );
      await waitForAnimationFrames(page, 2);

      expectOnlyThumbAttemptDelta(
        thumbAttemptsBefore,
        countAttemptsByThumb(thumbRequests),
        `${targetXIndex}:${targetYIndex}`,
      );
      expect(
        [...countAttemptsByRow(rowRequests).entries()].sort((a, b) =>
          String(a[0]).localeCompare(String(b[0])),
        ),
        "矩阵图片重试不应重新请求 row manifest",
      ).toEqual(
        [...rowAttemptsBefore.entries()].sort((a, b) =>
          String(a[0]).localeCompare(String(b[0])),
        ),
      );
      expect(await readPageToken(page)).toBe("alive");
      let urlAfter = new URL(page.url());
      expect(urlAfter.searchParams.get("scene")).toBe("1");
      expect(urlAfter.hash).toBe("#10");
      const scrollAfter = await readGridScroll(page);
      expect(Math.abs(scrollAfter.top - scrollBefore.top)).toBeLessThanOrEqual(
        2,
      );

      await loadedImage.click();
      const dialog = page.getByTestId("cell-dialog");
      await expect(dialog).toBeVisible();
      const displayImage = dialog.getByTestId("cell-dialog-display-image");
      await expect(displayImage).toHaveAttribute(
        "src",
        new RegExp(
          `/media/${targetXIndex}-${targetYIndex}/display_webp\\.webp`,
        ),
      );
      await expect(displayImage).toHaveClass(/opacity-100/, {
        timeout: 10_000,
      });
      await page.getByTestId("viewer-close-btn").click();
      await expect(dialog).toBeHidden();
      expect(await readPageToken(page)).toBe("alive");
      urlAfter = new URL(page.url());
      expect(urlAfter.searchParams.get("scene")).toBe("1");
      expect(urlAfter.hash).toBe("#10");
    });
  });
});

test.describe("task 28: AC6 数千行深处定位与共享全屏查看器", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: MOBILE_VIEWPORT,
  });

  test("2500 行 × 3 场景深链 ?scene=1#1800 定位第 1800 行、请求有界，打开共享查看器切换场景/画师并关闭恢复锚点与焦点", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const targetYIndex = 1799;
    const rowRequests: RowRequestLog[] = [];
    const thumbRequests: ThumbRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 2500,
      xColumns: THREE_SCENES,
      buildImageBody: buildSceneSvg,
      onRowRequested: (params) => rowRequests.push({ ...params }),
      onThumbRequested: (params) => thumbRequests.push({ ...params }),
    });

    await gotoModelDetail(page, "zh", "?scene=1#1800");
    await expect(runGrid(page)).toHaveAttribute("data-row-count", "2500");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
    await expectObservabilityAttrs(page);

    await waitForVisibleRowIncluding(page, targetYIndex);
    await waitForRowMounted(page, targetYIndex);
    await waitForRowImageLoaded(page, 1, targetYIndex);
    await page.waitForLoadState("networkidle");
    await waitForAnimationFrames(page, 3);

    const requestedRows = distinctRowIndexes(rowRequests);
    expect(requestedRows.has(targetYIndex)).toBe(true);
    expect(
      requestedRows.size,
      `深链定位整场请求行数应远小于 2500，实际 ${requestedRows.size}`,
    ).toBeLessThanOrEqual(16);
    expect(
      thumbRequests.every((request) => request.xIndex === 1),
      "深链进入单列 scene=1 后 thumb 请求应只属于场景 1",
    ).toBe(true);

    const urlBefore = new URL(page.url());
    expect(urlBefore.searchParams.get("scene")).toBe("1");
    expect(urlBefore.hash).toBe("#1800");

    const targetRow = rowLocator(page, targetYIndex);
    const openButton = targetRow
      .locator('[data-testid="run-grid-preview-open-btn"][data-x-index="1"]')
      .first();
    await expect(openButton).toBeVisible({ timeout: 10_000 });
    await openButton.scrollIntoViewIfNeeded();
    await waitForAnimationFrames(page, 3);
    const scrollBeforeOpen = await readGridScroll(page);
    expect(scrollBeforeOpen.top).toBeGreaterThan(0);

    await openButton.tap();
    const dialog = page.getByTestId("cell-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-viewer-source", "model-detail");
    await expect(page.getByTestId("viewer-current-scene")).toContainText("2/3");
    await expect(page.getByTestId("viewer-current-scene")).toContainText(
      "霓虹夜巷",
    );
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#1800/2500",
    );
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "第 1799 行",
    );
    const displayImage = dialog.getByTestId("cell-dialog-display-image");
    await expect(displayImage).toHaveAttribute(
      "src",
      /\/media\/1-1799\/display_webp\.webp/,
    );
    await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 10_000 });

    await page.getByTestId("viewer-next-btn").tap();
    await expect(page.getByTestId("viewer-current-scene")).toContainText("3/3");
    await expect(page.getByTestId("viewer-current-scene")).toContainText(
      "晨雾森林",
    );
    await expect(displayImage).toHaveAttribute(
      "src",
      /\/media\/2-1799\/display_webp\.webp/,
    );
    await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 10_000 });

    await page.getByTestId("viewer-axis-artist").tap();
    await expect(page.getByTestId("viewer-axis-artist")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByTestId("viewer-next-btn").tap();
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#1801/2500",
    );
    await expect(displayImage).toHaveAttribute(
      "src",
      /\/media\/2-1800\/display_webp\.webp/,
    );
    await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
    await expect
      .poll(() => rowRequests.some((request) => request.yIndex === 1800), {
        timeout: 10_000,
        message: "查看器切到下一画师时应按需请求行 1800",
      })
      .toBe(true);

    await page.getByTestId("viewer-close-btn").tap();
    await expect(dialog).toBeHidden();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    const urlAfter = new URL(page.url());
    expect(urlAfter.searchParams.get("scene")).toBe("1");
    expect(urlAfter.hash).toBe("#1800");
    const scrollAfter = await readGridScroll(page);
    expect(
      Math.abs(scrollAfter.top - scrollBeforeOpen.top),
      "关闭查看器后滚动位置应保持不变",
    ).toBeLessThanOrEqual(2);
    await waitForVisibleRowIncluding(page, targetYIndex);
    await expect
      .poll(
        async () => {
          const trigger = await readActiveTrigger(page);
          if (!trigger) return null;
          return {
            testId: trigger.testId,
            ariaLabel: trigger.ariaLabel,
            rowIndex: trigger.rowIndex,
            xIndex: trigger.xIndex,
          };
        },
        { timeout: 5_000, message: "关闭查看器后应聚焦回第 1800 行原触发按钮" },
      )
      .toEqual({
        testId: "run-grid-preview-open-btn",
        ariaLabel: "打开单元格预览",
        rowIndex: String(targetYIndex),
        xIndex: "1",
      });
    expect(distinctRowIndexes(rowRequests).size).toBeLessThanOrEqual(17);
  });

  test("2500 行 × 3 场景移动抽屉跳行 #1800 按需定位且不批量拉取", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const targetYIndex = 1799;
    const rowRequests: RowRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 2500,
      xColumns: THREE_SCENES,
      buildImageBody: buildSceneSvg,
      onRowRequested: (params) => rowRequests.push({ ...params }),
    });

    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    await page.getByTestId("run-grid-mobile-tools").tap();
    await expect(page.getByTestId("mobile-tools-drawer")).toBeVisible();
    await page.getByPlaceholder("行号").fill("1800");
    await page.getByRole("button", { name: "跳转", exact: true }).tap();
    await expect(page.getByTestId("mobile-tools-drawer")).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.location.hash))
      .toBe("#1800");

    await waitForVisibleRowIncluding(page, targetYIndex);
    await waitForRowMounted(page, targetYIndex);
    await waitForRowImageLoaded(page, 0, targetYIndex);
    await page.waitForLoadState("networkidle");
    await waitForAnimationFrames(page, 3);

    await expect(
      rowLocator(page, targetYIndex).getByTestId("run-grid-gallery-line-number"),
    ).toHaveText("#1800");
    const requestedRows = distinctRowIndexes(rowRequests);
    expect(requestedRows.has(targetYIndex)).toBe(true);
    expect(
      requestedRows.size,
      `抽屉跳行整场请求行数应远小于 2500，实际 ${requestedRows.size}`,
    ).toBeLessThanOrEqual(20);
  });
});

test.describe("task 28: AC7 双语八视口错误态无整页横向溢出", () => {
  for (const locale of ["zh", "en"] as const) {
    test(`${locale} 八视口下行失败与图片失败重试状态无整页横向溢出`, async ({
      page,
      context,
    }) => {
      test.slow();
      await clearModelDetailStorage(context);
      const rowErrorText = locale === "zh" ? "加载失败" : "Load Failed";
      const imageErrorText =
        locale === "zh" ? "图片加载失败" : "Image failed to load";
      const retryText = locale === "zh" ? "重试" : "Retry";

      await installModelViewMock(page, {
        rowCount: 12,
        xColumns: FOUR_SCENES,
        buildImageBody: buildSceneSvg,
        failedRowIndexes: [0],
        shouldFailThumb: ({ xIndex, yIndex }) =>
          xIndex === 0 && yIndex === 1,
      });

      for (const viewport of EIGHT_VIEWPORTS) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });
        await gotoModelDetail(page, locale);
        await expect(runGrid(page)).toHaveAttribute(
          "data-view-mode",
          viewport.mode,
        );

        const row0 = rowLocator(page, 0);
        const rowError = row0.getByTestId("run-grid-row-error").first();
        await expect(rowError).toBeVisible({ timeout: 10_000 });
        const rowPlaceholder = rowError.getByTestId("run-grid-placeholder").first();
        await expect(rowPlaceholder).toHaveAttribute(
          "data-placeholder-state",
          "error",
        );
        await expect(rowPlaceholder).toContainText(rowErrorText);
        const rowRetry = rowError.getByTestId("run-grid-row-retry-btn").first();
        await expect(rowRetry).toBeVisible();
        await expect(rowRetry).toContainText(retryText);

        const imageError = page
          .locator('[data-testid="run-grid-image-error"]')
          .first();
        await expect(imageError).toBeVisible({ timeout: 10_000 });
        await expect(imageError).toContainText(imageErrorText);
        const imageRetry = imageError.getByTestId("run-grid-image-retry-btn");
        await expect(imageRetry).toBeVisible();
        await expect(imageRetry).toContainText(retryText);

        await assertNoPageHorizontalOverflow(
          page,
          `${locale} ${viewport.name} 错误态`,
        );
      }
    });
  }
});

test.describe("task 28: AC7 触摸模拟原地重试", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: MOBILE_VIEWPORT,
  });

  test("触摸设备可 tap 行失败与图片失败原地重试按钮，热区 ≥44px 且不刷新整页", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const rowRequests: RowRequestLog[] = [];
    const thumbRequests: ThumbRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 20,
      xColumns: FOUR_SCENES,
      buildImageBody: buildSceneSvg,
      onRowRequested: (params) => rowRequests.push({ ...params }),
      onThumbRequested: (params) => thumbRequests.push({ ...params }),
      shouldFailRow: ({ yIndex, attempt }) => yIndex === 0 && attempt === 1,
      shouldFailThumb: ({ xIndex, yIndex, attempt }) =>
        xIndex === 0 && yIndex === 1 && attempt === 1,
    });

    await gotoModelDetail(page, "zh");
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");

    const row0 = rowLocator(page, 0);
    const rowError = row0.getByTestId("run-grid-row-error").first();
    await expect(rowError).toBeVisible({ timeout: 10_000 });
    const rowRetry = rowError.getByTestId("run-grid-row-retry-btn").first();
    await expect(rowRetry).toHaveText(/重试/);
    await expectMinTouchTarget(rowRetry, "行重试按钮");
    await markPageToken(page);

    await rowRetry.tap();
    await expect
      .poll(
        () =>
          rowRequests.filter((request) => request.yIndex === 0).length,
        { timeout: 10_000 },
      )
      .toBe(2);
    await expect(rowError).toBeHidden();
    await waitForRowImageLoaded(page, 0, 0);

    const row1 = rowLocator(page, 1);
    const imageError = row1.getByTestId("run-grid-image-error");
    await expect(imageError).toBeVisible({ timeout: 10_000 });
    await expect(imageError).toContainText("图片加载失败");
    const imageRetry = imageError.getByTestId("run-grid-image-retry-btn");
    await expect(imageRetry).toHaveText(/重试/);
    await expectMinTouchTarget(imageRetry, "图片重试按钮");

    await row1.scrollIntoViewIfNeeded();
    await waitForAnimationFrames(page, 2);
    await page.waitForLoadState("networkidle");
    await waitForAnimationFrames(page, 2);
    const rowRequestsBeforeImageRetry = rowRequests.length;
    await imageRetry.tap();
    await expect
      .poll(
        () =>
          thumbRequests.filter(
            (request) => request.xIndex === 0 && request.yIndex === 1,
          ).length,
        { timeout: 10_000 },
      )
      .toBe(2);
    await expect(imageError).toBeHidden();
    await waitForRowImageLoaded(page, 0, 1);

    expect(
      rowRequests.length,
      "图片原地重试不应重新请求 row manifest",
    ).toBe(rowRequestsBeforeImageRetry);
    expect(rowRequests.filter((request) => request.yIndex === 1)).toHaveLength(
      1,
    );
    expect(await readPageToken(page)).toBe("alive");
    await assertNoPageHorizontalOverflow(page, "触摸重试 390x844");
  });
});

test.describe("task 28: AC7 键盘 Tab 聚焦与 Enter 重试", () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  test("键盘 Tab 可聚焦行/图片原地重试按钮并具备可见焦点，Enter 触发重试", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const rowRequests: RowRequestLog[] = [];
    const thumbRequests: ThumbRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 20,
      xColumns: FOUR_SCENES,
      buildImageBody: buildSceneSvg,
      onRowRequested: (params) => rowRequests.push({ ...params }),
      onThumbRequested: (params) => thumbRequests.push({ ...params }),
      shouldFailRow: ({ yIndex, attempt }) => yIndex === 0 && attempt === 1,
      shouldFailThumb: ({ xIndex, yIndex, attempt }) =>
        xIndex === 0 && yIndex === 1 && attempt === 1,
    });

    await gotoModelDetail(page, "zh");
    const row0 = rowLocator(page, 0);
    const rowError = row0.getByTestId("run-grid-row-error").first();
    await expect(rowError).toBeVisible({ timeout: 10_000 });
    await markPageToken(page);

    await focusByTab(page, '[data-testid="run-grid-row-retry-btn"]');
    await expect(
      page.locator('[data-testid="run-grid-row-retry-btn"]').first(),
    ).toBeFocused();
    await expectActiveHasVisibleFocus(page);
    await page.keyboard.press("Enter");
    await expect
      .poll(
        () => rowRequests.filter((request) => request.yIndex === 0).length,
        { timeout: 10_000 },
      )
      .toBe(2);
    await expect(rowError).toBeHidden();
    await waitForRowImageLoaded(page, 0, 0);

    const row1 = rowLocator(page, 1);
    const imageError = row1.getByTestId("run-grid-image-error");
    await expect(imageError).toBeVisible({ timeout: 10_000 });

    await focusByTab(page, '[data-testid="run-grid-image-retry-btn"]');
    await expect(
      page.locator('[data-testid="run-grid-image-retry-btn"]').first(),
    ).toBeFocused();
    await expectActiveHasVisibleFocus(page);
    await page.waitForLoadState("networkidle");
    await waitForAnimationFrames(page, 2);
    const rowRequestsBeforeImageRetry = rowRequests.length;
    await page.keyboard.press("Enter");
    await expect
      .poll(
        () =>
          thumbRequests.filter(
            (request) => request.xIndex === 0 && request.yIndex === 1,
          ).length,
        { timeout: 10_000 },
      )
      .toBe(2);
    await expect(imageError).toBeHidden();
    await waitForRowImageLoaded(page, 0, 1);

    expect(rowRequests.length).toBe(rowRequestsBeforeImageRetry);
    expect(await readPageToken(page)).toBe("alive");
  });
});

test.describe("task 28: AC7 缩放与 2x DPR", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    viewport: MOBILE_VIEWPORT,
  });

  test("150% 根字号 + 2x DPR 下行/图片失败状态无整页横向溢出，原地重试仍可用", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const rowRequests: RowRequestLog[] = [];
    const thumbRequests: ThumbRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 16,
      xColumns: FOUR_SCENES,
      buildImageBody: buildSceneSvg,
      onRowRequested: (params) => rowRequests.push({ ...params }),
      onThumbRequested: (params) => thumbRequests.push({ ...params }),
      shouldFailRow: ({ yIndex, attempt }) => yIndex === 0 && attempt === 1,
      shouldFailThumb: ({ xIndex, yIndex, attempt }) =>
        xIndex === 0 && yIndex === 1 && attempt === 1,
    });

    await gotoModelDetail(page, "zh");
    const row0 = rowLocator(page, 0);
    const rowError = row0.getByTestId("run-grid-row-error").first();
    await expect(rowError).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "150%";
    });
    await waitForAnimationFrames(page, 3);
    await assertNoPageHorizontalOverflow(page, "150% 缩放行错误态");

    const rowRetry = rowError.getByTestId("run-grid-row-retry-btn").first();
    await expectMinTouchTarget(rowRetry, "缩放下行重试按钮");
    await markPageToken(page);
    await rowRetry.tap();
    await expect(rowError).toBeHidden();
    await waitForRowImageLoaded(page, 0, 0);

    const row1 = rowLocator(page, 1);
    const imageError = row1.getByTestId("run-grid-image-error");
    await expect(imageError).toBeVisible({ timeout: 10_000 });
    await row1.scrollIntoViewIfNeeded();
    await waitForAnimationFrames(page, 2);
    await assertNoPageHorizontalOverflow(page, "150% 缩放图片错误态");

    const imageRetry = imageError.getByTestId("run-grid-image-retry-btn");
    await expectMinTouchTarget(imageRetry, "缩放图片重试按钮");
    const rowRequestsBeforeImageRetry = rowRequests.length;
    await imageRetry.tap();
    await expect(imageError).toBeHidden();
    await waitForRowImageLoaded(page, 0, 1);
    await waitForAnimationFrames(page, 2);

    expect(rowRequests.length).toBe(rowRequestsBeforeImageRetry);
    expect(
      thumbRequests.filter(
        (request) => request.xIndex === 0 && request.yIndex === 1,
      ).length,
    ).toBe(2);
    expect(await readPageToken(page)).toBe("alive");
    expect(await page.evaluate(() => window.devicePixelRatio)).toBeGreaterThanOrEqual(
      2,
    );
    await assertNoPageHorizontalOverflow(page, "150% 缩放重试完成");
  });
});

test.describe("task 28: AC7 真实页面缩放（CDP 1.5x）", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    viewport: MOBILE_VIEWPORT,
  });

  test("Chromium CDP 1.5x 页面缩放下行/图片失败状态无整页横向溢出，原地重试可达可操作", async ({
    page,
    context,
  }) => {
    test.slow();
    await clearModelDetailStorage(context);
    const rowRequests: RowRequestLog[] = [];
    const thumbRequests: ThumbRequestLog[] = [];

    await installModelViewMock(page, {
      rowCount: 16,
      xColumns: FOUR_SCENES,
      buildImageBody: buildSceneSvg,
      onRowRequested: (params) => rowRequests.push({ ...params }),
      onThumbRequested: (params) => thumbRequests.push({ ...params }),
      shouldFailRow: ({ yIndex, attempt }) => yIndex === 0 && attempt === 1,
      shouldFailThumb: ({ xIndex, yIndex, attempt }) =>
        xIndex === 0 && yIndex === 1 && attempt === 1,
    });

    await gotoModelDetail(page, "zh");
    const row0 = rowLocator(page, 0);
    const rowError = row0.getByTestId("run-grid-row-error").first();
    await expect(rowError).toBeVisible({ timeout: 10_000 });

    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1.5 });
    await expect
      .poll(() => page.evaluate(() => window.visualViewport?.scale ?? 1))
      .toBeGreaterThanOrEqual(1.49);
    await waitForAnimationFrames(page, 3);
    await assertNoPageHorizontalOverflow(page, "CDP 1.5x 页面缩放行错误态");

    const rowRetry = rowError.getByTestId("run-grid-row-retry-btn").first();
    await expectMinTouchTarget(rowRetry, "CDP 缩放下行重试按钮");
    await markPageToken(page);
    await tapInZoomedViewport(cdp, rowRetry);
    await expect(rowError).toBeHidden();
    await waitForRowImageLoaded(page, 0, 0);

    const row1 = rowLocator(page, 1);
    const imageError = row1.getByTestId("run-grid-image-error");
    await expect(imageError).toBeVisible({ timeout: 10_000 });
    await imageError.evaluate((element) => {
      element.scrollIntoView({ block: "center", inline: "center" });
    });
    await waitForAnimationFrames(page, 2);
    await assertNoPageHorizontalOverflow(page, "CDP 1.5x 页面缩放图片错误态");

    const imageRetry = imageError.getByTestId("run-grid-image-retry-btn");
    await expectMinTouchTarget(imageRetry, "CDP 缩放图片重试按钮");
    const rowRequestsBeforeImageRetry = rowRequests.length;
    await tapInZoomedViewport(cdp, imageRetry);
    await expect(imageError).toBeHidden();
    await waitForRowImageLoaded(page, 0, 1);
    await waitForAnimationFrames(page, 2);

    expect(rowRequests.length).toBe(rowRequestsBeforeImageRetry);
    expect(
      thumbRequests.filter(
        (request) => request.xIndex === 0 && request.yIndex === 1,
      ).length,
    ).toBe(2);
    expect(await readPageToken(page)).toBe("alive");
    expect(await page.evaluate(() => window.devicePixelRatio)).toBeGreaterThanOrEqual(
      2,
    );
    await assertNoPageHorizontalOverflow(page, "CDP 1.5x 页面缩放重试完成");
    await cdp.detach();
  });
});
