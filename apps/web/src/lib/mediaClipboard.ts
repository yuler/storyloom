import type { Asset } from "@storyloom/shared";
import { api } from "@/lib/api";

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|mkv|m4v)$/i;

export type MediaKind = "image" | "video";

export function isMediaFile(file: File, kind: MediaKind): boolean {
  if (kind === "image") {
    return file.type.startsWith("image/") || IMAGE_EXT_RE.test(file.name);
  }
  return file.type.startsWith("video/") || VIDEO_EXT_RE.test(file.name);
}

export function extractClipboardMedia(
  clipboard: DataTransfer | null,
  kind: MediaKind
): File | null {
  if (!clipboard) return null;
  for (const item of Array.from(clipboard.items)) {
    if (item.kind === "file") {
      const file = item.getAsFile();
      if (file && isMediaFile(file, kind)) return file;
    }
  }
  for (const file of Array.from(clipboard.files)) {
    if (isMediaFile(file, kind)) return file;
  }
  return null;
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.isContentEditable
  );
}

/**
 * Try to upload a media asset from a ClipboardEvent (Ctrl+V).
 * Returns null if the clipboard does not contain a matching media file.
 */
export async function uploadMediaFromClipboardEvent(
  clipboard: DataTransfer | null,
  kind: MediaKind
): Promise<Asset | null> {
  const direct = extractClipboardMedia(clipboard, kind);
  if (direct) {
    return api.assets.upload(direct);
  }

  // If the user pasted plain text (and not a file URI list), leave it alone.
  const hasUriList = Boolean(
    clipboard && Array.from(clipboard.types).includes("text/uri-list")
  );
  const plainText = clipboard?.getData("text/plain")?.trim() ?? "";
  if (!hasUriList && plainText.length > 0) {
    return null;
  }

  try {
    const { asset } = await api.assets.pasteFromClipboard(kind);
    return asset;
  } catch {
    return null;
  }
}

/**
 * Upload a media asset when the user clicks a "粘贴图片 / 粘贴视频" button.
 * Throws a user-facing Chinese error if the clipboard has no matching media.
 */
export async function uploadMediaFromClipboardButton(
  kind: MediaKind
): Promise<Asset> {
  try {
    const { asset } = await api.assets.pasteFromClipboard(kind);
    if (asset) return asset;
  } catch {
    // Fall back to browser clipboard API below.
  }

  if (kind === "image" && navigator.clipboard?.read) {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imgType = item.types.find((t) => t.startsWith("image/"));
      if (!imgType) continue;
      const blob = await item.getType(imgType);
      const ext = imgType.split("/")[1] || "png";
      const file = new File([blob], `paste.${ext}`, { type: imgType });
      return api.assets.upload(file);
    }
  }

  throw new Error(
    kind === "image"
      ? "剪贴板里没有图片（可复制图片或图片文件后重试）"
      : "剪贴板里没有视频文件（可在文件管理器复制视频文件后重试）"
  );
}
