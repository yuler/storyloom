import {
  downloadImagesBatch,
  fetchSingleImage,
  type DownloadFailure,
  type FetchBinaryResult,
} from "./lib/downloader.ts";
import { EXTRACTOR_VERSION } from "./lib/extractor.ts";
import {
  CANVAS_ONLY_KEY,
  CHARACTER_KIND_LABELS,
  computeCharacterKinds,
  computeEpisodeAssignments,
  extractEpisodeShotOptions,
} from "./lib/mapping.ts";
import { buildArchiveFilename, normalizeArchiveFilename } from "./lib/naming.ts";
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
  uploadImagesBatch,
  type UploadPlanItem,
} from "./lib/storyloom.ts";
import type {
  CharacterImageKind,
  EpisodeFillStrategy,
  EpisodeShotOption,
  ExtractedImage,
  PopupPreferences,
  ScanResult,
  StoryloomCharacter,
  StoryloomEpisodeSummary,
  StoryloomProject,
} from "./lib/types.ts";
import { createZipBlob } from "./lib/zip.ts";

const countEl = document.getElementById("image-count") as HTMLElement;
const selectedCountEl = document.getElementById("selected-count") as HTMLElement;
const subtitleEl = document.getElementById("chat-subtitle") as HTMLElement;
const connPill = document.getElementById("conn-pill") as HTMLButtonElement;
const connLabel = document.getElementById("conn-label") as HTMLElement;
const settingsBox = document.getElementById("settings-box") as HTMLElement;
const apiUrlInput = document.getElementById("api-url-input") as HTMLInputElement;
const saveApiBtn = document.getElementById("save-api-btn") as HTMLButtonElement;
const refreshBtn = document.getElementById("refresh-btn") as HTMLButtonElement;
const noticeBox = document.getElementById("notice-box") as HTMLElement;
const mainControls = document.getElementById("main-controls") as HTMLElement;
const modeProjBtn = document.getElementById("mode-project-btn") as HTMLButtonElement;
const modeCharBtn = document.getElementById("mode-character-btn") as HTMLButtonElement;
const offlineHint = document.getElementById("offline-hint") as HTMLElement;
const projectFields = document.getElementById("project-fields") as HTMLElement;
const characterFields = document.getElementById("character-fields") as HTMLElement;
const projectSelect = document.getElementById("project-select") as HTMLSelectElement;
const episodeSelect = document.getElementById("episode-select") as HTMLSelectElement;
const strategySelect = document.getElementById("strategy-select") as HTMLSelectElement;
const startShotWrap = document.getElementById("start-shot-wrap") as HTMLElement;
const startShotSelect = document.getElementById("start-shot-select") as HTMLSelectElement;
const episodeMeta = document.getElementById("episode-meta") as HTMLElement;
const characterSelect = document.getElementById("character-select") as HTMLSelectElement;
const kindSelect = document.getElementById("kind-select") as HTMLSelectElement;
const targetWarn = document.getElementById("target-warn") as HTMLElement;
const resetMapBtn = document.getElementById("reset-map-btn") as HTMLButtonElement;
const selectAllBtn = document.getElementById("select-all-btn") as HTMLButtonElement;
const clearSelBtn = document.getElementById("clear-sel-btn") as HTMLButtonElement;
const thumbGrid = document.getElementById("thumb-grid") as HTMLElement;
const sendBtn = document.getElementById("send-btn") as HTMLButtonElement;
const filenameInput = document.getElementById("filename-input") as HTMLInputElement;
const downloadBtn = document.getElementById("download-btn") as HTMLButtonElement;
const progressWrap = document.getElementById("progress-wrap") as HTMLElement;
const progressBar = document.getElementById("progress-bar") as HTMLElement;
const statusText = document.getElementById("status-text") as HTMLElement;
const failureBox = document.getElementById("failure-box") as HTMLElement;
const failureList = document.getElementById("failure-list") as HTMLElement;

let activeTabId: number | null = null;
let lastScan: ScanResult | null = null;
let selectedIndices = new Set<number>();
let defaultArchiveName = "gemini-images.zip";
let isBusy = false;

let prefs: PopupPreferences = { ...DEFAULT_PREFERENCES };
let apiOnline = false;
let characters: StoryloomCharacter[] = [];
let projects: StoryloomProject[] = [];
let episodes: StoryloomEpisodeSummary[] = [];
let episodeShots: EpisodeShotOption[] = [];

const shotOverrides = new Map<number, string>();
const kindOverrides = new Map<number, CharacterImageKind>();

const binaryCache = new Map<string, FetchBinaryResult>();
const previewObjectUrls: string[] = [];

function clearPreviewCache(): void {
  binaryCache.clear();
  for (const url of previewObjectUrls.splice(0)) {
    URL.revokeObjectURL(url);
  }
}

function setStatus(message: string, tone: "normal" | "success" | "error" = "normal"): void {
  statusText.textContent = message;
  statusText.dataset.tone = tone;
}

function showNotice(message: string | null): void {
  if (!message) {
    noticeBox.hidden = true;
    noticeBox.textContent = "";
    return;
  }
  noticeBox.hidden = false;
  noticeBox.textContent = message;
}

function renderFailures(failures: DownloadFailure[]): void {
  failureList.innerHTML = "";
  if (failures.length === 0) {
    failureBox.hidden = true;
    return;
  }
  failureBox.hidden = false;
  for (const item of failures) {
    const li = document.createElement("li");
    const seq = String(item.index).padStart(2, "0");
    li.textContent = `#${seq}: ${item.reason}`;
    failureList.appendChild(li);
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

function populateSelect(
  select: HTMLSelectElement,
  items: Array<{ value: string; label: string }>,
  preferredValue: string,
  emptyLabel: string,
): string {
  const nextOptions =
    items.length === 0 ? [{ value: "", label: emptyLabel }] : items;
  const sameOptions =
    select.options.length === nextOptions.length &&
    nextOptions.every((item, i) => {
      const opt = select.options[i];
      return opt?.value === item.value && opt?.textContent === item.label;
    });

  if (!sameOptions) {
    select.innerHTML = "";
    for (const item of nextOptions) {
      const opt = document.createElement("option");
      opt.value = item.value;
      opt.textContent = item.label;
      select.appendChild(opt);
    }
  }

  if (items.length === 0) {
    select.value = "";
    select.disabled = true;
    return "";
  }

  select.disabled = isBusy;
  const matched = items.some((i) => i.value === preferredValue)
    ? preferredValue
    : items[0]!.value;
  if (select.value !== matched) {
    select.value = matched;
  }
  return matched;
}

function getEffectiveEpisodeMap(): Map<number, string> {
  return computeEpisodeAssignments({
    images: lastScan?.images ?? [],
    selectedIndices,
    shots: episodeShots,
    strategy: prefs.fillStrategy,
    startShotKey: prefs.startShotKey,
    overrides: shotOverrides,
  });
}

function getEffectiveCharacterMap(): Map<number, CharacterImageKind> {
  return computeCharacterKinds({
    images: lastScan?.images ?? [],
    defaultKind: prefs.characterKind,
    overrides: kindOverrides,
  });
}

function populateThumbSelectOptions(
  select: HTMLSelectElement,
  currentValue: string,
  selected: boolean,
): void {
  const nextOptions: Array<{ value: string; label: string }> =
    prefs.targetMode === "character"
      ? (["avatar", "portrait", "real"] as const).map((kind) => ({
          value: kind,
          label: CHARACTER_KIND_LABELS[kind],
        }))
      : [
          ...episodeShots.map((shot) => {
            const shortSeq = String(shot.order).padStart(2, "0");
            return {
              value: shot.key,
              label: shot.hasImage
                ? `→ 镜${shortSeq} (已有图)`
                : `→ 镜头 ${shortSeq}`,
            };
          }),
          { value: CANVAS_ONLY_KEY, label: "仅放画布" },
        ];

  const sameOptions =
    select.options.length === nextOptions.length &&
    nextOptions.every((item, i) => {
      const opt = select.options[i];
      return opt?.value === item.value && opt?.textContent === item.label;
    });

  if (!sameOptions) {
    select.innerHTML = "";
    for (const item of nextOptions) {
      const opt = document.createElement("option");
      opt.value = item.value;
      opt.textContent = item.label;
      select.appendChild(opt);
    }
  }

  if (select.value !== currentValue) {
    select.value = currentValue;
  }
  select.disabled = isBusy || !selected;
}

function syncThumbnailControls(): void {
  const epMap = prefs.targetMode === "project" ? getEffectiveEpisodeMap() : null;
  const charMap = prefs.targetMode === "character" ? getEffectiveCharacterMap() : null;

  for (const card of thumbGrid.querySelectorAll<HTMLElement>(".thumb-card")) {
    const idx = Number(card.dataset.index);
    const checked = selectedIndices.has(idx);
    card.dataset.selected = String(checked);
    const check = card.querySelector<HTMLElement>(".thumb-check");
    if (check) check.textContent = checked ? "✓" : "";

    const select = card.querySelector<HTMLSelectElement>(".thumb-select");
    if (select) {
      const val =
        prefs.targetMode === "character"
          ? (charMap?.get(idx) ?? prefs.characterKind)
          : (epMap?.get(idx) ?? CANVAS_ONLY_KEY);
      populateThumbSelectOptions(select, val, checked);
    }
  }
}

function updateActionButtons(): void {
  const selectedCount = selectedIndices.size;
  const totalCount = lastScan?.images.length ?? 0;

  countEl.textContent = String(totalCount);
  selectedCountEl.textContent = String(selectedCount);
  selectAllBtn.disabled = isBusy || totalCount === 0 || selectedCount === totalCount;
  clearSelBtn.disabled = isBusy || selectedCount === 0;

  const hasOverrides =
    prefs.targetMode === "project" ? shotOverrides.size > 0 : kindOverrides.size > 0;
  resetMapBtn.hidden = !hasOverrides;

  downloadBtn.disabled = isBusy || selectedCount === 0;
  downloadBtn.textContent = selectedCount > 0 ? `下载 ZIP (${selectedCount})` : "下载 ZIP";

  const isProject = prefs.targetMode === "project";
  modeProjBtn.setAttribute("aria-selected", String(isProject));
  modeCharBtn.setAttribute("aria-selected", String(!isProject));
  projectFields.hidden = !isProject;
  characterFields.hidden = isProject;
  startShotWrap.hidden =
    !isProject || prefs.fillStrategy !== "overwrite_from" || episodeShots.length === 0;

  if (isProject && apiOnline && prefs.episodeId) {
    const emptyCount = episodeShots.filter((s) => !s.hasImage).length;
    episodeMeta.hidden = false;
    episodeMeta.textContent =
      episodeShots.length === 0
        ? "当前剧集尚无分镜，图片将作为独立节点追加到画布。"
        : `共 ${episodeShots.length} 个镜头（空白 ${emptyCount} 个），可在缩略图下方单独调整。`;
  } else {
    episodeMeta.hidden = true;
  }

  let warnMessage = "";
  let canSend = !isBusy && apiOnline && selectedCount > 0;

  if (!isProject) {
    if (!prefs.characterId) {
      canSend = false;
    } else {
      const kindMap = getEffectiveCharacterMap();
      const avatarCount = getSelectedImages().filter(
        (img) => kindMap.get(img.index) === "avatar",
      ).length;
      if (avatarCount > 1) {
        canSend = false;
        warnMessage = `「头像」仅支持单张，当前有 ${avatarCount} 张设为头像，请调整缩略图下方分类。`;
      }
    }
  } else if (!prefs.episodeId) {
    canSend = false;
  }

  targetWarn.hidden = !warnMessage;
  targetWarn.textContent = warnMessage;

  sendBtn.disabled = !canSend;
  sendBtn.textContent =
    selectedCount > 0 ? `发送到 Storyloom（${selectedCount} 张）` : "发送到 Storyloom";

  syncThumbnailControls();
}

function renderThumbnails(images: ExtractedImage[]): void {
  thumbGrid.innerHTML = "";
  if (images.length === 0) {
    const empty = document.createElement("div");
    empty.className = "thumb-empty";
    empty.textContent = "未识别到模型生成的图片（长对话请先向上滚动再点 ↻ 重新扫描）";
    thumbGrid.appendChild(empty);
    updateActionButtons();
    return;
  }

  for (const img of images) {
    const card = document.createElement("div");
    card.className = "thumb-card";
    card.dataset.index = String(img.index);
    card.dataset.selected = String(selectedIndices.has(img.index));

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "thumb-btn";
    btn.title = img.alt ? `#${String(img.index).padStart(2, "0")} ${img.alt}` : `#${img.index}`;

    const badge = document.createElement("span");
    badge.className = "thumb-badge";
    badge.textContent = `#${String(img.index).padStart(2, "0")}`;

    const check = document.createElement("span");
    check.className = "thumb-check";
    check.textContent = selectedIndices.has(img.index) ? "✓" : "";

    const placeholder = document.createElement("div");
    placeholder.className = "thumb-placeholder";
    placeholder.textContent = "加载中";
    btn.append(placeholder, badge, check);

    btn.addEventListener("click", () => {
      if (isBusy) return;
      if (selectedIndices.has(img.index)) {
        selectedIndices.delete(img.index);
      } else {
        selectedIndices.add(img.index);
      }
      updateActionButtons();
    });

    const select = document.createElement("select");
    select.className = "thumb-select";
    select.title = "单独调整该图片的去向";
    select.addEventListener("change", () => {
      if (prefs.targetMode === "character") {
        kindOverrides.set(img.index, select.value as CharacterImageKind);
      } else {
        shotOverrides.set(img.index, select.value);
      }
      updateActionButtons();
    });

    card.append(btn, select);
    thumbGrid.appendChild(card);
    void loadThumbnailInto(btn, placeholder, img);
  }

  updateActionButtons();
}

async function loadThumbnailInto(
  container: HTMLElement,
  placeholder: HTMLElement,
  image: ExtractedImage,
): Promise<void> {
  try {
    let previewSrc = image.originalUrl;
    if (image.originalUrl.startsWith("blob:")) {
      const result = await fetchImageCached(image);
      const mime = result.contentType?.split(";")[0]?.trim() || "image/png";
      const copy = new Uint8Array(result.bytes.byteLength);
      copy.set(result.bytes);
      previewSrc = URL.createObjectURL(new Blob([copy], { type: mime }));
      previewObjectUrls.push(previewSrc);
    }

    const el = document.createElement("img");
    el.className = "thumb-img";
    el.src = previewSrc;
    el.alt = `#${image.index}`;
    el.loading = "lazy";
    if (placeholder.parentNode === container) {
      container.replaceChild(el, placeholder);
    }
  } catch {
    placeholder.textContent = `#${String(image.index).padStart(2, "0")}`;
  }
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

function hydrateFormSelectsFromState(): void {
  prefs.characterId = populateSelect(
    characterSelect,
    characters.map((c) => ({ value: c.id, label: c.name })),
    prefs.characterId,
    "暂无角色",
  );
  prefs.projectId = populateSelect(
    projectSelect,
    projects.map((p) => ({ value: p.id, label: p.name })),
    prefs.projectId,
    "暂无项目",
  );
  prefs.episodeId = populateSelect(
    episodeSelect,
    episodes.map((ep) => ({ value: ep.id, label: ep.name })),
    prefs.episodeId,
    "暂无剧集",
  );
  prefs.startShotKey = populateSelect(
    startShotSelect,
    episodeShots.map((s) => ({
      value: s.key,
      label: s.hasImage ? `${s.label}（已有图）` : s.label,
    })),
    prefs.startShotKey,
    "暂无镜头",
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
    prefs.startShotKey = populateSelect(startShotSelect, [], "", "暂无镜头");
    updateActionButtons();
    return;
  }

  const client = new StoryloomClient(prefs.apiUrl);
  try {
    const detail = await client.getEpisode(episodeId);
    episodeShots = extractEpisodeShotOptions(detail);
    prefs.startShotKey = populateSelect(
      startShotSelect,
      episodeShots.map((s) => ({
        value: s.key,
        label: s.hasImage ? `${s.label}（已有图）` : s.label,
      })),
      prefs.startShotKey,
      "暂无镜头",
    );
    await persistFormCache();
  } catch {
    episodeShots = [];
    prefs.startShotKey = populateSelect(startShotSelect, [], "", "加载镜头失败");
  }
  updateActionButtons();
}

async function loadEpisodesForProject(
  projectId: string,
  options?: { preserveOverrides?: boolean },
): Promise<void> {
  if (!apiOnline || !projectId) {
    episodes = [];
    prefs.episodeId = populateSelect(episodeSelect, [], "", "暂无剧集");
    await loadEpisodeShots("", options);
    return;
  }

  const client = new StoryloomClient(prefs.apiUrl);
  try {
    const project = await client.getProject(projectId);
    episodes = (project.episodes ?? []).filter((ep) => !ep.archivedAt);
    prefs.episodeId = populateSelect(
      episodeSelect,
      episodes.map((ep) => ({ value: ep.id, label: ep.name })),
      prefs.episodeId,
      "暂无剧集",
    );
    await savePreferences(prefs);
    await loadEpisodeShots(prefs.episodeId, options);
  } catch {
    episodes = [];
    prefs.episodeId = populateSelect(episodeSelect, [], "", "加载剧集失败");
    await loadEpisodeShots("", options);
  }
}

async function refreshStoryloomConnection(): Promise<void> {
  connPill.dataset.state = "checking";
  connLabel.textContent = "检测中";
  offlineHint.hidden = true;

  const client = new StoryloomClient(prefs.apiUrl);
  const health = await client.checkHealth();
  apiOnline = health.ok;

  if (!apiOnline) {
    connPill.dataset.state = "offline";
    connLabel.textContent = "未连接";
    offlineHint.hidden = false;
    const reason = health.error ? `（${health.error}）` : "";
    offlineHint.textContent = `无法连接 ${prefs.apiUrl}${reason}。请确认本地 API 已启动，并在 chrome://extensions 刷新扩展以生效权限。`;
    characters = [];
    projects = [];
    episodes = [];
    episodeShots = [];
    populateSelect(characterSelect, [], "", "未连接 API");
    populateSelect(projectSelect, [], "", "未连接 API");
    populateSelect(episodeSelect, [], "", "未连接 API");
    populateSelect(startShotSelect, [], "", "未连接 API");
    updateActionButtons();
    return;
  }

  connPill.dataset.state = "online";
  connLabel.textContent = "已连接";
  offlineHint.hidden = true;

  try {
    const [charList, projList] = await Promise.all([
      client.listCharacters(),
      client.listProjects(),
    ]);
    characters = charList;
    projects = projList.filter((p) => !p.archivedAt);

    prefs.characterId = populateSelect(
      characterSelect,
      characters.map((c) => ({ value: c.id, label: c.name })),
      prefs.characterId,
      "暂无角色",
    );
    prefs.projectId = populateSelect(
      projectSelect,
      projects.map((p) => ({ value: p.id, label: p.name })),
      prefs.projectId,
      "暂无项目",
    );

    await loadEpisodesForProject(prefs.projectId, { preserveOverrides: true });
    await savePreferences(prefs);
    await persistFormCache();
  } catch {
    setStatus("连接成功，但加载角色/项目列表失败。", "error");
  }

  updateActionButtons();
}

async function scanTab(tabId: number): Promise<ScanResult> {
  try {
    const result = (await chrome.tabs.sendMessage(tabId, {
      type: "SCAN_GEMINI_IMAGES_V2",
    })) as ScanResult | undefined;
    if (result && result.extractorVersion === EXTRACTOR_VERSION) {
      return result;
    }
  } catch {
    // Content script not injected yet or stale listener ignored V2 message.
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });
  return (await chrome.tabs.sendMessage(tabId, {
    type: "SCAN_GEMINI_IMAGES_V2",
  })) as ScanResult;
}

async function runScan(): Promise<void> {
  if (isBusy) return;

  const prevChatId = lastScan?.chatId ?? "";
  clearPreviewCache();
  renderFailures([]);
  progressWrap.hidden = true;
  progressBar.style.width = "0%";
  setStatus("正在扫描当前对话...");

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url ?? "";

  if (!tab?.id || !tabUrl.startsWith("https://gemini.google.com/")) {
    activeTabId = null;
    lastScan = null;
    selectedIndices.clear();
    subtitleEl.textContent = "未检测到 Gemini 页面";
    mainControls.hidden = true;
    showNotice("请先打开 https://gemini.google.com/ 对话页面，再点击扩展图标。");
    setStatus("");
    return;
  }

  activeTabId = tab.id;
  mainControls.hidden = false;
  showNotice(null);

  try {
    const result = await scanTab(tab.id);
    const sameChat = Boolean(prevChatId && prevChatId === result.chatId);
    if (!sameChat) {
      shotOverrides.clear();
      kindOverrides.clear();
    } else {
      const validIndices = new Set(result.images.map((i) => i.index));
      for (const k of shotOverrides.keys()) {
        if (!validIndices.has(k)) shotOverrides.delete(k);
      }
      for (const k of kindOverrides.keys()) {
        if (!validIndices.has(k)) kindOverrides.delete(k);
      }
    }
    lastScan = result;
    selectedIndices = new Set(result.images.map((img) => img.index));
    subtitleEl.textContent = result.chatTitle || result.chatId || "Gemini 对话";

    defaultArchiveName = buildArchiveFilename({
      chatTitle: result.chatTitle,
      chatId: result.chatId,
    });
    filenameInput.value = defaultArchiveName;
    renderThumbnails(result.images);

    if (result.images.length === 0) {
      setStatus("当前已加载区域未发现模型生成的图片。");
    } else {
      setStatus(`已识别 ${result.images.length} 张模型图片。`);
    }
  } catch (err) {
    lastScan = null;
    selectedIndices.clear();
    renderThumbnails([]);
    setStatus(
      `扫描失败：${err instanceof Error ? err.message : String(err)}`,
      "error",
    );
  }
}

function setBusy(busy: boolean): void {
  isBusy = busy;
  refreshBtn.disabled = busy;
  filenameInput.disabled = busy;
  characterSelect.disabled = busy || characters.length === 0;
  kindSelect.disabled = busy;
  projectSelect.disabled = busy || projects.length === 0;
  episodeSelect.disabled = busy || episodes.length === 0;
  strategySelect.disabled = busy;
  startShotSelect.disabled = busy || episodeShots.length === 0;
  updateActionButtons();
}

async function handleSendToStoryloom(): Promise<void> {
  const selected = getSelectedImages();
  if (isBusy || !lastScan || !activeTabId || !apiOnline || selected.length === 0) {
    return;
  }

  let plan: UploadPlanItem[];
  if (prefs.targetMode === "character") {
    const kindMap = getEffectiveCharacterMap();
    plan = selected.map((image) => ({
      image,
      target: {
        mode: "character",
        characterId: prefs.characterId,
        kind: kindMap.get(image.index) ?? prefs.characterKind,
      },
    }));
  } else {
    const epMap = getEffectiveEpisodeMap();
    const shotByKey = new Map(episodeShots.map((s) => [s.key, s]));
    plan = selected.map((image) => {
      const assigned = epMap.get(image.index) ?? CANVAS_ONLY_KEY;
      const shot = assigned !== CANVAS_ONLY_KEY ? shotByKey.get(assigned) : undefined;
      return {
        image,
        target: {
          mode: "episode",
          episodeId: prefs.episodeId,
          storyboardShotId: shot?.storyboardShotId,
          shotId: shot?.shotId,
        },
      };
    });
  }

  setBusy(true);
  renderFailures([]);
  progressWrap.hidden = false;
  progressBar.style.width = "0%";
  const total = plan.length;
  setStatus(`正在上传 0 / ${total} 到 Storyloom...`);

  try {
    const client = new StoryloomClient(prefs.apiUrl);
    const { uploaded, failures } = await uploadImagesBatch({
      items: plan,
      totalInChat: lastScan.images.length,
      tabId: activeTabId,
      client,
      fetchImage: fetchImageCached,
      onProgress: ({ completed, failed }) => {
        const pct = Math.round((completed / total) * 100);
        progressBar.style.width = `${pct}%`;
        const failSuffix = failed > 0 ? `（失败 ${failed}）` : "";
        setStatus(`正在上传 ${completed} / ${total}${failSuffix}...`);
      },
    });

    renderFailures(failures);
    if (uploaded === 0) {
      setStatus("所有图片均上传失败，请检查下方错误详情。", "error");
    } else if (failures.length > 0) {
      setStatus(
        `已发送 ${uploaded}/${total} 张图片到 Storyloom（${failures.length} 张失败）。`,
        "success",
      );
    } else {
      const destText =
        prefs.targetMode === "character"
          ? `角色「${characterSelect.selectedOptions[0]?.textContent ?? ""}」`
          : `剧集「${episodeSelect.selectedOptions[0]?.textContent ?? ""}」`;
      setStatus(`已完成！已发送 ${uploaded} 张图片到 ${destText}`, "success");
    }

    if (prefs.targetMode === "project" && uploaded > 0) {
      await loadEpisodeShots(prefs.episodeId);
    }
  } catch (err) {
    setStatus(
      `发送失败：${err instanceof Error ? err.message : String(err)}`,
      "error",
    );
  } finally {
    setBusy(false);
  }
}

async function handleDownloadZip(): Promise<void> {
  const selected = getSelectedImages();
  if (isBusy || !lastScan || !activeTabId || selected.length === 0) {
    return;
  }

  setBusy(true);
  renderFailures([]);
  const total = selected.length;
  progressWrap.hidden = false;
  progressBar.style.width = "0%";
  setStatus(`正在下载 0 / ${total}...`);

  try {
    const { entries, failures } = await downloadImagesBatch({
      images: selected,
      tabId: activeTabId,
      fetchImage: fetchImageCached,
      onProgress: ({ completed, failed }) => {
        const pct = Math.round((completed / total) * 100);
        progressBar.style.width = `${pct}%`;
        const failSuffix = failed > 0 ? `（失败 ${failed}）` : "";
        setStatus(`正在下载 ${completed} / ${total}${failSuffix}...`);
      },
    });

    if (entries.length === 0) {
      renderFailures(failures);
      setStatus("所有图片均下载失败，未生成压缩包。", "error");
      return;
    }

    setStatus(`正在打包 ${entries.length} 张图片...`);
    const blob = createZipBlob(entries);
    const filename = normalizeArchiveFilename(filenameInput.value, defaultArchiveName);
    const objectUrl = URL.createObjectURL(blob);

    try {
      await chrome.downloads.download({
        url: objectUrl,
        filename,
        saveAs: false,
      });
    } finally {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    }

    renderFailures(failures);
    if (failures.length > 0) {
      setStatus(
        `已打包 ${entries.length}/${total} 张图片（跳过 ${failures.length} 张失败项）。`,
        "success",
      );
    } else {
      setStatus(`已完成！共打包 ${entries.length} 张图片 → ${filename}`, "success");
    }
  } catch (err) {
    setStatus(
      `打包失败：${err instanceof Error ? err.message : String(err)}`,
      "error",
    );
  } finally {
    setBusy(false);
  }
}

connPill.addEventListener("click", () => {
  settingsBox.hidden = !settingsBox.hidden;
  if (!settingsBox.hidden) {
    apiUrlInput.value = prefs.apiUrl;
    apiUrlInput.focus();
  }
});

saveApiBtn.addEventListener("click", () => {
  prefs.apiUrl = normalizeApiUrl(apiUrlInput.value, DEFAULT_STORYLOOM_API_URL);
  apiUrlInput.value = prefs.apiUrl;
  void savePreferences(prefs).then(() => refreshStoryloomConnection());
});

modeProjBtn.addEventListener("click", () => {
  if (isBusy) return;
  prefs.targetMode = "project";
  void savePreferences(prefs);
  updateActionButtons();
});

modeCharBtn.addEventListener("click", () => {
  if (isBusy) return;
  prefs.targetMode = "character";
  void savePreferences(prefs);
  updateActionButtons();
});

projectSelect.addEventListener("change", () => {
  prefs.projectId = projectSelect.value;
  prefs.episodeId = "";
  prefs.startShotKey = "";
  void savePreferences(prefs);
  void loadEpisodesForProject(prefs.projectId);
});

episodeSelect.addEventListener("change", () => {
  prefs.episodeId = episodeSelect.value;
  prefs.startShotKey = "";
  void savePreferences(prefs);
  void loadEpisodeShots(prefs.episodeId);
});

strategySelect.addEventListener("change", () => {
  prefs.fillStrategy = strategySelect.value as EpisodeFillStrategy;
  shotOverrides.clear();
  void savePreferences(prefs);
  updateActionButtons();
});

startShotSelect.addEventListener("change", () => {
  prefs.startShotKey = startShotSelect.value;
  shotOverrides.clear();
  void savePreferences(prefs);
  updateActionButtons();
});

characterSelect.addEventListener("change", () => {
  prefs.characterId = characterSelect.value;
  void savePreferences(prefs);
  updateActionButtons();
});

kindSelect.addEventListener("change", () => {
  prefs.characterKind = kindSelect.value as CharacterImageKind;
  kindOverrides.clear();
  void savePreferences(prefs);
  updateActionButtons();
});

resetMapBtn.addEventListener("click", () => {
  if (isBusy) return;
  if (prefs.targetMode === "project") {
    shotOverrides.clear();
  } else {
    kindOverrides.clear();
  }
  updateActionButtons();
});

selectAllBtn.addEventListener("click", () => {
  if (!lastScan || isBusy) return;
  selectedIndices = new Set(lastScan.images.map((i) => i.index));
  updateActionButtons();
});

clearSelBtn.addEventListener("click", () => {
  if (!lastScan || isBusy) return;
  selectedIndices.clear();
  updateActionButtons();
});

sendBtn.addEventListener("click", () => {
  void handleSendToStoryloom();
});

downloadBtn.addEventListener("click", () => {
  void handleDownloadZip();
});

refreshBtn.addEventListener("click", () => {
  // Only re-scan images when already connected so form selections stay untouched.
  if (apiOnline) {
    void runScan();
  } else {
    void Promise.all([runScan(), refreshStoryloomConnection()]);
  }
});

async function init(): Promise<void> {
  prefs = await loadPreferences();
  apiUrlInput.value = prefs.apiUrl;
  kindSelect.value = prefs.characterKind;
  strategySelect.value = prefs.fillStrategy;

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
}

void init();
