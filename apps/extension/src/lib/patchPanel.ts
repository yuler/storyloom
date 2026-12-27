import { runAutoPatchLoop } from "./autoPatchLoop.ts";
import { fetchSingleImage } from "./downloader.ts";
import {
  buildGeminiPatchPrompt,
  extractEpisodeKeyframeSlots,
  PATCH_BATCH_SOFT_LIMIT,
  resolveReferenceCandidates,
  selectLatestGeneratedImages,
} from "./patchData.ts";
import {
  clearPatchBaseline,
  loadPatchBaseline,
  savePatchBaseline,
} from "./patchStorage.ts";
import {
  fetchAssetAsComposerFile,
  injectGeminiTab,
  scanGeminiTab,
} from "./popupTransfer.ts";
import { toggleSelectionWithRange } from "./selection.ts";
import { loadPatchQueue, savePatchQueue } from "./storage.ts";
import { StoryloomClient } from "./storyloom.ts";
import type {
  EpisodeKeyframeSlot,
  ExtractedImage,
  InjectComposerFile,
  ReferenceImageCandidate,
  StoryloomCharacter,
  StoryloomEpisodeDetail,
  StoryloomEpisodeSummary,
  StoryloomProject,
  StoryloomProjectAsset,
} from "./types.ts";
import { canonicalImageKey } from "./url.ts";

export interface PatchPanelContext {
  apiUrl: string;
  apiOnline: boolean;
  project: StoryloomProject | null;
  episodes: StoryloomEpisodeSummary[];
  episodeId: string;
  episodeDetail: StoryloomEpisodeDetail | null;
  characters: StoryloomCharacter[];
  projectAssets: StoryloomProjectAsset[];
}

export interface PatchPanelCallbacks {
  onSelectEpisode: (episodeId: string) => void;
  onEpisodeMutated: () => Promise<void>;
}

interface BackfillPair {
  slot: EpisodeKeyframeSlot;
  image: ExtractedImage | null;
}

export function createPatchPanel(callbacks: PatchPanelCallbacks) {
  const root = document.getElementById("patch-view") as HTMLElement;
  const episodeSelect = document.getElementById("patch-episode-select") as HTMLSelectElement;
  const filterAllBtn = document.getElementById("patch-filter-all") as HTMLButtonElement;
  const filterQueueBtn = document.getElementById("patch-filter-queue") as HTMLButtonElement;
  const clearQueueBtn = document.getElementById("patch-clear-queue") as HTMLButtonElement;
  const frameListEl = document.getElementById("patch-frame-list") as HTMLElement;

  const modeSingleBtn = document.getElementById("patch-mode-single") as HTMLButtonElement;
  const modeBatchBtn = document.getElementById("patch-mode-batch") as HTMLButtonElement;
  const activeLabelEl = document.getElementById("patch-active-label") as HTMLElement;
  const batchWarnEl = document.getElementById("patch-batch-warn") as HTMLElement;
  const refsWrapEl = document.getElementById("patch-refs-list") as HTMLElement;
  const refsMoreBtn = document.getElementById("patch-refs-more") as HTMLButtonElement;
  const refineInput = document.getElementById("patch-refine-input") as HTMLTextAreaElement;
  const statusEl = document.getElementById("patch-status") as HTMLElement;
  const injectBtn = document.getElementById("patch-inject-btn") as HTMLButtonElement;
  const grabBtn = document.getElementById("patch-grab-btn") as HTMLButtonElement;
  const autoRowEl = document.getElementById("patch-auto-row") as HTMLElement;
  const autoBtn = document.getElementById("patch-auto-btn") as HTMLButtonElement;
  const stopBtn = document.getElementById("patch-stop-btn") as HTMLButtonElement;

  // Preview modal elements
  const previewModal = document.getElementById("patch-preview-modal") as HTMLElement;
  const previewTitle = document.getElementById("patch-preview-title") as HTMLElement;
  const previewQueueBtn = document.getElementById("patch-preview-queue-btn") as HTMLButtonElement;
  const previewCloseBtn = document.getElementById("patch-preview-close") as HTMLButtonElement;
  const previewPrevBtn = document.getElementById("patch-preview-prev") as HTMLButtonElement;
  const previewNextBtn = document.getElementById("patch-preview-next") as HTMLButtonElement;
  const previewImg = document.getElementById("patch-preview-img") as HTMLImageElement;
  const previewEmpty = document.getElementById("patch-preview-empty") as HTMLElement;
  const previewPrompt = document.getElementById("patch-preview-prompt") as HTMLElement;

  // Backfill confirm modal elements
  const backfillModal = document.getElementById("patch-backfill-modal") as HTMLElement;
  const backfillMeta = document.getElementById("patch-backfill-meta") as HTMLElement;
  const backfillWarn = document.getElementById("patch-backfill-warn") as HTMLElement;
  const backfillList = document.getElementById("patch-backfill-list") as HTMLElement;
  const backfillCancelBtn = document.getElementById("patch-backfill-cancel") as HTMLButtonElement;
  const backfillConfirmBtn = document.getElementById("patch-backfill-confirm") as HTMLButtonElement;

  let ctx: PatchPanelContext = {
    apiUrl: "",
    apiOnline: false,
    project: null,
    episodes: [],
    episodeId: "",
    episodeDetail: null,
    characters: [],
    projectAssets: [],
  };

  let slots: EpisodeKeyframeSlot[] = [];
  let queueKeys = new Set<string>();
  let activeKey = "";
  let lastAnchorKey: string | null = null;
  let filterMode: "all" | "queue" = "all";
  let feedMode: "single" | "batch" = "single";
  let showSecondaryRefs = false;
  let refOverrides = new Map<string, boolean>();
  let previewIndex = -1;
  let isBusy = false;
  let autoLoopAbort: AbortController | null = null;

  // Captured right before injecting into Gemini so "grab latest" diffs accurately
  let baselineImageKeys: Set<string> | null = null;
  let pendingBackfill: {
    tabId: number;
    totalInChat: number;
    pairs: BackfillPair[];
    candidates: ExtractedImage[];
  } | null = null;
  const previewBlobUrls: string[] = [];

  function revokeBackfillBlobs(): void {
    for (const url of previewBlobUrls.splice(0)) {
      URL.revokeObjectURL(url);
    }
  }

  function setStatus(message: string, tone: "normal" | "success" | "error" = "normal"): void {
    statusEl.textContent = message;
    statusEl.dataset.tone = tone;
    statusEl.hidden = !message;
  }

  function getActiveSlot(): EpisodeKeyframeSlot | null {
    return slots.find((s) => s.key === activeKey) ?? slots[0] ?? null;
  }

  function getTargetSlots(): EpisodeKeyframeSlot[] {
    if (feedMode === "batch" && queueKeys.size > 0) {
      return slots.filter((s) => queueKeys.has(s.key));
    }
    const current = getActiveSlot();
    return current ? [current] : [];
  }

  function getResolvedRefsForSlots(targetSlots: readonly EpisodeKeyframeSlot[]): {
    all: ReferenceImageCandidate[];
    selected: ReferenceImageCandidate[];
    hasSecondary: boolean;
  } {
    const all = resolveReferenceCandidates({
      targetSlots,
      characters: ctx.characters,
      projectAssets: ctx.projectAssets,
      project: ctx.project,
      apiUrl: ctx.apiUrl,
    });
    const selected = all.filter((ref) => {
      const ov = refOverrides.get(ref.id);
      return ov !== undefined ? ov : ref.defaultSelected;
    });
    const hasSecondary = all.some((r) => r.isSecondary);
    return { all, selected, hasSecondary };
  }

  function getResolvedRefs(): {
    all: ReferenceImageCandidate[];
    selected: ReferenceImageCandidate[];
    hasSecondary: boolean;
  } {
    return getResolvedRefsForSlots(getTargetSlots());
  }

  async function persistQueue(): Promise<void> {
    const ordered = slots.filter((s) => queueKeys.has(s.key)).map((s) => s.key);
    await savePatchQueue(ctx.episodeId, ordered);
  }

  function renderEpisodeSelect(): void {
    episodeSelect.innerHTML = "";
    if (!ctx.apiOnline || ctx.episodes.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = ctx.apiOnline ? "暂无剧集" : "未连接 API";
      episodeSelect.appendChild(opt);
      episodeSelect.disabled = true;
      return;
    }
    episodeSelect.disabled = isBusy;
    for (const ep of ctx.episodes) {
      const opt = document.createElement("option");
      opt.value = ep.id;
      opt.textContent = ep.name;
      if (ep.id === ctx.episodeId) opt.selected = true;
      episodeSelect.appendChild(opt);
    }
  }

  function renderFrameList(): void {
    filterAllBtn.textContent = `全部 (${slots.length})`;
    filterQueueBtn.textContent = `待补 (${queueKeys.size})`;
    filterAllBtn.setAttribute("aria-selected", String(filterMode === "all"));
    filterQueueBtn.setAttribute("aria-selected", String(filterMode === "queue"));
    clearQueueBtn.hidden = queueKeys.size === 0;

    const visible =
      filterMode === "queue" ? slots.filter((s) => queueKeys.has(s.key)) : slots;

    frameListEl.innerHTML = "";
    if (!ctx.apiOnline) {
      frameListEl.innerHTML = `<div class="patch-empty">请先启动本地 Storyloom API 后刷新。</div>`;
      return;
    }
    if (visible.length === 0) {
      frameListEl.innerHTML = `<div class="patch-empty">${
        filterMode === "queue"
          ? "待补清单为空，可在「全部」中勾选需要修的帧。"
          : "当前剧集暂无可补图的 i2v 关键帧。"
      }</div>`;
      return;
    }

    const orderedKeys = slots.map((s) => s.key);
    const frag = document.createDocumentFragment();

    for (const slot of visible) {
      const row = document.createElement("div");
      row.className = "patch-row";
      row.dataset.active = String(slot.key === activeKey);
      row.dataset.queued = String(queueKeys.has(slot.key));

      const checkBtn = document.createElement("button");
      checkBtn.type = "button";
      checkBtn.className = "patch-check";
      checkBtn.title = "加入/移出待补清单（Shift 可连续选）";
      checkBtn.textContent = queueKeys.has(slot.key) ? "✓" : "";
      checkBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (isBusy) return;
        const nextSet = toggleSelectionWithRange({
          orderedIndices: orderedKeys.map((_, idx) => idx),
          selected: new Set(
            orderedKeys
              .map((k, idx) => (queueKeys.has(k) ? idx : -1))
              .filter((idx) => idx >= 0),
          ),
          targetIndex: orderedKeys.indexOf(slot.key),
          anchorIndex: lastAnchorKey ? orderedKeys.indexOf(lastAnchorKey) : null,
          shiftKey: e.shiftKey,
        });
        queueKeys = new Set(Array.from(nextSet).map((idx) => orderedKeys[idx]!));
        lastAnchorKey = slot.key;
        if (queueKeys.has(slot.key)) {
          activeKey = slot.key;
        }
        void persistQueue();
        renderAll();
      });

      const thumbBtn = document.createElement("button");
      thumbBtn.type = "button";
      thumbBtn.className = "patch-thumb-btn";
      thumbBtn.title = "点击大图对照提示词";
      if (slot.assetUrl) {
        const img = document.createElement("img");
        img.src = slot.assetUrl;
        img.alt = slot.label;
        img.loading = "lazy";
        thumbBtn.appendChild(img);
      } else {
        const emptyTag = document.createElement("span");
        emptyTag.className = "patch-thumb-empty";
        emptyTag.textContent = "空";
        thumbBtn.appendChild(emptyTag);
      }
      thumbBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openPreview(orderedKeys.indexOf(slot.key));
      });

      const info = document.createElement("div");
      info.className = "patch-row-info";
      const title = document.createElement("div");
      title.className = "patch-row-title";
      title.textContent = slot.label;
      const prompt = document.createElement("div");
      prompt.className = "patch-row-prompt";
      prompt.textContent = slot.prompt || "（无画面提示词）";
      info.append(title, prompt);

      row.append(checkBtn, thumbBtn, info);
      row.addEventListener("click", () => {
        if (isBusy) return;
        activeKey = slot.key;
        if (feedMode === "batch" && queueKeys.size <= 1) {
          feedMode = "single";
        }
        renderAll();
      });

      frag.appendChild(row);
    }

    frameListEl.appendChild(frag);
  }

  function renderComposer(): void {
    const queueCount = queueKeys.size;
    if (queueCount === 0 && feedMode === "batch") {
      feedMode = "single";
    }

    modeSingleBtn.setAttribute("aria-selected", String(feedMode === "single"));
    modeBatchBtn.setAttribute("aria-selected", String(feedMode === "batch"));
    modeBatchBtn.disabled = queueCount === 0 || isBusy;
    modeBatchBtn.textContent = queueCount > 0 ? `打包待补 (${queueCount})` : "打包待补";

    const targets = getTargetSlots();
    if (targets.length === 0) {
      activeLabelEl.textContent = "未选择关键帧";
    } else if (feedMode === "batch") {
      activeLabelEl.textContent = `小批量模式：共 ${targets.length} 帧`;
    } else {
      const queuedList = slots.filter((s) => queueKeys.has(s.key));
      const qIdx = queuedList.findIndex((s) => s.key === targets[0]!.key);
      const suffix = qIdx >= 0 ? `（待补 ${qIdx + 1}/${queuedList.length}）` : "";
      activeLabelEl.textContent = `${targets[0]!.label}${suffix}`;
    }

    if (feedMode === "batch" && targets.length > PATCH_BATCH_SOFT_LIMIT) {
      batchWarnEl.hidden = false;
      batchWarnEl.textContent = `已勾 ${targets.length} 帧，建议单批不超过 ${PATCH_BATCH_SOFT_LIMIT} 帧，避免 Gemini 中后段跑偏。`;
    } else {
      batchWarnEl.hidden = true;
    }

    const { all, selected, hasSecondary } = getResolvedRefs();
    refsMoreBtn.hidden = !hasSecondary;
    refsMoreBtn.textContent = showSecondaryRefs ? "收起更多角色图" : "+ 更多角色图";

    refsWrapEl.innerHTML = "";
    const visibleRefs = showSecondaryRefs ? all : all.filter((r) => !r.isSecondary);
    if (visibleRefs.length === 0) {
      refsWrapEl.innerHTML = `<span class="patch-refs-empty">无关联参考图</span>`;
    } else {
      const frag = document.createDocumentFragment();
      for (const ref of visibleRefs) {
        const checked = selected.some((s) => s.id === ref.id);
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "patch-ref-chip";
        chip.dataset.selected = String(checked);
        chip.dataset.kind = ref.kind;
        chip.title = ref.sublabel ? `${ref.label} · ${ref.sublabel}` : ref.label;

        const img = document.createElement("img");
        img.src = ref.assetUrl;
        img.alt = ref.label;
        const text = document.createElement("span");
        text.className = "patch-ref-label";
        text.textContent = ref.label;

        chip.append(img, text);
        chip.addEventListener("click", () => {
          if (isBusy) return;
          refOverrides.set(ref.id, !checked);
          renderComposer();
        });
        frag.appendChild(chip);
      }
      refsWrapEl.appendChild(frag);
    }

    const canAct = !isBusy && ctx.apiOnline && targets.length > 0;
    injectBtn.disabled = !canAct;
    grabBtn.disabled = !canAct;
    injectBtn.textContent =
      feedMode === "batch"
        ? `填入 Gemini（${targets.length} 帧 · ${selected.length} 图）`
        : `填入 Gemini（${selected.length} 图）`;

    const isAutoRunning = autoLoopAbort !== null;
    autoRowEl.hidden = !isAutoRunning && queueCount === 0;
    autoBtn.hidden = isAutoRunning;
    stopBtn.hidden = !isAutoRunning;
    autoBtn.disabled = isBusy || !ctx.apiOnline || queueCount === 0;
    autoBtn.textContent =
      queueCount > 0 ? `自动逐张出图（${queueCount} 帧）` : "自动逐张出图";
  }

  function renderAll(): void {
    renderEpisodeSelect();
    renderFrameList();
    renderComposer();
    if (previewIndex >= 0) renderPreview();
  }

  function openPreview(index: number): void {
    if (index < 0 || index >= slots.length) return;
    previewIndex = index;
    previewModal.hidden = false;
    renderPreview();
  }

  function closePreview(): void {
    previewIndex = -1;
    previewModal.hidden = true;
  }

  function renderPreview(): void {
    const slot = slots[previewIndex];
    if (!slot) {
      closePreview();
      return;
    }
    previewTitle.textContent = `${slot.label}（${previewIndex + 1}/${slots.length}）`;
    const queued = queueKeys.has(slot.key);
    previewQueueBtn.textContent = queued ? "✓ 已在待补" : "+ 加入待补";
    previewQueueBtn.dataset.selected = String(queued);
    previewPrevBtn.disabled = previewIndex <= 0;
    previewNextBtn.disabled = previewIndex >= slots.length - 1;

    if (slot.assetUrl) {
      previewImg.src = slot.assetUrl;
      previewImg.hidden = false;
      previewEmpty.hidden = true;
    } else {
      previewImg.hidden = true;
      previewEmpty.hidden = false;
    }
    previewPrompt.textContent = slot.prompt || "（无画面提示词）";
  }

  async function resolveActiveGeminiTabId(): Promise<number | null> {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.startsWith("https://gemini.google.com/")) {
      return null;
    }
    return tab.id;
  }

  async function handleInjectToGemini(): Promise<void> {
    const targets = getTargetSlots();
    if (isBusy || targets.length === 0) return;

    const tabId = await resolveActiveGeminiTabId();
    if (!tabId) {
      setStatus("请先切到 https://gemini.google.com/ 对话页面。", "error");
      return;
    }

    const { selected } = getResolvedRefs();
    const prompt = buildGeminiPatchPrompt({
      slots: targets,
      selectedRefs: selected,
      refineNote: refineInput.value,
    });

    isBusy = true;
    renderComposer();
    setStatus("正在读取参考图并填入 Gemini...");

    try {
      // Snapshot existing Gemini images before injection for accurate latest-turn diffing
      try {
        const preScan = await scanGeminiTab(tabId);
        const keys = preScan.images
          .map((img) => canonicalImageKey(img.originalUrl))
          .filter(Boolean);
        baselineImageKeys = new Set(keys);
        await savePatchBaseline(
          { episodeId: ctx.episodeId, tabId, chatId: preScan.chatId },
          keys,
        );
      } catch {
        baselineImageKeys = null;
      }

      const files: InjectComposerFile[] = [];
      const failedRefs: string[] = [];
      for (let i = 0; i < selected.length; i += 1) {
        const ref = selected[i]!;
        try {
          const file = await fetchAssetAsComposerFile({
            url: ref.assetUrl,
            filenamePrefix: `ref_${String(i + 1).padStart(2, "0")}`,
          });
          files.push(file);
        } catch {
          failedRefs.push(ref.label);
        }
      }

      const res = await injectGeminiTab(tabId, { prompt, files });
      if (!res.ok) {
        await navigator.clipboard.writeText(prompt).catch(() => {});
        setStatus(
          `${res.error ?? "注入失败"}，提示词已复制到剪贴板，请直接 Ctrl+V。`,
          "error",
        );
      } else if (res.error || failedRefs.length > 0) {
        const extra =
          failedRefs.length > 0 ? `（${failedRefs.join("、")} 读取失败）` : "";
        setStatus(
          `提示词已填入，附件 ${res.filesAttached}/${selected.length}${extra}。请确认后按回车发送。`,
          "normal",
        );
      } else {
        setStatus(
          `已填入 ${targets.length} 帧提示词 + ${res.filesAttached} 张参考图，请在 Gemini 确认后回车发送。`,
          "success",
        );
      }
    } catch (err) {
      await navigator.clipboard.writeText(prompt).catch(() => {});
      setStatus(
        `注入异常：${err instanceof Error ? err.message : String(err)}（提示词已复制到剪贴板）`,
        "error",
      );
    } finally {
      isBusy = false;
      renderComposer();
    }
  }

  async function resolvePreviewSrc(
    tabId: number,
    image: ExtractedImage,
  ): Promise<string> {
    if (!image.originalUrl.startsWith("blob:")) return image.originalUrl;
    const res = await fetchSingleImage(image, tabId);
    const mime = res.contentType?.split(";")[0]?.trim() || "image/png";
    const copy = new Uint8Array(res.bytes.byteLength);
    copy.set(res.bytes);
    const url = URL.createObjectURL(new Blob([copy], { type: mime }));
    previewBlobUrls.push(url);
    return url;
  }

  async function handleGrabLatestAndConfirm(): Promise<void> {
    const targets = getTargetSlots();
    if (isBusy || targets.length === 0) return;

    const tabId = await resolveActiveGeminiTabId();
    if (!tabId) {
      setStatus("请先切到 https://gemini.google.com/ 对话页面。", "error");
      return;
    }

    isBusy = true;
    renderComposer();
    setStatus("正在扫描 Gemini 最新生成图...");

    try {
      const scan = await scanGeminiTab(tabId);
      if (!baselineImageKeys && ctx.episodeId) {
        const persisted = await loadPatchBaseline({
          episodeId: ctx.episodeId,
          tabId,
          chatId: scan.chatId,
        });
        if (persisted && persisted.keys.length > 0) {
          baselineImageKeys = new Set(persisted.keys);
        }
      }
      const { images: latest, source } = selectLatestGeneratedImages({
        scan,
        baselineKeys: baselineImageKeys,
        expectedCount: targets.length,
      });

      if (latest.length === 0) {
        setStatus("未检测到模型生成的新图片，请等 Gemini 出图完成后再点。", "error");
        return;
      }

      const pairs: BackfillPair[] = targets.map((slot, idx) => ({
        slot,
        image: latest[idx] ?? (targets.length === 1 ? latest[latest.length - 1]! : null),
      }));

      pendingBackfill = {
        tabId,
        totalInChat: scan.images.length,
        pairs,
        candidates: latest,
      };

      const sourceLabel =
        source === "diff"
          ? "本次新增出图"
          : source === "latest_turn"
            ? "最新一轮出图"
            : "对话末尾出图";
      backfillMeta.textContent = `${sourceLabel}：抓到 ${latest.length} 张 · 目标 ${targets.length} 帧`;

      if (latest.length !== targets.length) {
        backfillWarn.hidden = false;
        backfillWarn.textContent = `张数不一致（目标 ${targets.length} 帧，抓到 ${latest.length} 张），请核对下方对应关系后再覆盖。`;
      } else {
        backfillWarn.hidden = true;
      }

      revokeBackfillBlobs();
      backfillList.innerHTML = "";

      for (const pair of pairs) {
        const card = document.createElement("div");
        card.className = "backfill-pair";

        const left = document.createElement("div");
        left.className = "backfill-left";
        const label = document.createElement("div");
        label.className = "backfill-slot-label";
        label.textContent = pair.slot.label;
        const prompt = document.createElement("div");
        prompt.className = "backfill-slot-prompt";
        prompt.textContent = pair.slot.prompt || "（无提示词）";
        left.append(label, prompt);

        const right = document.createElement("div");
        right.className = "backfill-right";

        if (latest.length > 1) {
          const select = document.createElement("select");
          select.className = "backfill-img-select";
          const skipOpt = document.createElement("option");
          skipOpt.value = "";
          skipOpt.textContent = "跳过此帧";
          select.appendChild(skipOpt);
          for (const cand of latest) {
            const opt = document.createElement("option");
            opt.value = String(cand.index);
            opt.textContent = `新图 #${cand.index}`;
            if (pair.image?.index === cand.index) opt.selected = true;
            select.appendChild(opt);
          }
          select.addEventListener("change", () => {
            const chosenIdx = Number(select.value);
            pair.image =
              latest.find((img) => img.index === chosenIdx) ?? null;
            const imgEl = right.querySelector("img");
            if (imgEl && pair.image) {
              void resolvePreviewSrc(tabId, pair.image).then((src) => {
                imgEl.src = src;
                imgEl.hidden = false;
              });
            } else if (imgEl) {
              imgEl.hidden = true;
            }
          });
          right.appendChild(select);
        }

        const imgEl = document.createElement("img");
        imgEl.className = "backfill-img";
        if (pair.image) {
          void resolvePreviewSrc(tabId, pair.image).then((src) => {
            imgEl.src = src;
          });
        } else {
          imgEl.hidden = true;
        }
        right.appendChild(imgEl);

        card.dataset.slotKey = pair.slot.key;
        card.append(left, right);
        backfillList.appendChild(card);
      }

      setStatus("");
      backfillModal.hidden = false;
    } catch (err) {
      setStatus(
        `抓取最新图失败：${err instanceof Error ? err.message : String(err)}`,
        "error",
      );
    } finally {
      isBusy = false;
      renderComposer();
    }
  }

  function closeBackfillModal(): void {
    backfillModal.hidden = true;
    pendingBackfill = null;
    revokeBackfillBlobs();
  }

  async function executeConfirmedBackfill(): Promise<void> {
    if (!pendingBackfill || isBusy) return;
    const { tabId, pairs } = pendingBackfill;
    const validPairs = pairs.filter((p): p is { slot: EpisodeKeyframeSlot; image: ExtractedImage } =>
      Boolean(p.image),
    );
    if (validPairs.length === 0) {
      closeBackfillModal();
      return;
    }

    isBusy = true;
    backfillConfirmBtn.disabled = true;
    backfillConfirmBtn.textContent = "回填中...";

    const client = new StoryloomClient(ctx.apiUrl);
    let succeeded = 0;
    const doneKeys: string[] = [];

    try {
      for (const { slot, image } of validPairs) {
        const fetched = await fetchSingleImage(image, tabId);
        const ext = fetched.contentType?.includes("webp")
          ? "webp"
          : fetched.contentType?.includes("jpeg")
            ? "jpg"
            : "png";
        await client.uploadEpisodeCanvasImage({
          episodeId: ctx.episodeId,
          label: `Gemini #${String(image.index).padStart(2, "0")}`,
          bytes: fetched.bytes,
          contentType: fetched.contentType,
          filename: `patch_${String(slot.order).padStart(2, "0")}_${slot.frameRole ?? "first"}.${ext}`,
          storyboardShotId: slot.storyboardShotId,
          shotId: slot.shotId,
          frameRole: slot.frameRole,
          framePosition: slot.framePosition,
        });
        succeeded += 1;
        doneKeys.push(slot.key);
      }

      for (const k of doneKeys) {
        queueKeys.delete(k);
      }
      await persistQueue();

      // Advance active focus to next remaining queued slot (or next slot in episode)
      const nextQueued = slots.find((s) => queueKeys.has(s.key));
      if (nextQueued) {
        activeKey = nextQueued.key;
      } else if (doneKeys.length === 1) {
        const idx = slots.findIndex((s) => s.key === doneKeys[0]);
        if (idx >= 0 && idx + 1 < slots.length) {
          activeKey = slots[idx + 1]!.key;
        }
      }

      baselineImageKeys = null;
      await clearPatchBaseline(ctx.episodeId);
      refineInput.value = "";
      closeBackfillModal();
      await callbacks.onEpisodeMutated();
      setStatus(`已精准回填 ${succeeded} 帧到 Storyloom！`, "success");
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (doneKeys.length > 0) {
        const doneSet = new Set(doneKeys);
        for (const k of doneKeys) {
          queueKeys.delete(k);
        }
        await persistQueue();
        if (pendingBackfill) {
          pendingBackfill = {
            ...pendingBackfill,
            pairs: pendingBackfill.pairs.filter((p) => !doneSet.has(p.slot.key)),
          };
          for (const card of Array.from(backfillList.children)) {
            const key = (card as HTMLElement).dataset?.slotKey;
            if (key && doneSet.has(key)) {
              card.remove();
            }
          }
        }
        try {
          await callbacks.onEpisodeMutated();
        } catch {
          // Preserve original upload failure message if refresh also fails
        }
        setStatus(
          `部分回填失败（已成功 ${succeeded}/${validPairs.length} 帧，已移出队列，可重试剩余帧）：${errMsg}`,
          "error",
        );
      } else {
        setStatus(`回填失败：${errMsg}`, "error");
      }
    } finally {
      isBusy = false;
      backfillConfirmBtn.disabled = false;
      backfillConfirmBtn.textContent = "确认覆盖回填";
      renderAll();
    }
  }

  // Bind events
  episodeSelect.addEventListener("change", () => {
    if (episodeSelect.value) {
      callbacks.onSelectEpisode(episodeSelect.value);
    }
  });

  filterAllBtn.addEventListener("click", () => {
    filterMode = "all";
    renderFrameList();
  });

  filterQueueBtn.addEventListener("click", () => {
    filterMode = "queue";
    renderFrameList();
  });

  clearQueueBtn.addEventListener("click", () => {
    queueKeys.clear();
    feedMode = "single";
    void persistQueue();
    renderAll();
  });

  modeSingleBtn.addEventListener("click", () => {
    feedMode = "single";
    renderComposer();
  });

  modeBatchBtn.addEventListener("click", () => {
    if (queueKeys.size > 0) {
      feedMode = "batch";
      renderComposer();
    }
  });

  refsMoreBtn.addEventListener("click", () => {
    showSecondaryRefs = !showSecondaryRefs;
    renderComposer();
  });

  async function handleAutoPatchLoop(): Promise<void> {
    if (isBusy || autoLoopAbort !== null) return;
    const queuedSlots = slots.filter((s) => queueKeys.has(s.key));
    if (queuedSlots.length === 0) return;

    const tabId = await resolveActiveGeminiTabId();
    if (!tabId) {
      setStatus("请先切到 https://gemini.google.com/ 对话页面。", "error");
      return;
    }

    const controller = new AbortController();
    autoLoopAbort = controller;
    isBusy = true;
    renderAll();

    try {
      const result = await runAutoPatchLoop({
        slots: queuedSlots,
        tabId,
        episodeId: ctx.episodeId,
        apiUrl: ctx.apiUrl,
        refineNote: refineInput.value,
        resolveRefsForSlot: (slot) => getResolvedRefsForSlots([slot]).selected,
        signal: controller.signal,
        onProgress: (event) => {
          activeKey = event.slot.key;
          setStatus(event.message, event.step === "done" ? "success" : "normal");
          renderFrameList();
        },
        onSlotCompleted: async (slotKey) => {
          queueKeys.delete(slotKey);
          await persistQueue();
          const nextQueued = slots.find((s) => queueKeys.has(s.key));
          if (nextQueued) {
            activeKey = nextQueued.key;
          }
          await callbacks.onEpisodeMutated();
        },
      });

      baselineImageKeys = null;
      if (result.aborted) {
        setStatus(
          `已停止自动出图（已完成 ${result.completedCount}/${result.totalCount} 帧）。`,
          "normal",
        );
      } else if (result.error) {
        const where = result.failedSlotLabel ? `（${result.failedSlotLabel}）` : "";
        setStatus(
          `自动出图中断${where}：${result.error}（已完成 ${result.completedCount}/${result.totalCount} 帧）`,
          "error",
        );
      } else {
        refineInput.value = "";
        setStatus(
          `自动逐张出图完成！已回填 ${result.completedCount}/${result.totalCount} 帧到 Storyloom。`,
          "success",
        );
      }
    } finally {
      autoLoopAbort = null;
      isBusy = false;
      renderAll();
    }
  }

  injectBtn.addEventListener("click", () => void handleInjectToGemini());
  grabBtn.addEventListener("click", () => void handleGrabLatestAndConfirm());
  autoBtn.addEventListener("click", () => void handleAutoPatchLoop());
  stopBtn.addEventListener("click", () => {
    if (autoLoopAbort) {
      setStatus("正在停止自动出图...");
      autoLoopAbort.abort();
    }
  });

  previewCloseBtn.addEventListener("click", closePreview);
  previewPrevBtn.addEventListener("click", () => openPreview(previewIndex - 1));
  previewNextBtn.addEventListener("click", () => openPreview(previewIndex + 1));
  previewQueueBtn.addEventListener("click", () => {
    const slot = slots[previewIndex];
    if (!slot) return;
    if (queueKeys.has(slot.key)) {
      queueKeys.delete(slot.key);
    } else {
      queueKeys.add(slot.key);
      activeKey = slot.key;
    }
    void persistQueue();
    renderAll();
  });

  backfillCancelBtn.addEventListener("click", closeBackfillModal);
  backfillConfirmBtn.addEventListener("click", () => void executeConfirmedBackfill());

  document.addEventListener("keydown", (e) => {
    if (!previewModal.hidden) {
      if (e.key === "Escape") closePreview();
      else if (e.key === "ArrowLeft" && previewIndex > 0) openPreview(previewIndex - 1);
      else if (e.key === "ArrowRight" && previewIndex < slots.length - 1) {
        openPreview(previewIndex + 1);
      } else if (e.key === " ") {
        e.preventDefault();
        previewQueueBtn.click();
      }
    } else if (!backfillModal.hidden && e.key === "Escape") {
      closeBackfillModal();
    }
  });

  return {
    root,
    isBusy: () => isBusy || autoLoopAbort !== null,
    async syncContext(next: PatchPanelContext): Promise<void> {
      const episodeChanged = next.episodeId !== ctx.episodeId;
      ctx = next;
      slots = next.episodeDetail
        ? extractEpisodeKeyframeSlots({
            episode: next.episodeDetail,
            apiUrl: next.apiUrl,
            characters: next.characters,
            project: next.project,
          })
        : [];

      if (episodeChanged) {
        const [saved, persistedBaseline] = await Promise.all([
          loadPatchQueue(next.episodeId),
          loadPatchBaseline({ episodeId: next.episodeId }),
        ]);
        const validKeys = new Set(slots.map((s) => s.key));
        queueKeys = new Set(saved.filter((k) => validKeys.has(k)));
        refOverrides.clear();
        baselineImageKeys =
          persistedBaseline && persistedBaseline.keys.length > 0
            ? new Set(persistedBaseline.keys)
            : null;
        lastAnchorKey = null;
        activeKey =
          slots.find((s) => queueKeys.has(s.key))?.key ?? slots[0]?.key ?? "";
      } else {
        const validKeys = new Set(slots.map((s) => s.key));
        queueKeys = new Set(Array.from(queueKeys).filter((k) => validKeys.has(k)));
        if (!validKeys.has(activeKey)) {
          activeKey =
            slots.find((s) => queueKeys.has(s.key))?.key ?? slots[0]?.key ?? "";
        }
      }

      renderAll();
    },
  };
}
