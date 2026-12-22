import {
  serializeStableImageId,
  type BlindRankedCombo,
  type BlindRawCellCandidate,
  type BlindRevealedSampleImage,
  type BlindViewerVisibility,
  type BlindYPromptParts,
  type StableImageId,
} from "./types";
import { selectVisibleImageVariants } from "./visibility";

export const BLIND_RESULT_PRIMARY_IMAGE_LIMIT = 3;

export interface AssembleRevealedComboImagesInput {
  combo: Pick<
    BlindRankedCombo,
    "run_dir" | "style_key" | "y_index" | "picked_images"
  >;
  comboPool: readonly BlindRawCellCandidate[];
  candidatesByCell: ReadonlyMap<string, BlindRawCellCandidate>;
  hasRunInfo: boolean;
  visibility: BlindViewerVisibility;
  buildImage: (
    candidate: BlindRawCellCandidate,
  ) => BlindRevealedSampleImage | null;
}

export interface BlindRevealedComboImages {
  picked_images: BlindRevealedSampleImage[];
  sample_images: BlindRevealedSampleImage[];
  extra_sample_images: BlindRevealedSampleImage[];
}

export function cellKeyOf(stable: {
  run_dir: string;
  y_index: number;
  x_index: number;
  batch_index: number;
}): string {
  return `${stable.run_dir}:${stable.y_index}:${stable.x_index}:${stable.batch_index}`;
}

function unavailableSampleImage(
  stableId: StableImageId,
): BlindRevealedSampleImage {
  return {
    stable_id: { ...stableId },
    display_url: null,
    thumb_url: null,
    width: null,
    height: null,
    blurhash: null,
    is_private: false,
    unavailable: true,
    unavailable_reason: "permission_or_not_found",
  };
}

export function assembleRevealedComboImages(
  input: AssembleRevealedComboImagesInput,
): BlindRevealedComboImages {
  const {
    combo,
    comboPool,
    candidatesByCell,
    hasRunInfo,
    visibility,
    buildImage,
  } = input;
  const pickedImages: BlindRevealedSampleImage[] = [];
  const sampleImages: BlindRevealedSampleImage[] = [];
  const extraSampleImages: BlindRevealedSampleImage[] = [];
  const occupiedCellKeys = new Set<string>();
  const occupiedStableKeys = new Set<string>();

  for (const pickedStableId of combo.picked_images) {
    const pickedCellKey = cellKeyOf(pickedStableId);
    occupiedCellKeys.add(pickedCellKey);
    occupiedStableKeys.add(serializeStableImageId(pickedStableId));

    const candidate = candidatesByCell.get(pickedCellKey);
    const selected =
      candidate && hasRunInfo
        ? selectVisibleImageVariants(candidate, visibility)
        : null;
    if (
      !hasRunInfo ||
      !candidate ||
      !selected ||
      pickedStableId.run_dir !== combo.run_dir ||
      pickedStableId.y_index !== combo.y_index ||
      candidate.run_dir !== combo.run_dir ||
      candidate.y_index !== combo.y_index ||
      candidate.style_key !== combo.style_key ||
      selected.display.cache_key !== pickedStableId.cache_key
    ) {
      pickedImages.push(unavailableSampleImage(pickedStableId));
      continue;
    }
    const sample = buildImage(candidate);
    if (!sample) {
      pickedImages.push(unavailableSampleImage(pickedStableId));
      continue;
    }
    occupiedStableKeys.add(serializeStableImageId(sample.stable_id));
    pickedImages.push(sample);
  }

  const sortedPool = [...comboPool].sort(
    (a, b) => a.x_index - b.x_index || a.batch_index - b.batch_index,
  );
  for (const candidate of sortedPool) {
    if (
      candidate.run_dir !== combo.run_dir ||
      candidate.y_index !== combo.y_index ||
      candidate.style_key !== combo.style_key
    ) {
      continue;
    }
    const candidateCellKey = cellKeyOf(candidate);
    if (occupiedCellKeys.has(candidateCellKey)) continue;
    if (!selectVisibleImageVariants(candidate, visibility)) continue;
    const sample = buildImage(candidate);
    if (!sample) continue;
    const stableKey = serializeStableImageId(sample.stable_id);
    if (occupiedStableKeys.has(stableKey)) continue;
    occupiedCellKeys.add(candidateCellKey);
    occupiedStableKeys.add(stableKey);
    if (
      pickedImages.length + sampleImages.length <
      BLIND_RESULT_PRIMARY_IMAGE_LIMIT
    ) {
      sampleImages.push(sample);
    } else {
      extraSampleImages.push(sample);
    }
  }

  return {
    picked_images: pickedImages,
    sample_images: sampleImages,
    extra_sample_images: extraSampleImages,
  };
}

export interface BlindRevealedDisplayImage {
  kind: "picked" | "sample";
  image: BlindRevealedSampleImage;
}

export interface SplitRevealedComboImagesResult {
  primaryImages: BlindRevealedDisplayImage[];
  extraImages: BlindRevealedDisplayImage[];
}

export function splitRevealedComboImages(
  combo: {
    picked_images: readonly BlindRevealedSampleImage[];
    sample_images: readonly BlindRevealedSampleImage[];
    extra_sample_images?: readonly BlindRevealedSampleImage[];
  },
  maxPrimary: number = BLIND_RESULT_PRIMARY_IMAGE_LIMIT,
): SplitRevealedComboImagesResult {
  const limit = Number.isFinite(maxPrimary)
    ? Math.max(0, Math.floor(maxPrimary))
    : 0;
  const seen = new Set<string>();
  const combined: BlindRevealedDisplayImage[] = [];
  const pushUnique = (
    kind: BlindRevealedDisplayImage["kind"],
    images: readonly BlindRevealedSampleImage[],
  ) => {
    for (const image of images) {
      const key = serializeStableImageId(image.stable_id);
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push({ kind, image });
    }
  };
  pushUnique("picked", combo.picked_images);
  pushUnique("sample", combo.sample_images);
  pushUnique("sample", combo.extra_sample_images ?? []);
  return {
    primaryImages: combined.slice(0, limit),
    extraImages: combined.slice(limit),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function extractYPromptPartsFromBootstrap(
  payload: unknown,
): Map<number, BlindYPromptParts> {
  const result = new Map<number, BlindYPromptParts>();
  if (!isRecord(payload)) return result;
  const rawParts = payload.yPromptParts ?? payload.y_prompt_parts;
  if (!Array.isArray(rawParts)) return result;

  for (const raw of rawParts) {
    if (!isRecord(raw)) continue;
    const yIndexRaw = raw.yIndex ?? raw.y_index;
    if (
      typeof yIndexRaw !== "number" ||
      !Number.isInteger(yIndexRaw) ||
      yIndexRaw < 0
    ) {
      continue;
    }
    const artist = nonEmptyString(raw.artist);
    const commonPrompt = nonEmptyString(raw.commonPrompt ?? raw.common_prompt);
    if (artist === null && commonPrompt === null) continue;
    result.set(yIndexRaw, {
      artist,
      common_prompt: commonPrompt,
    });
  }
  return result;
}
