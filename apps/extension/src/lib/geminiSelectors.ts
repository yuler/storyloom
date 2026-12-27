import type { GeminiSelectorHealth } from "./types.ts";

export const GEMINI_EXCLUDED_ANCESTOR_SELECTORS = [
  "user-query",
  "user-query-content",
  "query-content",
  "[data-user-query]",
  "[class*='user-query']",
  "input-area",
  "input-area-v2",
  "rich-textarea",
  "bard-sidenav",
  "mat-sidenav",
  "nav",
  "header",
  "aside",
  "[role='navigation']",
  "[role='banner']",
].join(", ");

export const GEMINI_TURN_CONTAINER_SELECTORS = [
  "model-response",
  "response-container",
  "[data-response-id]",
].join(", ");

export const GEMINI_MODEL_RESPONSE_SELECTORS = [
  GEMINI_TURN_CONTAINER_SELECTORS,
  "generated-image",
  "ucs-generated-image",
  "single-image",
].join(", ");

export const GEMINI_EXPLICIT_GENERATED_IMAGE_SELECTOR = [
  "generated-image",
  "ucs-generated-image",
  "single-image",
  ".generated-image",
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
] as const;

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

/**
 * Checks whether key Gemini composer selectors match on the active page.
 * Used at sidebar startup to warn early if Gemini's DOM structure changed.
 */
export function checkGeminiSelectorsHealth(
  doc: SelectorQueryDocument,
): GeminiSelectorHealth {
  const editorFound = GEMINI_EDITOR_SELECTORS.some((selector) =>
    Boolean(doc.querySelector(selector)),
  );
  const composerAreaFound = GEMINI_DROP_TARGET_SELECTORS.some((selector) =>
    Boolean(doc.querySelector(selector)),
  );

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
