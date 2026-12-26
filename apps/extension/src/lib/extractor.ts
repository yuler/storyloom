import type { ExtractedImage, ScanResult } from "./types.ts";
import {
  canonicalImageKey,
  extractChatIdFromUrl,
  isGoogleAvatarUrl,
  upgradeToFullResUrl,
} from "./url.ts";

const EXCLUDED_ANCESTOR_SELECTORS = [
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

const TURN_CONTAINER_SELECTORS = [
  "model-response",
  "response-container",
  "[data-response-id]",
].join(", ");

const MODEL_RESPONSE_SELECTORS = [
  TURN_CONTAINER_SELECTORS,
  "generated-image",
  "ucs-generated-image",
  "single-image",
].join(", ");

const EXPLICIT_GENERATED_IMAGE_SELECTOR = [
  "generated-image",
  "ucs-generated-image",
  "single-image",
  ".generated-image",
].join(", ");

const CHAT_TITLE_SELECTORS = [
  ".conversation-title",
  "[data-test-id='conversation-title']",
  "conversation-actions-menu .title",
  "bard-sidenav .selected .conversation-title",
  "a.conversation.selected",
];

const MIN_CONTENT_IMAGE_PX = 128;

export interface ImageElementLike {
  src: string;
  currentSrc?: string;
  alt?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  width?: number;
  height?: number;
  closest(selector: string): unknown;
}

export interface DocumentLike {
  title: string;
  querySelector(selector: string): { textContent: string | null } | null;
  querySelectorAll(selector: string): Iterable<ImageElementLike>;
}

function getEffectiveSrc(img: ImageElementLike): string {
  const candidate = (img.currentSrc || img.src || "").trim();
  return candidate;
}

function isLikelyUiIconOrAvatar(img: ImageElementLike, src: string): boolean {
  if (!src || src.startsWith("data:image/svg+xml")) {
    return true;
  }

  if (isGoogleAvatarUrl(src)) {
    return true;
  }

  // If explicitly inside a Gemini generated-image component, trust it unconditionally.
  // Gemini puts the full generation prompt in `alt`, which may legitimately contain words like "avatar".
  if (img.closest(EXPLICIT_GENERATED_IMAGE_SELECTOR)) {
    return false;
  }

  const alt = (img.alt ?? "").trim().toLowerCase();
  if (
    alt.includes("profile photo") ||
    alt.includes("avatar") ||
    alt === "google" ||
    alt === "gemini"
  ) {
    return true;
  }

  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (w > 0 && h > 0 && w < MIN_CONTENT_IMAGE_PX && h < MIN_CONTENT_IMAGE_PX) {
    return true;
  }

  return false;
}

/**
 * Extracts the current Gemini chat title from DOM, falling back to `document.title`.
 */
export function extractChatTitle(doc: DocumentLike): string {
  for (const selector of CHAT_TITLE_SELECTORS) {
    const el = doc.querySelector(selector);
    const text = el?.textContent?.trim();
    if (text) {
      return text;
    }
  }
  return (doc.title ?? "").trim();
}

export const EXTRACTOR_VERSION = 2;

/**
 * Scans the Gemini chat DOM and returns model-generated images in top-to-bottom DOM order.
 */
export function extractGeminiModelImages(doc: DocumentLike, pageUrl: string): ScanResult {
  const modelContainersPresent = doc.querySelector(MODEL_RESPONSE_SELECTORS) !== null;
  const allImages = Array.from(doc.querySelectorAll("img"));

  const seenKeys = new Set<string>();
  const turnMap = new Map<unknown, number>();
  let nextTurnIndex = 1;
  const images: ExtractedImage[] = [];

  for (const img of allImages) {
    if (img.closest(EXCLUDED_ANCESTOR_SELECTORS)) {
      continue;
    }

    if (modelContainersPresent && !img.closest(MODEL_RESPONSE_SELECTORS)) {
      continue;
    }

    const src = getEffectiveSrc(img);
    if (isLikelyUiIconOrAvatar(img, src)) {
      continue;
    }

    const key = canonicalImageKey(src);
    if (!key || seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);

    const turnEl = img.closest(TURN_CONTAINER_SELECTORS);
    let turnIndex: number | undefined;
    if (turnEl) {
      let assigned = turnMap.get(turnEl);
      if (assigned === undefined) {
        assigned = nextTurnIndex;
        nextTurnIndex += 1;
        turnMap.set(turnEl, assigned);
      }
      turnIndex = assigned;
    }

    images.push({
      index: images.length + 1,
      originalUrl: src,
      fullResUrl: upgradeToFullResUrl(src),
      alt: (img.alt ?? "").trim(),
      ...(turnIndex !== undefined ? { turnIndex } : {}),
    });
  }

  return {
    extractorVersion: EXTRACTOR_VERSION,
    chatTitle: extractChatTitle(doc),
    chatId: extractChatIdFromUrl(pageUrl),
    pageUrl,
    images,
  };
}
