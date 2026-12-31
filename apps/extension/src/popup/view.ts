import {
  CANVAS_ONLY_KEY,
  CHARACTER_FIXED_IMAGE_COUNT,
  CHARACTER_FULL_IMAGE_COUNT,
  CHARACTER_SLOT_LABELS,
  isValidCharacterSelectionCount,
} from "../lib/mapping.ts";
import {
  populateGroupedSelect,
  populateSelect,
  populateThumbSelectOptions,
  renderThumbnailGrid,
  type PopupElements,
} from "../lib/popupDom.ts";
import {
  partitionCharactersForProject,
  toggleSelectionWithRange,
} from "../lib/selection.ts";
import type { ExtractedImage, TopViewTab } from "../lib/types.ts";
import {
  getActiveSlotOptions,
  getEffectiveCharacterMap,
  getEffectiveEpisodeMap,
  resolvePreviewUrl,
  type PopupState,
} from "./state.ts";

export interface PopupViewDeps {
  els: PopupElements;
  state: PopupState;
  topTabPatchBtn: HTMLButtonElement;
  topTabCaptureBtn: HTMLButtonElement;
  patchPanelRoot: HTMLElement;
  syncLightbox: () => void;
  openLightbox: (index: number) => void;
}

export function createPopupView(deps: PopupViewDeps) {
  const { els, state, topTabPatchBtn, topTabCaptureBtn, patchPanelRoot } = deps;

  function setStatus(
    message: string,
    tone: "normal" | "success" | "error" = "normal",
  ): void {
    els.statusText.textContent = message;
    els.statusText.title = message;
    els.statusText.dataset.tone = tone;
    els.statusText.hidden = !message;
  }

  function showNotice(message: string | null): void {
    els.noticeBox.hidden = !message;
    els.noticeText.textContent = message ?? "";
  }

  function setZipDrawerOpen(open: boolean): void {
    els.zipDrawer.hidden = !open;
    els.zipEditBtn.setAttribute("aria-expanded", String(open));
    if (open) {
      els.filenameInput.focus();
      els.filenameInput.select();
    }
  }

  function applyTopTabView(tab: TopViewTab): void {
    state.prefs.topTab = tab;
    const isPatch = tab === "patch";
    topTabPatchBtn.setAttribute("aria-selected", String(isPatch));
    topTabCaptureBtn.setAttribute("aria-selected", String(!isPatch));
    patchPanelRoot.hidden = !isPatch;
    if (isPatch) {
      els.mainControls.hidden = true;
      els.noticeBox.hidden = true;
    } else {
      const hasGeminiTab = state.activeTabId !== null;
      els.mainControls.hidden = !hasGeminiTab;
      els.noticeBox.hidden = hasGeminiTab;
    }
  }

  function syncThumbnailControls(): void {
    const isCharacter = state.prefs.targetMode === "character";
    const epMap = isCharacter ? null : getEffectiveEpisodeMap(state);
    const charMap = isCharacter ? getEffectiveCharacterMap(state) : null;

    for (const card of els.thumbGrid.querySelectorAll<HTMLElement>(".thumb-card")) {
      const idx = Number(card.dataset.index);
      const checked = state.selectedIndices.has(idx);
      card.dataset.selected = String(checked);
      const check = card.querySelector<HTMLElement>(".thumb-check");
      if (check) check.textContent = checked ? "✓" : "";

      const select = card.querySelector<HTMLSelectElement>(".thumb-select");
      const roleBadge = card.querySelector<HTMLElement>(".thumb-role-badge");

      if (isCharacter) {
        if (select) select.hidden = true;
        if (roleBadge) {
          const role = charMap?.get(idx);
          if (role) {
            roleBadge.hidden = false;
            roleBadge.textContent = CHARACTER_SLOT_LABELS[role];
            roleBadge.dataset.role = role;
          } else {
            roleBadge.hidden = true;
          }
        }
      } else {
        if (roleBadge) roleBadge.hidden = true;
        if (select) {
          select.hidden = false;
          const currentValue = epMap?.get(idx) ?? CANVAS_ONLY_KEY;
          populateThumbSelectOptions({
            select,
            shots: getActiveSlotOptions(state),
            currentValue,
            selected: checked,
            isBusy: state.isBusy,
          });
        }
      }
    }

    deps.syncLightbox();
  }

  function updateActionButtons(): void {
    const selectedCount = state.selectedIndices.size;
    const totalCount = state.lastScan?.images.length ?? 0;

    els.countEl.textContent = String(totalCount);
    els.selectedCountEl.textContent = String(selectedCount);
    els.selectAllBtn.disabled =
      state.isBusy || totalCount === 0 || selectedCount === totalCount;
    els.clearSelBtn.disabled = state.isBusy || selectedCount === 0;
    els.invertSelBtn.disabled = state.isBusy || totalCount === 0;

    const hasOverrides =
      state.prefs.targetMode !== "character" && state.shotOverrides.size > 0;
    els.resetMapBtn.hidden = !hasOverrides;

    const canZip = !state.isBusy && selectedCount > 0;
    els.downloadBtn.disabled = !canZip;
    els.zipEditBtn.disabled = !canZip;
    els.zipDrawerDownloadBtn.disabled = !canZip;
    if (!canZip && !els.zipDrawer.hidden) {
      setZipDrawerOpen(false);
    }

    const isProject = state.prefs.targetMode === "project";
    const isAssets = state.prefs.targetMode === "project_assets";
    const isCharacter = state.prefs.targetMode === "character";
    const activeSlots = getActiveSlotOptions(state);

    els.modeProjBtn.setAttribute("aria-selected", String(isProject));
    els.modeAssetsBtn.setAttribute("aria-selected", String(isAssets));
    els.modeCharBtn.setAttribute("aria-selected", String(isCharacter));
    els.projectFields.hidden = isCharacter;
    els.characterFields.hidden = !isCharacter;
    els.startShotWrap.hidden =
      isCharacter ||
      state.prefs.fillStrategy !== "overwrite_from" ||
      activeSlots.length === 0;

    if (isAssets && state.apiOnline && state.prefs.projectId) {
      const emptyCount = state.projectAssetSlots.filter((s) => !s.hasImage).length;
      els.shotBadge.hidden = false;
      if (state.projectAssetSlots.length === 0) {
        els.shotBadge.textContent = "无素材";
        els.shotBadge.dataset.state = "empty";
        els.shotBadge.title =
          "当前筛选下暂无项目素材，请先在 Web 端新增或由 AI 提取";
      } else {
        els.shotBadge.textContent = `${state.projectAssetSlots.length}素材 · ${emptyCount}待补`;
        els.shotBadge.dataset.state = emptyCount === 0 ? "full" : "available";
        els.shotBadge.title = `共 ${state.projectAssetSlots.length} 个项目素材，其中 ${emptyCount} 个待补图`;
      }
      els.zeroEmptyBanner.hidden = true;
    } else if (isProject && state.apiOnline && state.prefs.episodeId) {
      const emptyCount = state.episodeShots.filter((s) => !s.hasImage).length;
      els.shotBadge.hidden = false;
      if (state.episodeShots.length === 0) {
        els.shotBadge.textContent = "无分镜";
        els.shotBadge.dataset.state = "empty";
        els.shotBadge.title =
          "当前剧集尚无分镜，图片将作为独立节点追加到画布";
      } else {
        // Each option is one keyframe slot; multi-keyframe shots contribute several.
        const shotCount = new Set(
          state.episodeShots.map((s) => s.storyboardShotId ?? s.shotId ?? s.key),
        ).size;
        const frameCount = state.episodeShots.length;
        els.shotBadge.textContent = `${shotCount}镜 · ${frameCount}帧 · ${emptyCount}空`;
        els.shotBadge.dataset.state = emptyCount === 0 ? "full" : "available";
        els.shotBadge.title = `共 ${shotCount} 个镜头、${frameCount} 个关键帧，其中 ${emptyCount} 个关键帧待补图`;
      }
      els.zeroEmptyBanner.hidden = !(
        state.episodeShots.length > 0 &&
        emptyCount === 0 &&
        state.prefs.fillStrategy === "skip_filled"
      );
    } else {
      els.shotBadge.hidden = true;
      els.zeroEmptyBanner.hidden = true;
    }

    let warnMessage = "";
    let canSend = !state.isBusy && state.apiOnline && selectedCount > 0;

    if (isCharacter) {
      const useFull = selectedCount > CHARACTER_FIXED_IMAGE_COUNT;
      els.characterSlotBadge.textContent = useFull
        ? "3 真实照 + 1 头像 + 4 定妆照"
        : "1 头像 + 4 定妆照";
      els.characterSlotBadge.title = useFull
        ? "直接覆盖：前 3 张真实照 + 第 4 张头像 + 后 4 张定妆照"
        : "直接覆盖：第 1 张头像 + 后 4 张定妆照（选 8 张则含 3 张真实照）";

      if (!state.prefs.characterId) {
        canSend = false;
      } else if (totalCount > 0 && !isValidCharacterSelectionCount(selectedCount)) {
        canSend = false;
        warnMessage = `角色模式需选择 ${CHARACTER_FULL_IMAGE_COUNT} 张（3 真实照 + 1 头像 + 4 定妆照）或 ${CHARACTER_FIXED_IMAGE_COUNT} 张（1 头像 + 4 定妆照），当前已选 ${selectedCount} 张。`;
      }
    } else if (isAssets) {
      if (!state.prefs.projectId || state.projectAssetSlots.length === 0) {
        canSend = false;
        if (state.apiOnline && state.prefs.projectId && state.projectAssetSlots.length === 0) {
          warnMessage =
            "当前范围下暂无项目素材，可切换「全部项目素材」或先在分镜策划中提取素材。";
        }
      }
    } else if (!state.prefs.episodeId) {
      canSend = false;
    }

    els.targetWarn.hidden = !warnMessage;
    els.targetWarn.textContent = warnMessage;
    els.sendBtn.disabled = !canSend;
    const sendLabel = els.sendBtn.querySelector<HTMLElement>(".btn-label");
    const nextSendText =
      selectedCount > 0 ? `发送到 Storyloom（${selectedCount} 张）` : "发送到 Storyloom";
    if (sendLabel) {
      sendLabel.textContent = nextSendText;
    } else {
      els.sendBtn.textContent = nextSendText;
    }

    syncThumbnailControls();
  }

  function applyImageTargetOverride(imageIndex: number, value: string): void {
    if (state.prefs.targetMode === "character") return;
    state.shotOverrides.set(imageIndex, value);
    updateActionButtons();
  }

  function renderThumbnails(images: ExtractedImage[]): void {
    state.lastAnchorIndex = null;
    const orderedIndices = images.map((i) => i.index);
    renderThumbnailGrid({
      thumbGrid: els.thumbGrid,
      images,
      selectedIndices: state.selectedIndices,
      resolvePreviewUrl: (img) => resolvePreviewUrl(state, img),
      onCardClick: (idx, shiftKey) => {
        if (state.isBusy) return;
        state.selectedIndices = toggleSelectionWithRange({
          orderedIndices,
          selected: state.selectedIndices,
          targetIndex: idx,
          anchorIndex: state.lastAnchorIndex,
          shiftKey,
        });
        state.lastAnchorIndex = idx;
        updateActionButtons();
      },
      onZoomClick: (idx) => deps.openLightbox(idx),
      onTargetChange: applyImageTargetOverride,
    });
    updateActionButtons();
  }

  function setBusy(busy: boolean): void {
    state.isBusy = busy;
    els.refreshBtn.disabled = busy;
    els.filenameInput.disabled = busy;
    els.characterSelect.disabled = busy || state.characters.length === 0;
    els.projectSelect.disabled = busy || state.projects.length === 0;
    els.episodeSelect.disabled = busy || state.episodes.length === 0;
    els.strategySelect.disabled = busy;
    els.startShotSelect.disabled = busy || state.episodeShots.length === 0;
    updateActionButtons();
  }

  function syncCharacterSelectForProject(options?: {
    preferProjectFirst?: boolean;
  }): void {
    const activeProject =
      state.projects.find((p) => p.id === state.prefs.projectId) ?? null;
    const { projectCharacters, otherCharacters } = partitionCharactersForProject(
      state.characters,
      activeProject,
    );
    const preferred =
      options?.preferProjectFirst &&
      projectCharacters.length > 0 &&
      !projectCharacters.some((c) => c.id === state.prefs.characterId)
        ? projectCharacters[0]!.id
        : state.prefs.characterId;

    const groups =
      projectCharacters.length > 0
        ? [
            {
              label: `本项目角色 (${projectCharacters.length})`,
              items: projectCharacters.map((c) => ({ value: c.id, label: c.name })),
            },
            {
              label: `其他全局角色 (${otherCharacters.length})`,
              items: otherCharacters.map((c) => ({ value: c.id, label: c.name })),
            },
          ]
        : [
            {
              label: activeProject
                ? `全局角色库（本项目暂未关联角色）`
                : `全局角色库 (${otherCharacters.length})`,
              items: otherCharacters.map((c) => ({ value: c.id, label: c.name })),
            },
          ];

    state.prefs.characterId = populateGroupedSelect(
      els.characterSelect,
      groups,
      preferred,
      "暂无角色",
      state.isBusy,
    );
  }

  function hydrateFormSelectsFromState(): void {
    state.prefs.projectId = populateSelect(
      els.projectSelect,
      state.projects.map((p) => ({ value: p.id, label: p.name })),
      state.prefs.projectId,
      "暂无项目",
      state.isBusy,
    );
    syncCharacterSelectForProject();
    state.prefs.episodeId = populateSelect(
      els.episodeSelect,
      state.episodes.map((ep) => ({ value: ep.id, label: ep.name })),
      state.prefs.episodeId,
      "暂无剧集",
      state.isBusy,
    );
    state.prefs.startShotKey = populateSelect(
      els.startShotSelect,
      state.episodeShots.map((s) => ({
        value: s.key,
        label: s.hasImage ? `${s.label}（已有图）` : s.label,
      })),
      state.prefs.startShotKey,
      "暂无镜头",
      state.isBusy,
    );
  }

  function syncEpisodeSelectForCurrentMode(): void {
    if (state.prefs.targetMode === "project_assets") {
      const options = [
        { value: "", label: "全部项目素材" },
        ...state.episodes.map((ep) => ({ value: ep.id, label: `仅看：${ep.name}` })),
      ];
      state.prefs.assetEpisodeFilter = populateSelect(
        els.episodeSelect,
        options,
        state.prefs.assetEpisodeFilter ?? "",
        "全部项目素材",
        state.isBusy,
      );
    } else {
      state.prefs.episodeId = populateSelect(
        els.episodeSelect,
        state.episodes.map((ep) => ({ value: ep.id, label: ep.name })),
        state.prefs.episodeId,
        "暂无剧集",
        state.isBusy,
      );
    }
  }

  function syncStartShotSelectForCurrentMode(): void {
    const slots = getActiveSlotOptions(state);
    state.prefs.startShotKey = populateSelect(
      els.startShotSelect,
      slots.map((s) => ({
        value: s.key,
        label: s.hasImage ? `${s.label}（已有图）` : s.label,
      })),
      state.prefs.startShotKey,
      state.prefs.targetMode === "project_assets" ? "暂无素材" : "暂无镜头",
      state.isBusy,
    );
  }

  return {
    setStatus,
    showNotice,
    setZipDrawerOpen,
    applyTopTabView,
    applyImageTargetOverride,
    syncThumbnailControls,
    updateActionButtons,
    renderThumbnails,
    setBusy,
    syncCharacterSelectForProject,
    hydrateFormSelectsFromState,
    syncEpisodeSelectForCurrentMode,
    syncStartShotSelectForCurrentMode,
  };
}

export type PopupView = ReturnType<typeof createPopupView>;
