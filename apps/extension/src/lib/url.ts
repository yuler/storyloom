const GOOGLE_IMAGE_HOST_RE = /(?:^|\.)googleusercontent\.com$|^lh\d*\.google\.com$/i;
const AVATAR_PATH_RE = /^\/a(?:-|\/|$)/i;
const TRAILING_SIZE_PARAM_RE = /=[^/?#]+$/;

/**
 * Checks whether a URL points to a Google account profile avatar.
 */
export function isGoogleAvatarUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return GOOGLE_IMAGE_HOST_RE.test(parsed.hostname) && AVATAR_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * Upgrades Google-hosted image URLs (googleusercontent / lh*.google.com)
 * to full resolution (`=s0`) while preserving any query string.
 */
export function upgradeToFullResUrl(rawUrl: string): string {
  if (!rawUrl || rawUrl.startsWith("blob:") || rawUrl.startsWith("data:")) {
    return rawUrl;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }

  if (!GOOGLE_IMAGE_HOST_RE.test(parsed.hostname)) {
    return rawUrl;
  }

  if (TRAILING_SIZE_PARAM_RE.test(parsed.pathname)) {
    parsed.pathname = parsed.pathname.replace(TRAILING_SIZE_PARAM_RE, "=s0");
    return parsed.toString();
  }

  if (/^\/(?:gg|gg-dl|rd-gg|rd-gg-dl)\//i.test(parsed.pathname)) {
    parsed.pathname = `${parsed.pathname}=s0`;
    return parsed.toString();
  }

  return rawUrl;
}

/**
 * Produces a stable key for deduplicating the same image rendered at multiple sizes
 * (e.g. thumbnail in chat + preview overlay).
 */
export function canonicalImageKey(rawUrl: string): string {
  if (!rawUrl || rawUrl.startsWith("blob:") || rawUrl.startsWith("data:")) {
    return rawUrl;
  }

  try {
    const parsed = new URL(rawUrl);
    if (GOOGLE_IMAGE_HOST_RE.test(parsed.hostname)) {
      const normalizedPath = parsed.pathname.replace(TRAILING_SIZE_PARAM_RE, "");
      return `${parsed.origin}${normalizedPath}`;
    }
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl;
  }
}

/**
 * Extracts the Gemini chat ID from URLs such as:
 * - https://gemini.google.com/app/c3cf5361a61093fd
 * - https://gemini.google.com/u/1/app/c3cf5361a61093fd?pli=1
 * - https://gemini.google.com/u/1/gem/<gemId>/<chatId>
 */
export function extractChatIdFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const appIdx = segments.indexOf("app");
    if (appIdx !== -1 && segments[appIdx + 1]) {
      return segments[appIdx + 1];
    }
    const gemIdx = segments.indexOf("gem");
    if (gemIdx !== -1 && segments[gemIdx + 2]) {
      return segments[gemIdx + 2];
    }
    return "";
  } catch {
    return "";
  }
}
