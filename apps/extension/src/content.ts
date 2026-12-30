import { extractGeminiModelImages } from "./lib/extractor.ts";
import { checkGeminiSelectorsHealth } from "./lib/geminiSelectors.ts";
import {
  captureResponseTurnSnapshot,
  injectIntoGeminiComposer,
  submitGeminiComposer,
  waitForNewGeminiImage,
  type ResponseTurnSnapshot,
} from "./lib/injector.ts";
import type { ExtensionMessage, FetchBlobResponse } from "./lib/types.ts";

const GLOBAL_LISTENER_FLAG = "__STORYLOOM_GEMINI_EXT_LISTENER__";
const GLOBAL_HANDLER_KEY = "__STORYLOOM_GEMINI_EXT_HANDLER__";
const GLOBAL_WAIT_ABORT_KEY = "__STORYLOOM_GEMINI_EXT_WAIT_ABORT__";
const GLOBAL_TURN_BASELINE_KEY = "__STORYLOOM_GEMINI_EXT_TURN_BASELINE__";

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

type MessageHandler = (
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => boolean;

const handleMessage: MessageHandler = (message, _sender, sendResponse) => {
  if (message?.type === "SCAN_GEMINI_IMAGES_V2") {
    const result = {
      ...extractGeminiModelImages(document, window.location.href),
      selectorHealth: checkGeminiSelectorsHealth(document),
    };
    sendResponse(result);
    return false;
  }

  if (message?.type === "FETCH_BLOB_IMAGE") {
    void fetchBlobAsBase64(message.url).then(sendResponse);
    return true;
  }

  if (message?.type === "INJECT_GEMINI_COMPOSER") {
    void injectIntoGeminiComposer(document, {
      prompt: message.prompt,
      files: message.files ?? [],
    }).then(sendResponse);
    return true;
  }

  if (message?.type === "SUBMIT_GEMINI_COMPOSER") {
    void submitGeminiComposer(document, {
      onBeforeSubmit: () => {
        win[GLOBAL_TURN_BASELINE_KEY] = captureResponseTurnSnapshot(document);
      },
    }).then(sendResponse, (err: unknown) => {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    });
    return true;
  }

  if (message?.type === "ABORT_WAIT_GEMINI_IMAGE") {
    const active = win[GLOBAL_WAIT_ABORT_KEY] as AbortController | undefined;
    active?.abort();
    win[GLOBAL_WAIT_ABORT_KEY] = undefined;
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "WAIT_FOR_GEMINI_IMAGE") {
    const prev = win[GLOBAL_WAIT_ABORT_KEY] as AbortController | undefined;
    prev?.abort();
    const controller = new AbortController();
    win[GLOBAL_WAIT_ABORT_KEY] = controller;
    const baselineTurnSnapshot = win[GLOBAL_TURN_BASELINE_KEY] as
      | ResponseTurnSnapshot
      | undefined;
    win[GLOBAL_TURN_BASELINE_KEY] = undefined;
    void waitForNewGeminiImage(
      document,
      window.location.href,
      message.baselineKeys ?? [],
      {
        timeoutMs: message.timeoutMs,
        signal: controller.signal,
        baselineTurnSnapshot,
      },
    )
      .then(sendResponse)
      .finally(() => {
        if (win[GLOBAL_WAIT_ABORT_KEY] === controller) {
          win[GLOBAL_WAIT_ABORT_KEY] = undefined;
        }
      });
    return true;
  }

  return false;
};

const win = window as unknown as Record<string, unknown>;
// Always update the handler so re-injecting content.js hot-replaces stale logic on open tabs.
win[GLOBAL_HANDLER_KEY] = handleMessage;

if (!win[GLOBAL_LISTENER_FLAG]) {
  win[GLOBAL_LISTENER_FLAG] = true;
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const handler = win[GLOBAL_HANDLER_KEY] as MessageHandler | undefined;
    return handler ? handler(message as ExtensionMessage, sender, sendResponse) : false;
  });
}
