import path from "node:path";
import type { Asset } from "@storyloom/shared";
import type { AppDb } from "../db";
import { assets } from "../db/schema";
import { getAssetStore } from "./assetStore";
import { newId, nowIso } from "./ids";

export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

const MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/avif": ".avif",
  "image/bmp": ".bmp",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
  "audio/mpeg": ".mp3",
  "audio/mp3": ".mp3",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/ogg": ".ogg",
  "audio/mp4": ".m4a",
  "audio/aac": ".aac",
  "audio/flac": ".flac",
  "audio/webm": ".weba",
  "application/x-subrip": ".srt",
  "text/plain": ".txt",
};

const EXT_TO_SAFE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".srt": "application/x-subrip",
  ".txt": "text/plain",
};

const DISALLOWED_ACTIVE_MIMES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "text/javascript",
  "application/javascript",
  "application/ecmascript",
  "text/xml",
  "application/xml",
]);

const DISALLOWED_ACTIVE_EXTS = new Set([
  ".html",
  ".htm",
  ".xhtml",
  ".svg",
  ".svgz",
  ".js",
  ".mjs",
  ".cjs",
  ".xml",
]);

export class AssetUploadError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 413 | 415 = 400
  ) {
    super(message);
    this.name = "AssetUploadError";
  }
}

export function sniffMediaMime(bytes: Uint8Array): string | null {
  if (bytes.byteLength >= 8) {
    // PNG
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return "image/png";
    }
  }
  if (bytes.byteLength >= 3) {
    // JPEG
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "image/jpeg";
    }
    // GIF
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
      return "image/gif";
    }
  }
  if (bytes.byteLength >= 12) {
    // RIFF....WEBP or WAVE
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    ) {
      const tag = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
      if (tag === "WEBP") return "image/webp";
      if (tag === "WAVE") return "audio/wav";
    }
    // ISO BMFF (mp4 / mov / avif / m4a)
    if (
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70
    ) {
      const brand = String.fromCharCode(
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11]
      );
      if (brand === "avif" || brand === "avis") return "image/avif";
      if (brand === "qt  ") return "video/quicktime";
      if (brand === "M4A ") return "audio/mp4";
      return "video/mp4";
    }
  }
  if (bytes.byteLength >= 4) {
    // WebM / Matroska
    if (
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3
    ) {
      return "video/webm";
    }
    // OGG
    if (
      bytes[0] === 0x4f &&
      bytes[1] === 0x67 &&
      bytes[2] === 0x67 &&
      bytes[3] === 0x53
    ) {
      return "audio/ogg";
    }
    // FLAC
    if (
      bytes[0] === 0x66 &&
      bytes[1] === 0x4c &&
      bytes[2] === 0x61 &&
      bytes[3] === 0x43
    ) {
      return "audio/flac";
    }
  }
  if (bytes.byteLength >= 2) {
    // BMP
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) return "image/bmp";
  }
  return null;
}

function looksLikeActiveMarkup(bytes: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 512))
    .trimStart()
    .toLowerCase();
  return (
    head.startsWith("<!doctype html") ||
    head.startsWith("<html") ||
    head.startsWith("<svg") ||
    head.startsWith("<script") ||
    (head.startsWith("<?xml") && head.includes("<svg"))
  );
}

export function resolveSafeAssetType(
  originalName: string,
  declaredMime: string,
  bytes: Uint8Array
): { mimeType: string; ext: string } {
  const normalizedMime = declaredMime.toLowerCase().split(";")[0].trim();
  const rawExt = path.extname(originalName).toLowerCase();

  if (
    DISALLOWED_ACTIVE_MIMES.has(normalizedMime) ||
    DISALLOWED_ACTIVE_EXTS.has(rawExt) ||
    looksLikeActiveMarkup(bytes)
  ) {
    throw new AssetUploadError(
      `不支持上传活动脚本或标记类型文件 (${normalizedMime || rawExt || "html/svg"})`,
      415
    );
  }

  const sniffed = sniffMediaMime(bytes);
  let mimeType: string;
  if (sniffed) {
    mimeType = sniffed;
  } else if (normalizedMime && MIME_TO_EXT[normalizedMime]) {
    mimeType = normalizedMime;
  } else if (rawExt && EXT_TO_SAFE_MIME[rawExt]) {
    mimeType = EXT_TO_SAFE_MIME[rawExt];
  } else {
    mimeType = "application/octet-stream";
  }

  const safeExt =
    /^\.[a-z0-9]{1,8}$/.test(rawExt) && !DISALLOWED_ACTIVE_EXTS.has(rawExt)
      ? rawExt
      : MIME_TO_EXT[mimeType] || "";

  return { mimeType, ext: safeExt };
}

export function toAssetDto(row: typeof assets.$inferSelect): Asset {
  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    size: row.size,
    path: row.relPath,
    url: `/api/assets/${row.id}/file`,
    createdAt: row.createdAt,
  };
}

export async function saveUploadedFile(db: AppDb, file: File): Promise<Asset> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AssetUploadError(
      `文件大小超出上限（最大 ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB）`,
      413
    );
  }

  const id = newId("ast");
  const originalName = path.basename(file.name || "upload").replace(/[\0\r\n]/g, "") || "upload";
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new AssetUploadError(
      `文件大小超出上限（最大 ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB）`,
      413
    );
  }

  const { mimeType, ext } = resolveSafeAssetType(originalName, file.type || "", bytes);
  const relPath = `${id}${ext}`;

  await getAssetStore().put(relPath, bytes, mimeType);

  const row = {
    id,
    filename: originalName,
    mimeType,
    size: bytes.byteLength,
    relPath,
    createdAt: nowIso(),
  };

  await db.insert(assets).values(row);
  return toAssetDto(row);
}
