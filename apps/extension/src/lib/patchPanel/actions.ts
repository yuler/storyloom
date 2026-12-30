import { runAutoPatchLoop } from "../autoPatchLoop.ts";
import { fetchSingleImage } from "../downloader.ts";
import {
  buildGeminiPatchPrompt,
  selectLatestGeneratedImages,
} from "../patchData.ts";
import { buildEpisodeSetupPrompt } from "../patchSetup.ts";
import {
  clearPatchBaseline,
  loadPatchBaseline,
  saveEpisodeSetupState,
  savePatchBaseline,
} from "../patchStorage.ts";
import {
  fetchAssetAsComposerFile,
  injectGeminiTab,
  scanGeminiTab,
} from "../popupTransfer.ts";
import { StoryloomClient } from "../storyloom.ts";
import type {
  EpisodeKeyframeSlot,
  ExtractedImage,
  InjectComposerFile,
} from "../types.ts";
import { canonicalImageKey } from "../url.ts";
import type {
  BackfillPair,
  PatchPanelCallbacks,
  PatchPanelElements,
  PatchPanelHelpers,
  PatchPanelState,
} from "./types.ts";

export async function resolveActiveGeminiTabId(): Promise<number | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url?.startsWith("https://gemini.google.com/")) {
    return null;
  }
  return tab.id;
}

async function resolvePreviewSrc(
  state: PatchPanelState,
  tabId: number,
  image: ExtractedImage,
): Promise<string> {
  if (!image.originalUrl.startsWith("blob:")) return image.originalUrl;
  const res = await fetchSingleImage(image, tabId);
  const mime = res.contentType?.split(";")[0]?.trim() || "image/png";
  const copy = new Uint8Array(res.bytes.byteLength);
  copy.set(res.bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: mime }));
  state.previewBlobUrls.push(url);
  return url;
}

export async function handleInjectEpisodeSetup(
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): Promise<void> {
  if (state.isBusy || !state.ctx.episodeDetail) return;

  const tabId = await resolveActiveGeminiTabId();
  if (!tabId) {
    helpers.setStatus("请先切到 https://gemini.google.com/ 对话页面。", "error");
    return;
  }

  const { selected } = helpers.getResolvedSetupRefs();
  const distinctShots = new Set(state.slots.map((s) => s.shotGroupKey)).size;
  const prompt = buildEpisodeSetupPrompt({
    project: state.ctx.project,
    episode: state.ctx.episodeDetail,
    selectedRefs: selected,
    totalShots: distinctShots,
  });

  state.isBusy = true;
  helpers.renderSetupCard();
  helpers.renderComposer();
  helpers.setStatus(
    selected.length > 0
      ? `正在读取 ${selected.length} 张设定图并填入开场设定...`
      : "正在填入开场设定规则...",
  );

  try {
    let chatId = state.ctx.chatId;
    try {
      const preScan = await scanGeminiTab(tabId);
      if (preScan.chatId) chatId = preScan.chatId;
    } catch {
      // Ignore scan errors before setup injection
    }

    const files: InjectComposerFile[] = [];
    const failedRefs: string[] = [];
    for (let i = 0; i < selected.length; i += 1) {
      const ref = selected[i]!;
      try {
        const file = await fetchAssetAsComposerFile({
          url: ref.assetUrl,
          filenamePrefix: `setup_${String(i + 1).padStart(2, "0")}`,
        });
        files.push(file);
      } catch {
        failedRefs.push(ref.label);
      }
    }

    const res = await injectGeminiTab(tabId, { prompt, files });
    if (!res.ok) {
      await navigator.clipboard.writeText(prompt).catch(() => {});
      helpers.setStatus(
        `${res.error ?? "注入失败"}，开场设定提示词已复制到剪贴板，请直接 Ctrl+V。`,
        "error",
      );
    } else {
      state.setupFed = true;
      state.setupExpanded = false;
      await saveEpisodeSetupState(
        { episodeId: state.ctx.episodeId, tabId, chatId },
        res.filesAttached,
      );
      if (res.error || failedRefs.length > 0) {
        const extra =
          failedRefs.length > 0 ? `（${failedRefs.join("、")} 读取失败）` : "";
        helpers.setStatus(
          `开场设定已填入，附件 ${res.filesAttached}/${selected.length}${extra}。请发送等 Gemini 回复收到后，再逐镜出图。`,
          "normal",
        );
      } else {
        helpers.setStatus(
          `已填入开场设定（${res.filesAttached} 图 + 图注与分镜规则），请发送等 Gemini 回复收到后，开始第 1 镜。`,
          "success",
        );
      }
    }
  } catch (err) {
    await navigator.clipboard.writeText(prompt).catch(() => {});
    helpers.setStatus(
      `注入异常：${err instanceof Error ? err.message : String(err)}（提示词已复制到剪贴板）`,
      "error",
    );
  } finally {
    state.isBusy = false;
    helpers.renderSetupCard();
    helpers.renderComposer();
  }
}

export async function handleInjectToGemini(
  els: PatchPanelElements,
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): Promise<void> {
  const targets = helpers.getTargetSlots();
  if (state.isBusy || targets.length === 0) return;

  const tabId = await resolveActiveGeminiTabId();
  if (!tabId) {
    helpers.setStatus("请先切到 https://gemini.google.com/ 对话页面。", "error");
    return;
  }

  const { selected } = helpers.getResolvedRefs();
  const continuityMap = helpers.getContinuityMap();
  const prompt = buildGeminiPatchPrompt({
    slots: targets,
    selectedRefs: selected,
    refineNote: els.refineInput.value,
    continuity: targets.length === 1 ? continuityMap.get(targets[0]!.key) : undefined,
    continuityBySlotKey: continuityMap,
  });

  state.isBusy = true;
  helpers.renderComposer();
  helpers.setStatus(
    selected.length > 0
      ? "正在读取参考图并填入 Gemini..."
      : "正在填入分镜提示词到 Gemini...",
  );

  try {
    // Snapshot existing Gemini images before injection for accurate latest-turn diffing
    try {
      const preScan = await scanGeminiTab(tabId);
      const keys = preScan.images
        .map((img) => canonicalImageKey(img.originalUrl))
        .filter(Boolean);
      state.baselineImageKeys = new Set(keys);
      await savePatchBaseline(
        { episodeId: state.ctx.episodeId, tabId, chatId: preScan.chatId },
        keys,
      );
    } catch {
      state.baselineImageKeys = null;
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
      helpers.setStatus(
        `${res.error ?? "注入失败"}，提示词已复制到剪贴板，请直接 Ctrl+V。`,
        "error",
      );
    } else if (res.error || failedRefs.length > 0) {
      const extra =
        failedRefs.length > 0 ? `（${failedRefs.join("、")} 读取失败）` : "";
      helpers.setStatus(
        `提示词已填入，附件 ${res.filesAttached}/${selected.length}${extra}。请确认后按回车发送。`,
        "normal",
      );
    } else {
      const refSuffix =
        res.filesAttached > 0 ? ` + ${res.filesAttached} 张参考图` : "（纯文字）";
      helpers.setStatus(
        `已填入 ${targets.length} 帧提示词${refSuffix}，请在 Gemini 确认后回车发送。`,
        "success",
      );
    }
  } catch (err) {
    await navigator.clipboard.writeText(prompt).catch(() => {});
    helpers.setStatus(
      `注入异常：${err instanceof Error ? err.message : String(err)}（提示词已复制到剪贴板）`,
      "error",
    );
  } finally {
    state.isBusy = false;
    helpers.renderComposer();
  }
}

export async function handleGrabLatestAndConfirm(
  els: PatchPanelElements,
  state: PatchPanelState,
  helpers: PatchPanelHelpers,
): Promise<void> {
  const targets = helpers.getTargetSlots();
  if (state.isBusy || targets.length === 0) return;

  const tabId = await resolveActiveGeminiTabId();
  if (!tabId) {
    helpers.setStatus("请先切到 https://gemini.google.com/ 对话页面。", "error");
    return;
  }

  state.isBusy = true;
  helpers.renderComposer();
  helpers.setStatus("正在扫描 Gemini 最新生成图...");

  try {
    const scan = await scanGeminiTab(tabId);
    if (!state.baselineImageKeys && state.ctx.episodeId) {
      const persisted = await loadPatchBaseline({
        episodeId: state.ctx.episodeId,
        tabId,
        chatId: scan.chatId,
      });
      if (persisted && persisted.keys.length > 0) {
        state.baselineImageKeys = new Set(persisted.keys);
      }
    }
    const { images: latest, source } = selectLatestGeneratedImages({
      scan,
      baselineKeys: state.baselineImageKeys,
      expectedCount: targets.length,
    });

    if (latest.length === 0) {
      helpers.setStatus("未检测到模型生成的新图片，请等 Gemini 出图完成后再点。", "error");
      return;
    }

    const pairs: BackfillPair[] = targets.map((slot, idx) => ({
      slot,
      image: latest[idx] ?? (targets.length === 1 ? latest[latest.length - 1]! : null),
    }));

    state.pendingBackfill = {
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
    els.backfillMeta.textContent = `${sourceLabel}：抓到 ${latest.length} 张 · 目标 ${targets.length} 帧`;

    if (latest.length !== targets.length) {
      els.backfillWarn.hidden = false;
      els.backfillWarn.textContent = `张数不一致（目标 ${targets.length} 帧，抓到 ${latest.length} 张），请核对下方对应关系后再覆盖。`;
    } else {
      els.backfillWarn.hidden = true;
    }

    helpers.revokeBackfillBlobs();
    els.backfillList.innerHTML = "";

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
          pair.image = latest.find((img) => img.index === chosenIdx) ?? null;
          const imgEl = right.querySelector("img");
          if (imgEl && pair.image) {
            void resolvePreviewSrc(state, tabId, pair.image).then((src) => {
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
        void resolvePreviewSrc(state, tabId, pair.image).then((src) => {
          imgEl.src = src;
        });
      } else {
        imgEl.hidden = true;
      }
      right.appendChild(imgEl);

      card.dataset.slotKey = pair.slot.key;
      card.append(left, right);
      els.backfillList.appendChild(card);
    }

    helpers.setStatus("");
    els.backfillModal.hidden = false;
  } catch (err) {
    helpers.setStatus(
      `抓取最新图失败：${err instanceof Error ? err.message : String(err)}`,
      "error",
    );
  } finally {
    state.isBusy = false;
    helpers.renderComposer();
  }
}

export async function executeConfirmedBackfill(
  els: PatchPanelElements,
  state: PatchPanelState,
  callbacks: PatchPanelCallbacks,
  helpers: PatchPanelHelpers,
): Promise<void> {
  if (!state.pendingBackfill || state.isBusy) return;
  const { tabId, pairs } = state.pendingBackfill;
  const validPairs = pairs.filter(
    (p): p is { slot: EpisodeKeyframeSlot; image: ExtractedImage } => Boolean(p.image),
  );
  if (validPairs.length === 0) {
    helpers.closeBackfillModal();
    return;
  }

  state.isBusy = true;
  els.backfillConfirmBtn.disabled = true;
  els.backfillConfirmBtn.textContent = "回填中...";

  const client = new StoryloomClient(state.ctx.apiUrl);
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
        episodeId: state.ctx.episodeId,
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
      state.queueKeys.delete(k);
    }
    await helpers.persistQueue();

    // Advance active focus to next remaining queued slot (or next slot in episode)
    const nextQueued = state.slots.find((s) => state.queueKeys.has(s.key));
    if (nextQueued) {
      state.activeKey = nextQueued.key;
    } else if (doneKeys.length === 1) {
      const idx = state.slots.findIndex((s) => s.key === doneKeys[0]);
      if (idx >= 0 && idx + 1 < state.slots.length) {
        state.activeKey = state.slots[idx + 1]!.key;
      }
    }

    state.baselineImageKeys = null;
    await clearPatchBaseline(state.ctx.episodeId);
    els.refineInput.value = "";
    helpers.closeBackfillModal();
    await callbacks.onEpisodeMutated();
    helpers.setStatus(`已精准回填 ${succeeded} 帧到 Storyloom！`, "success");
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (doneKeys.length > 0) {
      const doneSet = new Set(doneKeys);
      for (const k of doneKeys) {
        state.queueKeys.delete(k);
      }
      await helpers.persistQueue();
      if (state.pendingBackfill) {
        state.pendingBackfill = {
          ...state.pendingBackfill,
          pairs: state.pendingBackfill.pairs.filter((p) => !doneSet.has(p.slot.key)),
        };
        for (const card of Array.from(els.backfillList.children)) {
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
      helpers.setStatus(
        `部分回填失败（已成功 ${succeeded}/${validPairs.length} 帧，已移出队列，可重试剩余帧）：${errMsg}`,
        "error",
      );
    } else {
      helpers.setStatus(`回填失败：${errMsg}`, "error");
    }
  } finally {
    state.isBusy = false;
    els.backfillConfirmBtn.disabled = false;
    els.backfillConfirmBtn.textContent = "确认覆盖回填";
    helpers.renderAll();
  }
}

export async function handleAutoPatchLoop(
  els: PatchPanelElements,
  state: PatchPanelState,
  callbacks: PatchPanelCallbacks,
  helpers: PatchPanelHelpers,
): Promise<void> {
  if (state.isBusy || state.autoLoopAbort !== null) return;
  const queuedSlots = state.slots.filter((s) => state.queueKeys.has(s.key));
  if (queuedSlots.length === 0) return;

  const tabId = await resolveActiveGeminiTabId();
  if (!tabId) {
    helpers.setStatus("请先切到 https://gemini.google.com/ 对话页面。", "error");
    return;
  }

  const controller = new AbortController();
  state.autoLoopAbort = controller;
  state.isBusy = true;
  helpers.renderAll();

  try {
    const result = await runAutoPatchLoop({
      slots: queuedSlots,
      tabId,
      episodeId: state.ctx.episodeId,
      apiUrl: state.ctx.apiUrl,
      refineNote: els.refineInput.value,
      resolveRefsForSlot: (slot) => helpers.getResolvedRefsForSlots([slot]).selected,
      getContinuityForSlot: (slot) => helpers.getContinuityMap().get(slot.key),
      getLatestSlot: (slotKey) => state.slots.find((s) => s.key === slotKey),
      pauseAfterFirstStage: Boolean(els.pauseAfterFirstCheckbox?.checked),
      signal: controller.signal,
      onProgress: (event) => {
        state.activeKey = event.slot.key;
        helpers.setStatus(event.message, event.step === "done" ? "success" : "normal");
        helpers.renderFrameList();
      },
      onSlotCompleted: async (slotKey) => {
        state.queueKeys.delete(slotKey);
        await helpers.persistQueue();
        const nextQueued = state.slots.find((s) => state.queueKeys.has(s.key));
        if (nextQueued) {
          state.activeKey = nextQueued.key;
        }
        await callbacks.onEpisodeMutated();
      },
    });

    state.baselineImageKeys = null;
    if (result.aborted) {
      helpers.setStatus(
        `已停止自动出图（已完成 ${result.completedCount}/${result.totalCount} 帧）。`,
        "normal",
      );
    } else if (result.pausedAfterFirstStage) {
      helpers.setStatus(
        `阶段 1 首帧已全部完成（${result.completedCount}/${result.totalCount} 帧），请审图确认后再次点击「自动逐张出图」续跑阶段 2 中/尾帧。`,
        "success",
      );
    } else if (result.error) {
      const where = result.failedSlotLabel ? `（${result.failedSlotLabel}）` : "";
      helpers.setStatus(
        `自动出图中断${where}：${result.error}（已完成 ${result.completedCount}/${result.totalCount} 帧）`,
        "error",
      );
    } else {
      els.refineInput.value = "";
      helpers.setStatus(
        `自动逐张出图完成！已回填 ${result.completedCount}/${result.totalCount} 帧到 Storyloom。`,
        "success",
      );
    }
  } finally {
    state.autoLoopAbort = null;
    state.isBusy = false;
    helpers.renderAll();
  }
}
