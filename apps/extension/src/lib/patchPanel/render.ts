import { PATCH_BATCH_SOFT_LIMIT } from "../patchData.ts";
import { SETUP_REFS_SOFT_LIMIT } from "../patchSetup.ts";
import { toggleSelectionWithRange } from "../selection.ts";
import type {
  PatchPanelElements,
  PatchPanelHelpers,
  PatchPanelState,
} from "./types.ts";

function setBtnLabel(btn: HTMLButtonElement, text: string): void {
  const label = btn.querySelector<HTMLElement>(".btn-label");
  if (label) {
    label.textContent = text;
  } else {
    btn.textContent = text;
  }
}

export function renderSetupCard(
  els: PatchPanelElements,
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): void {
  const mode = helpers.getTargetMode();
  const hasEpisode =
    mode === "project" && state.ctx.apiOnline && Boolean(state.ctx.episodeDetail);
  els.setupCardEl.hidden = !hasEpisode;
  if (!hasEpisode) return;

  const { all, selected } = helpers.getResolvedSetupRefs();
  els.setupCardEl.dataset.fed = String(state.setupFed);
  els.setupToggleBtn.setAttribute("aria-expanded", String(state.setupExpanded));
  els.setupBadgeEl.textContent = state.setupFed ? "✓" : "①";
  els.setupTitleEl.textContent = state.setupFed
    ? `已喂本集设定（${selected.length} 图 · 点击展开重喂）`
    : `第一步：开场喂设定（${selected.length}/${all.length} 图 + 图注规则）`;
  els.setupCaretEl.textContent = state.setupExpanded ? "▴" : "▾";
  els.setupBodyEl.hidden = !state.setupExpanded;

  if (selected.length > SETUP_REFS_SOFT_LIMIT) {
    els.setupWarnEl.hidden = false;
    els.setupWarnEl.textContent = `已选 ${selected.length} 张设定图，Gemini 单条消息建议不超过 ${SETUP_REFS_SOFT_LIMIT} 张，可点击取消非必需素材。`;
  } else {
    els.setupWarnEl.hidden = true;
  }

  els.setupRefsEl.innerHTML = "";
  if (all.length === 0) {
    els.setupRefsEl.innerHTML = `<span class="patch-refs-empty">本集暂无角色/素材设定图，将仅填入文字规则</span>`;
  } else {
    const frag = document.createDocumentFragment();
    for (const ref of all) {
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
        if (state.isBusy) return;
        state.setupRefOverrides.set(ref.id, !checked);
        helpers.renderSetupCard();
      });
      frag.appendChild(chip);
    }
    els.setupRefsEl.appendChild(frag);
  }

  els.setupInjectBtn.disabled = state.isBusy || !state.ctx.apiOnline || state.slots.length === 0;
  setBtnLabel(
    els.setupInjectBtn,
    selected.length > 0
      ? `填入开场设定（${selected.length} 图 + 图注规则）`
      : "填入开场设定（纯文字规则）",
  );
}

export function renderTargetToolbar(
  els: PatchPanelElements,
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): void {
  const mode = helpers.getTargetMode();
  els.targetProjectBtn?.setAttribute("aria-selected", String(mode === "project"));
  els.targetAssetsBtn?.setAttribute("aria-selected", String(mode === "project_assets"));
  els.targetCharacterBtn?.setAttribute("aria-selected", String(mode === "character"));
  if (els.targetProjectBtn) els.targetProjectBtn.disabled = state.isBusy;
  if (els.targetAssetsBtn) els.targetAssetsBtn.disabled = state.isBusy;
  if (els.targetCharacterBtn) els.targetCharacterBtn.disabled = state.isBusy;

  if (els.toolbarEl) {
    els.toolbarEl.hidden = mode === "project_assets";
  }
  if (els.episodeWrapEl) {
    els.episodeWrapEl.hidden = mode !== "project";
  }
  if (els.characterWrapEl) {
    els.characterWrapEl.hidden = mode !== "character";
  }

  renderEpisodeSelect(els, state);
  renderCharacterSelect(els, state);
}

export function renderCharacterSelect(
  els: PatchPanelElements,
  state: PatchPanelState,
): void {
  const select = els.characterSelect;
  if (!select) return;
  select.innerHTML = "";

  if (!state.ctx.apiOnline || state.ctx.characters.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = state.ctx.apiOnline ? "暂无角色" : "未连接 API";
    select.appendChild(opt);
    select.disabled = true;
    return;
  }

  select.disabled = state.isBusy;
  const castOrder = (state.ctx.project?.cast ?? []).map((c) => c.characterId);
  const castSet = new Set(castOrder);
  const charById = new Map(state.ctx.characters.map((c) => [c.id, c]));
  const projectChars = castOrder
    .map((id) => charById.get(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  const otherChars = state.ctx.characters.filter((c) => !castSet.has(c.id));

  const appendOptions = (
    container: HTMLElement,
    list: readonly (typeof state.ctx.characters)[number][],
  ) => {
    for (const ch of list) {
      const opt = document.createElement("option");
      opt.value = ch.id;
      opt.textContent = ch.name;
      if (ch.id === state.ctx.characterId) opt.selected = true;
      container.appendChild(opt);
    }
  };

  if (projectChars.length > 0 && otherChars.length > 0) {
    const projGroup = document.createElement("optgroup");
    projGroup.label = `当前项目（${projectChars.length}）`;
    appendOptions(projGroup, projectChars);
    const otherGroup = document.createElement("optgroup");
    otherGroup.label = `其他角色（${otherChars.length}）`;
    appendOptions(otherGroup, otherChars);
    select.append(projGroup, otherGroup);
  } else {
    appendOptions(select, projectChars.length > 0 ? projectChars : otherChars);
  }
}

export function renderEpisodeSelect(
  els: PatchPanelElements,
  state: PatchPanelState,
): void {
  els.episodeSelect.innerHTML = "";
  if (!state.ctx.apiOnline || state.ctx.episodes.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = state.ctx.apiOnline ? "暂无剧集" : "未连接 API";
    els.episodeSelect.appendChild(opt);
    els.episodeSelect.disabled = true;
    return;
  }
  els.episodeSelect.disabled = state.isBusy;
  for (const ep of state.ctx.episodes) {
    const opt = document.createElement("option");
    opt.value = ep.id;
    opt.textContent = ep.name;
    if (ep.id === state.ctx.episodeId) opt.selected = true;
    els.episodeSelect.appendChild(opt);
  }
}

export function renderFrameList(
  els: PatchPanelElements,
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): void {
  els.filterAllBtn.textContent = `全部 (${state.slots.length})`;
  els.filterQueueBtn.textContent = `待补 (${state.queueKeys.size})`;
  els.filterAllBtn.setAttribute("aria-selected", String(state.filterMode === "all"));
  els.filterQueueBtn.setAttribute("aria-selected", String(state.filterMode === "queue"));
  if (els.selectMissingBtn) {
    const missingSlots = state.slots.filter((s) => !s.hasImage);
    const hasUnqueuedMissing = missingSlots.some((s) => !state.queueKeys.has(s.key));
    els.selectMissingBtn.hidden = !state.ctx.apiOnline || !hasUnqueuedMissing;
    els.selectMissingBtn.disabled = state.isBusy;
    els.selectMissingBtn.textContent = `选缺图 (${missingSlots.length})`;
  }
  els.clearQueueBtn.hidden = state.queueKeys.size === 0;

  const visible =
    state.filterMode === "queue"
      ? state.slots.filter((s) => state.queueKeys.has(s.key))
      : state.slots;

  els.frameListEl.innerHTML = "";
  if (!state.ctx.apiOnline) {
    els.frameListEl.innerHTML = `<div class="patch-empty">请先启动本地 Storyloom API 后刷新。</div>`;
    return;
  }
  if (visible.length === 0) {
    const mode = helpers.getTargetMode();
    const emptyText =
      state.filterMode === "queue"
        ? "待补清单为空，可在「全部」中勾选需要补图的项。"
        : mode === "project_assets"
          ? "当前项目暂无场景/道具/元素素材，请先在 Web 端新增或由 AI 提取。"
          : mode === "character"
            ? "请先选择一个角色，或在 Web 端新建角色。"
            : "当前剧集暂无可补图的 i2v 关键帧。";
    els.frameListEl.innerHTML = `<div class="patch-empty">${emptyText}</div>`;
    return;
  }

  const orderedKeys = state.slots.map((s) => s.key);
  const frag = document.createDocumentFragment();

  for (const slot of visible) {
    const row = document.createElement("div");
    row.className = "patch-row";
    row.dataset.active = String(slot.key === state.activeKey);
    row.dataset.queued = String(state.queueKeys.has(slot.key));

    const checkBtn = document.createElement("button");
    checkBtn.type = "button";
    checkBtn.className = "patch-check";
    checkBtn.title = "加入/移出待补清单（Shift 可连续选）";
    checkBtn.textContent = state.queueKeys.has(slot.key) ? "✓" : "";
    checkBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (state.isBusy) return;
      const nextSet = toggleSelectionWithRange({
        orderedIndices: orderedKeys.map((_, idx) => idx),
        selected: new Set(
          orderedKeys
            .map((k, idx) => (state.queueKeys.has(k) ? idx : -1))
            .filter((idx) => idx >= 0),
        ),
        targetIndex: orderedKeys.indexOf(slot.key),
        anchorIndex: state.lastAnchorKey ? orderedKeys.indexOf(state.lastAnchorKey) : null,
        shiftKey: e.shiftKey,
      });
      state.queueKeys = new Set(Array.from(nextSet).map((idx) => orderedKeys[idx]!));
      state.lastAnchorKey = slot.key;
      if (state.queueKeys.has(slot.key)) {
        state.activeKey = slot.key;
      }
      void helpers.persistQueue();
      helpers.renderAll();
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
      helpers.openPreview(orderedKeys.indexOf(slot.key));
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
      if (state.isBusy) return;
      state.activeKey = slot.key;
      if (state.feedMode === "batch" && state.queueKeys.size <= 1) {
        state.feedMode = "single";
      }
      helpers.renderAll();
    });

    frag.appendChild(row);
  }

  els.frameListEl.appendChild(frag);
}

export function renderComposer(
  els: PatchPanelElements,
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): void {
  const queueCount = state.queueKeys.size;
  if (queueCount === 0 && state.feedMode === "batch") {
    state.feedMode = "single";
  }

  const mode = helpers.getTargetMode();
  const unit = mode === "project" ? "帧" : "张";

  els.modeSingleBtn.setAttribute("aria-selected", String(state.feedMode === "single"));
  els.modeBatchBtn.setAttribute("aria-selected", String(state.feedMode === "batch"));
  els.modeSingleBtn.textContent = mode === "project" ? "单帧" : "单张";
  els.modeBatchBtn.disabled = queueCount === 0 || state.isBusy;
  els.modeBatchBtn.textContent = queueCount > 0 ? `打包待补 (${queueCount})` : "打包待补";

  const targets = helpers.getTargetSlots();
  if (targets.length === 0) {
    els.activeLabelEl.textContent =
      mode === "project_assets"
        ? "未选择素材"
        : mode === "character"
          ? "未选择角色槽位"
          : "未选择关键帧";
  } else if (state.feedMode === "batch") {
    els.activeLabelEl.textContent = `小批量模式：共 ${targets.length} ${unit}`;
  } else {
    const queuedList = state.slots.filter((s) => state.queueKeys.has(s.key));
    const qIdx = queuedList.findIndex((s) => s.key === targets[0]!.key);
    const suffix = qIdx >= 0 ? `（待补 ${qIdx + 1}/${queuedList.length}）` : "";
    els.activeLabelEl.textContent = `${targets[0]!.label}${suffix}`;
  }

  if (state.feedMode === "batch" && targets.length > PATCH_BATCH_SOFT_LIMIT) {
    els.batchWarnEl.hidden = false;
    els.batchWarnEl.textContent = `已勾 ${targets.length} ${unit}，建议单批不超过 ${PATCH_BATCH_SOFT_LIMIT} ${unit}，避免 Gemini 中后段跑偏。`;
  } else {
    els.batchWarnEl.hidden = true;
  }

  const { all, selected, hasSecondary } = helpers.getResolvedRefs();
  const primaryCount = all.filter((r) => !r.isSecondary).length;
  els.refsToggleBtn.setAttribute("aria-expanded", String(state.refsExpanded));
  els.refsTitleEl.textContent = state.refsExpanded
    ? `参考图（已选 ${selected.length}/${primaryCount} · 点击收起）`
    : selected.length > 0
      ? `参考图（已选 ${selected.length}/${primaryCount} · 点此调整）`
      : `参考图（0/${primaryCount} · 点此手动附带）`;

  els.refsWrapEl.hidden = !state.refsExpanded;
  els.refsMoreBtn.hidden = !state.refsExpanded || !hasSecondary;
  els.refsMoreBtn.textContent = state.showSecondaryRefs ? "收起更多角色图" : "+ 更多角色图";

  els.refsWrapEl.innerHTML = "";
  const visibleRefs = state.showSecondaryRefs ? all : all.filter((r) => !r.isSecondary);
  if (visibleRefs.length === 0) {
    els.refsWrapEl.innerHTML = `<span class="patch-refs-empty">无关联参考图</span>`;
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
        if (state.isBusy) return;
        state.refOverrides.set(ref.id, !checked);
        helpers.renderComposer();
      });
      frag.appendChild(chip);
    }
    els.refsWrapEl.appendChild(frag);
  }

  const canAct = !state.isBusy && state.ctx.apiOnline && targets.length > 0;
  els.injectBtn.disabled = !canAct;
  els.grabBtn.disabled = !canAct;
  if (state.feedMode === "batch") {
    setBtnLabel(
      els.injectBtn,
      selected.length > 0
        ? `填入 Gemini（${targets.length} ${unit} · ${selected.length} 图）`
        : `填入 Gemini（${targets.length} ${unit} · 纯文字）`,
    );
  } else {
    setBtnLabel(
      els.injectBtn,
      selected.length > 0
        ? `填入 Gemini（${selected.length} 图）`
        : "填入 Gemini（纯文字）",
    );
  }

  const isAutoRunning = state.autoLoopAbort !== null;
  els.autoRowEl.hidden = !isAutoRunning && queueCount === 0;
  els.autoBtn.hidden = isAutoRunning;
  els.stopBtn.hidden = !isAutoRunning;
  els.autoBtn.disabled = state.isBusy || !state.ctx.apiOnline || queueCount === 0;
  setBtnLabel(
    els.autoBtn,
    queueCount > 0 ? `自动逐张出图（${queueCount} ${unit}）` : "自动逐张出图",
  );
}

export function renderPreview(
  els: PatchPanelElements,
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): void {
  const slot = state.slots[state.previewIndex];
  if (!slot) {
    helpers.closePreview();
    return;
  }
  els.previewTitle.textContent = `${slot.label}（${state.previewIndex + 1}/${state.slots.length}）`;
  const queued = state.queueKeys.has(slot.key);
  els.previewQueueBtn.textContent = queued ? "✓ 已在待补" : "+ 加入待补";
  els.previewQueueBtn.dataset.selected = String(queued);
  els.previewPrevBtn.disabled = state.previewIndex <= 0;
  els.previewNextBtn.disabled = state.previewIndex >= state.slots.length - 1;

  if (slot.assetUrl) {
    els.previewImg.src = slot.assetUrl;
    els.previewImg.hidden = false;
    els.previewEmpty.hidden = true;
  } else {
    els.previewImg.hidden = true;
    els.previewEmpty.hidden = false;
  }
  els.previewPrompt.textContent = slot.prompt || "（无画面提示词）";
}
