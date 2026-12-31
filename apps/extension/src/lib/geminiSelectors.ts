import type { GeminiSelectorHealth } from "./types.ts";

export const GEMINI_EXCLUDED_ANCESTOR_SELECTORS = [
  "user-query",
  "user-query-content",
  "query-content",
  "[data-user-query]",
  "[data-test-id='user-query']",
  "[data-testid='user-query']",
  "[data-test-id='user-message']",
  "[data-testid='user-message']",
  "[class*='user-query']",
  "input-area",
  "input-area-v2",
  "rich-textarea",
  "uploader-file-preview",
  "file-preview",
  "[data-test-id*='file-preview']",
  "[data-test-id*='upload-file']",
  ".file-preview-container",
  "bard-sidenav",
  "mat-sidenav",
  "nav",
  "header",
  "aside",
  "[role='navigation']",
  "[role='banner']",
].join(", ");

export const GEMINI_PER_TURN_RESPONSE_SELECTOR = [
  "model-response",
  "[data-test-id='model-response']",
  "[data-testid='model-response']",
].join(", ");

export const GEMINI_TURN_CONTAINER_SELECTORS = [
  GEMINI_PER_TURN_RESPONSE_SELECTOR,
  "response-container",
  "[data-response-id]",
  "[data-model-response-turn-id]",
].join(", ");

export const GEMINI_EXPLICIT_GENERATED_IMAGE_SELECTOR = [
  "generated-image",
  "ucs-generated-image",
  "single-image",
  ".generated-image",
  "[data-testid='image-media-container']",
  "[data-test-id='image-media-container']",
].join(", ");

export const GEMINI_MODEL_RESPONSE_SELECTORS = [
  GEMINI_TURN_CONTAINER_SELECTORS,
  GEMINI_EXPLICIT_GENERATED_IMAGE_SELECTOR,
].join(", ");

export const GEMINI_CHAT_TITLE_SELECTORS = [
  ".conversation-title",
  "[data-test-id='conversation-title']",
  "conversation-actions-menu .title",
  "bard-sidenav .selected .conversation-title",
  "a.conversation.selected",
] as const;

export const GEMINI_EDITOR_SELECTORS = [
  "rich-textarea div.ql-editor[contenteditable='true']",
  "rich-textarea [contenteditable='true']",
  "div.ql-editor[contenteditable='true']",
  "div[role='textbox'][contenteditable='true']",
  "[contenteditable='true'][aria-label]",
  "textarea",
] as const;

export const GEMINI_DROP_TARGET_SELECTORS = [
  "input-area-v2",
  "input-area",
  ".input-area-container",
  "rich-textarea",
  "[data-test-id='input-area']",
  "[data-testid='input-area']",
  "[data-test-id*='composer']",
  "[data-testid*='composer']",
  "form:has([contenteditable='true'])",
  "form:has(textarea)",
] as const;

export const GEMINI_SEND_BUTTON_SELECTORS = [
  "button[data-test-id='send-button']",
  "button.send-button",
  "button[aria-label*='Send']",
  "button[aria-label*='发送']",
  "button[aria-label*='提交']",
  "button[mattooltip*='Send']",
  "button[mattooltip*='发送']",
] as const;

export const GEMINI_STOP_BUTTON_SELECTORS = [
  "button[data-test-id='stop-button']",
  "button[aria-label*='Stop']",
  "button[aria-label*='停止']",
] as const;

export interface SendButtonElementLike {
  disabled?: boolean;
  offsetParent?: unknown;
  getAttribute?(name: string): string | null;
  matches?(selector: string): boolean;
  closest?(selector: string): unknown;
  click?(): void;
}

export interface SendButtonQueryDocument {
  querySelectorAll(selector: string): Iterable<SendButtonElementLike>;
}

const STOP_BUTTON_COMBINED_SELECTOR = GEMINI_STOP_BUTTON_SELECTORS.join(", ");
const COMPOSER_SCOPE_SELECTOR = GEMINI_DROP_TARGET_SELECTORS.join(", ");

export function isGeminiSendButtonDisabled(btn: SendButtonElementLike): boolean {
  if (btn.disabled) return true;
  const ariaDisabled = btn.getAttribute?.("aria-disabled");
  if (ariaDisabled === "true") return true;
  if (btn.matches?.(STOP_BUTTON_COMBINED_SELECTOR)) return true;
  const ariaLabel = (btn.getAttribute?.("aria-label") ?? "").toLowerCase();
  if (ariaLabel.includes("stop") || ariaLabel.includes("停止")) return true;
  return false;
}

function isButtonVisiblyActive(btn: SendButtonElementLike): boolean {
  if (btn.offsetParent === null) return false;
  if (btn.disabled) return false;
  if (btn.getAttribute?.("aria-disabled") === "true") return false;
  if (
    typeof globalThis.getComputedStyle === "function" &&
    typeof Element !== "undefined" &&
    btn instanceof Element
  ) {
    const style = globalThis.getComputedStyle(btn);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.opacity === "0"
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Returns true while Gemini displays a visible, active Stop button in the composer
 * indicating an in-progress generation.
 */
export function hasVisibleGeminiStopButton(doc: SendButtonQueryDocument): boolean {
  for (const btn of doc.querySelectorAll("button[data-test-id='stop-button']")) {
    if (isButtonVisiblyActive(btn)) {
      return true;
    }
  }

  for (const selector of GEMINI_STOP_BUTTON_SELECTORS) {
    if (selector === "button[data-test-id='stop-button']") continue;
    for (const btn of doc.querySelectorAll(selector)) {
      if (btn.closest?.(COMPOSER_SCOPE_SELECTOR) && isButtonVisiblyActive(btn)) {
        return true;
      }
    }
  }

  for (const selector of GEMINI_SEND_BUTTON_SELECTORS) {
    for (const btn of doc.querySelectorAll(selector)) {
      if (!isButtonVisiblyActive(btn)) continue;
      const ariaLabel = (btn.getAttribute?.("aria-label") ?? "").toLowerCase();
      if (ariaLabel.includes("stop") || ariaLabel.includes("停止")) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Finds an enabled Gemini composer send button, preferring visible buttons.
 */
export function findGeminiSendButton<T extends SendButtonElementLike = HTMLElement>(
  doc: SendButtonQueryDocument,
): T | null {
  let hiddenFallback: T | null = null;
  for (const selector of GEMINI_SEND_BUTTON_SELECTORS) {
    const candidates = Array.from(doc.querySelectorAll(selector)) as T[];
    for (const btn of candidates) {
      if (isGeminiSendButtonDisabled(btn)) continue;
      if (btn.offsetParent !== null) {
        return btn;
      }
      if (!hiddenFallback) {
        hiddenFallback = btn;
      }
    }
  }
  return hiddenFallback;
}

export const GEMINI_ATTACHMENT_CONTAINER_SELECTOR = [
  "uploader-file-preview",
  "file-preview",
  "[data-test-id*='file-preview']",
  "[data-test-id*='upload-file']",
  ".file-preview-container",
].join(", ");

export const GEMINI_ATTACHMENT_IMAGE_SELECTOR =
  "img[src^='blob:'], img[src^='data:image/']";

export interface SelectorQueryDocument {
  querySelector(selector: string): unknown;
}

function safeQuerySelector(
  doc: SelectorQueryDocument,
  selector: string,
): unknown {
  try {
    return doc.querySelector(selector);
  } catch {
    return null;
  }
}

/**
 * Checks whether key Gemini composer selectors match on the active page.
 * Used at sidebar startup to warn early if Gemini's DOM structure changed.
 */
export function checkGeminiSelectorsHealth(
  doc: SelectorQueryDocument,
): GeminiSelectorHealth {
  let matchedEditor: unknown = null;
  for (const selector of GEMINI_EDITOR_SELECTORS) {
    const found = safeQuerySelector(doc, selector);
    if (found) {
      matchedEditor = found;
      break;
    }
  }
  const editorFound = Boolean(matchedEditor);

  const hasDropContainer = GEMINI_DROP_TARGET_SELECTORS.some((selector) =>
    Boolean(safeQuerySelector(doc, selector)),
  );
  const editorInForm = Boolean(
    matchedEditor &&
      typeof matchedEditor === "object" &&
      "closest" in matchedEditor &&
      typeof (matchedEditor as { closest?: (s: string) => unknown }).closest ===
        "function" &&
      (matchedEditor as { closest: (s: string) => unknown }).closest("form"),
  );
  const hasFileInputOrSendButton =
    Boolean(safeQuerySelector(doc, "input[type='file']")) ||
    GEMINI_SEND_BUTTON_SELECTORS.some((selector) =>
      Boolean(safeQuerySelector(doc, selector)),
    );
  const composerAreaFound =
    hasDropContainer || editorInForm || (editorFound && hasFileInputOrSendButton);

  const warnings: string[] = [];
  if (!editorFound) {
    warnings.push(
      "未检测到 Gemini 输入框，自动投喂可能失效（页面未加载完或 Gemini 前端结构已变更，请刷新后重试）。",
    );
  } else if (!composerAreaFound) {
    warnings.push(
      "未检测到 Gemini 输入区容器，图片自动粘贴/拖入兜底可能受影响。",
    );
  }

  return {
    ok: warnings.length === 0,
    editorFound,
    composerAreaFound,
    warnings,
  };
}
