import { fetchSingleImage, type FetchBinaryResult } from "./lib/downloader.ts";
import { createLightboxController } from "./lib/lightbox.ts";
import {
  CANVAS_ONLY_KEY,
  CHARACTER_FIXED_IMAGE_COUNT,
  CHARACTER_FULL_IMAGE_COUNT,
  CHARACTER_SLOT_LABELS,
  computeCharacterAssignments,
  computeEpisodeAssignments,
  defaultCharacterSelectionCount,
  extractEpisodeShotOptions,
  extractProjectAssetOptions,
  isValidCharacterSelectionCount,
  type CharacterSlotRole,
} from "./lib/mapping.ts";
import { buildArchiveFilename } from "./lib/naming.ts";
import {
  createConfirmBar,
  findOverwrittenCharacterImageParts,
  findOverwrittenShotLabels,
  isExtensionStorageAvailable,
  shotStateChanged,
} from "./lib/popupConfirm.ts";
import {
  getPopupElements,
  populateGroupedSelect,
  populateSelect,
  populateThumbSelectOptions,
  renderFailureList,
  renderThumbnailGrid,
} from "./lib/popupDom.ts";
import {
  buildUploadPlan,
  executeStoryloomUpload,
  executeZipExport,
  scanGeminiTab,
} from "./lib/popupTransfer.ts";
import { createPatchPanel } from "./lib/patchPanel.ts";
import { createStoryloomSseClient } from "./lib/sseClient.ts";
import {
  buildThumbTargetOptions,
  invertSelection,
  partitionCharactersForProject,
  selectLastIndices,
  toggleSelectionWithRange,
} from "./lib/selection.ts";
import {
  DEFAULT_PREFERENCES,
  loadFormCache,
  loadPreferences,
  saveFormCache,
  savePreferences,
} from "./lib/storage.ts";
import {
  DEFAULT_STORYLOOM_API_URL,
  normalizeApiUrl,
  StoryloomClient,
} from "./lib/storyloom.ts";
import type {
  EpisodeFillStrategy,
  EpisodeShotOption,
  ExtractedImage,
  PopupPreferences,
  ScanResult,
  StoryloomCharacter,
  StoryloomEpisodeDetail,
  StoryloomEpisodeSummary,
  StoryloomProject,
  StoryloomProjectAsset,
  TopViewTab,
} from "./lib/types.ts";

const els = getPopupElements();
const confirmBar = createConfirmBar();
const topTabPatchBtn = document.getElementById("top-tab-patch") as HTMLButtonElement;
const topTabCaptureBtn = document.getElementById("top-tab-capture") as HTMLButtonElement;

let activeTabId: number | null = null;
let lastScan: ScanResult | null = null;
let selectedIndices = new Set<number>();
let lastAnchorIndex: number | null = null;
let defaultArchiveName = "gemini-images.zip";
let isBusy = false;

let prefs: PopupPreferences = { ...DEFAULT_PREFERENCES };
let apiOnline = false;
let characters: StoryloomCharacter[] = [];
let projects: StoryloomProject[] = [];
let episodes: StoryloomEpisodeSummary[] = [];
let episodeShots: EpisodeShotOption[] = [];
let projectAssetSlots: EpisodeShotOption[] = [];
let currentEpisodeDetail: StoryloomEpisodeDetail | null = null;
let currentProjectAssets: StoryloomProjectAsset[] = [];

const sseClient = createStoryloomSseClient({
  debounceMs: 500,
  onRefresh: () => {
    if (isBusy || patchPanel.isBusy() || !apiOnline) return;
    void refreshStoryloomConnection();
  },
});

const patchPanel = createPatchPanel({
  onSelectEpisode: (episodeId) => {
    prefs.episodeId = episodeId;
    prefs.startShotKey = "";
    if (prefs.targetMode !== "project_assets") {
      els.episodeSelect.value = episodeId;
    }
    void savePreferences(prefs);
    void loadEpisodeShots(episodeId);
  },
  onEpisodeMutated: async () => {
    await loadEpisodeShots(prefs.episodeId, { preserveOverrides: true });
  },
});

function syncPatchPanel(): void {
  const activeProject = projects.find((p) => p.id === prefs.projectId) ?? null;
  void patchPanel.syncContext({
    apiUrl: prefs.apiUrl,
    apiOnline,
    project: activeProject,
    episodes,
    episodeId: prefs.episodeId,
    episodeDetail: currentEpisodeDetail,
    characters,
    projectAssets: currentProjectAssets,
  });
}

function applyTopTabView(tab: TopViewTab): void {
  prefs.topTab = tab;
  const isPatch = tab === "patch";
  topTabPatchBtn.setAttribute("aria-selected", String(isPatch));
  topTabCaptureBtn.setAttribute("aria-selected", String(!isPatch));
  patchPanel.root.hidden = !isPatch;
  if (isPatch) {
    els.mainControls.hidden = true;
    els.noticeBox.hidden = true;
  } else {
    const hasGeminiTab = activeTabId !== null;
    els.mainControls.hidden = !hasGeminiTab;
    els.noticeBox.hidden = hasGeminiTab;
  }
}

function getActiveSlotOptions(): EpisodeShotOption[] {
  return prefs.targetMode === "project_assets" ? projectAssetSlots : episodeShots;
}

const shotOverrides = new Map<number, string>();

const binaryCache = new Map<string, FetchBinaryResult>();
const previewUrlCache = new Map<string, string>();
const previewObjectUrls: string[] = [];

function clearPreviewCache(): void {
  binaryCache.clear();
  previewUrlCache.clear();
  for (const url of previewObjectUrls.splice(0)) {
    URL.revokeObjectURL(url);
  }
}

function setStatus(message: string, tone: "normal" | "success" | "error" = "normal"): void {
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

function getSelectedImages(): ExtractedImage[] {
  if (!lastScan) return [];
  return lastScan.images.filter((img) => selectedIndices.has(img.index));
}

async function fetchImageCached(image: ExtractedImage): Promise<FetchBinaryResult> {
  const cached = binaryCache.get(image.originalUrl);
  if (cached) return cached;
  if (!activeTabId) throw new Error("No active Gemini tab");
  const result = await fetchSingleImage(image, activeTabId);
  binaryCache.set(image.originalUrl, result);
  return result;
}

async function resolvePreviewUrl(image: ExtractedImage): Promise<string> {
  const cached = previewUrlCache.get(image.originalUrl);
  if (cached) return cached;

  let previewSrc = image.originalUrl;
  if (image.originalUrl.startsWith("blob:")) {
    const result = await fetchImageCached(image);
    const mime = result.contentType?.split(";")[0]?.trim() || "image/png";
    const copy = new Uint8Array(result.bytes.byteLength);
    copy.set(result.bytes);
    previewSrc = URL.createObjectURL(new Blob([copy], { type: mime }));
    previewObjectUrls.push(previewSrc);
  }
  previewUrlCache.set(image.originalUrl, previewSrc);
  return previewSrc;
}

function getEffectiveEpisodeMap(): Map<number, string> {
  return computeEpisodeAssignments({
    images: lastScan?.images ?? [],
    selectedIndices,
    shots: getActiveSlotOptions(),
    strategy: prefs.fillStrategy,
    startShotKey: prefs.startShotKey,
    overrides: shotOverrides,
  });
}

function getEffectiveCharacterMap(): Map<number, CharacterSlotRole> {
  return computeCharacterAssignments({
    images: lastScan?.images ?? [],
    selectedIndices,
  });
}

function getTargetValueForImage(imageIndex: number): string {
  return getEffectiveEpisodeMap().get(imageIndex) ?? CANVAS_ONLY_KEY;
}

function applyImageTargetOverride(imageIndex: number, value: string): void {
  if (prefs.targetMode === "character") return;
  shotOverrides.set(imageIndex, value);
  updateActionButtons();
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
  getMode: () => prefs.targetMode,
  getImages: () => lastScan?.images ?? [],
  isSelected: (idx) => selectedIndices.has(idx),
  isBusy: () => isBusy,
  resolvePreviewUrl,
  getTargetOptions: () => buildThumbTargetOptions({ shots: getActiveSlotOptions() }),
  getCurrentTargetValue: getTargetValueForImage,
  getCharacterRole: (idx) => getEffectiveCharacterMap().get(idx),
  onToggleSelect: (idx) => {
    if (selectedIndices.has(idx)) {
      selectedIndices.delete(idx);
    } else {
      selectedIndices.add(idx);
    }
    lastAnchorIndex = idx;
    updateActionButtons();
  },
  onChangeTarget: applyImageTargetOverride,
});

function syncThumbnailControls(): void {
  const isCharacter = prefs.targetMode === "character";
  const epMap = isCharacter ? null : getEffectiveEpisodeMap();
  const charMap = isCharacter ? getEffectiveCharacterMap() : null;

  for (const card of els.thumbGrid.querySelectorAll<HTMLElement>(".thumb-card")) {
    const idx = Number(card.dataset.index);
    const checked = selectedIndices.has(idx);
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
          shots: getActiveSlotOptions(),
          currentValue,
          selected: checked,
          isBusy,
        });
      }
    }
  }

  lightbox.sync();
}

function updateActionButtons(): void {
  const selectedCount = selectedIndices.size;
  const totalCount = lastScan?.images.length ?? 0;

  els.countEl.textContent = String(totalCount);
  els.selectedCountEl.textContent = String(selectedCount);
  els.selectAllBtn.disabled = isBusy || totalCount === 0 || selectedCount === totalCount;
  els.clearSelBtn.disabled = isBusy || selectedCount === 0;
  els.invertSelBtn.disabled = isBusy || totalCount === 0;

  const hasOverrides = prefs.targetMode !== "character" && shotOverrides.size > 0;
  els.resetMapBtn.hidden = !hasOverrides;

  const canZip = !isBusy && selectedCount > 0;
  els.downloadBtn.disabled = !canZip;
  els.zipEditBtn.disabled = !canZip;
  els.zipDrawerDownloadBtn.disabled = !canZip;
  if (!canZip && !els.zipDrawer.hidden) {
    setZipDrawerOpen(false);
  }

  const isProject = prefs.targetMode === "project";
  const isAssets = prefs.targetMode === "project_assets";
  const isCharacter = prefs.targetMode === "character";
  const activeSlots = getActiveSlotOptions();

  els.modeProjBtn.setAttribute("aria-selected", String(isProject));
  els.modeAssetsBtn.setAttribute("aria-selected", String(isAssets));
  els.modeCharBtn.setAttribute("aria-selected", String(isCharacter));
  els.projectFields.hidden = isCharacter;
  els.characterFields.hidden = !isCharacter;
  els.startShotWrap.hidden =
    isCharacter || prefs.fillStrategy !== "overwrite_from" || activeSlots.length === 0;

  if (isAssets && apiOnline && prefs.projectId) {
    const emptyCount = projectAssetSlots.filter((s) => !s.hasImage).length;
    els.shotBadge.hidden = false;
    if (projectAssetSlots.length === 0) {
      els.shotBadge.textContent = "无素材";
      els.shotBadge.dataset.state = "empty";
      els.shotBadge.title = "当前筛选下暂无项目素材，请先在 Web 端新增或由 AI 提取";
    } else {
      els.shotBadge.textContent = `${projectAssetSlots.length}素材 · ${emptyCount}待补`;
      els.shotBadge.dataset.state = emptyCount === 0 ? "full" : "available";
      els.shotBadge.title = `共 ${projectAssetSlots.length} 个项目素材，其中 ${emptyCount} 个待补图`;
    }
    els.zeroEmptyBanner.hidden = true;
  } else if (isProject && apiOnline && prefs.episodeId) {
    const emptyCount = episodeShots.filter((s) => !s.hasImage).length;
    els.shotBadge.hidden = false;
    if (episodeShots.length === 0) {
      els.shotBadge.textContent = "无分镜";
      els.shotBadge.dataset.state = "empty";
      els.shotBadge.title = "当前剧集尚无分镜，图片将作为独立节点追加到画布";
    } else {
      // Each option is one keyframe slot; multi-keyframe shots contribute several.
      const shotCount = new Set(
        episodeShots.map((s) => s.storyboardShotId ?? s.shotId ?? s.key),
      ).size;
      const frameCount = episodeShots.length;
      els.shotBadge.textContent = `${shotCount}镜 · ${frameCount}帧 · ${emptyCount}空`;
      els.shotBadge.dataset.state = emptyCount === 0 ? "full" : "available";
      els.shotBadge.title = `共 ${shotCount} 个镜头、${frameCount} 个关键帧，其中 ${emptyCount} 个关键帧待补图`;
    }
    els.zeroEmptyBanner.hidden = !(
      episodeShots.length > 0 &&
      emptyCount === 0 &&
      prefs.fillStrategy === "skip_filled"
    );
  } else {
    els.shotBadge.hidden = true;
    els.zeroEmptyBanner.hidden = true;
  }

  let warnMessage = "";
  let canSend = !isBusy && apiOnline && selectedCount > 0;

  if (isCharacter) {
    const useFull = selectedCount > CHARACTER_FIXED_IMAGE_COUNT;
    els.characterSlotBadge.textContent = useFull
      ? "3 真实照 + 1 头像 + 4 定妆照"
      : "1 头像 + 4 定妆照";
    els.characterSlotBadge.title = useFull
      ? "直接覆盖：前 3 张真实照 + 第 4 张头像 + 后 4 张定妆照"
      : "直接覆盖：第 1 张头像 + 后 4 张定妆照（选 8 张则含 3 张真实照）";

    if (!prefs.characterId) {
      canSend = false;
    } else if (totalCount > 0 && !isValidCharacterSelectionCount(selectedCount)) {
      canSend = false;
      warnMessage = `角色模式需选择 ${CHARACTER_FULL_IMAGE_COUNT} 张（3 真实照 + 1 头像 + 4 定妆照）或 ${CHARACTER_FIXED_IMAGE_COUNT} 张（1 头像 + 4 定妆照），当前已选 ${selectedCount} 张。`;
    }
  } else if (isAssets) {
    if (!prefs.projectId || projectAssetSlots.length === 0) {
      canSend = false;
      if (apiOnline && prefs.projectId && projectAssetSlots.length === 0) {
        warnMessage = "当前范围下暂无项目素材，可切换「全部项目素材」或先在分镜策划中提取素材。";
      }
    }
  } else if (!prefs.episodeId) {
    canSend = false;
  }

  els.targetWarn.hidden = !warnMessage;
  els.targetWarn.textContent = warnMessage;
  els.sendBtn.disabled = !canSend;
  els.sendBtn.textContent =
    selectedCount > 0 ? `发送到 Storyloom（${selectedCount} 张）` : "发送到 Storyloom";

  syncThumbnailControls();
}

function renderThumbnails(images: ExtractedImage[]): void {
  lastAnchorIndex = null;
  const orderedIndices = images.map((i) => i.index);
  renderThumbnailGrid({
    thumbGrid: els.thumbGrid,
    images,
    selectedIndices,
    resolvePreviewUrl,
    onCardClick: (idx, shiftKey) => {
      if (isBusy) return;
      selectedIndices = toggleSelectionWithRange({
        orderedIndices,
        selected: selectedIndices,
        targetIndex: idx,
        anchorIndex: lastAnchorIndex,
        shiftKey,
      });
      lastAnchorIndex = idx;
      updateActionButtons();
    },
    onZoomClick: (idx) => lightbox.open(idx),
    onTargetChange: applyImageTargetOverride,
  });
  updateActionButtons();
}

async function persistFormCache(): Promise<void> {
  await saveFormCache({
    apiUrl: prefs.apiUrl,
    characters,
    projects,
    episodes,
    episodeShots,
  });
}

function syncCharacterSelectForProject(options?: {
  preferProjectFirst?: boolean;
}): void {
  const activeProject = projects.find((p) => p.id === prefs.projectId) ?? null;
  const { projectCharacters, otherCharacters } = partitionCharactersForProject(
    characters,
    activeProject,
  );
  const preferred =
    options?.preferProjectFirst &&
    projectCharacters.length > 0 &&
    !projectCharacters.some((c) => c.id === prefs.characterId)
      ? projectCharacters[0]!.id
      : prefs.characterId;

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

  prefs.characterId = populateGroupedSelect(
    els.characterSelect,
    groups,
    preferred,
    "暂无角色",
    isBusy,
  );
}

function hydrateFormSelectsFromState(): void {
  prefs.projectId = populateSelect(
    els.projectSelect,
    projects.map((p) => ({ value: p.id, label: p.name })),
    prefs.projectId,
    "暂无项目",
    isBusy,
  );
  syncCharacterSelectForProject();
  prefs.episodeId = populateSelect(
    els.episodeSelect,
    episodes.map((ep) => ({ value: ep.id, label: ep.name })),
    prefs.episodeId,
    "暂无剧集",
    isBusy,
  );
  prefs.startShotKey = populateSelect(
    els.startShotSelect,
    episodeShots.map((s) => ({
      value: s.key,
      label: s.hasImage ? `${s.label}（已有图）` : s.label,
    })),
    prefs.startShotKey,
    "暂无镜头",
    isBusy,
  );
}

async function loadEpisodeShots(
  episodeId: string,
  options?: { preserveOverrides?: boolean },
): Promise<void> {
  if (!options?.preserveOverrides) {
    shotOverrides.clear();
  }
  if (!apiOnline || !episodeId) {
    episodeShots = [];
    currentEpisodeDetail = null;
    prefs.startShotKey = populateSelect(els.startShotSelect, [], "", "暂无镜头", isBusy);
    updateActionButtons();
    syncPatchPanel();
    return;
  }

  const client = new StoryloomClient(prefs.apiUrl);
  try {
    const detail = await client.getEpisode(episodeId);
    currentEpisodeDetail = detail;
    episodeShots = extractEpisodeShotOptions(detail);
    prefs.startShotKey = populateSelect(
      els.startShotSelect,
      episodeShots.map((s) => ({
        value: s.key,
        label: s.hasImage ? `${s.label}（已有图）` : s.label,
      })),
      prefs.startShotKey,
      "暂无镜头",
      isBusy,
    );
    await persistFormCache();
  } catch {
    currentEpisodeDetail = null;
    episodeShots = [];
    prefs.startShotKey = populateSelect(els.startShotSelect, [], "", "加载镜头失败", isBusy);
  }
  updateActionButtons();
  syncPatchPanel();
}

function syncEpisodeSelectForCurrentMode(): void {
  if (prefs.targetMode === "project_assets") {
    const options = [
      { value: "", label: "全部项目素材" },
      ...episodes.map((ep) => ({ value: ep.id, label: `仅看：${ep.name}` })),
    ];
    prefs.assetEpisodeFilter = populateSelect(
      els.episodeSelect,
      options,
      prefs.assetEpisodeFilter ?? "",
      "全部项目素材",
      isBusy,
    );
  } else {
    prefs.episodeId = populateSelect(
      els.episodeSelect,
      episodes.map((ep) => ({ value: ep.id, label: ep.name })),
      prefs.episodeId,
      "暂无剧集",
      isBusy,
    );
  }
}

function syncStartShotSelectForCurrentMode(): void {
  const slots = getActiveSlotOptions();
  prefs.startShotKey = populateSelect(
    els.startShotSelect,
    slots.map((s) => ({
      value: s.key,
      label: s.hasImage ? `${s.label}（已有图）` : s.label,
    })),
    prefs.startShotKey,
    prefs.targetMode === "project_assets" ? "暂无素材" : "暂无镜头",
    isBusy,
  );
}

async function loadProjectAssetSlots(
  projectId: string,
  options?: { preserveOverrides?: boolean },
): Promise<void> {
  if (!options?.preserveOverrides) {
    shotOverrides.clear();
  }
  if (!apiOnline || !projectId) {
    projectAssetSlots = [];
    currentProjectAssets = [];
    syncStartShotSelectForCurrentMode();
    updateActionButtons();
    syncPatchPanel();
    return;
  }
  const client = new StoryloomClient(prefs.apiUrl);
  try {
    const assets = await client.listProjectAssets(projectId, {
      episodeId: prefs.assetEpisodeFilter || undefined,
      missingFirst: true,
    });
    currentProjectAssets = assets;
    projectAssetSlots = extractProjectAssetOptions(assets);
  } catch {
    currentProjectAssets = [];
    projectAssetSlots = [];
  }
  syncStartShotSelectForCurrentMode();
  updateActionButtons();
  syncPatchPanel();
}

async function loadEpisodesForProject(
  projectId: string,
  options?: { preserveOverrides?: boolean },
): Promise<void> {
  if (!apiOnline || !projectId) {
    episodes = [];
    syncEpisodeSelectForCurrentMode();
    await loadEpisodeShots("", options);
    await loadProjectAssetSlots("", options);
    return;
  }

  const client = new StoryloomClient(prefs.apiUrl);
  try {
    const project = await client.getProject(projectId);
    episodes = (project.episodes ?? []).filter((ep) => !ep.archivedAt);
    syncEpisodeSelectForCurrentMode();
    await savePreferences(prefs);
    await Promise.all([
      loadEpisodeShots(prefs.episodeId, options),
      loadProjectAssetSlots(projectId, options),
    ]);
  } catch {
    episodes = [];
    syncEpisodeSelectForCurrentMode();
    await loadEpisodeShots("", options);
    await loadProjectAssetSlots("", options);
  }
}

async function refreshStoryloomConnection(): Promise<void> {
  els.connPill.dataset.state = "checking";
  els.connLabel.textContent = "检测中";
  els.offlineHint.hidden = true;

  const client = new StoryloomClient(prefs.apiUrl);
  const health = await client.checkHealth();
  apiOnline = health.ok;

  if (!apiOnline) {
    sseClient.close();
    els.connPill.dataset.state = "offline";
    els.connLabel.textContent = "未连接";
    els.offlineHint.hidden = false;
    const reason = health.error ? `（${health.error}）` : "";
    els.offlineHint.textContent = `无法连接 ${prefs.apiUrl}${reason}，请确认本地 API 已启动。`;
    characters = [];
    projects = [];
    episodes = [];
    episodeShots = [];
    populateSelect(els.characterSelect, [], "", "未连接 API", isBusy);
    populateSelect(els.projectSelect, [], "", "未连接 API", isBusy);
    populateSelect(els.episodeSelect, [], "", "未连接 API", isBusy);
    populateSelect(els.startShotSelect, [], "", "未连接 API", isBusy);
    updateActionButtons();
    syncPatchPanel();
    return;
  }

  els.connPill.dataset.state = "online";
  els.connLabel.textContent = "已连接";
  els.offlineHint.hidden = true;
  sseClient.connect(prefs.apiUrl);

  try {
    const [charList, projList] = await Promise.all([
      client.listCharacters(),
      client.listProjects(),
    ]);
    characters = charList;
    projects = projList.filter((p) => !p.archivedAt);
    prefs.projectId = populateSelect(
      els.projectSelect,
      projects.map((p) => ({ value: p.id, label: p.name })),
      prefs.projectId,
      "暂无项目",
      isBusy,
    );
    syncCharacterSelectForProject();
    await loadEpisodesForProject(prefs.projectId, { preserveOverrides: true });
    await savePreferences(prefs);
    await persistFormCache();
  } catch {
    setStatus("连接成功，但加载角色/项目列表失败。", "error");
  }

  updateActionButtons();
}

async function runScan(): Promise<void> {
  if (isBusy) return;

  const prevChatId = lastScan?.chatId ?? "";
  lightbox.close();
  clearPreviewCache();
  renderFailureList(els, []);
  els.progressWrap.hidden = true;
  els.progressBar.style.width = "0%";
  setStatus("正在扫描当前对话...");

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url ?? "";

  if (!tab?.id || !tabUrl.startsWith("https://gemini.google.com/")) {
    activeTabId = null;
    lastScan = null;
    selectedIndices.clear();
    els.subtitleEl.textContent = "非 Gemini 页面";
    els.subtitleEl.title = "未检测到 Gemini 页面";
    els.selectorHealthWarn.hidden = true;
    showNotice("请先打开 https://gemini.google.com/ 对话页面，再点击扩展图标。");
    applyTopTabView(prefs.topTab);
    setStatus("");
    return;
  }

  activeTabId = tab.id;
  showNotice(null);
  applyTopTabView(prefs.topTab);

  try {
    const result = await scanGeminiTab(tab.id);
    const sameChat = Boolean(prevChatId && prevChatId === result.chatId);
    if (!sameChat) {
      shotOverrides.clear();
    } else {
      const validIndices = new Set(result.images.map((i) => i.index));
      for (const k of shotOverrides.keys()) {
        if (!validIndices.has(k)) shotOverrides.delete(k);
      }
    }
    lastScan = result;
    const healthWarnings = result.selectorHealth?.warnings ?? [];
    if (result.selectorHealth && !result.selectorHealth.ok && healthWarnings.length > 0) {
      els.selectorHealthWarn.textContent = `选择器健康告警：${healthWarnings.join(" ")}`;
      els.selectorHealthWarn.hidden = false;
    } else {
      els.selectorHealthWarn.hidden = true;
    }
    const allIndices = result.images.map((img) => img.index);
    selectedIndices =
      prefs.targetMode === "character"
        ? selectLastIndices(
            allIndices,
            defaultCharacterSelectionCount(allIndices.length),
          )
        : new Set(allIndices);
    const chatLabel = result.chatTitle || result.chatId || "Gemini 对话";
    els.subtitleEl.textContent = chatLabel;
    els.subtitleEl.title = chatLabel;

    defaultArchiveName = buildArchiveFilename({
      chatTitle: result.chatTitle,
      chatId: result.chatId,
    });
    els.filenameInput.value = defaultArchiveName;
    renderThumbnails(result.images);
    setStatus(result.images.length === 0 ? "当前已加载区域未发现模型生成的图片。" : "");
  } catch (err) {
    lastScan = null;
    selectedIndices.clear();
    renderThumbnails([]);
    setStatus(`扫描失败：${err instanceof Error ? err.message : String(err)}`, "error");
  }
}

function setBusy(busy: boolean): void {
  isBusy = busy;
  els.refreshBtn.disabled = busy;
  els.filenameInput.disabled = busy;
  els.characterSelect.disabled = busy || characters.length === 0;
  els.projectSelect.disabled = busy || projects.length === 0;
  els.episodeSelect.disabled = busy || episodes.length === 0;
  els.strategySelect.disabled = busy;
  els.startShotSelect.disabled = busy || episodeShots.length === 0;
  updateActionButtons();
}

/**
 * Re-fetch the target right before sending and ask before overwriting existing
 * content. Stays busy while asking so the selection cannot change underneath.
 */
async function confirmOverwriteIfNeeded(selected: ExtractedImage[]): Promise<boolean> {
  if (prefs.targetMode === "project_assets") return true;

  const client = new StoryloomClient(prefs.apiUrl);
  setBusy(true);
  setStatus("正在检查目标是否已有内容...");
  let message = "";
  try {
    if (prefs.targetMode === "project") {
      const fresh = extractEpisodeShotOptions(await client.getEpisode(prefs.episodeId));
      if (shotStateChanged(episodeShots, fresh)) {
        setBusy(false);
        await loadEpisodeShots(prefs.episodeId);
        setStatus("镜头状态已变化，请检查分配后再发送。", "error");
        return false;
      }
      const labels = findOverwrittenShotLabels({
        orderedSelectedIndices: selected.map((img) => img.index),
        assignments: getEffectiveEpisodeMap(),
        shots: fresh,
      });
      if (labels.length > 0) {
        message = `将覆盖 ${labels.length} 个已有图的镜头：${labels.join("、")}。确认覆盖？`;
      }
    } else {
      const character = await client.getCharacter(prefs.characterId);
      const kinds =
        selected.length === CHARACTER_FULL_IMAGE_COUNT
          ? (["real", "avatar", "portrait"] as const)
          : (["avatar", "portrait"] as const);
      const overwritten = findOverwrittenCharacterImageParts(character, kinds);
      if (overwritten.length > 0) {
        message = `角色「${character.name}」已有 ${overwritten.join("、")}，将被直接覆盖。确认覆盖？`;
      }
    }
  } catch (err) {
    setBusy(false);
    setStatus(`检查目标失败：${err instanceof Error ? err.message : String(err)}`, "error");
    return false;
  }

  setStatus("");
  const ok = message ? await confirmBar.ask(message) : true;
  setBusy(false);
  if (!ok) setStatus("已取消发送。");
  return ok;
}

async function handleSendToStoryloom(): Promise<void> {
  const selected = getSelectedImages();
  if (isBusy || !lastScan || !activeTabId || !apiOnline || selected.length === 0) return;
  if (prefs.targetMode === "character" && !isValidCharacterSelectionCount(selected.length)) {
    return;
  }

  const plan = buildUploadPlan({
    selected,
    prefs,
    episodeShots: getActiveSlotOptions(),
    episodeMap: getEffectiveEpisodeMap(),
  });
  if (plan.length === 0) {
    setStatus("没有可发送的目标槽位，请先为所选图片分配目标。", "error");
    return;
  }
  if (!(await confirmOverwriteIfNeeded(selected))) return;

  setBusy(true);
  renderFailureList(els, []);
  els.progressWrap.hidden = false;
  els.progressBar.style.width = "0%";
  setStatus(`正在上传 0 / ${plan.length} 到 Storyloom...`);

  try {
    const { uploaded, failures } = await executeStoryloomUpload({
      plan,
      totalInChat: lastScan.images.length,
      tabId: activeTabId,
      apiUrl: prefs.apiUrl,
      fetchImage: fetchImageCached,
      onProgress: (completed, total, failed) => {
        els.progressBar.style.width = `${Math.round((completed / total) * 100)}%`;
        const failSuffix = failed > 0 ? `（失败 ${failed}）` : "";
        setStatus(`正在上传 ${completed} / ${total}${failSuffix}...`);
      },
    });

    renderFailureList(els, failures);
    if (uploaded === 0) {
      setStatus("所有图片均上传失败，请展开上方失败详情查看。", "error");
    } else if (failures.length > 0) {
      setStatus(
        `已发送 ${uploaded}/${plan.length} 张图片到 Storyloom（${failures.length} 张失败）。`,
        "success",
      );
    } else {
      const destText =
        prefs.targetMode === "character"
          ? `角色「${els.characterSelect.selectedOptions[0]?.textContent ?? ""}」`
          : prefs.targetMode === "project_assets"
            ? `项目「${els.projectSelect.selectedOptions[0]?.textContent ?? ""}」素材库`
            : `剧集「${els.episodeSelect.selectedOptions[0]?.textContent ?? ""}」`;
      setStatus(`已完成！已发送 ${uploaded} 张图片到 ${destText}`, "success");
    }

    if (prefs.targetMode === "project" && uploaded > 0) {
      await loadEpisodeShots(prefs.episodeId);
    } else if (prefs.targetMode === "project_assets" && uploaded > 0) {
      await loadProjectAssetSlots(prefs.projectId);
    }
  } catch (err) {
    setStatus(`发送失败：${err instanceof Error ? err.message : String(err)}`, "error");
  } finally {
    setBusy(false);
  }
}

async function handleDownloadZip(): Promise<void> {
  const selected = getSelectedImages();
  if (isBusy || !lastScan || !activeTabId || selected.length === 0) return;

  setZipDrawerOpen(false);
  setBusy(true);
  renderFailureList(els, []);
  els.progressWrap.hidden = false;
  els.progressBar.style.width = "0%";
  setStatus(`正在下载 0 / ${selected.length}...`);

  try {
    const { packed, filename, failures } = await executeZipExport({
      selected,
      tabId: activeTabId,
      rawFilename: els.filenameInput.value,
      defaultFilename: defaultArchiveName,
      fetchImage: fetchImageCached,
      onProgress: (completed, total, failed) => {
        els.progressBar.style.width = `${Math.round((completed / total) * 100)}%`;
        const failSuffix = failed > 0 ? `（失败 ${failed}）` : "";
        setStatus(`正在下载 ${completed} / ${total}${failSuffix}...`);
      },
      onPacking: (count) => setStatus(`正在打包 ${count} 张图片...`),
    });

    renderFailureList(els, failures);
    if (packed === 0) {
      setStatus("所有图片均下载失败，未生成压缩包。", "error");
    } else if (failures.length > 0) {
      setStatus(`已打包 ${packed}/${selected.length} 张图片（跳过 ${failures.length} 张失败项）。`, "success");
    } else {
      setStatus(`已完成！共打包 ${packed} 张图片 → ${filename}`, "success");
    }
  } catch (err) {
    setStatus(`打包失败：${err instanceof Error ? err.message : String(err)}`, "error");
  } finally {
    setBusy(false);
  }
}

function bindEvents(): void {
  topTabPatchBtn.addEventListener("click", () => {
    if (isBusy) return;
    applyTopTabView("patch");
    void savePreferences(prefs);
  });

  topTabCaptureBtn.addEventListener("click", () => {
    if (isBusy) return;
    applyTopTabView("capture");
    void savePreferences(prefs);
    void runScan();
  });

  els.connPill.addEventListener("click", () => {
    els.settingsBox.hidden = !els.settingsBox.hidden;
    if (!els.settingsBox.hidden) {
      els.apiUrlInput.value = prefs.apiUrl;
      els.apiUrlInput.focus();
    }
  });

  els.saveApiBtn.addEventListener("click", () => {
    prefs.apiUrl = normalizeApiUrl(els.apiUrlInput.value, DEFAULT_STORYLOOM_API_URL);
    els.apiUrlInput.value = prefs.apiUrl;
    els.settingsBox.hidden = true;
    sseClient.close();
    void savePreferences(prefs).then(() => refreshStoryloomConnection());
  });

  els.modeProjBtn.addEventListener("click", () => {
    if (isBusy) return;
    prefs.targetMode = "project";
    shotOverrides.clear();
    syncEpisodeSelectForCurrentMode();
    syncStartShotSelectForCurrentMode();
    void savePreferences(prefs);
    updateActionButtons();
  });

  els.modeAssetsBtn.addEventListener("click", () => {
    if (isBusy) return;
    prefs.targetMode = "project_assets";
    shotOverrides.clear();
    syncEpisodeSelectForCurrentMode();
    void savePreferences(prefs);
    void loadProjectAssetSlots(prefs.projectId);
  });

  els.modeCharBtn.addEventListener("click", () => {
    if (isBusy) return;
    prefs.targetMode = "character";
    if (lastScan) {
      const desired = defaultCharacterSelectionCount(lastScan.images.length);
      if (selectedIndices.size > desired) {
        const orderedSelected = lastScan.images
          .map((img) => img.index)
          .filter((idx) => selectedIndices.has(idx));
        selectedIndices = selectLastIndices(orderedSelected, desired);
      }
    }
    void savePreferences(prefs);
    updateActionButtons();
  });

  els.projectSelect.addEventListener("change", () => {
    prefs.projectId = els.projectSelect.value;
    prefs.episodeId = "";
    prefs.assetEpisodeFilter = "";
    prefs.startShotKey = "";
    syncCharacterSelectForProject({ preferProjectFirst: true });
    void savePreferences(prefs);
    void loadEpisodesForProject(prefs.projectId);
  });

  els.episodeSelect.addEventListener("change", () => {
    if (prefs.targetMode === "project_assets") {
      prefs.assetEpisodeFilter = els.episodeSelect.value;
      prefs.startShotKey = "";
      void savePreferences(prefs);
      void loadProjectAssetSlots(prefs.projectId);
      return;
    }
    prefs.episodeId = els.episodeSelect.value;
    prefs.startShotKey = "";
    void savePreferences(prefs);
    void loadEpisodeShots(prefs.episodeId);
  });

  els.strategySelect.addEventListener("change", () => {
    prefs.fillStrategy = els.strategySelect.value as EpisodeFillStrategy;
    shotOverrides.clear();
    void savePreferences(prefs);
    updateActionButtons();
  });

  els.switchOverwriteBtn.addEventListener("click", () => {
    if (isBusy) return;
    prefs.fillStrategy = "overwrite_from";
    els.strategySelect.value = "overwrite_from";
    shotOverrides.clear();
    void savePreferences(prefs);
    updateActionButtons();
  });

  els.startShotSelect.addEventListener("change", () => {
    prefs.startShotKey = els.startShotSelect.value;
    shotOverrides.clear();
    void savePreferences(prefs);
    updateActionButtons();
  });

  els.characterSelect.addEventListener("change", () => {
    prefs.characterId = els.characterSelect.value;
    void savePreferences(prefs);
    updateActionButtons();
  });

  els.resetMapBtn.addEventListener("click", () => {
    if (isBusy) return;
    shotOverrides.clear();
    updateActionButtons();
  });

  els.invertSelBtn.addEventListener("click", () => {
    if (!lastScan || isBusy) return;
    selectedIndices = invertSelection(
      lastScan.images.map((i) => i.index),
      selectedIndices,
    );
    updateActionButtons();
  });

  els.selectAllBtn.addEventListener("click", () => {
    if (!lastScan || isBusy) return;
    selectedIndices = new Set(lastScan.images.map((i) => i.index));
    updateActionButtons();
  });

  els.clearSelBtn.addEventListener("click", () => {
    if (!lastScan || isBusy) return;
    selectedIndices.clear();
    updateActionButtons();
  });

  els.sendBtn.addEventListener("click", () => void handleSendToStoryloom());
  els.downloadBtn.addEventListener("click", () => void handleDownloadZip());

  els.zipEditBtn.addEventListener("click", () => {
    if (isBusy) return;
    setZipDrawerOpen(els.zipDrawer.hidden);
  });

  els.zipDrawerCloseBtn.addEventListener("click", () => setZipDrawerOpen(false));
  els.zipDrawerDownloadBtn.addEventListener("click", () => void handleDownloadZip());

  els.filenameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleDownloadZip();
    } else if (e.key === "Escape") {
      setZipDrawerOpen(false);
    }
  });

  els.failureToggleBtn.addEventListener("click", () => {
    const expanded = !els.failureList.hidden;
    els.failureList.hidden = expanded;
    els.failureToggleBtn.textContent = expanded ? "展开详情" : "收起详情";
  });

  els.refreshBtn.addEventListener("click", () => {
    void Promise.all([runScan(), refreshStoryloomConnection()]);
  });

  window.addEventListener("pagehide", () => sseClient.close());
  window.addEventListener("unload", () => sseClient.close());
}

async function init(): Promise<void> {
  els.storageWarn.hidden = isExtensionStorageAvailable();
  bindEvents();
  prefs = await loadPreferences();
  els.apiUrlInput.value = prefs.apiUrl;
  els.strategySelect.value = prefs.fillStrategy;
  applyTopTabView(prefs.topTab);

  const cached = await loadFormCache(prefs.apiUrl);
  if (cached) {
    characters = cached.characters;
    projects = cached.projects;
    episodes = cached.episodes;
    episodeShots = cached.episodeShots;
    hydrateFormSelectsFromState();
  }

  updateActionButtons();
  await Promise.all([runScan(), refreshStoryloomConnection()]);
  applyTopTabView(prefs.topTab);
}

void init();
