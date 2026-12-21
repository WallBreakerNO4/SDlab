import type { StyleKey } from "../style-favorites";
import {
  buildBlindResultComparisonHref,
  type BlindResultProtectedAction,
} from "./result-actions";
import {
  BLIND_PENDING_FAVORITE_TTL_MS,
  clearGuestRevealHandoff,
  clearPendingFavoriteIntent,
  consumeGuestRevealHandoff,
  loadPendingFavoriteIntent,
  probeBlindStorageAvailability,
  resolveBlindStorageIdentity,
  saveGuestRevealHandoff,
  saveLastRevealedResult,
  savePendingFavoriteIntent,
  type BlindStorageIdentity,
  type BlindStorageLoadResult,
  type BlindStorageMutationResult,
  type BlindStorageOptions,
  type GuestRevealHandoff,
  type PendingFavoriteIntent,
  type PersistedBlindRevealedResult,
} from "./storage";

export const GUEST_STORAGE_IDENTITY = resolveBlindStorageIdentity(null);

export interface CreatePendingFavoriteIntentParams {
  styleKey: string;
  label: string;
  action: BlindResultProtectedAction;
}

export interface StageGuestFavoriteIntentParams {
  styleKey: string;
  label: string;
  action: BlindResultProtectedAction;
  revealedResult: PersistedBlindRevealedResult | null;
}

export type StageGuestFavoriteIntentResult =
  | { status: "staged"; intent: PendingFavoriteIntent; handoffSaved: boolean }
  | { status: "storage_unavailable"; intent: null; handoffSaved: false };

export type StageGuestResultHandoffResult =
  | { status: "ready"; handoff: GuestRevealHandoff }
  | { status: "storage_unavailable"; handoff: null };

export interface PendingFavoriteExecutionPlan {
  kind:
    | "already_favorited"
    | "put_favorite"
    | "compare_existing"
    | "put_and_compare";
  shouldPut: boolean;
  styleKey: StyleKey;
  label: string;
  navigateHref: string | null;
}

export type ExecuteGuestPendingFavoriteResult =
  | { status: "storage_unavailable" }
  | { status: "expired" }
  | { status: "none" }
  | {
      status: "completed";
      outcome: PendingFavoriteExecutionPlan["kind"];
      styleKey: StyleKey;
      label: string;
      navigateHref: string | null;
    }
  | {
      status: "failed";
      action: BlindResultProtectedAction;
      styleKey: StyleKey;
      label: string;
    };

export type ConsumeGuestResultHandoffResult =
  | { status: "restored"; result: PersistedBlindRevealedResult }
  | { status: "expired" }
  | { status: "none" }
  | { status: "storage_unavailable" };

function getSafeNow(options?: BlindStorageOptions): number {
  try {
    const source = options?.now ?? Date.now;
    const value = source();
    return typeof value === "number" && Number.isFinite(value)
      ? value
      : Date.now();
  } catch {
    return Date.now();
  }
}

export function createPendingFavoriteIntent(
  params: CreatePendingFavoriteIntentParams,
  now?: () => number,
): PendingFavoriteIntent {
  let nowMs: number;
  try {
    const source = now ?? Date.now;
    const value = source();
    nowMs =
      typeof value === "number" && Number.isFinite(value) ? value : Date.now();
  } catch {
    nowMs = Date.now();
  }
  return {
    version: 1,
    style_key: params.styleKey,
    label: params.label,
    action: params.action,
    created_at: nowMs,
    expires_at: nowMs + BLIND_PENDING_FAVORITE_TTL_MS,
  };
}

export function stageGuestFavoriteIntent(
  params: StageGuestFavoriteIntentParams,
  options?: BlindStorageOptions,
): StageGuestFavoriteIntentResult {
  if (!probeBlindStorageAvailability(options).available) {
    return { status: "storage_unavailable", intent: null, handoffSaved: false };
  }

  const nowMs = getSafeNow(options);
  const intent = createPendingFavoriteIntent(
    {
      styleKey: params.styleKey,
      label: params.label,
      action: params.action,
    },
    () => nowMs,
  );
  const savedIntent = savePendingFavoriteIntent(
    GUEST_STORAGE_IDENTITY,
    intent,
    options,
  );
  if (!savedIntent.ok) {
    clearPendingFavoriteIntent(GUEST_STORAGE_IDENTITY, options);
    return { status: "storage_unavailable", intent: null, handoffSaved: false };
  }

  let handoffSaved = false;
  if (params.revealedResult) {
    const handoff: GuestRevealHandoff = {
      version: 1,
      created_at: nowMs,
      result: params.revealedResult,
    };
    const savedHandoff = saveGuestRevealHandoff(handoff, options);
    if (!savedHandoff.ok) {
      clearPendingFavoriteIntent(GUEST_STORAGE_IDENTITY, options);
      clearGuestRevealHandoff(options);
      return {
        status: "storage_unavailable",
        intent: null,
        handoffSaved: false,
      };
    }
    handoffSaved = true;
  }

  return { status: "staged", intent, handoffSaved };
}

export function stageGuestResultHandoff(
  revealedResult: PersistedBlindRevealedResult,
  options?: BlindStorageOptions,
): StageGuestResultHandoffResult {
  if (!probeBlindStorageAvailability(options).available) {
    return { status: "storage_unavailable", handoff: null };
  }

  const handoff: GuestRevealHandoff = {
    version: 1,
    created_at: getSafeNow(options),
    result: revealedResult,
  };
  const saved = saveGuestRevealHandoff(handoff, options);
  if (!saved.ok) {
    clearGuestRevealHandoff(options);
    return { status: "storage_unavailable", handoff: null };
  }
  return { status: "ready", handoff };
}

export function loadGuestPendingFavoriteIntent(
  options?: BlindStorageOptions,
): BlindStorageLoadResult<PendingFavoriteIntent> {
  return loadPendingFavoriteIntent(GUEST_STORAGE_IDENTITY, options);
}

export function clearGuestPendingFavoriteIntent(
  options?: BlindStorageOptions,
): BlindStorageMutationResult {
  return clearPendingFavoriteIntent(GUEST_STORAGE_IDENTITY, options);
}

export function resolvePendingFavoriteExecution(
  intent: PendingFavoriteIntent,
  existingFavoriteKeys: ReadonlySet<StyleKey>,
): PendingFavoriteExecutionPlan {
  const styleKey = intent.style_key;
  const label = intent.label;
  const isAlreadyFavorited = existingFavoriteKeys.has(styleKey);

  if (intent.action === "favorite") {
    if (isAlreadyFavorited) {
      return {
        kind: "already_favorited",
        shouldPut: false,
        styleKey,
        label,
        navigateHref: null,
      };
    }
    return {
      kind: "put_favorite",
      shouldPut: true,
      styleKey,
      label,
      navigateHref: null,
    };
  }

  const navigateHref = buildBlindResultComparisonHref(styleKey);
  if (isAlreadyFavorited) {
    return {
      kind: "compare_existing",
      shouldPut: false,
      styleKey,
      label,
      navigateHref,
    };
  }
  return {
    kind: "put_and_compare",
    shouldPut: true,
    styleKey,
    label,
    navigateHref,
  };
}

export async function executeGuestPendingFavoriteIntent(
  params: {
    existingFavoriteKeys: ReadonlySet<StyleKey>;
    upsertFavorite: (styleKey: string, label: string) => Promise<boolean>;
  },
  options?: BlindStorageOptions,
): Promise<ExecuteGuestPendingFavoriteResult> {
  const loaded = loadGuestPendingFavoriteIntent(options);
  if (!loaded.storageAvailable) {
    return { status: "storage_unavailable" };
  }
  if (loaded.expired) {
    return { status: "expired" };
  }
  if (!loaded.record) {
    return { status: "none" };
  }

  const intent = loaded.record;
  const plan = resolvePendingFavoriteExecution(
    intent,
    params.existingFavoriteKeys,
  );

  if (!plan.shouldPut) {
    clearGuestPendingFavoriteIntent(options);
    return {
      status: "completed",
      outcome: plan.kind,
      styleKey: plan.styleKey,
      label: plan.label,
      navigateHref: plan.navigateHref,
    };
  }

  let ok = false;
  try {
    ok = await params.upsertFavorite(plan.styleKey, plan.label);
  } catch {
    ok = false;
  }

  if (!ok) {
    return {
      status: "failed",
      action: intent.action,
      styleKey: plan.styleKey,
      label: plan.label,
    };
  }

  clearGuestPendingFavoriteIntent(options);
  return {
    status: "completed",
    outcome: plan.kind,
    styleKey: plan.styleKey,
    label: plan.label,
    navigateHref: plan.navigateHref,
  };
}

export function consumeGuestResultHandoffForUser(
  identity: BlindStorageIdentity,
  options?: BlindStorageOptions,
): ConsumeGuestResultHandoffResult {
  if (identity.type !== "user") {
    return { status: "none" };
  }

  const consumed = consumeGuestRevealHandoff(options);
  if (!consumed.storageAvailable) {
    return { status: "storage_unavailable" };
  }
  if (consumed.expired) {
    return { status: "expired" };
  }
  if (!consumed.record) {
    return { status: "none" };
  }

  saveLastRevealedResult(identity, consumed.record.result, {
    ...options,
    clearInProgress: false,
  });
  return { status: "restored", result: consumed.record.result };
}

export function formatArtistsForGuestCopy(
  results: ReadonlyArray<{ artist_label: string; model_name?: string }>,
): string {
  const seen = new Set<string>();
  const artists: string[] = [];
  for (const result of results) {
    if (typeof result.artist_label !== "string") continue;
    const artist = result.artist_label.trim();
    if (artist.length === 0 || seen.has(artist)) continue;
    seen.add(artist);
    artists.push(artist);
  }
  return artists.join("\n");
}
