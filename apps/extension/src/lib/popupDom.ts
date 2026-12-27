import type { DownloadFailure } from "./downloader.ts";
import { buildThumbTargetOptions, getAssignmentTone } from "./selection.ts";
import type { EpisodeShotOption, ExtractedImage } from "./types.ts";

export function getPopupElements() {
  return {
    countEl: document.getElementById("image-count") as HTMLElement,
    selectedCountEl: document.getElementById("selected-count") as HTMLElement,
    subtitleEl: document.getElementById("chat-subtitle") as HTMLElement,
    connPill: document.getElementById("conn-pill") as HTMLButtonElement,
    connLabel: document.getElementById("conn-label") as HTMLElement,
    settingsBox: document.getElementById("settings-box") as HTMLElement,
    apiUrlInput: document.getElementById("api-url-input") as HTMLInputElement,
    saveApiBtn: document.getElementById("save-api-btn") as HTMLButtonElement,
    refreshBtn: document.getElementById("refresh-btn") as HTMLButtonElement,
    noticeBox: document.getElementById("notice-box") as HTMLElement,
    storageWarn: document.getElementById("storage-warn") as HTMLElement,
    selectorHealthWarn: document.getElementById("selector-health-warn") as HTMLElement,
    noticeText: document.getElementById("notice-text") as HTMLElement,
    mainControls: document.getElementById("main-controls") as HTMLElement,
    modeProjBtn: document.getElementById("mode-project-btn") as HTMLButtonElement,
    modeAssetsBtn: document.getElementById("mode-assets-btn") as HTMLButtonElement,
    modeCharBtn: document.getElementById("mode-character-btn") as HTMLButtonElement,
    offlineHint: document.getElementById("offline-hint") as HTMLElement,
    projectFields: document.getElementById("project-fields") as HTMLElement,
    characterFields: document.getElementById("character-fields") as HTMLElement,
    projectSelect: document.getElementById("project-select") as HTMLSelectElement,
    episodeSelect: document.getElementById("episode-select") as HTMLSelectElement,
    shotBadge: document.getElementById("shot-badge") as HTMLElement,
    strategySelect: document.getElementById("strategy-select") as HTMLSelectElement,
    startShotWrap: document.getElementById("start-shot-wrap") as HTMLElement,
    startShotSelect: document.getElementById("start-shot-select") as HTMLSelectElement,
    zeroEmptyBanner: document.getElementById("zero-empty-banner") as HTMLElement,
    switchOverwriteBtn: document.getElementById("switch-overwrite-btn") as HTMLButtonElement,
    characterSelect: document.getElementById("character-select") as HTMLSelectElement,
    characterSlotBadge: document.getElementById("character-slot-badge") as HTMLElement,
    targetWarn: document.getElementById("target-warn") as HTMLElement,
    resetMapBtn: document.getElementById("reset-map-btn") as HTMLButtonElement,
    invertSelBtn: document.getElementById("invert-sel-btn") as HTMLButtonElement,
    selectAllBtn: document.getElementById("select-all-btn") as HTMLButtonElement,
    clearSelBtn: document.getElementById("clear-sel-btn") as HTMLButtonElement,
    thumbGrid: document.getElementById("thumb-grid") as HTMLElement,
    sendBtn: document.getElementById("send-btn") as HTMLButtonElement,
    downloadBtn: document.getElementById("download-btn") as HTMLButtonElement,
    zipEditBtn: document.getElementById("zip-edit-btn") as HTMLButtonElement,
    zipDrawer: document.getElementById("zip-drawer") as HTMLElement,
    filenameInput: document.getElementById("filename-input") as HTMLInputElement,
    zipDrawerDownloadBtn: document.getElementById(
      "zip-drawer-download-btn",
    ) as HTMLButtonElement,
    zipDrawerCloseBtn: document.getElementById("zip-drawer-close-btn") as HTMLButtonElement,
    progressWrap: document.getElementById("progress-wrap") as HTMLElement,
    progressBar: document.getElementById("progress-bar") as HTMLElement,
    statusText: document.getElementById("status-text") as HTMLElement,
    failureBox: document.getElementById("failure-box") as HTMLElement,
    failureSummary: document.getElementById("failure-summary") as HTMLElement,
    failureToggleBtn: document.getElementById("failure-toggle-btn") as HTMLButtonElement,
    failureList: document.getElementById("failure-list") as HTMLElement,
  };
}

export type PopupElements = ReturnType<typeof getPopupElements>;

export function populateSelect(
  select: HTMLSelectElement,
  items: Array<{ value: string; label: string }>,
  preferredValue: string,
  emptyLabel: string,
  isBusy: boolean,
): string {
  const nextOptions = items.length === 0 ? [{ value: "", label: emptyLabel }] : items;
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

export interface SelectOptionGroup {
  label: string;
  items: Array<{ value: string; label: string }>;
}

export function populateGroupedSelect(
  select: HTMLSelectElement,
  groups: SelectOptionGroup[],
  preferredValue: string,
  emptyLabel: string,
  isBusy: boolean,
): string {
  const nonEmptyGroups = groups.filter((g) => g.items.length > 0);
  const allItems = nonEmptyGroups.flatMap((g) => g.items);

  select.innerHTML = "";
  if (allItems.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = emptyLabel;
    select.appendChild(opt);
    select.value = "";
    select.disabled = true;
    return "";
  }

  for (const group of nonEmptyGroups) {
    const optgroup = document.createElement("optgroup");
    optgroup.label = group.label;
    for (const item of group.items) {
      const opt = document.createElement("option");
      opt.value = item.value;
      opt.textContent = item.label;
      optgroup.appendChild(opt);
    }
    select.appendChild(optgroup);
  }

  select.disabled = isBusy;
  const matched = allItems.some((i) => i.value === preferredValue)
    ? preferredValue
    : allItems[0]!.value;
  if (select.value !== matched) {
    select.value = matched;
  }
  return matched;
}

export function renderFailureList(
  els: Pick<PopupElements, "failureBox" | "failureSummary" | "failureToggleBtn" | "failureList">,
  failures: DownloadFailure[],
): void {
  els.failureList.innerHTML = "";
  els.failureList.hidden = true;
  els.failureToggleBtn.textContent = "展开详情";
  if (failures.length === 0) {
    els.failureBox.hidden = true;
    return;
  }
  els.failureBox.hidden = false;
  els.failureSummary.textContent = `${failures.length} 张图片处理失败（已跳过）`;
  for (const item of failures) {
    const li = document.createElement("li");
    const seq = String(item.index).padStart(2, "0");
    li.textContent = `#${seq}: ${item.reason}`;
    els.failureList.appendChild(li);
  }
}

export function populateThumbSelectOptions(params: {
  select: HTMLSelectElement;
  shots: readonly EpisodeShotOption[];
  currentValue: string;
  selected: boolean;
  isBusy: boolean;
}): void {
  const { select, shots, currentValue, selected, isBusy } = params;
  const nextOptions = buildThumbTargetOptions({ shots });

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
  select.dataset.tone = getAssignmentTone({ value: currentValue, shots });
}

function createZoomIcon(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const circle = document.createElementNS(ns, "circle");
  circle.setAttribute("cx", "7");
  circle.setAttribute("cy", "7");
  circle.setAttribute("r", "4.5");

  const line = document.createElementNS(ns, "path");
  line.setAttribute("d", "m10.5 10.5 3 3");

  svg.append(circle, line);
  return svg;
}

export function renderThumbnailGrid(params: {
  thumbGrid: HTMLElement;
  images: ExtractedImage[];
  selectedIndices: ReadonlySet<number>;
  resolvePreviewUrl: (image: ExtractedImage) => Promise<string>;
  onCardClick: (imageIndex: number, shiftKey: boolean) => void;
  onZoomClick: (imageIndex: number) => void;
  onTargetChange: (imageIndex: number, value: string) => void;
}): void {
  const {
    thumbGrid,
    images,
    selectedIndices,
    resolvePreviewUrl,
    onCardClick,
    onZoomClick,
    onTargetChange,
  } = params;

  thumbGrid.innerHTML = "";
  if (images.length === 0) {
    const empty = document.createElement("div");
    empty.className = "thumb-empty";
    empty.textContent = "未识别到模型生成的图片（长对话请先向上滚动再点右上角刷新）";
    thumbGrid.appendChild(empty);
    return;
  }

  for (const img of images) {
    const card = document.createElement("div");
    card.className = "thumb-card";
    card.dataset.index = String(img.index);
    card.dataset.selected = String(selectedIndices.has(img.index));

    const media = document.createElement("div");
    media.className = "thumb-media";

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

    btn.addEventListener("click", (e) => onCardClick(img.index, e.shiftKey));

    const zoomBtn = document.createElement("button");
    zoomBtn.type = "button";
    zoomBtn.className = "thumb-zoom-btn";
    zoomBtn.title = "放大预览";
    zoomBtn.appendChild(createZoomIcon());
    zoomBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      onZoomClick(img.index);
    });

    const roleBadge = document.createElement("span");
    roleBadge.className = "thumb-role-badge";
    roleBadge.hidden = true;

    media.append(btn, roleBadge, zoomBtn);

    const select = document.createElement("select");
    select.className = "thumb-select";
    select.title = "单独调整该图片的去向";
    select.addEventListener("change", () => onTargetChange(img.index, select.value));

    card.append(media, select);
    thumbGrid.appendChild(card);

    void resolvePreviewUrl(img)
      .then((previewSrc) => {
        const el = document.createElement("img");
        el.className = "thumb-img";
        el.src = previewSrc;
        el.alt = `#${img.index}`;
        el.loading = "lazy";
        if (placeholder.parentNode === btn) {
          btn.replaceChild(el, placeholder);
        }
      })
      .catch(() => {
        placeholder.textContent = `#${String(img.index).padStart(2, "0")}`;
      });
  }
}
