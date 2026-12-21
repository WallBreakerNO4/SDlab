"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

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
  rollbackToPreviousGroup,
  togglePickingSlot,
} from "@/lib/blind-test/session";
import {
  isBlindCandidateCard,
  isStableImageId,
  type BlindCandidateCard,
  type BlindCatalogResponse,
  type BlindDrawRequest,
  type BlindDrawResponse,
  type BlindGroup,
  type BlindGroupSubmissionAction,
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
} from "@/lib/blind-test/types";

import { cn } from "@/lib/utils";

import { BlindTestModelSelector } from "./blind-test-model-selector";
import { BlindTestResults } from "./blind-test-results";
import { BlindTestStage } from "./blind-test-stage";
import { BlindTestStart } from "./blind-test-start";
import { BlindTestSummary } from "./blind-test-summary";

type BlindTestPhase = "start" | "picking" | "summary" | "results";
type CatalogStatus = "loading" | "ready" | "error";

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
    (value.unavailable === undefined || typeof value.unavailable === "boolean")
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

export function BlindTestClient() {
  const t = useTranslations("blindTest");

  const [phase, setPhase] = useState<BlindTestPhase>("start");
  const [summaryReason, setSummaryReason] =
    useState<BlindSummaryReason>("manual");
  const [flow, setFlow] = useState(() => createInitialPickingFlow("free"));
  const [results, setResults] = useState<BlindRevealedCombo[]>([]);
  const [completedGroups, setCompletedGroups] = useState(0);
  const [catalog, setCatalog] = useState<BlindCatalogResponse | null>(null);
  const [catalogStatus, setCatalogStatus] = useState<CatalogStatus>("loading");
  const [catalogReloadKey, setCatalogReloadKey] = useState(0);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isRevealing, setIsRevealing] = useState(false);
  const [isModelPickerOpen, setIsModelPickerOpen] = useState(false);
  const [selectedModelRunDir, setSelectedModelRunDir] = useState<string | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadCatalog() {
      try {
        const response = await fetch("/api/blind-test/catalog", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("catalog_request_failed");
        const payload: unknown = await response.json();
        if (!isBlindCatalogResponse(payload)) {
          throw new Error("catalog_invalid_payload");
        }
        if (cancelled) return;
        setCatalog(payload);
        setCatalogStatus("ready");
      } catch {
        if (cancelled) return;
        setCatalog(null);
        setCatalogStatus("error");
      }
    }

    void loadCatalog();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [catalogReloadKey]);

  async function requestDraw(
    state: BlindSessionState,
    groupIndex: number,
  ): Promise<BlindDrawResponse | null> {
    const body: BlindDrawRequest = {
      mode: state.mode,
      target_run_dir: state.target_run_dir,
      shown_image_keys: state.shown_image_keys,
      shown_style_keys: state.shown_style_keys,
      shown_subject_keys: state.shown_subject_keys,
      last_subject_key: state.last_subject_key,
      model_appearances: state.model_appearances,
      group_index: groupIndex,
    };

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

  function handleRetryCatalog() {
    setCatalogStatus("loading");
    setErrorMessage(null);
    setCatalogReloadKey((key) => key + 1);
  }

  async function startSession(
    mode: BlindTestMode,
    targetRunDir: string | null,
  ) {
    if (isDrawing || isRevealing) return;
    setIsDrawing(true);
    setErrorMessage(null);

    const freshFlow = createInitialPickingFlow(
      mode,
      mode === "model" ? targetRunDir : null,
    );
    setFlow(freshFlow);
    setResults([]);
    setCompletedGroups(0);
    setSummaryReason("manual");

    const draw = await requestDraw(freshFlow.session, 0);
    if (!draw) {
      setErrorMessage(t("drawError"));
      setIsDrawing(false);
      return;
    }

    setFlow(
      draw.exhausted
        ? applyExhaustedDraw(freshFlow)
        : applyDrawnGroup(freshFlow, draw.group),
    );
    setPhase("picking");
    setIsDrawing(false);
  }

  function handleStartFree() {
    void startSession("free", null);
  }

  function handleStartModel(targetRunDir: string) {
    void startSession("model", targetRunDir);
  }

  function handleToggleSlot(slotIndex: number) {
    if (isBlindFlowRevealed(flow) || isDrawing || isRevealing) return;
    setFlow((current) => togglePickingSlot(current, slotIndex));
  }

  async function handleSubmitGroup(action: BlindGroupSubmissionAction) {
    if (
      isBlindFlowRevealed(flow) ||
      !flow.current_group ||
      isDrawing ||
      isRevealing
    ) {
      return;
    }

    const commit = commitCurrentGroup(flow, action);
    if (!commit.needsDraw) {
      setErrorMessage(null);
      setFlow(commit.nextFlow);
      return;
    }

    setIsDrawing(true);
    setErrorMessage(null);

    const draw = await requestDraw(
      commit.nextFlow.session,
      commit.nextGroupIndex,
    );
    if (!draw) {
      if (commit.shouldTriggerInvite) {
        setFlow(commit.nextFlow);
        setSummaryReason("invite");
        setErrorMessage(t("drawError"));
        setPhase("summary");
      } else {
        setErrorMessage(t("drawError"));
      }
      setIsDrawing(false);
      return;
    }

    if (commit.shouldTriggerInvite) {
      if (draw.exhausted) {
        setFlow(applyExhaustedDraw(commit.nextFlow));
        setSummaryReason("exhausted");
      } else {
        setFlow(applyDrawnGroup(commit.nextFlow, draw.group));
        setSummaryReason("invite");
      }
      setPhase("summary");
      setIsDrawing(false);
      return;
    }

    setFlow(
      draw.exhausted
        ? applyExhaustedDraw(commit.nextFlow)
        : applyDrawnGroup(commit.nextFlow, draw.group),
    );
    setIsDrawing(false);
  }

  function handleRollback() {
    if (isBlindFlowRevealed(flow) || isDrawing || isRevealing) return;
    setErrorMessage(null);
    setFlow((current) => rollbackToPreviousGroup(current));
  }

  function handleOpenSummary() {
    if (
      isBlindFlowRevealed(flow) ||
      isDrawing ||
      isRevealing
    ) {
      return;
    }
    setErrorMessage(null);
    setSummaryReason(flow.exhausted ? "exhausted" : "manual");
    setPhase("summary");
  }

  async function handleContinueFromSummary() {
    if (
      isBlindFlowRevealed(flow) ||
      flow.exhausted ||
      isDrawing ||
      isRevealing
    ) {
      return;
    }
    setErrorMessage(null);

    if (flow.current_group) {
      setPhase("picking");
      return;
    }

    setIsDrawing(true);
    const draw = await requestDraw(
      flow.session,
      flow.session.submissions.length,
    );
    if (!draw) {
      setErrorMessage(t("drawError"));
      setIsDrawing(false);
      return;
    }

    if (draw.exhausted) {
      setFlow((current) => applyExhaustedDraw(current));
      setSummaryReason("exhausted");
    } else {
      setFlow((current) => applyDrawnGroup(current, draw.group));
      setPhase("picking");
    }
    setIsDrawing(false);
  }

  async function handleConfirmReveal() {
    if (
      phase !== "summary" ||
      isBlindFlowRevealed(flow) ||
      isRevealing ||
      isDrawing
    ) {
      return;
    }
    setIsRevealing(true);
    setErrorMessage(null);

    const combos = aggregateBlindResults(flow.session.submissions);
    const groupsSubmitted = countEffectiveSubmissions(
      flow.session.submissions,
    );
    const body: BlindRevealRequest = { combos };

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
      setFlow((current) => lockBlindFlowAsRevealed(current));
      setPhase("results");
    } catch {
      setErrorMessage(t("revealError"));
    } finally {
      setIsRevealing(false);
    }
  }

  function handleRestart() {
    setPhase("start");
    setSummaryReason("manual");
    setFlow(createInitialPickingFlow("free"));
    setResults([]);
    setCompletedGroups(0);
    setErrorMessage(null);
    setIsDrawing(false);
    setIsRevealing(false);
    setIsModelPickerOpen(false);
    setSelectedModelRunDir(null);
  }

  function handleExitPicking() {
    if (isBlindFlowRevealed(flow) || isDrawing || isRevealing) return;
    setErrorMessage(null);
    setPhase("start");
  }

  function handleResumePicking() {
    if (isBlindFlowRevealed(flow) || isDrawing || isRevealing) return;
    setErrorMessage(null);
    setPhase("picking");
  }

  const canStart =
    catalogStatus === "ready" && catalog !== null && catalog.can_start;
  const summary = computeBlindAnonymousSummary(flow.session.submissions);
  const isRevealed = isBlindFlowRevealed(flow);
  const hasResumableProgress =
    !isRevealed && (flow.current_group !== null || flow.exhausted);
  const resumeProgressText = flow.exhausted
    ? t("resumeSessionProgressExhausted", {
        groups: flow.session.submissions.length,
      })
    : t("resumeSessionProgress", {
        current: (flow.current_group?.group_index ?? 0) + 1,
        count: flow.selected_slots.length,
      });
  const catalogModels = catalog?.models ?? [];
  const effectiveSelectedRunDir =
    selectedModelRunDir !== null &&
    catalogModels.some((model) => model.run_dir === selectedModelRunDir)
      ? selectedModelRunDir
      : null;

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
        {phase === "start" ? (
          <BlindTestStart
            status={catalogStatus}
            canStart={canStart}
            isStarting={isDrawing}
            errorMessage={errorMessage}
            onStart={handleStartFree}
            onRetryCatalog={handleRetryCatalog}
            resumeSlot={
              hasResumableProgress ? (
                <div className="flex flex-col gap-3 border border-border/60 bg-card/60 p-4 text-left">
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium text-foreground">
                      {t("resumeSessionTitle")}
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {t("resumeSessionDescription")}
                    </p>
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {resumeProgressText}
                  </span>
                  <div>
                    <Button
                      type="button"
                      size="lg"
                      className="min-h-11 px-5 font-mono text-xs uppercase tracking-[0.15em]"
                      data-testid="blind-test-resume-btn"
                      onClick={handleResumePicking}
                    >
                      {t("resumeSessionButton")}
                    </Button>
                  </div>
                </div>
              ) : undefined
            }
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
          />
        ) : null}
        {phase === "picking" ? (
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
            onExit={handleExitPicking}
          />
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
            onRestart={handleRestart}
          />
        ) : null}
      </div>
    </main>
  );
}
