import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

import type {
  ChoiceNode,
  Entry,
  FileData,
  FileIndex,
  PromptNode,
  TagNode,
  TocNode,
} from "../lib/prompt-types";

const SEARCH_INPUT_SELECTOR = "[data-prompt-search-input]";
const ENTRY_LIST_SELECTOR = "[data-prompt-list]";
const ENTRY_SELECTOR = "[data-entry-id]";
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const CORE_ENTRY_COUNT = 66;

const TEST_USER = {
  id: "00000000-0000-4000-8000-000000000031",
  aud: "authenticated",
  role: "authenticated",
  email: "prompt-e2e@sds.lab",
  email_confirmed_at: "2026-01-01T00:00:00.000000Z",
  phone: "",
  confirmed_at: "2026-01-01T00:00:00.000000Z",
  last_sign_in_at: "2026-01-01T00:00:00.000000Z",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {
    email: "prompt-e2e@sds.lab",
    full_name: "Prompt E2E",
    name: "Prompt E2E",
  },
  identities: [],
  created_at: "2026-01-01T00:00:00.000000Z",
  updated_at: "2026-01-01T00:00:00.000000Z",
  is_anonymous: false,
};

function tag(
  text: string,
  weight = 1,
  extra: Partial<Omit<TagNode, "type" | "text" | "weight">> = {},
): TagNode {
  return { type: "tag", text, weight, ...extra };
}

function choice(
  weight: number,
  allowEmpty: boolean,
  options: PromptNode[][],
): ChoiceNode {
  return { type: "choice", weight, allow_empty: allowEmpty, options };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function simpleEntry(
  id: string,
  name: string,
  path: string[],
  tagTexts: string[],
): Entry {
  return {
    id,
    name,
    path,
    prompt: {
      base: tagTexts.map((text) => tag(text)),
      characters: [],
      comments: [],
    },
  };
}

function buildCoreData(): FileData {
  const entries: Entry[] = [];

  entries.push({
    id: "entry-basic",
    name: "Basic Weights and Choices",
    path: ["Chapter 1: Basics"],
    prompt: {
      base: [
        tag("masterpiece", 1.2, { comment: "Core quality tag" }),
        tag("best quality"),
        tag("custom_placeholder", 1, { placeholder: true }),
        choice(1, true, [
          [tag("blue hair")],
          [tag("red hair")],
          [tag("silver hair", 1.1)],
        ]),
        choice(1.2, false, [
          [tag("smile")],
          [tag("blush")],
        ]),
      ],
      characters: [],
      comments: ["Basic entry note"],
    },
  });

  entries.push({
    id: "entry-characters",
    name: "Multi Character Selection",
    path: ["Chapter 1: Basics"],
    prompt: {
      base: [tag("scenery")],
      characters: [
        {
          id: 1,
          tags: [
            tag("1girl"),
            choice(1, false, [[tag("long hair")], [tag("short hair")]]),
          ],
          notes: ["First character note"],
        },
        {
          id: 2,
          tags: [
            tag("1boy"),
            choice(1, true, [[tag("glasses")], [tag("hat")]]),
          ],
          notes: ["Second character note"],
        },
        { id: 3, tags: [tag("cat ears")], notes: [] },
        { id: 4, tags: [tag("tail")], notes: [] },
      ],
      comments: [],
    },
  });

  entries.push({
    id: "entry-search-name",
    name: "UniqueNameAlpha Entry",
    path: ["Chapter 1: Basics"],
    prompt: {
      base: [tag("unique_tag_beta"), tag("cyberpunk_neon_city")],
      characters: [],
      comments: [],
    },
  });

  const lightTags = ["warm light", "cool light", "rim light"];
  for (let i = 1; i <= 3; i += 1) {
    entries.push(
      simpleEntry(
        `entry-shared-${i}`,
        `Shared Marker ${i}`,
        ["Chapter 2: Lighting"],
        ["shared_marker", lightTags[i - 1]],
      ),
    );
  }

  for (let i = 1; i <= 15; i += 1) {
    entries.push(
      simpleEntry(
        `entry-ch2-${pad2(i)}`,
        `Lighting Note ${pad2(i)}`,
        ["Chapter 2: Lighting"],
        [`filler_ch2_${pad2(i)}`],
      ),
    );
  }

  for (let i = 1; i <= 8; i += 1) {
    entries.push(
      simpleEntry(
        `entry-ch3-far-${i}`,
        `Far Shot Entry ${i}`,
        ["Chapter 3: Composition", "Far Shot"],
        [`filler_far_${pad2(i)}`],
      ),
    );
  }

  for (let i = 1; i <= 5; i += 1) {
    entries.push(
      simpleEntry(
        `entry-ch3-ultra-${i}`,
        `Ultra Far Entry ${i}`,
        ["Chapter 3: Composition", "Far Shot", "Ultra Far"],
        [`filler_ultra_${pad2(i)}`],
      ),
    );
  }

  for (let i = 1; i <= 8; i += 1) {
    entries.push(
      simpleEntry(
        `entry-ch3-close-${i}`,
        `Close Shot Entry ${i}`,
        ["Chapter 3: Composition", "Close Shot"],
        [`filler_close_${pad2(i)}`],
      ),
    );
  }

  entries.push({
    id: "entry-nested-choice",
    name: "Nested Choice Independence",
    path: ["Chapter 3: Composition", "Close Shot"],
    prompt: {
      base: [
        choice(1, false, [
          [
            tag("style_a"),
            choice(1, true, [[tag("warm")], [tag("cool")]]),
          ],
          [
            tag("style_b"),
            choice(1, true, [[tag("day")], [tag("night")]]),
          ],
          [
            tag("style_c", 1, { comment: "Style C comment" }),
          ],
        ]),
        choice(1, true, [
          [
            tag("empty_parent_a"),
            choice(1, true, [[tag("nested_warm")], [tag("nested_cool")]]),
          ],
          [tag("empty_parent_b")],
        ]),
        choice(1, true, [
          [
            tag("depth1_a"),
            choice(1, false, [
              [
                tag("depth2_a"),
                choice(1, true, [[tag("depth3_a1")], [tag("depth3_a2")]]),
              ],
              [
                tag("depth2_b"),
                choice(1, true, [[tag("depth3_b1")], [tag("depth3_b2")]]),
              ],
            ]),
          ],
          [
            tag("depth1_b"),
            choice(1, true, [[tag("depth2_c")], [tag("depth2_d")]]),
          ],
        ]),
      ],
      characters: [],
      comments: [],
    },
  });

  for (let i = 1; i <= 23; i += 1) {
    const isLast = i === 23;
    entries.push(
      simpleEntry(
        isLast ? "entry-last" : `entry-ch4-${pad2(i)}`,
        isLast ? "Finale Last Entry" : `Finale Entry ${pad2(i)}`,
        ["Chapter 4: Finale"],
        [`filler_ch4_${pad2(i)}`],
      ),
    );
  }

  if (entries.length !== CORE_ENTRY_COUNT) {
    throw new Error(
      `Fixture must contain ${CORE_ENTRY_COUNT} entries, got ${entries.length}`,
    );
  }

  const toc: TocNode[] = [
    { title: "Chapter 1: Basics", level: 0 },
    { title: "Chapter 2: Lighting", level: 0 },
    {
      title: "Chapter 3: Composition",
      level: 0,
      children: [
        {
          title: "Far Shot",
          level: 1,
          children: [{ title: "Ultra Far", level: 2 }],
        },
        { title: "Close Shot", level: 1 },
      ],
    },
    { title: "Chapter 4: Finale", level: 0 },
  ];

  return { toc, entries };
}

function buildExtraData(): FileData {
  return {
    toc: [{ title: "Extra Chapter", level: 0 }],
    entries: [
      simpleEntry(
        "extra-entry-1",
        "Extra Codex Alpha",
        ["Extra Chapter"],
        ["extra_alpha_tag"],
      ),
      simpleEntry(
        "extra-entry-2",
        "Extra Codex Beta",
        ["Extra Chapter"],
        ["extra_beta_tag"],
      ),
    ],
  };
}

const PROMPT_INDEX: FileIndex = {
  files: [
    {
      id: "core",
      title: "Core Codex",
      filename: "core.json",
      entryCount: CORE_ENTRY_COUNT,
    },
    {
      id: "extra",
      title: "Extra Codex",
      filename: "extra.json",
      entryCount: 2,
    },
  ],
};

const CORE_DATA = buildCoreData();
const EXTRA_DATA = buildExtraData();

function resolveBaseUrl(baseURL: string | undefined): string {
  return baseURL ?? `http://localhost:${process.env.E2E_PORT ?? "3100"}`;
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

async function installAuthCookie(
  context: BrowserContext,
  baseURL: string | undefined,
): Promise<void> {
  const domain = new URL(resolveBaseUrl(baseURL)).hostname;
  const session = buildAuthSession();
  const value = `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`;
  await context.addCookies([
    {
      name: "sb-127-auth-token",
      value,
      domain,
      path: "/",
      httpOnly: false,
      secure: false,
      sameSite: "Lax",
    },
  ]);
}

/**
 * no-env webServer 的 layout 服务端 Supabase 客户端在缺少
 * RUN_MEDIA_GRANT_SECRET 时会回退为未登录；这里沿用同一份 session，
 * 通过 Supabase 的多标签页 BroadcastChannel 协议触发一次 SIGNED_IN，
 * 让浏览器端 AuthProvider 进入与真实登录一致的状态。
 */
async function announceBrowserSession(page: Page): Promise<void> {
  const session = buildAuthSession();
  await page.evaluate((value) => {
    const channel = new BroadcastChannel("sb-127-auth-token");
    channel.postMessage({ event: "SIGNED_IN", session: value });
    channel.close();
  }, session);
}

async function gotoLoggedInPrompts(
  page: Page,
  locale: "zh" | "en" = "zh",
): Promise<void> {
  await page.goto(`/${locale}/prompts`);
  const entry = page.locator(
    `${ENTRY_SELECTOR}[data-entry-id="entry-basic"]`,
  );
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (await entry.isVisible().catch(() => false)) {
      return;
    }
    await announceBrowserSession(page);
    await page.waitForTimeout(100);
  }
  await expect(entry).toBeVisible();
}

async function installPromptFixtures(
  page: Page,
  onIndexRequest?: () => boolean,
): Promise<void> {
  await page.route(
    /\/data\/prompts\/(index\.json|files\/[^/]+\.json)(\?.*)?$/,
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/data/prompts/index.json")) {
        if (onIndexRequest?.()) {
          await route.fulfill({
            status: 500,
            json: { error: "simulated index failure" },
          });
          return;
        }
        await route.fulfill({ status: 200, json: PROMPT_INDEX });
        return;
      }
      const fileMatch = url.pathname.match(
        /\/data\/prompts\/files\/([^/]+)\.json$/,
      );
      const fileId = fileMatch ? decodeURIComponent(fileMatch[1]) : "";
      if (fileId === "core") {
        await route.fulfill({ status: 200, json: CORE_DATA });
        return;
      }
      if (fileId === "extra") {
        await route.fulfill({ status: 200, json: EXTRA_DATA });
        return;
      }
      await route.fulfill({
        status: 404,
        json: { error: "fixture file not found" },
      });
    },
  );
}

async function openPromptBrowser(
  page: Page,
  context: BrowserContext,
  baseURL: string | undefined,
  options: { locale?: "zh" | "en"; login?: boolean; fixtures?: boolean } = {},
): Promise<void> {
  if (options.fixtures !== false) {
    await installPromptFixtures(page);
  }
  if (options.login !== false) {
    await installAuthCookie(context, baseURL);
  }
  await gotoLoggedInPrompts(page, options.locale ?? "zh");
}

function promptToolbar(page: Page): Locator {
  return page.locator("header").filter({
    has: page.locator(SEARCH_INPUT_SELECTOR),
  });
}

function searchInput(page: Page): Locator {
  return page.locator(SEARCH_INPUT_SELECTOR);
}

function searchToggle(page: Page): Locator {
  return promptToolbar(page).getByTestId("prompt-mobile-search-toggle");
}

async function openPromptSearch(page: Page): Promise<Locator> {
  const search = searchInput(page);
  if (!(await search.isVisible().catch(() => false))) {
    const toggle = searchToggle(page);
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(search).toBeVisible();
  }
  return search;
}

async function fillPromptSearch(
  page: Page,
  value: string,
): Promise<Locator> {
  const search = await openPromptSearch(page);
  await search.fill(value);
  return search;
}

function tocTrigger(page: Page): Locator {
  return promptToolbar(page)
    .getByRole("button", {
      name: /目录|table of contents|contents|\btoc\b/i,
    })
    .first();
}

function settingsTrigger(page: Page): Locator {
  return promptToolbar(page)
    .getByRole("button", { name: /设置|settings/i })
    .first();
}

function codexCombobox(page: Page): Locator {
  return page
    .getByRole("combobox")
    .filter({ hasText: /Core Codex|Extra Codex/ })
    .first();
}

function modelCombobox(page: Page): Locator {
  return page
    .getByRole("combobox")
    .filter({ hasText: /ComfyUI|NovelAI/ })
    .first();
}

function clearSearchButton(page: Page): Locator {
  return page
    .getByRole("button", { name: /清除|清空|clear/i })
    .first();
}

function entryCard(page: Page, entryId: string): Locator {
  return page.locator(`${ENTRY_SELECTOR}[data-entry-id="${entryId}"]`);
}

async function boxOf(locator: Locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `expected visible bounding box for ${String(locator)}`).not.toBeNull();
  return box!;
}

async function expectTouchTarget(
  locator: Locator,
  options: { maxWidth?: number } = {},
): Promise<void> {
  const box = await boxOf(locator);
  expect(box.height, "touch target height").toBeGreaterThanOrEqual(42);
  expect(box.height, "touch target height").toBeLessThanOrEqual(56);
  expect(box.width, "touch target width").toBeGreaterThanOrEqual(42);
  if (options.maxWidth !== undefined) {
    expect(box.width, "touch target width").toBeLessThanOrEqual(options.maxWidth);
  }
}

async function centerY(locator: Locator): Promise<number> {
  const box = await boxOf(locator);
  return box.y + box.height / 2;
}

async function expectSameRow(
  locators: Locator[],
  maxDelta = 16,
): Promise<number[]> {
  const centers: number[] = [];
  for (const locator of locators) {
    centers.push(await centerY(locator));
  }
  expect(
    Math.max(...centers) - Math.min(...centers),
    "controls should share the same toolbar row",
  ).toBeLessThanOrEqual(maxDelta);
  return centers;
}

async function expectNoPageOverflow(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      { message: "page should not scroll horizontally" },
    )
    .toBeLessThanOrEqual(1);
}

async function expectWithinViewport(
  locator: Locator,
  viewport: { width: number; height: number },
): Promise<void> {
  const box = await boxOf(locator);
  expect(box.x, "control left edge inside viewport").toBeGreaterThanOrEqual(-1);
  expect(
    box.x + box.width,
    "control right edge inside viewport",
  ).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y, "control top edge inside viewport").toBeGreaterThanOrEqual(-1);
  expect(
    box.y + box.height,
    "control bottom edge inside viewport",
  ).toBeLessThanOrEqual(viewport.height + 1);
}

async function expectFocused(locator: Locator): Promise<void> {
  await expect
    .poll(() => locator.evaluate((el) => el === document.activeElement))
    .toBe(true);
}

async function selectComboboxOption(
  page: Page,
  combo: Locator,
  optionText: string,
): Promise<void> {
  await combo.click();
  const option = page.getByRole("option", { name: optionText, exact: true });
  await expect(option).toBeVisible();
  await option.click();
  await expect(combo).toContainText(optionText);
}

async function chooseOptionInScope(
  page: Page,
  scope: Locator,
  target: RegExp,
  current?: RegExp,
): Promise<void> {
  for (const role of ["button", "radio", "tab", "menuitemradio"] as const) {
    const control = scope.getByRole(role, { name: target }).first();
    if (await control.isVisible().catch(() => false)) {
      await control.click();
      return;
    }
  }

  const byText = scope.getByText(target).first();
  if (await byText.isVisible().catch(() => false)) {
    await byText.click();
    return;
  }

  if (current) {
    const comboboxes = scope.getByRole("combobox");
    const count = await comboboxes.count();
    for (let i = 0; i < count; i += 1) {
      const combo = comboboxes.nth(i);
      if (!(await combo.isVisible().catch(() => false))) continue;
      const text = ((await combo.textContent()) ?? "").trim();
      if (current.test(text)) {
        await combo.click();
        const option = page.getByRole("option", { name: target }).first();
        await expect(option).toBeVisible();
        await option.click();
        return;
      }
    }

    // Toggle-style controls (for example a single badge showing the current
    // mode): clicking the current value flips it to the target value.
    for (const role of ["button", "radio", "tab", "menuitemradio"] as const) {
      const currentControl = scope.getByRole(role, { name: current }).first();
      if (await currentControl.isVisible().catch(() => false)) {
        await currentControl.click();
        await expect(scope.getByText(target).first()).toBeVisible();
        return;
      }
    }
    const currentText = scope.getByText(current).first();
    if (await currentText.isVisible().catch(() => false)) {
      await currentText.click();
      await expect(scope.getByText(target).first()).toBeVisible();
      return;
    }
  }

  throw new Error(
    `Could not find option control for ${String(target)} in scope`,
  );
}

async function closeDialogWithButton(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog");
  const closeButton = dialog
    .getByRole("button", { name: /关闭|close/i })
    .first();
  await expect(closeButton).toBeVisible();
  await closeButton.click();
  await expect(dialog).toBeHidden();
}

async function collectVisibleCopy(scope: Locator): Promise<string[]> {
  return scope.evaluate((root) => {
    const values: string[] = [];
    const visit = (el: Element) => {
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.opacity === "0"
      ) {
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        return;
      }
      for (const attr of ["aria-label", "title", "placeholder", "alt"]) {
        const value = el.getAttribute(attr);
        if (value && value.trim()) values.push(value.trim());
      }
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = child.textContent?.trim();
          if (text) values.push(text);
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          visit(child as Element);
        }
      }
    };
    visit(root);
    return values;
  });
}

async function expectNoHardcodedChinese(scope: Locator): Promise<void> {
  const strings = await collectVisibleCopy(scope);
  const offenders = strings.filter((value) => CJK_RE.test(value));
  expect(
    offenders,
    `unexpected Chinese UI copy: ${offenders.join(" | ")}`,
  ).toEqual([]);
}

async function visualSignature(entry: Locator): Promise<string> {
  return entry.evaluate((root) => {
    const elements = [
      root,
      ...Array.from(root.querySelectorAll("*")).slice(0, 120),
    ] as HTMLElement[];
    return elements
      .map((el) => {
        const style = window.getComputedStyle(el);
        return [
          style.backgroundColor,
          style.borderColor,
          style.borderWidth,
          style.boxShadow,
          style.outlineColor,
          style.outlineStyle,
          style.outlineWidth,
          style.color,
        ].join("|");
      })
      .join(";");
  });
}

async function clickCopyAndExpectSuccess(
  page: Page,
  entry: Locator,
  expectedText: string,
): Promise<void> {
  const copyButton = entry
    .getByRole("button", { name: /复制|copy/i })
    .first();
  await copyButton.scrollIntoViewIfNeeded();
  await expect(copyButton).toBeVisible();
  await copyButton.click();
  await expect(
    page
      .getByText(/已复制|复制成功|prompt copied|copied/i)
      .first(),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(expectedText);
}

async function findBottomLeftFloatingButtons(page: Page) {
  return page.evaluate(() => {
    const vh = window.innerHeight;
    const results: Array<{
      text: string;
      left: number;
      top: number;
      width: number;
      height: number;
    }> = [];
    for (const el of Array.from(
      document.querySelectorAll<HTMLElement>('button, [role="button"]'),
    )) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const style = window.getComputedStyle(el);
      if (
        style.visibility === "hidden" ||
        style.display === "none" ||
        style.opacity === "0"
      ) {
        continue;
      }
      if (rect.left < 90 && rect.bottom > vh - 110 && rect.top > vh - 180) {
        results.push({
          text: (
            el.innerText ||
            el.getAttribute("aria-label") ||
            el.getAttribute("title") ||
            ""
          ).trim(),
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        });
      }
    }
    return results;
  });
}

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "isMobile is only supported in Chromium",
);

test.describe("task 31: mobile prompt codex", () => {
  test.describe("unauthenticated gate and short screens", () => {
    test("zh login gate stays readable and reachable without leaking prompt data at 320x568 and 844x390", async ({
      page,
    }) => {
      await installPromptFixtures(page);
      const viewports = [
        { width: 320, height: 568 },
        { width: 844, height: 390 },
      ];
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        await page.goto("/zh/prompts");

        await expect(
          page.getByRole("heading", { name: "登录以浏览提示词法典" }),
        ).toBeVisible();
        const footer = page.locator('[data-site-footer="true"]');
        if (viewport.width < 768) {
          await expect(footer).toBeHidden();
        } else {
          await expect(footer).toBeVisible();
        }
        await expect(
          page.getByText(
            "登录后可浏览结构化提示词标签，选择并复制用于 NovelAI 和 ComfyUI 图像生成。",
          ),
        ).toBeVisible();
        const loginButton = page
          .getByRole("button", { name: "登录 / 注册" })
          .first();
        await loginButton.scrollIntoViewIfNeeded();
        await expect(loginButton).toBeVisible();
        await expectWithinViewport(loginButton, viewport);

        await expect(page.locator(ENTRY_SELECTOR)).toHaveCount(0);
        await expect(page.locator(SEARCH_INPUT_SELECTOR)).toHaveCount(0);
        await expect(
          page.getByText("Basic Weights and Choices"),
        ).toHaveCount(0);
        await expect(page.getByText("Core Codex")).toHaveCount(0);
        await expectNoPageOverflow(page);
      }
    });

    test("en login gate stays readable and reachable at 320x568 and 844x390", async ({
      page,
    }) => {
      await installPromptFixtures(page);
      const viewports = [
        { width: 320, height: 568 },
        { width: 844, height: 390 },
      ];
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        await page.goto("/en/prompts");

        await expect(
          page.getByRole("heading", {
            name: "Sign in to browse the Prompt Codex",
          }),
        ).toBeVisible();
        await expect(
          page.getByText(
            "Sign in to browse structured prompt tags, select and copy for NovelAI and ComfyUI image generation.",
          ),
        ).toBeVisible();
        const loginButton = page
          .getByRole("button", { name: "Sign in / Register" })
          .first();
        await loginButton.scrollIntoViewIfNeeded();
        await expect(loginButton).toBeVisible();
        await expectWithinViewport(loginButton, viewport);

        await expect(page.locator(ENTRY_SELECTOR)).toHaveCount(0);
        await expect(page.locator(SEARCH_INPUT_SELECTOR)).toHaveCount(0);
        await expect(
          page.getByText("Basic Weights and Choices"),
        ).toHaveCount(0);
        await expect(page.getByText("Core Codex")).toHaveCount(0);
        await expectNoPageOverflow(page);
      }
    });
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ] as const) {
    test.describe(`single-row toolbar at ${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test("keeps a compact single-row toolbar, expands search on demand and switches codex", async ({
        page,
        context,
        baseURL,
      }) => {
        await openPromptBrowser(page, context, baseURL);
        await expect(page.locator('[data-site-footer="true"]')).toBeHidden();

        const tocButton = tocTrigger(page);
        const search = searchInput(page);
        const toggle = searchToggle(page);
        const settingsButton = settingsTrigger(page);
        const codexSelect = codexCombobox(page);
        const modelSelect = modelCombobox(page);

        await expect(page.locator(SEARCH_INPUT_SELECTOR)).toHaveCount(1);
        await expect(tocButton).toBeVisible();
        await expect(toggle).toBeVisible();
        await expect(settingsButton).toBeVisible();
        await expect(search).toBeHidden();
        await expect(modelSelect).toBeHidden();

        const firstRowCenters = await expectSameRow([
          tocButton,
          codexSelect,
          toggle,
          settingsButton,
        ]);
        const headerBox = await boxOf(promptToolbar(page));
        expect(
          headerBox.height,
          "collapsed mobile toolbar should stay a single compact row",
        ).toBeLessThanOrEqual(56);
        expect(headerBox.height).toBeGreaterThanOrEqual(44);

        await expectTouchTarget(tocButton, { maxWidth: 56 });
        await expectTouchTarget(toggle, { maxWidth: 56 });
        await expectTouchTarget(settingsButton, { maxWidth: 56 });
        await expectTouchTarget(codexSelect);
        await expectWithinViewport(tocButton, viewport);
        await expectWithinViewport(toggle, viewport);
        await expectWithinViewport(settingsButton, viewport);
        await expectWithinViewport(codexSelect, viewport);
        await expectNoPageOverflow(page);

        await page.evaluate(() => {
          const active = document.activeElement;
          if (active instanceof HTMLElement) active.blur();
        });
        await page.keyboard.press("/");
        await expect(search).toBeVisible();
        await expectFocused(search);

        await search.fill("shared_marker");
        const nextButton = page
          .getByRole("button", { name: /下一个匹配|next match/i })
          .first();
        const prevButton = page
          .getByRole("button", { name: /上一个匹配|previous match/i })
          .first();
        const clearButton = clearSearchButton(page);

        await nextButton.click();
        await expect(page.getByText("1/3", { exact: true })).toBeVisible();
        const countLabel = page.getByText("1/3", { exact: true }).first();

        const searchRowCenters = await expectSameRow([
          search,
          nextButton,
          prevButton,
          countLabel,
        ]);
        expect(
          Math.min(...searchRowCenters),
          "search controls stay on the expanded row below the main row",
        ).toBeGreaterThan(Math.max(...firstRowCenters) + 20);

        await expectTouchTarget(nextButton, { maxWidth: 56 });
        await expectTouchTarget(prevButton, { maxWidth: 56 });
        await expectTouchTarget(clearButton, { maxWidth: 56 });
        await expectWithinViewport(search, viewport);
        await expectWithinViewport(clearButton, viewport);
        await expectWithinViewport(nextButton, viewport);
        await expectWithinViewport(prevButton, viewport);
        await expectNoPageOverflow(page);

        await clearButton.click();
        await expect(search).toHaveValue("");
        await expect(search).toBeHidden();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(
          (await boxOf(promptToolbar(page))).height,
          "clearing search collapses the toolbar back to one row",
        ).toBeLessThanOrEqual(56);

        await selectComboboxOption(page, codexSelect, "Extra Codex");
        await expect(
          page.getByText("Extra Codex Alpha", { exact: true }),
        ).toBeVisible();
        await expect(entryCard(page, "entry-basic")).toHaveCount(0);
        await expectNoPageOverflow(page);
      });
    });
  }

  test.describe("mobile settings drawer at 390x844", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("opens without hover, applies scope/mode/weight changes, and restores focus on close", async ({
      page,
      context,
      baseURL,
    }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await openPromptBrowser(page, context, baseURL);
      const settingsButton = settingsTrigger(page);
      await expect(settingsButton).toBeVisible();
      const dialog = page.getByRole("dialog");

      await settingsButton.click();
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("group", { name: /目标模型|target model/i }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "ComfyUI", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        dialog.getByText(/平方|squared|weight²/i).first(),
      ).toBeVisible();
      await expect(dialog.getByText(/^(默认|default)$/i).first()).toBeVisible();
      await expect(dialog.getByText(/^(全部|all)$/i).first()).toBeVisible();
      await expect(dialog.getByText(/^(精确|exact)$/i).first()).toBeVisible();
      await expectNoPageOverflow(page);

      await chooseOptionInScope(
        page,
        dialog,
        /^(名称|name)$/i,
        /^(全部|all)$/i,
      );
      await closeDialogWithButton(page);
      await expectFocused(settingsButton);

      await fillPromptSearch(page, "unique_tag_beta");
      await expect(
        page.getByText(/无匹配结果|no results/i).first(),
      ).toBeVisible();
      await expect(entryCard(page, "entry-search-name")).toHaveCount(0);

      await settingsButton.click();
      await expect(dialog).toBeVisible();
      await chooseOptionInScope(
        page,
        dialog,
        /^(标签|tag)$/i,
        /^(名称|name)$/i,
      );
      await closeDialogWithButton(page);
      await expectFocused(settingsButton);
      await expect(entryCard(page, "entry-search-name")).toBeVisible();

      await searchInput(page).fill("cybneon");
      await expect(
        page.getByText(/无匹配结果|no results/i).first(),
      ).toBeVisible();

      await settingsButton.click();
      await expect(dialog).toBeVisible();
      await chooseOptionInScope(
        page,
        dialog,
        /^(模糊|fuzzy)$/i,
        /^(精确|exact)$/i,
      );
      await closeDialogWithButton(page);
      await expectFocused(settingsButton);
      await expect(entryCard(page, "entry-search-name")).toBeVisible();

      await settingsButton.click();
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByText(/平方|squared|weight²/i).first(),
      ).toBeVisible();
      await chooseOptionInScope(
        page,
        dialog,
        /^anima$/i,
        /^(默认|default)$/i,
      );
      await closeDialogWithButton(page);
      await expectFocused(settingsButton);

      const clearButton = clearSearchButton(page);
      await clearButton.click();
      await expect(searchInput(page)).toHaveValue("");
      await expect(searchInput(page)).toBeHidden();
      await expect(entryCard(page, "entry-basic")).toBeVisible();

      await clickCopyAndExpectSuccess(
        page,
        entryCard(page, "entry-basic"),
        "(masterpiece:1.44), best quality, custom_placeholder, (smile:1.44)",
      );
      await expectNoPageOverflow(page);
    });
  });

  test.describe("mobile TOC drawer and search navigation at 390x844", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("catalog opens from the first row, navigates, expands children, restores focus, and supports match navigation", async ({
      page,
      context,
      baseURL,
    }) => {
      await openPromptBrowser(page, context, baseURL);

      const floatingButtons = await findBottomLeftFloatingButtons(page);
      expect(
        floatingButtons,
        "no floating button should cover the bottom-left Toaster area",
      ).toEqual([]);

      const trigger = tocTrigger(page);
      await expect(trigger).toBeVisible();
      await expectTouchTarget(trigger, { maxWidth: 56 });
      const triggerBox = await boxOf(trigger);
      expect(triggerBox.y).toBeLessThan(120);
      await expectNoPageOverflow(page);

      const dialog = page.getByRole("dialog");
      const ensureTocOpen = async () => {
        if (!(await dialog.isVisible().catch(() => false))) {
          await trigger.click();
          await expect(dialog).toBeVisible();
        }
        return dialog;
      };

      let tocDialog = await ensureTocOpen();
      const finaleNode = tocDialog
        .getByRole("button", { name: /Chapter 4: Finale/i })
        .first();
      const finaleBox = await boxOf(finaleNode);
      expect(finaleBox.height).toBeGreaterThanOrEqual(42);
      const farShotNode = tocDialog
        .getByRole("button", { name: /Far Shot/i })
        .first();
      const farShotBox = await boxOf(farShotNode);
      expect(farShotBox.height).toBeGreaterThanOrEqual(42);

      await farShotNode.click();
      await page.waitForTimeout(350);
      tocDialog = await ensureTocOpen();
      await expect(
        tocDialog.getByRole("button", { name: /Ultra Far/i }).first(),
      ).toBeVisible();
      await expectNoPageOverflow(page);

      tocDialog = await ensureTocOpen();
      await tocDialog
        .getByRole("button", { name: /Far Shot/i })
        .first()
        .click();
      await page.waitForTimeout(350);
      tocDialog = await ensureTocOpen();
      await expect(
        tocDialog.getByRole("button", { name: /Ultra Far/i }),
      ).toHaveCount(0);
      await expectNoPageOverflow(page);

      await tocDialog
        .getByRole("button", { name: /Chapter 4: Finale/i })
        .first()
        .click();
      await expect(dialog).toBeHidden();
      await expect(
        page.locator(`${ENTRY_SELECTOR}[data-entry-id="entry-ch4-01"]`),
      ).toBeVisible();
      await expect(
        page.locator('[data-section-title="Chapter 4: Finale"]'),
      ).toBeVisible();

      await trigger.click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expectFocused(trigger);

      const search = await fillPromptSearch(page, "shared_marker");
      const nextButton = page
        .getByRole("button", { name: /下一个匹配|next match/i })
        .first();
      const prevButton = page
        .getByRole("button", { name: /上一个匹配|previous match/i })
        .first();

      const sharedOne = entryCard(page, "entry-shared-1");
      const sharedTwo = entryCard(page, "entry-shared-2");
      await expect(sharedOne).toBeVisible();
      await expect(sharedTwo).toBeAttached();
      const beforeSharedOne = await visualSignature(sharedOne);
      const beforeSharedTwo = await visualSignature(sharedTwo);

      await nextButton.click();
      await expect(page.getByText("1/3", { exact: true })).toBeVisible();
      await expect(
        sharedOne.locator('[data-highlighted="true"]').first(),
      ).toBeVisible();
      await expect
        .poll(async () => (await visualSignature(sharedOne)) !== beforeSharedOne)
        .toBe(true);

      await nextButton.click();
      await expect(page.getByText("2/3", { exact: true })).toBeVisible();
      await expect(sharedTwo).toBeVisible();
      await expect(
        sharedTwo.locator('[data-highlighted="true"]').first(),
      ).toBeVisible();
      await expect(
        sharedOne.locator('[data-highlighted="true"]'),
      ).toHaveCount(0);
      await expect
        .poll(async () => (await visualSignature(sharedTwo)) !== beforeSharedTwo)
        .toBe(true);

      await prevButton.click();
      await expect(page.getByText("1/3", { exact: true })).toBeVisible();
      await prevButton.click();
      await expect(page.getByText("3/3", { exact: true })).toBeVisible();
      await nextButton.click();
      await expect(page.getByText("1/3", { exact: true })).toBeVisible();

      await search.fill("zzz_no_match_zzz");
      await expect(
        page.getByText(/无匹配结果|no results/i).first(),
      ).toBeVisible();

      const clearButton = clearSearchButton(page);
      await clearButton.click();
      await expect(search).toHaveValue("");
      await expect(search).toBeHidden();
      await expect(entryCard(page, "entry-basic")).toBeVisible();
    });

    test("supports real tap interactions and 44px close buttons for settings, TOC and choice dialogs", async ({
      page,
      context,
      baseURL,
    }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await openPromptBrowser(page, context, baseURL);

      const tocButton = tocTrigger(page);
      const settingsButton = settingsTrigger(page);

      await settingsButton.tap();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      let closeButton = dialog
        .getByRole("button", { name: /关闭|close/i })
        .first();
      await expectTouchTarget(closeButton);
      await closeButton.tap();
      await expect(dialog).toBeHidden();

      await tocButton.tap();
      await expect(dialog).toBeVisible();
      closeButton = dialog.getByRole("button", { name: /关闭|close/i }).first();
      await expectTouchTarget(closeButton);
      await closeButton.tap();
      await expect(dialog).toBeHidden();

      await tocButton.tap();
      await expect(dialog).toBeVisible();
      const basicsButton = dialog
        .getByRole("button", { name: /Chapter 1: Basics/i })
        .first();
      await expect(basicsButton).toBeVisible();
      await basicsButton.tap();
      await expect(dialog).toBeHidden();
      await expect(entryCard(page, "entry-basic")).toBeVisible();

      const basic = entryCard(page, "entry-basic");
      const viewAllButton = basic
        .getByRole("button", {
          name: /查看全部|查看所有|view all|all options|show all/i,
        })
        .first();
      await viewAllButton.scrollIntoViewIfNeeded();
      await viewAllButton.tap();
      await expect(dialog).toBeVisible();
      closeButton = dialog.getByRole("button", { name: /关闭|close/i }).first();
      await page.waitForTimeout(150);
      await expectTouchTarget(closeButton);
      await closeButton.tap();
      await expect(dialog).toBeHidden();

      const copyButton = basic
        .getByRole("button", { name: /复制|copy/i })
        .first();
      await copyButton.scrollIntoViewIfNeeded();
      await copyButton.tap();
      await expect(
        page.getByText(/已复制|复制成功|prompt copied|copied/i).first(),
      ).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(
          "(masterpiece:1.20), best quality, custom_placeholder, (smile:1.20)",
        );
      await expectNoPageOverflow(page);
    });

    test("ignores Enter during IME composition and advances matches on real Enter", async ({
      page,
      context,
      baseURL,
    }) => {
      await openPromptBrowser(page, context, baseURL);
      const search = await fillPromptSearch(page, "shared_marker");
      await expect(page.getByText("3", { exact: true }).first()).toBeVisible();
      await search.focus();
      await search.evaluate((el) => {
        el.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
            isComposing: true,
          }),
        );
      });
      await expect(page.getByText("1/3", { exact: true })).toHaveCount(0);
      await expect(page.getByText("3", { exact: true }).first()).toBeVisible();
      await search.press("Enter");
      await expect(page.getByText("1/3", { exact: true })).toBeVisible();
    });
  });

  test.describe("mobile choice, character tabs and formatted copy at 390x844", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("edits choices via dropdown, dialog click/keyboard, character tabs, and copies formatted prompts", async ({
      page,
      context,
      baseURL,
    }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await openPromptBrowser(page, context, baseURL);

      const basic = entryCard(page, "entry-basic");
      await expect(basic).toBeVisible();
      const basicChoices = basic.getByRole("combobox");
      await expect(basicChoices).toHaveCount(2);
      const hairChoice = basicChoices.nth(0);
      const expressionChoice = basicChoices.nth(1);

      await hairChoice.click();
      await page.getByRole("option", { name: /^blue hair$/ }).click();
      await expect(hairChoice).toContainText("blue hair");

      await expressionChoice.click();
      await page.getByRole("option", { name: /^blush$/ }).click();
      await expect(expressionChoice).toContainText("blush");

      const viewAllButtons = basic.getByRole("button", {
        name: /查看全部|查看所有|view all|all options|show all/i,
      });
      await expect(viewAllButtons).toHaveCount(2);
      const hairViewAll = viewAllButtons.nth(0);

      const dialog = page.getByRole("dialog");
      await hairViewAll.click();
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText("red hair", { exact: true })).toBeVisible();
      await dialog.getByText("red hair", { exact: true }).click();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expectFocused(hairViewAll);
      await expect(hairChoice).toContainText("red hair");

      await hairViewAll.click();
      await expect(dialog).toBeVisible();
      let reachedNone = false;
      for (let i = 0; i < 30; i += 1) {
        await page.keyboard.press("Tab");
        const focused = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          return {
            text: (el?.innerText ?? el?.textContent ?? "").trim(),
            label: el?.getAttribute("aria-label") ?? "",
          };
        });
        if (/不添加|don't add|\bnone\b/i.test(`${focused.text} ${focused.label}`)) {
          reachedNone = true;
          break;
        }
      }
      expect(
        reachedNone,
        "Tab should reach the (不添加) option inside the all-options dialog",
      ).toBe(true);
      await page.keyboard.press("Enter");
      await page.keyboard.press("Space");
      await closeDialogWithButton(page);
      await expectFocused(hairViewAll);
      await expect(hairChoice).toContainText(/不添加|\bnone\b|don't add/i);

      await hairViewAll.click();
      await expect(dialog).toBeVisible();
      await dialog.getByText("blue hair", { exact: true }).click();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expectFocused(hairViewAll);
      await expect(hairChoice).toContainText("blue hair");
      await expect(expressionChoice).toContainText("blush");

      const characters = entryCard(page, "entry-characters");
      await characters.scrollIntoViewIfNeeded();
      await expect(characters).toBeVisible();
      const tabs = characters.getByRole("tab");
      await expect(tabs).toHaveCount(4);
      for (let i = 1; i <= 4; i += 1) {
        const tab = characters
          .getByRole("tab", { name: new RegExp(`角色 ${i}|Character ${i}`, "i") })
          .first();
        await expect(tab).toBeVisible();
        const tabBox = await boxOf(tab);
        expect(tabBox.height).toBeGreaterThanOrEqual(42);
        expect(tabBox.width).toBeGreaterThanOrEqual(42);
        expect(tabBox.x).toBeGreaterThanOrEqual(-1);
        expect(tabBox.x + tabBox.width).toBeLessThanOrEqual(390 + 1);
      }
      await expectNoPageOverflow(page);

      await characters
        .getByRole("tab", { name: /角色 2|Character 2/i })
        .first()
        .click();
      await expect(characters.getByText("1boy", { exact: true })).toBeVisible();
      const charTwoChoice = characters.getByRole("combobox").first();
      await expect(charTwoChoice).toBeVisible();
      await charTwoChoice.click();
      await page.getByRole("option", { name: /^hat$/ }).click();
      await expect(charTwoChoice).toContainText("hat");

      await characters
        .getByRole("tab", { name: /角色 1|Character 1/i })
        .first()
        .click();
      await expect(characters.getByText("1girl", { exact: true })).toBeVisible();
      const charOneChoice = characters.getByRole("combobox").first();
      await expect(charOneChoice).toBeVisible();
      await charOneChoice.click();
      await page.getByRole("option", { name: /^short hair$/ }).click();
      await expect(charOneChoice).toContainText("short hair");

      const settingsButton = settingsTrigger(page);

      await clickCopyAndExpectSuccess(
        page,
        basic,
        "(masterpiece:1.20), best quality, custom_placeholder, blue hair, (blush:1.20)",
      );

      await settingsButton.click();
      const settingsDialog = page.getByRole("dialog");
      await expect(settingsDialog).toBeVisible();
      await chooseOptionInScope(
        page,
        settingsDialog,
        /^anima$/i,
        /^(默认|default)$/i,
      );
      await closeDialogWithButton(page);
      await expectFocused(settingsButton);

      await clickCopyAndExpectSuccess(
        page,
        basic,
        "(masterpiece:1.44), best quality, custom_placeholder, blue hair, (blush:1.44)",
      );

      await settingsButton.click();
      await expect(settingsDialog).toBeVisible();
      const novelAiButton = settingsDialog.getByRole("button", {
        name: "NovelAI",
        exact: true,
      });
      await novelAiButton.click();
      await expect(novelAiButton).toHaveAttribute("aria-pressed", "true");
      await expect(
        settingsDialog.getByText(/仅适用于 ComfyUI|only applies to ComfyUI/i),
      ).toBeVisible();
      await closeDialogWithButton(page);
      await expectFocused(settingsButton);

      await clickCopyAndExpectSuccess(
        page,
        basic,
        "1.20::masterpiece::, best quality, custom_placeholder, blue hair, 1.20::blush::",
      );

      await characters.scrollIntoViewIfNeeded();
      await clickCopyAndExpectSuccess(
        page,
        characters,
        "scenery | 1girl, short hair | 1boy, hat | cat ears | tail",
      );

      await settingsButton.click();
      await expect(settingsDialog).toBeVisible();
      const comfyUiButton = settingsDialog.getByRole("button", {
        name: "ComfyUI",
        exact: true,
      });
      await comfyUiButton.click();
      await expect(comfyUiButton).toHaveAttribute("aria-pressed", "true");
      await chooseOptionInScope(
        page,
        settingsDialog,
        /^(默认|default)$/i,
        /^anima$/i,
      );
      await closeDialogWithButton(page);
      await expectFocused(settingsButton);

      await characters.scrollIntoViewIfNeeded();
      await clickCopyAndExpectSuccess(
        page,
        characters,
        [
          "scenery",
          "Character 1: 1girl, short hair",
          "Character 2: 1boy, hat",
          "Character 3: cat ears",
          "Character 4: tail",
        ].join("\n"),
      );
    });

    test("keeps nested choice drafts isolated across parent options and matches allow_empty default state", async ({
      page,
      context,
      baseURL,
    }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await openPromptBrowser(page, context, baseURL);

      const basic = entryCard(page, "entry-basic");
      await expect(basic).toBeVisible();
      const hairViewAll = basic
        .getByRole("button", {
          name: /查看全部|查看所有|view all|all options|show all/i,
        })
        .first();
      await hairViewAll.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const noneOption = dialog
        .locator('button[aria-pressed="true"]')
        .filter({ hasText: /不添加|don't add/i })
        .first();
      await expect(noneOption).toBeVisible();
      await expect(
        noneOption.getByText(/已选中|selected/i).first(),
      ).toBeVisible();
      await closeDialogWithButton(page);
      await expect(dialog).toBeHidden();

      await fillPromptSearch(page, "Nested Choice Independence");
      const nested = entryCard(page, "entry-nested-choice");
      await expect(nested).toBeVisible();

      const outerChoice = nested.getByRole("combobox").first();
      await outerChoice.click();
      await page.getByRole("option", { name: /^style_a$/ }).click();
      await expect(outerChoice).toContainText("style_a");
      const inlineNestedChoice = nested.getByRole("combobox").nth(1);
      await expect(inlineNestedChoice).toBeVisible();
      await inlineNestedChoice.click();
      await page.getByRole("option", { name: /^cool$/ }).click();
      await expect(inlineNestedChoice).toContainText("cool");

      const nestedViewAll = nested
        .getByRole("button", {
          name: /查看全部|查看所有|view all|all options|show all/i,
        })
        .first();
      await nestedViewAll.click();
      await expect(dialog).toBeVisible();

      const optionOneButton = dialog
        .getByRole("button", { name: /^(选项 1|Option 1)$/i })
        .first();
      const optionTwoButton = dialog
        .getByRole("button", { name: /^(选项 2|Option 2)$/i })
        .first();
      await expect(optionOneButton).toHaveAttribute("aria-pressed", "true");
      await expect(optionTwoButton).toHaveAttribute("aria-pressed", "false");
      const optionOneCard = optionOneButton.locator("xpath=../..");
      const optionTwoCard = optionTwoButton.locator("xpath=../..");
      const optionOneNestedChoice = optionOneCard
        .getByRole("combobox")
        .first();
      await expect(optionOneNestedChoice).toContainText("cool");

      const optionTwoNestedChoice = optionTwoCard
        .getByRole("combobox")
        .first();
      await optionTwoNestedChoice.click();
      await page.getByRole("option", { name: /^night$/ }).click();
      await expect(optionTwoNestedChoice).toContainText("night");

      await expect(optionOneButton).toHaveAttribute("aria-pressed", "true");
      await expect(optionTwoButton).toHaveAttribute("aria-pressed", "false");
      await expect(optionOneNestedChoice).toContainText("cool");

      await closeDialogWithButton(page);
      await expect(dialog).toBeHidden();
      await expect(outerChoice).toContainText("style_a");
      await expect(inlineNestedChoice).toContainText("cool");
      await clickCopyAndExpectSuccess(page, nested, "style_a, cool");

      await nestedViewAll.click();
      await expect(dialog).toBeVisible();
      const optionTwoButtonAgain = dialog
        .getByRole("button", { name: /^(选项 2|Option 2)$/i })
        .first();
      await optionTwoButtonAgain.click();
      await expect(optionTwoButtonAgain).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await closeDialogWithButton(page);
      await expect(dialog).toBeHidden();
      await clickCopyAndExpectSuccess(page, nested, "style_b, night");

      await outerChoice.click();
      await page.getByRole("option", { name: /^style_a$/ }).click();
      await expect(outerChoice).toContainText("style_a");
      const restoredNestedChoice = nested.getByRole("combobox").nth(1);
      await expect(restoredNestedChoice).toContainText("cool");
      await clickCopyAndExpectSuccess(page, nested, "style_a, cool");
      await expectNoPageOverflow(page);
    });

    test("keeps nested selections on reselect, allow_empty toggles and popover clicks", async ({
      page,
      context,
      baseURL,
    }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await openPromptBrowser(page, context, baseURL);

      await fillPromptSearch(page, "Nested Choice Independence");
      const nested = entryCard(page, "entry-nested-choice");
      await expect(nested).toBeVisible();

      const outerChoice = nested.getByRole("combobox").nth(0);
      await outerChoice.click();
      await page.getByRole("option", { name: /^style_a$/ }).click();
      await expect(outerChoice).toContainText("style_a");
      const inlineNestedChoice = nested.getByRole("combobox").nth(1);
      await expect(inlineNestedChoice).toBeVisible();
      await inlineNestedChoice.click();
      await page.getByRole("option", { name: /^cool$/ }).click();
      await expect(inlineNestedChoice).toContainText("cool");

      const viewAllButtons = nested.getByRole("button", {
        name: /查看全部|查看所有|view all|all options|show all/i,
      });
      const dialog = page.getByRole("dialog");
      await viewAllButtons.nth(0).click();
      await expect(dialog).toBeVisible();

      const optionOneButton = dialog
        .getByRole("button", { name: /^(选项 1|Option 1)$/i })
        .first();
      const optionOneCard = optionOneButton.locator("xpath=../..");
      const optionOneNestedChoice = optionOneCard
        .getByRole("combobox")
        .first();
      await expect(optionOneButton).toHaveAttribute("aria-pressed", "true");
      await expect(optionOneNestedChoice).toContainText("cool");

      // 重复点击当前已选父选项（按钮与卡片空白区域）不应重置嵌套选择
      await optionOneButton.click();
      await expect(optionOneButton).toHaveAttribute("aria-pressed", "true");
      await expect(optionOneNestedChoice).toContainText("cool");
      await optionOneCard.click({ position: { x: 4, y: 4 } });
      await expect(optionOneButton).toHaveAttribute("aria-pressed", "true");
      await expect(optionOneNestedChoice).toContainText("cool");

      // 点击未选中父选项内带 comment 的 Tag Popover 不应冒泡选中父选项
      const optionThreeButton = dialog
        .getByRole("button", { name: /^(选项 3|Option 3)$/i })
        .first();
      const optionThreeCard = optionThreeButton.locator("xpath=../..");
      await expect(optionThreeButton).toHaveAttribute("aria-pressed", "false");
      const styleCTagButton = optionThreeCard
        .getByRole("button", { name: /style_c/i })
        .first();
      await styleCTagButton.click();
      const popoverContent = page
        .locator('[data-slot="popover-content"]')
        .filter({ hasText: "Style C comment" })
        .first();
      await expect(popoverContent).toBeVisible();
      await popoverContent.getByText("Style C comment").click();
      await expect(optionThreeButton).toHaveAttribute("aria-pressed", "false");
      await expect(optionOneButton).toHaveAttribute("aria-pressed", "true");
      await styleCTagButton.click();
      await expect(popoverContent).toBeHidden();
      await closeDialogWithButton(page);
      await expect(dialog).toBeHidden();
      await expect(outerChoice).toContainText("style_a");
      await clickCopyAndExpectSuccess(page, nested, "style_a, cool");

      // allow_empty 父 Choice：切到 (不添加) 再切回原父选项应恢复嵌套选择
      const emptyParentChoice = nested.getByRole("combobox").nth(2);
      await emptyParentChoice.click();
      await page.getByRole("option", { name: /^empty_parent_a$/ }).click();
      await expect(emptyParentChoice).toContainText("empty_parent_a");
      const emptyParentNested = nested.getByRole("combobox").nth(3);
      await expect(emptyParentNested).toBeVisible();
      await emptyParentNested.click();
      await page.getByRole("option", { name: /^nested_cool$/ }).click();
      await expect(emptyParentNested).toContainText("nested_cool");

      const emptyParentRoot = emptyParentChoice.locator(
        "xpath=ancestor::div[contains(@class,'border-dashed')][1]",
      );
      await emptyParentRoot
        .getByRole("button", {
          name: /查看全部|查看所有|view all|all options|show all/i,
        })
        .first()
        .click();
      await expect(dialog).toBeVisible();
      const doNotInclude = dialog
        .getByRole("button", { name: /不添加|don't add/i })
        .first();
      await doNotInclude.click();
      await expect(doNotInclude).toHaveAttribute("aria-pressed", "true");
      const optionOneAgain = dialog
        .getByRole("button", { name: /^(选项 1|Option 1)$/i })
        .first();
      await optionOneAgain.click();
      await closeDialogWithButton(page);
      await expect(dialog).toBeHidden();
      await expect(emptyParentChoice).toContainText("empty_parent_a");
      await expect(nested.getByRole("combobox").nth(3)).toContainText("nested_cool");
      await clickCopyAndExpectSuccess(
        page,
        nested,
        "style_a, cool, empty_parent_a, nested_cool",
      );
      await expectNoPageOverflow(page);
    });

    test("preserves three-level nested choices across parent branch switches", async ({
      page,
      context,
      baseURL,
    }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await openPromptBrowser(page, context, baseURL);

      await fillPromptSearch(page, "Nested Choice Independence");
      const nested = entryCard(page, "entry-nested-choice");
      await expect(nested).toBeVisible();

      const deepChoice = nested.getByRole("combobox").nth(2);
      await deepChoice.click();
      await page.getByRole("option", { name: /^depth1_a$/ }).click();
      await expect(deepChoice).toContainText("depth1_a");

      const childChoice = nested.getByRole("combobox").nth(3);
      await expect(childChoice).toBeVisible();
      await childChoice.click();
      await page.getByRole("option", { name: /^depth2_a$/ }).click();
      await expect(childChoice).toContainText("depth2_a");
      const grandchildChoice = nested.getByRole("combobox").nth(4);
      await expect(grandchildChoice).toBeVisible();
      await grandchildChoice.click();
      await page.getByRole("option", { name: /^depth3_a2$/ }).click();
      await expect(grandchildChoice).toContainText("depth3_a2");

      // 在子分支 B 下设置孙 Choice
      await childChoice.click();
      await page.getByRole("option", { name: /^depth2_b$/ }).click();
      await expect(childChoice).toContainText("depth2_b");
      const grandchildUnderB = nested.getByRole("combobox").nth(4);
      await expect(grandchildUnderB).not.toContainText("depth3_a2");
      await grandchildUnderB.click();
      await page.getByRole("option", { name: /^depth3_b2$/ }).click();
      await expect(grandchildUnderB).toContainText("depth3_b2");

      // 切到父分支 2 再切回父分支 1
      await deepChoice.click();
      await page.getByRole("option", { name: /^depth1_b$/ }).click();
      await expect(deepChoice).toContainText("depth1_b");
      await deepChoice.click();
      await page.getByRole("option", { name: /^depth1_a$/ }).click();
      await expect(deepChoice).toContainText("depth1_a");
      const restoredChild = nested.getByRole("combobox").nth(3);
      const restoredGrandchild = nested.getByRole("combobox").nth(4);
      await expect(restoredChild).toContainText("depth2_b");
      await expect(restoredGrandchild).toContainText("depth3_b2");
      await clickCopyAndExpectSuccess(
        page,
        nested,
        "style_a, depth1_a, depth2_b, depth3_b2",
      );

      // 子分支 A 的孙 Choice 也应完整保留
      await restoredChild.click();
      await page.getByRole("option", { name: /^depth2_a$/ }).click();
      await expect(restoredChild).toContainText("depth2_a");
      await expect(nested.getByRole("combobox").nth(4)).toContainText(
        "depth3_a2",
      );
      await clickCopyAndExpectSuccess(
        page,
        nested,
        "style_a, depth1_a, depth2_a, depth3_a2",
      );

      // 互不串味：切回子分支 B 仍保留 B 的孙 Choice
      await restoredChild.click();
      await page.getByRole("option", { name: /^depth2_b$/ }).click();
      await expect(nested.getByRole("combobox").nth(4)).toContainText(
        "depth3_b2",
      );
      await clickCopyAndExpectSuccess(
        page,
        nested,
        "style_a, depth1_a, depth2_b, depth3_b2",
      );
      await expectNoPageOverflow(page);
    });

    test("shows explicit failure feedback and never reports success when clipboard writes fail", async ({
      page,
      context,
      baseURL,
    }) => {
      await installPromptFixtures(page);
      await installAuthCookie(context, baseURL);
      await page.addInitScript(() => {
        const clipboardStub = {
          writeText: () => Promise.reject(new Error("clipboard denied")),
          readText: () => Promise.resolve(""),
        };
        try {
          Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            get: () => clipboardStub,
          });
        } catch {
          try {
            Object.defineProperty(Navigator.prototype, "clipboard", {
              configurable: true,
              get: () => clipboardStub,
            });
          } catch {
            // ignore: fallback execCommand is stubbed below
          }
        }
        Document.prototype.execCommand = () => false;
      });

      await gotoLoggedInPrompts(page, "zh");
      const basic = entryCard(page, "entry-basic");
      await expect(basic).toBeVisible();

      const copyButton = basic
        .getByRole("button", { name: /复制|copy/i })
        .first();
      await copyButton.scrollIntoViewIfNeeded();
      await copyButton.click();

      await expect(
        page
          .getByText(/复制失败|复制未成功|未能复制|copy failed|could not copy|unable to copy/i)
          .first(),
      ).toBeVisible();
      await expect(
        page.getByText(/已复制|复制成功|prompt copied|copied/i),
      ).toHaveCount(0);
      await expect(copyButton).not.toContainText(/已复制|复制成功|copied/i);
    });

    test("keeps keyboard focus on the copy button when falling back to execCommand", async ({
      page,
      context,
      baseURL,
    }) => {
      await installPromptFixtures(page);
      await installAuthCookie(context, baseURL);
      await page.addInitScript(() => {
        const clipboardStub = {
          writeText: () => Promise.reject(new Error("clipboard denied")),
          readText: () => Promise.resolve(""),
        };
        try {
          Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            get: () => clipboardStub,
          });
        } catch {
          try {
            Object.defineProperty(Navigator.prototype, "clipboard", {
              configurable: true,
              get: () => clipboardStub,
            });
          } catch {
            // ignore: fallback execCommand is stubbed below
          }
        }
        Document.prototype.execCommand = (command: string) =>
          command === "copy";
      });

      await gotoLoggedInPrompts(page, "zh");
      const basic = entryCard(page, "entry-basic");
      await expect(basic).toBeVisible();
      const copyButton = basic
        .getByRole("button", { name: /复制|copy/i })
        .first();
      await copyButton.scrollIntoViewIfNeeded();
      await copyButton.focus();
      await copyButton.click();

      await expect(
        page.getByText(/已复制|复制成功|prompt copied|copied/i).first(),
      ).toBeVisible();
      await expectFocused(copyButton);
      const activeTag = await page.evaluate(
        () => document.activeElement?.tagName ?? "",
      );
      expect(activeTag).not.toBe("BODY");
    });
  });

  test.describe("mobile long list virtualization at 390x844", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("renders visible entries on demand instead of mounting all 65 entries", async ({
      page,
      context,
      baseURL,
    }) => {
      await openPromptBrowser(page, context, baseURL);

      const renderedInitially = await page.locator(ENTRY_SELECTOR).count();
      expect(renderedInitially).toBeGreaterThan(0);
      expect(renderedInitially).toBeLessThan(30);

      const list = page.locator(ENTRY_LIST_SELECTOR);
      await expect(list).toBeVisible();
      await list.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        el.dispatchEvent(new Event("scroll"));
      });

      await expect(entryCard(page, "entry-last")).toBeVisible();
      const renderedAtBottom = await page.locator(ENTRY_SELECTOR).count();
      expect(renderedAtBottom).toBeGreaterThan(0);
      expect(renderedAtBottom).toBeLessThan(30);
      await expect(entryCard(page, "entry-basic")).toHaveCount(0);

      await list.evaluate((el) => {
        el.scrollTop = 0;
        el.dispatchEvent(new Event("scroll"));
      });
      await expect(entryCard(page, "entry-basic")).toBeVisible();
      await expect(entryCard(page, "entry-last")).toHaveCount(0);
      expect(await page.locator(ENTRY_SELECTOR).count()).toBeLessThan(30);
    });
  });

  test.describe("mobile and desktop i18n, viewport matrix, accessibility and desktop regression", () => {
    test.describe("English mobile chrome at 390x844", () => {
      test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

      test("has English toolbar, drawers, cards and choice dialog without Chinese residue", async ({
        page,
        context,
        baseURL,
      }) => {
        await openPromptBrowser(page, context, baseURL, { locale: "en" });
        const toolbar = promptToolbar(page);
        await expect(toolbar).toBeVisible();
        await expect(searchInput(page)).toHaveAttribute(
          "placeholder",
          "Search tags or names...",
        );
        await expectNoHardcodedChinese(toolbar);

        const tocButton = tocTrigger(page);
        const settingsButton = settingsTrigger(page);
        await expect(tocButton).toBeVisible();
        await expect(settingsButton).toBeVisible();
        const triggerNames = await page.evaluate(() => {
          const buttons = Array.from(
            document.querySelectorAll<HTMLElement>('button, [role="button"]'),
          );
          return buttons
            .filter((el) => {
              const rect = el.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0;
            })
            .map((el) =>
              [
                el.getAttribute("aria-label"),
                el.getAttribute("title"),
                el.innerText,
              ]
                .filter(Boolean)
                .join(" "),
            )
            .join(" ");
        });
        expect(triggerNames).not.toMatch(CJK_RE);

        const basic = entryCard(page, "entry-basic");
        await expect(basic).toBeVisible();
        await expectNoHardcodedChinese(basic);
        const copyButton = basic
          .getByRole("button", { name: /copy/i })
          .first();
        await expect(copyButton).toBeVisible();

        await settingsButton.click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expectNoHardcodedChinese(dialog);
        await closeDialogWithButton(page);

        await tocButton.click();
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole("button", { name: /Chapter 4: Finale/i }).first()).toBeVisible();
        await expectNoHardcodedChinese(dialog);
        await closeDialogWithButton(page);

        const viewAllButton = basic
          .getByRole("button", { name: /查看全部|查看所有|view all|all options|show all/i })
          .first();
        await viewAllButton.click();
        await expect(dialog).toBeVisible();
        await expectNoHardcodedChinese(dialog);
        await closeDialogWithButton(page);
      });
    });

    test.describe("English desktop chrome at 1440x900", () => {
      test.use({ viewport: { width: 1440, height: 900 } });

      test("has English toolbar, sidebar TOC, cards and choice dialog without Chinese residue", async ({
        page,
        context,
        baseURL,
      }) => {
        await openPromptBrowser(page, context, baseURL, { locale: "en" });
        const toolbar = promptToolbar(page);
        await expect(toolbar).toBeVisible();
        await expect(searchInput(page)).toHaveAttribute(
          "placeholder",
          "Search tags or names...",
        );
        await expectNoHardcodedChinese(toolbar);

        const sidebar = page.locator("aside").first();
        await expect(sidebar).toBeVisible();
        await expect(
          sidebar.getByRole("button", { name: /Chapter 4: Finale/i }).first(),
        ).toBeVisible();
        await expectNoHardcodedChinese(sidebar);

        const basic = entryCard(page, "entry-basic");
        await expect(basic).toBeVisible();
        await expectNoHardcodedChinese(basic);
        await expect(
          basic.getByRole("button", { name: /copy/i }).first(),
        ).toBeVisible();

        const viewAllButton = basic
          .getByRole("button", { name: /查看全部|查看所有|view all|all options|show all/i })
          .first();
        await viewAllButton.click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expectNoHardcodedChinese(dialog);
        await closeDialogWithButton(page);
      });
    });

    test("all eight viewports stay overflow-free with core controls reachable in zh and en", async ({
      page,
      context,
      baseURL,
    }) => {
      test.setTimeout(180_000);
      await installAuthCookie(context, baseURL);
      await installPromptFixtures(page);

      const viewports = [
        { width: 320, height: 568 },
        { width: 360, height: 800 },
        { width: 390, height: 844 },
        { width: 430, height: 932 },
        { width: 844, height: 390 },
        { width: 768, height: 1024 },
        { width: 1024, height: 768 },
        { width: 1440, height: 900 },
      ];

      for (const locale of ["zh", "en"] as const) {
        for (const viewport of viewports) {
          await page.setViewportSize(viewport);
          await gotoLoggedInPrompts(page, locale);
          await expect(entryCard(page, "entry-basic")).toBeVisible();
          await expectNoPageOverflow(page);

          const search = searchInput(page);
          const modelSelect = modelCombobox(page);
          const codexSelect = codexCombobox(page);
          await expect(codexSelect).toBeVisible();
          await expectWithinViewport(codexSelect, viewport);

          if (viewport.width < 768) {
            const tocButton = tocTrigger(page);
            const settingsButton = settingsTrigger(page);
            const toggle = searchToggle(page);
            await expect(tocButton).toBeVisible();
            await expect(settingsButton).toBeVisible();
            await expect(toggle).toBeVisible();
            await expect(search).toBeHidden();
            await expect(modelSelect).toBeHidden();
            await expectWithinViewport(tocButton, viewport);
            await expectWithinViewport(settingsButton, viewport);
            await expectWithinViewport(toggle, viewport);

            await toggle.click();
            await expect(search).toBeVisible();
            await expectWithinViewport(search, viewport);
            await expectNoPageOverflow(page);
            await toggle.click();
            await expect(search).toBeHidden();
            await expectNoPageOverflow(page);

            await settingsButton.click();
            const dialog = page.getByRole("dialog");
            await expect(dialog).toBeVisible();
            await page.waitForTimeout(300);
            const modelGroup = dialog.getByRole("group", {
              name: /目标模型|target model/i,
            });
            await expect(modelGroup).toBeVisible();
            await expectWithinViewport(modelGroup, viewport);
            for (const target of ["NovelAI", "ComfyUI"] as const) {
              await expectWithinViewport(
                dialog.getByRole("button", { name: target, exact: true }),
                viewport,
              );
            }
            await page.keyboard.press("Escape");
            await expect(dialog).toBeHidden();
            await expectNoPageOverflow(page);
          } else {
            await expect(search).toBeVisible();
            await expect(modelSelect).toBeVisible();
            await expectWithinViewport(search, viewport);
            await expectWithinViewport(modelSelect, viewport);
            const hasSidebar = await page
              .locator("aside")
              .first()
              .isVisible()
              .catch(() => false);
            if (!hasSidebar) {
              await expect(tocTrigger(page)).toBeVisible();
            }
          }
        }
      }
    });

    test("landscape 844x390 and tablet 768x1024 support search, model switch, choice editing and formatted copy", async ({
      page,
      context,
      baseURL,
    }) => {
      test.setTimeout(90_000);
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await openPromptBrowser(page, context, baseURL);
      const viewports = [
        { width: 844, height: 390 },
        { width: 768, height: 1024 },
      ];
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        await page.evaluate(() => {
          window.localStorage.removeItem("promptcodex-model");
          window.localStorage.removeItem("promptcodex-weight-mode");
        });
        await gotoLoggedInPrompts(page, "zh");
        await expectNoPageOverflow(page);

        const search = searchInput(page);
        await search.fill("unique_tag_beta");
        await expect(entryCard(page, "entry-search-name")).toBeVisible();
        await expectNoPageOverflow(page);
        await clearSearchButton(page).click();
        await expect(search).toHaveValue("");

        const modelSelect = modelCombobox(page);
        await selectComboboxOption(page, modelSelect, "NovelAI");
        await expectNoPageOverflow(page);

        const basic = entryCard(page, "entry-basic");
        await basic.scrollIntoViewIfNeeded();
        await expect(basic).toBeVisible();
        const choices = basic.getByRole("combobox");
        await expect(choices).toHaveCount(2);
        await choices.nth(0).click();
        await page.getByRole("option", { name: /^blue hair$/ }).click();
        await choices.nth(1).click();
        await page.getByRole("option", { name: /^blush$/ }).click();
        await expectNoPageOverflow(page);

        await clickCopyAndExpectSuccess(
          page,
          basic,
          "1.20::masterpiece::, best quality, custom_placeholder, blue hair, 1.20::blush::",
        );
        await expectNoPageOverflow(page);
      }
    });

    test("short screens keep the error state overflow-free and recover after retry at 320x568 and 844x390", async ({
      page,
      context,
      baseURL,
    }) => {
      test.setTimeout(90_000);
      await installAuthCookie(context, baseURL);
      let indexRequestCount = 0;
      await installPromptFixtures(page, () => {
        indexRequestCount += 1;
        return indexRequestCount === 1;
      });
      const viewports = [
        { width: 320, height: 568 },
        { width: 844, height: 390 },
      ];
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        indexRequestCount = 0;
        await page.goto("/zh/prompts");
        const errorText = page.getByText(/加载失败|failed to load/i).first();
        for (let attempt = 0; attempt < 40; attempt += 1) {
          if (await errorText.isVisible().catch(() => false)) break;
          await announceBrowserSession(page);
          await page.waitForTimeout(100);
        }
        await expect(errorText).toBeVisible();
        expect(indexRequestCount).toBe(1);
        const footer = page.locator('[data-site-footer="true"]');
        if (viewport.width < 768) {
          await expect(footer).toBeHidden();
        } else {
          await expect(footer).toBeVisible();
        }
        await expectNoPageOverflow(page);

        const retryButton = page
          .getByRole("button", { name: /重试|retry/i })
          .first();
        await retryButton.scrollIntoViewIfNeeded();
        await expect(retryButton).toBeVisible();
        await expectWithinViewport(retryButton, viewport);
        await expectNoPageOverflow(page);

        await retryButton.click();
        await expect(entryCard(page, "entry-basic")).toBeVisible();
        expect(indexRequestCount).toBe(2);
        await expect(errorText).toHaveCount(0);
        await expectNoPageOverflow(page);
      }
    });

    test("keyboard Tab navigation reaches key controls with a visible focus indicator at 390x844", async ({
      page,
      context,
      baseURL,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openPromptBrowser(page, context, baseURL, { locale: "zh" });

      await page.evaluate(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
      });
      await page.keyboard.press("/");
      const search = searchInput(page);
      await expect(search).toBeVisible();
      await expectFocused(search);
      await page.keyboard.press("Shift+Tab");
      await expectFocused(settingsTrigger(page));
      await page.keyboard.press("Shift+Tab");
      await expectFocused(searchToggle(page));
      await page.keyboard.press("Shift+Tab");
      await expectFocused(codexCombobox(page));
      await page.keyboard.press("Shift+Tab");
      const tocButton = tocTrigger(page);
      await expectFocused(tocButton);
      const tocFocus = await tocButton.evaluate((element) => {
        const style = window.getComputedStyle(element);
        return {
          focusVisible: element.matches(":focus-visible"),
          hasIndicator:
            (style.outlineStyle !== "none" &&
              Number.parseFloat(style.outlineWidth || "0") > 0) ||
            (style.boxShadow !== "none" && style.boxShadow.trim() !== ""),
        };
      });
      expect(tocFocus.focusVisible).toBe(true);
      expect(tocFocus.hasIndicator).toBe(true);

      const hits: Array<{
        isSearch: boolean;
        identity: string;
        focusVisible: boolean;
        hasIndicator: boolean;
      }> = [];

      for (let i = 0; i < 80; i += 1) {
        await page.keyboard.press("Tab");
        const info = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const style = window.getComputedStyle(el);
          const focusVisible = el.matches(":focus-visible");
          const hasIndicator =
            (style.outlineStyle !== "none" &&
              Number.parseFloat(style.outlineWidth) > 0) ||
            (style.boxShadow !== "none" && style.boxShadow.trim() !== "");
          const identity = [
            el.getAttribute("aria-label"),
            el.getAttribute("title"),
            el.textContent,
          ]
            .filter(Boolean)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 160);
          return {
            tag: el.tagName.toLowerCase(),
            isSearch: el.hasAttribute("data-prompt-search-input"),
            identity,
            focusVisible,
            hasIndicator,
          };
        });
        if (!info) continue;
        hits.push(info);
        if (
          info.isSearch ||
          /设置|settings/i.test(info.identity) ||
          /目录|table of contents|contents|\btoc\b/i.test(info.identity)
        ) {
          expect(
            info.focusVisible,
            `keyboard focus should be visible on ${info.identity || info.tag}`,
          ).toBe(true);
          expect(
            info.hasIndicator,
            `focused control should render a visible indicator: ${info.identity || info.tag}`,
          ).toBe(true);
        }
      }

      expect(hits.some((hit) => hit.isSearch)).toBe(true);
      expect(hits.some((hit) => /设置|settings/i.test(hit.identity))).toBe(true);
    });

    test("browser text zoom keeps narrow screens overflow-free and core controls reachable", async ({
      page,
      context,
      baseURL,
    }) => {
      await installAuthCookie(context, baseURL);
      await installPromptFixtures(page);

      const cases = [
        { viewport: { width: 320, height: 568 }, fontSize: "125%" },
        { viewport: { width: 390, height: 844 }, fontSize: "150%" },
      ];

      const assertCompactToolbar = async (
        viewport: { width: number; height: number },
        options: { checkSettings: boolean },
      ) => {
        await expectNoPageOverflow(page);
        const search = searchInput(page);
        const tocButton = tocTrigger(page);
        const settingsButton = settingsTrigger(page);
        const toggle = searchToggle(page);
        const codexSelect = codexCombobox(page);
        for (const [control, label] of [
          [tocButton, "目录按钮"],
          [settingsButton, "设置按钮"],
          [toggle, "搜索按钮"],
          [codexSelect, "法典选择器"],
        ] as const) {
          await expect(control, `${label} 应可见`).toBeVisible();
          await expectWithinViewport(control, viewport);
        }
        await expect(search).toBeHidden();
        await expect(modelCombobox(page)).toBeHidden();
        await expectNoPageOverflow(page);

        await toggle.click();
        await expect(search).toBeVisible();
        await expectWithinViewport(search, viewport);
        await expectNoPageOverflow(page);
        await toggle.click();
        await expect(search).toBeHidden();
        await expectNoPageOverflow(page);

        if (options.checkSettings) {
          await settingsButton.click();
          const dialog = page.getByRole("dialog");
          await expect(dialog).toBeVisible();
          await page.waitForTimeout(300);
          for (const target of ["NovelAI", "ComfyUI"] as const) {
            const button = dialog.getByRole("button", {
              name: target,
              exact: true,
            });
            await expect(button).toBeVisible();
            await expectWithinViewport(button, viewport);
          }
          await page.keyboard.press("Escape");
          await expect(dialog).toBeHidden();
          await expectNoPageOverflow(page);
        }
      };

      for (const item of cases) {
        await page.setViewportSize(item.viewport);
        await gotoLoggedInPrompts(page, "zh");
        await expect(entryCard(page, "entry-basic")).toBeVisible();
        await page.evaluate((fontSize) => {
          document.documentElement.style.fontSize = fontSize;
        }, item.fontSize);
        await page.waitForTimeout(150);
        await assertCompactToolbar(item.viewport, { checkSettings: true });
      }

      const zoomCases = [
        { viewport: { width: 320, height: 568 }, zoom: "1.25" },
        { viewport: { width: 390, height: 844 }, zoom: "1.25" },
      ];
      for (const item of zoomCases) {
        await page.setViewportSize(item.viewport);
        await gotoLoggedInPrompts(page, "zh");
        await expect(entryCard(page, "entry-basic")).toBeVisible();
        await page.evaluate((zoom) => {
          document.body.style.zoom = zoom;
        }, item.zoom);
        await page.waitForTimeout(150);
        await assertCompactToolbar(item.viewport, { checkSettings: false });
        await page.evaluate(() => {
          document.body.style.zoom = "";
        });
      }
    });

    test.describe("desktop regression at 1440x900", () => {
      test.use({ viewport: { width: 1440, height: 900 } });

      test("keeps single-row toolbar, persistent sidebar TOC, filtering, choices, characters and formatted copy", async ({
        page,
        context,
        baseURL,
      }) => {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await openPromptBrowser(page, context, baseURL, { locale: "zh" });
        await expect(page.locator('[data-site-footer="true"]')).toBeVisible();

        await expectNoPageOverflow(page);
        const toolbar = promptToolbar(page);
        const sidebar = page.locator("aside").first();
        await expect(sidebar).toBeVisible();
        await expect(
          sidebar.getByRole("button", { name: /Chapter 4: Finale/i }).first(),
        ).toBeVisible();

        const search = searchInput(page);
        const codexSelect = codexCombobox(page);
        const modelSelect = modelCombobox(page);
        await expectSameRow([search, codexSelect, modelSelect]);

        await chooseOptionInScope(
          page,
          toolbar,
          /^(标签|tag)$/i,
          /^(全部|all)$/i,
        );
        await search.fill("unique_tag_beta");
        await expect(entryCard(page, "entry-search-name")).toBeVisible();

        await chooseOptionInScope(
          page,
          toolbar,
          /^(名称|name)$/i,
          /^(标签|tag)$/i,
        );
        await expect(
          page.getByText(/无匹配结果|no results/i).first(),
        ).toBeVisible();

        await chooseOptionInScope(
          page,
          toolbar,
          /^(全部|all)$/i,
          /^(名称|name)$/i,
        );
        await search.fill("cybneon");
        await expect(
          page.getByText(/无匹配结果|no results/i).first(),
        ).toBeVisible();
        await chooseOptionInScope(
          page,
          toolbar,
          /^(模糊|fuzzy)$/i,
          /^(精确|exact)$/i,
        );
        await expect(entryCard(page, "entry-search-name")).toBeVisible();

        await chooseOptionInScope(
          page,
          toolbar,
          /^(精确|exact)$/i,
          /^(模糊|fuzzy)$/i,
        );
        await search.fill("");
        await expect(search).toHaveValue("");
        await expect(entryCard(page, "entry-basic")).toBeVisible();

        const basic = entryCard(page, "entry-basic");
        const choices = basic.getByRole("combobox");
        await expect(choices).toHaveCount(2);
        await choices.nth(0).click();
        await page.getByRole("option", { name: /^blue hair$/ }).click();
        await choices.nth(1).click();
        await page.getByRole("option", { name: /^blush$/ }).click();

        await clickCopyAndExpectSuccess(
          page,
          basic,
          "(masterpiece:1.20), best quality, custom_placeholder, blue hair, (blush:1.20)",
        );

        await chooseOptionInScope(
          page,
          toolbar,
          /^anima$/i,
          /^(默认|default)$/i,
        );
        await clickCopyAndExpectSuccess(
          page,
          basic,
          "(masterpiece:1.44), best quality, custom_placeholder, blue hair, (blush:1.44)",
        );

        await selectComboboxOption(page, modelSelect, "NovelAI");
        await clickCopyAndExpectSuccess(
          page,
          basic,
          "1.20::masterpiece::, best quality, custom_placeholder, blue hair, 1.20::blush::",
        );

        const characters = entryCard(page, "entry-characters");
        await characters.scrollIntoViewIfNeeded();
        await expect(characters).toBeVisible();
        await expect(characters.getByRole("tab")).toHaveCount(4);
        await characters
          .getByRole("tab", { name: /角色 1|Character 1/i })
          .first()
          .click();
        const charOneChoice = characters.getByRole("combobox").first();
        await charOneChoice.click();
        await page.getByRole("option", { name: /^short hair$/ }).click();
        await characters
          .getByRole("tab", { name: /角色 2|Character 2/i })
          .first()
          .click();
        const charTwoChoice = characters.getByRole("combobox").first();
        await charTwoChoice.click();
        await page.getByRole("option", { name: /^hat$/ }).click();

        await characters.scrollIntoViewIfNeeded();
        await clickCopyAndExpectSuccess(
          page,
          characters,
          "scenery | 1girl, short hair | 1boy, hat | cat ears | tail",
        );
      });
    });
  });

  test.describe("auth token refresh resilience at 390x844", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("keeps loaded prompt entries visible without re-entering loading after TOKEN_REFRESHED with a new user reference", async ({
      page,
      context,
      baseURL,
    }) => {
      await openPromptBrowser(page, context, baseURL);
      const basic = entryCard(page, "entry-basic");
      await expect(basic).toBeVisible();

      await page.evaluate(() => {
        const w = window as unknown as Window & {
          __promptRefreshLoadingSeen?: boolean;
          __promptRefreshObserver?: MutationObserver;
        };
        w.__promptRefreshLoadingSeen = false;
        const detect = () => {
          const loadingShown = Array.from(
            document.querySelectorAll("main div"),
          ).some((el) => el.textContent?.trim() === "加载中...");
          if (loadingShown) w.__promptRefreshLoadingSeen = true;
        };
        const observer = new MutationObserver(detect);
        observer.observe(document.body, { childList: true, subtree: true });
        w.__promptRefreshObserver = observer;
        detect();
      });

      const baseSession = buildAuthSession();
      await page.evaluate((session) => {
        const channel = new BroadcastChannel("sb-127-auth-token");
        channel.postMessage({
          event: "TOKEN_REFRESHED",
          session: {
            ...session,
            access_token: "e2e-access-token-refreshed",
            user: {
              ...session.user,
              updated_at: "2026-01-02T00:00:00.000000Z",
            },
          },
        });
        channel.close();
      }, baseSession);
      await page.waitForTimeout(400);

      const loadingSeen = await page.evaluate(() => {
        const w = window as unknown as Window & {
          __promptRefreshLoadingSeen?: boolean;
          __promptRefreshObserver?: MutationObserver;
        };
        w.__promptRefreshObserver?.disconnect();
        return w.__promptRefreshLoadingSeen;
      });
      expect(
        loadingSeen,
        "token refresh must not re-enter the loading state",
      ).toBe(false);
      await expect(basic).toBeVisible();
      await expect(page.getByText("加载中...", { exact: true })).toHaveCount(0);
    });
  });
});
