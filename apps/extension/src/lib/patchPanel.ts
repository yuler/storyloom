import {
  extractEpisodeKeyframeSlots,
  resolveReferenceCandidates,
} from "./patchData.ts";
import { loadPatchQueue, savePatchQueue } from "./storage.ts";
import type { EpisodeKeyframeSlot } from "./types.ts";
import {
  executeConfirmedBackfill,
  handleAutoPatchLoop,
  handleGrabLatestAndConfirm,
  handleInjectToGemini,
} from "./patchPanel/actions.ts";
import {
  renderComposer as renderComposerDom,
  renderEpisodeSelect as renderEpisodeSelectDom,
  renderFrameList as renderFrameListDom,
  renderPreview as renderPreviewDom,
} from "./patchPanel/render.ts";
import {
  getPatchPanelElements,
  type PatchPanelCallbacks,
  type PatchPanelContext,
  type PatchPanelHelpers,
  type PatchPanelState,
  type ResolvedRefs,
} from "./patchPanel/types.ts";

export type { PatchPanelCallbacks, PatchPanelContext };

export function createPatchPanel(callbacks: PatchPanelCallbacks) {
  const els = getPatchPanelElements();

  const state: PatchPanelState = {
    ctx: {
      apiUrl: "",
      apiOnline: false,
      project: null,
      episodes: [],
      episodeId: "",
      episodeDetail: null,
      characters: [],
      projectAssets: [],
    },
    slots: [],
    queueKeys: new Set<string>(),
    activeKey: "",
    lastAnchorKey: null,
    filterMode: "all",
    feedMode: "single",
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

  function getResolvedRefsForSlots(
    targetSlots: readonly EpisodeKeyframeSlot[],
  ): ResolvedRefs {
    const all = resolveReferenceCandidates({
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

  async function persistQueue(): Promise<void> {
    const ordered = state.slots
      .filter((s) => state.queueKeys.has(s.key))
      .map((s) => s.key);
    await savePatchQueue(state.ctx.episodeId, ordered);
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
    getActiveSlot,
    getTargetSlots,
    getResolvedRefsForSlots,
    getResolvedRefs,
    persistQueue,
    revokeBackfillBlobs,
    openPreview,
    closePreview,
    closeBackfillModal,
    renderFrameList: () => renderFrameListDom(els, state, helpers),
    renderComposer: () => renderComposerDom(els, state, helpers),
    renderAll: () => {
      renderEpisodeSelectDom(els, state);
      renderFrameListDom(els, state, helpers);
      renderComposerDom(els, state, helpers);
      if (state.previewIndex >= 0) renderPreviewDom(els, state, helpers);
    },
  };

  // Bind events
  els.episodeSelect.addEventListener("change", () => {
    if (els.episodeSelect.value) {
      callbacks.onSelectEpisode(els.episodeSelect.value);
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
    } else if (!els.backfillModal.hidden && e.key === "Escape") {
      closeBackfillModal();
    }
  });

  return {
    root: els.root,
    isBusy: () => state.isBusy || state.autoLoopAbort !== null,
    async syncContext(next: PatchPanelContext): Promise<void> {
      const episodeChanged = next.episodeId !== state.ctx.episodeId;
      state.ctx = next;
      state.slots = next.episodeDetail
        ? extractEpisodeKeyframeSlots({
            episode: next.episodeDetail,
            apiUrl: next.apiUrl,
            characters: next.characters,
            project: next.project,
          })
        : [];

      if (episodeChanged) {
        const saved = await loadPatchQueue(next.episodeId);
        const validKeys = new Set(state.slots.map((s) => s.key));
        state.queueKeys = new Set(saved.filter((k) => validKeys.has(k)));
        state.refOverrides.clear();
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

      helpers.renderAll();
    },
  };
}
