"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { AuthLoginDialog } from "@/components/auth-login-dialog";
import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useUserPreferences } from "@/components/user-preferences-provider";
import { useRouter } from "@/i18n/navigation";
import {
  isComboFavorited,
  resolveStyleFavoriteLabel,
  type BlindResultProtectedAction,
} from "@/lib/blind-test/result-actions";
import {
  applyReplacedCandidateToGroup,
  buildPreloadDrawRequest,
  buildReplaceSlotRequest,
  buildRetryImageUrl,
  createGroupSlotLoadStates,
  decideNextGroupImageFailure,
  decideSlotImageError,
  doesGroupConflictWithCandidates,
  isGroupCompletelyDisplayed,
  isReplacementConflictingWithGroup,
  markSlotImageFailed,
  markSlotImageLoaded,
  preserveSelectionAfterSlotReplace,
  resetSlotLoadStateForCandidate,
  type CandidateSlotLoadState,
} from "@/lib/blind-test/resilience";
import {
  clearGuestPendingFavoriteIntent,
  consumeGuestResultHandoffForUser,
  executeGuestPendingFavoriteIntent,
  loadGuestPendingFavoriteIntent,
  stageGuestFavoriteIntent,
  stageGuestResultHandoff,
} from "@/lib/blind-test/guest-handoff";
import {
  aggregateBlindResults,
  applyDrawnGroup,
  applyExhaustedDraw,
  canRollbackPreviousGroup,
  commitCurrentGroup,
  computeBlindAnonymousSummary,
  countEffectiveSubmissions,
  createInitialPickingFlow,
  isBlindFlowRevealed,
  lockBlindFlowAsRevealed,
  reconcileFlowForVisibilityChange,
  rollbackToPreviousGroup,
  togglePickingSlot,
} from "@/lib/blind-test/session";
import { buildBlindDrawRequest } from "@/lib/blind-test/draw-request";
import {
  BLIND_PENDING_FAVORITE_TTL_MS,
  clearGuestRevealHandoff,
  createPersistedInProgressFromFlow,
  createPersistedRevealedResult,
  deleteInProgressSession,
  deleteLastRevealedResult,
  getBlindStorageIdentitySegment,
  loadBlindStorageSnapshot,
  probeBlindStorageAvailability,
  resolveBlindStorageIdentity,
  saveInProgressSession,
  saveLastRevealedResult,
  type PendingFavoriteIntent,
  type PersistedBlindGroup,
  type PersistedBlindInProgressSession,
  type PersistedBlindRevealedResult,
} from "@/lib/blind-test/storage";
import { upsertStyleFavorite } from "@/lib/style-favorites";
import {
  parseComboId,
  isBlindCandidateCard,
  isBlindResolveResponse,
  isStableImageId,
  serializeStableImageId,
  type BlindCandidateCard,
  type BlindCandidateImage,
  type BlindCatalogResponse,
  type BlindDrawRequest,
  type BlindDrawResponse,
  type BlindGroup,
  type BlindGroupSubmissionAction,
  type BlindPickingFlowState,
  type BlindReplaceSlotResponse,
  type BlindRevealedCombo,
  type BlindRevealedSampleImage,
  type BlindRevealRequest,
  type BlindRevealResponse,
  type BlindSessionState,
  type BlindSubjectLabel,
  type BlindSummaryReason,
  type BlindTestMode,
  type BlindViewerVisibility,
  type BlindYPromptParts,
  type StableImageId,
} from "@/lib/blind-test/types";
import {
  resolveBlindVisibility,
  shouldShowSessionNsfwToggle,
} from "@/lib/blind-test/visibility";

import { cn } from "@/lib/utils";

import { BlindTestModelSelector } from "./blind-test-model-selector";
import { BlindTestResultActions } from "./blind-test-result-actions";
import { BlindTestResults } from "./blind-test-results";
import { BlindTestSessionScope } from "./blind-test-session-scope";
import { BlindTestStage } from "./blind-test-stage";
import { BlindTestStart } from "./blind-test-start";
import {
  BlindTestStorageLoginDialog,
  type BlindTestStorageLoginTriggerKind,
} from "./blind-test-storage-login-dialog";
import { BlindTestSummary } from "./blind-test-summary";
import { useBlindTestFavorites } from "./use-blind-test-favorites";

type BlindTestPhase = "start" | "picking" | "summary" | "results";
type CatalogStatus = "loading" | "ready" | "error";
type DrawOutcome =
  | { status: "ok"; draw: BlindDrawResponse }
  | { status: "stale" }
  | { status: "error" };

type NextGroupLoadOutcome =
  | {
      kind: "group";
      group: BlindGroup;
      imageRetryAttempt: number;
      viewerVariant: BlindViewerVisibility;
    }
  | { kind: "exhausted"; viewerVariant: BlindViewerVisibility }
  | { kind: "network_error" };

interface PreloadEntry {
  nextGroupIndex: number;
  generation: number;
  status: "loading" | "ready";
  promise: Promise<NextGroupLoadOutcome>;
  outcome?: NextGroupLoadOutcome;
}

type NetworkErrorState =
  | { context: "next_group"; inviteTriggered: boolean }
  | { context: "replace_slot"; slotIndex: number; stableKey: string };

const MAX_REPLACEMENT_CONFLICT_RETRIES = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBlindViewerVisibility(
  value: unknown,
): value is BlindViewerVisibility {
  return (
    value === "public" || value === "auth_sfw" || value === "auth_nsfw"
  );
}

function isBlindCatalogResponse(
  value: unknown,
): value is BlindCatalogResponse {
  if (!isRecord(value)) return false;
  if (
    !isBlindViewerVisibility(value.viewer_variant) ||
    typeof value.is_authenticated !== "boolean" ||
    typeof value.global_show_nsfw !== "boolean" ||
    typeof value.nsfw_enabled !== "boolean" ||
    typeof value.can_start !== "boolean" ||
    !Array.isArray(value.models)
  ) {
    return false;
  }
  return value.models.every(
    (model) =>
      isRecord(model) &&
      typeof model.run_dir === "string" &&
      typeof model.name === "string" &&
      (model.published_at === null || typeof model.published_at === "string"),
  );
}

function parseBlindGroup(value: unknown): BlindGroup | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.group_index !== "number" ||
    !Number.isInteger(value.group_index) ||
    value.group_index < 0 ||
    typeof value.subject_key !== "string" ||
    value.subject_key.length === 0 ||
    !Array.isArray(value.candidates)
  ) {
    return null;
  }
  const candidates: BlindCandidateCard[] = [];
  for (const candidate of value.candidates) {
    if (!isBlindCandidateCard(candidate)) return null;
    candidates.push(candidate);
  }
  return {
    group_index: value.group_index,
    subject_key: value.subject_key,
    candidates,
  };
}

function parseBlindDrawResponse(value: unknown): BlindDrawResponse | null {
  if (!isRecord(value) || !isBlindViewerVisibility(value.viewer_variant)) {
    return null;
  }
  if (typeof value.exhausted !== "boolean") return null;
  if (value.exhausted) {
    return { exhausted: true, viewer_variant: value.viewer_variant };
  }
  const group = parseBlindGroup(value.group);
  if (!group) return null;
  return {
    exhausted: false,
    viewer_variant: value.viewer_variant,
    group,
  };
}

function parseBlindReplaceSlotResponse(
  value: unknown,
): BlindReplaceSlotResponse | null {
  if (!isRecord(value) || !isBlindViewerVisibility(value.viewer_variant)) {
    return null;
  }
  if (value.replaced === true) {
    if (!isBlindCandidateCard(value.candidate)) return null;
    return {
      replaced: true,
      viewer_variant: value.viewer_variant,
      candidate: value.candidate,
    };
  }
  if (value.replaced === false && value.exhausted === true) {
    return {
      replaced: false,
      exhausted: true,
      viewer_variant: value.viewer_variant,
    };
  }
  return null;
}

function isBlindSubjectLabel(value: unknown): value is BlindSubjectLabel {
  if (!isRecord(value)) return false;
  return (
    (value.zh === undefined ||
      value.zh === null ||
      typeof value.zh === "string") &&
    (value.en === undefined ||
      value.en === null ||
      typeof value.en === "string")
  );
}

function isBlindYPromptParts(value: unknown): value is BlindYPromptParts {
  if (!isRecord(value)) return false;
  return (
    (value.artist === null || typeof value.artist === "string") &&
    (value.common_prompt === null || typeof value.common_prompt === "string")
  );
}

function isRevealedSampleImage(
  value: unknown,
): value is BlindRevealedSampleImage {
  if (!isRecord(value)) return false;
  return (
    isStableImageId(value.stable_id) &&
    (value.display_url === null || typeof value.display_url === "string") &&
    (value.thumb_url === null || typeof value.thumb_url === "string") &&
    (value.width === null || typeof value.width === "number") &&
    (value.height === null || typeof value.height === "number") &&
    (value.blurhash === null || typeof value.blurhash === "string") &&
    typeof value.is_private === "boolean" &&
    (value.unavailable === undefined || typeof value.unavailable === "boolean") &&
    (value.unavailable_reason === undefined ||
      typeof value.unavailable_reason === "string")
  );
}

function isRevealedCombo(value: unknown): value is BlindRevealedCombo {
  if (!isRecord(value)) return false;
  return (
    typeof value.combo_id === "string" &&
    typeof value.run_dir === "string" &&
    typeof value.model_name === "string" &&
    typeof value.style_key === "string" &&
    typeof value.y_index === "number" &&
    typeof value.artist_label === "string" &&
    (value.y_prompt_parts === undefined ||
      value.y_prompt_parts === null ||
      isBlindYPromptParts(value.y_prompt_parts)) &&
    typeof value.selected_subject_count === "number" &&
    Array.isArray(value.selected_subject_labels) &&
    value.selected_subject_labels.every(isBlindSubjectLabel) &&
    typeof value.selected_count === "number" &&
    typeof value.shown_count === "number" &&
    typeof value.selection_rate === "number" &&
    Array.isArray(value.picked_images) &&
    value.picked_images.every(isRevealedSampleImage) &&
    Array.isArray(value.sample_images) &&
    value.sample_images.every(isRevealedSampleImage) &&
    (value.extra_sample_images === undefined ||
      (Array.isArray(value.extra_sample_images) &&
        value.extra_sample_images.every(isRevealedSampleImage)))
  );
}

function normalizeRevealedCombo(combo: BlindRevealedCombo): BlindRevealedCombo {
  return {
    combo_id: combo.combo_id,
    run_dir: combo.run_dir,
    model_name: combo.model_name,
    style_key: combo.style_key,
    y_index: combo.y_index,
    artist_label: combo.artist_label,
    y_prompt_parts: combo.y_prompt_parts ?? null,
    selected_subject_count: combo.selected_subject_count,
    selected_subject_labels: combo.selected_subject_labels.map((label) => ({
      zh: label.zh ?? null,
      en: label.en ?? null,
    })),
    selected_count: combo.selected_count,
    shown_count: combo.shown_count,
    selection_rate: combo.selection_rate,
    picked_images: combo.picked_images,
    sample_images: combo.sample_images,
    extra_sample_images: combo.extra_sample_images ?? [],
  };
}

function parseBlindRevealResponse(value: unknown): BlindRevealResponse | null {
  if (!isRecord(value) || !isBlindViewerVisibility(value.viewer_variant)) {
    return null;
  }
  if (!Array.isArray(value.results)) return null;
  const results: BlindRevealedCombo[] = [];
  for (const result of value.results) {
    if (!isRevealedCombo(result)) return null;
    results.push(normalizeRevealedCombo(result));
  }
  return { viewer_variant: value.viewer_variant, results };
}

function createBlindSessionId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `blind-${crypto.randomUUID()}`;
  }
  return `blind-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function collectPersistedStableIds(
  record: PersistedBlindInProgressSession,
): StableImageId[] {
  const byKey = new Map<string, StableImageId>();
  const groups: Array<PersistedBlindGroup | null> = [
    record.current_group,
    record.last_submitted_group,
    record.stashed_next_group,
  ];
  for (const group of groups) {
    if (!group) continue;
    for (const candidate of group.candidates) {
      const key = serializeStableImageId(candidate.stable_id);
      if (!byKey.has(key)) {
        byKey.set(key, { ...candidate.stable_id });
      }
    }
  }
  return [...byKey.values()];
}

function rebuildPersistedGroup(
  persisted: PersistedBlindGroup | null,
  imagesByKey: Map<string, BlindCandidateImage>,
): BlindGroup | null {
  if (!persisted) return null;
  const candidates: BlindCandidateCard[] = [];
  for (const candidate of persisted.candidates) {
    const image = imagesByKey.get(serializeStableImageId(candidate.stable_id));
    if (!image) return null;
    candidates.push({
      slot_index: candidate.slot_index,
      slot_id: candidate.slot_id,
      subject_key: candidate.subject_key,
      combo_id: candidate.combo_id,
      stable_id: { ...candidate.stable_id },
      image,
    });
  }
  return {
    group_index: persisted.group_index,
    subject_key: persisted.subject_key,
    candidates,
  };
}

async function postBlindDrawRequest(
  body: BlindDrawRequest,
): Promise<BlindDrawResponse | null> {
  try {
    const response = await fetch("/api/blind-test/draw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    return parseBlindDrawResponse(payload);
  } catch {
    return null;
  }
}

async function postBlindReplaceSlotRequest(
  body: BlindDrawRequest,
): Promise<BlindReplaceSlotResponse | null> {
  try {
    const response = await fetch("/api/blind-test/draw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    return parseBlindReplaceSlotResponse(payload);
  } catch {
    return null;
  }
}

function preheatImage(
  displayUrl: string,
  retryAttempt: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || typeof window.Image === "undefined") {
      resolve(false);
      return;
    }
    const image = new window.Image();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      image.onload = null;
      image.onerror = null;
      resolve(ok);
    };
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    image.src = buildRetryImageUrl(displayUrl, retryAttempt);
  });
}

async function preheatGroupImages(
  group: BlindGroup,
  retryAttempt: number,
): Promise<string[]> {
  const results = await Promise.all(
    group.candidates.map(async (candidate) => {
      const ok = await preheatImage(
        candidate.image.display_url,
        retryAttempt,
      );
      return ok ? null : serializeStableImageId(candidate.stable_id);
    }),
  );
  return results.filter((key): key is string => key !== null);
}

interface NextGroupLoadPipelineOptions {
  session: BlindSessionState;
  activeGroup: BlindGroup | null;
  nextGroupIndex: number;
  initialExcludedKeys: string[];
  excludeNsfwInSession?: boolean;
  onExcludeKeys?: (keys: string[]) => void;
}

async function loadNextGroupPipeline(
  options: NextGroupLoadPipelineOptions,
): Promise<NextGroupLoadOutcome> {
  const extraExcludedKeys: string[] = [];
  const extraExcludedSet = new Set<string>();
  const failedKeysSeen: string[] = [];
  const failedKeysSeenSet = new Set<string>();
  const mergeFailedKeys = (keys: string[]) => {
    for (const key of keys) {
      if (!failedKeysSeenSet.has(key)) {
        failedKeysSeenSet.add(key);
        failedKeysSeen.push(key);
      }
      if (!extraExcludedSet.has(key)) {
        extraExcludedSet.add(key);
        extraExcludedKeys.push(key);
      }
    }
  };
  for (const key of options.initialExcludedKeys) {
    if (!extraExcludedSet.has(key)) {
      extraExcludedSet.add(key);
      extraExcludedKeys.push(key);
    }
  }

  const requestGroup = () =>
    postBlindDrawRequest(
      buildPreloadDrawRequest(
        options.session,
        options.activeGroup,
        options.nextGroupIndex,
        extraExcludedKeys,
        { excludeNsfwInSession: options.excludeNsfwInSession },
      ),
    );

  let retryRound = 0;
  let regroupCount = 0;
  let draw = await requestGroup();
  if (!draw) return { kind: "network_error" };
  if (draw.exhausted) {
    return { kind: "exhausted", viewerVariant: draw.viewer_variant };
  }
  let group = draw.group;
  let viewerVariant = draw.viewer_variant;

  for (;;) {
    const failedKeys = await preheatGroupImages(group, retryRound);
    if (failedKeys.length === 0) {
      return {
        kind: "group",
        group,
        imageRetryAttempt: retryRound,
        viewerVariant,
      };
    }
    mergeFailedKeys(failedKeys);
    const decision = decideNextGroupImageFailure(retryRound, regroupCount);
    if (decision === "retry_same_group") {
      retryRound += 1;
      continue;
    }
    if (decision === "regroup") {
      regroupCount += 1;
      options.onExcludeKeys?.(failedKeysSeen.slice());
      retryRound = 0;
      draw = await requestGroup();
      if (!draw) return { kind: "network_error" };
      if (draw.exhausted) {
        return { kind: "exhausted", viewerVariant: draw.viewer_variant };
      }
      group = draw.group;
      viewerVariant = draw.viewer_variant;
      continue;
    }
    return { kind: "network_error" };
  }
}

export function BlindTestClient() {
  const t = useTranslations("blindTest");
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const isAuthenticated = user !== null;
  const { showNsfw, nsfwEnabled } = useUserPreferences();
  const {
    favoriteKeys,
    isLoading: isFavoritesLoading,
    loadStatus: favoritesLoadStatus,
    pendingKeys,
    comparingKeys,
    markFavorited,
    toggleFavorite,
    favoriteAndCompare,
  } = useBlindTestFavorites();
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [storageLoginDialog, setStorageLoginDialog] = useState<{
    triggerKind: BlindTestStorageLoginTriggerKind;
    targetCombo: BlindRevealedCombo | null;
  } | null>(null);
  const identity = useMemo(
    () => resolveBlindStorageIdentity(user?.id ?? null),
    [user?.id],
  );
  const identityKey = getBlindStorageIdentitySegment(identity);
  const identityRef = useRef(identity);

  const [phase, setPhase] = useState<BlindTestPhase>("start");
  const [summaryReason, setSummaryReason] =
    useState<BlindSummaryReason>("manual");
  const [flow, setFlow] = useState(() => createInitialPickingFlow("free"));
  const [results, setResults] = useState<BlindRevealedCombo[]>([]);
  const [completedGroups, setCompletedGroups] = useState(0);
  const [catalog, setCatalog] = useState<BlindCatalogResponse | null>(null);
  const [catalogStatus, setCatalogStatus] = useState<CatalogStatus>("loading");
  const [catalogReloadKey, setCatalogReloadKey] = useState(0);
  const [excludeNsfwForNextSession, setExcludeNsfwForNextSession] =
    useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isRevealing, setIsRevealing] = useState(false);
  const [isModelPickerOpen, setIsModelPickerOpen] = useState(false);
  const [selectedModelRunDir, setSelectedModelRunDir] = useState<string | null>(
    null,
  );
  const [isResuming, setIsResuming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [loadedIdentityKey, setLoadedIdentityKey] = useState<string | null>(
    null,
  );
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [savedInProgress, setSavedInProgress] =
    useState<PersistedBlindInProgressSession | null>(null);
  const [savedLastRevealed, setSavedLastRevealed] =
    useState<PersistedBlindRevealedResult | null>(null);
  const [currentRevealedRecord, setCurrentRevealedRecord] =
    useState<PersistedBlindRevealedResult | null>(null);
  const currentRevealedRecordRef =
    useRef<PersistedBlindRevealedResult | null>(null);
  const currentRevealedOwnerRef = useRef<string | null>(null);
  const [pendingFavoriteIntent, setPendingFavoriteIntent] =
    useState<PendingFavoriteIntent | null>(null);
  const pendingFavoriteIntentRef = useRef<PendingFavoriteIntent | null>(null);
  const pendingIntentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const activeHandoffRef = useRef<{
    userId: string;
    result: PersistedBlindRevealedResult;
  } | null>(null);
  const executingPendingRef = useRef(false);
  const favoriteLoadErrorNotifiedRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const sessionIdRef = useRef<string | null>(null);
  const sessionCreatedAtRef = useRef<number | null>(null);
  const excludeNsfwInSessionRef = useRef(false);
  const [networkError, setNetworkError] = useState<NetworkErrorState | null>(
    null,
  );
  const [slotLoadStates, setSlotLoadStates] = useState<
    Record<number, CandidateSlotLoadState>
  >({});
  const [slotRetryBaseOffset, setSlotRetryBaseOffset] = useState<
    Record<number, number>
  >({});
  const preloadRef = useRef<PreloadEntry | null>(null);
  const preloadGenerationRef = useRef(0);
  const excludedBadImageKeysRef = useRef<string[]>([]);
  const sessionEpochRef = useRef(0);
  const slotLoadStatesRef = useRef<Record<number, CandidateSlotLoadState>>({});
  const slotRetryBaseOffsetRef = useRef<Record<number, number>>({});
  const replaceQueueRef = useRef<Promise<void>>(Promise.resolve());

  const flowRef = useRef(flow);
  const catalogRef = useRef<BlindCatalogResponse | null>(null);
  const currentGroupVisibilityRef = useRef<BlindViewerVisibility | null>(null);
  const stashedGroupVisibilityRef = useRef<BlindViewerVisibility | null>(null);
  const lastSubmittedGroupVisibilityRef =
    useRef<BlindViewerVisibility | null>(null);
  const lastKnownVisibilityRef = useRef<BlindViewerVisibility | null>(null);
  const drawRequestSeqRef = useRef(0);
  const lastUserIdRef = useRef<string | null>(userId);
  const lastShowNsfwRef = useRef<boolean>(showNsfw);

  const commitFlow = useCallback((nextFlow: BlindPickingFlowState) => {
    flowRef.current = nextFlow;
    setFlow(nextFlow);
  }, []);

  const updateCurrentRevealedRecord = useCallback(
    (
      record: PersistedBlindRevealedResult | null,
      ownerSegment: string | null = null,
    ) => {
      currentRevealedRecordRef.current = record;
      currentRevealedOwnerRef.current = record ? ownerSegment : null;
      setCurrentRevealedRecord(record);
    },
    [],
  );

  const updateSlotLoadStates = useCallback(
    (next: Record<number, CandidateSlotLoadState>) => {
      slotLoadStatesRef.current = next;
      setSlotLoadStates(next);
    },
    [],
  );

  const initializeSlotLoadStates = useCallback(
    (group: BlindGroup, baseRetryAttempt = 0) => {
      const states = createGroupSlotLoadStates(group, "loading");
      slotLoadStatesRef.current = states;
      setSlotLoadStates(states);
      const offsets: Record<number, number> = {};
      for (const candidate of group.candidates) {
        offsets[candidate.slot_index] = baseRetryAttempt;
      }
      slotRetryBaseOffsetRef.current = offsets;
      setSlotRetryBaseOffset(offsets);
    },
    [],
  );

  const clearSlotLoadStates = useCallback(() => {
    slotLoadStatesRef.current = {};
    setSlotLoadStates({});
    slotRetryBaseOffsetRef.current = {};
    setSlotRetryBaseOffset({});
  }, []);

  const clearPreload = useCallback(() => {
    preloadRef.current = null;
    preloadGenerationRef.current += 1;
  }, []);

  const clearNetworkError = useCallback(() => {
    setNetworkError(null);
  }, []);

  const addExcludedBadImageKeys = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    const existing = new Set(excludedBadImageKeysRef.current);
    let changed = false;
    for (const key of keys) {
      if (!existing.has(key)) {
        existing.add(key);
        changed = true;
      }
    }
    if (changed) {
      excludedBadImageKeysRef.current = [...existing];
    }
  }, []);

  const syncAppliedDrawVisibility = useCallback(
    (
      viewerVariant: BlindViewerVisibility,
      exhausted: boolean,
      excludeNsfwInSession: boolean,
    ) => {
      lastKnownVisibilityRef.current = viewerVariant;
      currentGroupVisibilityRef.current = exhausted ? null : viewerVariant;

      const currentCatalog = catalogRef.current;
      if (currentCatalog && viewerVariant !== currentCatalog.viewer_variant) {
        const expectedNarrowedVariant = resolveBlindVisibility({
          isAuthenticated: currentCatalog.is_authenticated,
          globalShowNsfw: currentCatalog.global_show_nsfw,
          nsfwEnabled: currentCatalog.nsfw_enabled,
          excludeNsfwInSession: true,
        });
        const isExpectedSessionNarrowing =
          excludeNsfwInSession &&
          viewerVariant === expectedNarrowedVariant &&
          expectedNarrowedVariant !== currentCatalog.viewer_variant;
        if (!isExpectedSessionNarrowing) {
          setCatalogReloadKey((key) => key + 1);
        }
      }
    },
    [],
  );

  const applyPendingFavoriteIntent = useCallback(
    (intent: PendingFavoriteIntent | null) => {
      pendingFavoriteIntentRef.current = intent;
      setPendingFavoriteIntent(intent);
      if (pendingIntentTimerRef.current) {
        clearTimeout(pendingIntentTimerRef.current);
        pendingIntentTimerRef.current = null;
      }
      if (!intent) return;
      const expiresAt =
        intent.expires_at ??
        intent.created_at + BLIND_PENDING_FAVORITE_TTL_MS;
      const delay = Math.max(0, expiresAt - Date.now());
      pendingIntentTimerRef.current = setTimeout(() => {
        if (pendingFavoriteIntentRef.current === intent) {
          pendingFavoriteIntentRef.current = null;
          setPendingFavoriteIntent(null);
          clearGuestPendingFavoriteIntent();
        }
        pendingIntentTimerRef.current = null;
      }, delay);
    },
    [],
  );

  useEffect(() => {
    identityRef.current = identity;
  }, [identity]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (pendingIntentTimerRef.current) {
        clearTimeout(pendingIntentTimerRef.current);
        pendingIntentTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const snapshot = loadBlindStorageSnapshot(identity);
    if (cancelled) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate browser-only blind test storage snapshot after mount
    setStorageAvailable(snapshot.storageAvailable);
    setSavedInProgress(snapshot.inProgress);
    setSavedLastRevealed(snapshot.lastRevealed);
    setStorageReady(true);
    setLoadedIdentityKey(identityKey);
    setResumeError(null);
    setResumeNotice(null);
    updateCurrentRevealedRecord(null);
    if (identity.type === "guest") {
      const pending = loadGuestPendingFavoriteIntent();
      applyPendingFavoriteIntent(pending.record);
    }
    return () => {
      cancelled = true;
    };
  }, [
    applyPendingFavoriteIntent,
    identity,
    identityKey,
    updateCurrentRevealedRecord,
  ]);

  useEffect(() => {
    if (phase !== "results" || isAuthenticated) return;
    const loaded = loadGuestPendingFavoriteIntent();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate guest pending favorite intent from local storage on entering results
    applyPendingFavoriteIntent(loaded.record);
  }, [applyPendingFavoriteIntent, isAuthenticated, phase]);

  useEffect(() => {
    if (phase !== "results" || isAuthenticated) return;
    const activeRecord = currentRevealedRecordRef.current;
    if (
      activeRecord === null ||
      currentRevealedOwnerRef.current !== "guest" ||
      !storageAvailable
    ) {
      return;
    }
    const staged = stageGuestResultHandoff(activeRecord);
    if (staged.status === "storage_unavailable") {
      setStorageAvailable(false);
    }
  }, [
    currentRevealedRecord,
    isAuthenticated,
    phase,
    storageAvailable,
  ]);

  useEffect(() => {
    if (!userId) {
      activeHandoffRef.current = null;
      return;
    }
    let cancelled = false;
    const targetUserId = userId;

    async function restoreGuestResult() {
      if (
        activeHandoffRef.current === null ||
        activeHandoffRef.current.userId !== targetUserId
      ) {
        const consumed = consumeGuestResultHandoffForUser(identity);
        if (cancelled) return;
        if (consumed.status === "storage_unavailable") {
          setStorageAvailable(false);
          return;
        }
        if (consumed.status !== "restored") {
          return;
        }
        activeHandoffRef.current = {
          userId: targetUserId,
          result: consumed.result,
        };
      }

      const pending = activeHandoffRef.current;
      if (!pending || pending.userId !== targetUserId) return;
      const record = pending.result;
      const suppressRestoredToast =
        loadGuestPendingFavoriteIntent().record?.action ===
          "favorite_and_compare" ||
        pendingFavoriteIntentRef.current?.action === "favorite_and_compare";

      try {
        const response = await fetch("/api/blind-test/reveal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            combos: record.combos,
            exclude_nsfw_in_session: record.exclude_nsfw_in_session,
          } satisfies BlindRevealRequest),
        });
        if (!response.ok) throw new Error("reveal_request_failed");
        const payload: unknown = await response.json();
        const parsed = parseBlindRevealResponse(payload);
        if (!parsed) throw new Error("reveal_invalid_payload");
        if (cancelled) return;

        setResults(parsed.results);
        setCompletedGroups(record.effective_groups_count);
        commitFlow(
          lockBlindFlowAsRevealed(
            createInitialPickingFlow(record.mode, record.target_run_dir),
          ),
        );
        setSummaryReason("manual");
        setPhase("results");
        updateCurrentRevealedRecord(
          record,
          getBlindStorageIdentitySegment(identity),
        );
        setSavedLastRevealed(record);
        setLoginDialogOpen(false);
        activeHandoffRef.current = null;
        if (!suppressRestoredToast) {
          toast.success(t("guestHandoffRestoredToast"));
        }
      } catch {
        if (cancelled) return;
        activeHandoffRef.current = null;
        setSavedLastRevealed(record);
        setResumeError(t("revealError"));
      }
    }

    void restoreGuestResult();
    return () => {
      cancelled = true;
    };
  }, [commitFlow, identity, t, updateCurrentRevealedRecord, userId]);

  useEffect(() => {
    if (!userId) {
      favoriteLoadErrorNotifiedRef.current = null;
      return;
    }

    if (favoritesLoadStatus === "error") {
      if (favoriteLoadErrorNotifiedRef.current === userId) return;
      const loaded = loadGuestPendingFavoriteIntent();
      if (loaded.record) {
        favoriteLoadErrorNotifiedRef.current = userId;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- user is already authenticated; dismiss any stale login dialog
        setLoginDialogOpen(false);
        toast.error(t("guestPendingFavoriteLoadFailedToast"));
      }
      return;
    }

    if (favoritesLoadStatus !== "loaded") return;
    favoriteLoadErrorNotifiedRef.current = null;
    if (executingPendingRef.current) return;

    executingPendingRef.current = true;
    const targetSegment = getBlindStorageIdentitySegment(identity);

    void (async () => {
      try {
        const result = await executeGuestPendingFavoriteIntent({
          existingFavoriteKeys: favoriteKeys,
          upsertFavorite: upsertStyleFavorite,
        });
        if (!isMountedRef.current) return;
        if (
          getBlindStorageIdentitySegment(identityRef.current) !== targetSegment
        ) {
          return;
        }
        if (result.status === "none") return;
        if (result.status === "storage_unavailable") {
          setStorageAvailable(false);
          return;
        }
        if (result.status === "expired") {
          applyPendingFavoriteIntent(null);
          setLoginDialogOpen(false);
          toast.info(t("guestPendingFavoriteExpiredToast"));
          return;
        }
        if (result.status === "failed") {
          setLoginDialogOpen(false);
          toast.error(t("guestPendingFavoriteFailedToast"));
          return;
        }

        applyPendingFavoriteIntent(null);
        setLoginDialogOpen(false);
        if (
          result.outcome === "put_favorite" ||
          result.outcome === "put_and_compare"
        ) {
          markFavorited(result.styleKey);
        }
        switch (result.outcome) {
          case "put_favorite":
            toast.success(t("guestPendingFavoriteCompletedToast"));
            break;
          case "already_favorited":
            toast.info(t("guestPendingFavoriteAlreadyToast"));
            break;
          case "put_and_compare":
            toast.success(t("guestPendingFavoriteCompareToast"));
            break;
          case "compare_existing":
            toast.info(t("guestPendingFavoriteCompareExistingToast"));
            break;
        }
        if (result.navigateHref) {
          router.push(result.navigateHref);
        }
      } finally {
        executingPendingRef.current = false;
      }
    })();
  }, [
    applyPendingFavoriteIntent,
    favoriteKeys,
    favoritesLoadStatus,
    identity,
    markFavorited,
    router,
    t,
    userId,
  ]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadCatalog() {
      try {
        const catalogUrl = excludeNsfwForNextSession
          ? "/api/blind-test/catalog?excludeNsfw=1"
          : "/api/blind-test/catalog";
        const response = await fetch(catalogUrl, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("catalog_request_failed");
        const payload: unknown = await response.json();
        if (!isBlindCatalogResponse(payload)) {
          throw new Error("catalog_invalid_payload");
        }
        if (cancelled) return;
        catalogRef.current = payload;
        setCatalog(payload);
        setCatalogStatus("ready");
        if (
          !shouldShowSessionNsfwToggle({
            isAuthenticated: payload.is_authenticated,
            globalShowNsfw: payload.global_show_nsfw,
            nsfwEnabled: payload.nsfw_enabled,
          })
        ) {
          setExcludeNsfwForNextSession(false);
        }
      } catch {
        if (cancelled) return;
        catalogRef.current = null;
        setCatalog(null);
        setCatalogStatus("error");
      }
    }

    void loadCatalog();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [catalogReloadKey, excludeNsfwForNextSession]);

  function persistInProgress(
    nextFlow: BlindPickingFlowState,
    options?: { resetSession?: boolean },
  ): void {
    if (isBlindFlowRevealed(nextFlow)) return;
    let sessionId = sessionIdRef.current;
    let createdAt = sessionCreatedAtRef.current;
    if (!sessionId || options?.resetSession) {
      sessionId = createBlindSessionId();
      createdAt = Date.now();
      sessionIdRef.current = sessionId;
      sessionCreatedAtRef.current = createdAt;
    }
    const now = Date.now();
    const record = createPersistedInProgressFromFlow({
      sessionId,
      createdAt: createdAt ?? now,
      updatedAt: now,
      excludeNsfwInSession: excludeNsfwInSessionRef.current,
      flow: nextFlow,
    });
    const result = saveInProgressSession(identityRef.current, record);
    if (!result.storageAvailable) {
      setStorageAvailable(false);
    }
    if (result.ok) {
      setSavedInProgress(result.record);
    }
  }

  const requestDraw = useCallback(
    async (
      state: BlindSessionState,
      groupIndex: number,
    ): Promise<DrawOutcome> => {
      const requestSeq = drawRequestSeqRef.current + 1;
      drawRequestSeqRef.current = requestSeq;
      const excludeNsfwInSession = Boolean(
        state.exclude_nsfw_in_session ?? excludeNsfwInSessionRef.current,
      );
      const body = buildBlindDrawRequest(state, groupIndex, {
        excludeNsfwInSession,
      });

      try {
        const response = await fetch("/api/blind-test/draw", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify(body),
        });
        if (requestSeq !== drawRequestSeqRef.current) {
          return { status: "stale" };
        }
        if (!response.ok) return { status: "error" };
        const payload: unknown = await response.json();
        if (requestSeq !== drawRequestSeqRef.current) {
          return { status: "stale" };
        }
        const draw = parseBlindDrawResponse(payload);
        if (!draw) return { status: "error" };

        syncAppliedDrawVisibility(
          draw.viewer_variant,
          draw.exhausted,
          excludeNsfwInSession,
        );

        return { status: "ok", draw };
      } catch {
        if (requestSeq !== drawRequestSeqRef.current) {
          return { status: "stale" };
        }
        return { status: "error" };
      }
    },
    [syncAppliedDrawVisibility],
  );

  const redrawCurrentGroup = useCallback(
    async (session: BlindSessionState) => {
      setIsDrawing(true);
      setErrorMessage(null);
      clearNetworkError();
      const outcome = await requestDraw(session, session.submissions.length);
      if (outcome.status === "stale") return;
      if (outcome.status === "error") {
        setErrorMessage(t("drawError"));
        setIsDrawing(false);
        return;
      }
      const base = flowRef.current;
      if (outcome.draw.exhausted) {
        commitFlow(applyExhaustedDraw(base));
        clearSlotLoadStates();
      } else {
        commitFlow(applyDrawnGroup(base, outcome.draw.group));
        initializeSlotLoadStates(outcome.draw.group, 0);
      }
      setIsDrawing(false);
    },
    [
      clearNetworkError,
      clearSlotLoadStates,
      commitFlow,
      initializeSlotLoadStates,
      requestDraw,
      t,
    ],
  );

  function setSlotRetryOffset(slotIndex: number, offset: number) {
    const next = {
      ...slotRetryBaseOffsetRef.current,
      [slotIndex]: offset,
    };
    slotRetryBaseOffsetRef.current = next;
    setSlotRetryBaseOffset(next);
  }

  function handleSlotImageLoaded(slotIndex: number, stableKey: string) {
    const current = slotLoadStatesRef.current;
    const next = markSlotImageLoaded(current, slotIndex, stableKey);
    if (next !== current) {
      updateSlotLoadStates(next);
    }
  }

  function handleRetrySlotImage(slotIndex: number, stableKey: string) {
    if (isDrawing || isRevealing) return;
    if (isBlindFlowRevealed(flowRef.current)) return;
    const state = slotLoadStatesRef.current[slotIndex];
    if (!state || state.stable_key !== stableKey || state.status !== "failed") {
      return;
    }
    const offsets = slotRetryBaseOffsetRef.current;
    setSlotRetryOffset(slotIndex, (offsets[slotIndex] ?? 0) + 1);
    updateSlotLoadStates({
      ...slotLoadStatesRef.current,
      [slotIndex]: {
        ...state,
        status: "loading",
        retry_count: 0,
      },
    });
  }

  function runSlotReplacement(
    slotIndex: number,
    stableKey: string,
  ): Promise<void> {
    const epoch = sessionEpochRef.current;
    const task = replaceQueueRef.current.then(async () => {
      if (sessionEpochRef.current !== epoch) return;
      const startFlow = flowRef.current;
      const group = startFlow.current_group;
      if (!group || isBlindFlowRevealed(startFlow)) return;
      const storedState = slotLoadStatesRef.current[slotIndex];
      if (!storedState || storedState.stable_key !== stableKey) return;

      updateSlotLoadStates({
        ...slotLoadStatesRef.current,
        [slotIndex]: {
          ...storedState,
          status: "replacing",
        },
      });
      addExcludedBadImageKeys([stableKey]);

      let conflictRetryCount = 0;
      const extraKeepStyleKeys = new Set<string>();
      for (;;) {
        if (sessionEpochRef.current !== epoch) return;
        const latestFlow = flowRef.current;
        if (isBlindFlowRevealed(latestFlow)) return;
        const latestGroup = latestFlow.current_group;
        if (
          !latestGroup ||
          latestGroup.group_index !== group.group_index
        ) {
          return;
        }
        const latestState = slotLoadStatesRef.current[slotIndex];
        if (!latestState || latestState.stable_key !== stableKey) return;

        const excludeNsfwInSession = Boolean(
          latestFlow.session.exclude_nsfw_in_session ??
            excludeNsfwInSessionRef.current,
        );
        const body = buildReplaceSlotRequest(
          latestFlow.session,
          latestGroup,
          slotIndex,
          [...excludedBadImageKeysRef.current],
          {
            excludeNsfwInSession,
            extraKeepStyleKeys: [...extraKeepStyleKeys],
          },
        );
        const response = await postBlindReplaceSlotRequest(body);
        if (sessionEpochRef.current !== epoch) return;
        const afterFlow = flowRef.current;
        if (isBlindFlowRevealed(afterFlow)) return;
        const afterGroup = afterFlow.current_group;
        if (
          !afterGroup ||
          afterGroup.group_index !== group.group_index
        ) {
          return;
        }
        const afterState = slotLoadStatesRef.current[slotIndex];
        if (!afterState || afterState.stable_key !== stableKey) return;

        if (!response) {
          updateSlotLoadStates(
            markSlotImageFailed(
              slotLoadStatesRef.current,
              slotIndex,
              stableKey,
            ),
          );
          setNetworkError({
            context: "replace_slot",
            slotIndex,
            stableKey,
          });
          return;
        }

        if (response.replaced) {
          const replacement = response.candidate;
          if (
            isReplacementConflictingWithGroup(
              replacement,
              afterGroup,
              slotIndex,
            )
          ) {
            addExcludedBadImageKeys([
              serializeStableImageId(replacement.stable_id),
            ]);
            const parsedReplacement = parseComboId(replacement.combo_id);
            if (parsedReplacement) {
              extraKeepStyleKeys.add(parsedReplacement.styleKey);
            }
            if (conflictRetryCount < MAX_REPLACEMENT_CONFLICT_RETRIES) {
              conflictRetryCount += 1;
              continue;
            }
            await degradeToWholeGroupRedraw(slotIndex, stableKey, epoch);
            return;
          }

          const updatedGroup = applyReplacedCandidateToGroup(
            afterGroup,
            slotIndex,
            replacement,
          );
          const nextSelected = preserveSelectionAfterSlotReplace(
            afterFlow.selected_slots,
            slotIndex,
          );
          const nextFlow: BlindPickingFlowState = {
            ...afterFlow,
            current_group: updatedGroup,
            selected_slots: nextSelected,
          };
          syncAppliedDrawVisibility(
            response.viewer_variant,
            false,
            excludeNsfwInSession,
          );
          commitFlow(nextFlow);
          persistInProgress(nextFlow);
          updateSlotLoadStates(
            resetSlotLoadStateForCandidate(
              slotLoadStatesRef.current,
              replacement,
            ),
          );
          setSlotRetryOffset(slotIndex, 0);
          setNetworkError((previous) =>
            previous?.context === "replace_slot" &&
            previous.slotIndex === slotIndex
              ? null
              : previous,
          );
          const entry = preloadRef.current;
          if (
            entry &&
            entry.status === "ready" &&
            entry.outcome?.kind === "group" &&
            doesGroupConflictWithCandidates(entry.outcome.group, updatedGroup)
          ) {
            preloadRef.current = null;
            preloadGenerationRef.current += 1;
          }
          return;
        }

        await degradeToWholeGroupRedraw(slotIndex, stableKey, epoch);
        return;
      }
    });
    replaceQueueRef.current = task.catch(() => undefined);
    return task;
  }

  async function degradeToWholeGroupRedraw(
    slotIndex: number,
    stableKey: string,
    epoch: number,
  ) {
    const snapshot = flowRef.current;
    const group = snapshot.current_group;
    if (!group || isBlindFlowRevealed(snapshot)) return;
    const groupIndex = group.group_index;
    const excludeNsfwInSession = Boolean(
      snapshot.session.exclude_nsfw_in_session ??
        excludeNsfwInSessionRef.current,
    );
    setIsDrawing(true);
    setErrorMessage(null);
    setNetworkError(null);
    clearPreload();
    const outcome = await loadNextGroupPipeline({
      session: snapshot.session,
      activeGroup: group,
      nextGroupIndex: groupIndex,
      initialExcludedKeys: [...excludedBadImageKeysRef.current],
      excludeNsfwInSession,
      onExcludeKeys: addExcludedBadImageKeys,
    });
    if (sessionEpochRef.current !== epoch) return;
    const latestFlow = flowRef.current;
    if (isBlindFlowRevealed(latestFlow)) {
      setIsDrawing(false);
      return;
    }
    const latestGroup = latestFlow.current_group;
    if (!latestGroup || latestGroup.group_index !== groupIndex) {
      setIsDrawing(false);
      return;
    }

    if (outcome.kind === "network_error") {
      setIsDrawing(false);
      updateSlotLoadStates(
        markSlotImageFailed(slotLoadStatesRef.current, slotIndex, stableKey),
      );
      setNetworkError({
        context: "replace_slot",
        slotIndex,
        stableKey,
      });
      return;
    }
    if (outcome.kind === "exhausted") {
      syncAppliedDrawVisibility(
        outcome.viewerVariant,
        true,
        excludeNsfwInSession,
      );
      const nextFlow = applyExhaustedDraw(latestFlow);
      sessionEpochRef.current += 1;
      commitFlow(nextFlow);
      persistInProgress(nextFlow);
      clearSlotLoadStates();
      setNetworkError(null);
      setIsDrawing(false);
      return;
    }
    syncAppliedDrawVisibility(
      outcome.viewerVariant,
      false,
      excludeNsfwInSession,
    );
    const nextFlow = applyDrawnGroup(latestFlow, outcome.group);
    sessionEpochRef.current += 1;
    commitFlow(nextFlow);
    persistInProgress(nextFlow);
    initializeSlotLoadStates(outcome.group, outcome.imageRetryAttempt);
    setNetworkError(null);
    setIsDrawing(false);
  }

  function handleSlotImageError(slotIndex: number, stableKey: string) {
    const currentFlow = flowRef.current;
    if (isBlindFlowRevealed(currentFlow) || !currentFlow.current_group) return;
    const currentStates = slotLoadStatesRef.current;
    const decision = decideSlotImageError(
      currentStates,
      slotIndex,
      stableKey,
    );
    if (decision.action === "ignore") return;
    if (decision.action === "retry") {
      updateSlotLoadStates(decision.nextStates);
      return;
    }
    if (currentFlow.is_editing_previous) {
      updateSlotLoadStates(
        markSlotImageFailed(decision.nextStates, slotIndex, stableKey),
      );
      return;
    }
    updateSlotLoadStates(decision.nextStates);
    addExcludedBadImageKeys([stableKey]);
    void runSlotReplacement(slotIndex, stableKey);
  }

  async function loadFreshNextGroup(
    baseFlow: BlindPickingFlowState,
    nextGroupIndex: number,
  ): Promise<NextGroupLoadOutcome> {
    clearPreload();
    const excludeNsfwInSession = Boolean(
      baseFlow.session.exclude_nsfw_in_session ??
        excludeNsfwInSessionRef.current,
    );
    return loadNextGroupPipeline({
      session: baseFlow.session,
      activeGroup: null,
      nextGroupIndex,
      initialExcludedKeys: [...excludedBadImageKeysRef.current],
      excludeNsfwInSession,
      onExcludeKeys: addExcludedBadImageKeys,
    });
  }

  function commitNextGroupOutcome(
    baseFlow: BlindPickingFlowState,
    outcome: NextGroupLoadOutcome,
    options: { inviteTriggered: boolean },
  ) {
    const excludeNsfwInSession = Boolean(
      baseFlow.session.exclude_nsfw_in_session ??
        excludeNsfwInSessionRef.current,
    );
    if (outcome.kind === "group") {
      syncAppliedDrawVisibility(
        outcome.viewerVariant,
        false,
        excludeNsfwInSession,
      );
      const nextFlow = applyDrawnGroup(baseFlow, outcome.group);
      commitFlow(nextFlow);
      persistInProgress(nextFlow);
      initializeSlotLoadStates(outcome.group, outcome.imageRetryAttempt);
      setNetworkError(null);
    } else if (outcome.kind === "exhausted") {
      syncAppliedDrawVisibility(
        outcome.viewerVariant,
        true,
        excludeNsfwInSession,
      );
      const nextFlow = applyExhaustedDraw(baseFlow);
      commitFlow(nextFlow);
      persistInProgress(nextFlow);
      clearSlotLoadStates();
      setNetworkError(null);
    } else {
      currentGroupVisibilityRef.current = null;
      stashedGroupVisibilityRef.current = null;
      commitFlow(baseFlow);
      persistInProgress(baseFlow);
      clearSlotLoadStates();
      setNetworkError({
        context: "next_group",
        inviteTriggered: options.inviteTriggered,
      });
    }
    setIsDrawing(false);
  }

  async function handleRetryNetwork() {
    const error = networkError;
    if (!error || isDrawing || isRevealing) return;
    setErrorMessage(null);
    if (error.context === "replace_slot") {
      const currentFlow = flowRef.current;
      if (isBlindFlowRevealed(currentFlow) || !currentFlow.current_group) {
        setNetworkError(null);
        return;
      }
      const candidate = currentFlow.current_group.candidates.find(
        (item) => item.slot_index === error.slotIndex,
      );
      if (
        !candidate ||
        serializeStableImageId(candidate.stable_id) !== error.stableKey
      ) {
        setNetworkError(null);
        return;
      }
      setNetworkError(null);
      await runSlotReplacement(error.slotIndex, error.stableKey);
      return;
    }

    const { inviteTriggered } = error;
    const epoch = sessionEpochRef.current + 1;
    sessionEpochRef.current = epoch;
    setNetworkError(null);
    setIsDrawing(true);
    const baseFlow = flowRef.current;
    const nextGroupIndex = baseFlow.session.submissions.length;
    const outcome = await loadFreshNextGroup(baseFlow, nextGroupIndex);
    if (sessionEpochRef.current !== epoch) return;
    commitNextGroupOutcome(baseFlow, outcome, { inviteTriggered });
    if (outcome.kind === "network_error") {
      setPhase("picking");
      return;
    }
    if (inviteTriggered) {
      if (outcome.kind === "exhausted") {
        setSummaryReason("exhausted");
      } else {
        setSummaryReason("invite");
      }
      setPhase("summary");
    }
  }

  useEffect(() => {
    if (userId === lastUserIdRef.current && showNsfw === lastShowNsfwRef.current) {
      return;
    }
    lastUserIdRef.current = userId;
    lastShowNsfwRef.current = showNsfw;

    queueMicrotask(() => {
      setCatalogReloadKey((key) => key + 1);
      if (!userId || !showNsfw || !nsfwEnabled) {
        setExcludeNsfwForNextSession(false);
      }
    });

    const currentFlow = flowRef.current;
    const nextVisibility = resolveBlindVisibility({
      isAuthenticated: userId !== null,
      globalShowNsfw: showNsfw,
      nsfwEnabled,
      excludeNsfwInSession: Boolean(currentFlow.session.exclude_nsfw_in_session),
    });
    const previousVisibility =
      lastKnownVisibilityRef.current ??
      catalogRef.current?.viewer_variant ??
      "public";
    lastKnownVisibilityRef.current = nextVisibility;

    const hasActiveSession =
      !isBlindFlowRevealed(currentFlow) &&
      (currentFlow.current_group !== null ||
        currentFlow.stashed_next_group !== null ||
        currentFlow.exhausted ||
        phase === "picking" ||
        phase === "summary");
    if (!hasActiveSession) {
      clearPreload();
      return;
    }

    const reconciled = reconcileFlowForVisibilityChange(currentFlow, {
      previousVisibility,
      nextVisibility,
      currentGroupVisibility: currentGroupVisibilityRef.current,
      stashedGroupVisibility: stashedGroupVisibilityRef.current,
    });
    if (reconciled.droppedStashedNextGroup) {
      stashedGroupVisibilityRef.current = null;
    }
    if (reconciled.droppedCurrentGroup) {
      currentGroupVisibilityRef.current = null;
    }
    drawRequestSeqRef.current += 1;
    clearPreload();
    const needsRedraw =
      phase === "picking" &&
      (reconciled.droppedCurrentGroup || reconciled.clearedExhausted);
    if (
      reconciled.droppedCurrentGroup ||
      reconciled.clearedExhausted ||
      reconciled.nextFlow.current_group === null
    ) {
      clearSlotLoadStates();
      clearNetworkError();
    }
    if (reconciled.droppedCurrentGroup || reconciled.clearedExhausted) {
      sessionEpochRef.current += 1;
    }
    commitFlow(reconciled.nextFlow);

    if (needsRedraw) {
      void redrawCurrentGroup(reconciled.nextFlow.session);
    }
  }, [
    clearNetworkError,
    clearPreload,
    clearSlotLoadStates,
    commitFlow,
    nsfwEnabled,
    phase,
    redrawCurrentGroup,
    showNsfw,
    userId,
  ]);

  function handleRetryCatalog() {
    setCatalogStatus("loading");
    setErrorMessage(null);
    setCatalogReloadKey((key) => key + 1);
  }

  const showSessionNsfwToggle =
    catalog !== null &&
    shouldShowSessionNsfwToggle({
      isAuthenticated: catalog.is_authenticated,
      globalShowNsfw: catalog.global_show_nsfw,
      nsfwEnabled: catalog.nsfw_enabled,
    });

  async function startSession(
    mode: BlindTestMode,
    targetRunDir: string | null,
  ) {
    if (isDrawing || isRevealing || isResuming) return;
    setIsDrawing(true);
    setErrorMessage(null);
    setResumeError(null);
    setResumeNotice(null);
    setNetworkError(null);
    clearPreload();
    excludedBadImageKeysRef.current = [];
    clearSlotLoadStates();
    const epoch = sessionEpochRef.current + 1;
    sessionEpochRef.current = epoch;
    clearGuestRevealHandoff();
    updateCurrentRevealedRecord(null);

    const sessionExcludeNsfw =
      showSessionNsfwToggle && excludeNsfwForNextSession;
    const freshFlow = createInitialPickingFlow(
      mode,
      mode === "model" ? targetRunDir : null,
      { excludeNsfwInSession: sessionExcludeNsfw },
    );
    currentGroupVisibilityRef.current = null;
    stashedGroupVisibilityRef.current = null;
    lastSubmittedGroupVisibilityRef.current = null;
    commitFlow(freshFlow);
    setResults([]);
    setCompletedGroups(0);
    setSummaryReason("manual");
    excludeNsfwInSessionRef.current = sessionExcludeNsfw;

    const outcome = await requestDraw(freshFlow.session, 0);
    if (sessionEpochRef.current !== epoch || outcome.status === "stale") return;
    if (outcome.status === "error") {
      setErrorMessage(t("drawError"));
      setIsDrawing(false);
      return;
    }
    const draw = outcome.draw;

    const nextFlow = draw.exhausted
      ? applyExhaustedDraw(freshFlow)
      : applyDrawnGroup(freshFlow, draw.group);
    commitFlow(nextFlow);
    if (draw.exhausted) {
      clearSlotLoadStates();
    } else {
      initializeSlotLoadStates(draw.group, 0);
    }
    persistInProgress(nextFlow, { resetSession: true });
    setPhase("picking");
    setIsDrawing(false);
  }

  function handleStartFree() {
    void startSession("free", null);
  }

  function handleStartModel(targetRunDir: string) {
    void startSession("model", targetRunDir);
  }

  function handleRequireLoginForAction(
    action: BlindResultProtectedAction,
    combo: BlindRevealedCombo,
  ) {
    const probe = probeBlindStorageAvailability();
    if (!probe.available) {
      setStorageAvailable(false);
      setStorageLoginDialog({ triggerKind: action, targetCombo: combo });
      return;
    }

    const staged = stageGuestFavoriteIntent({
      styleKey: combo.style_key,
      label: resolveStyleFavoriteLabel(combo),
      action,
      revealedResult:
        currentRevealedOwnerRef.current === "guest"
          ? currentRevealedRecordRef.current
          : null,
    });
    if (staged.status === "storage_unavailable") {
      setStorageAvailable(false);
      setStorageLoginDialog({ triggerKind: action, targetCombo: combo });
      return;
    }

    applyPendingFavoriteIntent(staged.intent);
    setLoginDialogOpen(true);
  }

  function handleGuestResultLogin() {
    const probe = probeBlindStorageAvailability();
    if (!probe.available) {
      setStorageAvailable(false);
      setStorageLoginDialog({ triggerKind: "login", targetCombo: null });
      return;
    }

    const record =
      currentRevealedOwnerRef.current === "guest"
        ? currentRevealedRecordRef.current
        : null;
    if (record !== null) {
      const staged = stageGuestResultHandoff(record);
      if (staged.status === "storage_unavailable") {
        setStorageAvailable(false);
        setStorageLoginDialog({ triggerKind: "login", targetCombo: null });
        return;
      }
    }
    setLoginDialogOpen(true);
  }

  function handleClearPendingFavoriteIntent() {
    clearGuestPendingFavoriteIntent();
    applyPendingFavoriteIntent(null);
  }

  function handleToggleSlot(slotIndex: number) {
    const currentFlow = flowRef.current;
    if (isBlindFlowRevealed(currentFlow) || isDrawing || isRevealing) return;
    const slotState = slotLoadStatesRef.current[slotIndex];
    if (!slotState || slotState.status !== "loaded") return;
    const nextFlow = togglePickingSlot(currentFlow, slotIndex);
    commitFlow(nextFlow);
    persistInProgress(nextFlow);
  }

  async function handleSubmitGroup(action: BlindGroupSubmissionAction) {
    const currentFlow = flowRef.current;
    const submittedGroup = currentFlow.current_group;
    if (
      isBlindFlowRevealed(currentFlow) ||
      !submittedGroup ||
      isDrawing ||
      isRevealing
    ) {
      return;
    }
    if (!isGroupCompletelyDisplayed(submittedGroup, slotLoadStatesRef.current)) {
      return;
    }

    const submittedGroupVisibility =
      currentGroupVisibilityRef.current ?? lastKnownVisibilityRef.current;
    const commit = commitCurrentGroup(currentFlow, action);
    if (commit.nextFlow === currentFlow) return;

    if (!commit.needsDraw) {
      setErrorMessage(null);
      setNetworkError(null);
      lastSubmittedGroupVisibilityRef.current = submittedGroupVisibility;
      if (
        currentFlow.stashed_next_group !== null &&
        commit.nextFlow.current_group === currentFlow.stashed_next_group
      ) {
        currentGroupVisibilityRef.current =
          stashedGroupVisibilityRef.current ?? lastKnownVisibilityRef.current;
      } else if (commit.nextFlow.exhausted) {
        currentGroupVisibilityRef.current = null;
      }
      stashedGroupVisibilityRef.current = null;
      commitFlow(commit.nextFlow);
      persistInProgress(commit.nextFlow);
      if (commit.nextFlow.current_group) {
        initializeSlotLoadStates(commit.nextFlow.current_group, 0);
      } else {
        clearSlotLoadStates();
      }
      return;
    }

    const epoch = sessionEpochRef.current + 1;
    sessionEpochRef.current = epoch;
    setIsDrawing(true);
    setErrorMessage(null);
    setNetworkError(null);
    const baseFlow = commit.nextFlow;
    lastSubmittedGroupVisibilityRef.current = submittedGroupVisibility;
    stashedGroupVisibilityRef.current = null;
    currentGroupVisibilityRef.current = null;
    commitFlow(baseFlow);
    persistInProgress(baseFlow);
    clearSlotLoadStates();

    let outcome: NextGroupLoadOutcome;
    const entry = preloadRef.current;
    if (entry && entry.nextGroupIndex === commit.nextGroupIndex) {
      if (entry.status === "ready" && entry.outcome) {
        outcome = entry.outcome;
        if (preloadRef.current === entry) clearPreload();
        if (outcome.kind === "network_error") {
          outcome = await loadFreshNextGroup(baseFlow, commit.nextGroupIndex);
        } else if (
          outcome.kind === "group" &&
          doesGroupConflictWithCandidates(outcome.group, submittedGroup)
        ) {
          outcome = await loadFreshNextGroup(baseFlow, commit.nextGroupIndex);
        }
      } else {
        outcome = await entry.promise;
        if (preloadRef.current === entry) clearPreload();
        if (
          outcome.kind === "group" &&
          doesGroupConflictWithCandidates(outcome.group, submittedGroup)
        ) {
          outcome = await loadFreshNextGroup(baseFlow, commit.nextGroupIndex);
        }
      }
    } else {
      outcome = await loadFreshNextGroup(baseFlow, commit.nextGroupIndex);
    }

    if (sessionEpochRef.current !== epoch) return;
    if (outcome.kind === "network_error") {
      commitNextGroupOutcome(baseFlow, outcome, {
        inviteTriggered: commit.shouldTriggerInvite,
      });
      setPhase("picking");
      return;
    }

    commitNextGroupOutcome(baseFlow, outcome, {
      inviteTriggered: commit.shouldTriggerInvite,
    });
    if (commit.shouldTriggerInvite) {
      if (outcome.kind === "exhausted") {
        setSummaryReason("exhausted");
      } else {
        setSummaryReason("invite");
      }
      setPhase("summary");
    }
  }

  function handleRollback() {
    const currentFlow = flowRef.current;
    if (isBlindFlowRevealed(currentFlow) || isDrawing || isRevealing) return;
    const nextFlow = rollbackToPreviousGroup(currentFlow);
    if (nextFlow === currentFlow) return;
    stashedGroupVisibilityRef.current =
      currentGroupVisibilityRef.current ?? lastKnownVisibilityRef.current;
    currentGroupVisibilityRef.current =
      lastSubmittedGroupVisibilityRef.current ?? lastKnownVisibilityRef.current;
    setErrorMessage(null);
    setNetworkError(null);
    clearPreload();
    sessionEpochRef.current += 1;
    commitFlow(nextFlow);
    persistInProgress(nextFlow);
    if (nextFlow.current_group) {
      initializeSlotLoadStates(nextFlow.current_group, 0);
    } else {
      clearSlotLoadStates();
    }
  }

  function handleOpenSummary() {
    const currentFlow = flowRef.current;
    if (isBlindFlowRevealed(currentFlow) || isDrawing || isRevealing) {
      return;
    }
    setErrorMessage(null);
    const inviteTriggered =
      networkError?.context === "next_group" && networkError.inviteTriggered;
    setSummaryReason(
      currentFlow.exhausted
        ? "exhausted"
        : inviteTriggered
          ? "invite"
          : "manual",
    );
    setPhase("summary");
  }

  async function handleContinueFromSummary() {
    const currentFlow = flowRef.current;
    if (
      isBlindFlowRevealed(currentFlow) ||
      currentFlow.exhausted ||
      isDrawing ||
      isRevealing
    ) {
      return;
    }
    setErrorMessage(null);

    if (currentFlow.current_group) {
      persistInProgress(currentFlow);
      setPhase("picking");
      return;
    }

    const epoch = sessionEpochRef.current + 1;
    sessionEpochRef.current = epoch;
    setNetworkError(null);
    setIsDrawing(true);
    const nextGroupIndex = currentFlow.session.submissions.length;
    const outcome = await loadFreshNextGroup(currentFlow, nextGroupIndex);
    if (sessionEpochRef.current !== epoch) return;
    const inviteTriggered = summaryReason === "invite";
    commitNextGroupOutcome(currentFlow, outcome, { inviteTriggered });
    if (outcome.kind === "group") {
      setPhase("picking");
      return;
    }
    if (outcome.kind === "exhausted") {
      setSummaryReason("exhausted");
      setPhase("summary");
      return;
    }
    setPhase("picking");
  }

  async function handleConfirmReveal() {
    const currentFlow = flowRef.current;
    if (
      phase !== "summary" ||
      isBlindFlowRevealed(currentFlow) ||
      isRevealing ||
      isDrawing
    ) {
      return;
    }
    setIsRevealing(true);
    setErrorMessage(null);

    const combos = aggregateBlindResults(currentFlow.session.submissions);
    const groupsSubmitted = countEffectiveSubmissions(
      currentFlow.session.submissions,
    );
    const sessionExcludeNsfw = Boolean(
      currentFlow.session.exclude_nsfw_in_session ??
        excludeNsfwInSessionRef.current,
    );
    const body: BlindRevealRequest = {
      combos,
      exclude_nsfw_in_session: sessionExcludeNsfw,
    };

    try {
      const response = await fetch("/api/blind-test/reveal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("reveal_request_failed");
      const payload: unknown = await response.json();
      const parsed = parseBlindRevealResponse(payload);
      if (!parsed) throw new Error("reveal_invalid_payload");
      clearPreload();
      sessionEpochRef.current += 1;
      setNetworkError(null);
      clearSlotLoadStates();
      const anonymousSummary = computeBlindAnonymousSummary(
        currentFlow.session.submissions,
      );
      const record = createPersistedRevealedResult({
        sessionId: sessionIdRef.current ?? createBlindSessionId(),
        mode: currentFlow.session.mode,
        targetRunDir: currentFlow.session.target_run_dir,
        excludeNsfwInSession: sessionExcludeNsfw,
        completedGroupsCount: anonymousSummary.completed_groups_count,
        effectiveGroupsCount: groupsSubmitted,
        viewedImagesCount: anonymousSummary.viewed_images_count,
        combos,
      });
      setResults(parsed.results);
      setCompletedGroups(groupsSubmitted);
      commitFlow(lockBlindFlowAsRevealed(flowRef.current));
      setPhase("results");
      updateCurrentRevealedRecord(
        record,
        getBlindStorageIdentitySegment(identityRef.current),
      );
      const saveResult = saveLastRevealedResult(identityRef.current, record);
      if (!saveResult.storageAvailable) {
        setStorageAvailable(false);
      }
      if (saveResult.ok) {
        setSavedInProgress(null);
        setSavedLastRevealed(saveResult.record);
      } else if (!saveResult.storageAvailable) {
        setSavedInProgress(null);
      }
    } catch {
      setErrorMessage(t("revealError"));
    } finally {
      setIsRevealing(false);
    }
  }

  async function handleResumeInProgress() {
    if (!savedInProgress || isResuming || isDrawing || isRevealing) return;
    setIsResuming(true);
    setErrorMessage(null);
    setResumeError(null);
    setResumeNotice(null);
    setNetworkError(null);
    clearPreload();
    excludedBadImageKeysRef.current = [];
    clearSlotLoadStates();
    const epoch = sessionEpochRef.current + 1;
    sessionEpochRef.current = epoch;
    clearGuestRevealHandoff();
    updateCurrentRevealedRecord(null);

    const record = savedInProgress;
    try {
      const images = collectPersistedStableIds(record);
      const imagesByKey = new Map<string, BlindCandidateImage>();
      let resolvedViewerVariant: BlindViewerVisibility | null = null;

      if (images.length > 0) {
        try {
          const response = await fetch("/api/blind-test/resolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({
              images,
              exclude_nsfw_in_session: record.exclude_nsfw_in_session,
            }),
          });
          if (!response.ok) throw new Error("resolve_request_failed");
          const payload: unknown = await response.json();
          if (!isBlindResolveResponse(payload)) {
            throw new Error("resolve_invalid_payload");
          }
          resolvedViewerVariant = payload.viewer_variant;
          for (const item of payload.items) {
            if (item.status === "available") {
              imagesByKey.set(
                serializeStableImageId(item.stable_id),
                item.image,
              );
            }
          }
        } catch {
          setResumeError(t("resumeError"));
          return;
        }
      }
      if (sessionEpochRef.current !== epoch) return;

      const rebuiltCurrent = rebuildPersistedGroup(
        record.current_group,
        imagesByKey,
      );
      const rebuiltLast = rebuildPersistedGroup(
        record.last_submitted_group,
        imagesByKey,
      );
      const rebuiltStashed = rebuildPersistedGroup(
        record.stashed_next_group,
        imagesByKey,
      );

      sessionIdRef.current = record.session_id;
      sessionCreatedAtRef.current = record.created_at;
      excludeNsfwInSessionRef.current = record.exclude_nsfw_in_session;

      if (resolvedViewerVariant !== null) {
        lastKnownVisibilityRef.current = resolvedViewerVariant;
      }
      const resolvedVisibility =
        resolvedViewerVariant ??
        lastKnownVisibilityRef.current ??
        catalogRef.current?.viewer_variant ??
        "public";
      lastSubmittedGroupVisibilityRef.current = rebuiltLast
        ? resolvedVisibility
        : null;
      currentGroupVisibilityRef.current = null;
      stashedGroupVisibilityRef.current = rebuiltStashed
        ? resolvedVisibility
        : null;

      const baseFlow: BlindPickingFlowState = {
        session: {
          ...record.session,
          exclude_nsfw_in_session: record.exclude_nsfw_in_session,
        },
        current_group: null,
        selected_slots: [],
        exhausted: false,
        last_submitted_group: rebuiltLast,
        is_editing_previous: false,
        stashed_next_group: rebuiltStashed,
        stashed_exhausted: record.stashed_exhausted,
        status: "picking",
        handled_invite_milestones: [...record.handled_invite_milestones],
      };

      if (record.current_group === null) {
        if (record.exhausted) {
          const nextFlow: BlindPickingFlowState = {
            ...baseFlow,
            current_group: null,
            selected_slots: [],
            exhausted: true,
            last_submitted_group: rebuiltLast,
            is_editing_previous: false,
            stashed_next_group: null,
            stashed_exhausted: false,
          };
          currentGroupVisibilityRef.current = null;
          stashedGroupVisibilityRef.current = null;
          commitFlow(nextFlow);
          clearSlotLoadStates();
          setPhase("picking");
          return;
        }

        const outcome = await requestDraw(
          baseFlow.session,
          baseFlow.session.submissions.length,
        );
        if (sessionEpochRef.current !== epoch || outcome.status === "stale") {
          return;
        }
        if (outcome.status === "error") {
          setResumeError(t("resumeError"));
          return;
        }
        const draw = outcome.draw;
        const nextFlow = draw.exhausted
          ? applyExhaustedDraw(baseFlow)
          : applyDrawnGroup(baseFlow, draw.group);
        commitFlow(nextFlow);
        persistInProgress(nextFlow);
        if (draw.exhausted) {
          clearSlotLoadStates();
        } else {
          initializeSlotLoadStates(draw.group, 0);
        }
        setPhase("picking");
        return;
      }

      if (rebuiltCurrent) {
        const nextFlow: BlindPickingFlowState = {
          ...baseFlow,
          current_group: rebuiltCurrent,
          selected_slots: [...record.selected_slots],
          exhausted: record.exhausted,
          last_submitted_group: rebuiltLast,
          is_editing_previous: record.is_editing_previous,
          stashed_next_group: rebuiltStashed,
          stashed_exhausted: record.stashed_exhausted,
        };
        currentGroupVisibilityRef.current = resolvedVisibility;
        commitFlow(nextFlow);
        initializeSlotLoadStates(rebuiltCurrent, 0);
        setPhase("picking");
        return;
      }

      // 当前未提交候选有图失效：保留已提交历史，退出编辑态后按当前权限复用暂存组或重抽
      setResumeNotice(t("resumeRedrawnNotice"));

      if (rebuiltStashed) {
        const nextFlow: BlindPickingFlowState = {
          ...baseFlow,
          current_group: rebuiltStashed,
          selected_slots: [],
          exhausted: false,
          last_submitted_group: rebuiltLast,
          is_editing_previous: false,
          stashed_next_group: null,
          stashed_exhausted: false,
        };
        currentGroupVisibilityRef.current = resolvedVisibility;
        stashedGroupVisibilityRef.current = null;
        commitFlow(nextFlow);
        initializeSlotLoadStates(rebuiltStashed, 0);
        persistInProgress(nextFlow);
        setPhase("picking");
        return;
      }

      if (record.is_editing_previous && record.stashed_exhausted) {
        const nextFlow: BlindPickingFlowState = {
          ...baseFlow,
          current_group: null,
          selected_slots: [],
          exhausted: true,
          last_submitted_group: rebuiltLast,
          is_editing_previous: false,
          stashed_next_group: null,
          stashed_exhausted: false,
        };
        currentGroupVisibilityRef.current = null;
        stashedGroupVisibilityRef.current = null;
        commitFlow(nextFlow);
        clearSlotLoadStates();
        persistInProgress(nextFlow);
        setPhase("picking");
        return;
      }

      const outcome = await requestDraw(
        baseFlow.session,
        baseFlow.session.submissions.length,
      );
      if (sessionEpochRef.current !== epoch || outcome.status === "stale") {
        return;
      }
      if (outcome.status === "error") {
        setResumeNotice(null);
        setResumeError(t("resumeError"));
        return;
      }
      const draw = outcome.draw;
      const nextFlow = draw.exhausted
        ? applyExhaustedDraw(baseFlow)
        : applyDrawnGroup(baseFlow, draw.group);
      commitFlow(nextFlow);
      persistInProgress(nextFlow);
      if (draw.exhausted) {
        clearSlotLoadStates();
      } else {
        initializeSlotLoadStates(draw.group, 0);
      }
      setPhase("picking");
    } finally {
      setIsResuming(false);
    }
  }

  async function handleViewLastRevealed() {
    if (!savedLastRevealed || isResuming || isDrawing || isRevealing) return;
    setIsResuming(true);
    setErrorMessage(null);
    setResumeError(null);
    setResumeNotice(null);

    const record = savedLastRevealed;
    try {
      const body: BlindRevealRequest = {
        combos: record.combos,
        exclude_nsfw_in_session: record.exclude_nsfw_in_session,
      };
      const response = await fetch("/api/blind-test/reveal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("reveal_request_failed");
      const payload: unknown = await response.json();
      const parsed = parseBlindRevealResponse(payload);
      if (!parsed) throw new Error("reveal_invalid_payload");
      clearPreload();
      sessionEpochRef.current += 1;
      setNetworkError(null);
      clearSlotLoadStates();
      setResults(parsed.results);
      setCompletedGroups(record.effective_groups_count);
      commitFlow(
        lockBlindFlowAsRevealed(
          createInitialPickingFlow(record.mode, record.target_run_dir),
        ),
      );
      setSummaryReason("manual");
      setPhase("results");
      updateCurrentRevealedRecord(
        record,
        getBlindStorageIdentitySegment(identityRef.current),
      );
    } catch {
      setResumeError(t("revealError"));
    } finally {
      setIsResuming(false);
    }
  }

  function handleExitToStart() {
    if (isDrawing || isRevealing || isResuming) return;
    setErrorMessage(null);
    setNetworkError(null);
    setExcludeNsfwForNextSession(false);
    clearPreload();
    sessionEpochRef.current += 1;
    if (flowRef.current.status === "picking") {
      persistInProgress(flowRef.current);
    }
    clearSlotLoadStates();
    const snapshot = loadBlindStorageSnapshot(identityRef.current);
    setStorageAvailable(snapshot.storageAvailable);
    setSavedInProgress(snapshot.inProgress);
    setSavedLastRevealed(snapshot.lastRevealed);
    setResumeNotice(null);
    setResumeError(null);
    setPhase("start");
  }

  function handleDeleteInProgress() {
    const result = deleteInProgressSession(identityRef.current);
    if (!result.storageAvailable) {
      setStorageAvailable(false);
    }
    setSavedInProgress(null);
    setResumeError(null);
  }

  function handleDeleteRevealed() {
    clearGuestRevealHandoff();
    updateCurrentRevealedRecord(null);
    const result = deleteLastRevealedResult(identityRef.current);
    if (!result.storageAvailable) {
      setStorageAvailable(false);
    }
    setSavedLastRevealed(null);
    setResumeError(null);
  }

  function handleRestart() {
    sessionEpochRef.current += 1;
    clearPreload();
    excludedBadImageKeysRef.current = [];
    clearSlotLoadStates();
    setNetworkError(null);
    drawRequestSeqRef.current += 1;
    currentGroupVisibilityRef.current = null;
    stashedGroupVisibilityRef.current = null;
    lastSubmittedGroupVisibilityRef.current = null;
    setExcludeNsfwForNextSession(false);
    clearGuestRevealHandoff();
    updateCurrentRevealedRecord(null);
    setPhase("start");
    setSummaryReason("manual");
    commitFlow(createInitialPickingFlow("free"));
    setResults([]);
    setCompletedGroups(0);
    setErrorMessage(null);
    setResumeNotice(null);
    setResumeError(null);
    setIsDrawing(false);
    setIsRevealing(false);
    setIsModelPickerOpen(false);
    setSelectedModelRunDir(null);
    setIsResuming(false);
    sessionIdRef.current = null;
    sessionCreatedAtRef.current = null;
    excludeNsfwInSessionRef.current = false;
    const snapshot = loadBlindStorageSnapshot(identityRef.current);
    setStorageAvailable(snapshot.storageAvailable);
    setSavedInProgress(snapshot.inProgress);
    setSavedLastRevealed(snapshot.lastRevealed);
    setStorageReady(true);
    setLoadedIdentityKey(identityKey);
  }

  useEffect(() => {
    if (
      phase !== "picking" ||
      networkError ||
      isDrawing ||
      isRevealing ||
      flow.exhausted ||
      !flow.current_group ||
      flow.is_editing_previous
    ) {
      return;
    }
    const nextGroupIndex = flow.session.submissions.length + 1;
    const currentGroup = flow.current_group;
    const existing = preloadRef.current;
    if (existing && existing.nextGroupIndex === nextGroupIndex) {
      if (existing.status === "loading") return;
      if (
        existing.outcome?.kind === "group" &&
        doesGroupConflictWithCandidates(existing.outcome.group, currentGroup)
      ) {
        preloadRef.current = null;
        preloadGenerationRef.current += 1;
      } else {
        return;
      }
    }
    const generation = preloadGenerationRef.current + 1;
    preloadGenerationRef.current = generation;
    const entry: PreloadEntry = {
      nextGroupIndex,
      generation,
      status: "loading",
      promise: Promise.resolve({ kind: "network_error" }),
    };
    entry.promise = loadNextGroupPipeline({
      session: flow.session,
      activeGroup: currentGroup,
      nextGroupIndex,
      initialExcludedKeys: [...excludedBadImageKeysRef.current],
      excludeNsfwInSession: Boolean(
        flow.session.exclude_nsfw_in_session ??
          excludeNsfwInSessionRef.current,
      ),
      onExcludeKeys: (keys) => {
        const existingKeys = new Set(excludedBadImageKeysRef.current);
        for (const key of keys) existingKeys.add(key);
        excludedBadImageKeysRef.current = [...existingKeys];
      },
    }).then((outcome) => {
      if (preloadRef.current === entry) {
        entry.status = "ready";
        entry.outcome = outcome;
      }
      return outcome;
    });
    preloadRef.current = entry;
  }, [
    phase,
    networkError,
    isDrawing,
    isRevealing,
    flow.current_group,
    flow.exhausted,
    flow.is_editing_previous,
    flow.session,
  ]);

  const canStart =
    catalogStatus === "ready" && catalog !== null && catalog.can_start;
  const summary = computeBlindAnonymousSummary(flow.session.submissions);
  const isRevealed = isBlindFlowRevealed(flow);
  const catalogModels = catalog?.models ?? [];
  const effectiveSelectedRunDir =
    selectedModelRunDir !== null &&
    catalogModels.some((model) => model.run_dir === selectedModelRunDir)
      ? selectedModelRunDir
      : null;
  const resumeSlotReady = storageReady && loadedIdentityKey === identityKey;

  const resumeSlot: ReactNode = resumeSlotReady ? (
    <>
      {!storageAvailable ? (
        <p
          role="status"
          data-testid="blind-test-storage-unavailable-notice"
          className="border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm leading-relaxed text-foreground"
        >
          {t("storageUnavailableNotice")}
        </p>
      ) : (
        <>
          {savedInProgress ? (
            <Card
              data-testid="blind-test-resume-in-progress"
              className="gap-0 border border-border/60 p-0"
            >
              <CardHeader className="gap-2 border-b border-border/40 px-4 py-4">
                <CardTitle className="text-base font-semibold">
                  {t("resumeInProgressTitle")}
                </CardTitle>
                <CardDescription className="text-sm leading-relaxed">
                  {t("resumeInProgressMeta", {
                    count: savedInProgress.session.submissions.length,
                  })}
                </CardDescription>
                <span
                  data-testid="blind-test-resume-progress"
                  className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground"
                >
                  {savedInProgress.exhausted
                    ? t("resumeSessionProgressExhausted", {
                        groups: savedInProgress.session.submissions.length,
                      })
                    : t("resumeSessionProgress", {
                        current:
                          (savedInProgress.current_group?.group_index ?? 0) +
                          1,
                        count: savedInProgress.selected_slots.length,
                      })}
                </span>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2 px-4 py-4">
                <Button
                  type="button"
                  size="lg"
                  className="min-h-11 px-5"
                  data-testid="blind-test-resume-btn"
                  disabled={isResuming || isDrawing || isRevealing}
                  onClick={() => void handleResumeInProgress()}
                >
                  {isResuming
                    ? t("resumingButton")
                    : t("resumeInProgressButton")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="min-h-11 px-5"
                  data-testid="blind-test-delete-progress-btn"
                  disabled={isResuming}
                  onClick={handleDeleteInProgress}
                >
                  {t("deleteInProgressButton")}
                </Button>
              </CardContent>
            </Card>
          ) : null}
          {savedLastRevealed ? (
            <Card
              data-testid="blind-test-resume-revealed"
              className="gap-0 border border-border/60 p-0"
            >
              <CardHeader className="gap-2 border-b border-border/40 px-4 py-4">
                <CardTitle className="text-base font-semibold">
                  {t("resumeRevealedTitle")}
                </CardTitle>
                <CardDescription className="text-sm leading-relaxed">
                  {t("resumeRevealedMeta", {
                    groups: savedLastRevealed.effective_groups_count,
                    count: savedLastRevealed.combos.length,
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2 px-4 py-4">
                <Button
                  type="button"
                  size="lg"
                  className="min-h-11 px-5"
                  data-testid="blind-test-view-last-revealed-btn"
                  disabled={isResuming || isDrawing || isRevealing}
                  onClick={() => void handleViewLastRevealed()}
                >
                  {isResuming
                    ? t("resumingButton")
                    : t("viewLastRevealedButton")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="min-h-11 px-5"
                  data-testid="blind-test-delete-revealed-btn"
                  disabled={isResuming}
                  onClick={handleDeleteRevealed}
                >
                  {t("deleteRevealedButton")}
                </Button>
              </CardContent>
            </Card>
          ) : null}
          <p
            data-testid="blind-test-local-only-note"
            className="text-xs leading-relaxed text-muted-foreground"
          >
            {t("localOnlyNote")}
          </p>
        </>
      )}
      {resumeError ? (
        <p
          role="alert"
          data-testid="blind-test-resume-error"
          className="text-xs text-destructive"
        >
          {resumeError}
        </p>
      ) : null}
    </>
  ) : null;

  const guestBannerSlot: ReactNode =
    phase === "results" && !isAuthenticated ? (
      <div className="flex flex-col gap-3">
        {pendingFavoriteIntent ? (
          <section
            role="status"
            data-testid="blind-test-pending-favorite-banner"
            className="flex flex-col gap-3 border border-primary/40 bg-primary/5 px-4 py-3"
          >
            <p className="text-sm leading-relaxed text-foreground">
              {t("guestPendingFavoriteBanner")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                className="min-h-11 px-3 md:min-h-9"
                data-testid="blind-test-pending-login-btn"
                onClick={handleGuestResultLogin}
              >
                {t("guestPendingLoginButton")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 px-3 md:min-h-9"
                data-testid="blind-test-clear-pending-btn"
                onClick={handleClearPendingFavoriteIntent}
              >
                {t("guestPendingClearButton")}
              </Button>
            </div>
          </section>
        ) : null}
        <section
          data-testid="blind-test-guest-login-banner"
          className="flex flex-col gap-3 border border-border/60 bg-muted/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm leading-relaxed text-muted-foreground">
            {storageAvailable
              ? t("guestLoginBannerAvailable")
              : t("guestLoginBannerUnavailable")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 shrink-0 px-3 md:min-h-9"
            data-testid="blind-test-guest-login-btn"
            onClick={handleGuestResultLogin}
          >
            {storageAvailable
              ? t("guestLoginButton")
              : t("guestLoginContinueButton")}
          </Button>
        </section>
      </div>
    ) : null;

  return (
    <main
      data-testid="blind-test-page"
      className={cn(
        "relative h-full min-h-0 overflow-x-hidden",
        phase === "picking"
          ? "flex flex-col overflow-hidden"
          : "overflow-y-auto",
      )}
    >
      <div
        className={cn(
          phase === "picking"
            ? "mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 sm:px-4 sm:pt-[max(0.75rem,env(safe-area-inset-top))] sm:pb-3 md:px-6 md:pt-[max(1rem,env(safe-area-inset-top))] md:pb-4"
            : "mx-auto flex w-full max-w-6xl flex-col px-4 py-6 md:px-8 md:py-10",
        )}
      >
        {phase === "picking" && (!storageAvailable || resumeNotice) ? (
          <div className="mb-2 flex shrink-0 flex-col gap-1.5">
            {!storageAvailable ? (
              <p
                role="status"
                data-testid="blind-test-storage-unavailable-notice"
                className="border border-destructive/40 bg-destructive/5 px-3 py-1.5 text-xs leading-relaxed text-foreground"
              >
                {t("storageUnavailableNotice")}
              </p>
            ) : null}
            {resumeNotice ? (
              <p
                role="status"
                data-testid="blind-test-resume-notice"
                className="border border-border/60 bg-muted/10 px-3 py-1.5 text-xs leading-relaxed text-foreground"
              >
                {resumeNotice}
              </p>
            ) : null}
          </div>
        ) : null}
        {phase === "summary" && !storageAvailable ? (
          <p
            role="status"
            data-testid="blind-test-storage-unavailable-notice"
            className="mb-4 border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm leading-relaxed text-foreground"
          >
            {t("storageUnavailableNotice")}
          </p>
        ) : null}
        {phase === "start" ? (
          <BlindTestStart
            status={catalogStatus}
            canStart={canStart}
            isStarting={isDrawing || isResuming}
            errorMessage={errorMessage}
            onStart={handleStartFree}
            onRetryCatalog={handleRetryCatalog}
            resumeSlot={resumeSlot}
            optionsSlot={
              catalogStatus === "ready" && catalogModels.length > 0 ? (
                <BlindTestModelSelector
                  models={catalogModels}
                  selectedRunDir={effectiveSelectedRunDir}
                  open={isModelPickerOpen}
                  isStarting={isDrawing}
                  onOpenChange={setIsModelPickerOpen}
                  onSelectModel={setSelectedModelRunDir}
                  onStartModel={handleStartModel}
                />
              ) : undefined
            }
            sessionScopeSlot={
              catalogStatus === "ready" && showSessionNsfwToggle ? (
                <BlindTestSessionScope
                  checked={excludeNsfwForNextSession}
                  disabled={isDrawing}
                  onCheckedChange={setExcludeNsfwForNextSession}
                />
              ) : undefined
            }
          />
        ) : null}
        {phase === "picking" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <BlindTestStage
              currentGroup={flow.current_group}
              exhausted={flow.exhausted}
              selectedSlots={flow.selected_slots}
              isDrawing={isDrawing}
              isRevealing={isRevealing}
              isEditingPrevious={flow.is_editing_previous}
              canRollback={canRollbackPreviousGroup(flow)}
              errorMessage={errorMessage}
              networkError={networkError}
              completedGroupsCount={flow.session.submissions.length}
              slotLoadStates={slotLoadStates}
              slotRetryBaseOffset={slotRetryBaseOffset}
              onToggleSlot={handleToggleSlot}
              onSubmit={handleSubmitGroup}
              onRollback={handleRollback}
              onReveal={handleOpenSummary}
              onExit={handleExitToStart}
              onRetryNetwork={handleRetryNetwork}
              onEarlySettle={handleOpenSummary}
              onImageLoaded={handleSlotImageLoaded}
              onImageError={handleSlotImageError}
              onRetrySlotImage={handleRetrySlotImage}
            />
          </div>
        ) : null}
        {phase === "summary" ? (
          <BlindTestSummary
            summary={summary}
            reason={summaryReason}
            canContinue={!flow.exhausted && !isRevealed}
            isRevealing={isRevealing}
            errorMessage={errorMessage}
            onContinue={handleContinueFromSummary}
            onConfirmReveal={handleConfirmReveal}
            onRestart={handleRestart}
          />
        ) : null}
        {phase === "results" ? (
          <BlindTestResults
            results={results}
            groupsCount={completedGroups}
            storageUnavailable={!storageAvailable}
            guestBannerSlot={guestBannerSlot}
            onRestart={handleRestart}
            renderCardActions={(combo) => (
              <BlindTestResultActions
                combo={combo}
                isAuthenticated={isAuthenticated}
                isFavorited={isComboFavorited(favoriteKeys, combo)}
                isFavoritesLoading={isFavoritesLoading}
                isPending={pendingKeys.has(combo.style_key)}
                isComparing={comparingKeys.has(combo.style_key)}
                pendingIntentAction={
                  !isAuthenticated &&
                  pendingFavoriteIntent?.style_key === combo.style_key
                    ? pendingFavoriteIntent.action
                    : null
                }
                onToggleFavorite={toggleFavorite}
                onFavoriteAndCompare={favoriteAndCompare}
                onRequireLoginForAction={handleRequireLoginForAction}
              />
            )}
          />
        ) : null}
      </div>
      <AuthLoginDialog
        open={loginDialogOpen}
        onOpenChange={setLoginDialogOpen}
      />
      <BlindTestStorageLoginDialog
        open={storageLoginDialog !== null}
        onOpenChange={(open) => {
          if (!open) setStorageLoginDialog(null);
        }}
        triggerKind={storageLoginDialog?.triggerKind ?? "login"}
        targetCombo={storageLoginDialog?.targetCombo ?? null}
        allResults={results}
        onContinueLogin={() => setLoginDialogOpen(true)}
      />
    </main>
  );
}
