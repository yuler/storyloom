import { extractGeminiModelImages } from "./extractor.ts";
import {
  findGeminiSendButton,
  hasVisibleGeminiStopButton,
  GEMINI_EXPLICIT_GENERATED_IMAGE_SELECTOR,
  GEMINI_PER_TURN_RESPONSE_SELECTOR,
  GEMINI_SEND_BUTTON_SELECTORS,
  GEMINI_ATTACHMENT_CONTAINER_SELECTOR as ATTACHMENT_CONTAINER_SELECTOR,
  GEMINI_ATTACHMENT_IMAGE_SELECTOR as ATTACHMENT_IMAGE_SELECTOR,
  GEMINI_DROP_TARGET_SELECTORS as DROP_TARGET_SELECTORS,
  GEMINI_EDITOR_SELECTORS as EDITOR_SELECTORS,
} from "./geminiSelectors.ts";
import type {
  ExtractedImage,
  InjectComposerFile,
  InjectComposerResponse,
  SubmitComposerResponse,
  WaitForGeminiImageResponse,
} from "./types.ts";
import { canonicalImageKey } from "./url.ts";

const DEFAULT_PASTE_VERIFY_TIMEOUT_MS = 450;
const DEFAULT_WAIT_IMAGE_TIMEOUT_MS = 90_000;
const DEFAULT_WAIT_IMAGE_SETTLE_MS = 1_500;
const DEFAULT_WAIT_IMAGE_POLL_MS = 1_000;

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildFiles(rawFiles: readonly InjectComposerFile[]): File[] {
  return rawFiles.map((item) => {
    const bytes = base64ToUint8Array(item.base64);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new File([copy], item.name, {
      type: item.mimeType || "image/png",
      lastModified: Date.now(),
    });
  });
}

function findGeminiEditor(doc: Document): HTMLElement | null {
  for (const selector of EDITOR_SELECTORS) {
    const el = doc.querySelector<HTMLElement>(selector);
    if (el && el.offsetParent !== null) {
      return el;
    }
  }
  for (const selector of EDITOR_SELECTORS) {
    const el = doc.querySelector<HTMLElement>(selector);
    if (el) return el;
  }
  return null;
}

function setEditorPromptText(doc: Document, editor: HTMLElement, prompt: string): boolean {
  try {
    editor.focus();
    if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
      editor.value = prompt;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      editor.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    const selection = doc.getSelection?.();
    if (selection) {
      const range = doc.createRange();
      range.selectNodeContents(editor);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    let inserted = false;
    try {
      inserted = doc.execCommand("insertText", false, prompt);
    } catch {
      inserted = false;
    }

    const currentText = (editor.textContent ?? "").trim();
    if (!inserted || (prompt.trim() && !currentText.includes(prompt.trim().slice(0, 20)))) {
      editor.textContent = "";
      const lines = prompt.split("\n");
      for (const line of lines) {
        const p = doc.createElement("p");
        if (line) {
          p.textContent = line;
        } else {
          p.appendChild(doc.createElement("br"));
        }
        editor.appendChild(p);
      }
      editor.classList.remove("ql-blank");
      editor.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: prompt,
        }),
      );
    }

    return true;
  } catch {
    return false;
  }
}

function findComposerRoot(doc: Document, editor: HTMLElement): ParentNode {
  for (const selector of DROP_TARGET_SELECTORS) {
    try {
      const closest = editor.closest(selector);
      if (closest) return closest;
    } catch {
      // Ignore unsupported CSS selector syntax (e.g. :has in older engines)
    }
  }
  for (const selector of DROP_TARGET_SELECTORS) {
    try {
      const el = doc.querySelector(selector);
      if (el) return el;
    } catch {
      // Ignore unsupported CSS selector syntax
    }
  }
  return editor.closest("form") ?? doc;
}

export function countComposerAttachments(doc: Document, editor: HTMLElement): number {
  const root = findComposerRoot(doc, editor);
  const previewEls = root.querySelectorAll(ATTACHMENT_CONTAINER_SELECTOR);
  if (previewEls.length > 0) return previewEls.length;
  const previewImgs = Array.from(root.querySelectorAll(ATTACHMENT_IMAGE_SELECTOR)).filter(
    (img) => !editor.contains(img),
  );
  return previewImgs.length;
}

function waitForAttachmentIncrease(
  doc: Document,
  editor: HTMLElement,
  beforeCount: number,
  timeoutMs: number,
): Promise<boolean> {
  if (countComposerAttachments(doc, editor) > beforeCount) {
    return Promise.resolve(true);
  }
  if (timeoutMs <= 0) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    let observer: MutationObserver | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      observer?.disconnect();
      if (timer !== null) clearTimeout(timer);
      resolve(ok);
    };

    const check = () => {
      if (countComposerAttachments(doc, editor) > beforeCount) {
        finish(true);
      }
    };

    const root = findComposerRoot(doc, editor);
    if (typeof MutationObserver !== "undefined" && root instanceof Node) {
      observer = new MutationObserver(check);
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["src"],
      });
    }

    timer = setTimeout(() => {
      finish(countComposerAttachments(doc, editor) > beforeCount);
    }, timeoutMs);
  });
}

async function attachFilesViaPaste(
  doc: Document,
  editor: HTMLElement,
  files: readonly File[],
  verifyTimeoutMs: number,
): Promise<boolean> {
  if (typeof DataTransfer === "undefined" || typeof ClipboardEvent === "undefined") {
    return false;
  }
  try {
    const beforeCount = countComposerAttachments(doc, editor);
    const dt = new DataTransfer();
    for (const file of files) {
      dt.items.add(file);
    }
    editor.focus();
    const pasteEvent = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    });
    editor.dispatchEvent(pasteEvent);
    return await waitForAttachmentIncrease(doc, editor, beforeCount, verifyTimeoutMs);
  } catch {
    return false;
  }
}

function attachFilesViaFileInput(doc: Document, files: readonly File[]): boolean {
  if (typeof DataTransfer === "undefined") return false;
  try {
    const inputs = Array.from(doc.querySelectorAll<HTMLInputElement>("input[type='file']"));
    const target = inputs.find((input) => {
      const accept = (input.accept ?? "").toLowerCase();
      return !accept || accept.includes("image") || accept.includes("*");
    });
    if (!target) return false;
    const dt = new DataTransfer();
    for (const file of files) {
      dt.items.add(file);
    }
    target.files = dt.files;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

function attachFilesViaDrop(doc: Document, editor: HTMLElement, files: readonly File[]): boolean {
  if (typeof DataTransfer === "undefined" || typeof DragEvent === "undefined") {
    return false;
  }
  try {
    const dt = new DataTransfer();
    for (const file of files) {
      dt.items.add(file);
    }
    let dropTarget: HTMLElement = editor;
    for (const selector of DROP_TARGET_SELECTORS) {
      try {
        const candidate = doc.querySelector<HTMLElement>(selector);
        if (candidate) {
          dropTarget = candidate;
          break;
        }
      } catch {
        // Ignore unsupported CSS selector syntax
      }
    }
    dropTarget.dispatchEvent(
      new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    dropTarget.dispatchEvent(
      new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    dropTarget.dispatchEvent(
      new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Injects prompt text and optional reference image files into Gemini's composer
 * without clicking send, so the user can review/tweak before submitting.
 */
export async function injectIntoGeminiComposer(
  doc: Document,
  params: {
    prompt: string;
    files: readonly InjectComposerFile[];
    pasteVerifyTimeoutMs?: number;
  },
): Promise<InjectComposerResponse> {
  const editor = findGeminiEditor(doc);
  if (!editor) {
    return {
      ok: false,
      textInjected: false,
      filesAttached: 0,
      error: "未找到 Gemini 输入框，请确认当前页面已加载完成。",
    };
  }

  let filesAttached = 0;
  let fileError: string | undefined;

  if (params.files.length > 0) {
    const fileObjects = buildFiles(params.files);
    const verifyTimeoutMs =
      params.pasteVerifyTimeoutMs ?? DEFAULT_PASTE_VERIFY_TIMEOUT_MS;
    const attached =
      (await attachFilesViaPaste(doc, editor, fileObjects, verifyTimeoutMs)) ||
      attachFilesViaFileInput(doc, fileObjects) ||
      attachFilesViaDrop(doc, editor, fileObjects);
    if (attached) {
      filesAttached = fileObjects.length;
    } else {
      fileError = "参考图自动粘贴失败，请手动粘贴或拖入。";
    }
  }

  const textInjected = setEditorPromptText(doc, editor, params.prompt);
  if (!textInjected) {
    return {
      ok: false,
      textInjected: false,
      filesAttached,
      error: "写入提示词失败，已降级复制到剪贴板。",
    };
  }

  return {
    ok: true,
    textInjected: true,
    filesAttached,
    ...(fileError ? { error: fileError } : {}),
  };
}

const DEFAULT_SEND_READY_TIMEOUT_MS = 20_000;
const SEND_READY_POLL_MS = 250;

function hasGeminiSendButton(doc: Document): boolean {
  return GEMINI_SEND_BUTTON_SELECTORS.some(
    (selector) => doc.querySelectorAll(selector).length > 0,
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ResponseTurnSnapshot {
  modelResponses: Element[];
  modelResponseSet: Set<Element>;
  generatedImageNodes: Element[];
  generatedImageNodeSet: Set<Element>;
}

/**
 * Snapshots existing per-turn model-response elements (both legacy `<model-response>`
 * and React/StyleX `[data-test-id='model-response']`) and generated-image nodes
 * before submitting a prompt. Deliberately avoids outer wrappers like `response-container`
 * that may enclose multiple turns.
 */
export function captureResponseTurnSnapshot(doc: Document): ResponseTurnSnapshot {
  const modelResponses = Array.from(
    doc.querySelectorAll(GEMINI_PER_TURN_RESPONSE_SELECTOR),
  );
  const generatedImageNodes = Array.from(
    doc.querySelectorAll(GEMINI_EXPLICIT_GENERATED_IMAGE_SELECTOR),
  );
  return {
    modelResponses,
    modelResponseSet: new Set(modelResponses),
    generatedImageNodes,
    generatedImageNodeSet: new Set(generatedImageNodes),
  };
}

function getLastConnectedElement(elements: readonly Element[]): Element | null {
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    const el = elements[i];
    if (el && el.isConnected !== false) {
      return el;
    }
  }
  return null;
}

function isStrictlyAfterElement(anchor: Element, target: Element): boolean {
  if (typeof anchor.compareDocumentPosition !== "function") return true;
  const pos = anchor.compareDocumentPosition(target);
  const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING
  const CONTAINED_BY = 16; // Node.DOCUMENT_POSITION_CONTAINED_BY
  return (pos & FOLLOWING) !== 0 && (pos & CONTAINED_BY) === 0;
}

function isTurnPendingSettlement(el: Element): boolean {
  const status = el.getAttribute?.("data-turn-status");
  return Boolean(status && status.toLowerCase() !== "settled");
}

function isNewResponseImageElement(
  imgLike: unknown,
  snapshot: ResponseTurnSnapshot,
): boolean {
  if (!imgLike || typeof imgLike !== "object") return false;
  const img = imgLike as Element;
  const modelResponse =
    typeof img.closest === "function"
      ? img.closest(GEMINI_PER_TURN_RESPONSE_SELECTOR)
      : null;

  if (modelResponse) {
    if (snapshot.modelResponseSet.has(modelResponse)) return false;
    let parent = modelResponse.parentElement;
    while (parent) {
      if (snapshot.modelResponseSet.has(parent)) return false;
      parent = parent.parentElement;
    }
    const lastBaselineTurn = getLastConnectedElement(snapshot.modelResponses);
    if (lastBaselineTurn && !isStrictlyAfterElement(lastBaselineTurn, modelResponse)) {
      return false;
    }
    if (isTurnPendingSettlement(modelResponse)) {
      return false;
    }
    return true;
  }

  // Fallback when Gemini renders a generated-image component outside a per-turn model-response container
  const genNode =
    typeof img.closest === "function"
      ? img.closest(GEMINI_EXPLICIT_GENERATED_IMAGE_SELECTOR)
      : null;
  if (genNode && snapshot.generatedImageNodeSet.has(genNode)) {
    return false;
  }
  const anchor =
    getLastConnectedElement(snapshot.modelResponses) ??
    getLastConnectedElement(snapshot.generatedImageNodes);
  if (anchor && !isStrictlyAfterElement(anchor, genNode ?? img)) {
    return false;
  }
  return true;
}

function hasAnyNewModelResponseTurn(
  doc: Document,
  snapshot: ResponseTurnSnapshot,
): boolean {
  const lastBaseline = getLastConnectedElement(snapshot.modelResponses);
  for (const el of doc.querySelectorAll(GEMINI_PER_TURN_RESPONSE_SELECTOR)) {
    if (snapshot.modelResponseSet.has(el)) continue;
    if (!lastBaseline || isStrictlyAfterElement(lastBaseline, el)) {
      return true;
    }
  }
  return false;
}

function hasPendingNewModelResponseTurn(
  doc: Document,
  snapshot: ResponseTurnSnapshot,
): boolean {
  const lastBaseline = getLastConnectedElement(snapshot.modelResponses);
  for (const el of doc.querySelectorAll(GEMINI_PER_TURN_RESPONSE_SELECTOR)) {
    if (snapshot.modelResponseSet.has(el)) continue;
    if (
      (!lastBaseline || isStrictlyAfterElement(lastBaseline, el)) &&
      isTurnPendingSettlement(el)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Clicks Gemini's enabled send button, falling back to dispatching Enter on the editor.
 * Waits for any in-progress generation (Stop button) to finish and for the send button
 * to become enabled (e.g. attachments still uploading), failing if still busy/disabled.
 */
export async function submitGeminiComposer(
  doc: Document,
  options?: {
    readyTimeoutMs?: number;
    pollMs?: number;
    onBeforeSubmit?: () => void;
  },
): Promise<SubmitComposerResponse> {
  const readyTimeoutMs = options?.readyTimeoutMs ?? DEFAULT_SEND_READY_TIMEOUT_MS;
  const pollMs = options?.pollMs ?? SEND_READY_POLL_MS;
  const deadline = Date.now() + readyTimeoutMs;

  while (hasVisibleGeminiStopButton(doc) && Date.now() < deadline) {
    await delay(pollMs);
  }
  if (hasVisibleGeminiStopButton(doc)) {
    return {
      ok: false,
      error: "Gemini 仍在生成上一轮回复，超过等待时间未空闲，已停止自动发送。",
    };
  }

  let sendBtn = findGeminiSendButton<HTMLElement>(doc);
  while (!sendBtn && hasGeminiSendButton(doc) && Date.now() < deadline) {
    await delay(pollMs);
    sendBtn = findGeminiSendButton<HTMLElement>(doc);
  }
  if (sendBtn && typeof sendBtn.click === "function") {
    options?.onBeforeSubmit?.();
    sendBtn.click();
    return { ok: true, method: "button" };
  }
  if (!sendBtn && hasGeminiSendButton(doc)) {
    return {
      ok: false,
      error: "Gemini 发送按钮一直不可用（参考图可能仍在上传），未自动发送。",
    };
  }

  const editor = findGeminiEditor(doc);
  if (editor) {
    options?.onBeforeSubmit?.();
    editor.focus();
    const keyInit: KeyboardEventInit = {
      key: "Enter",
      code: "Enter",
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    };
    editor.dispatchEvent(new KeyboardEvent("keydown", keyInit));
    editor.dispatchEvent(new KeyboardEvent("keyup", keyInit));
    return { ok: true, method: "enter" };
  }

  return {
    ok: false,
    error: "未找到 Gemini 发送按钮或输入框，无法自动发送。",
  };
}

function findNewModelImages(
  doc: Document,
  pageUrl: string,
  baselineSet: ReadonlySet<string>,
  turnSnapshot: ResponseTurnSnapshot,
): ExtractedImage[] {
  const scan = extractGeminiModelImages(doc, pageUrl, {
    requireModelContainer: true,
    acceptImageElement: (img) => isNewResponseImageElement(img, turnSnapshot),
  });
  return scan.images.filter((img) => {
    const key = canonicalImageKey(img.originalUrl);
    return Boolean(key) && !baselineSet.has(key);
  });
}

function diagnoseWaitTimeout(
  doc: Document,
  pageUrl: string,
  baselineSet: ReadonlySet<string>,
  turnSnapshot: ResponseTurnSnapshot,
  timeoutMs: number,
): string {
  const sec = Math.round(timeoutMs / 1000);
  if (hasVisibleGeminiStopButton(doc)) {
    return `等待 Gemini 出图超时（${sec}s）：仍检测到停止按钮（似乎仍在生成）。`;
  }
  if (hasPendingNewModelResponseTurn(doc, turnSnapshot)) {
    return `等待 Gemini 出图超时（${sec}s）：新回复仍在生成中（data-turn-status 尚未 settled）。`;
  }
  const anyNewKeys = extractGeminiModelImages(doc, pageUrl, {
    requireModelContainer: true,
  }).images.filter((img) => {
    const key = canonicalImageKey(img.originalUrl);
    return Boolean(key) && !baselineSet.has(key);
  });
  if (anyNewKeys.length > 0) {
    return `等待 Gemini 出图超时（${sec}s）：检测到非新轮次图片（已忽略旧轮次/前序位置图片）。`;
  }
  if (hasAnyNewModelResponseTurn(doc, turnSnapshot)) {
    return `等待 Gemini 出图超时（${sec}s）：已检测到新回复，但其中尚未出现图片。`;
  }
  return `等待 Gemini 出图超时（${sec}s）：未检测到新的 Gemini 回复。`;
}

/**
 * Watches the Gemini DOM via MutationObserver + periodic polling until a new
 * model-generated image appears inside a NEW response turn created after submit
 * and Gemini finishes generating (Stop button gone), then waits briefly for
 * the full-resolution URL to settle before returning.
 */
export function waitForNewGeminiImage(
  doc: Document,
  pageUrl: string,
  baselineKeys: readonly string[],
  options?: {
    timeoutMs?: number;
    settleMs?: number;
    pollMs?: number;
    signal?: AbortSignal;
    baselineTurnSnapshot?: ResponseTurnSnapshot;
  },
): Promise<WaitForGeminiImageResponse> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_WAIT_IMAGE_TIMEOUT_MS;
  const settleMs = options?.settleMs ?? DEFAULT_WAIT_IMAGE_SETTLE_MS;
  const pollMs = options?.pollMs ?? DEFAULT_WAIT_IMAGE_POLL_MS;
  const signal = options?.signal;
  const baselineSet = new Set(baselineKeys.filter(Boolean));
  const turnSnapshot =
    options?.baselineTurnSnapshot ?? captureResponseTurnSnapshot(doc);

  if (signal?.aborted) {
    return Promise.resolve({
      ok: false,
      images: [],
      aborted: true,
      error: "已手动停止等待出图。",
    });
  }

  return new Promise<WaitForGeminiImageResponse>((resolve) => {
    let finished = false;
    let observer: MutationObserver | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      observer?.disconnect();
      observer = null;
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (settleTimer !== null) {
        clearTimeout(settleTimer);
        settleTimer = null;
      }
      signal?.removeEventListener("abort", onAbort);
    };

    const finish = (response: WaitForGeminiImageResponse) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(response);
    };

    const onAbort = () => {
      finish({
        ok: false,
        images: [],
        aborted: true,
        error: "已手动停止等待出图。",
      });
    };

    const check = () => {
      if (finished) return;
      if (hasVisibleGeminiStopButton(doc)) {
        if (settleTimer !== null) {
          clearTimeout(settleTimer);
          settleTimer = null;
        }
        return;
      }

      const found = findNewModelImages(doc, pageUrl, baselineSet, turnSnapshot);
      if (found.length === 0) return;

      if (settleMs <= 0) {
        finish({ ok: true, images: found });
        return;
      }

      if (settleTimer === null) {
        settleTimer = setTimeout(() => {
          settleTimer = null;
          if (finished) return;
          if (hasVisibleGeminiStopButton(doc)) return;
          const settledImages = findNewModelImages(
            doc,
            pageUrl,
            baselineSet,
            turnSnapshot,
          );
          if (settledImages.length > 0) {
            finish({ ok: true, images: settledImages });
          } else {
            finish({ ok: true, images: found });
          }
        }, settleMs);
      }
    };

    signal?.addEventListener("abort", onAbort, { once: true });

    const root = doc.body ?? doc.documentElement;
    if (typeof MutationObserver !== "undefined" && root instanceof Node) {
      observer = new MutationObserver(check);
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["src", "srcset", "aria-label", "disabled", "data-turn-status"],
      });
    }

    pollTimer = setInterval(check, pollMs);
    timeoutTimer = setTimeout(() => {
      const lastChance = hasVisibleGeminiStopButton(doc)
        ? []
        : findNewModelImages(doc, pageUrl, baselineSet, turnSnapshot);
      if (lastChance.length > 0) {
        finish({ ok: true, images: lastChance });
      } else {
        finish({
          ok: false,
          images: [],
          timedOut: true,
          error: diagnoseWaitTimeout(
            doc,
            pageUrl,
            baselineSet,
            turnSnapshot,
            timeoutMs,
          ),
        });
      }
    }, timeoutMs);

    // Run an immediate check in case the image already appeared before observing.
    check();
  });
}
