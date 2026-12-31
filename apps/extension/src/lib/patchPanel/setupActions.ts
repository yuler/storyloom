import { buildEpisodeSetupStepPrompt } from "../patchSetup.ts";
import { saveEpisodeSetupState } from "../patchStorage.ts";
import {
  fetchAssetAsComposerFile,
  injectGeminiTab,
  scanGeminiTab,
} from "../popupTransfer.ts";
import type { InjectComposerFile } from "../types.ts";
import type { PatchPanelHelpers, PatchPanelState } from "./types.ts";

export async function resolveActiveGeminiTabId(): Promise<number | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url?.startsWith("https://gemini.google.com/")) {
    return null;
  }
  return tab.id;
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
  const steps = helpers.getSetupSteps();
  const stepIdx = Math.min(
    Math.max(0, state.setupActiveStepIndex),
    Math.max(0, steps.length - 1),
  );
  const step = steps[stepIdx];
  if (!step) return;

  const distinctShots = new Set(state.slots.map((s) => s.shotGroupKey)).size;
  const prompt = buildEpisodeSetupStepPrompt({
    project: state.ctx.project,
    episode: state.ctx.episodeDetail,
    step,
    totalShots: distinctShots,
  });

  state.isBusy = true;
  helpers.renderSetupCard();
  helpers.renderComposer();
  const stepTag =
    step.totalSteps > 1
      ? `第 ${step.stepNumber}/${step.totalSteps} 步（${step.title}）`
      : "开场设定";
  helpers.setStatus(
    step.refs.length > 0
      ? `正在读取 ${step.refs.length} 张设定图并填入${stepTag}...`
      : `正在填入${stepTag}...`,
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
    for (let i = 0; i < step.refs.length; i += 1) {
      const ref = step.refs[i]!;
      try {
        const file = await fetchAssetAsComposerFile({
          url: ref.assetUrl,
          filenamePrefix: `setup_s${step.stepNumber}_${String(i + 1).padStart(2, "0")}`,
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
        `${res.error ?? "注入失败"}，${stepTag}提示词已复制到剪贴板，请直接 Ctrl+V。`,
        "error",
      );
    } else {
      state.setupCompletedSignatures.add(step.signature);
      const validSigs = steps
        .filter((s) => state.setupCompletedSignatures.has(s.signature))
        .map((s) => s.signature);
      const allDone = validSigs.length === steps.length;
      state.setupFed = allDone;

      if (allDone) {
        state.setupExpanded = false;
      } else {
        const nextAfter = steps.findIndex(
          (s, idx) =>
            idx > stepIdx && !state.setupCompletedSignatures.has(s.signature),
        );
        const firstIncomplete = steps.findIndex(
          (s) => !state.setupCompletedSignatures.has(s.signature),
        );
        state.setupActiveStepIndex =
          nextAfter >= 0 ? nextAfter : firstIncomplete >= 0 ? firstIncomplete : 0;
      }

      await saveEpisodeSetupState(
        { episodeId: state.ctx.episodeId, tabId, chatId },
        {
          refCount: selected.length,
          completedStepSignatures: validSigs,
          allDone,
        },
      );

      if (res.error || failedRefs.length > 0) {
        const extra =
          failedRefs.length > 0 ? `（${failedRefs.join("、")} 读取失败）` : "";
        helpers.setStatus(
          allDone
            ? `${stepTag}已填入，附件 ${res.filesAttached}/${step.refs.length}${extra}。全部设定已就绪，请发送等 Gemini 回复收到后，再逐镜出图。`
            : `${stepTag}已填入，附件 ${res.filesAttached}/${step.refs.length}${extra}。请在 Gemini 发送并等回复后，继续填入下一步。`,
          "normal",
        );
      } else if (allDone) {
        const summary =
          step.totalSteps > 1
            ? `已填入最后一步（${step.title}，${res.filesAttached} 图 + 分镜规则），全部 ${step.totalSteps} 步设定已完成`
            : `已填入开场设定（${res.filesAttached} 图 + 图注与分镜规则）`;
        helpers.setStatus(
          `${summary}，请发送等 Gemini 回复收到后，开始第 1 镜。`,
          "success",
        );
      } else {
        helpers.setStatus(
          `已填入${stepTag}（${res.filesAttached} 图），请在 Gemini 发送并等回复后，继续填入第 ${state.setupActiveStepIndex + 1}/${step.totalSteps} 步。`,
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
