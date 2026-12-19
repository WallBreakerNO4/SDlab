import assert from "node:assert/strict";
import test from "node:test";

import { isNsfwEnabled, parseNsfwEnabledValue } from "../lib/env/public";
import {
  resolveEffectiveViewerShowNsfw,
  resolveViewerShowNsfwPreference,
  resolveViewerVariantFromCookieHeader,
} from "../lib/viewer-nsfw-cookie";
import { readViewerVariantFromCookie } from "../lib/style-comparison";

test("NSFW build-time flag defaults to enabled and only disables on false", () => {
  assert.equal(parseNsfwEnabledValue(undefined), true);
  assert.equal(parseNsfwEnabledValue(""), true);
  assert.equal(parseNsfwEnabledValue("true"), true);
  assert.equal(parseNsfwEnabledValue("on"), true);
  assert.equal(parseNsfwEnabledValue("false"), false);
  assert.equal(parseNsfwEnabledValue(" FALSE "), false);
});

test("isNsfwEnabled follows NEXT_PUBLIC_NSFW_ENABLED at build time", () => {
  const previous = process.env.NEXT_PUBLIC_NSFW_ENABLED;
  try {
    delete process.env.NEXT_PUBLIC_NSFW_ENABLED;
    assert.equal(isNsfwEnabled(), true);

    process.env.NEXT_PUBLIC_NSFW_ENABLED = "false";
    assert.equal(isNsfwEnabled(), false);

    process.env.NEXT_PUBLIC_NSFW_ENABLED = "true";
    assert.equal(isNsfwEnabled(), true);
  } finally {
    if (previous === undefined) {
      delete process.env.NEXT_PUBLIC_NSFW_ENABLED;
    } else {
      process.env.NEXT_PUBLIC_NSFW_ENABLED = previous;
    }
  }
});

test("disabled NSFW ignores stored preference without mutating cookies", () => {
  assert.equal(resolveViewerShowNsfwPreference("sdslab_show_nsfw=1", true), true);
  assert.equal(resolveViewerShowNsfwPreference("sdslab_show_nsfw=1", false), false);
  assert.equal(resolveViewerShowNsfwPreference("sdslab_show_nsfw=0", true), false);
  assert.equal(resolveViewerShowNsfwPreference(null, true), false);
  assert.equal(
    resolveViewerVariantFromCookieHeader("sdslab_show_nsfw=1", true),
    "auth_nsfw",
  );
  assert.equal(
    resolveViewerVariantFromCookieHeader("sdslab_show_nsfw=1", false),
    "auth_sfw",
  );
  assert.equal(resolveViewerVariantFromCookieHeader(null, true), "auth_sfw");
});

test("shared style-comparison viewer variant respects the NSFW build flag", () => {
  const previous = process.env.NEXT_PUBLIC_NSFW_ENABLED;
  try {
    process.env.NEXT_PUBLIC_NSFW_ENABLED = "false";
    assert.equal(
      readViewerVariantFromCookie("sdslab_show_nsfw=1"),
      "auth_sfw",
    );

    process.env.NEXT_PUBLIC_NSFW_ENABLED = "true";
    assert.equal(
      readViewerVariantFromCookie("sdslab_show_nsfw=1"),
      "auth_nsfw",
    );
  } finally {
    if (previous === undefined) {
      delete process.env.NEXT_PUBLIC_NSFW_ENABLED;
    } else {
      process.env.NEXT_PUBLIC_NSFW_ENABLED = previous;
    }
  }
});

test("effective viewer preference requires user, enabled flag and saved preference", () => {
  assert.equal(resolveEffectiveViewerShowNsfw(true, true, true), true);
  assert.equal(resolveEffectiveViewerShowNsfw(true, true, false), false);
  assert.equal(resolveEffectiveViewerShowNsfw(true, false, true), false);
  assert.equal(resolveEffectiveViewerShowNsfw(false, true, true), false);
});
