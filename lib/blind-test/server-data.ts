import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";

import { isValidRunDir } from "@/lib/comfyui-types";
import { isNsfwEnabled } from "@/lib/env/public";
import { privateObjectProxyUrl, publicObjectUrl } from "@/lib/r2-url";
import {
  createRunAdvanceKeyProof,
  createRunMediaGrant,
  type ViewerVariant,
} from "@/lib/run-media-grant";
import { isStyleKey } from "@/lib/style-favorites";
import { createSupabaseAuthClient } from "@/lib/supabase-auth";
import { resolveViewerShowNsfwPreference } from "@/lib/viewer-nsfw-cookie";

import {
  assembleRevealedComboImages,
  extractYPromptPartsFromBootstrap,
} from "./reveal-media";
import {
  drawNextBlindGroup,
  hasDrawableBlindGroup,
  listDrawableCatalogModels,
  replaceBlindSlot,
} from "./sampler";
import {
  isBlindCandidateCard,
  isBlindResolvedImageItem,
  makeComboId,
  resolveBlindResolvedImageItem,
  type BlindCandidateCard,
  type BlindCatalogResponse,
  type BlindDrawRequest,
  type BlindDrawResponse,
  type BlindImageCategory,
  type BlindImageVariantRef,
  type BlindRawCellCandidate,
  type BlindReplaceSlotResponse,
  type BlindRevealRequest,
  type BlindRevealResponse,
  type BlindRevealedCombo,
  type BlindRevealedSampleImage,
  type BlindResolveRequest,
  type BlindResolveResponse,
  type BlindResolvedImageItem,
  type BlindSubjectLabel,
  type BlindViewerVisibility,
  type BlindYPromptParts,
} from "./types";
import {
  filterEligiblePool,
  isRunEligibleForBlindTest,
  normalizeSubjectKey,
  parseExcludeNsfwQueryParam,
  resolveBlindVisibility,
  selectVisibleImageVariants,
} from "./visibility";

const QUERY_PAGE_SIZE = 1000;
const IN_QUERY_CHUNK_SIZE = 50;
const GRANT_TTL_SECONDS = 60 * 60 * 24;

export class BlindTestInvalidTargetModelError extends Error {
  constructor(message = "Invalid or unavailable target model") {
    super(message);
    this.name = "BlindTestInvalidTargetModelError";
  }
}

const GRID_SELECT_COLUMNS = [
  "run_dir",
  "x_index",
  "y_index",
  "batch_index",
  "category",
  "width",
  "height",
  "blurhash",
  "thumb_webp_bucket",
  "thumb_webp_r2_key",
  "thumb_webp_cache_key",
  "thumb_avif_bucket",
  "thumb_avif_r2_key",
  "thumb_avif_cache_key",
  "display_webp_bucket",
  "display_webp_r2_key",
  "display_webp_cache_key",
  "display_avif_bucket",
  "display_avif_r2_key",
  "display_avif_cache_key",
].join(",");

type AuthSupabaseClient = Awaited<ReturnType<typeof createSupabaseAuthClient>>;

type ViewerContext = {
  isAuthenticated: boolean;
  nsfwEnabled: boolean;
  globalShowNsfw: boolean;
  viewerVariant: BlindViewerVisibility;
};

type BlindRunInfo = {
  runDir: string;
  name: string;
  publishedAt: string | null;
  xColumns: unknown[];
  releaseId: string;
  mediaAccessVersion: number;
  bootstrapSfwR2Key: string | null;
};

type BlindStyleItemInfo = {
  styleKey: string;
  yIndex: number;
  label: string;
};

type BlindSourceData = {
  pool: BlindRawCellCandidate[];
  runs: Map<string, BlindRunInfo>;
  styleItemsByRunY: Map<string, BlindStyleItemInfo>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getNonNegativeInteger(value: unknown): number | null {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0
  ) {
    return null;
  }
  return value;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function fetchAllPaginated(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await fetchPage(
      from,
      from + QUERY_PAGE_SIZE - 1,
    );
    if (error) {
      throw new Error("Blind test query failed");
    }
    const page = Array.isArray(data) ? data : [];
    for (const row of page) {
      if (isRecord(row)) rows.push(row);
    }
    if (page.length < QUERY_PAGE_SIZE) break;
    from += QUERY_PAGE_SIZE;
  }
  return rows;
}

function styleLookupKey(runDir: string, yIndex: number): string {
  return `${runDir}|${yIndex}`;
}

function cellLookupKey(stable: {
  run_dir: string;
  y_index: number;
  x_index: number;
  batch_index: number;
}): string {
  return `${stable.run_dir}:${stable.y_index}:${stable.x_index}:${stable.batch_index}`;
}

async function resolveViewerContext(
  supabase: AuthSupabaseClient,
  request: Request,
  excludeNsfwInSession: boolean,
): Promise<ViewerContext> {
  let isAuthenticated = false;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user) {
      isAuthenticated = true;
    }
  } catch {
    isAuthenticated = false;
  }

  const nsfwEnabled = isNsfwEnabled();
  const cookieHeader = request.headers.get("cookie");
  const globalShowNsfw = resolveViewerShowNsfwPreference(
    cookieHeader,
    nsfwEnabled,
  );
  const viewerVariant = resolveBlindVisibility({
    isAuthenticated,
    globalShowNsfw,
    nsfwEnabled,
    excludeNsfwInSession,
  });
  return { isAuthenticated, nsfwEnabled, globalShowNsfw, viewerVariant };
}

function parseXColumn(value: unknown):
  | {
      type?: string | null;
      description?: BlindSubjectLabel | null;
    }
  | undefined {
  if (!isRecord(value)) return undefined;
  const descriptionRaw = value.description;
  let description: BlindSubjectLabel | null = null;
  if (isRecord(descriptionRaw)) {
    description = {
      zh: typeof descriptionRaw.zh === "string" ? descriptionRaw.zh : null,
      en: typeof descriptionRaw.en === "string" ? descriptionRaw.en : null,
    };
  }
  return {
    type: typeof value.type === "string" ? value.type : null,
    description,
  };
}

function buildVariantRef(
  row: Record<string, unknown>,
  prefix: "thumb_webp" | "thumb_avif" | "display_webp" | "display_avif",
): BlindImageVariantRef | null {
  const bucket = row[`${prefix}_bucket`];
  const key = row[`${prefix}_r2_key`];
  const cacheKey = row[`${prefix}_cache_key`];
  if (bucket !== "public" && bucket !== "private") return null;
  if (typeof key !== "string" || !key.startsWith("runs/")) return null;
  if (typeof cacheKey !== "string" || cacheKey.length === 0) return null;
  return { bucket, key, cache_key: cacheKey };
}

async function loadBlindSourceData(
  supabase: AuthSupabaseClient,
  visibility: BlindViewerVisibility,
  scopeRunDirs: string[] | null,
): Promise<BlindSourceData> {
  const viewRows = await fetchAllPaginated(async (from, to) => {
    const res = await supabase
      .from("run_view_index")
      .select("run_dir,release_id,media_access_version,bootstrap_sfw_r2_key")
      .order("run_dir", { ascending: true })
      .range(from, to);
    return { data: res.data, error: res.error };
  });

  const viewIndexByRunDir = new Map<
    string,
    {
      releaseId: string;
      mediaAccessVersion: number;
      bootstrapSfwR2Key: string | null;
    }
  >();
  for (const row of viewRows) {
    const runDir = row.run_dir;
    const releaseId = getNonEmptyString(row.release_id);
    const mediaAccessVersion = getNonNegativeInteger(
      row.media_access_version,
    );
    if (
      typeof runDir !== "string" ||
      !isValidRunDir(runDir) ||
      !releaseId ||
      mediaAccessVersion === null
    ) {
      continue;
    }
    viewIndexByRunDir.set(runDir, {
      releaseId,
      mediaAccessVersion,
      bootstrapSfwR2Key: getNonEmptyString(row.bootstrap_sfw_r2_key),
    });
  }

  const listRows = await fetchAllPaginated(async (from, to) => {
    const res = await supabase
      .from("run_list_items")
      .select("run_dir,status,model_name,published_at,created_at")
      .order("run_dir", { ascending: true })
      .range(from, to);
    return { data: res.data, error: res.error };
  });

  const listByRunDir = new Map<
    string,
    { status: unknown; modelName: string | null; publishedAt: string | null }
  >();
  for (const row of listRows) {
    const runDir = row.run_dir;
    if (typeof runDir !== "string") continue;
    const publishedAt =
      getNonEmptyString(row.published_at) ??
      getNonEmptyString(row.created_at);
    listByRunDir.set(runDir, {
      status: row.status,
      modelName: getNonEmptyString(row.model_name),
      publishedAt,
    });
  }

  const scopeSet = scopeRunDirs ? new Set(scopeRunDirs) : null;
  const eligibleRunDirs: string[] = [];
  for (const [runDir] of viewIndexByRunDir) {
    if (scopeSet && !scopeSet.has(runDir)) continue;
    const listItem = listByRunDir.get(runDir);
    if (!listItem) continue;
    if (
      !isRunEligibleForBlindTest({
        hasViewIndex: true,
        status: listItem.status,
      })
    ) {
      continue;
    }
    eligibleRunDirs.push(runDir);
  }
  eligibleRunDirs.sort();

  const runs = new Map<string, BlindRunInfo>();
  const styleItemsByRunY = new Map<string, BlindStyleItemInfo>();
  const pool: BlindRawCellCandidate[] = [];
  if (eligibleRunDirs.length === 0) {
    return { pool, runs, styleItemsByRunY };
  }

  const runRows: Record<string, unknown>[] = [];
  for (const chunk of chunkArray(eligibleRunDirs, IN_QUERY_CHUNK_SIZE)) {
    const rows = await fetchAllPaginated(async (from, to) => {
      const res = await supabase
        .from("runs")
        .select("run_dir,model_name,x_columns")
        .in("run_dir", chunk)
        .order("run_dir", { ascending: true })
        .range(from, to);
      return { data: res.data, error: res.error };
    });
    runRows.push(...rows);
  }
  const runRowByRunDir = new Map<
    string,
    { modelName: string | null; xColumns: unknown[] }
  >();
  for (const row of runRows) {
    const runDir = row.run_dir;
    if (typeof runDir !== "string") continue;
    runRowByRunDir.set(runDir, {
      modelName: getNonEmptyString(row.model_name),
      xColumns: Array.isArray(row.x_columns) ? row.x_columns : [],
    });
  }

  for (const runDir of eligibleRunDirs) {
    const view = viewIndexByRunDir.get(runDir);
    const listItem = listByRunDir.get(runDir);
    if (!view || !listItem) continue;
    const runRow = runRowByRunDir.get(runDir);
    runs.set(runDir, {
      runDir,
      name: runRow?.modelName ?? listItem.modelName ?? "",
      publishedAt: listItem.publishedAt,
      xColumns: runRow?.xColumns ?? [],
      releaseId: view.releaseId,
      mediaAccessVersion: view.mediaAccessVersion,
      bootstrapSfwR2Key: view.bootstrapSfwR2Key,
    });
  }

  const styleRows: Record<string, unknown>[] = [];
  for (const chunk of chunkArray(eligibleRunDirs, IN_QUERY_CHUNK_SIZE)) {
    const rows = await fetchAllPaginated(async (from, to) => {
      const res = await supabase
        .from("run_style_items")
        .select("run_dir,style_key,y_index,label")
        .in("run_dir", chunk)
        .order("run_dir", { ascending: true })
        .order("y_index", { ascending: true })
        .range(from, to);
      return { data: res.data, error: res.error };
    });
    styleRows.push(...rows);
  }
  for (const row of styleRows) {
    const runDir = row.run_dir;
    const styleKey = row.style_key;
    const yIndex = getNonNegativeInteger(row.y_index);
    if (
      typeof runDir !== "string" ||
      !isStyleKey(styleKey) ||
      yIndex === null
    ) {
      continue;
    }
    const label = typeof row.label === "string" ? row.label : "";
    styleItemsByRunY.set(styleLookupKey(runDir, yIndex), {
      styleKey,
      yIndex,
      label,
    });
  }

  const gridRows: Record<string, unknown>[] = [];
  for (const chunk of chunkArray(eligibleRunDirs, IN_QUERY_CHUNK_SIZE)) {
    const rows = await fetchAllPaginated(async (from, to) => {
      let query = supabase
        .from("run_grid_items")
        .select(GRID_SELECT_COLUMNS)
        .in("run_dir", chunk);
      if (visibility === "public") {
        query = query.eq("category", "normal");
      } else if (visibility === "auth_sfw") {
        query = query.in("category", ["normal", "advance"]);
      } else {
        query = query.in("category", ["normal", "advance", "nsfw"]);
      }
      const res = await query
        .order("run_dir", { ascending: true })
        .order("y_index", { ascending: true })
        .order("x_index", { ascending: true })
        .order("batch_index", { ascending: true })
        .range(from, to);
      return { data: res.data, error: res.error };
    });
    gridRows.push(...rows);
  }

  const rawPool: BlindRawCellCandidate[] = [];
  for (const row of gridRows) {
    const runDir = row.run_dir;
    if (typeof runDir !== "string") continue;
    const runInfo = runs.get(runDir);
    if (!runInfo) continue;
    const yIndex = getNonNegativeInteger(row.y_index);
    const xIndex = getNonNegativeInteger(row.x_index);
    const batchIndex = getNonNegativeInteger(row.batch_index);
    if (yIndex === null || xIndex === null || batchIndex === null) continue;

    const styleItem = styleItemsByRunY.get(styleLookupKey(runDir, yIndex));
    if (!styleItem) continue;

    const rawCategory = row.category;
    if (
      rawCategory !== "normal" &&
      rawCategory !== "advance" &&
      rawCategory !== "nsfw"
    ) {
      continue;
    }
    const category: BlindImageCategory = rawCategory;

    const xColumn = parseXColumn(
      xIndex < runInfo.xColumns.length
        ? runInfo.xColumns[xIndex]
        : undefined,
    );
    const { subjectKey, subjectLabel } = normalizeSubjectKey(
      xColumn,
      xIndex,
    );

    rawPool.push({
      run_dir: runDir,
      model_name: runInfo.name,
      style_key: styleItem.styleKey,
      y_index: yIndex,
      x_index: xIndex,
      batch_index: batchIndex,
      subject_key: subjectKey,
      subject_label: subjectLabel,
      category,
      width: getNonNegativeInteger(row.width),
      height: getNonNegativeInteger(row.height),
      blurhash: getNonEmptyString(row.blurhash),
      thumb_webp: buildVariantRef(row, "thumb_webp"),
      thumb_avif: buildVariantRef(row, "thumb_avif"),
      display_webp: buildVariantRef(row, "display_webp"),
      display_avif: buildVariantRef(row, "display_avif"),
    });
  }

  return {
    pool: filterEligiblePool(rawPool, visibility),
    runs,
    styleItemsByRunY,
  };
}

function collectPrivateVariantKeys(
  candidate: BlindRawCellCandidate,
): string[] {
  const keys = new Set<string>();
  const refs: Array<BlindImageVariantRef | null | undefined> = [
    candidate.display_webp,
    candidate.display_avif,
    candidate.thumb_webp,
    candidate.thumb_avif,
  ];
  for (const ref of refs) {
    if (!ref) continue;
    if (ref.bucket !== "private") continue;
    if (!ref.key.startsWith("runs/")) continue;
    keys.add(ref.key);
  }
  return [...keys].sort();
}

class BlindMediaUrlBuilder {
  private readonly grants = new Map<string, string>();
  private readonly proofCache = new Map<string, string | null>();

  constructor(
    private readonly visibility: BlindViewerVisibility,
    private readonly nsfwEnabled: boolean,
    private readonly runs: Map<string, BlindRunInfo>,
  ) {}

  private getGrant(runInfo: BlindRunInfo): string {
    const cached = this.grants.get(runInfo.runDir);
    if (cached) return cached;
    const viewerVariant: ViewerVariant =
      this.visibility === "auth_nsfw" ? "auth_nsfw" : "auth_sfw";
    const expiresAt =
      Math.floor(Date.now() / 1000) + GRANT_TTL_SECONDS;
    const grant = createRunMediaGrant({
      sub: `release:${runInfo.releaseId}:${viewerVariant}`,
      run_dir: runInfo.runDir,
      release_id: runInfo.releaseId,
      viewer_variant: viewerVariant,
      media_access_version: runInfo.mediaAccessVersion,
      exp: expiresAt,
    });
    this.grants.set(runInfo.runDir, grant);
    return grant;
  }

  private getAdvanceProof(
    candidate: BlindRawCellCandidate,
    runInfo: BlindRunInfo,
  ): string | null {
    const cacheKey = cellLookupKey(candidate);
    if (this.proofCache.has(cacheKey)) {
      return this.proofCache.get(cacheKey) ?? null;
    }
    const keys = collectPrivateVariantKeys(candidate);
    let proof: string | null = null;
    if (keys.length > 0) {
      proof = createRunAdvanceKeyProof({
        category: "advance",
        run_dir: candidate.run_dir,
        release_id: runInfo.releaseId,
        keys,
      });
    }
    this.proofCache.set(cacheKey, proof);
    return proof;
  }

  buildUrl(
    candidate: BlindRawCellCandidate,
    ref: BlindImageVariantRef,
  ): string {
    if (ref.bucket === "private" && this.visibility === "public") {
      throw new Error("Private media is not allowed for public visibility");
    }
    if (ref.bucket === "public") {
      return publicObjectUrl(ref.key);
    }
    const runInfo = this.runs.get(candidate.run_dir);
    if (!runInfo) {
      throw new Error("Missing run media context");
    }
    const grant = this.getGrant(runInfo);
    const proof =
      !this.nsfwEnabled && candidate.category === "advance"
        ? this.getAdvanceProof(candidate, runInfo)
        : null;
    return privateObjectProxyUrl(ref.key, grant, { proof });
  }
}

function buildRevealedSampleImage(
  candidate: BlindRawCellCandidate,
  visibility: BlindViewerVisibility,
  urlBuilder: BlindMediaUrlBuilder,
): BlindRevealedSampleImage | null {
  const selected = selectVisibleImageVariants(candidate, visibility);
  if (!selected) return null;
  return {
    stable_id: {
      run_dir: candidate.run_dir,
      y_index: candidate.y_index,
      x_index: candidate.x_index,
      batch_index: candidate.batch_index,
      cache_key: selected.display.cache_key,
    },
    display_url: urlBuilder.buildUrl(candidate, selected.display),
    thumb_url: selected.thumb
      ? urlBuilder.buildUrl(candidate, selected.thumb)
      : null,
    width: candidate.width,
    height: candidate.height,
    blurhash: candidate.blurhash,
    is_private: selected.isPrivate,
  };
}

export async function getBlindCatalog(
  request: Request,
): Promise<BlindCatalogResponse> {
  const supabase = await createSupabaseAuthClient();
  const excludeNsfwInSession = parseExcludeNsfwQueryParam(request.url);
  const viewer = await resolveViewerContext(
    supabase,
    request,
    excludeNsfwInSession,
  );
  const data = await loadBlindSourceData(
    supabase,
    viewer.viewerVariant,
    null,
  );

  const models = listDrawableCatalogModels(data.pool, data.runs);

  return {
    viewer_variant: viewer.viewerVariant,
    is_authenticated: viewer.isAuthenticated,
    global_show_nsfw: viewer.globalShowNsfw,
    nsfw_enabled: viewer.nsfwEnabled,
    models,
    can_start: hasDrawableBlindGroup(data.pool, { mode: "free" }),
  };
}

function buildAnonymousCandidateCard(
  candidate: BlindRawCellCandidate,
  slotIndex: number,
  slotId: string,
  subjectKey: string,
  viewerVariant: BlindViewerVisibility,
  urlBuilder: BlindMediaUrlBuilder,
): BlindCandidateCard {
  const selected = selectVisibleImageVariants(candidate, viewerVariant);
  if (!selected) {
    throw new Error("Selected candidate is not visible");
  }
  const card: BlindCandidateCard = {
    slot_index: slotIndex,
    slot_id: slotId,
    subject_key: subjectKey,
    combo_id: makeComboId(candidate.run_dir, candidate.style_key),
    stable_id: {
      run_dir: candidate.run_dir,
      y_index: candidate.y_index,
      x_index: candidate.x_index,
      batch_index: candidate.batch_index,
      cache_key: selected.display.cache_key,
    },
    image: {
      display_url: urlBuilder.buildUrl(candidate, selected.display),
      thumb_url: selected.thumb
        ? urlBuilder.buildUrl(candidate, selected.thumb)
        : null,
      width: candidate.width,
      height: candidate.height,
      blurhash: candidate.blurhash,
      is_private: selected.isPrivate,
    },
  };
  if (!isBlindCandidateCard(card)) {
    throw new Error("Invalid anonymous blind candidate");
  }
  return card;
}

export async function drawBlindTestGroup(
  request: Request,
  body: BlindDrawRequest,
): Promise<BlindDrawResponse> {
  const mode = body.mode ?? "free";
  let targetRunDir: string | null = null;
  if (mode === "model") {
    const rawTarget = body.target_run_dir;
    if (
      typeof rawTarget !== "string" ||
      rawTarget.length === 0 ||
      !isValidRunDir(rawTarget)
    ) {
      throw new BlindTestInvalidTargetModelError();
    }
    targetRunDir = rawTarget;
  }

  const supabase = await createSupabaseAuthClient();
  const viewer = await resolveViewerContext(
    supabase,
    request,
    body.exclude_nsfw_in_session === true,
  );
  const data = await loadBlindSourceData(
    supabase,
    viewer.viewerVariant,
    mode === "model" && targetRunDir ? [targetRunDir] : null,
  );
  if (mode === "model" && targetRunDir && !data.runs.has(targetRunDir)) {
    throw new BlindTestInvalidTargetModelError();
  }

  const selection = drawNextBlindGroup(data.pool, {
    mode,
    targetRunDir,
    shownImageKeys: body.shown_image_keys ?? [],
    shownStyleKeys: body.shown_style_keys ?? [],
    shownSubjectKeys: body.shown_subject_keys ?? [],
    lastSubjectKey: body.last_subject_key ?? null,
    modelAppearances: body.model_appearances ?? {},
    groupIndex: body.group_index ?? 0,
    comboHistory: body.combo_history,
  });

  if (selection.exhausted) {
    return { exhausted: true, viewer_variant: viewer.viewerVariant };
  }

  const urlBuilder = new BlindMediaUrlBuilder(
    viewer.viewerVariant,
    viewer.nsfwEnabled,
    data.runs,
  );
  const cards: BlindCandidateCard[] = [];
  for (const item of selection.group.candidates) {
    cards.push(
      buildAnonymousCandidateCard(
        item.candidate,
        item.slot_index,
        item.slot_id,
        selection.group.subject_key,
        viewer.viewerVariant,
        urlBuilder,
      ),
    );
  }

  return {
    exhausted: false,
    viewer_variant: viewer.viewerVariant,
    group: {
      group_index: selection.group.group_index,
      subject_key: selection.group.subject_key,
      candidates: cards,
    },
  };
}

export async function replaceBlindTestSlot(
  request: Request,
  body: BlindDrawRequest,
): Promise<BlindReplaceSlotResponse> {
  const slotRequest = body.replace_slot;
  if (!slotRequest) {
    throw new Error("Missing replace_slot request");
  }
  const supabase = await createSupabaseAuthClient();
  const viewer = await resolveViewerContext(
    supabase,
    request,
    body.exclude_nsfw_in_session === true,
  );
  const data = await loadBlindSourceData(
    supabase,
    viewer.viewerVariant,
    null,
  );

  const replacement = replaceBlindSlot(
    data.pool,
    {
      mode: body.mode ?? "free",
      targetRunDir: body.target_run_dir ?? null,
      shownImageKeys: body.shown_image_keys ?? [],
      shownStyleKeys: body.shown_style_keys ?? [],
      shownSubjectKeys: body.shown_subject_keys ?? [],
      lastSubjectKey: body.last_subject_key ?? null,
      modelAppearances: body.model_appearances ?? {},
      groupIndex: slotRequest.group_index,
      comboHistory: body.combo_history,
    },
    {
      groupIndex: slotRequest.group_index,
      slotIndex: slotRequest.slot_index,
      subjectKey: slotRequest.subject_key,
      keepStyleKeys: slotRequest.keep_style_keys,
      excludedImageKeys: slotRequest.excluded_image_keys,
    },
  );

  if (!replacement.replaced) {
    return {
      replaced: false,
      exhausted: true,
      viewer_variant: viewer.viewerVariant,
    };
  }

  const urlBuilder = new BlindMediaUrlBuilder(
    viewer.viewerVariant,
    viewer.nsfwEnabled,
    data.runs,
  );
  const card = buildAnonymousCandidateCard(
    replacement.candidate.candidate,
    replacement.candidate.slot_index,
    replacement.candidate.slot_id,
    slotRequest.subject_key,
    viewer.viewerVariant,
    urlBuilder,
  );
  return {
    replaced: true,
    viewer_variant: viewer.viewerVariant,
    candidate: card,
  };
}

function buildSubjectLabelMap(
  data: BlindSourceData,
): Map<string, BlindSubjectLabel> {
  const labels = new Map<string, BlindSubjectLabel>();
  for (const runInfo of data.runs.values()) {
    for (let xIndex = 0; xIndex < runInfo.xColumns.length; xIndex += 1) {
      const { subjectKey, subjectLabel } = normalizeSubjectKey(
        parseXColumn(runInfo.xColumns[xIndex]),
        xIndex,
      );
      if (subjectLabel && !labels.has(subjectKey)) {
        labels.set(subjectKey, subjectLabel);
      }
    }
  }
  for (const candidate of data.pool) {
    if (candidate.subject_label && !labels.has(candidate.subject_key)) {
      labels.set(candidate.subject_key, candidate.subject_label);
    }
  }
  return labels;
}

async function loadRunYPromptPartsByRun(
  runs: Map<string, BlindRunInfo>,
  runDirs: readonly string[],
): Promise<Map<string, Map<number, BlindYPromptParts>>> {
  const result = new Map<string, Map<number, BlindYPromptParts>>();
  try {
    const { env } = getCloudflareContext();
    const bucket = env.R2_PUBLIC_BUCKET;
    const entries = await Promise.all(
      runDirs.map(async (runDir) => {
        const key = runs.get(runDir)?.bootstrapSfwR2Key;
        if (!key || !key.startsWith("runs/")) return null;
        try {
          const object = await bucket.get(key);
          if (!object) return null;
          const parsed: unknown = JSON.parse(await object.text());
          return [runDir, extractYPromptPartsFromBootstrap(parsed)] as const;
        } catch {
          return null;
        }
      }),
    );
    for (const entry of entries) {
      if (entry) {
        result.set(entry[0], entry[1]);
      }
    }
  } catch {
    return result;
  }
  return result;
}

export async function resolveBlindTestImages(
  request: Request,
  body: BlindResolveRequest,
): Promise<BlindResolveResponse> {
  const supabase = await createSupabaseAuthClient();
  const viewer = await resolveViewerContext(
    supabase,
    request,
    body.exclude_nsfw_in_session === true,
  );
  if (body.images.length === 0) {
    return { viewer_variant: viewer.viewerVariant, items: [] };
  }

  const scopeRunDirs = [
    ...new Set(body.images.map((item) => item.run_dir)),
  ];
  const data = await loadBlindSourceData(
    supabase,
    viewer.viewerVariant,
    scopeRunDirs,
  );
  const urlBuilder = new BlindMediaUrlBuilder(
    viewer.viewerVariant,
    viewer.nsfwEnabled,
    data.runs,
  );
  const candidatesByCell = new Map<string, BlindRawCellCandidate>();
  for (const candidate of data.pool) {
    candidatesByCell.set(cellLookupKey(candidate), candidate);
  }

  const items: BlindResolvedImageItem[] = [];
  for (const stableId of body.images) {
    const candidate = candidatesByCell.get(cellLookupKey(stableId));
    const runInfo = candidate ? data.runs.get(candidate.run_dir) : undefined;
    const selected =
      candidate && runInfo
        ? selectVisibleImageVariants(candidate, viewer.viewerVariant)
        : null;
    const item = resolveBlindResolvedImageItem(
      stableId,
      {
        candidate,
        hasRunInfo: Boolean(runInfo),
        selected,
      },
      (resolvedCandidate, ref) =>
        urlBuilder.buildUrl(resolvedCandidate, ref),
    );
    if (!isBlindResolvedImageItem(item)) {
      throw new Error("Invalid resolved blind image item");
    }
    items.push(item);
  }

  return { viewer_variant: viewer.viewerVariant, items };
}

export async function revealBlindTestCombos(
  request: Request,
  body: BlindRevealRequest,
): Promise<BlindRevealResponse> {
  const supabase = await createSupabaseAuthClient();
  const viewer = await resolveViewerContext(
    supabase,
    request,
    body.exclude_nsfw_in_session === true,
  );
  if (body.combos.length === 0) {
    return { viewer_variant: viewer.viewerVariant, results: [] };
  }

  const scopeRunDirs = [
    ...new Set(body.combos.map((combo) => combo.run_dir)),
  ];
  const data = await loadBlindSourceData(
    supabase,
    viewer.viewerVariant,
    scopeRunDirs,
  );

  const urlBuilder = new BlindMediaUrlBuilder(
    viewer.viewerVariant,
    viewer.nsfwEnabled,
    data.runs,
  );
  const subjectLabelMap = buildSubjectLabelMap(data);
  const candidatesByCell = new Map<string, BlindRawCellCandidate>();
  const candidatesByRunY = new Map<string, BlindRawCellCandidate[]>();
  for (const candidate of data.pool) {
    candidatesByCell.set(cellLookupKey(candidate), candidate);
    const key = styleLookupKey(candidate.run_dir, candidate.y_index);
    const list = candidatesByRunY.get(key);
    if (list) {
      list.push(candidate);
    } else {
      candidatesByRunY.set(key, [candidate]);
    }
  }
  for (const list of candidatesByRunY.values()) {
    list.sort(
      (a, b) =>
        a.x_index - b.x_index || a.batch_index - b.batch_index,
    );
  }

  const yPromptPartsByRun = await loadRunYPromptPartsByRun(
    data.runs,
    scopeRunDirs,
  );

  const results: BlindRevealedCombo[] = [];
  for (const combo of body.combos) {
    const runInfo = data.runs.get(combo.run_dir);
    const styleItem = data.styleItemsByRunY.get(
      styleLookupKey(combo.run_dir, combo.y_index),
    );
    const artistLabel =
      styleItem && styleItem.styleKey === combo.style_key
        ? styleItem.label
        : "";
    const comboPool =
      candidatesByRunY.get(
        styleLookupKey(combo.run_dir, combo.y_index),
      ) ?? [];
    const images = assembleRevealedComboImages({
      combo,
      comboPool,
      candidatesByCell,
      hasRunInfo: runInfo !== undefined,
      visibility: viewer.viewerVariant,
      buildImage: (candidate) =>
        buildRevealedSampleImage(
          candidate,
          viewer.viewerVariant,
          urlBuilder,
        ),
    });
    const yPromptParts =
      yPromptPartsByRun.get(combo.run_dir)?.get(combo.y_index) ?? null;

    results.push({
      combo_id: combo.combo_id,
      run_dir: combo.run_dir,
      model_name: runInfo?.name ?? "",
      style_key: combo.style_key,
      y_index: combo.y_index,
      artist_label: artistLabel,
      y_prompt_parts: yPromptParts,
      selected_subject_count: combo.selected_subject_count,
      selected_subject_labels: combo.selected_subject_keys.map(
        (subjectKey) =>
          subjectLabelMap.get(subjectKey) ?? { zh: null, en: null },
      ),
      selected_count: combo.selected_count,
      shown_count: combo.shown_count,
      selection_rate: combo.selection_rate,
      picked_images: images.picked_images,
      sample_images: images.sample_images,
      extra_sample_images: images.extra_sample_images,
    });
  }

  return { viewer_variant: viewer.viewerVariant, results };
}
