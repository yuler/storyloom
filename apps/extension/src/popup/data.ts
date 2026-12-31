import {
  defaultCharacterSelectionCount,
  extractEpisodeShotOptions,
  extractProjectAssetOptions,
} from "../lib/mapping.ts";
import { buildArchiveFilename } from "../lib/naming.ts";
import {
  populateSelect,
  renderFailureList,
  type PopupElements,
} from "../lib/popupDom.ts";
import { scanGeminiTab } from "../lib/popupTransfer.ts";
import { selectLastIndices } from "../lib/selection.ts";
import { saveFormCache, savePreferences } from "../lib/storage.ts";
import { StoryloomClient } from "../lib/storyloom.ts";
import { clearPreviewCache, type PopupState } from "./state.ts";
import type { PopupView } from "./view.ts";

export interface PopupDataDeps {
  els: PopupElements;
  state: PopupState;
  view: PopupView;
  sseClient: { connect: (apiUrl: string) => void; close: () => void };
  boundTabId?: number | null;
  closeLightbox: () => void;
  syncPatchPanel: () => void;
}

export function createPopupDataLoader(deps: PopupDataDeps) {
  const { els, state, view, sseClient } = deps;

  async function persistFormCache(): Promise<void> {
    await saveFormCache({
      apiUrl: state.prefs.apiUrl,
      characters: state.characters,
      projects: state.projects,
      episodes: state.episodes,
      episodeShots: state.episodeShots,
    });
  }

  async function loadEpisodeShots(
    episodeId: string,
    options?: { preserveOverrides?: boolean },
  ): Promise<void> {
    if (!options?.preserveOverrides) {
      state.shotOverrides.clear();
    }
    if (!state.apiOnline || !episodeId) {
      state.episodeShots = [];
      state.currentEpisodeDetail = null;
      state.prefs.startShotKey = populateSelect(
        els.startShotSelect,
        [],
        "",
        "暂无镜头",
        state.isBusy,
      );
      view.updateActionButtons();
      deps.syncPatchPanel();
      return;
    }

    const client = new StoryloomClient(state.prefs.apiUrl);
    try {
      const detail = await client.getEpisode(episodeId);
      state.currentEpisodeDetail = detail;
      state.episodeShots = extractEpisodeShotOptions(detail);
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
      await persistFormCache();
    } catch {
      state.currentEpisodeDetail = null;
      state.episodeShots = [];
      state.prefs.startShotKey = populateSelect(
        els.startShotSelect,
        [],
        "",
        "加载镜头失败",
        state.isBusy,
      );
    }
    view.updateActionButtons();
    deps.syncPatchPanel();
  }

  async function loadProjectAssetSlots(
    projectId: string,
    options?: { preserveOverrides?: boolean },
  ): Promise<void> {
    if (!options?.preserveOverrides) {
      state.shotOverrides.clear();
    }
    if (!state.apiOnline || !projectId) {
      state.projectAssetSlots = [];
      state.currentProjectAssets = [];
      state.allProjectAssets = [];
      view.syncStartShotSelectForCurrentMode();
      view.updateActionButtons();
      deps.syncPatchPanel();
      return;
    }
    const client = new StoryloomClient(state.prefs.apiUrl);
    try {
      const episodeFilter = state.prefs.assetEpisodeFilter || undefined;
      const [filteredAssets, allAssets] = episodeFilter
        ? await Promise.all([
            client.listProjectAssets(projectId, {
              episodeId: episodeFilter,
              missingFirst: true,
            }),
            client.listProjectAssets(projectId, { missingFirst: true }),
          ])
        : await client
            .listProjectAssets(projectId, { missingFirst: true })
            .then((list) => [list, list] as const);
      state.currentProjectAssets = filteredAssets;
      state.allProjectAssets = allAssets;
      state.projectAssetSlots = extractProjectAssetOptions(filteredAssets);
    } catch {
      state.currentProjectAssets = [];
      state.allProjectAssets = [];
      state.projectAssetSlots = [];
    }
    view.syncStartShotSelectForCurrentMode();
    view.updateActionButtons();
    deps.syncPatchPanel();
  }

  async function reloadCharacters(): Promise<void> {
    if (!state.apiOnline) return;
    const client = new StoryloomClient(state.prefs.apiUrl);
    try {
      state.characters = await client.listCharacters();
      view.syncCharacterSelectForProject();
      await persistFormCache();
    } catch {
      // Keep existing characters on transient failure
    }
    view.updateActionButtons();
    deps.syncPatchPanel();
  }

  async function loadEpisodesForProject(
    projectId: string,
    options?: { preserveOverrides?: boolean },
  ): Promise<void> {
    if (!state.apiOnline || !projectId) {
      state.episodes = [];
      view.syncEpisodeSelectForCurrentMode();
      await loadEpisodeShots("", options);
      await loadProjectAssetSlots("", options);
      return;
    }

    const client = new StoryloomClient(state.prefs.apiUrl);
    try {
      const project = await client.getProject(projectId);
      state.episodes = (project.episodes ?? []).filter((ep) => !ep.archivedAt);
      view.syncEpisodeSelectForCurrentMode();
      await savePreferences(state.prefs);
      await Promise.all([
        loadEpisodeShots(state.prefs.episodeId, options),
        loadProjectAssetSlots(projectId, options),
      ]);
    } catch {
      state.episodes = [];
      view.syncEpisodeSelectForCurrentMode();
      await loadEpisodeShots("", options);
      await loadProjectAssetSlots("", options);
    }
  }

  async function refreshStoryloomConnection(): Promise<void> {
    els.connPill.dataset.state = "checking";
    els.connLabel.textContent = "检测中";
    els.offlineHint.hidden = true;

    const client = new StoryloomClient(state.prefs.apiUrl);
    const health = await client.checkHealth();
    state.apiOnline = health.ok;

    if (!state.apiOnline) {
      sseClient.close();
      els.connPill.dataset.state = "offline";
      els.connLabel.textContent = "未连接";
      els.offlineHint.hidden = false;
      const reason = health.error ? `（${health.error}）` : "";
      els.offlineHint.textContent = `无法连接 ${state.prefs.apiUrl}${reason}，请确认本地 API 已启动。`;
      state.characters = [];
      state.projects = [];
      state.episodes = [];
      state.episodeShots = [];
      populateSelect(els.characterSelect, [], "", "未连接 API", state.isBusy);
      populateSelect(els.projectSelect, [], "", "未连接 API", state.isBusy);
      populateSelect(els.episodeSelect, [], "", "未连接 API", state.isBusy);
      populateSelect(els.startShotSelect, [], "", "未连接 API", state.isBusy);
      view.updateActionButtons();
      deps.syncPatchPanel();
      return;
    }

    els.connPill.dataset.state = "online";
    els.connLabel.textContent = "已连接";
    els.offlineHint.hidden = true;
    sseClient.connect(state.prefs.apiUrl);

    try {
      const [charList, projList] = await Promise.all([
        client.listCharacters(),
        client.listProjects(),
      ]);
      state.characters = charList;
      state.projects = projList.filter((p) => !p.archivedAt);
      state.prefs.projectId = populateSelect(
        els.projectSelect,
        state.projects.map((p) => ({ value: p.id, label: p.name })),
        state.prefs.projectId,
        "暂无项目",
        state.isBusy,
      );
      view.syncCharacterSelectForProject();
      await loadEpisodesForProject(state.prefs.projectId, {
        preserveOverrides: true,
      });
      await savePreferences(state.prefs);
      await persistFormCache();
    } catch {
      view.setStatus("连接成功，但加载角色/项目列表失败。", "error");
    }

    view.updateActionButtons();
  }

  async function runScan(): Promise<void> {
    if (state.isBusy) return;

    const prevChatId = state.lastScan?.chatId ?? "";
    deps.closeLightbox();
    clearPreviewCache(state);
    renderFailureList(els, []);
    els.progressWrap.hidden = true;
    els.progressBar.style.width = "0%";
    view.setStatus("正在扫描当前对话...");

    let tab: chrome.tabs.Tab | undefined;
    if (typeof deps.boundTabId === "number") {
      try {
        tab = await chrome.tabs.get(deps.boundTabId);
      } catch {
        tab = undefined;
      }
    }
    if (!tab) {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      tab = activeTab;
    }
    const tabUrl = tab?.url ?? "";

    if (!tab?.id || !tabUrl.startsWith("https://gemini.google.com/")) {
      state.activeTabId = null;
      state.lastScan = null;
      state.selectedIndices.clear();
      els.subtitleEl.textContent = "非 Gemini 页面";
      els.subtitleEl.title = "未检测到 Gemini 页面";
      els.selectorHealthWarn.hidden = true;
      view.showNotice("请先打开 https://gemini.google.com/ 对话页面，再点击扩展图标。");
      view.applyTopTabView(state.prefs.topTab);
      view.setStatus("");
      return;
    }

    state.activeTabId = tab.id;
    view.showNotice(null);
    view.applyTopTabView(state.prefs.topTab);

    try {
      const result = await scanGeminiTab(tab.id);
      const sameChat = Boolean(prevChatId && prevChatId === result.chatId);
      if (!sameChat) {
        state.shotOverrides.clear();
      } else {
        const validIndices = new Set(result.images.map((i) => i.index));
        for (const k of state.shotOverrides.keys()) {
          if (!validIndices.has(k)) state.shotOverrides.delete(k);
        }
      }
      state.lastScan = result;
      const healthWarnings = result.selectorHealth?.warnings ?? [];
      if (
        result.selectorHealth &&
        !result.selectorHealth.ok &&
        healthWarnings.length > 0
      ) {
        els.selectorHealthWarn.textContent = `选择器健康告警：${healthWarnings.join(" ")}`;
        els.selectorHealthWarn.hidden = false;
      } else {
        els.selectorHealthWarn.hidden = true;
      }
      const allIndices = result.images.map((img) => img.index);
      state.selectedIndices =
        state.prefs.targetMode === "character"
          ? selectLastIndices(
              allIndices,
              defaultCharacterSelectionCount(allIndices.length),
            )
          : new Set(allIndices);
      const chatLabel = result.chatTitle || result.chatId || "Gemini 对话";
      els.subtitleEl.textContent = chatLabel;
      els.subtitleEl.title = chatLabel;

      state.defaultArchiveName = buildArchiveFilename({
        chatTitle: result.chatTitle,
        chatId: result.chatId,
      });
      els.filenameInput.value = state.defaultArchiveName;
      view.renderThumbnails(result.images);
      view.setStatus(
        result.images.length === 0 ? "当前已加载区域未发现模型生成的图片。" : "",
      );
      deps.syncPatchPanel();
    } catch (err) {
      state.lastScan = null;
      state.selectedIndices.clear();
      view.renderThumbnails([]);
      view.setStatus(
        `扫描失败：${err instanceof Error ? err.message : String(err)}`,
        "error",
      );
    }
  }

  return {
    persistFormCache,
    loadEpisodeShots,
    loadProjectAssetSlots,
    reloadCharacters,
    loadEpisodesForProject,
    refreshStoryloomConnection,
    runScan,
  };
}

export type PopupDataLoader = ReturnType<typeof createPopupDataLoader>;
