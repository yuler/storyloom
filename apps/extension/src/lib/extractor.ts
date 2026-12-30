import {
  GEMINI_CHAT_TITLE_SELECTORS as CHAT_TITLE_SELECTORS,
  GEMINI_EXCLUDED_ANCESTOR_SELECTORS as EXCLUDED_ANCESTOR_SELECTORS,
  GEMINI_EXPLICIT_GENERATED_IMAGE_SELECTOR as EXPLICIT_GENERATED_IMAGE_SELECTOR,
  GEMINI_MODEL_RESPONSE_SELECTORS as MODEL_RESPONSE_SELECTORS,
  GEMINI_PER_TURN_RESPONSE_SELECTOR as PER_TURN_RESPONSE_SELECTOR,
  GEMINI_TURN_CONTAINER_SELECTORS as TURN_CONTAINER_SELECTORS,
} from "./geminiSelectors.ts";
import type { ExtractedImage, ScanResult } from "./types.ts";
import {
  canonicalImageKey,
  extractChatIdFromUrl,
  isGoogleAvatarUrl,
  upgradeToFullResUrl,
} from "./url.ts";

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

export const EXTRACTOR_VERSION = 3;

export interface ExtractGeminiImagesOptions {
  /** When true, ignore images outside model-response containers even on empty chats. */
  requireModelContainer?: boolean;
  /** Optional predicate to filter candidate image elements (e.g. only images from newly created turns). */
  acceptImageElement?: (img: ImageElementLike) => boolean;
}

/**
 * Scans the Gemini chat DOM and returns model-generated images in top-to-bottom DOM order.
 */
export function extractGeminiModelImages(
  doc: DocumentLike,
  pageUrl: string,
  options?: ExtractGeminiImagesOptions,
): ScanResult {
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

    if (
      (options?.requireModelContainer || modelContainersPresent) &&
      !img.closest(MODEL_RESPONSE_SELECTORS)
    ) {
      continue;
    }

    if (options?.acceptImageElement && !options.acceptImageElement(img)) {
      continue;
    }

    const turnEl =
      img.closest(PER_TURN_RESPONSE_SELECTOR) ??
      img.closest(TURN_CONTAINER_SELECTORS);

    const src = getEffectiveSrc(img);
    if (isLikelyUiIconOrAvatar(img, src)) {
      continue;
    }

    const key = canonicalImageKey(src);
    if (!key || seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);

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
