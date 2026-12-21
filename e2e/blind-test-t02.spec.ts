import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

const RUN_ALPHA = "alpha-anime-xl";
const RUN_BETA = "beta-painter-v2";

const SLOT_SPECS = [
  { runDir: RUN_ALPHA, styleKey: "col:0", yIndex: 0 },
  { runDir: RUN_BETA, styleKey: "col:1", yIndex: 1 },
  { runDir: RUN_ALPHA, styleKey: "col:2", yIndex: 2 },
  { runDir: RUN_BETA, styleKey: "col:3", yIndex: 3 },
] as const;

interface MockControls {
  drawRequests: Array<Record<string, unknown>>;
}

function makeCandidate(groupIndex: number, slotIndex: number) {
  const spec = SLOT_SPECS[slotIndex];
  return {
    slot_index: slotIndex,
    slot_id: `t02-g${groupIndex}-slot-${slotIndex}`,
    subject_key: `desc:subject-${groupIndex}`,
    combo_id: `${spec.runDir}::${spec.styleKey}`,
    stable_id: {
      run_dir: spec.runDir,
      y_index: spec.yIndex,
      x_index: groupIndex,
      batch_index: 0,
      cache_key: `t02-blind-g${groupIndex}-s${slotIndex}`,
    },
    image: {
      display_url: `/mock-blind-assets/t02-candidate-${groupIndex}-${slotIndex}.svg`,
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

function makeSvgBody(pathname: string): string {
  let hash = 0;
  for (const char of pathname) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="hsl(${hash}, 55%, 45%)"/><circle cx="300" cy="400" r="120" fill="rgba(255,255,255,0.25)"/></svg>`;
}

async function installBlindTestMocks(page: Page): Promise<MockControls> {
  const controls: MockControls = { drawRequests: [] };

  await page.route("**/api/blind-test/catalog", async (route) => {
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
            name: "Alpha Anime XL",
            published_at: "2026-01-02T00:00:00.000Z",
          },
          {
            run_dir: RUN_BETA,
            name: "Beta Painter V2",
            published_at: "2026-01-01T00:00:00.000Z",
          },
        ],
        can_start: true,
      }),
    });
  });

  await page.route("**/api/blind-test/draw", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    controls.drawRequests.push(body);
    const groupIndex =
      typeof body?.group_index === "number" ? body.group_index : 0;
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
      body: JSON.stringify({ viewer_variant: "public", results: [] }),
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
      docScrollWidth: doc.scrollWidth,
      docOverflow: doc.scrollWidth - window.innerWidth,
      mainScrollWidth: main?.scrollWidth ?? 0,
      mainClientWidth: main?.clientWidth ?? 0,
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

async function expectMinHeight(page: Page, selector: string, min = 43.5) {
  const locator = page.getByTestId(selector);
  await expect(locator).toBeVisible();
  await expect
    .poll(async () => (await locator.boundingBox())?.height ?? 0, {
      message: `${selector} 高度应 ≥ ${min}px`,
    })
    .toBeGreaterThanOrEqual(min);
}

async function expectFreeModeDrawStarted(
  page: Page,
  controls: MockControls,
  locale: "zh" | "en",
) {
  const drawCountBefore = controls.drawRequests.length;
  await page.getByTestId("blind-test-start-btn").click();
  await expect(page.getByTestId("blind-test-card-0")).toBeVisible();
  await expect(page.getByTestId("blind-test-card-3")).toBeVisible();
  await expect(
    page.getByText(locale === "zh" ? "第 1 组" : "Group 1"),
  ).toBeVisible();

  await expect
    .poll(() => controls.drawRequests.length)
    .toBeGreaterThan(drawCountBefore);
  const drawRequest = controls.drawRequests[controls.drawRequests.length - 1];
  expect(drawRequest?.mode).toBe("free");
  expect(drawRequest?.target_run_dir).toBeNull();
}

const LOCALE_CASES = [
  {
    locale: "zh" as const,
    heading: "画风盲测",
    tagline:
      "先看图、凭直觉挑出喜欢的画风，揭晓后再看对应的画师串与评测模型。",
    navLabel: "画风盲测",
    heroCta: "发现喜欢的画风",
    startButton: "开始盲测",
    shareButton: "分享盲测入口",
  },
  {
    locale: "en" as const,
    heading: "Style Blind Test",
    tagline:
      "Choose images you like purely by eye, then reveal the matching artist styles and models.",
    navLabel: "Style Blind Test",
    heroCta: "Discover Your Style",
    startButton: "Start blind test",
    shareButton: "Share blind test",
  },
] as const;

test.describe("画风盲测入口与开始页 T02", () => {
  test("中英文三入口均可进入开始页并以自由探索成功开局", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const controls = await installBlindTestMocks(page);

    for (const localeCase of LOCALE_CASES) {
      const { locale, heading, navLabel, heroCta, startButton } = localeCase;

      // 1) 首页标题区入口
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/${locale}`);
      const heroCtaLink = page.getByTestId("home-hero-blind-test-cta");
      await expect(heroCtaLink).toBeVisible();
      await expect(heroCtaLink).toContainText(heroCta);
      await expectNoHorizontalOverflow(page, `首页 ${locale}`);
      await heroCtaLink.click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/blind-test$`));
      await expect(
        page.getByRole("heading", { name: heading }),
      ).toBeVisible();
      await expect(page.getByTestId("blind-test-share-btn")).toBeVisible();
      await expect(
        page.getByTestId("blind-test-start-btn"),
      ).toHaveText(startButton);
      await expectFreeModeDrawStarted(page, controls, locale);

      // 2) 桌面顶部导航入口
      await page.goto(`/${locale}`);
      const desktopNavLink = page.getByTestId("desktop-nav-blind-test");
      await expect(desktopNavLink).toBeVisible();
      await expect(desktopNavLink).toContainText(navLabel);
      await desktopNavLink.click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/blind-test$`));
      await expect(
        page.getByRole("heading", { name: heading }),
      ).toBeVisible();
      await expectFreeModeDrawStarted(page, controls, locale);

      // 3) 移动视口手机菜单入口
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/${locale}`);
      await expectNoHorizontalOverflow(page, `移动首页 ${locale}`);
      const navTrigger = page
        .locator("header")
        .getByTestId("mobile-nav-trigger");
      await navTrigger.click();
      const sheet = page.getByTestId("mobile-nav-sheet");
      await expect(sheet).toBeVisible();
      await expectMinHeight(page, "mobile-nav-blind-test");
      const mobileNavLink = page.getByTestId("mobile-nav-blind-test");
      await expect(mobileNavLink).toContainText(navLabel);
      await mobileNavLink.click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/blind-test$`));
      await expect(
        page.getByRole("heading", { name: heading }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page, `移动开始页 ${locale}`);
      await expectMinHeight(page, "blind-test-share-btn");
      await expectMinHeight(page, "blind-test-start-btn");
      await expectFreeModeDrawStarted(page, controls, locale);
    }
  });

  test("开始页只有标题与一句简短介绍且零门槛直接开始", async ({ page }) => {
    await installBlindTestMocks(page);
    await page.goto("/zh/blind-test");
    await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();

    const start = page.getByTestId("blind-test-start");
    await expect(
      page.getByRole("heading", { name: "画风盲测" }),
    ).toBeVisible();
    await expect(start.locator("p")).toHaveCount(2);
    await expect(start.locator("p").first()).toHaveText(
      "先看图、凭直觉挑出喜欢的画风，揭晓后再看对应的画师串与评测模型。",
    );
    await expect(
      start.getByTestId("blind-test-local-only-note"),
    ).toBeVisible();
    await expect(start.locator("ul, ol")).toHaveCount(0);
    await expect(
      start.locator(
        'select, input[type="radio"], input[type="checkbox"], input[type="text"]',
      ),
    ).toHaveCount(0);
    await expect(page.getByTestId("auth-login-dialog")).toHaveCount(0);
    await expect(page.getByTestId("blind-test-share-btn")).toBeVisible();
    await expect(page.getByTestId("blind-test-start-btn")).toBeEnabled();
  });

  test("分享盲测入口：剪贴板复制干净链接并可由新访客直接开局", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript(() => {
      try {
        Object.defineProperty(navigator, "share", {
          configurable: true,
          value: undefined,
        });
      } catch {
        // 忽略只读 navigator 属性
      }
    });
    await installBlindTestMocks(page);

    await page.goto("/zh/blind-test?from=share#results");
    await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
    await page.getByTestId("blind-test-share-btn").click();

    await expect(page.getByText("已复制盲测入口链接")).toBeVisible();
    await expect(page.getByTestId("blind-test-share-btn")).toContainText(
      "已复制链接",
    );

    const origin = await page.evaluate(() => window.location.origin);
    const copiedUrl = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    expect(copiedUrl).toBe(`${origin}/zh/blind-test`);

    await expect(page.getByTestId("blind-test-share-btn")).toContainText(
      "分享盲测入口",
      { timeout: 5_000 },
    );

    // 全新独立页面直接打开复制得到的链接，验证新访客可直达开始页并开局
    const freshPage = await context.newPage();
    const freshControls = await installBlindTestMocks(freshPage);
    await freshPage.goto(copiedUrl);
    await expect(
      freshPage.getByRole("heading", { name: "画风盲测" }),
    ).toBeVisible();
    await expect(freshPage.getByTestId("blind-test-start-btn")).toBeVisible();
    await expectFreeModeDrawStarted(freshPage, freshControls, "zh");
    await freshPage.close();
  });

  test("分享盲测入口：支持 Web Share 时调用 navigator.share 且传入干净链接与文案", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const target = window as unknown as {
        __blindTestSharedPayloads: unknown[];
      };
      target.__blindTestSharedPayloads = [];
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async (payload: unknown) => {
          target.__blindTestSharedPayloads.push(payload);
        },
      });
    });
    await installBlindTestMocks(page);

    await page.goto("/en/blind-test?from=share#results");
    await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
    await page.getByTestId("blind-test-share-btn").click();
    await expect(page.getByText("Blind test entry shared")).toBeVisible();

    const origin = await page.evaluate(() => window.location.origin);
    const payloads = await page.evaluate(
      () =>
        (
          window as unknown as {
            __blindTestSharedPayloads: unknown[];
          }
        ).__blindTestSharedPayloads,
    );
    expect(payloads).toEqual([
      {
        title: "Style Blind Test — SD Style Lab",
        text: "Choose images you like purely by eye, then reveal the matching artist styles and models.",
        url: `${origin}/en/blind-test`,
      },
    ]);
  });

  test("明暗主题下入口与开始页可见、颜色 token 随主题切换且无横向溢出", async ({
    page,
    context,
  }) => {
    test.setTimeout(60_000);
    await installBlindTestMocks(page);
    await page.goto("/zh");
    const origin = await page.evaluate(() => window.location.origin);

    const collected: Record<
      "light" | "dark",
      {
        bg: string;
        fg: string;
        primary: string;
        ctaBg: string;
        ctaColor: string;
        startBtnBg: string;
        startBtnColor: string;
      }
    > = {
      light: {
        bg: "",
        fg: "",
        primary: "",
        ctaBg: "",
        ctaColor: "",
        startBtnBg: "",
        startBtnColor: "",
      },
      dark: {
        bg: "",
        fg: "",
        primary: "",
        ctaBg: "",
        ctaColor: "",
        startBtnBg: "",
        startBtnColor: "",
      },
    };

    for (const theme of ["light", "dark"] as const) {
      await context.addCookies([
        { name: "theme", value: theme, url: `${origin}/` },
      ]);

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/zh");
      await expect(page.locator("html")).toHaveClass(
        new RegExp(`\\b${theme}\\b`),
      );
      await expect(page.getByTestId("desktop-nav-blind-test")).toBeVisible();
      const cta = page.getByTestId("home-hero-blind-test-cta");
      await expect(cta).toBeVisible();
      await expectNoHorizontalOverflow(page, `首页 ${theme} 桌面`);

      const homeStyles = await page.evaluate(() => {
        const rootStyle = getComputedStyle(document.documentElement);
        const ctaEl = document.querySelector(
          '[data-testid="home-hero-blind-test-cta"]',
        );
        const ctaStyle = ctaEl ? getComputedStyle(ctaEl) : null;
        return {
          bg: rootStyle.getPropertyValue("--background").trim(),
          fg: rootStyle.getPropertyValue("--foreground").trim(),
          primary: rootStyle.getPropertyValue("--primary").trim(),
          ctaBg: ctaStyle?.backgroundColor ?? "",
          ctaColor: ctaStyle?.color ?? "",
        };
      });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/zh");
      await expect(page.getByTestId("home-hero-blind-test-cta")).toBeVisible();
      await expectNoHorizontalOverflow(page, `首页 ${theme} 移动`);

      await page.goto("/zh/blind-test");
      await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "画风盲测" }),
      ).toBeVisible();
      const shareButton = page.getByTestId("blind-test-share-btn");
      await expect(shareButton).toBeVisible();
      await expectNoHorizontalOverflow(page, `开始页 ${theme} 移动`);

      const startStyles = await page.evaluate(() => {
        const startEl = document.querySelector(
          '[data-testid="blind-test-start-btn"]',
        );
        const startStyle = startEl ? getComputedStyle(startEl) : null;
        const shareEl = document.querySelector(
          '[data-testid="blind-test-share-btn"]',
        );
        const shareStyle = shareEl ? getComputedStyle(shareEl) : null;
        return {
          startBtnBg: startStyle?.backgroundColor ?? "",
          startBtnColor: startStyle?.color ?? "",
          shareBg: shareStyle?.backgroundColor ?? "",
          shareColor: shareStyle?.color ?? "",
        };
      });
      expect(startStyles.shareBg.length).toBeGreaterThan(0);
      expect(startStyles.shareColor.length).toBeGreaterThan(0);

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/zh/blind-test");
      await expect(page.getByTestId("blind-test-start-btn")).toBeVisible();
      await expectNoHorizontalOverflow(page, `开始页 ${theme} 桌面`);

      collected[theme] = {
        ...homeStyles,
        startBtnBg: startStyles.startBtnBg,
        startBtnColor: startStyles.startBtnColor,
      };
    }

    for (const theme of ["light", "dark"] as const) {
      expect(collected[theme].bg.length).toBeGreaterThan(0);
      expect(collected[theme].fg.length).toBeGreaterThan(0);
      expect(collected[theme].primary.length).toBeGreaterThan(0);
      expect(collected[theme].ctaBg.length).toBeGreaterThan(0);
      expect(collected[theme].ctaColor.length).toBeGreaterThan(0);
      expect(collected[theme].startBtnBg.length).toBeGreaterThan(0);
      expect(collected[theme].startBtnColor.length).toBeGreaterThan(0);
    }
    expect(collected.light.bg).not.toBe(collected.dark.bg);
    expect(collected.light.fg).not.toBe(collected.dark.fg);
    expect(collected.light.primary).not.toBe(collected.dark.primary);
    expect(collected.light.ctaBg).not.toBe(collected.dark.ctaBg);
    expect(collected.light.startBtnBg).not.toBe(collected.dark.startBtnBg);
  });
});
