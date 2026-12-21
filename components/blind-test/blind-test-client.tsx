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
import {
  isComboFavorited,
  type BlindResultProtectedAction,
} from "@/lib/blind-test/result-actions";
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
  createPersistedInProgressFromFlow,
  createPersistedRevealedResult,
  deleteInProgressSession,
  deleteLastRevealedResult,
  getBlindStorageIdentitySegment,
  loadBlindStorageSnapshot,
  resolveBlindStorageIdentity,
  saveInProgressSession,
  saveLastRevealedResult,
  type PersistedBlindGroup,
  type PersistedBlindInProgressSession,
  type PersistedBlindRevealedResult,
} from "@/lib/blind-test/storage";
import {
  isBlindCandidateCard,
  isBlindResolveResponse,
  isStableImageId,
  serializeStableImageId,
  type BlindCandidateCard,
  type BlindCandidateImage,
  type BlindCatalogResponse,
  type BlindDrawResponse,
  type BlindGroup,
  type BlindGroupSubmissionAction,
  type BlindPickingFlowState,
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
import { BlindTestSummary } from "./blind-test-summary";
import { useBlindTestFavorites } from "./use-blind-test-favorites";

type BlindTestPhase = "start" | "picking" | "summary" | "results";
type CatalogStatus = "loading" | "ready" | "error";
type DrawOutcome =
  | { status: "ok"; draw: BlindDrawResponse }
  | { status: "stale" }
  | { status: "error" };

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

export function BlindTestClient() {
  const t = useTranslations("blindTest");
  const { user } = useAuth();
  const isAuthenticated = user !== null;
  const userId = user?.id ?? null;
  const { showNsfw, nsfwEnabled } = useUserPreferences();
  const {
    favoriteKeys,
    isLoading: isFavoritesLoading,
    pendingKeys,
    comparingKeys,
    toggleFavorite,
    favoriteAndCompare,
  } = useBlindTestFavorites();
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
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
  const sessionIdRef = useRef<string | null>(null);
  const sessionCreatedAtRef = useRef<number | null>(null);
  const excludeNsfwInSessionRef = useRef(false);

  useEffect(() => {
    identityRef.current = identity;
  }, [identity]);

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
    return () => {
      cancelled = true;
    };
  }, [identity, identityKey]);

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

        lastKnownVisibilityRef.current = draw.viewer_variant;
        currentGroupVisibilityRef.current = draw.exhausted
          ? null
          : draw.viewer_variant;

        const currentCatalog = catalogRef.current;
        if (
          currentCatalog &&
          draw.viewer_variant !== currentCatalog.viewer_variant
        ) {
          const sessionExcluded = excludeNsfwInSession;
          const expectedNarrowedVariant = resolveBlindVisibility({
            isAuthenticated: currentCatalog.is_authenticated,
            globalShowNsfw: currentCatalog.global_show_nsfw,
            nsfwEnabled: currentCatalog.nsfw_enabled,
            excludeNsfwInSession: true,
          });
          const isExpectedSessionNarrowing =
            sessionExcluded &&
            draw.viewer_variant === expectedNarrowedVariant &&
            expectedNarrowedVariant !== currentCatalog.viewer_variant;
          if (!isExpectedSessionNarrowing) {
            setCatalogReloadKey((key) => key + 1);
          }
        }

        return { status: "ok", draw };
      } catch {
        if (requestSeq !== drawRequestSeqRef.current) {
          return { status: "stale" };
        }
        return { status: "error" };
      }
    },
    [],
  );

  const redrawCurrentGroup = useCallback(
    async (session: BlindSessionState) => {
      setIsDrawing(true);
      setErrorMessage(null);
      const outcome = await requestDraw(session, session.submissions.length);
      if (outcome.status === "stale") return;
      if (outcome.status === "error") {
        setErrorMessage(t("drawError"));
        setIsDrawing(false);
        return;
      }
      const base = flowRef.current;
      commitFlow(
        outcome.draw.exhausted
          ? applyExhaustedDraw(base)
          : applyDrawnGroup(base, outcome.draw.group),
      );
      setIsDrawing(false);
    },
    [commitFlow, requestDraw, t],
  );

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
    if (!hasActiveSession) return;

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
    commitFlow(reconciled.nextFlow);

    if (
      phase === "picking" &&
      (reconciled.droppedCurrentGroup || reconciled.clearedExhausted)
    ) {
      void redrawCurrentGroup(reconciled.nextFlow.session);
    }
  }, [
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
    if (outcome.status === "stale") return;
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

  // T13 会在这里保留游客操作意图并在登录成功后自动续做；T12 先弹出登录框。
  function handleRequireLoginForAction(
    action: BlindResultProtectedAction,
    combo: BlindRevealedCombo,
  ) {
    void action;
    void combo;
    setLoginDialogOpen(true);
  }

  function handleToggleSlot(slotIndex: number) {
    const currentFlow = flowRef.current;
    if (isBlindFlowRevealed(currentFlow) || isDrawing || isRevealing) return;
    const nextFlow = togglePickingSlot(currentFlow, slotIndex);
    commitFlow(nextFlow);
    persistInProgress(nextFlow);
  }

  async function handleSubmitGroup(action: BlindGroupSubmissionAction) {
    const currentFlow = flowRef.current;
    if (
      isBlindFlowRevealed(currentFlow) ||
      !currentFlow.current_group ||
      isDrawing ||
      isRevealing
    ) {
      return;
    }

    const submittedGroupVisibility =
      currentGroupVisibilityRef.current ?? lastKnownVisibilityRef.current;
    const commit = commitCurrentGroup(currentFlow, action);
    if (commit.nextFlow === currentFlow) return;
    if (!commit.needsDraw) {
      setErrorMessage(null);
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
      return;
    }

    setIsDrawing(true);
    setErrorMessage(null);

    const outcome = await requestDraw(
      commit.nextFlow.session,
      commit.nextGroupIndex,
    );
    if (outcome.status === "stale") return;
    if (outcome.status === "error") {
      if (commit.shouldTriggerInvite) {
        lastSubmittedGroupVisibilityRef.current = submittedGroupVisibility;
        currentGroupVisibilityRef.current = null;
        stashedGroupVisibilityRef.current = null;
        commitFlow(commit.nextFlow);
        persistInProgress(commit.nextFlow);
        setSummaryReason("invite");
        setErrorMessage(t("drawError"));
        setPhase("summary");
      } else {
        setErrorMessage(t("drawError"));
      }
      setIsDrawing(false);
      return;
    }
    const draw = outcome.draw;
    lastSubmittedGroupVisibilityRef.current = submittedGroupVisibility;
    stashedGroupVisibilityRef.current = null;

    const nextFlow = draw.exhausted
      ? applyExhaustedDraw(commit.nextFlow)
      : applyDrawnGroup(commit.nextFlow, draw.group);
    commitFlow(nextFlow);
    persistInProgress(nextFlow);
    if (commit.shouldTriggerInvite) {
      setSummaryReason(draw.exhausted ? "exhausted" : "invite");
      setPhase("summary");
      setIsDrawing(false);
      return;
    }
    setIsDrawing(false);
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
    commitFlow(nextFlow);
    persistInProgress(nextFlow);
  }

  function handleOpenSummary() {
    const currentFlow = flowRef.current;
    if (
      isBlindFlowRevealed(currentFlow) ||
      isDrawing ||
      isRevealing
    ) {
      return;
    }
    setErrorMessage(null);
    setSummaryReason(currentFlow.exhausted ? "exhausted" : "manual");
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

    setIsDrawing(true);
    const outcome = await requestDraw(
      currentFlow.session,
      currentFlow.session.submissions.length,
    );
    if (outcome.status === "stale") return;
    if (outcome.status === "error") {
      setErrorMessage(t("drawError"));
      setIsDrawing(false);
      return;
    }
    const draw = outcome.draw;

    const base = flowRef.current;
    const nextFlow = draw.exhausted
      ? applyExhaustedDraw(base)
      : applyDrawnGroup(base, draw.group);
    commitFlow(nextFlow);
    persistInProgress(nextFlow);
    if (draw.exhausted) {
      setSummaryReason("exhausted");
    } else {
      setPhase("picking");
    }
    setIsDrawing(false);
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
      setResults(parsed.results);
      setCompletedGroups(groupsSubmitted);
      commitFlow(lockBlindFlowAsRevealed(flowRef.current));
      setPhase("results");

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
          setPhase("picking");
          return;
        }

        const outcome = await requestDraw(
          baseFlow.session,
          baseFlow.session.submissions.length,
        );
        if (outcome.status === "stale") return;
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
        persistInProgress(nextFlow);
        setPhase("picking");
        return;
      }

      const outcome = await requestDraw(
        baseFlow.session,
        baseFlow.session.submissions.length,
      );
      if (outcome.status === "stale") return;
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
      setResults(parsed.results);
      setCompletedGroups(record.effective_groups_count);
      commitFlow(
        lockBlindFlowAsRevealed(
          createInitialPickingFlow(record.mode, record.target_run_dir),
        ),
      );
      setSummaryReason("manual");
      setPhase("results");
    } catch {
      setResumeError(t("revealError"));
    } finally {
      setIsResuming(false);
    }
  }

  function handleExitToStart() {
    if (isDrawing || isRevealing || isResuming) return;
    setErrorMessage(null);
    setExcludeNsfwForNextSession(false);
    if (flow.status === "picking") {
      persistInProgress(flow);
    }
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
    const result = deleteLastRevealedResult(identityRef.current);
    if (!result.storageAvailable) {
      setStorageAvailable(false);
    }
    setSavedLastRevealed(null);
    setResumeError(null);
  }

  function handleRestart() {
    drawRequestSeqRef.current += 1;
    currentGroupVisibilityRef.current = null;
    stashedGroupVisibilityRef.current = null;
    lastSubmittedGroupVisibilityRef.current = null;
    setExcludeNsfwForNextSession(false);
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
            ? "mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col px-2 py-2 sm:px-4 sm:py-3 md:px-6 md:py-4"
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
              onToggleSlot={handleToggleSlot}
              onSubmit={handleSubmitGroup}
              onRollback={handleRollback}
              onReveal={handleOpenSummary}
              onExit={handleExitToStart}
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
            onRestart={handleRestart}
            renderCardActions={(combo) => (
              <BlindTestResultActions
                combo={combo}
                isAuthenticated={isAuthenticated}
                isFavorited={isComboFavorited(favoriteKeys, combo)}
                isFavoritesLoading={isFavoritesLoading}
                isPending={pendingKeys.has(combo.style_key)}
                isComparing={comparingKeys.has(combo.style_key)}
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
    </main>
  );
}
