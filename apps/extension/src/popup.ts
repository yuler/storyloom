import { createLightboxController } from "./lib/lightbox.ts";
import { defaultCharacterSelectionCount } from "./lib/mapping.ts";
import { createPatchPanel } from "./lib/patchPanel.ts";
import {
  createConfirmBar,
  isExtensionStorageAvailable,
} from "./lib/popupConfirm.ts";
import { getPopupElements } from "./lib/popupDom.ts";
import {
  buildThumbTargetOptions,
  invertSelection,
  selectLastIndices,
} from "./lib/selection.ts";
import {
  buildSidePanelPortName,
  parseBoundTabIdFromSearch,
} from "./lib/sidePanelState.ts";
import { createStoryloomSseClient } from "./lib/sseClient.ts";
import {
  loadFormCache,
  loadPreferences,
  savePreferences,
} from "./lib/storage.ts";
import {
  DEFAULT_STORYLOOM_API_URL,
  normalizeApiUrl,
} from "./lib/storyloom.ts";
import type { EpisodeFillStrategy, TargetMode } from "./lib/types.ts";
import { createPopupActions } from "./popup/actions.ts";
import { createPopupDataLoader } from "./popup/data.ts";
import {
  createPopupState,
  getActiveSlotOptions,
  getEffectiveCharacterMap,
  getTargetValueForImage,
  resolvePreviewUrl,
} from "./popup/state.ts";
import { createPopupView } from "./popup/view.ts";

const els = getPopupElements();
const confirmBar = createConfirmBar();
const topTabPatchBtn = document.getElementById("top-tab-patch") as HTMLButtonElement;
const topTabCaptureBtn = document.getElementById("top-tab-capture") as HTMLButtonElement;

const state = createPopupState();
const boundTabId = parseBoundTabIdFromSearch(window.location.search);

let sidePanelPort: chrome.runtime.Port | null = null;
let isPageUnloading = false;

function connectSidePanelPort(tabId: number): void {
  if (isPageUnloading || typeof chrome === "undefined" || !chrome.runtime?.connect) {
    return;
  }
  try {
    const port = chrome.runtime.connect({ name: buildSidePanelPortName(tabId) });
    sidePanelPort = port;
    port.onDisconnect.addListener(() => {
      if (sidePanelPort === port) {
        sidePanelPort = null;
      }
      if (!isPageUnloading) {
        window.setTimeout(() => {
          if (!isPageUnloading && !sidePanelPort) {
            connectSidePanelPort(tabId);
          }
        }, 250);
      }
    });
  } catch {
    // Ignore when extension context is unavailable
  }
}

function disconnectSidePanelPort(): void {
  isPageUnloading = true;
  if (sidePanelPort) {
    try {
      sidePanelPort.disconnect();
    } catch {
      // Ignore disconnect errors on unload
    }
    sidePanelPort = null;
  }
}

if (boundTabId !== null) {
  connectSidePanelPort(boundTabId);
}

const sseClient = createStoryloomSseClient({
  debounceMs: 500,
  onRefresh: () => {
    if (state.isBusy || patchPanel.isBusy() || !state.apiOnline) return;
    void data.refreshStoryloomConnection();
  },
});

function applySharedTargetMode(mode: TargetMode): void {
  state.prefs.targetMode = mode;
  state.shotOverrides.clear();
  if (mode === "character") {
    if (state.lastScan) {
      const desired = defaultCharacterSelectionCount(state.lastScan.images.length);
      if (state.selectedIndices.size > desired) {
        const orderedSelected = state.lastScan.images
          .map((img) => img.index)
          .filter((idx) => state.selectedIndices.has(idx));
        state.selectedIndices = selectLastIndices(orderedSelected, desired);
      }
    }
    void savePreferences(state.prefs);
    view.updateActionButtons();
    syncPatchPanel();
    return;
  }
  view.syncEpisodeSelectForCurrentMode();
  if (mode === "project") {
    view.syncStartShotSelectForCurrentMode();
    void savePreferences(state.prefs);
    view.updateActionButtons();
    syncPatchPanel();
  } else {
    void savePreferences(state.prefs);
    syncPatchPanel();
    void data.loadProjectAssetSlots(state.prefs.projectId);
  }
}

const patchPanel = createPatchPanel({
  onSelectTargetMode: (mode) => {
    if (state.isBusy) return;
    applySharedTargetMode(mode);
  },
  onSelectEpisode: (episodeId) => {
    state.prefs.episodeId = episodeId;
    state.prefs.startShotKey = "";
    if (state.prefs.targetMode !== "project_assets") {
      els.episodeSelect.value = episodeId;
    }
    void savePreferences(state.prefs);
    void data.loadEpisodeShots(episodeId);
  },
  onSelectCharacter: (characterId) => {
    state.prefs.characterId = characterId;
    els.characterSelect.value = characterId;
    void savePreferences(state.prefs);
    view.updateActionButtons();
    syncPatchPanel();
  },
  onEpisodeMutated: async () => {
    await data.loadEpisodeShots(state.prefs.episodeId, { preserveOverrides: true });
  },
  onProjectAssetsMutated: async () => {
    await data.loadProjectAssetSlots(state.prefs.projectId, {
      preserveOverrides: true,
    });
  },
  onCharacterMutated: async () => {
    await data.reloadCharacters();
  },
});

function syncPatchPanel(): void {
  const activeProject =
    state.projects.find((p) => p.id === state.prefs.projectId) ?? null;
  void patchPanel.syncContext({
    apiUrl: state.prefs.apiUrl,
    apiOnline: state.apiOnline,
    targetMode: state.prefs.targetMode,
    project: activeProject,
    episodes: state.episodes,
    episodeId: state.prefs.episodeId,
    episodeDetail: state.currentEpisodeDetail,
    characters: state.characters,
    characterId: state.prefs.characterId,
    projectAssets:
      state.allProjectAssets.length > 0
        ? state.allProjectAssets
        : state.currentProjectAssets,
    chatId: state.lastScan?.chatId,
    tabId: state.activeTabId,
  });
}

const lightbox = createLightboxController({
  root: document.getElementById("lightbox") as HTMLElement,
  counterEl: document.getElementById("lightbox-counter") as HTMLElement,
  selectBtn: document.getElementById("lightbox-select-btn") as HTMLButtonElement,
  closeBtn: document.getElementById("lightbox-close-btn") as HTMLButtonElement,
  prevBtn: document.getElementById("lightbox-prev-btn") as HTMLButtonElement,
  nextBtn: document.getElementById("lightbox-next-btn") as HTMLButtonElement,
  imgEl: document.getElementById("lightbox-img") as HTMLImageElement,
  assignWrap: document.getElementById("lightbox-assign") as HTMLElement,
  assignSelect: document.getElementById("lightbox-select") as HTMLSelectElement,
  roleBadge: document.getElementById("lightbox-role-badge") as HTMLElement,
  getMode: () => state.prefs.targetMode,
  getImages: () => state.lastScan?.images ?? [],
  isSelected: (idx) => state.selectedIndices.has(idx),
  isBusy: () => state.isBusy,
  resolvePreviewUrl: (img) => resolvePreviewUrl(state, img),
  getTargetOptions: () =>
    buildThumbTargetOptions({ shots: getActiveSlotOptions(state) }),
  getCurrentTargetValue: (idx) => getTargetValueForImage(state, idx),
  getCharacterRole: (idx) => getEffectiveCharacterMap(state).get(idx),
  onToggleSelect: (idx) => {
    if (state.selectedIndices.has(idx)) {
      state.selectedIndices.delete(idx);
    } else {
      state.selectedIndices.add(idx);
    }
    state.lastAnchorIndex = idx;
    view.updateActionButtons();
  },
  onChangeTarget: (idx, value) => view.applyImageTargetOverride(idx, value),
});

const view = createPopupView({
  els,
  state,
  topTabPatchBtn,
  topTabCaptureBtn,
  patchPanelRoot: patchPanel.root,
  syncLightbox: () => lightbox.sync(),
  openLightbox: (idx) => lightbox.open(idx),
});

const data = createPopupDataLoader({
  els,
  state,
  view,
  sseClient,
  boundTabId,
  closeLightbox: () => lightbox.close(),
  syncPatchPanel,
});

const actions = createPopupActions({
  els,
  state,
  view,
  data,
  confirmBar,
});

function bindEvents(): void {
  topTabPatchBtn.addEventListener("click", () => {
    if (state.isBusy) return;
    view.applyTopTabView("patch");
    void savePreferences(state.prefs);
  });

  topTabCaptureBtn.addEventListener("click", () => {
    if (state.isBusy) return;
    view.applyTopTabView("capture");
    void savePreferences(state.prefs);
    void data.runScan();
  });

  els.connPill.addEventListener("click", () => {
    els.settingsBox.hidden = !els.settingsBox.hidden;
    if (!els.settingsBox.hidden) {
      els.apiUrlInput.value = state.prefs.apiUrl;
      els.apiUrlInput.focus();
    }
  });

  els.saveApiBtn.addEventListener("click", () => {
    state.prefs.apiUrl = normalizeApiUrl(
      els.apiUrlInput.value,
      DEFAULT_STORYLOOM_API_URL,
    );
    els.apiUrlInput.value = state.prefs.apiUrl;
    els.settingsBox.hidden = true;
    sseClient.close();
    void savePreferences(state.prefs).then(() => data.refreshStoryloomConnection());
  });

  els.modeProjBtn.addEventListener("click", () => {
    if (state.isBusy) return;
    applySharedTargetMode("project");
  });

  els.modeAssetsBtn.addEventListener("click", () => {
    if (state.isBusy) return;
    applySharedTargetMode("project_assets");
  });

  els.modeCharBtn.addEventListener("click", () => {
    if (state.isBusy) return;
    applySharedTargetMode("character");
  });

  els.projectSelect.addEventListener("change", () => {
    state.prefs.projectId = els.projectSelect.value;
    state.prefs.episodeId = "";
    state.prefs.assetEpisodeFilter = "";
    state.prefs.startShotKey = "";
    view.syncCharacterSelectForProject({ preferProjectFirst: true });
    void savePreferences(state.prefs);
    void data.loadEpisodesForProject(state.prefs.projectId);
  });

  els.episodeSelect.addEventListener("change", () => {
    if (state.prefs.targetMode === "project_assets") {
      state.prefs.assetEpisodeFilter = els.episodeSelect.value;
      state.prefs.startShotKey = "";
      void savePreferences(state.prefs);
      void data.loadProjectAssetSlots(state.prefs.projectId);
      return;
    }
    state.prefs.episodeId = els.episodeSelect.value;
    state.prefs.startShotKey = "";
    void savePreferences(state.prefs);
    void data.loadEpisodeShots(state.prefs.episodeId);
  });

  els.strategySelect.addEventListener("change", () => {
    state.prefs.fillStrategy = els.strategySelect.value as EpisodeFillStrategy;
    state.shotOverrides.clear();
    void savePreferences(state.prefs);
    view.updateActionButtons();
  });

  els.switchOverwriteBtn.addEventListener("click", () => {
    if (state.isBusy) return;
    state.prefs.fillStrategy = "overwrite_from";
    els.strategySelect.value = "overwrite_from";
    state.shotOverrides.clear();
    void savePreferences(state.prefs);
    view.updateActionButtons();
  });

  els.startShotSelect.addEventListener("change", () => {
    state.prefs.startShotKey = els.startShotSelect.value;
    state.shotOverrides.clear();
    void savePreferences(state.prefs);
    view.updateActionButtons();
  });

  els.characterSelect.addEventListener("change", () => {
    state.prefs.characterId = els.characterSelect.value;
    void savePreferences(state.prefs);
    view.updateActionButtons();
    syncPatchPanel();
  });

  els.resetMapBtn.addEventListener("click", () => {
    if (state.isBusy) return;
    state.shotOverrides.clear();
    view.updateActionButtons();
  });

  els.invertSelBtn.addEventListener("click", () => {
    if (!state.lastScan || state.isBusy) return;
    state.selectedIndices = invertSelection(
      state.lastScan.images.map((i) => i.index),
      state.selectedIndices,
    );
    view.updateActionButtons();
  });

  els.selectAllBtn.addEventListener("click", () => {
    if (!state.lastScan || state.isBusy) return;
    state.selectedIndices = new Set(state.lastScan.images.map((i) => i.index));
    view.updateActionButtons();
  });

  els.clearSelBtn.addEventListener("click", () => {
    if (!state.lastScan || state.isBusy) return;
    state.selectedIndices.clear();
    view.updateActionButtons();
  });

  els.sendBtn.addEventListener("click", () => void actions.handleSendToStoryloom());
  els.downloadBtn.addEventListener("click", () => void actions.handleDownloadZip());

  els.zipEditBtn.addEventListener("click", () => {
    if (state.isBusy) return;
    view.setZipDrawerOpen(els.zipDrawer.hidden);
  });

  els.zipDrawerCloseBtn.addEventListener("click", () => view.setZipDrawerOpen(false));
  els.zipDrawerDownloadBtn.addEventListener(
    "click",
    () => void actions.handleDownloadZip(),
  );

  els.filenameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void actions.handleDownloadZip();
    } else if (e.key === "Escape") {
      view.setZipDrawerOpen(false);
    }
  });

  els.failureToggleBtn.addEventListener("click", () => {
    const expanded = !els.failureList.hidden;
    els.failureList.hidden = expanded;
    els.failureToggleBtn.textContent = expanded ? "展开详情" : "收起详情";
  });

  els.refreshBtn.addEventListener("click", () => {
    void Promise.all([data.runScan(), data.refreshStoryloomConnection()]);
  });

  window.addEventListener("pagehide", () => {
    disconnectSidePanelPort();
    sseClient.close();
  });
  window.addEventListener("unload", () => {
    disconnectSidePanelPort();
    sseClient.close();
  });
}

async function init(): Promise<void> {
  els.storageWarn.hidden = isExtensionStorageAvailable();
  bindEvents();
  state.prefs = await loadPreferences();
  els.apiUrlInput.value = state.prefs.apiUrl;
  els.strategySelect.value = state.prefs.fillStrategy;
  view.applyTopTabView(state.prefs.topTab);

  const cached = await loadFormCache(state.prefs.apiUrl);
  if (cached) {
    state.characters = cached.characters;
    state.projects = cached.projects;
    state.episodes = cached.episodes;
    state.episodeShots = cached.episodeShots;
    view.hydrateFormSelectsFromState();
  }

  view.updateActionButtons();
  await Promise.all([data.runScan(), data.refreshStoryloomConnection()]);
  view.applyTopTabView(state.prefs.topTab);
}

void init();
