import {
  downloadImagesBatch,
  type DownloadFailure,
  type FetchBinaryResult,
} from "./downloader.ts";
import { EXTRACTOR_VERSION } from "./extractor.ts";
import {
  CANVAS_ONLY_KEY,
  CHARACTER_FIXED_IMAGE_COUNT,
  CHARACTER_FULL_IMAGE_COUNT,
  CHARACTER_REAL_IMAGE_COUNT,
} from "./mapping.ts";
import { normalizeArchiveFilename } from "./naming.ts";
import { StoryloomClient, uploadImagesBatch, type UploadPlanItem } from "./storyloom.ts";
import type {
  CharacterImageKind,
  EpisodeShotOption,
  ExtractedImage,
  InjectComposerFile,
  InjectComposerResponse,
  PopupPreferences,
  ScanResult,
  SubmitComposerResponse,
  WaitForGeminiImageResponse,
} from "./types.ts";
import { createZipBlob } from "./zip.ts";

export async function scanGeminiTab(tabId: number): Promise<ScanResult> {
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

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function fetchAssetAsComposerFile(params: {
  url: string;
  filenamePrefix: string;
}): Promise<InjectComposerFile> {
  const res = await fetch(params.url);
  if (!res.ok) {
    throw new Error(`拉取参考图失败（HTTP ${res.status}）`);
  }
  const mimeType = res.headers.get("content-type")?.split(";")[0]?.trim() || "image/png";
  const ext =
    mimeType.includes("webp")
      ? "webp"
      : mimeType.includes("jpeg") || mimeType.includes("jpg")
        ? "jpg"
        : "png";
  const bytes = new Uint8Array(await res.arrayBuffer());
  return {
    name: `${params.filenamePrefix}.${ext}`,
    mimeType,
    base64: uint8ArrayToBase64(bytes),
  };
}

export async function injectGeminiTab(
  tabId: number,
  payload: { prompt: string; files: InjectComposerFile[] },
): Promise<InjectComposerResponse> {
  const message = {
    type: "INJECT_GEMINI_COMPOSER" as const,
    prompt: payload.prompt,
    files: payload.files,
  };
  try {
    const result = (await chrome.tabs.sendMessage(tabId, message)) as
      | InjectComposerResponse
      | undefined;
    if (result && typeof result.ok === "boolean") {
      return result;
    }
  } catch {
    // Content script not injected yet or stale listener.
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });
  return (await chrome.tabs.sendMessage(tabId, message)) as InjectComposerResponse;
}

export async function submitGeminiTab(tabId: number): Promise<SubmitComposerResponse> {
  const message = { type: "SUBMIT_GEMINI_COMPOSER" as const };
  try {
    const result = (await chrome.tabs.sendMessage(tabId, message)) as
      | SubmitComposerResponse
      | undefined;
    if (result && typeof result.ok === "boolean") {
      return result;
    }
  } catch {
    // Content script not injected yet or stale listener.
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });
  return (await chrome.tabs.sendMessage(tabId, message)) as SubmitComposerResponse;
}

export async function waitForGeminiTabImage(
  tabId: number,
  payload: { baselineKeys: string[]; timeoutMs?: number },
): Promise<WaitForGeminiImageResponse> {
  const message = {
    type: "WAIT_FOR_GEMINI_IMAGE" as const,
    baselineKeys: payload.baselineKeys,
    timeoutMs: payload.timeoutMs,
  };
  try {
    const result = (await chrome.tabs.sendMessage(tabId, message)) as
      | WaitForGeminiImageResponse
      | undefined;
    if (result && typeof result.ok === "boolean") {
      return result;
    }
  } catch {
    // Content script not injected yet or stale listener.
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });
  return (await chrome.tabs.sendMessage(tabId, message)) as WaitForGeminiImageResponse;
}

export async function abortWaitGeminiTabImage(tabId: number): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "ABORT_WAIT_GEMINI_IMAGE" });
  } catch {
    // Tab may already be closed or navigated away.
  }
}

export function buildUploadPlan(params: {
  selected: ExtractedImage[];
  prefs: PopupPreferences;
  episodeShots: readonly EpisodeShotOption[];
  episodeMap: ReadonlyMap<number, string>;
}): UploadPlanItem[] {
  const { selected, prefs, episodeShots, episodeMap } = params;
  if (prefs.targetMode === "character") {
    const withReal = selected.length === CHARACTER_FULL_IMAGE_COUNT;
    const limit = withReal
      ? CHARACTER_FULL_IMAGE_COUNT
      : CHARACTER_FIXED_IMAGE_COUNT;
    const seenKinds = new Set<CharacterImageKind>();
    return selected.slice(0, limit).map((image, idx) => {
      const kind: CharacterImageKind = withReal
        ? idx < CHARACTER_REAL_IMAGE_COUNT
          ? "real"
          : idx === CHARACTER_REAL_IMAGE_COUNT
            ? "avatar"
            : "portrait"
        : idx === 0
          ? "avatar"
          : "portrait";
      const replace = !seenKinds.has(kind);
      seenKinds.add(kind);
      return {
        image,
        target: {
          mode: "character",
          characterId: prefs.characterId,
          kind,
          replace,
        },
      };
    });
  }

  if (prefs.targetMode === "project_assets") {
    const slotByKey = new Map(episodeShots.map((s) => [s.key, s]));
    const items: UploadPlanItem[] = [];
    for (const image of selected) {
      const assigned = episodeMap.get(image.index) ?? CANVAS_ONLY_KEY;
      const slot = assigned !== CANVAS_ONLY_KEY ? slotByKey.get(assigned) : undefined;
      if (!slot?.projectAssetId) continue;
      items.push({
        image,
        target: {
          mode: "project_asset",
          projectAssetId: slot.projectAssetId,
        },
      });
    }
    return items;
  }

  const shotByKey = new Map(episodeShots.map((s) => [s.key, s]));
  return selected.map((image) => {
    const assigned = episodeMap.get(image.index) ?? CANVAS_ONLY_KEY;
    const shot = assigned !== CANVAS_ONLY_KEY ? shotByKey.get(assigned) : undefined;
    return {
      image,
      target: {
        mode: "episode",
        episodeId: prefs.episodeId,
        storyboardShotId: shot?.storyboardShotId,
        shotId: shot?.shotId,
        frameRole: shot?.frameRole,
        framePosition: shot?.framePosition,
      },
    };
  });
}

export async function executeStoryloomUpload(params: {
  plan: UploadPlanItem[];
  totalInChat: number;
  tabId: number;
  apiUrl: string;
  fetchImage: (image: ExtractedImage) => Promise<FetchBinaryResult>;
  onProgress: (completed: number, total: number, failed: number) => void;
}): Promise<{ uploaded: number; failures: DownloadFailure[] }> {
  const client = new StoryloomClient(params.apiUrl);
  const total = params.plan.length;
  return uploadImagesBatch({
    items: params.plan,
    totalInChat: params.totalInChat,
    tabId: params.tabId,
    client,
    fetchImage: params.fetchImage,
    onProgress: ({ completed, failed }) => {
      params.onProgress(completed, total, failed);
    },
  });
}

export async function executeZipExport(params: {
  selected: ExtractedImage[];
  tabId: number;
  rawFilename: string;
  defaultFilename: string;
  fetchImage: (image: ExtractedImage) => Promise<FetchBinaryResult>;
  onProgress: (completed: number, total: number, failed: number) => void;
  onPacking: (count: number) => void;
}): Promise<{
  packed: number;
  filename: string;
  failures: DownloadFailure[];
}> {
  const total = params.selected.length;
  const { entries, failures } = await downloadImagesBatch({
    images: params.selected,
    tabId: params.tabId,
    fetchImage: params.fetchImage,
    onProgress: ({ completed, failed }) => {
      params.onProgress(completed, total, failed);
    },
  });

  if (entries.length === 0) {
    return { packed: 0, filename: "", failures };
  }

  params.onPacking(entries.length);
  const blob = createZipBlob(entries);
  const filename = normalizeArchiveFilename(params.rawFilename, params.defaultFilename);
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

  return { packed: entries.length, filename, failures };
}
