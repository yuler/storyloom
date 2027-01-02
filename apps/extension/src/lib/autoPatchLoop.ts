import { fetchSingleImage, type FetchBinaryResult } from "./downloader.ts";
import { buildGeminiPatchPrompt, resolveApiAssetUrl } from "./patchData.ts";
import type { ShotContinuityContext } from "./patchSetup.ts";
import { clearPatchBaseline, savePatchBaseline } from "./patchStorage.ts";
import {
  abortWaitGeminiTabImage,
  fetchAssetAsComposerFile,
  injectGeminiTab,
  scanGeminiTab,
  submitGeminiTab,
  waitForGeminiTabImage,
} from "./popupTransfer.ts";
import { StoryloomClient } from "./storyloom.ts";
import type {
  EpisodeKeyframeSlot,
  ExtractedImage,
  InjectComposerFile,
  InjectComposerResponse,
  ReferenceImageCandidate,
  ScanResult,
  SubmitComposerResponse,
  WaitForGeminiImageResponse,
} from "./types.ts";
import { canonicalImageKey } from "./url.ts";

export type AutoPatchStep =
  | "baseline"
  | "inject"
  | "submit"
  | "wait"
  | "upload"
  | "done";

export interface AutoPatchProgressEvent {
  index: number;
  total: number;
  slot: EpisodeKeyframeSlot;
  step: AutoPatchStep;
  message: string;
}

export interface AutoPatchLoopResult {
  completedCount: number;
  totalCount: number;
  completedKeys: string[];
  aborted: boolean;
  error?: string;
  failedSlotLabel?: string;
}

export interface AutoPatchLoopDeps {
  scanTab: (tabId: number) => Promise<ScanResult>;
  saveBaseline: (
    scope: { episodeId: string; tabId?: number; chatId?: string },
    keys: Iterable<string>,
  ) => Promise<unknown>;
  clearBaseline: (episodeId: string) => Promise<void>;
  fetchRefFile: (params: {
    url: string;
    filenamePrefix: string;
  }) => Promise<InjectComposerFile>;
  injectTab: (
    tabId: number,
    payload: { prompt: string; files: InjectComposerFile[] },
  ) => Promise<InjectComposerResponse>;
  submitTab: (tabId: number) => Promise<SubmitComposerResponse>;
  waitForImage: (
    tabId: number,
    payload: { baselineKeys: string[]; timeoutMs?: number },
  ) => Promise<WaitForGeminiImageResponse>;
  abortWait: (tabId: number) => Promise<void>;
  fetchImage: (image: ExtractedImage, tabId: number) => Promise<FetchBinaryResult>;
  uploadSlotImage: (params: {
    apiUrl: string;
    episodeId: string;
    slot: EpisodeKeyframeSlot;
    image: ExtractedImage;
    fetched: FetchBinaryResult;
  }) => Promise<string | void>;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

const DEFAULT_POST_INJECT_DELAY_MS = 400;
const DEFAULT_BETWEEN_TURNS_DELAY_MS = 800;
const DEFAULT_WAIT_IMAGE_TIMEOUT_MS = 90_000;

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function defaultUploadSlotImage(params: {
  apiUrl: string;
  episodeId: string;
  slot: EpisodeKeyframeSlot;
  image: ExtractedImage;
  fetched: FetchBinaryResult;
}): Promise<string | void> {
  const { apiUrl, episodeId, slot, image, fetched } = params;
  const client = new StoryloomClient(apiUrl);
  const ext = fetched.contentType?.includes("webp")
    ? "webp"
    : fetched.contentType?.includes("jpeg")
      ? "jpg"
      : "png";

  if (slot.slotKind === "project_asset" && slot.projectAssetId) {
    await client.uploadProjectAssetImage({
      projectAssetId: slot.projectAssetId,
      label: `Gemini #${String(image.index).padStart(2, "0")}`,
      bytes: fetched.bytes,
      contentType: fetched.contentType,
      filename: `asset_${String(slot.order).padStart(2, "0")}.${ext}`,
    });
    return;
  }

  if (slot.slotKind === "character" && slot.characterId && slot.characterImageKind) {
    const updated = await client.uploadCharacterImage({
      characterId: slot.characterId,
      kind: slot.characterImageKind,
      label: slot.characterSlotLabel?.trim() || `Gemini #${String(image.index).padStart(2, "0")}`,
      bytes: fetched.bytes,
      contentType: fetched.contentType,
      filename: `char_${slot.characterImageKind}_${String(slot.order).padStart(2, "0")}.${ext}`,
      replaceImageId: slot.characterImageId,
    });
    const newestOfKind = [...(updated?.images ?? [])]
      .reverse()
      .find((img) => img.kind === slot.characterImageKind);
    return newestOfKind
      ? resolveApiAssetUrl(apiUrl, newestOfKind.assetUrl, newestOfKind.assetId)
      : undefined;
  }

  const res = await client.uploadEpisodeCanvasImage({
    episodeId,
    label: `Gemini #${String(image.index).padStart(2, "0")}`,
    bytes: fetched.bytes,
    contentType: fetched.contentType,
    filename: `patch_${String(slot.order).padStart(2, "0")}_${slot.frameRole ?? "first"}.${ext}`,
    storyboardShotId: slot.storyboardShotId,
    shotId: slot.shotId,
    frameRole: slot.frameRole,
    framePosition: slot.framePosition,
  });
  return resolveApiAssetUrl(apiUrl, res?.asset?.url, res?.asset?.id);
}

const DEFAULT_DEPS: AutoPatchLoopDeps = {
  scanTab: scanGeminiTab,
  saveBaseline: savePatchBaseline,
  clearBaseline: clearPatchBaseline,
  fetchRefFile: fetchAssetAsComposerFile,
  injectTab: injectGeminiTab,
  submitTab: submitGeminiTab,
  waitForImage: waitForGeminiTabImage,
  abortWait: abortWaitGeminiTabImage,
  fetchImage: fetchSingleImage,
  uploadSlotImage: defaultUploadSlotImage,
  sleep: abortableSleep,
};

/**
 * Sequentially generates and backfills queued keyframe slots one frame per Gemini turn,
 * avoiding Gemini's multi-image batch rejections while persisting baselines between steps.
 */
export async function runAutoPatchLoop(params: {
  slots: readonly EpisodeKeyframeSlot[];
  tabId: number;
  episodeId: string;
  apiUrl: string;
  refineNote: string;
  resolveRefsForSlot: (
    slot: EpisodeKeyframeSlot,
    extra?: { freshRealPhotoUrl?: string },
  ) => ReferenceImageCandidate[];
  /** Optional custom prompt builder (used for project assets and characters). */
  buildPrompt?: (args: {
    slot: EpisodeKeyframeSlot;
    selectedRefs: ReferenceImageCandidate[];
    refineNote: string;
  }) => string;
  /** Optional continuity lookup so each auto-loop shot carries shot number & scene lock rules. */
  getContinuityForSlot?: (slot: EpisodeKeyframeSlot) => ShotContinuityContext | undefined;
  /** Optional live slot lookup so middle/last frames pick up freshly backfilled firstFrameAssetUrl. */
  getLatestSlot?: (slotKey: string) => EpisodeKeyframeSlot | undefined;
  signal: AbortSignal;
  onProgress?: (event: AutoPatchProgressEvent) => void;
  onSlotCompleted?: (slotKey: string) => Promise<void> | void;
  postInjectDelayMs?: number;
  betweenTurnsDelayMs?: number;
  waitTimeoutMs?: number;
  deps?: Partial<AutoPatchLoopDeps>;
}): Promise<AutoPatchLoopResult> {
  const deps: AutoPatchLoopDeps = { ...DEFAULT_DEPS, ...params.deps };
  const orderedSlots = [...params.slots];
  const total = orderedSlots.length;
  const completedKeys: string[] = [];
  const uploadedFirstUrlByGroup = new Map<string, { url: string; label: string }>();
  let freshRealPhotoUrl: string | undefined;
  const postInjectDelayMs = params.postInjectDelayMs ?? DEFAULT_POST_INJECT_DELAY_MS;
  const betweenTurnsDelayMs = params.betweenTurnsDelayMs ?? DEFAULT_BETWEEN_TURNS_DELAY_MS;
  const waitTimeoutMs = params.waitTimeoutMs ?? DEFAULT_WAIT_IMAGE_TIMEOUT_MS;

  for (let i = 0; i < total; i += 1) {
    const baseSlot = orderedSlots[i]!;
    const latestSlot = params.getLatestSlot?.(baseSlot.key) ?? baseSlot;
    const anchorKey = latestSlot.anchorShotGroupKey ?? latestSlot.shotGroupKey;
    const freshAnchor =
      (latestSlot.frameRole === "middle" || latestSlot.frameRole === "last")
        ? uploadedFirstUrlByGroup.get(anchorKey)
        : undefined;
    const slot: EpisodeKeyframeSlot =
      freshAnchor && !latestSlot.firstFrameAssetUrl
        ? {
            ...latestSlot,
            firstFrameAssetUrl: freshAnchor.url,
            firstFrameLabel: latestSlot.firstFrameLabel ?? freshAnchor.label,
          }
        : latestSlot;
    const stepPrefix = `自动出图 ${i + 1}/${total}`;

    if (params.signal.aborted) {
      return {
        completedCount: completedKeys.length,
        totalCount: total,
        completedKeys,
        aborted: true,
      };
    }

    try {
      // 1. Snapshot baseline and persist to chrome.storage
      params.onProgress?.({
        index: i + 1,
        total,
        slot,
        step: "baseline",
        message: `${stepPrefix}：正在记录基线（${slot.label}）...`,
      });
      const preScan = await deps.scanTab(params.tabId);
      const baselineKeys = preScan.images
        .map((img) => canonicalImageKey(img.originalUrl))
        .filter(Boolean);
      await deps.saveBaseline(
        {
          episodeId: params.episodeId,
          tabId: params.tabId,
          chatId: preScan.chatId,
        },
        baselineKeys,
      );

      if (params.signal.aborted) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: true,
        };
      }

      // 2. Build single-frame prompt + fetch reference images
      params.onProgress?.({
        index: i + 1,
        total,
        slot,
        step: "inject",
        message: `${stepPrefix}：正在注入提示词与参考图（${slot.label}）...`,
      });
      const selectedRefs = params.resolveRefsForSlot(slot, { freshRealPhotoUrl });
      const prompt = params.buildPrompt
        ? params.buildPrompt({
            slot,
            selectedRefs,
            refineNote: params.refineNote,
          })
        : buildGeminiPatchPrompt({
            slots: [slot],
            selectedRefs,
            refineNote: params.refineNote,
            continuity: params.getContinuityForSlot?.(slot),
          });

      const files: InjectComposerFile[] = [];
      const failedRefs: string[] = [];
      for (let r = 0; r < selectedRefs.length; r += 1) {
        if (params.signal.aborted) {
          return {
            completedCount: completedKeys.length,
            totalCount: total,
            completedKeys,
            aborted: true,
          };
        }
        const ref = selectedRefs[r]!;
        try {
          const file = await deps.fetchRefFile({
            url: ref.assetUrl,
            filenamePrefix: `ref_${String(r + 1).padStart(2, "0")}`,
          });
          files.push(file);
        } catch {
          failedRefs.push(ref.label);
        }
      }

      // The prompt refers to each selected reference by attachment index, so
      // sending without one of them would generate and backfill the wrong frame.
      if (failedRefs.length > 0) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: false,
          failedSlotLabel: slot.label,
          error: "参考图读取失败（" + failedRefs.join("、") + "），已停止自动发送",
        };
      }

      const injectRes = await deps.injectTab(params.tabId, { prompt, files });
      if (!injectRes.ok) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: false,
          failedSlotLabel: slot.label,
          error: injectRes.error ?? "注入 Gemini 失败",
        };
      }
      if (
        files.length > 0 &&
        (injectRes.error || injectRes.filesAttached < files.length)
      ) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: false,
          failedSlotLabel: slot.label,
          error:
            (injectRes.error ?? "参考图未能全部附加到 Gemini") +
            "（附件 " +
            String(injectRes.filesAttached) +
            "/" +
            String(files.length) +
            "），已停止自动发送",
        };
      }

      // 3. Wait briefly for attachment upload, then auto-send
      await deps.sleep(postInjectDelayMs, params.signal);
      if (params.signal.aborted) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: true,
        };
      }

      params.onProgress?.({
        index: i + 1,
        total,
        slot,
        step: "submit",
        message: `${stepPrefix}：正在发送给 Gemini（${slot.label}）...`,
      });
      const submitRes = await deps.submitTab(params.tabId);
      if (params.signal.aborted) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: true,
        };
      }
      if (!submitRes.ok) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: false,
          failedSlotLabel: slot.label,
          error: submitRes.error ?? "自动发送失败",
        };
      }

      // 4. Wait for newly generated image
      params.onProgress?.({
        index: i + 1,
        total,
        slot,
        step: "wait",
        message: `${stepPrefix}：等待 Gemini 出图（${slot.label}）...`,
      });
      const onAbortWait = () => {
        void deps.abortWait(params.tabId);
      };
      if (params.signal.aborted) {
        onAbortWait();
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: true,
        };
      }
      params.signal.addEventListener("abort", onAbortWait, { once: true });
      let waitRes: WaitForGeminiImageResponse;
      try {
        waitRes = await deps.waitForImage(params.tabId, {
          baselineKeys,
          timeoutMs: waitTimeoutMs,
        });
      } finally {
        params.signal.removeEventListener("abort", onAbortWait);
      }

      if (params.signal.aborted || waitRes.aborted) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: true,
        };
      }

      if (!waitRes.ok || waitRes.images.length === 0) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: false,
          failedSlotLabel: slot.label,
          error: waitRes.error ?? "未检测到 Gemini 生成的新图片",
        };
      }

      // 5. Fetch & backfill to Storyloom
      const generated = waitRes.images[waitRes.images.length - 1]!;
      params.onProgress?.({
        index: i + 1,
        total,
        slot,
        step: "upload",
        message: `${stepPrefix}：正在回填到 Storyloom（${slot.label}）...`,
      });
      const fetched = await deps.fetchImage(generated, params.tabId);
      if (params.signal.aborted) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: true,
        };
      }
      const uploadedUrl = await deps.uploadSlotImage({
        apiUrl: params.apiUrl,
        episodeId: params.episodeId,
        slot,
        image: generated,
        fetched,
      });
      if (
        typeof uploadedUrl === "string" &&
        uploadedUrl &&
        slot.slotKind === "character" &&
        slot.characterImageKind === "real" &&
        !freshRealPhotoUrl
      ) {
        freshRealPhotoUrl = uploadedUrl;
      } else if (
        typeof uploadedUrl === "string" &&
        uploadedUrl &&
        ((slot.frameRole ?? "first") === "first" || slot.frameRole === "last")
      ) {
        uploadedFirstUrlByGroup.set(slot.shotGroupKey, {
          url: uploadedUrl,
          label: slot.label,
        });
      }

      await deps.clearBaseline(params.episodeId);
      completedKeys.push(slot.key);
      await params.onSlotCompleted?.(slot.key);

      params.onProgress?.({
        index: i + 1,
        total,
        slot,
        step: "done",
        message: `${stepPrefix}：${slot.label} 已完成`,
      });

      if (i + 1 < total) {
        await deps.sleep(betweenTurnsDelayMs, params.signal);
      }
    } catch (err) {
      if (params.signal.aborted) {
        return {
          completedCount: completedKeys.length,
          totalCount: total,
          completedKeys,
          aborted: true,
        };
      }
      return {
        completedCount: completedKeys.length,
        totalCount: total,
        completedKeys,
        aborted: false,
        failedSlotLabel: slot.label,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return {
    completedCount: completedKeys.length,
    totalCount: total,
    completedKeys,
    aborted: false,
  };
}
