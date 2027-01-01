import {
  buildGeminiPatchPrompt,
  extractEpisodeKeyframeSlots,
  resolveReferenceCandidates,
} from "./patchData.ts";
import {
  buildCharacterPatchPrompt,
  buildProjectAssetPatchPrompt,
  extractCharacterPatchSlots,
  extractProjectAssetPatchSlots,
  resolveCharacterRefCandidates,
  resolveProjectAssetRefCandidates,
} from "./patchEntityData.ts";
import {
  buildEpisodeSetupSteps,
  buildShotContinuityMap,
  resolveEpisodeSetupCandidates,
  type EpisodeSetupStep,
  type ShotContinuityContext,
} from "./patchSetup.ts";
import { loadEpisodeSetupState, saveEpisodeSetupState } from "./patchStorage.ts";
import { loadPatchQueue, savePatchQueue } from "./storage.ts";
import type {
  EpisodeKeyframeSlot,
  ReferenceImageCandidate,
  StoryloomCharacter,
  TargetMode,
} from "./types.ts";
import {
  executeConfirmedBackfill,
  handleAutoPatchLoop,
  handleGrabLatestAndConfirm,
  handleInjectEpisodeSetup,
  handleInjectToGemini,
} from "./patchPanel/actions.ts";
import {
  renderComposer as renderComposerDom,
  renderFrameList as renderFrameListDom,
  renderPreview as renderPreviewDom,
  renderTargetToolbar as renderTargetToolbarDom,
} from "./patchPanel/render.ts";
import {
  bindSetupPickerEvents,
  renderSetupCard as renderSetupCardDom,
  renderSetupPicker as renderSetupPickerDom,
} from "./patchPanel/renderSetup.ts";
import {
  getPatchPanelElements,
  type PatchPanelCallbacks,
  type PatchPanelContext,
  type PatchPanelHelpers,
  type PatchPanelState,
  type ResolvedRefs,
  type ResolvedSetupRefs,
} from "./patchPanel/types.ts";

export type { PatchPanelCallbacks, PatchPanelContext };

export function createPatchPanel(callbacks: PatchPanelCallbacks) {
  const els = getPatchPanelElements();

  const state: PatchPanelState = {
    ctx: {
      apiUrl: "",
      apiOnline: false,
      targetMode: "project",
      project: null,
      episodes: [],
      episodeId: "",
      episodeDetail: null,
      characters: [],
      characterId: "",
      projectAssets: [],
    },
    sceneId: "",
    slots: [],
    queueKeys: new Set<string>(),
    activeKey: "",
    lastAnchorKey: null,
    filterMode: "all",
    feedMode: "single",
    setupFed: false,
    setupExpanded: true,
    setupRefOverrides: new Map<string, boolean>(),
    setupCompletedSignatures: new Set<string>(),
    setupActiveStepIndex: 0,
    setupPickerOpen: false,
    refsExpanded: false,
    showSecondaryRefs: false,
    refOverrides: new Map<string, boolean>(),
    previewIndex: -1,
    isBusy: false,
    autoLoopAbort: null,
    // Captured right before injecting into Gemini so "grab latest" diffs accurately
    baselineImageKeys: null,
    pendingBackfill: null,
    previewBlobUrls: [],
  };

  function revokeBackfillBlobs(): void {
    for (const url of state.previewBlobUrls.splice(0)) {
      URL.revokeObjectURL(url);
    }
  }

  function setStatus(
    message: string,
    tone: "normal" | "success" | "error" = "normal",
  ): void {
    els.statusEl.textContent = message;
    els.statusEl.dataset.tone = tone;
    els.statusEl.hidden = !message;
  }

  function getTargetMode(): TargetMode {
    return state.ctx.targetMode ?? "project";
  }

  function getScopeKeyFromCtx(ctx: PatchPanelContext): string {
    const mode = ctx.targetMode ?? "project";
    if (mode === "project_assets") {
      return ctx.project?.id ? `pas:${ctx.project.id}` : "";
    }
    if (mode === "character") {
      return ctx.characterId ? `char:${ctx.characterId}` : "";
    }
    return ctx.episodeId;
  }

  function getScopeKey(): string {
    return getScopeKeyFromCtx(state.ctx);
  }

  function getActiveCharacter(): StoryloomCharacter | null {
    const id = state.ctx.characterId;
    if (!id) return state.ctx.characters[0] ?? null;
    return state.ctx.characters.find((c) => c.id === id) ?? state.ctx.characters[0] ?? null;
  }

  function getActiveSlot(): EpisodeKeyframeSlot | null {
    return state.slots.find((s) => s.key === state.activeKey) ?? state.slots[0] ?? null;
  }

  function getTargetSlots(): EpisodeKeyframeSlot[] {
    if (state.feedMode === "batch" && state.queueKeys.size > 0) {
      return state.slots.filter((s) => state.queueKeys.has(s.key));
    }
    const current = getActiveSlot();
    return current ? [current] : [];
  }

  function getResolvedSetupRefs(): ResolvedSetupRefs {
    if (getTargetMode() !== "project") {
      return { all: [], selected: [] };
    }
    const all = resolveEpisodeSetupCandidates({
      episode: state.ctx.episodeDetail,
      slots: state.slots,
      characters: state.ctx.characters,
      projectAssets: state.ctx.projectAssets,
      project: state.ctx.project,
      apiUrl: state.ctx.apiUrl,
    });
    const selected = all.filter((ref) => {
      const ov = state.setupRefOverrides.get(ref.id);
      return ov !== undefined ? ov : ref.defaultSelected;
    });
    return { all, selected };
  }

  function getSetupSteps(): EpisodeSetupStep[] {
    const { selected } = getResolvedSetupRefs();
    return buildEpisodeSetupSteps(selected);
  }

  function syncSetupSelectionChanged(): void {
    const { selected } = getResolvedSetupRefs();
    const steps = buildEpisodeSetupSteps(selected);
    const validSigs = steps
      .filter((s) => state.setupCompletedSignatures.has(s.signature))
      .map((s) => s.signature);
    const allDone = steps.length > 0 && validSigs.length === steps.length;
    state.setupFed = allDone;

    if (!allDone) {
      const current = steps[state.setupActiveStepIndex];
      if (!current || state.setupCompletedSignatures.has(current.signature)) {
        const firstIncomplete = steps.findIndex(
          (s) => !state.setupCompletedSignatures.has(s.signature),
        );
        state.setupActiveStepIndex = firstIncomplete >= 0 ? firstIncomplete : 0;
      }
    } else if (state.setupActiveStepIndex >= steps.length) {
      state.setupActiveStepIndex = Math.max(0, steps.length - 1);
    }

    if (state.ctx.episodeId && state.setupCompletedSignatures.size > 0) {
      void saveEpisodeSetupState(
        {
          episodeId: state.ctx.episodeId,
          chatId: state.ctx.chatId,
          tabId: state.ctx.tabId ?? undefined,
        },
        {
          refCount: selected.length,
          completedStepSignatures: validSigs,
          allDone,
        },
      );
    }

    helpers.renderSetupCard();
    if (state.setupPickerOpen) {
      helpers.renderSetupPicker();
    }
  }

  function openSetupPicker(): void {
    if (state.isBusy) return;
    state.setupPickerOpen = true;
    helpers.renderSetupPicker();
  }

  function closeSetupPicker(): void {
    state.setupPickerOpen = false;
    els.setupPickerModal.hidden = true;
  }

  function getContinuityMap(): Map<string, ShotContinuityContext> {
    if (getTargetMode() !== "project") {
      return new Map();
    }
    const { selected } = getResolvedSetupRefs();
    return buildShotContinuityMap({
      slots: state.slots,
      projectAssets: state.ctx.projectAssets,
      setupRefs: selected,
    });
  }

  function getResolvedRefsForSlots(
    targetSlots: readonly EpisodeKeyframeSlot[],
    extra?: { freshRealPhotoUrl?: string },
  ): ResolvedRefs {
    const mode = getTargetMode();
    const all =
      mode === "project_assets"
        ? resolveProjectAssetRefCandidates({ targetSlots })
        : mode === "character"
          ? resolveCharacterRefCandidates({
              targetSlots,
              character: getActiveCharacter(),
              apiUrl: state.ctx.apiUrl,
              freshRealPhotoUrl: extra?.freshRealPhotoUrl,
            })
          : resolveReferenceCandidates({
              targetSlots,
              characters: state.ctx.characters,
              projectAssets: state.ctx.projectAssets,
              project: state.ctx.project,
              apiUrl: state.ctx.apiUrl,
            });
    const selected = all.filter((ref) => {
      const ov = state.refOverrides.get(ref.id);
      return ov !== undefined ? ov : ref.defaultSelected;
    });
    const hasSecondary = all.some((r) => r.isSecondary);
    return { all, selected, hasSecondary };
  }

  function getResolvedRefs(): ResolvedRefs {
    return getResolvedRefsForSlots(getTargetSlots());
  }

  function buildPromptForSlots(
    slots: readonly EpisodeKeyframeSlot[],
    selectedRefs: readonly ReferenceImageCandidate[],
    refineNote: string,
  ): string {
    const mode = getTargetMode();
    if (mode === "project_assets") {
      return buildProjectAssetPatchPrompt({
        slots,
        selectedRefs,
        project: state.ctx.project,
        refineNote,
      });
    }
    if (mode === "character") {
      return buildCharacterPatchPrompt({
        slots,
        selectedRefs,
        character: getActiveCharacter(),
        refineNote,
      });
    }
    const continuityMap = getContinuityMap();
    return buildGeminiPatchPrompt({
      slots,
      selectedRefs,
      refineNote,
      continuity: slots.length === 1 ? continuityMap.get(slots[0]!.key) : undefined,
      continuityBySlotKey: continuityMap,
    });
  }

  async function persistQueue(): Promise<void> {
    const ordered = state.slots
      .filter((s) => state.queueKeys.has(s.key))
      .map((s) => s.key);
    await savePatchQueue(getScopeKey(), ordered);
  }

  async function notifyMutated(): Promise<void> {
    const mode = getTargetMode();
    if (mode === "project_assets") {
      if (callbacks.onProjectAssetsMutated) {
        await callbacks.onProjectAssetsMutated();
      } else {
        await callbacks.onEpisodeMutated();
      }
      return;
    }
    if (mode === "character") {
      if (callbacks.onCharacterMutated) {
        await callbacks.onCharacterMutated();
      } else {
        await callbacks.onEpisodeMutated();
      }
      return;
    }
    await callbacks.onEpisodeMutated();
  }

  function openPreview(index: number): void {
    if (index < 0 || index >= state.slots.length) return;
    state.previewIndex = index;
    els.previewModal.hidden = false;
    renderPreviewDom(els, state, helpers);
  }

  function closePreview(): void {
    state.previewIndex = -1;
    els.previewModal.hidden = true;
  }

  function closeBackfillModal(): void {
    els.backfillModal.hidden = true;
    state.pendingBackfill = null;
    revokeBackfillBlobs();
  }

  const helpers: PatchPanelHelpers = {
    setStatus,
    getTargetMode,
    onSelectScene: (nextSceneId: string) => {
      state.sceneId = nextSceneId;
      state.slots = state.ctx.episodeDetail
        ? extractEpisodeKeyframeSlots({
            episode: state.ctx.episodeDetail,
            apiUrl: state.ctx.apiUrl,
            sceneId: state.sceneId || undefined,
            characters: state.ctx.characters,
            project: state.ctx.project,
          })
        : [];
      const validKeys = new Set(state.slots.map((s) => s.key));
      if (!validKeys.has(state.activeKey)) {
        state.activeKey =
          state.slots.find((s) => state.queueKeys.has(s.key))?.key ??
          state.slots[0]?.key ??
          "";
      }
      helpers.renderAll();
    },
    getScopeKey,
    getActiveCharacter,
    getActiveSlot,
    getTargetSlots,
    getResolvedSetupRefs,
    getSetupSteps,
    syncSetupSelectionChanged,
    openSetupPicker,
    closeSetupPicker,
    getContinuityMap,
    getResolvedRefsForSlots,
    getResolvedRefs,
    buildPromptForSlots,
    persistQueue,
    notifyMutated,
    revokeBackfillBlobs,
    openPreview,
    closePreview,
    closeBackfillModal,
    renderSetupCard: () => renderSetupCardDom(els, state, helpers),
    renderSetupPicker: () => renderSetupPickerDom(els, state, helpers),
    renderFrameList: () => renderFrameListDom(els, state, helpers),
    renderComposer: () => renderComposerDom(els, state, helpers),
    renderAll: () => {
      renderTargetToolbarDom(els, state, helpers);
      renderSetupCardDom(els, state, helpers);
      if (state.setupPickerOpen) renderSetupPickerDom(els, state, helpers);
      renderFrameListDom(els, state, helpers);
      renderComposerDom(els, state, helpers);
      if (state.previewIndex >= 0) renderPreviewDom(els, state, helpers);
    },
  };

  // Bind events
  const bindTargetMode = (
    btn: HTMLButtonElement | null,
    mode: TargetMode,
  ): void => {
    btn?.addEventListener("click", () => {
      if (state.isBusy || getTargetMode() === mode) return;
      if (callbacks.onSelectTargetMode) {
        callbacks.onSelectTargetMode(mode);
      } else {
        void syncContextImpl({ ...state.ctx, targetMode: mode });
      }
    });
  };
  bindTargetMode(els.targetProjectBtn, "project");
  bindTargetMode(els.targetAssetsBtn, "project_assets");
  bindTargetMode(els.targetCharacterBtn, "character");

  els.episodeSelect.addEventListener("change", () => {
    if (els.episodeSelect.value) {
      callbacks.onSelectEpisode(els.episodeSelect.value);
    }
  });

  els.characterSelect?.addEventListener("change", () => {
    if (els.characterSelect?.value) {
      if (callbacks.onSelectCharacter) {
        callbacks.onSelectCharacter(els.characterSelect.value);
      } else {
        void syncContextImpl({
          ...state.ctx,
          characterId: els.characterSelect.value,
        });
      }
    }
  });

  els.filterAllBtn.addEventListener("click", () => {
    state.filterMode = "all";
    helpers.renderFrameList();
  });

  els.filterQueueBtn.addEventListener("click", () => {
    state.filterMode = "queue";
    helpers.renderFrameList();
  });

  els.selectMissingBtn?.addEventListener("click", () => {
    if (state.isBusy) return;
    const missing = state.slots.filter((s) => !s.hasImage);
    if (missing.length === 0) return;
    for (const slot of missing) {
      state.queueKeys.add(slot.key);
    }
    if (!state.queueKeys.has(state.activeKey)) {
      state.activeKey = missing[0]!.key;
    }
    void persistQueue();
    helpers.renderAll();
  });

  els.selectAllBtn?.addEventListener("click", () => {
    if (state.isBusy || state.slots.length === 0) return;
    for (const slot of state.slots) {
      state.queueKeys.add(slot.key);
    }
    if (!state.queueKeys.has(state.activeKey)) {
      state.activeKey = state.slots[0]!.key;
    }
    void persistQueue();
    helpers.renderAll();
  });

  els.clearQueueBtn.addEventListener("click", () => {
    state.queueKeys.clear();
    state.feedMode = "single";
    void persistQueue();
    helpers.renderAll();
  });

  els.modeSingleBtn.addEventListener("click", () => {
    state.feedMode = "single";
    helpers.renderComposer();
  });

  els.modeBatchBtn.addEventListener("click", () => {
    if (state.queueKeys.size > 0) {
      state.feedMode = "batch";
      helpers.renderComposer();
    }
  });

  bindSetupPickerEvents(els, state, helpers);

  els.setupInjectBtn.addEventListener(
    "click",
    () => void handleInjectEpisodeSetup(state, helpers),
  );

  els.refsToggleBtn.addEventListener("click", () => {
    state.refsExpanded = !state.refsExpanded;
    helpers.renderComposer();
  });

  els.refsMoreBtn.addEventListener("click", () => {
    state.showSecondaryRefs = !state.showSecondaryRefs;
    helpers.renderComposer();
  });

  els.injectBtn.addEventListener(
    "click",
    () => void handleInjectToGemini(els, state, helpers),
  );
  els.grabBtn.addEventListener(
    "click",
    () => void handleGrabLatestAndConfirm(els, state, helpers),
  );
  els.autoBtn.addEventListener(
    "click",
    () => void handleAutoPatchLoop(els, state, callbacks, helpers),
  );
  els.stopBtn.addEventListener("click", () => {
    if (state.autoLoopAbort) {
      setStatus("正在停止自动出图...");
      state.autoLoopAbort.abort();
    }
  });

  els.previewCloseBtn.addEventListener("click", closePreview);
  els.previewPrevBtn.addEventListener("click", () => openPreview(state.previewIndex - 1));
  els.previewNextBtn.addEventListener("click", () => openPreview(state.previewIndex + 1));
  els.previewQueueBtn.addEventListener("click", () => {
    const slot = state.slots[state.previewIndex];
    if (!slot) return;
    if (state.queueKeys.has(slot.key)) {
      state.queueKeys.delete(slot.key);
    } else {
      state.queueKeys.add(slot.key);
      state.activeKey = slot.key;
    }
    void persistQueue();
    helpers.renderAll();
  });

  els.backfillCancelBtn.addEventListener("click", closeBackfillModal);
  els.backfillConfirmBtn.addEventListener(
    "click",
    () => void executeConfirmedBackfill(els, state, callbacks, helpers),
  );

  document.addEventListener("keydown", (e) => {
    if (!els.previewModal.hidden) {
      if (e.key === "Escape") closePreview();
      else if (e.key === "ArrowLeft" && state.previewIndex > 0) {
        openPreview(state.previewIndex - 1);
      } else if (e.key === "ArrowRight" && state.previewIndex < state.slots.length - 1) {
        openPreview(state.previewIndex + 1);
      } else if (e.key === " ") {
        e.preventDefault();
        els.previewQueueBtn.click();
      }
    } else if (!els.setupPickerModal.hidden && e.key === "Escape") {
      closeSetupPicker();
    } else if (!els.backfillModal.hidden && e.key === "Escape") {
      closeBackfillModal();
    }
  });

  async function syncContextImpl(next: PatchPanelContext): Promise<void> {
    const prevScopeKey = getScopeKey();
    const nextScopeKey = getScopeKeyFromCtx(next);
    const scopeChanged = nextScopeKey !== prevScopeKey;
    const episodeChanged = next.episodeId !== state.ctx.episodeId;
    if (episodeChanged) {
      state.sceneId = "";
    }
    const chatChanged =
      (next.chatId ?? "") !== (state.ctx.chatId ?? "") ||
      (next.tabId ?? null) !== (state.ctx.tabId ?? null);
    state.ctx = next;

    const mode = getTargetMode();
    if (mode === "project_assets") {
      state.slots = extractProjectAssetPatchSlots({
        projectAssets: next.projectAssets,
        apiUrl: next.apiUrl,
      });
    } else if (mode === "character") {
      state.slots = extractCharacterPatchSlots({
        character: getActiveCharacter(),
        apiUrl: next.apiUrl,
      });
    } else {
      const validScene = (next.episodeDetail?.scenes ?? []).some(
        (s) => s.id === state.sceneId,
      );
      if (state.sceneId && !validScene) {
        state.sceneId = "";
      }
      state.slots = next.episodeDetail
        ? extractEpisodeKeyframeSlots({
            episode: next.episodeDetail,
            apiUrl: next.apiUrl,
            sceneId: state.sceneId || undefined,
            characters: next.characters,
            project: next.project,
          })
        : [];
    }

    if (scopeChanged) {
      const saved = await loadPatchQueue(nextScopeKey);
      const validKeys = new Set(state.slots.map((s) => s.key));
      state.queueKeys = new Set(saved.filter((k) => validKeys.has(k)));
      state.refOverrides.clear();
      state.setupRefOverrides.clear();
      state.setupPickerOpen = false;
      els.setupPickerModal.hidden = true;
      state.refsExpanded = false;
      state.feedMode = "single";
      // Leave the baseline unset so "grab latest" restores the persisted one
      // with the current tab/chat scope instead of trusting another chat's keys.
      state.baselineImageKeys = null;
      state.lastAnchorKey = null;
      state.activeKey =
        state.slots.find((s) => state.queueKeys.has(s.key))?.key ??
        state.slots[0]?.key ??
        "";
    } else {
      const validKeys = new Set(state.slots.map((s) => s.key));
      state.queueKeys = new Set(
        Array.from(state.queueKeys).filter((k) => validKeys.has(k)),
      );
      if (!validKeys.has(state.activeKey)) {
        state.activeKey =
          state.slots.find((s) => state.queueKeys.has(s.key))?.key ??
          state.slots[0]?.key ??
          "";
      }
    }

    if (mode === "project" && (episodeChanged || chatChanged)) {
      const persistedSetup = next.episodeId
        ? await loadEpisodeSetupState({
            episodeId: next.episodeId,
            chatId: next.chatId,
            tabId: next.tabId ?? undefined,
          })
        : null;
      const steps = getSetupSteps();
      state.setupCompletedSignatures.clear();
      if (persistedSetup) {
        if (persistedSetup.completedStepSignatures) {
          for (const sig of persistedSetup.completedStepSignatures) {
            state.setupCompletedSignatures.add(sig);
          }
        } else if (persistedSetup.allDone) {
          for (const step of steps) {
            state.setupCompletedSignatures.add(step.signature);
          }
        }
      }
      const allDone =
        steps.length > 0 &&
        steps.every((s) => state.setupCompletedSignatures.has(s.signature));
      state.setupFed = allDone;
      state.setupExpanded = !allDone;
      const firstIncomplete = steps.findIndex(
        (s) => !state.setupCompletedSignatures.has(s.signature),
      );
      state.setupActiveStepIndex = firstIncomplete >= 0 ? firstIncomplete : 0;
    }

    helpers.renderAll();
  }

  return {
    root: els.root,
    isBusy: () => state.isBusy || state.autoLoopAbort !== null,
    syncContext: syncContextImpl,
  };
}
