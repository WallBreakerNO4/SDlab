import assert from "node:assert/strict";
import test from "node:test";

import {
  MOBILE_DESKTOP_NOTICE_STORAGE_KEY,
  markMobileDesktopNoticeShown,
  shouldShowMobileDesktopNotice,
} from "../lib/mobile-desktop-notice";
import {
  MOBILE_VIEWPORT_MAX_WIDTH,
  MOBILE_VIEWPORT_MEDIA_QUERY,
} from "../lib/mobile-viewport";

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    storage: {
      getItem(key: string) {
        return store.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        store.set(key, value);
      },
    },
  };
}

test("mobile viewport breakpoint is shared at 767px", () => {
  assert.equal(MOBILE_VIEWPORT_MAX_WIDTH, 767);
  assert.equal(MOBILE_VIEWPORT_MEDIA_QUERY, "(max-width: 767px)");
});

test("mobile desktop notice session storage key is versioned", () => {
  assert.equal(
    MOBILE_DESKTOP_NOTICE_STORAGE_KEY,
    "sd-style-lab:mobile-desktop-notice-shown:v1",
  );
});

test("desktop viewport never shows the mobile desktop notice", () => {
  const { storage } = createMemoryStorage();
  assert.equal(shouldShowMobileDesktopNotice(storage, false), false);

  markMobileDesktopNoticeShown(storage);
  assert.equal(shouldShowMobileDesktopNotice(storage, false), false);
});

test("mobile viewport shows the notice on first visit in a session", () => {
  const { storage } = createMemoryStorage();
  assert.equal(shouldShowMobileDesktopNotice(storage, true), true);

  markMobileDesktopNoticeShown(storage);
  assert.equal(
    storage.getItem(MOBILE_DESKTOP_NOTICE_STORAGE_KEY),
    "1",
  );
  assert.equal(shouldShowMobileDesktopNotice(storage, true), false);
});

test("storage read or write failures degrade safely without throwing", () => {
  const throwingStorage = {
    getItem() {
      throw new Error("storage denied");
    },
    setItem() {
      throw new Error("storage denied");
    },
  };

  assert.equal(shouldShowMobileDesktopNotice(throwingStorage, true), true);
  assert.equal(shouldShowMobileDesktopNotice(throwingStorage, false), false);
  assert.doesNotThrow(() =>
    markMobileDesktopNoticeShown(throwingStorage),
  );
});

test("missing storage degrades safely without throwing", () => {
  assert.equal(shouldShowMobileDesktopNotice(null, true), true);
  assert.equal(shouldShowMobileDesktopNotice(undefined, true), true);
  assert.equal(shouldShowMobileDesktopNotice(null, false), false);
  assert.doesNotThrow(() => markMobileDesktopNoticeShown(null));
  assert.doesNotThrow(() => markMobileDesktopNoticeShown(undefined));
});
