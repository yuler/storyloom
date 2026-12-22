const UNSAFE_FILENAME_RE = /[<>:"/\\|?*\x00-\x1f]+/g;
const GENERIC_TITLES = new Set([
  "",
  "gemini",
  "google gemini",
  "new chat",
  "untitled",
  "新对话",
]);

const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/bmp": "bmp",
};

/**
 * Formats a Date as local YYYYMMDD.
 */
export function formatDatePrefix(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

/**
 * Cleans a Gemini chat title into a filesystem-safe slug (preserving Unicode letters/CJK).
 */
export function slugifyTitle(rawTitle: string, maxLength = 48): string {
  const stripped = rawTitle
    .replace(/\s*[-–—|]\s*(Google\s+)?Gemini\s*$/i, "")
    .replace(/^(Google\s+)?Gemini\s*[-–—|]\s*/i, "")
    .trim();

  if (GENERIC_TITLES.has(stripped.toLowerCase())) {
    return "";
  }

  const cleaned = stripped
    .replace(UNSAFE_FILENAME_RE, " ")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");

  return cleaned.slice(0, maxLength).replace(/-+$/g, "");
}

/**
 * Builds the default ZIP archive filename: `yyyymmdd-<slug>-images.zip`.
 */
export function buildArchiveFilename(options: {
  date?: Date;
  chatTitle?: string;
  chatId?: string;
}): string {
  const datePrefix = formatDatePrefix(options.date);
  const titleSlug = slugifyTitle(options.chatTitle ?? "");
  const fallbackId = slugifyTitle(options.chatId ?? "", 32);
  const slug = titleSlug || fallbackId || "chat";
  return `${datePrefix}-${slug}-images.zip`;
}

/**
 * Normalizes a user-edited archive name so it is filesystem-safe and ends with `.zip`.
 */
export function normalizeArchiveFilename(input: string, fallback: string): string {
  const trimmed = input
    .trim()
    .replace(UNSAFE_FILENAME_RE, "-")
    .replace(/\s+/g, "-")
    .replace(/^[.-]+/, "");

  if (!trimmed) {
    return fallback.endsWith(".zip") ? fallback : `${fallback}.zip`;
  }

  return trimmed.toLowerCase().endsWith(".zip") ? trimmed : `${trimmed}.zip`;
}

/**
 * Formats a 1-based sequence filename inside the ZIP: `01.png`, `02.png`, or `001.png` when total >= 100.
 */
export function formatSequenceFilename(
  index1Based: number,
  totalCount: number,
  extension: string,
): string {
  const width = totalCount >= 100 ? Math.max(3, String(totalCount).length) : 2;
  const padded = String(index1Based).padStart(width, "0");
  const cleanExt = extension.replace(/^\./, "").toLowerCase() || "png";
  return `${padded}.${cleanExt}`;
}

/**
 * Determines file extension from HTTP Content-Type header, falling back to URL path or `png`.
 */
export function extensionFromMimeOrUrl(contentType?: string | null, url?: string): string {
  if (contentType) {
    const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (MIME_TO_EXT[mime]) {
      return MIME_TO_EXT[mime];
    }
  }

  if (url) {
    const match = url.match(/\.(png|jpe?g|webp|gif|avif|bmp)(?:[?#=]|$)/i);
    if (match?.[1]) {
      const ext = match[1].toLowerCase();
      return ext === "jpeg" ? "jpg" : ext;
    }
  }

  return "png";
}
