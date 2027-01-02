import { extensionFromMimeOrUrl, formatSequenceFilename } from "./naming.ts";
import type { ExtractedImage, FetchBlobResponse } from "./types.ts";
import type { ZipEntry } from "./zip.ts";

export interface DownloadFailure {
  index: number;
  url: string;
  reason: string;
}

export interface DownloadProgress {
  completed: number;
  succeeded: number;
  failed: number;
  total: number;
}

export interface DownloadBatchResult {
  entries: ZipEntry[];
  failures: DownloadFailure[];
}

export interface FetchBinaryResult {
  bytes: Uint8Array;
  contentType: string | null;
  usedUrl: string;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const ALLOWED_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
]);

const ALLOWED_IMAGE_HOST_RE =
  /^(?:[a-z0-9-]+\.googleusercontent\.com|lh\d*\.google\.com|gemini\.google\.com)$/i;

const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const FETCH_IMAGE_TIMEOUT_MS = 30_000;

export function isAllowedGeminiImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    return ALLOWED_IMAGE_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

async function fetchHttpImage(url: string): Promise<FetchBinaryResult> {
  if (!isAllowedGeminiImageUrl(url)) {
    throw new Error(`Disallowed image host: ${url}`);
  }
  const response = await fetch(url, {
    credentials: "include",
    signal: AbortSignal.timeout(FETCH_IMAGE_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const contentType = response.headers.get("content-type");
  const normalizedMime = (contentType ?? "").toLowerCase().split(";")[0].trim();
  if (!ALLOWED_IMAGE_MIMES.has(normalizedMime)) {
    throw new Error(`Unexpected or unsupported content-type: ${contentType ?? "(missing)"}`);
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new Error("Empty image response");
  }
  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Image exceeds maximum size limit");
  }
  return {
    bytes: new Uint8Array(buffer),
    contentType: normalizedMime,
    usedUrl: url,
  };
}

async function fetchBlobFromTab(tabId: number, url: string): Promise<FetchBinaryResult> {
  const response = (await chrome.tabs.sendMessage(tabId, {
    type: "FETCH_BLOB_IMAGE",
    url,
  })) as FetchBlobResponse | undefined;

  if (!response?.ok || !response.base64) {
    throw new Error(response?.error ?? "Failed to read blob image from page");
  }

  return {
    bytes: base64ToBytes(response.base64),
    contentType: response.contentType ?? null,
    usedUrl: url,
  };
}

export async function fetchSingleImage(
  image: ExtractedImage,
  tabId: number,
  fetcher: (url: string) => Promise<FetchBinaryResult> = fetchHttpImage,
): Promise<FetchBinaryResult> {
  if (image.originalUrl.startsWith("blob:")) {
    return fetchBlobFromTab(tabId, image.originalUrl);
  }

  try {
    return await fetcher(image.fullResUrl);
  } catch (fullResErr) {
    if (image.fullResUrl !== image.originalUrl) {
      return await fetcher(image.originalUrl);
    }
    throw fullResErr;
  }
}

/**
 * Downloads all extracted images with bounded concurrency.
 * Failed images are skipped while preserving original 1-based sequence numbers.
 */
export async function downloadImagesBatch(options: {
  images: ExtractedImage[];
  tabId: number;
  concurrency?: number;
  onProgress?: (progress: DownloadProgress) => void;
  fetchImage?: (image: ExtractedImage) => Promise<FetchBinaryResult>;
}): Promise<DownloadBatchResult> {
  const { images, tabId, concurrency = 4, onProgress } = options;
  const fetchOne = options.fetchImage ?? ((img) => fetchSingleImage(img, tabId));

  const total = images.length;
  const entriesByIndex = new Map<number, ZipEntry>();
  const failures: DownloadFailure[] = [];

  let cursor = 0;
  let completed = 0;
  let succeeded = 0;
  let failed = 0;

  async function worker(): Promise<void> {
    while (cursor < total) {
      const current = images[cursor];
      cursor += 1;
      if (!current) continue;

      try {
        const result = await fetchOne(current);
        const ext = extensionFromMimeOrUrl(result.contentType, result.usedUrl);
        const filename = formatSequenceFilename(current.index, total, ext);
        entriesByIndex.set(current.index, { filename, data: result.bytes });
        succeeded += 1;
      } catch (err) {
        failures.push({
          index: current.index,
          url: current.originalUrl,
          reason: err instanceof Error ? err.message : String(err),
        });
        failed += 1;
      } finally {
        completed += 1;
        onProgress?.({ completed, succeeded, failed, total });
      }
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), Math.max(1, total));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const orderedEntries = Array.from(entriesByIndex.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, entry]) => entry);

  failures.sort((a, b) => a.index - b.index);

  return { entries: orderedEntries, failures };
}
