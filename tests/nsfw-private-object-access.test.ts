import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import {
  authorizePrivateObjectRequest,
  addAdvanceKeyProofsToRowManifest,
  buildTransformedRowEtag,
  PRIVATE_ROW_CACHE_VERSION,
} from "../lib/private-object-access";
import {
  ADVANCE_KEY_PROOF_DOMAIN,
  createRunAdvanceKeyProofToken,
  verifyRunAdvanceKeyProofToken,
} from "../lib/run-media-advance-proof";
import {
  createRunMediaGrantToken,
  verifyRunMediaGrantToken,
  type RunMediaGrantClaims,
} from "../lib/run-media-grant-token";
import {
  encodeRunMediaToken,
  fromBase64Url,
} from "../lib/run-media-signing";

const SECRET = "test-run-media-secret";
const NOW_MS = 1_800_000_000_000;
const NOW_SECONDS = Math.floor(NOW_MS / 1000);

function claims(
  overrides: Partial<RunMediaGrantClaims> = {},
): RunMediaGrantClaims {
  return {
    sub: "release:release-1:auth_sfw",
    run_dir: "run-1",
    release_id: "release-1",
    viewer_variant: "auth_sfw",
    media_access_version: 1,
    exp: NOW_SECONDS + 3600,
    ...overrides,
  };
}

function legacyGrantToken(
  secret: string,
  value: RunMediaGrantClaims,
): string {
  const encodedPayload = Buffer.from(JSON.stringify(value), "utf8").toString(
    "base64url",
  );
  const signature = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${signature}`;
}

test("existing grant token format stays compatible with old grants", () => {
  const oldClaims = claims();
  const token = legacyGrantToken(SECRET, oldClaims);

  assert.deepEqual(verifyRunMediaGrantToken(SECRET, token, NOW_MS), oldClaims);
  assert.equal(
    createRunMediaGrantToken(SECRET, oldClaims),
    token,
  );
});

test("advance key proofs are deterministic, domain separated and have no expiry", () => {
  const proofClaims = {
    category: "advance" as const,
    run_dir: "run-1",
    release_id: "release-1",
    keys: ["runs/run-1/sha256/aa/hash/thumb_webp.webp"],
  };
  const proof = createRunAdvanceKeyProofToken(SECRET, proofClaims);

  assert.ok(proof);
  assert.equal(createRunAdvanceKeyProofToken(SECRET, proofClaims), proof);
  const encodedPayload = proof.split(".")[0]!;
  const payload = JSON.parse(
    fromBase64Url(encodedPayload).toString("utf8"),
  ) as Record<string, unknown>;
  assert.equal("exp" in payload, false);
  assert.deepEqual(verifyRunAdvanceKeyProofToken(SECRET, proof), proofClaims);
  assert.equal(verifyRunMediaGrantToken(SECRET, proof, NOW_MS), null);

  const oldGrant = legacyGrantToken(SECRET, claims());
  assert.equal(verifyRunAdvanceKeyProofToken(SECRET, oldGrant), null);
  const legacyDomainProof = encodeRunMediaToken(
    SECRET,
    "sdlab:private-advance-key-proof:v1",
    JSON.stringify({
      ...proofClaims,
      exp: NOW_SECONDS + 3600,
    }),
  );
  assert.equal(verifyRunAdvanceKeyProofToken(SECRET, legacyDomainProof), null);
  assert.equal(verifyRunAdvanceKeyProofToken("wrong-secret", proof), null);
});

test("advance proof tokens reject tampering and malformed keys", () => {
  const proof = createRunAdvanceKeyProofToken(SECRET, {
    category: "advance",
    run_dir: "run-1",
    release_id: "release-1",
    keys: ["runs/run-1/sha256/aa/hash/thumb_webp.webp"],
  });
  const [payload, signature] = proof.split(".");
  assert.ok(payload && signature);
  const tamperedPayload = Buffer.from(
    JSON.stringify({
      category: "advance",
      run_dir: "run-1",
      release_id: "release-1",
      keys: ["runs/run-1/sha256/aa/hash/display_webp.webp"],
    }),
    "utf8",
  ).toString("base64url");
  assert.equal(
    verifyRunAdvanceKeyProofToken(SECRET, `${tamperedPayload}.${signature}`),
    null,
  );
  const malformedPayloads = [
    { category: "advance", run_dir: "run-1", release_id: "release-1", keys: [] },
    {
      category: "normal",
      run_dir: "run-1",
      release_id: "release-1",
      keys: ["runs/run-1/sha256/aa/hash/thumb_webp.webp"],
    },
    {
      category: "advance",
      run_dir: "run-1",
      release_id: "release-1",
      keys: ["runs/run-2/sha256/aa/hash/thumb_webp.webp"],
    },
    {
      category: "advance",
      run_dir: "run-1",
      release_id: "release-1",
      keys: [
        "runs/run-1/sha256/aa/hash/thumb_webp.webp",
        "runs/run-1/sha256/aa/hash/thumb_webp.webp",
      ],
    },
  ];
  for (const malformed of malformedPayloads) {
    const token = encodeRunMediaToken(
      SECRET,
      ADVANCE_KEY_PROOF_DOMAIN,
      JSON.stringify(malformed),
    );
    assert.equal(verifyRunAdvanceKeyProofToken(SECRET, token), null);
  }
});

function makeProof(keys: string[], releaseId = "release-1") {
  return createRunAdvanceKeyProofToken(SECRET, {
    category: "advance",
    run_dir: "run-1",
    release_id: releaseId,
    keys,
  });
}

function authorize(
  key: string,
  grantClaims: RunMediaGrantClaims | null,
  options: {
    nsfwEnabled: boolean;
    proofToken?: string | null;
  },
) {
  return authorizePrivateObjectRequest({
    key,
    claims: grantClaims,
    nsfwEnabled: options.nsfwEnabled,
    proofToken: options.proofToken ?? null,
    verifyProof: (token) => verifyRunAdvanceKeyProofToken(SECRET, token),
  });
}

const ADVANCE_KEY = "runs/run-1/sha256/aa/hash/display_webp.webp";
const NSFW_IMAGE_KEY = "runs/run-1/sha256/bb/hash2/display_webp.webp";
const SFW_ROW_KEY = "runs/run-1/view/v2/release-1/rows/auth_sfw/0.json";
const NSFW_ROW_KEY = "runs/run-1/view/v2/release-1/rows/auth_nsfw/0.json";
const NSFW_BOOTSTRAP_KEY =
  "runs/run-1/view/v2/release-1/bootstrap.nsfw.json";

test("private object proxy keeps legacy behavior when NSFW is enabled", () => {
  const sfwGrant = claims();
  const nsfwGrant = claims({ viewer_variant: "auth_nsfw" });

  assert.deepEqual(authorize(SFW_ROW_KEY, sfwGrant, { nsfwEnabled: true }), {
    allowed: true,
    transformRowManifest: false,
  });
  assert.equal(
    authorize(NSFW_IMAGE_KEY, sfwGrant, { nsfwEnabled: true }).allowed,
    true,
  );
  assert.equal(
    authorize(NSFW_ROW_KEY, nsfwGrant, { nsfwEnabled: true }).allowed,
    true,
  );
  assert.equal(
    authorize(NSFW_BOOTSTRAP_KEY, nsfwGrant, { nsfwEnabled: true }).allowed,
    true,
  );
});

test("disabled NSFW rejects old NSFW grants, rows and bootstrap before cache access", () => {
  const nsfwGrant = claims({ viewer_variant: "auth_nsfw" });
  const sfwGrant = claims();

  assert.equal(
    authorize(NSFW_ROW_KEY, nsfwGrant, { nsfwEnabled: false }).allowed,
    false,
  );
  assert.equal(
    authorize(NSFW_BOOTSTRAP_KEY, nsfwGrant, { nsfwEnabled: false }).allowed,
    false,
  );
  assert.equal(
    authorize(NSFW_BOOTSTRAP_KEY, sfwGrant, { nsfwEnabled: false }).allowed,
    false,
  );
  assert.equal(
    authorize(NSFW_IMAGE_KEY, nsfwGrant, {
      nsfwEnabled: false,
      proofToken: makeProof([NSFW_IMAGE_KEY]),
    }).allowed,
    false,
  );
  assert.equal(
    authorize(NSFW_ROW_KEY, sfwGrant, { nsfwEnabled: false }).allowed,
    false,
  );
});

test("disabled NSFW requires exact advance proof for private image keys", () => {
  const sfwGrant = claims();
  const proof = makeProof([ADVANCE_KEY]);

  assert.equal(
    authorize(ADVANCE_KEY, sfwGrant, { nsfwEnabled: false }).allowed,
    false,
  );
  assert.equal(
    authorize(NSFW_IMAGE_KEY, sfwGrant, { nsfwEnabled: false }).allowed,
    false,
  );
  // 旧 grant token 不能当作图片证明使用（域分离）。
  assert.equal(
    authorize(ADVANCE_KEY, sfwGrant, {
      nsfwEnabled: false,
      proofToken: legacyGrantToken(SECRET, sfwGrant),
    }).allowed,
    false,
  );
  assert.deepEqual(
    authorize(ADVANCE_KEY, sfwGrant, {
      nsfwEnabled: false,
      proofToken: proof,
    }),
    { allowed: true, transformRowManifest: false },
  );
  // Proof bound to the exact object key cannot read a different known key.
  assert.equal(
    authorize(NSFW_IMAGE_KEY, sfwGrant, {
      nsfwEnabled: false,
      proofToken: proof,
    }).allowed,
    false,
  );
  // Proof bound to another release cannot be replayed with this grant.
  assert.equal(
    authorize(ADVANCE_KEY, sfwGrant, {
      nsfwEnabled: false,
      proofToken: makeProof([ADVANCE_KEY], "release-2"),
    }).allowed,
    false,
  );
  assert.equal(
    authorize(ADVANCE_KEY, claims({ release_id: "release-2" }), {
      nsfwEnabled: false,
      proofToken: proof,
    }).allowed,
    false,
  );
});

test("advance proof is restricted to one source's four variant keys", () => {
  const sfwGrant = claims();
  const displayWebp = "runs/run-1/sha256/aa/hash/display_webp.webp";
  const displayAvif = "runs/run-1/sha256/aa/hash/display_avif.avif";
  const thumbWebp = "runs/run-1/sha256/aa/hash/thumb_webp.webp";
  const thumbAvif = "runs/run-1/sha256/aa/hash/thumb_avif.avif";
  const siblingProof = makeProof([
    displayWebp,
    displayAvif,
    thumbWebp,
    thumbAvif,
  ]);

  for (const key of [displayWebp, displayAvif, thumbWebp, thumbAvif]) {
    assert.equal(
      authorize(key, sfwGrant, {
        nsfwEnabled: false,
        proofToken: siblingProof,
      }).allowed,
      true,
    );
  }

  // 混合不同源图片对象的 key 集合不可作为同源变体证明使用。
  const mixedSourceProof = makeProof([thumbWebp, NSFW_IMAGE_KEY]);
  assert.equal(
    authorize(NSFW_IMAGE_KEY, sfwGrant, {
      nsfwEnabled: false,
      proofToken: mixedSourceProof,
    }).allowed,
    false,
  );

  // 不在四个标准同源变体文件名内的 key 即使签名合法也拒绝。
  const nonStandardKey = "runs/run-1/sha256/aa/hash/display_other.webp";
  assert.equal(
    authorize(nonStandardKey, sfwGrant, {
      nsfwEnabled: false,
      proofToken: makeProof([nonStandardKey]),
    }).allowed,
    false,
  );
  assert.equal(
    authorize("runs/run-1/sha256/aa/hash/display_extra.webp", sfwGrant, {
      nsfwEnabled: false,
      proofToken: makeProof(["runs/run-1/sha256/aa/hash/display_extra.webp"]),
    }).allowed,
    false,
  );
});

test("deterministic advance proof survives beyond 24h while expired grants still fail", () => {
  const proof = makeProof([ADVANCE_KEY]);
  const after25hMs = NOW_MS + 25 * 60 * 60 * 1000;
  const expiredGrant = createRunMediaGrantToken(
    SECRET,
    claims({ exp: NOW_SECONDS + 60 }),
  );

  assert.equal(verifyRunMediaGrantToken(SECRET, expiredGrant, after25hMs), null);
  assert.ok(verifyRunAdvanceKeyProofToken(SECRET, proof));

  const renewedClaims = verifyRunMediaGrantToken(
    SECRET,
    createRunMediaGrantToken(SECRET, {
      ...claims(),
      exp: Math.floor(after25hMs / 1000) + 3600,
    }),
    after25hMs,
  );
  assert.ok(renewedClaims);
  assert.deepEqual(
    authorize(ADVANCE_KEY, renewedClaims, {
      nsfwEnabled: false,
      proofToken: proof,
    }),
    { allowed: true, transformRowManifest: false },
  );

  // grant 过期只能通过续签 grant 恢复；NSFW grant 即使携带有效证明也拒绝。
  assert.equal(
    authorize(ADVANCE_KEY, claims({ viewer_variant: "auth_nsfw" }), {
      nsfwEnabled: false,
      proofToken: proof,
    }).allowed,
    false,
  );

  // 其他 run 的 key 与证明不能越过 grant 的 run scope。
  const otherRunKey = "runs/run-2/sha256/aa/hash/display_webp.webp";
  assert.equal(
    authorize(otherRunKey, claims(), {
      nsfwEnabled: false,
      proofToken: createRunAdvanceKeyProofToken(SECRET, {
        category: "advance",
        run_dir: "run-2",
        release_id: "release-1",
        keys: [otherRunKey],
      }),
    }).allowed,
    false,
  );
});

test("disabled NSFW still allows auth_sfw row manifests for transformation", () => {
  assert.deepEqual(
    authorize(SFW_ROW_KEY, claims(), { nsfwEnabled: false }),
    { allowed: true, transformRowManifest: true },
  );
});

function rowFixture() {
  const advanceThumbWebp = "runs/run-1/sha256/aa/hash/thumb_webp.webp";
  const advanceThumbAvif = "runs/run-1/sha256/aa/hash/thumb_avif.avif";
  const advanceDisplayWebp = "runs/run-1/sha256/aa/hash/display_webp.webp";
  const advanceDisplayAvif = "runs/run-1/sha256/aa/hash/display_avif.avif";
  return {
    advanceKeys: [
      advanceThumbWebp,
      advanceThumbAvif,
      advanceDisplayWebp,
      advanceDisplayAvif,
    ],
    raw: JSON.stringify({
      run_dir: "run-1",
      y_index: 0,
      cells: [
        {
          x_index: 0,
          y_index: 0,
          items: [
            {
              batch_index: 0,
              category: "normal",
              width: 1,
              height: 1,
              blurhash: null,
              meta: {},
              thumb: {
                webp: {
                  bucket: "public",
                  cache_key: "normal-thumb",
                  key: "runs/run-1/sha256/cc/normal/thumb_webp.webp",
                },
              },
              display: null,
              private_key_proof: "stale-proof-from-untrusted-source",
            },
            {
              batch_index: 0,
              category: "advance",
              width: 1,
              height: 1,
              blurhash: null,
              meta: {},
              thumb: {
                webp: {
                  bucket: "private",
                  cache_key: "adv-thumb-webp",
                  key: advanceThumbWebp,
                },
                avif: {
                  bucket: "private",
                  cache_key: "adv-thumb-avif",
                  key: advanceThumbAvif,
                },
              },
              display: {
                webp: {
                  bucket: "private",
                  cache_key: "adv-display-webp",
                  key: advanceDisplayWebp,
                },
                avif: {
                  bucket: "private",
                  cache_key: "adv-display-avif",
                  key: advanceDisplayAvif,
                },
              },
            },
          ],
        },
      ],
    }),
  };
}

test("auth_sfw row transform signs once per trusted advance image and binds exact keys", () => {
  const fixture = rowFixture();
  let signCalls = 0;
  const transform = () =>
    addAdvanceKeyProofsToRowManifest(fixture.raw, {
      runDir: "run-1",
      releaseId: "release-1",
      signProof: (proofClaims) => {
        signCalls += 1;
        return createRunAdvanceKeyProofToken(SECRET, proofClaims);
      },
    });
  const transformed = transform();
  const repeated = transform();

  assert.equal(transformed.ok, true);
  assert.ok(transformed.ok);
  assert.ok(repeated.ok);
  assert.equal(repeated.json, transformed.json);
  assert.equal(signCalls, 2);
  const parsed = JSON.parse(transformed.json) as {
    cells: Array<{ items: Array<Record<string, unknown>> }>;
  };
  const [normalItem, advanceItem] = parsed.cells[0]!.items;
  assert.equal("private_key_proof" in normalItem!, false);
  const proof = advanceItem!.private_key_proof;
  assert.equal(typeof proof, "string");
  const claimsForProof = verifyRunAdvanceKeyProofToken(
    SECRET,
    proof as string,
  );
  assert.ok(claimsForProof);
  assert.equal(claimsForProof.category, "advance");
  assert.deepEqual([...claimsForProof.keys].sort(), [...fixture.advanceKeys].sort());
  for (const key of fixture.advanceKeys) {
    assert.equal(
      authorize(key, claims(), { nsfwEnabled: false, proofToken: proof as string })
        .allowed,
      true,
    );
  }
});

test("auth_sfw row transform rejects NSFW rows and does not sign unclassified private keys", () => {
  const nsfwRow = JSON.stringify({
    cells: [
      {
        items: [
          {
            category: "nsfw",
            thumb: {
              webp: {
                bucket: "private",
                key: "runs/run-1/sha256/dd/hash/thumb_webp.webp",
              },
            },
          },
        ],
      },
    ],
  });
  assert.deepEqual(
    addAdvanceKeyProofsToRowManifest(nsfwRow, {
      runDir: "run-1",
      releaseId: "release-1",
      signProof: (proofClaims) => createRunAdvanceKeyProofToken(SECRET, proofClaims),
    }),
    { ok: false, reason: "nsfw" },
  );

  const unclassified = JSON.stringify({
    cells: [
      {
        items: [
          {
            category: null,
            thumb: {
              webp: {
                bucket: "private",
                key: "runs/run-1/sha256/ee/hash/thumb_webp.webp",
              },
            },
          },
        ],
      },
    ],
  });
  const transformed = addAdvanceKeyProofsToRowManifest(unclassified, {
    runDir: "run-1",
    releaseId: "release-1",
    signProof: (proofClaims) => createRunAdvanceKeyProofToken(SECRET, proofClaims),
  });
  assert.equal(transformed.ok, true);
  assert.ok(transformed.ok);
  const parsed = JSON.parse(transformed.json) as {
    cells: Array<{ items: Array<Record<string, unknown>> }>;
  };
  assert.equal(parsed.cells[0]!.items[0]!.private_key_proof, undefined);
});

test("row cache version isolates expired-proof caches from deterministic proofs", () => {
  assert.equal(PRIVATE_ROW_CACHE_VERSION, "advance-proof-v2");
});

test("transformed row ETag stays a valid quoted ETag", () => {
  const etag = buildTransformedRowEtag('"abc123"');
  assert.equal(etag, `"abc123-${PRIVATE_ROW_CACHE_VERSION}"`);
  assert.match(etag, /^"[^"]+"$/);
  assert.equal(
    buildTransformedRowEtag("abc123"),
    `"abc123-${PRIVATE_ROW_CACHE_VERSION}"`,
  );
});
