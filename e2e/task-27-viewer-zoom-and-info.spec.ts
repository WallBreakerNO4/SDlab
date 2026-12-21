import {
  expect,
  test,
  type CDPSession,
  type Locator,
  type Page,
} from "@playwright/test";

import { DOUBLE_TAP_DELAY_MS } from "../components/viewer/use-viewer-gestures";
import {
  installModelViewMock,
  MOCK_MODEL_VIEW_BLURHASH,
  MOCK_MODEL_VIEW_RELEASE_ID,
  MOCK_MODEL_VIEW_RUN_DIR,
  PUBLIC_ROW_URL_PATTERN,
} from "./model-view-test-helpers";

// 略大于双击判定/单击等待窗口：既用于覆盖慢速合法桌面双击在 timer 触发控制层显隐后的恢复路径，
// 也用于等待单击 timer 到期，避免裸魔法数字。
const DOUBLE_TAP_WAIT_MS = DOUBLE_TAP_DELAY_MS + 40;

const FOUR_SCENES = [
  { type: "normal", description: { zh: "暖阳街景", en: "Warm Street" } },
  { type: "normal", description: { zh: "霓虹夜巷", en: "Neon Alley" } },
  { type: "normal", description: { zh: "晨雾森林", en: "Misty Forest" } },
  { type: "normal", description: { zh: "雪原极光", en: "Snow Aurora" } },
];

const TWO_SCENES = FOUR_SCENES.slice(0, 2);

const SINGLE_SCENE = [
  { type: "normal", description: { zh: "构图示例", en: "Composition Sample" } },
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

const HOME_RUN_DIR = "e2e-in-progress-run";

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

const VIEWER_SOURCE_SELECTOR =
  '[data-testid="viewer-axis-switch"], [data-testid="viewer-axis-scene"], [data-testid="viewer-axis-artist"], [data-testid="viewer-info-toggle"]';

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
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="2400"',
    ' viewBox="0 0 320 480">',
    `<rect width="320" height="480" fill="${fill}"/>`,
    `<text x="20" y="64" font-size="28" fill="#ffffff">${variant}-${xIndex}-${yIndex}</text>`,
    "</svg>",
  ].join("");
}

const SMALL_IMAGE_WIDTH = 320;
const SMALL_IMAGE_HEIGHT = 480;

function buildSmallSceneSvg({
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
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SMALL_IMAGE_WIDTH}" height="${SMALL_IMAGE_HEIGHT}"`,
    ` viewBox="0 0 ${SMALL_IMAGE_WIDTH} ${SMALL_IMAGE_HEIGHT}">`,
    `<rect width="${SMALL_IMAGE_WIDTH}" height="${SMALL_IMAGE_HEIGHT}" fill="${fill}"/>`,
    `<text x="20" y="64" font-size="28" fill="#ffffff">${variant}-${xIndex}-${yIndex}</text>`,
    "</svg>",
  ].join("");
}

function runGrid(page: Page) {
  return page.getByTestId("run-grid");
}

function cellDialog(page: Page) {
  return page.getByTestId("cell-dialog");
}

function homePreviewDialog(page: Page) {
  return page.getByTestId("homepage-preview-dialog");
}

function cellOpenButton(page: Page, yIndex: number, columnIndex = 0) {
  return page
    .locator(`[data-testid="run-grid-row"][data-row-index="${yIndex}"]`)
    .locator('button[aria-label="打开单元格预览"]')
    .nth(columnIndex);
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

async function gotoModelDetail(
  page: Page,
  locale: "zh" | "en" = "zh",
  suffix = "",
) {
  await page.goto(`/${locale}/models/${MOCK_MODEL_VIEW_RUN_DIR}${suffix}`);
  await expect(runGrid(page)).toBeVisible();
}

async function openFirstModelCell(page: Page) {
  await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
  await cellOpenButton(page, 0).click();
  await expect(cellDialog(page)).toBeVisible();
}

async function ensureViewerInfoOpen(page: Page) {
  if ((await page.getByTestId("viewer-info-panel").count()) === 0) {
    await page.getByTestId("viewer-info-toggle").click();
  }
  await expect(page.getByTestId("viewer-info-panel")).toBeVisible();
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
      scrollLeft: scroll.scrollLeft,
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
  await waitForAnimationFrames(page);
}

async function readGridScroll(page: Page) {
  return page.getByTestId("run-grid-scroll").evaluate((element) => ({
    top: element.scrollTop,
    left: element.scrollLeft,
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  await waitForAnimationFrames(page);
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${label} documentElement 横向溢出：${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function expectWithinViewportAndTouchTarget(
  locator: Locator,
  label: string,
  viewport: { width: number; height: number },
) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.width, `${label} 宽度不足 44px`).toBeGreaterThanOrEqual(43.5);
  expect(box!.height, `${label} 高度不足 44px`).toBeGreaterThanOrEqual(43.5);
  expect(box!.x, `${label} 左侧越界`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${label} 顶部越界`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label} 右侧越界`).toBeLessThanOrEqual(
    viewport.width + 1,
  );
  expect(box!.y + box!.height, `${label} 底部越界`).toBeLessThanOrEqual(
    viewport.height + 1,
  );
}

async function expectTouchTarget(locator: Locator, label: string) {
  await expect(locator, `${label} 不可见`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} 缺少 boundingBox`).not.toBeNull();
  expect(box!.width, `${label} 宽度不足 44px`).toBeGreaterThanOrEqual(43.5);
  expect(box!.height, `${label} 高度不足 44px`).toBeGreaterThanOrEqual(43.5);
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

type RelativePoint = { x: number; y: number };

async function dispatchTouchTap(locator: Locator, point?: RelativePoint) {
  await locator.evaluate((element, offset: RelativePoint | null) => {
    const rect = element.getBoundingClientRect();
    const x = rect.left + (offset ? offset.x : rect.width / 2);
    const y = rect.top + (offset ? offset.y : rect.height / 2);
    const touch = new Touch({
      identifier: 11,
      target: element,
      clientX: x,
      clientY: y,
      pageX: x + window.scrollX,
      pageY: y + window.scrollY,
      screenX: x,
      screenY: y,
    });
    element.dispatchEvent(
      new TouchEvent("touchstart", {
        bubbles: true,
        cancelable: true,
        touches: [touch],
        targetTouches: [touch],
        changedTouches: [touch],
      }),
    );
    element.dispatchEvent(
      new TouchEvent("touchend", {
        bubbles: true,
        cancelable: true,
        touches: [],
        targetTouches: [],
        changedTouches: [touch],
      }),
    );
  }, point ?? null);
}

async function dispatchCdpMouseClick(
  cdp: CDPSession,
  x: number,
  y: number,
  clickCount: 1 | 2,
) {
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    buttons: 1,
    clickCount,
  });
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x,
    y,
    button: "left",
    buttons: 0,
    clickCount,
  });
}

async function dispatchTouchDoubleTap(locator: Locator, point?: RelativePoint) {
  await locator.evaluate((element, offset: RelativePoint | null) => {
    const rect = element.getBoundingClientRect();
    const x = rect.left + (offset ? offset.x : rect.width / 2);
    const y = rect.top + (offset ? offset.y : rect.height / 2);
    for (let tap = 0; tap < 2; tap += 1) {
      const touch = new Touch({
        identifier: 12,
        target: element,
        clientX: x,
        clientY: y,
        pageX: x + window.scrollX,
        pageY: y + window.scrollY,
        screenX: x,
        screenY: y,
      });
      element.dispatchEvent(
        new TouchEvent("touchstart", {
          bubbles: true,
          cancelable: true,
          touches: [touch],
          targetTouches: [touch],
          changedTouches: [touch],
        }),
      );
      element.dispatchEvent(
        new TouchEvent("touchend", {
          bubbles: true,
          cancelable: true,
          touches: [],
          targetTouches: [],
          changedTouches: [touch],
        }),
      );
    }
  }, point ?? null);
}

async function dispatchPinchStart(locator: Locator, distance: number) {
  await locator.evaluate((element, startDistance) => {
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
    const first = makeTouch(21, centerX - startDistance / 2);
    const second = makeTouch(22, centerX + startDistance / 2);
    element.dispatchEvent(
      new TouchEvent("touchstart", {
        bubbles: true,
        cancelable: true,
        touches: [first, second],
        targetTouches: [first, second],
        changedTouches: [first, second],
      }),
    );
  }, distance);
}

async function dispatchPinchMove(locator: Locator, distance: number) {
  await locator.evaluate((element, currentDistance) => {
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
    const first = makeTouch(21, centerX - currentDistance / 2);
    const second = makeTouch(22, centerX + currentDistance / 2);
    element.dispatchEvent(
      new TouchEvent("touchmove", {
        bubbles: true,
        cancelable: true,
        touches: [first, second],
        targetTouches: [first, second],
        changedTouches: [first, second],
      }),
    );
  }, distance);
}

async function dispatchPointerPinch(
  locator: Locator,
  phase: "start" | "move" | "end",
  distance: number,
  pointerIds: [number, number] = [41, 42],
) {
  await locator.evaluate(
    (element, detail) => {
      const rect = element.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const makeEvent = (
        type: string,
        pointerId: number,
        clientX: number,
        isPrimary: boolean,
      ) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId,
          pointerType: "touch",
          isPrimary,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX,
          clientY: centerY,
        });
      const [firstId, secondId] = detail.pointerIds;
      if (detail.phase === "start") {
        element.dispatchEvent(
          makeEvent(
            "pointerdown",
            firstId,
            centerX - detail.distance / 2,
            true,
          ),
        );
        element.dispatchEvent(
          makeEvent(
            "pointerdown",
            secondId,
            centerX + detail.distance / 2,
            false,
          ),
        );
        return;
      }
      if (detail.phase === "move") {
        element.dispatchEvent(
          makeEvent(
            "pointermove",
            firstId,
            centerX - detail.distance / 2,
            true,
          ),
        );
        element.dispatchEvent(
          makeEvent(
            "pointermove",
            secondId,
            centerX + detail.distance / 2,
            false,
          ),
        );
        return;
      }
      element.dispatchEvent(
        makeEvent("pointerup", firstId, centerX - detail.distance / 2, true),
      );
      element.dispatchEvent(
        makeEvent("pointerup", secondId, centerX + detail.distance / 2, false),
      );
    },
    { phase, distance, pointerIds },
  );
}

async function dispatchPinchEnd(locator: Locator) {
  await locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const touch = new Touch({
      identifier: 21,
      target: element,
      clientX: x,
      clientY: y,
      pageX: x + window.scrollX,
      pageY: y + window.scrollY,
      screenX: x,
      screenY: y,
    });
    element.dispatchEvent(
      new TouchEvent("touchend", {
        bubbles: true,
        cancelable: true,
        touches: [],
        targetTouches: [],
        changedTouches: [touch],
      }),
    );
  });
}

async function dispatchTouchDrag(
  locator: Locator,
  options: {
    dx: number;
    dy: number;
    startOffsetX?: number;
    startOffsetY?: number;
  },
) {
  await locator.evaluate((element, drag) => {
    const rect = element.getBoundingClientRect();
    const startX = rect.left + (drag.startOffsetX ?? rect.width / 2);
    const startY = rect.top + (drag.startOffsetY ?? rect.height / 2);
    const endX = startX + drag.dx;
    const endY = startY + drag.dy;
    const makeTouch = (x: number, y: number) =>
      new Touch({
        identifier: 31,
        target: element,
        clientX: x,
        clientY: y,
        pageX: x + window.scrollX,
        pageY: y + window.scrollY,
        screenX: x,
        screenY: y,
      });
    const start = makeTouch(startX, startY);
    const end = makeTouch(endX, endY);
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
  }, options);
}

async function readZoomAttributes(page: Page) {
  const transform = page.getByTestId("viewer-zoom-transform");
  return {
    scale: await transform.getAttribute("data-zoom-scale"),
    x: Number((await transform.getAttribute("data-zoom-x")) ?? "0"),
    y: Number((await transform.getAttribute("data-zoom-y")) ?? "0"),
  };
}

type RectLike = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

async function readDisplayImageRect(locator: Locator): Promise<RectLike> {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    };
  });
}

async function readStageRect(page: Page): Promise<RectLike> {
  return page.getByTestId("viewer-stage").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    };
  });
}

async function waitForDisplayImageReady(page: Page) {
  const displayImage = cellDialog(page).getByTestId(
    "cell-dialog-display-image",
  );
  await expect(displayImage).toHaveClass(/opacity-100/, { timeout: 10_000 });
  await expect
    .poll(() =>
      displayImage.evaluate((element) => {
        const image = element as HTMLImageElement;
        return image.complete && image.naturalWidth > 0;
      }),
    )
    .toBe(true);
  await waitForAnimationFrames(page, 2);
  return displayImage;
}

async function readZoomTransformMetrics(page: Page) {
  return page.getByTestId("viewer-zoom-transform").evaluate((element) => {
    const transform = window.getComputedStyle(element).transform;
    if (!transform || transform === "none") {
      return {
        transform: transform || "none",
        hasMatrix: false,
        scaleX: 1,
        scaleY: 1,
        translateX: 0,
        translateY: 0,
      };
    }
    const matrix = new DOMMatrixReadOnly(transform);
    return {
      transform,
      hasMatrix: /^matrix\(/.test(transform),
      scaleX: matrix.a,
      scaleY: matrix.d,
      translateX: matrix.e,
      translateY: matrix.f,
    };
  });
}

async function expectVisualZoom(
  page: Page,
  image: Locator,
  expectedScale: number,
  baseRect: RectLike,
) {
  await expect(cellDialog(page)).toHaveAttribute(
    "data-viewer-zoom-scale",
    expectedScale.toFixed(2),
  );
  await waitForAnimationFrames(page, 2);
  const metrics = await readZoomTransformMetrics(page);
  if (expectedScale <= 1.01) {
    expect(
      metrics.hasMatrix,
      `1× 时 transform 应还原为 none，实际 ${metrics.transform}`,
    ).toBe(false);
    const rect = await readDisplayImageRect(image);
    expect(
      Math.abs(rect.width - baseRect.width),
      "还原后图片宽度应恢复原尺寸",
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(rect.height - baseRect.height),
      "还原后图片高度应恢复原尺寸",
    ).toBeLessThanOrEqual(1.5);
    return;
  }

  expect(
    metrics.hasMatrix,
    `缩放后应包含真实 matrix，实际 ${metrics.transform}`,
  ).toBe(true);
  expect(metrics.transform).toMatch(/^matrix\(/);
  expect(metrics.scaleX).toBeCloseTo(expectedScale, 2);
  expect(metrics.scaleY).toBeCloseTo(expectedScale, 2);
  const rect = await readDisplayImageRect(image);
  expect(
    Math.abs(rect.width / baseRect.width - expectedScale),
    `图片宽度缩放比例应接近 ${expectedScale}`,
  ).toBeLessThan(0.02);
  expect(
    Math.abs(rect.height / baseRect.height - expectedScale),
    `图片高度缩放比例应接近 ${expectedScale}`,
  ).toBeLessThan(0.02);
}

function expectImageCrossesStage(
  imageRect: RectLike,
  stageRect: RectLike,
  label: string,
) {
  expect(
    imageRect.right,
    `${label}: 图片右边缘应越过舞台左边缘`,
  ).toBeGreaterThan(stageRect.left);
  expect(
    imageRect.left,
    `${label}: 图片左边缘应位于舞台右边缘左侧`,
  ).toBeLessThan(stageRect.right);
  expect(
    imageRect.bottom,
    `${label}: 图片底边缘应越过舞台顶边缘`,
  ).toBeGreaterThan(stageRect.top);
  expect(
    imageRect.top,
    `${label}: 图片顶边缘应位于舞台底边缘上方`,
  ).toBeLessThan(stageRect.bottom);
}

async function readActiveElementInfo(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) return null;
    const style = window.getComputedStyle(active);
    const outlineVisible =
      style.outlineStyle !== "none" &&
      Number.parseFloat(style.outlineWidth || "0") > 0;
    const ringVisible = Boolean(style.boxShadow) && style.boxShadow !== "none";
    return {
      testId: active.getAttribute("data-testid"),
      ariaLabel: active.getAttribute("aria-label"),
      xIndex: active.getAttribute("data-x-index"),
      rowIndex:
        active
          .closest('[data-testid="run-grid-row"]')
          ?.getAttribute("data-row-index") ?? null,
      columnIndex: (() => {
        const row = active.closest('[data-testid="run-grid-row"]');
        if (!row) return null;
        const buttons = Array.from(
          row.querySelectorAll('button[aria-label="打开单元格预览"]'),
        );
        return buttons.indexOf(active);
      })(),
      matchesFocusVisible: active.matches(":focus-visible"),
      outlineVisible,
      ringVisible,
    };
  });
}

async function expectTriggerFocusRestored(
  page: Page,
  yIndex: number,
  columnIndex = 0,
) {
  await expect
    .poll(
      async () => {
        const info = await readActiveElementInfo(page);
        if (!info) return null;
        return {
          ariaLabel: info.ariaLabel,
          rowIndex: info.rowIndex,
          columnIndex: info.columnIndex,
        };
      },
      { timeout: 5_000, message: `焦点应恢复到行 ${yIndex} 的预览按钮` },
    )
    .toEqual({
      ariaLabel: "打开单元格预览",
      rowIndex: String(yIndex),
      columnIndex,
    });
}

async function expectHomeFixture(page: Page, locale: "zh" | "en") {
  await page.goto(`/${locale}`);
  const cards = page.locator('main a[href*="/models/"]');
  await expect(cards.first(), "首页模型卡片应可见").toBeVisible({
    timeout: 10_000,
  });
  const count = await cards.count();
  const firstHref = await cards.first().getAttribute("href");
  if (count !== 2 || !firstHref?.includes(HOME_RUN_DIR)) {
    test.skip(true, "需要 no-env 首页确定性数据（e2e-in-progress-run）");
  }
  await expect(cards).toHaveCount(2);
}

async function installRowOverride(
  page: Page,
  buildPayload: (yIndex: number) => unknown,
  onRequest?: (yIndex: number) => void | Promise<void>,
) {
  const releaseBase = `runs/${MOCK_MODEL_VIEW_RUN_DIR}/view/v2/${MOCK_MODEL_VIEW_RELEASE_ID}`;
  await page.route(
    new RegExp(`/${releaseBase}/rows/public/\\d+\\.json(\\?.*)?$`),
    async (route) => {
      const match = route.request().url().match(PUBLIC_ROW_URL_PATTERN);
      const yIndex = match ? Number(match[1]) : 0;
      const resolvedYIndex = Number.isFinite(yIndex) ? yIndex : 0;
      await onRequest?.(resolvedYIndex);
      await route.fulfill({ json: buildPayload(resolvedYIndex) });
    },
  );
}

function buildTask27RowPayload(options: {
  yIndex: number;
  xCount: number;
  categoryForX?: (xIndex: number) => string;
  emptyXIndexes?: number[];
  positivePromptFor?: (xIndex: number, yIndex: number) => string;
  promptHashFor?: (xIndex: number, yIndex: number) => string;
  seedFor?: (xIndex: number, yIndex: number) => string;
  yValueFor?: (yIndex: number) => string;
}) {
  const {
    yIndex,
    xCount,
    categoryForX = () => "normal",
    emptyXIndexes = [],
    positivePromptFor = (xIndex) => `task27 prompt ${xIndex}-${yIndex}`,
    promptHashFor = (xIndex) => `task27-prompt-${xIndex}-${yIndex}`,
    seedFor = (xIndex) => String(30_000 + xIndex * 100 + yIndex),
    yValueFor = (index) => `第 ${index} 行`,
  } = options;
  const emptyXSet = new Set(emptyXIndexes);
  return {
    run_dir: MOCK_MODEL_VIEW_RUN_DIR,
    y_index: yIndex,
    cells: Array.from({ length: xCount }, (_, xIndex) => ({
      x_index: xIndex,
      y_index: yIndex,
      items: emptyXSet.has(xIndex)
        ? []
        : [
            {
              batch_index: 0,
              category: categoryForX(xIndex),
              width: 512,
              height: 768,
              blurhash: MOCK_MODEL_VIEW_BLURHASH,
              meta: {
                seed: seedFor(xIndex, yIndex),
                prompt_hash: promptHashFor(xIndex, yIndex),
                positive_prompt: positivePromptFor(xIndex, yIndex),
                y_value: yValueFor(yIndex),
              },
              thumb: {
                webp: {
                  bucket: "public",
                  cache_key: `task27-thumb-${xIndex}-${yIndex}`,
                  key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/thumb_webp.webp`,
                },
              },
              display: {
                webp: {
                  bucket: "public",
                  cache_key: `task27-display-${xIndex}-${yIndex}`,
                  key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/display_webp.webp`,
                },
              },
            },
          ],
    })),
  };
}

function buildLockedBootstrap(rowCount: number) {
  const yIndexes = Array.from({ length: rowCount }, (_, index) => index);
  const yLabels = yIndexes.map((yIndex) => `第 ${yIndex} 行`);
  return {
    run: {
      run_id: "task27-locked-run-id",
      created_at: "2026-07-19T00:00:00.000Z",
      run_dir: MOCK_MODEL_VIEW_RUN_DIR,
      selection: { total_cells: TWO_SCENES.length * rowCount },
      model: {
        name: "Task 27 Locked Model",
        description: {
          zh: "锁定态测试数据。",
          en: "Locked-state test data.",
        },
      },
      workflow: null,
    },
    xLabels: TWO_SCENES.map((scene) => scene.description.zh),
    yLabels,
    x_columns: TWO_SCENES.map((scene) => ({
      type: scene.type,
      description: scene.description,
    })),
    y_indexes: yIndexes,
    y_labels: yLabels,
    prompts: [],
    blurhash_cells: yIndexes.flatMap((yIndex) =>
      TWO_SCENES.map((_, xIndex) => ({
        x_index: xIndex,
        y_index: yIndex,
        batch_index: 0,
        category: xIndex === 1 ? "nsfw" : "normal",
        width: 512,
        height: 768,
        blurhash: MOCK_MODEL_VIEW_BLURHASH,
      })),
    ),
  };
}

const PRIVATE_MEDIA_PROOF = "task27-private-proof";
const PRIVATE_GRANT_OLD = "task27-grant-old";
const PRIVATE_GRANT_NEW = "task27-grant-new";

function buildPrivateDisplayRowPayload(yIndex: number) {
  return {
    run_dir: MOCK_MODEL_VIEW_RUN_DIR,
    y_index: yIndex,
    cells: [0, 1].map((xIndex) => ({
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
            seed: "777",
            prompt_id: null,
            prompt_hash: "task27-private-hash",
            positive_prompt: "private proof prompt",
            y_value: `第 ${yIndex} 行`,
          },
          thumb: {
            webp: {
              bucket: "public",
              cache_key: `task27-private-thumb-${xIndex}-${yIndex}`,
              key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/thumb_webp.webp`,
            },
          },
          display: {
            webp: {
              bucket: "private",
              cache_key: `task27-private-display-${xIndex}-${yIndex}`,
              key: `runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/${xIndex}-${yIndex}/display_webp.webp`,
            },
          },
          private_key_proof: PRIVATE_MEDIA_PROOF,
        },
      ],
    })),
  };
}

type PrivateMediaRequest = {
  key: string;
  grant: string | null;
  proof: string | null;
  index: number;
};

type PrivateMediaResult = {
  status: number;
  contentType?: string;
  body?: string;
  json?: unknown;
};

type PrivateScenarioState = {
  accessCalls: number;
  privateRowRequests: number;
  mediaRequests: Array<PrivateMediaRequest & { status: number }>;
  directPublicDisplayRequests: string[];
};

async function installPrivateScenario(
  page: Page,
  onMedia: (request: PrivateMediaRequest) => PrivateMediaResult,
): Promise<PrivateScenarioState> {
  const state: PrivateScenarioState = {
    accessCalls: 0,
    privateRowRequests: 0,
    mediaRequests: [],
    directPublicDisplayRequests: [],
  };

  page.on("request", (request) => {
    const url = request.url();
    try {
      const parsed = new URL(url);
      if (
        parsed.pathname.startsWith("/runs/") &&
        parsed.pathname.endsWith("/display_webp.webp")
      ) {
        state.directPublicDisplayRequests.push(url);
      }
    } catch {
      // Ignore non-URL requests.
    }
  });

  await page.route(
    new RegExp(`/api/comfyui/run/${MOCK_MODEL_VIEW_RUN_DIR}/access(?:\\?|$)`),
    async (route) => {
      state.accessCalls += 1;
      const grant =
        state.accessCalls === 1 ? PRIVATE_GRANT_OLD : PRIVATE_GRANT_NEW;
      await route.fulfill({
        json: {
          run_dir: MOCK_MODEL_VIEW_RUN_DIR,
          release_id: MOCK_MODEL_VIEW_RELEASE_ID,
          viewer_variant: "auth_sfw",
          grant,
          expires_at: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
        },
      });
    },
  );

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
      state.privateRowRequests += 1;
      const yIndex = Number(rowMatch[1]);
      await route.fulfill({
        json: buildPrivateDisplayRowPayload(
          Number.isFinite(yIndex) ? yIndex : 0,
        ),
      });
      return;
    }

    if (key.includes("/media/")) {
      const index = state.mediaRequests.length + 1;
      const mediaRequest: PrivateMediaRequest = { key, grant, proof, index };
      const result = onMedia(mediaRequest);
      state.mediaRequests.push({ ...mediaRequest, status: result.status });
      if (result.json !== undefined) {
        await route.fulfill({ status: result.status, json: result.json });
      } else {
        const headers: Record<string, string> = {};
        if (result.contentType) {
          headers["content-type"] = result.contentType;
        }
        await route.fulfill({
          status: result.status,
          headers,
          body: result.body ?? "",
        });
      }
      return;
    }

    await route.fulfill({ status: 404, json: { error: "not found" } });
  });

  return state;
}

async function setupAuthedPrivatePage(
  page: Page,
  onMedia: (request: PrivateMediaRequest) => PrivateMediaResult,
) {
  await installModelViewMock(page, {
    xColumns: TWO_SCENES,
    rowCount: 2,
    buildImageBody: buildSceneSvg,
  });
  await installRowOverride(page, (yIndex) =>
    buildPrivateDisplayRowPayload(yIndex),
  );
  const state = await installPrivateScenario(page, onMedia);
  await installMockAuthCookie(page);
  await gotoModelDetail(page);

  await expect
    .poll(
      async () => {
        await broadcastMockAuthSession(page);
        return page
          .getByRole("banner")
          .getByRole("button", { name: /用户菜单|User menu/ })
          .count();
      },
      { timeout: 8_000, intervals: [200, 400] },
    )
    .toBeGreaterThan(0);
  await expect.poll(() => state.accessCalls, { timeout: 10_000 }).toBe(1);
  await expect
    .poll(() => state.privateRowRequests, { timeout: 10_000 })
    .toBeGreaterThan(0);
  await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
  await waitForAnimationFrames(page, 3);
  return state;
}

function getMockSupabaseProjectRef() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return "127";
  return new URL(supabaseUrl).hostname.split(".")[0] || "127";
}

function buildMockAuthState() {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const user = {
    id: "e2e-task27-mock-user",
    aud: "authenticated",
    role: "authenticated",
    email: "task27-mock@example.com",
    email_confirmed_at: new Date(nowSeconds * 1000).toISOString(),
    phone: "",
    confirmed_at: new Date(nowSeconds * 1000).toISOString(),
    last_sign_in_at: new Date(nowSeconds * 1000).toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "Task27 Mock" },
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
  const storageKey = `sb-${getMockSupabaseProjectRef()}-auth-token`;
  return { user, session, storageKey };
}

async function installMockAuthCookie(page: Page) {
  const { session, storageKey } = buildMockAuthState();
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

test.describe("task 27: 触摸模拟缩放与手势仲裁", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("双指捏合拉远放大，再两指捏合拉近可逐步缩小并还原至 1.00", async ({
    page,
  }) => {
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 20,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await openFirstModelCell(page);

    const dialog = cellDialog(page);
    const stage = page.getByTestId("viewer-stage");
    const displayImage = await waitForDisplayImageReady(page);
    const baseRect = await readDisplayImageRect(displayImage);
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expectVisualZoom(page, displayImage, 1, baseRect);

    await dispatchPinchStart(stage, 100);
    await dispatchPinchMove(stage, 200);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
    await expect(page.getByTestId("viewer-zoom-transform")).toHaveAttribute(
      "data-zoom-scale",
      "2.00",
    );
    await expectVisualZoom(page, displayImage, 2, baseRect);
    await dispatchPinchEnd(stage);

    await dispatchPinchStart(stage, 200);
    await dispatchPinchMove(stage, 150);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
    await expectVisualZoom(page, displayImage, 1.5, baseRect);
    await dispatchPinchMove(stage, 100);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expectVisualZoom(page, displayImage, 1, baseRect);
    await dispatchPinchEnd(stage);
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
  });

  test("双指多 PointerEvent 捏合缩放生效并还原", async ({ page }) => {
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 20,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await openFirstModelCell(page);

    const dialog = cellDialog(page);
    const stage = page.getByTestId("viewer-stage");
    const displayImage = await waitForDisplayImageReady(page);
    const baseRect = await readDisplayImageRect(displayImage);

    await dispatchPointerPinch(stage, "start", 100);
    await dispatchPointerPinch(stage, "move", 200);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
    await expectVisualZoom(page, displayImage, 2, baseRect);
    await dispatchPointerPinch(stage, "end", 200);

    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expect(page.getByTestId("viewer-current-scene")).toContainText("1/4");
    await page.getByTestId("viewer-zoom-reset-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expectVisualZoom(page, displayImage, 1, baseRect);
  });

  test("双击缩放与还原不误切控制层，单击轻触等待超过双击判定窗口后正常显隐控制层", async ({
    page,
  }) => {
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 20,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await openFirstModelCell(page);

    const dialog = cellDialog(page);
    const stage = page.getByTestId("viewer-stage");
    const displayImage = await waitForDisplayImageReady(page);
    const baseRect = await readDisplayImageRect(displayImage);

    await dispatchTouchDoubleTap(stage, { x: 60, y: 120 });
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.50");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expectVisualZoom(page, displayImage, 2.5, baseRect);
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");

    await dispatchTouchDoubleTap(stage, { x: 60, y: 120 });
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expectVisualZoom(page, displayImage, 1, baseRect);
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");

    await dispatchTouchTap(stage, { x: 60, y: 120 });
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "false");
    await expect(page.getByTestId("viewer-top-bar")).toHaveAttribute(
      "aria-hidden",
      "true",
    );

    await dispatchTouchTap(stage, { x: 60, y: 120 });
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expect(page.getByTestId("viewer-top-bar")).toHaveAttribute(
      "aria-hidden",
      "false",
    );
  });

  test("显式放大/缩小/重置按钮热区 ≥44px，百分比同步，1× 时缩小与重置禁用", async ({
    page,
  }) => {
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 20,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await openFirstModelCell(page);

    const dialog = cellDialog(page);
    const zoomIn = page.getByTestId("viewer-zoom-in-btn");
    const zoomOut = page.getByTestId("viewer-zoom-out-btn");
    const zoomReset = page.getByTestId("viewer-zoom-reset-btn");
    const displayImage = await waitForDisplayImageReady(page);
    const baseRect = await readDisplayImageRect(displayImage);

    await expectTouchTarget(zoomIn, "放大按钮");
    await expectTouchTarget(zoomOut, "缩小按钮");
    await expectTouchTarget(zoomReset, "重置缩放按钮");
    await expect(zoomReset).toHaveText("100%");
    await expect(zoomIn).toBeEnabled();
    await expect(zoomOut).toBeDisabled();
    await expect(zoomReset).toBeDisabled();
    await expectVisualZoom(page, displayImage, 1, baseRect);

    await zoomIn.click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
    await expect(zoomReset).toHaveText("150%");
    await expect(zoomOut).toBeEnabled();
    await expect(zoomReset).toBeEnabled();
    await expectVisualZoom(page, displayImage, 1.5, baseRect);

    await zoomOut.click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(zoomReset).toHaveText("100%");
    await expect(zoomOut).toBeDisabled();
    await expect(zoomReset).toBeDisabled();
    await expectVisualZoom(page, displayImage, 1, baseRect);

    await zoomIn.click();
    await zoomIn.click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expect(zoomReset).toHaveText("200%");
    await expectVisualZoom(page, displayImage, 2, baseRect);

    await zoomReset.click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expect(zoomReset).toHaveText("100%");
    await expect(zoomOut).toBeDisabled();
    await expect(zoomReset).toBeDisabled();
    await expectVisualZoom(page, displayImage, 1, baseRect);
  });

  test("放大后触摸拖动平移被边界钳制且绝不切图，还原后滑动/按钮切图稳定，放大切图自动重置", async ({
    page,
  }) => {
    test.slow();
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 20,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await openFirstModelCell(page);

    const dialog = cellDialog(page);
    const stage = page.getByTestId("viewer-stage");
    const sceneSummary = page.getByTestId("viewer-current-scene");
    const artistSummary = page.getByTestId("viewer-current-artist");
    const displayImage = await waitForDisplayImageReady(page);
    const baseRect = await readDisplayImageRect(displayImage);
    const stageRect = await readStageRect(page);

    const sceneTextBefore = await sceneSummary.textContent();
    const artistTextBefore = await artistSummary.textContent();
    const imageSrcBefore = await displayImage.getAttribute("src");

    const stageBox = await stage.boundingBox();
    expect(stageBox).not.toBeNull();
    const startOffsetY = stageBox!.height / 2;

    await page.getByTestId("viewer-zoom-in-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
    await page.getByTestId("viewer-zoom-in-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
    await expect(displayImage).toHaveAttribute("src", imageSrcBefore ?? "");
    await expectVisualZoom(page, displayImage, 2, baseRect);

    const baseImageRect = baseRect;
    expect(
      baseImageRect.width * 2,
      "移动端 390 宽舞台下 2× 图片应超出舞台外框宽度",
    ).toBeGreaterThan(stageRect.width + 2);

    const rectBeforePan = await readDisplayImageRect(displayImage);
    await dispatchTouchDrag(stage, {
      dx: 120,
      dy: 60,
      startOffsetX: 30,
      startOffsetY,
    });
    await expect
      .poll(async () => (await readZoomAttributes(page)).x)
      .toBeGreaterThan(50);
    await waitForAnimationFrames(page);
    const afterFirstPan = await readZoomAttributes(page);
    expect(afterFirstPan.y, "竖向平移坐标应变化").toBeGreaterThan(20);
    expect(afterFirstPan.scale).toBe("2.00");
    const rectAfterFirstPan = await readDisplayImageRect(displayImage);
    expect(
      rectAfterFirstPan.left - rectBeforePan.left,
      "平移后图片真实矩形应向右移动",
    ).toBeGreaterThan(49);
    expect(
      rectAfterFirstPan.top - rectBeforePan.top,
      "平移后图片真实矩形应向下移动",
    ).toBeGreaterThan(19);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");

    // 向右拖至极限：图片真实左缘应贴合舞台外框左缘（不能因 padding 留下空白）
    await dispatchTouchDrag(stage, {
      dx: stageRect.width,
      dy: 0,
      startOffsetX: 20,
      startOffsetY,
    });
    await waitForAnimationFrames(page);
    const rightLimitRect = await readDisplayImageRect(displayImage);
    expect(
      Math.abs(rightLimitRect.left - stageRect.left),
      `移动端向右极限平移后图片左缘应贴合舞台左缘（差值 ${rightLimitRect.left - stageRect.left}px）`,
    ).toBeLessThanOrEqual(2);
    expectImageCrossesStage(rightLimitRect, stageRect, "移动端向右极限平移");

    await dispatchTouchDrag(stage, {
      dx: stageRect.width,
      dy: 0,
      startOffsetX: 20,
      startOffsetY,
    });
    await waitForAnimationFrames(page);
    const repeatedRightRect = await readDisplayImageRect(displayImage);
    expect(
      Math.abs(repeatedRightRect.left - stageRect.left),
      "移动端重复向右平移仍应贴合舞台左缘",
    ).toBeLessThanOrEqual(2);

    // 向左拖至极限：图片真实右缘应贴合舞台外框右缘
    await dispatchTouchDrag(stage, {
      dx: -stageRect.width * 2,
      dy: 0,
      startOffsetX: stageRect.width - 20,
      startOffsetY,
    });
    await waitForAnimationFrames(page);
    const leftLimitRect = await readDisplayImageRect(displayImage);
    expect(
      Math.abs(leftLimitRect.right - stageRect.right),
      `移动端向左极限平移后图片右缘应贴合舞台右缘（差值 ${leftLimitRect.right - stageRect.right}px）`,
    ).toBeLessThanOrEqual(2);
    expectImageCrossesStage(leftLimitRect, stageRect, "移动端向左极限平移");

    expect(await sceneSummary.textContent()).toBe(sceneTextBefore);
    expect(await artistSummary.textContent()).toBe(artistTextBefore);
    await expect(displayImage).toHaveAttribute("src", imageSrcBefore ?? "");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");

    await page.getByTestId("viewer-zoom-reset-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expectVisualZoom(page, displayImage, 1, baseRect);

    // 小于阈值的轻滑与斜向滑动不触发切图
    await dispatchTouchSwipe(stage, 30);
    await waitForAnimationFrames(page);
    expect(await sceneSummary.textContent()).toBe(sceneTextBefore);
    await dispatchTouchSwipe(stage, 140, 140);
    await waitForAnimationFrames(page);
    expect(await sceneSummary.textContent()).toBe(sceneTextBefore);

    // 1× 状态下左右滑动恢复切图，可重复
    await dispatchTouchSwipe(stage, -140);
    await expect(sceneSummary).toContainText("2/4");
    await expect(sceneSummary).toContainText("霓虹夜巷");
    await expect(artistSummary).toContainText("#1/20");
    await expect(displayImage).toHaveAttribute(
      "src",
      /\/media\/1-0\/display_webp\.webp$/,
    );

    await dispatchTouchSwipe(stage, 140);
    await expect(sceneSummary).toContainText("1/4");
    await expect(sceneSummary).toContainText("暖阳街景");
    await expect(displayImage).toHaveAttribute(
      "src",
      /\/media\/0-0\/display_webp\.webp$/,
    );

    await dispatchTouchSwipe(stage, -140);
    await expect(sceneSummary).toContainText("2/4");
    await dispatchTouchSwipe(stage, 140);
    await expect(sceneSummary).toContainText("1/4");

    // 左右按钮切图
    await page.getByTestId("viewer-next-btn").click();
    await expect(sceneSummary).toContainText("2/4");
    await page.getByTestId("viewer-prev-btn").click();
    await expect(sceneSummary).toContainText("1/4");

    // 放大状态下通过按钮切图会自动重置回 1.00
    await page.getByTestId("viewer-zoom-in-btn").click();
    await page.getByTestId("viewer-zoom-in-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await page.getByTestId("viewer-next-btn").click();
    await expect(sceneSummary).toContainText("2/4");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");

    // 放大状态下通过键盘方向键切图同样自动重置
    await page.getByTestId("viewer-zoom-in-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
    await page.keyboard.press("ArrowRight");
    await expect(sceneSummary).toContainText("3/4");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
  });
});

test.describe("task 27: 桌面端缩放与平移", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("键盘 +/=/ -/0 缩放重置，且 Ctrl/Meta 组合键未被拦截阻断", async ({
    page,
  }) => {
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 20,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await openFirstModelCell(page);

    const dialog = cellDialog(page);
    const displayImage = await waitForDisplayImageReady(page);
    const baseRect = await readDisplayImageRect(displayImage);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expectVisualZoom(page, displayImage, 1, baseRect);

    await page.keyboard.press("Equal");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
    await expectVisualZoom(page, displayImage, 1.5, baseRect);
    await page.keyboard.press("Shift+Equal");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expectVisualZoom(page, displayImage, 2, baseRect);
    await page.keyboard.press("Minus");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
    await expectVisualZoom(page, displayImage, 1.5, baseRect);
    await page.keyboard.press("Minus");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expectVisualZoom(page, displayImage, 1, baseRect);

    await page.keyboard.press("Shift+Equal");
    await page.keyboard.press("Equal");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expectVisualZoom(page, displayImage, 2, baseRect);
    await page.keyboard.press("Digit0");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expectVisualZoom(page, displayImage, 1, baseRect);

    type KeyLogEntry = {
      key: string;
      ctrlKey: boolean;
      metaKey: boolean;
      defaultPrevented: boolean;
    };
    await page.evaluate(() => {
      const log: KeyLogEntry[] = [];
      (window as unknown as { __task27KeyLog: KeyLogEntry[] }).__task27KeyLog =
        log;
      window.addEventListener("keydown", (event) => {
        log.push({
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          defaultPrevented: event.defaultPrevented,
        });
      });
    });

    await page.keyboard.press("Control+Equal");
    await page.keyboard.press("Control+Minus");
    await page.keyboard.press("Control+Digit0");
    await page.keyboard.press("Meta+Equal");
    await page.keyboard.press("Meta+Minus");
    await page.keyboard.press("Meta+Digit0");

    const keyLog = await page.evaluate(
      () =>
        (window as unknown as { __task27KeyLog?: KeyLogEntry[] })
          .__task27KeyLog ?? [],
    );
    const modifierEntries = keyLog.filter(
      (entry) => entry.ctrlKey || entry.metaKey,
    );
    expect(modifierEntries.length).toBeGreaterThanOrEqual(6);
    for (const entry of modifierEntries) {
      expect(
        entry.defaultPrevented,
        `Ctrl/Meta 组合键 ${entry.key} 不应被应用拦截`,
      ).toBe(false);
    }
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
  });

  test("鼠标双击放大/还原、拖拽平移不切图、滚轮缩放，关闭重开后自动重置为 1.00", async ({
    page,
  }) => {
    test.slow();
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 20,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await openFirstModelCell(page);

    const dialog = cellDialog(page);
    const stage = page.getByTestId("viewer-stage");
    const sceneSummary = page.getByTestId("viewer-current-scene");
    const artistSummary = page.getByTestId("viewer-current-artist");
    const displayImage = await waitForDisplayImageReady(page);
    const baseRect = await readDisplayImageRect(displayImage);
    const stageRect = await readStageRect(page);
    const sceneBefore = await sceneSummary.textContent();
    const artistBefore = await artistSummary.textContent();
    const imageSrcBefore = await displayImage.getAttribute("src");

    await stage.dblclick();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.50");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expectVisualZoom(page, displayImage, 2.5, baseRect);
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");

    await stage.dblclick();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expectVisualZoom(page, displayImage, 1, baseRect);
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");

    await page.getByTestId("viewer-zoom-in-btn").click();
    await page.getByTestId("viewer-zoom-in-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expectVisualZoom(page, displayImage, 2, baseRect);

    const stageBox = await stage.boundingBox();
    expect(stageBox).not.toBeNull();
    const startX = stageBox!.x + stageBox!.width / 2;
    const startY = stageBox!.y + stageBox!.height / 2;

    // 2× 下竖图宽度小于宽屏舞台：水平拖动后图片真实中心必须仍与舞台中心对齐，仅允许竖向平移。
    expect(
      baseRect.width * 2,
      "桌面宽屏 2× 竖图宽度不应超过舞台外框宽度",
    ).toBeLessThanOrEqual(stageRect.width + 2);
    const beforeTwoXDrag = await readDisplayImageRect(displayImage);
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 180, startY + 40, { steps: 5 });
    await page.mouse.up();
    await expect
      .poll(async () => (await readZoomAttributes(page)).y)
      .toBeGreaterThan(10);
    const afterTwoXDrag = await readZoomAttributes(page);
    expect(afterTwoXDrag.y).toBeGreaterThan(10);
    expect(afterTwoXDrag.scale).toBe("2.00");
    const afterTwoXDragRect = await readDisplayImageRect(displayImage);
    expect(afterTwoXDragRect.top).toBeGreaterThan(beforeTwoXDrag.top);
    expect(
      Math.abs(
        (afterTwoXDragRect.left + afterTwoXDragRect.right) / 2 -
          (stageRect.left + stageRect.right) / 2,
      ),
      "2× 竖图水平拖动后图片中心应保持与舞台中心对齐",
    ).toBeLessThanOrEqual(2);
    expect(await sceneSummary.textContent()).toBe(sceneBefore);
    expect(await artistSummary.textContent()).toBe(artistBefore);
    await expect(displayImage).toHaveAttribute("src", imageSrcBefore ?? "");
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");

    // 继续放大到 4×，向正/负两个方向大力拖动，图片边缘应分别贴合舞台边缘且不越界留白。
    for (let click = 0; click < 4; click += 1) {
      await page.getByTestId("viewer-zoom-in-btn").click();
    }
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "4.00");
    await expectVisualZoom(page, displayImage, 4, baseRect);
    expect(
      baseRect.width * 4,
      "桌面宽屏 4× 图片宽度应超过舞台外框宽度",
    ).toBeGreaterThan(stageRect.width + 2);

    const positiveDragStartX = stageRect.left + stageRect.width / 2;
    const positiveDragStartY = stageRect.top + 80;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await page.mouse.move(positiveDragStartX, positiveDragStartY);
      await page.mouse.down();
      await page.mouse.move(
        positiveDragStartX + 500,
        positiveDragStartY + 360,
        { steps: 6 },
      );
      await page.mouse.up();
      await waitForAnimationFrames(page, 1);
    }
    const afterPositiveLimitRect = await readDisplayImageRect(displayImage);
    expect(
      Math.abs(afterPositiveLimitRect.left - stageRect.left),
      `4× 向右拖至极限后图片左缘应贴合舞台左缘（差值 ${afterPositiveLimitRect.left - stageRect.left}px）`,
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(afterPositiveLimitRect.top - stageRect.top),
      `4× 向下拖至极限后图片顶缘应贴合舞台顶缘（差值 ${afterPositiveLimitRect.top - stageRect.top}px）`,
    ).toBeLessThanOrEqual(2);
    expectImageCrossesStage(
      afterPositiveLimitRect,
      stageRect,
      "桌面宽屏 4× 正向极限平移",
    );

    const negativeDragStartX = stageRect.right - 160;
    const negativeDragStartY = stageRect.bottom - 160;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await page.mouse.move(negativeDragStartX, negativeDragStartY);
      await page.mouse.down();
      await page.mouse.move(
        negativeDragStartX - 500,
        negativeDragStartY - 360,
        { steps: 6 },
      );
      await page.mouse.up();
      await waitForAnimationFrames(page, 1);
    }
    const afterNegativeLimitRect = await readDisplayImageRect(displayImage);
    expect(
      Math.abs(afterNegativeLimitRect.right - stageRect.right),
      `4× 向左拖至极限后图片右缘应贴合舞台右缘（差值 ${afterNegativeLimitRect.right - stageRect.right}px）`,
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(afterNegativeLimitRect.bottom - stageRect.bottom),
      `4× 向上拖至极限后图片底缘应贴合舞台底缘（差值 ${afterNegativeLimitRect.bottom - stageRect.bottom}px）`,
    ).toBeLessThanOrEqual(2);
    expectImageCrossesStage(
      afterNegativeLimitRect,
      stageRect,
      "桌面宽屏 4× 负向极限平移",
    );
    expect(await sceneSummary.textContent()).toBe(sceneBefore);
    expect(await artistSummary.textContent()).toBe(artistBefore);
    await expect(displayImage).toHaveAttribute("src", imageSrcBefore ?? "");
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");

    await page.keyboard.press("Digit0");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expectVisualZoom(page, displayImage, 1, baseRect);

    await page.mouse.move(startX, startY);
    await page.mouse.wheel(0, -120);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
    await expectVisualZoom(page, displayImage, 1.5, baseRect);
    await page.mouse.wheel(0, 120);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expectVisualZoom(page, displayImage, 1, baseRect);

    await page.getByTestId("viewer-zoom-in-btn").click();
    await page.getByTestId("viewer-zoom-in-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await cellOpenButton(page, 0).click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    const reopenedZoom = await readZoomAttributes(page);
    expect(reopenedZoom.x).toBe(0);
    expect(reopenedZoom.y).toBe(0);
  });

  test("较慢的合法桌面双击（间隔超过单击判定窗口）触发双击缩放并恢复被误切的控制层", async ({
    page,
  }) => {
    test.slow();
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 20,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page);
    await openFirstModelCell(page);

    const dialog = cellDialog(page);
    const stage = page.getByTestId("viewer-stage");
    const displayImage = await waitForDisplayImageReady(page);
    const baseRect = await readDisplayImageRect(displayImage);
    const stageBox = await stage.boundingBox();
    expect(stageBox).not.toBeNull();
    const clickX = stageBox!.x + stageBox!.width / 2;
    const clickY = stageBox!.y + stageBox!.height / 2;

    const cdp = await page.context().newCDPSession(page);

    // 第一次双击：真实 CDP 鼠标序列先触发 detail=1 点击及其 timer 切换控制层，
    // 超过判定窗口后再派发完整 detail=2 序列，验证恢复控制层并放大。
    await dispatchCdpMouseClick(cdp, clickX, clickY, 1);
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "false");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await dispatchCdpMouseClick(cdp, clickX, clickY, 2);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.50");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expectVisualZoom(page, displayImage, 2.5, baseRect);
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.50");

    // 第二次慢速双击：还原缩放且控制层保持可见。
    await dispatchCdpMouseClick(cdp, clickX, clickY, 1);
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "false");
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.50");
    await dispatchCdpMouseClick(cdp, clickX, clickY, 2);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await expectVisualZoom(page, displayImage, 1, baseRect);
    await page.waitForTimeout(DOUBLE_TAP_WAIT_MS);
    await expect(dialog).toHaveAttribute("data-viewer-chrome-visible", "true");
    await cdp.detach();
  });
});

test.describe("task 27: 小图 1× 原尺寸与 2× 平移边界回归", () => {
  test.use({ viewport: { width: 1200, height: 800 } });

  test("小图在 1× 保持 320×480 原始尺寸，2× 下水平居中且纵向拖至上下极限精确贴合舞台边缘", async ({
    page,
  }) => {
    test.slow();
    await installModelViewMock(page, {
      xColumns: SINGLE_SCENE,
      rowCount: 4,
      cellDimensions: { width: SMALL_IMAGE_WIDTH, height: SMALL_IMAGE_HEIGHT },
      buildImageBody: buildSmallSceneSvg,
    });
    await gotoModelDetail(page);
    await openFirstModelCell(page);

    const dialog = cellDialog(page);
    const displayImage = await waitForDisplayImageReady(page);
    const stageRect = await readStageRect(page);

    // 1× 小图保持固有 320×480，不放大至填满内容盒
    const baseRect = await readDisplayImageRect(displayImage);
    expect(
      Math.abs(baseRect.width - SMALL_IMAGE_WIDTH),
      `1× 小图宽度应约为 ${SMALL_IMAGE_WIDTH}px，实际 ${baseRect.width}px`,
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(baseRect.height - SMALL_IMAGE_HEIGHT),
      `1× 小图高度应约为 ${SMALL_IMAGE_HEIGHT}px，实际 ${baseRect.height}px`,
    ).toBeLessThanOrEqual(2);
    expect(
      baseRect.height,
      `1× 小图高度应远小于舞台高度 ${stageRect.height}px，未被放大填满内容盒`,
    ).toBeLessThan(stageRect.height - 40);

    await page.getByTestId("viewer-zoom-in-btn").click();
    await page.getByTestId("viewer-zoom-in-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
    const doubledRect = await readDisplayImageRect(displayImage);
    expect(
      Math.abs(doubledRect.width - SMALL_IMAGE_WIDTH * 2),
      `2× 小图宽度应约为 ${SMALL_IMAGE_WIDTH * 2}px，实际 ${doubledRect.width}px`,
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(doubledRect.height - SMALL_IMAGE_HEIGHT * 2),
      `2× 小图高度应约为 ${SMALL_IMAGE_HEIGHT * 2}px，实际 ${doubledRect.height}px`,
    ).toBeLessThanOrEqual(2);
    expect(
      doubledRect.width,
      "2× 小图宽度应小于舞台宽度，才能回归水平居中钳制",
    ).toBeLessThanOrEqual(stageRect.width - 2);
    expect(
      doubledRect.height,
      "2× 小图高度应超出舞台高度，才能回归纵向极限贴合",
    ).toBeGreaterThan(stageRect.height + 2);

    const stageCenterX = stageRect.left + stageRect.width / 2;
    const stageCenterY = stageRect.top + stageRect.height / 2;
    const expectHorizontallyCentered = async (label: string) => {
      const rect = await readDisplayImageRect(displayImage);
      const imageCenterX = (rect.left + rect.right) / 2;
      expect(
        Math.abs(imageCenterX - stageCenterX),
        `${label}后图片中心应保持与舞台中心对齐（差值 ${imageCenterX - stageCenterX}px）`,
      ).toBeLessThanOrEqual(2);
    };
    const dragBy = async (dx: number, dy: number) => {
      await page.mouse.move(stageCenterX, stageCenterY);
      await page.mouse.down();
      await page.mouse.move(stageCenterX + dx, stageCenterY + dy, { steps: 6 });
      await page.mouse.up();
      await waitForAnimationFrames(page, 1);
    };

    // 大力向右、向左拖动：水平轴空间不足，图片中心必须仍与舞台中心对齐
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await dragBy(220, 0);
    }
    await expectHorizontallyCentered("2× 向右大力拖动");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await dragBy(-220, 0);
    }
    await expectHorizontallyCentered("2× 向左大力拖动");

    // 大力向下拖至极限：图片顶部精确贴合舞台顶缘，不得出现大块空白
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await dragBy(0, 220);
    }
    await waitForAnimationFrames(page, 1);
    const bottomLimitRect = await readDisplayImageRect(displayImage);
    expect(
      Math.abs(bottomLimitRect.top - stageRect.top),
      `2× 小图向下拖至极限后图片顶缘应贴合舞台顶缘（差值 ${bottomLimitRect.top - stageRect.top}px）`,
    ).toBeLessThanOrEqual(2);
    await expectHorizontallyCentered("2× 拖至下极限");
    const afterBottomLimitZoom = await readZoomAttributes(page);
    expect(afterBottomLimitZoom.scale).toBe("2.00");
    expect(afterBottomLimitZoom.x).toBe(0);

    // 大力向上拖至极限：图片底部精确贴合舞台底缘，不得出现大块空白
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await dragBy(0, -220);
    }
    await waitForAnimationFrames(page, 1);
    const topLimitRect = await readDisplayImageRect(displayImage);
    expect(
      Math.abs(topLimitRect.bottom - stageRect.bottom),
      `2× 小图向上拖至极限后图片底缘应贴合舞台底缘（差值 ${topLimitRect.bottom - stageRect.bottom}px）`,
    ).toBeLessThanOrEqual(2);
    await expectHorizontallyCentered("2× 拖至上极限");
    const afterTopLimitZoom = await readZoomAttributes(page);
    expect(afterTopLimitZoom.scale).toBe("2.00");
    expect(afterTopLimitZoom.x).toBe(0);
  });
});

test.describe("task 27: 信息抽屉内容与 Mixer 拆分", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("Mixer 双段/仅 Artist/仅 Common 分区与 Legacy 参数完整展示并精确复制", async ({
    page,
    context,
  }) => {
    test.slow();
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    const rowZeroArtist = "1.1::@artist-a · @artist-b, @artist-c";
    const rowZeroCommon = "no lineart · soft light, watercolor wash,";
    const yPromptParts = [
      {
        yIndex: 0,
        artist: rowZeroArtist,
        commonPrompt: rowZeroCommon,
      },
      {
        yIndex: 1,
        artist: "@artist-only",
        commonPrompt: null,
      },
      {
        yIndex: 2,
        artist: null,
        commonPrompt: "year 2025, cinematic lighting,",
      },
    ];

    await installModelViewMock(page, {
      xColumns: SINGLE_SCENE,
      rowCount: 4,
      yPromptParts,
      buildImageBody: buildSceneSvg,
    });
    await installRowOverride(page, (yIndex) =>
      buildTask27RowPayload({
        yIndex,
        xCount: 1,
        positivePromptFor: () =>
          yIndex === 3 ? "legacy prompt 3" : `mixer prompt ${yIndex}`,
        promptHashFor: () =>
          yIndex === 3 ? "legacy-hash-3" : `mixer-hash-${yIndex}`,
        seedFor: () => String(41_000 + yIndex),
        yValueFor: (index) =>
          index === 3 ? "Legacy 左 · Legacy 右" : `第 ${index} 行`,
      }),
    );

    await gotoModelDetail(page);
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    await cellOpenButton(page, 0).click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await ensureViewerInfoOpen(page);

    // 第 0 行：Artist + Common 双段，且两段自身都含 " · " 分隔符也必须精确拆分
    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveText(
      rowZeroArtist,
    );
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveText(
      rowZeroCommon,
    );
    await expect(page.getByTestId("viewer-info-artist")).toContainText(
      rowZeroArtist,
    );
    await expect(page.getByTestId("viewer-info-copy-artist")).toBeVisible();
    await expect(page.getByTestId("viewer-info-copy-common")).toBeVisible();

    await page.getByTestId("viewer-info-copy-artist").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(rowZeroArtist);
    await page.getByTestId("viewer-info-copy-common").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(rowZeroCommon);

    // 第 1 行：仅 Artist
    await page.getByTestId("viewer-axis-artist").click();
    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-info-artist")).toContainText("#2/4");
    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveText(
      "@artist-only",
    );
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-copy-common")).toHaveCount(0);
    await page.getByTestId("viewer-info-copy-artist").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("@artist-only");

    // 第 2 行：仅 Common
    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-info-artist")).toContainText("#3/4");
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveText(
      "year 2025, cinematic lighting,",
    );
    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-copy-artist")).toHaveCount(0);
    await page.getByTestId("viewer-info-copy-common").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("year 2025, cinematic lighting,");

    // 第 3 行：Legacy 普通行（标签本身含 " · " 也不得误拆为 Mixer Prompt）
    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-info-artist")).toContainText("#4/4");
    await expect(page.getByTestId("viewer-info-artist")).toContainText(
      "Legacy 左 · Legacy 右",
    );
    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-copy-artist")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-copy-common")).toHaveCount(0);

    await expect(page.getByTestId("cell-dialog-prompt")).toHaveText(
      "legacy prompt 3",
    );
    await expect(page.getByTestId("cell-dialog-copy-prompt")).toBeVisible();
    await expect(page.getByTestId("cell-dialog-seed")).toHaveText("41003");
    await expect(page.getByTestId("cell-dialog-copy-seed")).toBeVisible();
    await expect(page.getByTestId("viewer-info-size")).toHaveText("512×768");
    await expect(page.getByTestId("viewer-info-scene")).toHaveText(
      "构图示例 (1/1)",
    );
    await expect(page.getByTestId("viewer-info-batch")).toHaveText("1/1 · #0");
    await expect(page.getByTestId("viewer-info-prompt-hash")).toHaveText(
      "legacy-hash-3",
    );
    await expect(page.getByTestId("viewer-info-format")).toHaveText("WEBP");

    await page.getByTestId("cell-dialog-copy-prompt").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("legacy prompt 3");
    await page.getByTestId("cell-dialog-copy-seed").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("41003");
  });

  test("Legacy 网格（非 Mixer run）行标签含分隔符也不误判为 Mixer 拆分", async ({
    page,
  }) => {
    await installModelViewMock(page, {
      xColumns: SINGLE_SCENE,
      rowCount: 2,
      buildImageBody: buildSceneSvg,
    });
    await installRowOverride(page, (yIndex) =>
      buildTask27RowPayload({
        yIndex,
        xCount: 1,
        yValueFor: (index) =>
          index === 0 ? "legacy-left · legacy-right" : `第 ${index} 行`,
        positivePromptFor: () => "legacy run prompt",
      }),
    );

    await gotoModelDetail(page);
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    await cellOpenButton(page, 0).click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await ensureViewerInfoOpen(page);

    await expect(page.getByTestId("viewer-info-artist")).toContainText(
      "legacy-left · legacy-right",
    );
    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-copy-artist")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-copy-common")).toHaveCount(0);
    await expect(page.getByTestId("cell-dialog-prompt")).toHaveText(
      "legacy run prompt",
    );
  });

  test("虚拟列表未挂载的远端 Mixer 行在信息抽屉中保持分区与独立复制", async ({
    page,
    context,
  }) => {
    test.slow();
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    const rowCount = 44;
    const remoteRowIndex = 39;
    const rowZeroArtist = "@row-zero-artist, cinematic";
    const rowZeroCommon = "row zero common, detailed";
    const remoteArtist = "1.2::@remote-artist-39, @remote-lead";
    const remoteCommon = "remote-common-39 · soft lighting,";
    const yPromptParts: Array<{
      yIndex: number;
      artist: string | null;
      commonPrompt: string | null;
    }> = Array.from({ length: rowCount }, (_, yIndex) => ({
      yIndex,
      artist: `row-${yIndex}-artist, @row_${yIndex}`,
      commonPrompt: `row-${yIndex}-common, quality`,
    }));
    yPromptParts[0] = {
      yIndex: 0,
      artist: rowZeroArtist,
      commonPrompt: rowZeroCommon,
    };
    yPromptParts[remoteRowIndex] = {
      yIndex: remoteRowIndex,
      artist: remoteArtist,
      commonPrompt: remoteCommon,
    };
    yPromptParts[40] = {
      yIndex: 40,
      artist: "artist-only-40, @lead",
      commonPrompt: null,
    };
    yPromptParts[41] = {
      yIndex: 41,
      artist: null,
      commonPrompt: "common-only-41, cinematic",
    };

    await installModelViewMock(page, {
      xColumns: SINGLE_SCENE,
      rowCount,
      yPromptParts,
      buildImageBody: buildSceneSvg,
    });
    await installRowOverride(page, (yIndex) =>
      buildTask27RowPayload({
        yIndex,
        xCount: 1,
        positivePromptFor: () => `remote mixer prompt ${yIndex}`,
        promptHashFor: () => `remote-mixer-hash-${yIndex}`,
        seedFor: () => String(71_000 + yIndex),
        yValueFor: (index) => `第 ${index} 行`,
      }),
    );

    await gotoModelDetail(page);
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    await cellOpenButton(page, 0).click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await ensureViewerInfoOpen(page);

    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveText(
      rowZeroArtist,
    );
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveText(
      rowZeroCommon,
    );

    await page.getByTestId("viewer-axis-artist").click();
    const remoteRowLocator = page.locator(
      `[data-testid="run-grid-row"][data-row-index="${remoteRowIndex}"]`,
    );
    await expect(remoteRowLocator).toHaveCount(0);
    for (let targetRow = 1; targetRow <= remoteRowIndex; targetRow += 1) {
      await page.getByTestId("viewer-next-btn").click();
      await expect(page.getByTestId("viewer-current-artist")).toContainText(
        `#${targetRow + 1}/${rowCount}`,
      );
    }
    await expect(remoteRowLocator).toHaveCount(0);
    await expect(page.getByTestId("viewer-current-scene")).toContainText("1/1");
    await expect(page.getByTestId("viewer-info-artist")).toContainText(
      `#${remoteRowIndex + 1}/${rowCount}`,
    );
    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveText(
      remoteArtist,
    );
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveText(
      remoteCommon,
    );
    await page.getByTestId("viewer-info-copy-artist").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(remoteArtist);
    await page.getByTestId("viewer-info-copy-common").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(remoteCommon);

    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-info-artist")).toContainText(
      `#41/${rowCount}`,
    );
    await expect(
      page.locator('[data-testid="run-grid-row"][data-row-index="40"]'),
    ).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveText(
      "artist-only-40, @lead",
    );
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-copy-common")).toHaveCount(0);

    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-info-artist")).toContainText(
      `#42/${rowCount}`,
    );
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveText(
      "common-only-41, cinematic",
    );
    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveCount(0);
    await expect(page.getByTestId("viewer-info-copy-artist")).toHaveCount(0);
  });
});

test.describe("task 27: 桌面 1440×900 矩阵 Mixer Prompt 展示与复制", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("桌面矩阵多 Token（含逗号多词条与自身含 ' · '）Mixer Prompt 精确拆分、展示与复制", async ({
    page,
    context,
  }) => {
    test.slow();
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    const rowZeroArtist = "1.1::@artist-a · @artist-b, @artist-c, @artist-d";
    const rowZeroCommon = "no lineart · soft light, watercolor wash,";
    const rowOneArtist = "@solo · @artist";
    const rowOneCommon = "common · single token";
    const yPromptParts = [
      {
        yIndex: 0,
        artist: rowZeroArtist,
        commonPrompt: rowZeroCommon,
      },
      {
        yIndex: 1,
        artist: rowOneArtist,
        commonPrompt: rowOneCommon,
      },
    ];

    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 2,
      yPromptParts,
      buildImageBody: buildSceneSvg,
    });
    await installRowOverride(page, (yIndex) =>
      buildTask27RowPayload({
        yIndex,
        xCount: FOUR_SCENES.length,
        positivePromptFor: () => `desktop mixer prompt ${yIndex}`,
        promptHashFor: () => `desktop-mixer-hash-${yIndex}`,
        seedFor: () => String(51_000 + yIndex),
      }),
    );

    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    const desktopPromptSection = page.locator(
      '[data-testid="run-grid-row"][data-row-index="0"] section[data-testid="run-grid-artist-prompt"]',
    );
    await expect(desktopPromptSection).toHaveCount(1);

    await cellOpenButton(page, 0).click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await ensureViewerInfoOpen(page);

    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveText(
      rowZeroArtist,
    );
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveText(
      rowZeroCommon,
    );
    await page.getByTestId("viewer-info-copy-artist").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(rowZeroArtist);
    await page.getByTestId("viewer-info-copy-common").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(rowZeroCommon);

    // 单 Token（渲染为 <p>）且自身含 " · " 的桌面矩阵行同样必须精确拆分与复制。
    await page.getByTestId("viewer-axis-artist").click();
    await page.getByTestId("viewer-next-btn").click();
    await expect(page.getByTestId("viewer-info-artist")).toContainText("#2/2");
    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveText(
      rowOneArtist,
    );
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveText(
      rowOneCommon,
    );
    await page.getByTestId("viewer-info-copy-artist").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(rowOneArtist);
    await page.getByTestId("viewer-info-copy-common").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(rowOneCommon);
  });

  test("前导逗号的 Mixer Artist Prompt 在桌面矩阵信息抽屉展示与复制中精确保留", async ({
    page,
    context,
  }) => {
    test.slow();
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    const artistPrompt = ", @lead_artist, @second_artist";
    const commonPrompt = "masterpiece, best quality";

    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount: 1,
      yPromptParts: [
        {
          yIndex: 0,
          artist: artistPrompt,
          commonPrompt,
        },
      ],
      buildImageBody: buildSceneSvg,
    });
    await installRowOverride(page, (yIndex) =>
      buildTask27RowPayload({
        yIndex,
        xCount: FOUR_SCENES.length,
        positivePromptFor: () => "desktop leading comma mixer prompt",
        promptHashFor: () => `desktop-leading-comma-hash-${yIndex}`,
        seedFor: () => String(61_000 + yIndex),
      }),
    );

    await gotoModelDetail(page);
    await expect(runGrid(page)).toHaveAttribute("data-view-mode", "matrix");
    await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
    const desktopPromptSection = page.locator(
      '[data-testid="run-grid-row"][data-row-index="0"] section[data-testid="run-grid-artist-prompt"]',
    );
    await expect(desktopPromptSection).toHaveCount(1);

    await cellOpenButton(page, 0).click();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await ensureViewerInfoOpen(page);

    await expect(page.getByTestId("viewer-info-artist-prompt")).toHaveText(
      artistPrompt,
    );
    await expect(page.getByTestId("viewer-info-common-prompt")).toHaveText(
      commonPrompt,
    );
    await page.getByTestId("viewer-info-copy-artist").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(artistPrompt);
  });
});

test.describe("task 27: 信息抽屉滚动与上下文保持", () => {
  test("窄屏与横屏长 Prompt 信息抽屉可垂直滚动且无横向溢出；先放大再开关抽屉不丢场景/画师/缩放与切图能力", async ({
    page,
  }) => {
    test.slow();
    const longPrompt = `超长提示词 ${"细节 ".repeat(120)}${"LONGPROMPTTOKEN".repeat(40)}`;
    await installModelViewMock(page, {
      xColumns: TWO_SCENES,
      rowCount: 2,
      buildImageBody: buildSceneSvg,
    });
    await installRowOverride(page, (yIndex) =>
      buildTask27RowPayload({
        yIndex,
        xCount: TWO_SCENES.length,
        positivePromptFor: () => longPrompt,
      }),
    );

    const viewports = [
      { name: "窄屏 320x568", width: 320, height: 568 },
      { name: "横屏 844x390", width: 844, height: 390 },
    ];

    for (const viewport of viewports) {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await gotoModelDetail(page);
      await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
      await cellOpenButton(page, 0).click();

      const dialog = cellDialog(page);
      await expect(dialog).toBeVisible();
      const toggleButton = page.getByTestId("viewer-info-toggle");
      const panel = page.getByTestId("viewer-info-panel");
      const closeButton = page.getByTestId("viewer-info-close-btn");
      await expect(panel).toHaveCount(0);
      await expectWithinViewportAndTouchTarget(
        toggleButton,
        `${viewport.name} 信息开关按钮`,
        viewport,
      );

      // 切场景 + 切画师后再放大，验证上下文保持
      await page.getByTestId("viewer-next-btn").click();
      await expect(page.getByTestId("viewer-current-scene")).toContainText(
        "2/2",
      );
      await page.getByTestId("viewer-axis-artist").click();
      await page.getByTestId("viewer-next-btn").click();
      await expect(page.getByTestId("viewer-current-artist")).toContainText(
        "#2/2",
      );

      const sceneBefore = await page
        .getByTestId("viewer-current-scene")
        .textContent();
      const artistBefore = await page
        .getByTestId("viewer-current-artist")
        .textContent();
      const displayImage = dialog.getByTestId("cell-dialog-display-image");
      const imageSrcBefore = await displayImage.getAttribute("src");

      await page.getByTestId("viewer-zoom-in-btn").click();
      await page.getByTestId("viewer-zoom-in-btn").click();
      await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
      await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");

      await toggleButton.click();
      await expect(panel).toBeVisible();
      await expect(toggleButton).toHaveAttribute("aria-pressed", "true");
      await expectWithinViewportAndTouchTarget(
        closeButton,
        `${viewport.name} 抽屉关闭按钮`,
        viewport,
      );
      await expectNoHorizontalOverflow(page, `${viewport.name} 信息抽屉展开`);

      // 顶栏按钮可再次关闭，再打开继续验证
      await toggleButton.click();
      await expect(panel).toHaveCount(0);
      await toggleButton.click();
      await expect(panel).toBeVisible();

      const panelMetrics = await panel.evaluate((element) => ({
        scrollTop: element.scrollTop,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      }));
      expect(
        panelMetrics.scrollHeight,
        `${viewport.name} 信息抽屉内容应超出可视高度`,
      ).toBeGreaterThan(panelMetrics.clientHeight);

      await panel.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await waitForAnimationFrames(page);
      const scrolledMetrics = await panel.evaluate((element) => ({
        scrollTop: element.scrollTop,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      }));
      expect(scrolledMetrics.scrollTop).toBeGreaterThan(0);

      const downloadButton = page.getByTestId("viewer-info-download");
      await expect(downloadButton).toBeVisible();
      await expectWithinViewportAndTouchTarget(
        downloadButton,
        `${viewport.name} 下载按钮`,
        viewport,
      );
      await expectNoHorizontalOverflow(
        page,
        `${viewport.name} 信息抽屉滚动到底部`,
      );

      await closeButton.click();
      await expect(panel).toHaveCount(0);
      await expect(dialog).toBeVisible();
      await expect(page.getByTestId("viewer-current-scene")).toHaveText(
        sceneBefore ?? "",
      );
      await expect(page.getByTestId("viewer-current-artist")).toHaveText(
        artistBefore ?? "",
      );
      await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
      await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
      await expect(displayImage).toHaveAttribute("src", imageSrcBefore ?? "");

      await page.getByTestId("viewer-prev-btn").click();
      await expect(page.getByTestId("viewer-current-artist")).toContainText(
        "#1/2",
      );
      await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
      await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");

      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expectNoHorizontalOverflow(page, `${viewport.name} 查看器关闭后`);
    }
  });
});

test.describe("task 27: 原图下载与权限边界", () => {
  test.describe("公开资源下载", () => {
    test.use({ viewport: { width: 1280, height: 720 } });

    test("公开资源下载成功，建议文件名符合 image-0-0-b0.webp 且不含内部路径", async ({
      page,
    }) => {
      await installModelViewMock(page, {
        xColumns: FOUR_SCENES,
        rowCount: 20,
        buildImageBody: buildSceneSvg,
      });
      await gotoModelDetail(page);
      await openFirstModelCell(page);

      const dialog = cellDialog(page);
      await expect(dialog.getByTestId("cell-dialog-display-image")).toHaveClass(
        /opacity-100/,
        { timeout: 10_000 },
      );
      await ensureViewerInfoOpen(page);
      const downloadButton = page.getByTestId("viewer-info-download");
      await expect(downloadButton).toBeEnabled();

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        downloadButton.click(),
      ]);
      const filename = download.suggestedFilename();
      expect(filename).toBe("image-0-0-b0.webp");
      expect(filename).not.toContain("/");
      expect(filename).not.toContain("\\");
      expect(filename).not.toContain("runs");
      expect(await download.path()).not.toBeNull();
      await expect(page.getByTestId("viewer-download-error")).toHaveCount(0);
    });

    test("公开资源下载失败（HTTP 500）显示明确错误且不泄露内部路径或敏感信息", async ({
      page,
    }) => {
      await installModelViewMock(page, {
        xColumns: FOUR_SCENES,
        rowCount: 20,
        buildImageBody: buildSceneSvg,
      });
      await page.route(
        new RegExp(
          `/runs/${MOCK_MODEL_VIEW_RUN_DIR}/media/0-0/display_webp\\.webp(?:\\?.*)?$`,
        ),
        async (route) => {
          if (route.request().resourceType() === "fetch") {
            await route.fulfill({
              status: 500,
              contentType: "text/plain",
              body: "internal failure at /home/wall/secret/runs/mock-run-model-view/media/0-0/display_webp.webp grant=supersecret proof=leakme",
            });
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: "image/svg+xml",
            body: buildSceneSvg({ xIndex: 0, yIndex: 0, variant: "display" }),
          });
        },
      );
      await gotoModelDetail(page);
      await openFirstModelCell(page);

      const dialog = cellDialog(page);
      await expect(dialog.getByTestId("cell-dialog-display-image")).toHaveClass(
        /opacity-100/,
        { timeout: 10_000 },
      );
      await ensureViewerInfoOpen(page);
      const downloadButton = page.getByTestId("viewer-info-download");
      await expect(downloadButton).toBeEnabled();
      await downloadButton.click();

      const errorElement = page.getByTestId("viewer-download-error");
      await expect(errorElement).toBeVisible();
      await expect(errorElement).toHaveAttribute("role", "alert");
      await expect(errorElement).toHaveText("原图下载失败，请稍后重试。");

      const errorText = (await errorElement.textContent()) ?? "";
      const visibleText = await page.evaluate(() => document.body.innerText);
      for (const forbidden of [
        "/runs/",
        "/media/",
        "/api/private-object",
        "/home/",
        "grant=",
        "proof=",
        "supersecret",
        "leakme",
      ]) {
        expect(errorText, `错误文案不应包含 ${forbidden}`).not.toContain(
          forbidden,
        );
        expect(visibleText, `可见文本不应包含 ${forbidden}`).not.toContain(
          forbidden,
        );
      }
    });
  });

  test.describe("未登录锁定格", () => {
    test.use({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
    });

    test("锁定格下载按钮禁用，不发起锁定媒体或私有代理请求", async ({
      page,
    }) => {
      test.slow();
      const rowCount = 10;
      await installModelViewMock(page, {
        xColumns: TWO_SCENES,
        rowCount,
        buildImageBody: buildSceneSvg,
      });
      const releaseBase = `runs/${MOCK_MODEL_VIEW_RUN_DIR}/view/v2/${MOCK_MODEL_VIEW_RELEASE_ID}`;
      await page.route(
        new RegExp(`/${releaseBase}/bootstrap\\.sfw\\.json(\\?.*)?$`),
        async (route) => {
          await route.fulfill({ json: buildLockedBootstrap(rowCount) });
        },
      );
      await installRowOverride(page, (yIndex) =>
        buildTask27RowPayload({
          yIndex,
          xCount: TWO_SCENES.length,
          categoryForX: (xIndex) => (xIndex === 1 ? "nsfw" : "normal"),
        }),
      );

      await gotoModelDetail(page);
      await expect(runGrid(page)).toHaveAttribute("data-view-mode", "gallery");
      await expect(cellOpenButton(page, 0)).toBeVisible({ timeout: 10_000 });
      await waitForAnimationFrames(page, 3);
      await cellOpenButton(page, 0).click();

      const dialog = cellDialog(page);
      await expect(dialog).toBeVisible();
      await expect(dialog.getByTestId("cell-dialog-display-image")).toHaveClass(
        /opacity-100/,
        { timeout: 10_000 },
      );
      await ensureViewerInfoOpen(page);

      const lockedMediaRequests: string[] = [];
      const privateProxyRequests: string[] = [];
      page.on("request", (request) => {
        const url = request.url();
        if (/\/media\//.test(url)) {
          lockedMediaRequests.push(url);
        }
        if (url.includes("/api/private-object")) {
          privateProxyRequests.push(url);
        }
      });

      await page.getByTestId("viewer-next-btn").click();
      await expect(page.getByTestId("viewer-locked-login-btn")).toBeVisible();
      await expect(page.getByTestId("viewer-current-scene")).toContainText(
        "2/2",
      );
      await expect(dialog.getByTestId("cell-dialog-display-image")).toHaveCount(
        0,
      );
      await expect(page.getByTestId("viewer-quick-download")).toHaveCount(0);

      const downloadButton = page.getByTestId("viewer-info-download");
      await expect(downloadButton).toBeVisible();
      await expect(downloadButton).toBeDisabled();
      await downloadButton.evaluate((element) =>
        (element as HTMLButtonElement).click(),
      );
      await waitForAnimationFrames(page, 3);

      expect(lockedMediaRequests, "锁定格不应请求任何锁定媒体").toEqual([]);
      expect(privateProxyRequests, "未登录锁定格不应请求私有代理").toEqual([]);
      await expect(page.getByTestId("viewer-download-error")).toHaveCount(0);
      await expect(page.getByText("请先登录后再下载受限图片。")).toBeVisible();
      const lockedImageCount = await page
        .locator("img")
        .evaluateAll(
          (images) =>
            images.filter((image) =>
              (image.getAttribute("src") ?? "").includes("/media/1-0/"),
            ).length,
        );
      expect(lockedImageCount).toBe(0);
    });
  });

  test.describe("已登录私有资源", () => {
    test.use({ viewport: { width: 1280, height: 720 } });

    test("私有展示图首次 403 刷新 grant 携带 proof 重试加载并成功下载，全程仅走私有代理", async ({
      page,
    }) => {
      test.slow();
      const state = await setupAuthedPrivatePage(page, ({ grant, proof }) => {
        if (grant === PRIVATE_GRANT_OLD) {
          return {
            status: 403,
            json: { error: "Access denied" },
          };
        }
        if (grant === PRIVATE_GRANT_NEW && proof === PRIVATE_MEDIA_PROOF) {
          return {
            status: 200,
            contentType: "image/svg+xml",
            body: buildSceneSvg({
              xIndex: 0,
              yIndex: 0,
              variant: "display",
            }),
          };
        }
        return { status: 403, json: { error: "Access denied" } };
      });

      await cellOpenButton(page, 0).click();
      const dialog = cellDialog(page);
      await expect(dialog).toBeVisible();
      const displayImage = dialog.getByTestId("cell-dialog-display-image");
      await expect(displayImage).toHaveClass(/opacity-100/, {
        timeout: 15_000,
      });
      await expect(displayImage).toHaveAttribute("src", /^blob:/);
      await expect
        .poll(() => state.accessCalls, { timeout: 10_000 })
        .toBeGreaterThanOrEqual(2);

      await ensureViewerInfoOpen(page);
      const downloadButton = page.getByTestId("viewer-info-download");
      await expect(downloadButton).toBeEnabled();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        downloadButton.click(),
      ]);
      expect(download.suggestedFilename()).toBe("image-0-0-b0.webp");
      expect(await download.path()).not.toBeNull();

      expect(
        state.directPublicDisplayRequests,
        "私有资源绝不应直连公开 URL",
      ).toEqual([]);
      expect(state.mediaRequests.length).toBeGreaterThanOrEqual(2);
      expect(
        state.mediaRequests.some(
          (request) =>
            request.grant === PRIVATE_GRANT_OLD &&
            request.proof === PRIVATE_MEDIA_PROOF &&
            request.status === 403,
        ),
      ).toBe(true);
      expect(
        state.mediaRequests.some(
          (request) =>
            request.grant === PRIVATE_GRANT_NEW &&
            request.proof === PRIVATE_MEDIA_PROOF &&
            request.status === 200,
        ),
      ).toBe(true);
      for (const request of state.mediaRequests) {
        expect(request.key).toContain("/media/0-0/display_webp.webp");
        expect(request.grant).toBeTruthy();
        expect(request.proof).toBe(PRIVATE_MEDIA_PROOF);
      }
    });

    test("下载时首次 403 自动刷新 grant 并携带 proof 重试成功", async ({
      page,
    }) => {
      test.slow();
      const state = await setupAuthedPrivatePage(
        page,
        ({ grant, proof, index }) => {
          if (index === 1) {
            return {
              status: 500,
              contentType: "text/plain",
              body: "mock initial display failure",
            };
          }
          if (grant === PRIVATE_GRANT_OLD) {
            return { status: 403, json: { error: "Access denied" } };
          }
          if (grant === PRIVATE_GRANT_NEW && proof === PRIVATE_MEDIA_PROOF) {
            return {
              status: 200,
              contentType: "image/svg+xml",
              body: buildSceneSvg({
                xIndex: 0,
                yIndex: 0,
                variant: "display",
              }),
            };
          }
          return { status: 403, json: { error: "Access denied" } };
        },
      );

      await cellOpenButton(page, 0).click();
      const dialog = cellDialog(page);
      await expect(dialog).toBeVisible();
      await expect
        .poll(() => state.mediaRequests.length, { timeout: 10_000 })
        .toBeGreaterThanOrEqual(1);
      expect(state.mediaRequests[0]?.status).toBe(500);
      expect(state.accessCalls).toBe(1);

      await ensureViewerInfoOpen(page);
      const downloadButton = page.getByTestId("viewer-info-download");
      await expect(downloadButton).toBeEnabled();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        downloadButton.click(),
      ]);
      expect(download.suggestedFilename()).toBe("image-0-0-b0.webp");
      expect(await download.path()).not.toBeNull();
      await expect
        .poll(() => state.accessCalls, { timeout: 10_000 })
        .toBeGreaterThanOrEqual(2);

      expect(
        state.directPublicDisplayRequests,
        "私有资源绝不应直连公开 URL",
      ).toEqual([]);
      expect(
        state.mediaRequests.some(
          (request) =>
            request.grant === PRIVATE_GRANT_OLD &&
            request.proof === PRIVATE_MEDIA_PROOF &&
            request.status === 403,
        ),
      ).toBe(true);
      expect(
        state.mediaRequests.some(
          (request) =>
            request.grant === PRIVATE_GRANT_NEW &&
            request.proof === PRIVATE_MEDIA_PROOF &&
            request.status === 200,
        ),
      ).toBe(true);
      for (const request of state.mediaRequests) {
        expect(request.proof).toBe(PRIVATE_MEDIA_PROOF);
      }
    });

    test("私有资源授权持续失效（403/401）时下载显示明确错误且不泄露 grant/proof/内部路径", async ({
      page,
    }) => {
      test.slow();
      const state = await setupAuthedPrivatePage(page, ({ grant }) => {
        if (grant === PRIVATE_GRANT_OLD) {
          return { status: 403, json: { error: "Access denied" } };
        }
        if (grant === PRIVATE_GRANT_NEW) {
          return { status: 401, json: { error: "Unauthorized" } };
        }
        return { status: 403, json: { error: "Access denied" } };
      });

      await cellOpenButton(page, 0).click();
      const dialog = cellDialog(page);
      await expect(dialog).toBeVisible();
      await expect
        .poll(() => state.accessCalls, { timeout: 10_000 })
        .toBeGreaterThanOrEqual(2);
      await expect
        .poll(
          () => state.mediaRequests.some((request) => request.status === 401),
          { timeout: 10_000 },
        )
        .toBe(true);
      await waitForAnimationFrames(page, 3);
      await expect(dialog.getByTestId("cell-dialog-display-image")).toHaveCount(
        0,
      );

      await ensureViewerInfoOpen(page);
      const downloadButton = page.getByTestId("viewer-info-download");
      await expect(downloadButton).toBeEnabled();
      await downloadButton.click();

      const errorElement = page.getByTestId("viewer-download-error");
      await expect(errorElement).toBeVisible();
      await expect(errorElement).toHaveAttribute("role", "alert");
      await expect(errorElement).toHaveText(
        "当前授权已失效或无权下载该图片，请重新登录或刷新后重试。",
      );

      const errorText = (await errorElement.textContent()) ?? "";
      const visibleText = await page.evaluate(() => document.body.innerText);
      for (const forbidden of [
        PRIVATE_GRANT_OLD,
        PRIVATE_GRANT_NEW,
        PRIVATE_MEDIA_PROOF,
        "/api/private-object",
        "/runs/",
        "/media/",
        "grant=",
        "proof=",
      ]) {
        expect(errorText, `错误元素不应包含 ${forbidden}`).not.toContain(
          forbidden,
        );
        expect(visibleText, `页面可见文本不应包含 ${forbidden}`).not.toContain(
          forbidden,
        );
      }

      expect(
        state.directPublicDisplayRequests,
        "私有资源绝不应直连公开 URL",
      ).toEqual([]);
      expect(
        state.mediaRequests.some(
          (request) =>
            request.grant === PRIVATE_GRANT_OLD && request.status === 403,
        ),
      ).toBe(true);
      expect(
        state.mediaRequests.some(
          (request) =>
            request.grant === PRIVATE_GRANT_NEW && request.status === 401,
        ),
      ).toBe(true);
      for (const request of state.mediaRequests) {
        expect(request.proof).toBe(PRIVATE_MEDIA_PROOF);
      }
    });
  });
});

test.describe("task 27: 上下文恢复与首页共享查看器缩放兼容", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("缩放 + 平移 + 开关信息抽屉后关闭查看器，恢复进入前的画师、场景、滚动位置、URL 与触发元素焦点", async ({
    page,
  }) => {
    test.slow();
    const rowCount = 40;
    await installModelViewMock(page, {
      xColumns: FOUR_SCENES,
      rowCount,
      buildImageBody: buildSceneSvg,
    });
    await gotoModelDetail(page, "zh", "?scene=1#16");
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    await waitForVisibleRowIncluding(page, 15);
    await expect(cellOpenButton(page, 15)).toBeVisible({ timeout: 10_000 });
    await cellOpenButton(page, 15).scrollIntoViewIfNeeded();
    await waitForAnimationFrames(page, 3);

    const scrollBefore = await readGridScroll(page);
    expect(scrollBefore.top).toBeGreaterThan(0);

    await cellOpenButton(page, 15).tap();
    const dialog = cellDialog(page);
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("viewer-current-scene")).toContainText("2/4");
    await expect(page.getByTestId("viewer-current-scene")).toContainText(
      "霓虹夜巷",
    );
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#16/40",
    );
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "第 15 行",
    );

    await page.getByTestId("viewer-zoom-in-btn").click();
    await page.getByTestId("viewer-zoom-in-btn").click();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");

    const stage = page.getByTestId("viewer-stage");
    const stageBox = await stage.boundingBox();
    expect(stageBox).not.toBeNull();
    await dispatchTouchDrag(stage, {
      dx: 120,
      dy: 40,
      startOffsetX: 30,
      startOffsetY: stageBox!.height / 2,
    });
    await expect
      .poll(async () => (await readZoomAttributes(page)).x)
      .toBeGreaterThan(50);

    await page.getByTestId("viewer-info-toggle").click();
    await expect(page.getByTestId("viewer-info-panel")).toBeVisible();
    await page.getByTestId("viewer-info-close-btn").click();
    await expect(page.getByTestId("viewer-info-panel")).toHaveCount(0);
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expect(page.getByTestId("viewer-current-scene")).toContainText(
      "霓虹夜巷",
    );
    await expect(page.getByTestId("viewer-current-artist")).toContainText(
      "#16/40",
    );

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(runGrid(page)).toHaveAttribute("data-active-x-index", "1");
    const url = new URL(page.url());
    expect(url.searchParams.get("scene")).toBe("1");
    expect(url.hash).toBe("#16");
    const scrollAfter = await readGridScroll(page);
    expect(Math.abs(scrollAfter.top - scrollBefore.top)).toBeLessThanOrEqual(2);
    await expectTriggerFocusRestored(page, 15);
  });

  test("首页查看器支持缩放与平移不误切，保持无底部信息栏", async ({ page }) => {
    test.slow();
    await page.route(
      /\/runs\/e2e-complete-run\/media\/card\/.*\.webp(?:\?.*)?$/,
      async (route) => {
        const url = route.request().url();
        const match = url.match(/card_(\d)_(?:display|thumb)_webp\.webp/);
        const cardIndex = match ? Number(match[1]) : 0;
        const fill = SCENE_FILLS[cardIndex % SCENE_FILLS.length] ?? "#7c8799";
        const body = [
          '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"',
          ' viewBox="0 0 320 480">',
          `<rect width="320" height="480" fill="${fill}"/>`,
          `<text x="20" y="64" font-size="28" fill="#ffffff">card-${cardIndex}</text>`,
          "</svg>",
        ].join("");
        await route.fulfill({
          status: 200,
          contentType: "image/svg+xml",
          body,
        });
      },
    );

    await expectHomeFixture(page, "zh");
    const completeCard = page.locator(
      `main a[href*="/models/e2e-complete-run"]`,
    );
    await expect(completeCard).toBeVisible({ timeout: 10_000 });
    const previewButton = completeCard
      .getByTestId("homepage-thumb-preview-btn")
      .first();
    await expect(previewButton).toBeVisible();
    await previewButton.scrollIntoViewIfNeeded();
    await waitForAnimationFrames(page, 2);
    await previewButton.tap();

    const dialog = homePreviewDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-viewer-source", "home");
    await expect(page.getByTestId("viewer-bottom-bar")).toHaveCount(0);
    await expect(page.locator(VIEWER_SOURCE_SELECTOR)).toHaveCount(0);
    await expect(dialog.locator("img").first()).toBeVisible({
      timeout: 10_000,
    });

    const indicator = page.getByTestId("homepage-preview-indicator");
    await expect(indicator).toHaveText(/1\s*\/\s*3/);
    const imageSrcBefore = await dialog
      .locator("img")
      .first()
      .getAttribute("src");

    await page.getByTestId("viewer-zoom-in-btn").tap();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
    await page.getByTestId("viewer-zoom-in-btn").tap();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "2.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");

    const stage = page.getByTestId("viewer-stage");
    const stageBox = await stage.boundingBox();
    expect(stageBox).not.toBeNull();
    await dispatchTouchDrag(stage, {
      dx: 200,
      dy: 30,
      startOffsetX: 20,
      startOffsetY: stageBox!.height / 2,
    });
    await expect
      .poll(async () => (await readZoomAttributes(page)).x)
      .toBeGreaterThan(50);
    const afterPan = await readZoomAttributes(page);
    expect(Math.abs(afterPan.x)).toBeLessThanOrEqual(
      Math.ceil(stageBox!.width) + 1,
    );
    await expect(indicator).toHaveText(/1\s*\/\s*3/);
    await expect(dialog.locator("img").first()).toHaveAttribute(
      "src",
      imageSrcBefore ?? "",
    );
    await expect(page).toHaveURL(/\/zh\/?$/);
    await expect(page.getByTestId("viewer-bottom-bar")).toHaveCount(0);

    await page.getByTestId("viewer-zoom-reset-btn").tap();
    await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
    await expect(dialog).toHaveAttribute("data-viewer-zoomed", "false");

    await dispatchTouchSwipe(stage, -140);
    await expect(indicator).toHaveText(/2\s*\/\s*3/);
    await expect(dialog.locator("img").first()).toHaveAttribute(
      "src",
      /card_1_display_webp\.webp$/,
    );
    await expect(page.getByTestId("viewer-bottom-bar")).toHaveCount(0);

    await dispatchTouchSwipe(stage, 140);
    await expect(indicator).toHaveText(/1\s*\/\s*3/);
    await expect(dialog.locator("img").first()).toHaveAttribute(
      "src",
      imageSrcBefore ?? "",
    );

    await page.getByTestId("homepage-preview-close").tap();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/zh\/?$/);
  });
});

test.describe("task 27: 中文与英文八视口及 150% 浏览器缩放回归", () => {
  for (const locale of ["zh", "en"] as const) {
    test(`${locale} 八视口下查看器与信息抽屉无横向溢出，缩放控件与抽屉关闭按钮在视口内且热区 ≥44px`, async ({
      page,
    }) => {
      test.slow();
      await installModelViewMock(page, {
        xColumns: FOUR_SCENES,
        rowCount: 20,
        buildImageBody: buildSceneSvg,
      });

      for (const viewport of EIGHT_VIEWPORTS) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });
        await gotoModelDetail(page, locale);
        await expectNoHorizontalOverflow(
          page,
          `${locale} 模型详情 ${viewport.name}`,
        );

        await openFirstModelCell(page);
        const dialog = cellDialog(page);
        await expect(dialog).toHaveAttribute(
          "data-viewer-source",
          "model-detail",
        );
        await expectNoHorizontalOverflow(
          page,
          `${locale} 查看器 ${viewport.name}`,
        );

        await ensureViewerInfoOpen(page);
        await expectNoHorizontalOverflow(
          page,
          `${locale} 查看器与信息抽屉 ${viewport.name}`,
        );

        const controls: Array<[string, string]> = [
          ["viewer-info-toggle", "信息抽屉开关按钮"],
          ["viewer-zoom-in-btn", "放大按钮"],
          ["viewer-zoom-out-btn", "缩小按钮"],
          ["viewer-zoom-reset-btn", "重置缩放按钮"],
          ["viewer-info-close-btn", "抽屉关闭按钮"],
        ];
        for (const [testId, label] of controls) {
          await expectWithinViewportAndTouchTarget(
            page.getByTestId(testId),
            `${locale} ${viewport.name} ${label}`,
            viewport,
          );
        }

        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      }
    });

    test(`${locale} 390×844 下 150% 字号缩放查看器与信息抽屉无横向溢出，核心按钮可用且 Tab 焦点可达`, async ({
      page,
    }) => {
      test.slow();
      const viewport = { width: 390, height: 844 };
      await page.setViewportSize(viewport);
      await installModelViewMock(page, {
        xColumns: FOUR_SCENES,
        rowCount: 20,
        buildImageBody: buildSceneSvg,
      });
      await gotoModelDetail(page, locale);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "150%";
      });
      await waitForAnimationFrames(page, 2);
      await expectNoHorizontalOverflow(page, `${locale} 150% 字号模型详情`);

      await openFirstModelCell(page);
      const dialog = cellDialog(page);
      await expect(dialog).toBeVisible();
      await expectNoHorizontalOverflow(page, `${locale} 150% 字号查看器`);

      await page.getByTestId("viewer-info-toggle").click();
      await expect(page.getByTestId("viewer-info-panel")).toBeVisible();
      await expectNoHorizontalOverflow(
        page,
        `${locale} 150% 字号查看器与信息抽屉`,
      );

      const controls: Array<[string, string]> = [
        ["viewer-close-btn", "关闭按钮"],
        ["viewer-info-toggle", "信息抽屉开关按钮"],
        ["viewer-zoom-in-btn", "放大按钮"],
        ["viewer-zoom-out-btn", "缩小按钮"],
        ["viewer-zoom-reset-btn", "重置缩放按钮"],
        ["viewer-info-close-btn", "抽屉关闭按钮"],
        ["viewer-axis-scene", "固定画师切场景按钮"],
        ["viewer-axis-artist", "固定场景切画师按钮"],
      ];
      for (const [testId, label] of controls) {
        await expectWithinViewportAndTouchTarget(
          page.getByTestId(testId),
          `${locale} 150% 字号 ${label}`,
          viewport,
        );
      }

      await page.getByTestId("viewer-zoom-in-btn").click();
      await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
      await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
      await expectNoHorizontalOverflow(page, `${locale} 150% 字号放大后`);

      const expectedIds = [
        "viewer-close-btn",
        "viewer-info-toggle",
        "viewer-zoom-in-btn",
        "viewer-zoom-out-btn",
        "viewer-zoom-reset-btn",
        "viewer-info-close-btn",
      ];
      const seen = new Set<string>();
      for (let step = 0; step < 40; step += 1) {
        if (expectedIds.every((id) => seen.has(id))) break;
        await page.keyboard.press("Tab");
        const active = await readActiveElementInfo(page);
        if (!active?.testId) continue;
        if (expectedIds.includes(active.testId)) {
          seen.add(active.testId);
          expect(
            active.matchesFocusVisible,
            `${locale} ${active.testId} 应匹配 :focus-visible`,
          ).toBe(true);
          expect(
            active.outlineVisible || active.ringVisible,
            `${locale} ${active.testId} 应有可见焦点样式`,
          ).toBe(true);
        }
      }
      expect(
        expectedIds.filter((id) => !seen.has(id)),
        `${locale} 150% 字号 Tab 未到达的核心控件`,
      ).toEqual([]);

      await page.getByTestId("viewer-info-close-btn").click();
      await expect(page.getByTestId("viewer-info-panel")).toHaveCount(0);
      await page.getByTestId("viewer-zoom-reset-btn").click();
      await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.00");
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    test(`${locale} 较小 CSS 视口（312×675，模拟 125% 页面缩放）查看器核心控件无溢出、可达且可缩放`, async ({
      page,
    }) => {
      test.slow();
      // 390×844 的 125% 浏览器页面缩放等价于 312×675 CSS 视口。
      const viewport = { width: 312, height: 675 };
      await page.setViewportSize(viewport);
      await installModelViewMock(page, {
        xColumns: FOUR_SCENES,
        rowCount: 20,
        buildImageBody: buildSceneSvg,
      });
      await gotoModelDetail(page, locale);
      await expectNoHorizontalOverflow(page, `${locale} 125% 页面缩放模型详情`);

      await openFirstModelCell(page);
      const dialog = cellDialog(page);
      await expect(dialog).toBeVisible();
      await expectNoHorizontalOverflow(page, `${locale} 125% 页面缩放查看器`);

      await ensureViewerInfoOpen(page);
      await expect(page.getByTestId("viewer-info-panel")).toBeVisible();
      await expectNoHorizontalOverflow(
        page,
        `${locale} 125% 页面缩放查看器与信息抽屉`,
      );

      const expectedIds = [
        "viewer-close-btn",
        "viewer-info-toggle",
        "viewer-zoom-in-btn",
        "viewer-zoom-out-btn",
        "viewer-zoom-reset-btn",
        "viewer-info-close-btn",
      ];
      for (const testId of expectedIds) {
        await expectWithinViewportAndTouchTarget(
          page.getByTestId(testId),
          `${locale} 125% 页面缩放 ${testId}`,
          viewport,
        );
      }

      await page.getByTestId("viewer-zoom-in-btn").click();
      await expect(dialog).toHaveAttribute("data-viewer-zoom-scale", "1.50");
      await expect(dialog).toHaveAttribute("data-viewer-zoomed", "true");
      await expectNoHorizontalOverflow(page, `${locale} 125% 页面缩放放大后`);

      const seen = new Set<string>();
      for (let step = 0; step < 40; step += 1) {
        if (expectedIds.every((id) => seen.has(id))) break;
        await page.keyboard.press("Tab");
        const active = await readActiveElementInfo(page);
        if (!active?.testId) continue;
        if (expectedIds.includes(active.testId)) {
          seen.add(active.testId);
          expect(
            active.matchesFocusVisible,
            `${locale} 125% 页面缩放 ${active.testId} 应匹配 :focus-visible`,
          ).toBe(true);
          expect(
            active.outlineVisible || active.ringVisible,
            `${locale} 125% 页面缩放 ${active.testId} 应有可见焦点样式`,
          ).toBe(true);
        }
      }
      expect(
        expectedIds.filter((id) => !seen.has(id)),
        `${locale} 125% 页面缩放 Tab 未到达的核心控件`,
      ).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });
  }
});
