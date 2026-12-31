import type { EpisodeSetupCandidate, EpisodeSetupStep } from "../patchSetup.ts";
import type {
  PatchPanelElements,
  PatchPanelHelpers,
  PatchPanelState,
} from "./types.ts";

const CIRCLED_NUMBERS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];

function stepNumSymbol(stepNumber: number): string {
  return CIRCLED_NUMBERS[stepNumber - 1] ?? `${stepNumber}.`;
}

function setBtnLabel(btn: HTMLButtonElement, text: string): void {
  const label = btn.querySelector<HTMLElement>(".btn-label");
  if (label) {
    label.textContent = text;
  } else {
    btn.textContent = text;
  }
}

export function formatSetupPlanSummary(
  steps: readonly EpisodeSetupStep[],
  selectedCount: number,
  totalCount: number,
): string {
  if (selectedCount === 0) {
    return `已选 0/${totalCount} 张 · 将发送 1 步纯文字规则`;
  }
  const parts = steps.map(
    (s) => `${stepNumSymbol(s.stepNumber)}${s.shortLabel} ${s.refs.length}`,
  );
  return `已选 ${selectedCount}/${totalCount} 张 · 分 ${steps.length} 步：${parts.join(" → ")}`;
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
  const steps = helpers.getSetupSteps();
  const doneCount = steps.filter((s) =>
    state.setupCompletedSignatures.has(s.signature),
  ).length;
  const allDone = steps.length > 0 && doneCount === steps.length;
  state.setupFed = allDone;

  if (state.setupActiveStepIndex >= steps.length) {
    state.setupActiveStepIndex = Math.max(0, steps.length - 1);
  }
  const activeStep = steps[state.setupActiveStepIndex] ?? steps[0]!;
  const activeStepDone = state.setupCompletedSignatures.has(activeStep.signature);

  els.setupCardEl.dataset.fed = String(allDone);
  els.setupToggleBtn.setAttribute("aria-expanded", String(state.setupExpanded));
  els.setupBadgeEl.textContent = allDone ? "✓" : stepNumSymbol(activeStep.stepNumber);

  if (allDone) {
    els.setupTitleEl.textContent =
      steps.length > 1
        ? `已喂本集设定（${selected.length} 图 · ${steps.length} 步完成 · 点击展开重喂）`
        : `已喂本集设定（${selected.length} 图 · 点击展开重喂）`;
  } else if (steps.length > 1) {
    els.setupTitleEl.textContent = `开场喂设定（第 ${activeStep.stepNumber}/${steps.length} 步 · 已完 ${doneCount}/${steps.length}）`;
  } else {
    els.setupTitleEl.textContent = `第一步：开场喂设定（${selected.length}/${all.length} 图 + 图注规则）`;
  }

  els.setupCaretEl.textContent = state.setupExpanded ? "▴" : "▾";
  els.setupBodyEl.hidden = !state.setupExpanded;

  const allChars = all.filter((r) => r.kind === "character");
  const allAssets = all.filter((r) => r.kind === "project_asset");
  const selChars = selected.filter((r) => r.kind === "character");
  const selAssets = selected.filter((r) => r.kind === "project_asset");

  if (all.length === 0) {
    els.setupSummaryEl.textContent = "本集暂无角色/素材设定图，将仅填入文字规则";
  } else {
    const segs: string[] = [];
    if (allChars.length > 0) segs.push(`角色 ${selChars.length}/${allChars.length}`);
    if (allAssets.length > 0) segs.push(`素材 ${selAssets.length}/${allAssets.length}`);
    segs.push(`共 ${steps.length} 步`);
    els.setupSummaryEl.textContent = segs.join(" · ");
  }

  els.setupPickBtn.hidden = all.length === 0;
  els.setupPickBtn.disabled = state.isBusy;

  els.setupStepsEl.innerHTML = "";
  els.setupStepsEl.hidden = steps.length <= 1;
  if (steps.length > 1) {
    const frag = document.createDocumentFragment();
    steps.forEach((step, idx) => {
      const done = state.setupCompletedSignatures.has(step.signature);
      const active = idx === state.setupActiveStepIndex;
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "patch-setup-step-pill";
      pill.role = "tab";
      pill.setAttribute("aria-selected", String(active));
      pill.dataset.active = String(active);
      pill.dataset.done = String(done);
      pill.disabled = state.isBusy;
      pill.title = `${step.title}（${step.refs.length} 张）`;

      const num = document.createElement("span");
      num.className = "patch-setup-step-num";
      num.textContent = done ? "✓" : stepNumSymbol(step.stepNumber);

      const label = document.createElement("span");
      label.textContent = `${step.shortLabel} (${step.refs.length})`;

      pill.append(num, label);
      pill.addEventListener("click", () => {
        if (state.isBusy) return;
        state.setupActiveStepIndex = idx;
        helpers.renderSetupCard();
      });
      frag.appendChild(pill);
    });
    els.setupStepsEl.appendChild(frag);
  }

  els.setupInjectBtn.disabled =
    state.isBusy || !state.ctx.apiOnline || state.slots.length === 0;

  if (steps.length === 1) {
    const prefix = activeStepDone ? "重新填入" : "填入";
    setBtnLabel(
      els.setupInjectBtn,
      activeStep.refs.length > 0
        ? `${prefix}开场设定（${activeStep.refs.length} 图 + 图注规则）`
        : `${prefix}开场设定（纯文字规则）`,
    );
  } else {
    const verb = activeStepDone ? "重填" : "填入";
    const isLast = activeStep.stepNumber === activeStep.totalSteps;
    const extra = isLast ? " + 规则" : "";
    setBtnLabel(
      els.setupInjectBtn,
      `${verb}第 ${activeStep.stepNumber}/${activeStep.totalSteps} 步：${activeStep.shortLabel}（${activeStep.refs.length} 图${extra}）`,
    );
  }
}

export function renderSetupPicker(
  els: PatchPanelElements,
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): void {
  if (!state.setupPickerOpen) {
    els.setupPickerModal.hidden = true;
    return;
  }

  const { all, selected } = helpers.getResolvedSetupRefs();
  const steps = helpers.getSetupSteps();
  const selectedIds = new Set(selected.map((r) => r.id));

  els.setupPickerModal.hidden = false;
  els.setupPickerMeta.textContent = `点击卡片切换勾选，角色与素材将自动分步填入 Gemini（单步最多 10 张）`;

  const chars = all.filter((r) => r.kind === "character");
  const assets = all.filter((r) => r.kind === "project_asset");

  els.setupPickAllBtn.disabled = all.length === 0 || selected.length === all.length;
  els.setupPickNoneBtn.disabled = selected.length === 0;
  els.setupPickCharsBtn.disabled = chars.length === 0;
  els.setupPickAssetsBtn.disabled = assets.length === 0;

  els.setupPickerBody.innerHTML = "";

  const renderGroup = (
    title: string,
    items: readonly EpisodeSetupCandidate[],
  ) => {
    if (items.length === 0) return;
    const groupSelCount = items.filter((r) => selectedIds.has(r.id)).length;

    const section = document.createElement("section");
    section.className = "setup-picker-group";

    const head = document.createElement("div");
    head.className = "setup-picker-group-head";

    const hTitle = document.createElement("div");
    hTitle.className = "setup-picker-group-title";
    hTitle.textContent = `${title}（已选 ${groupSelCount}/${items.length}）`;

    const actions = document.createElement("div");
    actions.className = "setup-picker-group-actions";

    const toggleGroupBtn = document.createElement("button");
    toggleGroupBtn.type = "button";
    toggleGroupBtn.className = "link-btn";
    const allGroupSelected = groupSelCount === items.length;
    toggleGroupBtn.textContent = allGroupSelected ? "取消本组" : "全选本组";
    toggleGroupBtn.addEventListener("click", () => {
      for (const item of items) {
        state.setupRefOverrides.set(item.id, !allGroupSelected);
      }
      helpers.syncSetupSelectionChanged();
    });

    actions.appendChild(toggleGroupBtn);
    head.append(hTitle, actions);

    const grid = document.createElement("div");
    grid.className = "setup-picker-grid";

    for (const ref of items) {
      const checked = selectedIds.has(ref.id);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "setup-picker-card";
      card.dataset.selected = String(checked);
      card.dataset.refId = ref.id;
      card.dataset.kind = ref.kind;

      const thumb = document.createElement("div");
      thumb.className = "setup-picker-thumb";

      const img = document.createElement("img");
      img.src = ref.assetUrl;
      img.alt = ref.label;
      img.loading = "lazy";

      const check = document.createElement("span");
      check.className = "setup-picker-check";
      check.textContent = checked ? "✓" : "";

      const tag = document.createElement("span");
      tag.className = "setup-picker-tag";
      tag.textContent = ref.sublabel || (ref.kind === "character" ? "角色" : "素材");

      thumb.append(img, check, tag);

      const info = document.createElement("div");
      info.className = "setup-picker-info";

      const name = document.createElement("div");
      name.className = "setup-picker-name";
      name.textContent = ref.entityName || ref.label;

      info.appendChild(name);
      if (ref.description) {
        const desc = document.createElement("div");
        desc.className = "setup-picker-desc";
        desc.textContent = ref.description;
        info.appendChild(desc);
      }

      card.append(thumb, info);
      card.addEventListener("click", () => {
        state.setupRefOverrides.set(ref.id, !checked);
        helpers.syncSetupSelectionChanged();
      });

      grid.appendChild(card);
    }

    section.append(head, grid);
    els.setupPickerBody.appendChild(section);
  };

  renderGroup("角色设定", chars);
  renderGroup("场景 / 道具 / 元素素材", assets);

  els.setupPickerPlan.textContent = formatSetupPlanSummary(
    steps,
    selected.length,
    all.length,
  );
}

export function bindSetupPickerEvents(
  els: PatchPanelElements,
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): void {
  els.setupToggleBtn.addEventListener("click", () => {
    state.setupExpanded = !state.setupExpanded;
    helpers.renderSetupCard();
  });

  els.setupPickBtn.addEventListener("click", () => helpers.openSetupPicker());
  els.setupPickerCloseBtn.addEventListener("click", () => helpers.closeSetupPicker());
  els.setupPickerDoneBtn.addEventListener("click", () => helpers.closeSetupPicker());
  els.setupPickerModal.addEventListener("click", (e) => {
    if (e.target === els.setupPickerModal) {
      helpers.closeSetupPicker();
    }
  });

  els.setupPickAllBtn.addEventListener("click", () => {
    const { all } = helpers.getResolvedSetupRefs();
    for (const ref of all) state.setupRefOverrides.set(ref.id, true);
    helpers.syncSetupSelectionChanged();
  });

  els.setupPickNoneBtn.addEventListener("click", () => {
    const { all } = helpers.getResolvedSetupRefs();
    for (const ref of all) state.setupRefOverrides.set(ref.id, false);
    helpers.syncSetupSelectionChanged();
  });

  els.setupPickCharsBtn.addEventListener("click", () => {
    const { all } = helpers.getResolvedSetupRefs();
    for (const ref of all) {
      state.setupRefOverrides.set(ref.id, ref.kind === "character");
    }
    helpers.syncSetupSelectionChanged();
  });

  els.setupPickAssetsBtn.addEventListener("click", () => {
    const { all } = helpers.getResolvedSetupRefs();
    for (const ref of all) {
      state.setupRefOverrides.set(ref.id, ref.kind === "project_asset");
    }
    helpers.syncSetupSelectionChanged();
  });
}
