import path from "node:path";
import type { Asset } from "@storyloom/shared";
import { getAssetsDir } from "../config";
import type { AppDb } from "../db";
import { assets } from "../db/schema";
import { newId, nowIso } from "./ids";

const MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
};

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
  const id = newId("ast");
  const originalName = file.name || "upload";
  const extFromName = path.extname(originalName).toLowerCase();
  const ext = extFromName || MIME_TO_EXT[file.type] || "";
  const relPath = `${id}${ext}`;
  const absPath = path.join(getAssetsDir(), relPath);

  const bytes = await file.arrayBuffer();
  await Bun.write(absPath, bytes);

  const row = {
    id,
    filename: originalName,
    mimeType: file.type || "application/octet-stream",
    size: bytes.byteLength,
    relPath,
    createdAt: nowIso(),
  };

  await db.insert(assets).values(row);
  return toAssetDto(row);
}
