import type {
  CachedRow,
  ImageVariantSource,
  PromptParts,
  RowCell,
  RowItem,
  RowMeta,
  RowPayload,
  RunGridXColumn,
  SavedScrollAnchor,
  VariantSources,
} from "./virtual-grid-types";
import {
  getListIndexesForVirtualRow,
  getVirtualRowCount,
  getVirtualRowIndexForListIndex,
  isGalleryViewMode,
} from "./mobile-gallery-layout";

const SCROLL_ANCHOR_STORAGE_VERSION = 1 as const;
const SCROLL_ANCHOR_STORAGE_PREFIX = "sd-style-lab:model-grid-anchor:";
const MAX_ROW_OFFSET_RATIO = 0.999999;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function getNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizePromptPart(
  value: string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function resolvePromptSummary({
  artist,
  commonPrompt,
  legacyLabel,
  labels,
}: {
  artist: string | null;
  commonPrompt: string | null;
  legacyLabel: string;
  labels: {
    copyArtist: string;
    copyCommonPrompt: string;
    copyPrompt: string;
  };
}): {
  summary: string;
  hasSummary: boolean;
  copyAction: {
    value: string;
    kind: "artist" | "common" | null;
    label: string;
  } | null;
} {
  const summary = artist ?? commonPrompt ?? legacyLabel;
  const trimmedSummary = summary.trim();
  const hasSummary = trimmedSummary.length > 0 && trimmedSummary !== "-";
  const copyAction = artist
    ? { value: artist, kind: "artist" as const, label: labels.copyArtist }
    : commonPrompt
      ? {
          value: commonPrompt,
          kind: "common" as const,
          label: labels.copyCommonPrompt,
        }
      : hasSummary
        ? { value: legacyLabel, kind: null, label: labels.copyPrompt }
        : null;
  return { summary, hasSummary, copyAction };
}

export function normalizePromptParts(
  promptParts: PromptParts | null | undefined,
): PromptParts | null {
  if (!promptParts) return null;
  const artist = normalizePromptPart(promptParts.artist);
  const commonPrompt = normalizePromptPart(promptParts.commonPrompt);
  if (!artist && !commonPrompt) return null;
  return { artist, commonPrompt };
}

function getFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function clampRowOffsetRatio(value: unknown): number {
  const ratio = getFiniteNumber(value);
  if (ratio === null) return 0;
  return clampNumber(ratio, 0, MAX_ROW_OFFSET_RATIO);
}

export function normalizeScrollLeft(value: unknown): number | null {
  const scrollLeft = getFiniteNumber(value);
  if (scrollLeft === null || scrollLeft < 0) return null;
  return scrollLeft;
}

export function parseLineNumberFromHash(
  rawHash: string,
  maxLineNumber: number,
): number | null {
  if (typeof rawHash !== "string" || maxLineNumber < 1) {
    return null;
  }

  const rawValue = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  if (rawValue.length === 0) {
    return null;
  }

  try {
    const decodedValue = decodeURIComponent(rawValue).trim();
    if (!/^\d+$/.test(decodedValue)) {
      return null;
    }

    const lineNumber = Number(decodedValue);
    if (
      !Number.isSafeInteger(lineNumber) ||
      lineNumber < 1 ||
      lineNumber > maxLineNumber
    ) {
      return null;
    }

    return lineNumber;
  } catch {
    return null;
  }
}

function getScrollAnchorStorageKey(runDir: string): string {
  return `${SCROLL_ANCHOR_STORAGE_PREFIX}${runDir}`;
}

function parseSavedScrollAnchor(raw: string | null): SavedScrollAnchor | null {
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const version = getFiniteNumber(parsed.version);
    const yIndex = getFiniteNumber(parsed.yIndex);
    const rowOffsetRatio = getFiniteNumber(parsed.rowOffsetRatio);
    if (
      version !== SCROLL_ANCHOR_STORAGE_VERSION ||
      yIndex === null ||
      yIndex < 0 ||
      rowOffsetRatio === null
    ) {
      return null;
    }

    return {
      version: SCROLL_ANCHOR_STORAGE_VERSION,
      yIndex,
      rowOffsetRatio: clampRowOffsetRatio(rowOffsetRatio),
    };
  } catch {
    return null;
  }
}

export function loadSavedScrollAnchor(
  runDir: string,
): SavedScrollAnchor | null {
  if (typeof window === "undefined" || runDir.trim().length === 0) {
    return null;
  }

  try {
    return parseSavedScrollAnchor(
      window.localStorage.getItem(getScrollAnchorStorageKey(runDir)),
    );
  } catch {
    return null;
  }
}

export function saveScrollAnchor(
  runDir: string,
  anchor: SavedScrollAnchor,
): void {
  if (typeof window === "undefined" || runDir.trim().length === 0) {
    return;
  }

  try {
    window.localStorage.setItem(
      getScrollAnchorStorageKey(runDir),
      JSON.stringify(anchor),
    );
  } catch {
    // Ignore storage failures (private mode / quota / disabled storage).
  }
}

export function buildScrollAnchor(
  scrollOffset: number,
  yIndexes: number[],
  rowHeight: number,
  viewMode: string = "matrix",
): SavedScrollAnchor | null {
  if (
    !Number.isFinite(scrollOffset) ||
    !Number.isFinite(rowHeight) ||
    rowHeight <= 0 ||
    yIndexes.length === 0
  ) {
    return null;
  }

  const virtualRowCount = getVirtualRowCount(yIndexes.length, viewMode);
  if (virtualRowCount <= 0) return null;

  const virtualRowIndex = clampNumber(
    Math.floor(scrollOffset / rowHeight),
    0,
    virtualRowCount - 1,
  );
  const listIndexes = getListIndexesForVirtualRow(
    virtualRowIndex,
    yIndexes.length,
    viewMode,
  );
  const listIndex = listIndexes[0];
  if (listIndex === undefined) return null;
  const yIndex = yIndexes[listIndex];
  if (typeof yIndex !== "number" || !Number.isFinite(yIndex) || yIndex < 0) {
    return null;
  }

  const rowOffsetRatio = clampRowOffsetRatio(
    (scrollOffset - virtualRowIndex * rowHeight) / rowHeight,
  );

  return {
    version: SCROLL_ANCHOR_STORAGE_VERSION,
    yIndex,
    rowOffsetRatio,
  };
}

export function resolveScrollOffsetFromAnchor(
  anchor: SavedScrollAnchor,
  yIndexes: number[],
  rowHeight: number,
  viewMode: string = "matrix",
): number | null {
  if (!Number.isFinite(rowHeight) || rowHeight <= 0 || yIndexes.length === 0) {
    return null;
  }

  let listIndex = yIndexes.indexOf(anchor.yIndex);
  if (listIndex < 0) {
    const nextIndex = yIndexes.findIndex((value) => value > anchor.yIndex);
    listIndex =
      nextIndex === -1 ? yIndexes.length - 1 : Math.max(0, nextIndex - 1);
  }

  const virtualRowIndex = isGalleryViewMode(viewMode)
    ? getVirtualRowIndexForListIndex(listIndex, viewMode)
    : listIndex;
  return virtualRowIndex * rowHeight + anchor.rowOffsetRatio * rowHeight;
}

function getSeedString(value: unknown): string | null {
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value)
  ) {
    return String(value);
  }
  return getNonEmptyString(value);
}

export function getXLabel(column: RunGridXColumn | null | undefined): string {
  const raw = column?.description;
  const zh =
    raw && typeof raw.zh === "string" ? getNonEmptyString(raw.zh) : null;
  return zh ?? "";
}

export function getLocalizedXLabel(
  column: RunGridXColumn | null | undefined,
  locale: string,
): string {
  const raw = column?.description;
  const preferEnglish = locale.toLowerCase().startsWith("en");
  const primary = preferEnglish ? raw?.en : raw?.zh;
  const secondary = preferEnglish ? raw?.zh : raw?.en;
  const primaryLabel =
    typeof primary === "string" ? getNonEmptyString(primary) : null;
  if (primaryLabel) return primaryLabel;
  const secondaryLabel =
    typeof secondary === "string" ? getNonEmptyString(secondary) : null;
  if (secondaryLabel) return secondaryLabel;
  return getNonEmptyString(column?.type) ?? "";
}

export function pickBestVariants(
  primary: VariantSources | null,
  fallback: VariantSources | null,
): VariantSources | null {
  const candidate = primary ?? fallback;
  if (!candidate) return null;
  const hasWebp = isImageVariantSource(candidate.webp);
  const hasAvif = isImageVariantSource(candidate.avif);
  if (!hasWebp && !hasAvif) return null;
  return {
    webp: hasWebp ? candidate.webp : undefined,
    avif: hasAvif ? candidate.avif : undefined,
  };
}

export function getPreferredVariantCacheKey(
  variants: VariantSources | null | undefined,
): string | null {
  if (isImageVariantSource(variants?.webp)) {
    return variants.webp.cache_key;
  }
  if (isImageVariantSource(variants?.avif)) {
    return variants.avif.cache_key;
  }
  return null;
}

export function getPreferredVariantSource(
  variants: VariantSources | null | undefined,
): ImageVariantSource | null {
  if (isImageVariantSource(variants?.webp)) {
    return variants.webp;
  }
  if (isImageVariantSource(variants?.avif)) {
    return variants.avif;
  }
  return null;
}

export function getPreferredAspectRatioFromCache(
  rows: Iterable<CachedRow>,
): number {
  for (const row of rows) {
    if (row.status !== "ready") continue;
    for (const cell of row.cellsByX.values()) {
      for (const item of cell.items) {
        const width = item.width;
        const height = item.height;
        if (
          typeof width === "number" &&
          typeof height === "number" &&
          Number.isFinite(width) &&
          Number.isFinite(height) &&
          width > 0 &&
          height > 0
        ) {
          return height / width;
        }
      }
    }
  }
  return 1;
}

function isImageVariantSource(value: unknown): value is ImageVariantSource {
  return (
    isRecord(value) &&
    (value.bucket === "public" || value.bucket === "private") &&
    getNonEmptyString(value.cache_key) !== null &&
    getNonEmptyString(value.key) !== null
  );
}

function parseImageVariantSource(value: unknown): ImageVariantSource | null {
  if (!isRecord(value)) return null;
  const bucket = value.bucket;
  const cacheKey = getNonEmptyString(value.cache_key);
  const key = getNonEmptyString(value.key);
  if (
    (bucket !== "public" && bucket !== "private") ||
    cacheKey === null ||
    key === null
  ) {
    return null;
  }
  return {
    bucket,
    cache_key: cacheKey,
    key,
  };
}

function parseVariantSources(value: unknown): VariantSources | null {
  if (!isRecord(value)) return null;
  const webp = parseImageVariantSource(value.webp);
  const avif = parseImageVariantSource(value.avif);
  if (!webp && !avif) return null;
  return {
    webp: webp ?? undefined,
    avif: avif ?? undefined,
  };
}

function parseRowMeta(value: unknown): RowMeta {
  if (!isRecord(value)) {
    return {
      seed: null,
      prompt_id: null,
      prompt_hash: null,
      positive_prompt: null,
      y_value: null,
    };
  }

  return {
    seed: getSeedString(value.seed),
    prompt_id: getFiniteNumber(value.prompt_id),
    prompt_hash: getNonEmptyString(value.prompt_hash),
    positive_prompt: getNonEmptyString(value.positive_prompt),
    y_value: getNonEmptyString(value.y_value),
  };
}

export function normalizeRowPayload(
  raw: unknown,
  requestedYIndex: number,
): RowPayload | null {
  if (!isRecord(raw)) return null;

  const rawCells = raw.cells;
  const cells: RowCell[] = Array.isArray(rawCells)
    ? rawCells
        .map((cell) => {
          if (!isRecord(cell)) return null;
          const xIndex = getFiniteNumber(cell.x_index);
          const yIndex = getFiniteNumber(cell.y_index);
          if (xIndex === null || yIndex === null) return null;
          const itemsRaw = cell.items;
          const items: RowItem[] = Array.isArray(itemsRaw)
            ? itemsRaw
                .map((item) => {
                  if (!isRecord(item)) return null;
                  const batchIndex = getFiniteNumber(item.batch_index);
                  if (batchIndex === null) return null;
                  const meta = parseRowMeta(item.meta);
                  const thumb = parseVariantSources(item.thumb);
                  const display = parseVariantSources(item.display);
                  if (!thumb && !display) return null;
                  return {
                    batch_index: batchIndex,
                    category: getNonEmptyString(item.category),
                    width: getFiniteNumber(item.width),
                    height: getFiniteNumber(item.height),
                    blurhash: getNonEmptyString(item.blurhash),
                    meta,
                    thumb,
                    display,
                    private_key_proof: getNonEmptyString(
                      item.private_key_proof,
                    ),
                  };
                })
                .filter((value): value is RowItem => value !== null)
            : [];

          items.sort((a, b) => a.batch_index - b.batch_index);
          return { x_index: xIndex, y_index: yIndex, items };
        })
        .filter((value): value is RowCell => value !== null)
    : [];

  const yIndexValue = getFiniteNumber(raw.y_index) ?? requestedYIndex;
  const runDir = getNonEmptyString(raw.run_dir) ?? "";

  return {
    run_dir: runDir,
    y_index: yIndexValue,
    cells,
  };
}

export function formatValue(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === ""
    ? "-"
    : String(value);
}

export function parseDialogImagePayload(raw: unknown): VariantSources | null {
  if (!isRecord(raw) || !("image" in raw)) {
    return null;
  }

  return parseVariantSources(raw.image);
}

export function parseSceneIndexFromSearch(
  rawSearch: string,
  xColumns: ReadonlyArray<RunGridXColumn>,
): number | null {
  if (xColumns.length === 0) return null;

  const params = new URLSearchParams(rawSearch);
  const scene = params.get("scene");
  const x = params.get("x");
  const rawValue = (scene ?? "").trim() || (x ?? "").trim();
  if (rawValue.length === 0) return null;

  if (/^\d+$/.test(rawValue)) {
    const index = Number(rawValue);
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= xColumns.length
    ) {
      return null;
    }
    return index;
  }

  const colonIndex = rawValue.indexOf(":");
  if (colonIndex > 0) {
    const indexPart = rawValue.slice(0, colonIndex).trim();
    const typePart = rawValue.slice(colonIndex + 1).trim();
    if (/^\d+$/.test(indexPart) && typePart.length > 0) {
      const index = Number(indexPart);
      if (
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index >= xColumns.length
      ) {
        return null;
      }
      const columnType = getNonEmptyString(xColumns[index]?.type);
      if (
        columnType !== null &&
        columnType.toLowerCase() === typePart.toLowerCase()
      ) {
        return index;
      }
      return null;
    }
  }

  const normalizedValue = rawValue.toLowerCase();
  const typeMatches: number[] = [];
  for (let i = 0; i < xColumns.length; i += 1) {
    const columnType = getNonEmptyString(xColumns[i]?.type);
    if (columnType !== null && columnType.toLowerCase() === normalizedValue) {
      typeMatches.push(i);
    }
  }
  if (typeMatches.length === 1) {
    return typeMatches[0];
  }

  for (let i = 0; i < xColumns.length; i += 1) {
    const description = xColumns[i]?.description;
    if (!description) continue;
    for (const candidate of [description.zh, description.en]) {
      if (typeof candidate !== "string") continue;
      if (candidate.trim().toLowerCase() === normalizedValue) {
        return i;
      }
    }
  }

  return null;
}

export function buildModelDetailUrl(
  currentPathname: string,
  currentSearch: string,
  currentHash: string,
  updates: {
    lineNumber?: number | null;
    sceneIndex?: number | null;
  },
): string {
  let searchPart = currentSearch;

  if (
    typeof updates.sceneIndex === "number" &&
    Number.isSafeInteger(updates.sceneIndex) &&
    updates.sceneIndex >= 0
  ) {
    const params = new URLSearchParams(currentSearch);
    params.set("scene", String(updates.sceneIndex));
    params.delete("x");
    const query = params.toString();
    searchPart = query.length > 0 ? `?${query}` : "";
  }

  let hashPart = currentHash;
  if (
    typeof updates.lineNumber === "number" &&
    Number.isSafeInteger(updates.lineNumber) &&
    updates.lineNumber >= 1
  ) {
    hashPart = `#${encodeURIComponent(String(updates.lineNumber))}`;
  }

  return `${currentPathname}${searchPart}${hashPart}`;
}

export function resolveListIndexFromLineNumber(
  lineNumber: number,
  rowCount: number,
): number | null {
  if (
    !Number.isSafeInteger(lineNumber) ||
    lineNumber < 1 ||
    lineNumber > rowCount
  ) {
    return null;
  }
  return lineNumber - 1;
}

export function resolveLineNumberFromYIndex(
  yIndex: number,
  yIndexes: readonly number[],
): number | null {
  const listIndex = yIndexes.indexOf(yIndex);
  return listIndex < 0 ? null : listIndex + 1;
}
