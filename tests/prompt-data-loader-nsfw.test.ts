import assert from "node:assert/strict";
import test from "node:test";

import { loadFileData, loadIndex } from "../lib/prompt-data-loader";

test("prompt loader filters NSFW index entry and refuses NSFW file when disabled", async () => {
  const previous = process.env.NEXT_PUBLIC_NSFW_ENABLED;
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  process.env.NEXT_PUBLIC_NSFW_ENABLED = "false";
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response(
      JSON.stringify({
        files: [
          {
            id: "normal",
            title: "常规法典",
            filename: "normal.json",
            entryCount: 1,
          },
          {
            id: "nsfw",
            title: "色色法典",
            filename: "nsfw.json",
            entryCount: 1,
          },
        ],
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  try {
    const index = await loadIndex();
    assert.deepEqual(
      index.files.map((file) => file.id),
      ["normal"],
    );

    await assert.rejects(() => loadFileData("nsfw"));
    assert.equal(fetchCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) {
      delete process.env.NEXT_PUBLIC_NSFW_ENABLED;
    } else {
      process.env.NEXT_PUBLIC_NSFW_ENABLED = previous;
    }
  }
});
