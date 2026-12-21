import { LABEL_MAX_LENGTH, type StyleKey } from "../style-favorites";

export type BlindResultCompareActionKind = "compare" | "favorite_and_compare";

export type BlindResultProtectedAction = "favorite" | "favorite_and_compare";

export interface BlindFavoriteLabelSource {
  style_key: string;
  label?: string | null;
  artist_label?: string | null;
  y_prompt_parts?: { artist?: string | null } | null;
}

export function buildBlindResultComparisonHref(styleKey: string): string {
  return `/favorites/${encodeURIComponent(styleKey)}`;
}

export function buildBlindResultModelRowHref(
  runDir: string,
  yIndex: number,
): string {
  const normalizedYIndex = Math.max(
    0,
    Math.trunc(Number.isFinite(yIndex) ? yIndex : 0),
  );
  return `/models/${encodeURIComponent(runDir)}#${normalizedYIndex + 1}`;
}

function normalizeFavoriteLabelCandidate(
  value: string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const bounded =
    trimmed.length > LABEL_MAX_LENGTH
      ? trimmed.slice(0, LABEL_MAX_LENGTH).trim()
      : trimmed;
  return bounded.length > 0 ? bounded : null;
}

export function resolveStyleFavoriteLabel(
  combo: BlindFavoriteLabelSource,
): string {
  const candidates = [
    combo.label,
    combo.artist_label,
    combo.y_prompt_parts?.artist,
  ];
  for (const candidate of candidates) {
    const resolved = normalizeFavoriteLabelCandidate(candidate);
    if (resolved !== null) return resolved;
  }
  return combo.style_key.trim().slice(0, LABEL_MAX_LENGTH);
}

export function resolveCompareActionKind(
  isFavorited: boolean,
): BlindResultCompareActionKind {
  return isFavorited ? "compare" : "favorite_and_compare";
}

export function createFavoriteStyleKeySet(
  entries: ReadonlyArray<{ style_key: StyleKey }>,
): Set<StyleKey> {
  return new Set(entries.map((entry) => entry.style_key));
}

export function applyFavoriteStyleKeyState(
  currentKeys: ReadonlySet<StyleKey>,
  styleKey: StyleKey,
  favorited: boolean,
): Set<StyleKey> {
  const next = new Set<StyleKey>(currentKeys);
  if (favorited) {
    next.add(styleKey);
  } else {
    next.delete(styleKey);
  }
  return next;
}

export function isComboFavorited(
  favoriteKeys: ReadonlySet<StyleKey>,
  combo: { style_key: StyleKey },
): boolean {
  return favoriteKeys.has(combo.style_key);
}
