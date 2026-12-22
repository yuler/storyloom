import { extractGeminiModelImages } from "./lib/extractor.ts";
import type { ExtensionMessage, FetchBlobResponse } from "./lib/types.ts";

const GLOBAL_FLAG = "__STORYLOOM_GEMINI_EXT_LOADED__";

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchBlobAsBase64(url: string): Promise<FetchBlobResponse> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    const buffer = await response.arrayBuffer();
    return {
      ok: true,
      contentType: response.headers.get("content-type") ?? undefined,
      base64: arrayBufferToBase64(buffer),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

const win = window as unknown as Record<string, unknown>;
if (!win[GLOBAL_FLAG]) {
  win[GLOBAL_FLAG] = true;

  chrome.runtime.onMessage.addListener(
    (message: ExtensionMessage, _sender, sendResponse) => {
      if (message?.type === "SCAN_GEMINI_IMAGES") {
        const result = extractGeminiModelImages(document, window.location.href);
        sendResponse(result);
        return false;
      }

      if (message?.type === "FETCH_BLOB_IMAGE") {
        void fetchBlobAsBase64(message.url).then(sendResponse);
        return true;
      }

      return false;
    },
  );
}
