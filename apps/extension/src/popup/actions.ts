import {
  CHARACTER_FULL_IMAGE_COUNT,
  extractEpisodeShotOptions,
  isValidCharacterSelectionCount,
} from "../lib/mapping.ts";
import {
  findOverwrittenCharacterImageParts,
  findOverwrittenShotLabels,
  shotStateChanged,
} from "../lib/popupConfirm.ts";
import { renderFailureList, type PopupElements } from "../lib/popupDom.ts";
import {
  buildUploadPlan,
  executeStoryloomUpload,
  executeZipExport,
} from "../lib/popupTransfer.ts";
import { StoryloomClient } from "../lib/storyloom.ts";
import type { ExtractedImage } from "../lib/types.ts";
import type { PopupDataLoader } from "./data.ts";
import {
  fetchImageCached,
  getActiveSlotOptions,
  getEffectiveEpisodeMap,
  getSelectedImages,
  type PopupState,
} from "./state.ts";
import type { PopupView } from "./view.ts";

export interface PopupActionsDeps {
  els: PopupElements;
  state: PopupState;
  view: PopupView;
  data: PopupDataLoader;
  confirmBar: { ask: (message: string) => Promise<boolean> };
}

export function createPopupActions(deps: PopupActionsDeps) {
  const { els, state, view, data, confirmBar } = deps;

  /**
   * Re-fetch the target right before sending and ask before overwriting existing
   * content. Stays busy while asking so the selection cannot change underneath.
   */
  async function confirmOverwriteIfNeeded(
    selected: ExtractedImage[],
  ): Promise<boolean> {
    if (state.prefs.targetMode === "project_assets") return true;

    const client = new StoryloomClient(state.prefs.apiUrl);
    view.setBusy(true);
    view.setStatus("正在检查目标是否已有内容...");
    let message = "";
    try {
      if (state.prefs.targetMode === "project") {
        const fresh = extractEpisodeShotOptions(
          await client.getEpisode(state.prefs.episodeId),
        );
        if (shotStateChanged(state.episodeShots, fresh)) {
          view.setBusy(false);
          await data.loadEpisodeShots(state.prefs.episodeId);
          view.setStatus("镜头状态已变化，请检查分配后再发送。", "error");
          return false;
        }
        const labels = findOverwrittenShotLabels({
          orderedSelectedIndices: selected.map((img) => img.index),
          assignments: getEffectiveEpisodeMap(state),
          shots: fresh,
        });
        if (labels.length > 0) {
          message = `将覆盖 ${labels.length} 个已有图的镜头：${labels.join("、")}。确认覆盖？`;
        }
      } else {
        const character = await client.getCharacter(state.prefs.characterId);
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
      view.setBusy(false);
      view.setStatus(
        `检查目标失败：${err instanceof Error ? err.message : String(err)}`,
        "error",
      );
      return false;
    }

    view.setStatus("");
    const ok = message ? await confirmBar.ask(message) : true;
    view.setBusy(false);
    if (!ok) view.setStatus("已取消发送。");
    return ok;
  }

  async function handleSendToStoryloom(): Promise<void> {
    const selected = getSelectedImages(state);
    if (
      state.isBusy ||
      !state.lastScan ||
      !state.activeTabId ||
      !state.apiOnline ||
      selected.length === 0
    ) {
      return;
    }
    if (
      state.prefs.targetMode === "character" &&
      !isValidCharacterSelectionCount(selected.length)
    ) {
      return;
    }

    const plan = buildUploadPlan({
      selected,
      prefs: state.prefs,
      episodeShots: getActiveSlotOptions(state),
      episodeMap: getEffectiveEpisodeMap(state),
    });
    if (plan.length === 0) {
      view.setStatus("没有可发送的目标槽位，请先为所选图片分配目标。", "error");
      return;
    }
    if (!(await confirmOverwriteIfNeeded(selected))) return;

    view.setBusy(true);
    renderFailureList(els, []);
    els.progressWrap.hidden = false;
    els.progressBar.style.width = "0%";
    view.setStatus(`正在上传 0 / ${plan.length} 到 Storyloom...`);

    try {
      const { uploaded, failures } = await executeStoryloomUpload({
        plan,
        totalInChat: state.lastScan.images.length,
        tabId: state.activeTabId,
        apiUrl: state.prefs.apiUrl,
        fetchImage: (img) => fetchImageCached(state, img),
        onProgress: (completed, total, failed) => {
          els.progressBar.style.width = `${Math.round((completed / total) * 100)}%`;
          const failSuffix = failed > 0 ? `（失败 ${failed}）` : "";
          view.setStatus(`正在上传 ${completed} / ${total}${failSuffix}...`);
        },
      });

      renderFailureList(els, failures);
      if (uploaded === 0) {
        view.setStatus("所有图片均上传失败，请展开上方失败详情查看。", "error");
      } else if (failures.length > 0) {
        view.setStatus(
          `已发送 ${uploaded}/${plan.length} 张图片到 Storyloom（${failures.length} 张失败）。`,
          "success",
        );
      } else {
        const destText =
          state.prefs.targetMode === "character"
            ? `角色「${els.characterSelect.selectedOptions[0]?.textContent ?? ""}」`
            : state.prefs.targetMode === "project_assets"
              ? `项目「${els.projectSelect.selectedOptions[0]?.textContent ?? ""}」素材库`
              : `剧集「${els.episodeSelect.selectedOptions[0]?.textContent ?? ""}」`;
        view.setStatus(`已完成！已发送 ${uploaded} 张图片到 ${destText}`, "success");
      }

      if (state.prefs.targetMode === "project" && uploaded > 0) {
        await data.loadEpisodeShots(state.prefs.episodeId);
      } else if (state.prefs.targetMode === "project_assets" && uploaded > 0) {
        await data.loadProjectAssetSlots(state.prefs.projectId);
      }
    } catch (err) {
      view.setStatus(
        `发送失败：${err instanceof Error ? err.message : String(err)}`,
        "error",
      );
    } finally {
      view.setBusy(false);
    }
  }

  async function handleDownloadZip(): Promise<void> {
    const selected = getSelectedImages(state);
    if (state.isBusy || !state.lastScan || !state.activeTabId || selected.length === 0) {
      return;
    }

    view.setZipDrawerOpen(false);
    view.setBusy(true);
    renderFailureList(els, []);
    els.progressWrap.hidden = false;
    els.progressBar.style.width = "0%";
    view.setStatus(`正在下载 0 / ${selected.length}...`);

    try {
      const { packed, filename, failures } = await executeZipExport({
        selected,
        tabId: state.activeTabId,
        rawFilename: els.filenameInput.value,
        defaultFilename: state.defaultArchiveName,
        fetchImage: (img) => fetchImageCached(state, img),
        onProgress: (completed, total, failed) => {
          els.progressBar.style.width = `${Math.round((completed / total) * 100)}%`;
          const failSuffix = failed > 0 ? `（失败 ${failed}）` : "";
          view.setStatus(`正在下载 ${completed} / ${total}${failSuffix}...`);
        },
        onPacking: (count) => view.setStatus(`正在打包 ${count} 张图片...`),
      });

      renderFailureList(els, failures);
      if (packed === 0) {
        view.setStatus("所有图片均下载失败，未生成压缩包。", "error");
      } else if (failures.length > 0) {
        view.setStatus(
          `已打包 ${packed}/${selected.length} 张图片（跳过 ${failures.length} 张失败项）。`,
          "success",
        );
      } else {
        view.setStatus(`已完成！共打包 ${packed} 张图片 → ${filename}`, "success");
      }
    } catch (err) {
      view.setStatus(
        `打包失败：${err instanceof Error ? err.message : String(err)}`,
        "error",
      );
    } finally {
      view.setBusy(false);
    }
  }

  return {
    handleSendToStoryloom,
    handleDownloadZip,
  };
}
