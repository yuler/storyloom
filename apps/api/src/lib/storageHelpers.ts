import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type {
  StorageArchiveFilter,
  StorageOrphanAssetItem,
  StorageTimePreset,
} from "@storyloom/shared";
import { getAssetStore } from "./assetStore";

const DAY_MS = 24 * 60 * 60 * 1000;

export function matchesTimePreset(
  iso: string | null,
  preset: StorageTimePreset,
  nowMs: number
): boolean {
  if (preset === "all") return true;
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return false;
  const ageMs = nowMs - ts;
  switch (preset) {
    case "7d":
      return ageMs <= 7 * DAY_MS;
    case "30d":
      return ageMs <= 30 * DAY_MS;
    case "older_30d":
      return ageMs > 30 * DAY_MS;
    case "older_90d":
      return ageMs > 90 * DAY_MS;
  }
}

export function matchesArchiveFilter(
  archivedAt: string | null,
  filter: StorageArchiveFilter
): boolean {
  if (filter === "all") return true;
  if (filter === "active") return !archivedAt;
  return Boolean(archivedAt);
}

export function getLocalDbBytes(dbPath: string): number | null {
  try {
    if (!existsSync(dbPath)) return null;
    let total = statSync(dbPath).size;
    for (const suffix of ["-wal", "-shm"]) {
      const p = `${dbPath}${suffix}`;
      if (existsSync(p)) {
        total += statSync(p).size;
      }
    }
    return total;
  } catch {
    return null;
  }
}

export function getDirTotalBytes(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  try {
    for (const name of readdirSync(dir)) {
      const fullPath = path.join(dir, name);
      try {
        const st = statSync(fullPath);
        if (st.isFile()) total += st.size;
      } catch {
        // Ignore transient files.
      }
    }
  } catch {
    return 0;
  }
  return total;
}

export async function collectOrphanAssets(opts: {
  assetRows: Array<{
    id: string;
    relPath: string;
    filename: string;
    mimeType: string;
    size: number;
    createdAt: string;
  }>;
  allReferencedAssetIds: Set<string>;
  scanStorageOrphans: boolean;
  time: StorageTimePreset;
  nowMs: number;
}): Promise<{
  orphans: StorageOrphanAssetItem[];
  dbOrphanBytes: number;
  dbOrphanCount: number;
  storageOrphanBytes: number;
  storageOrphanCount: number;
}> {
  const orphans: StorageOrphanAssetItem[] = [];
  let dbOrphanBytes = 0;
  let dbOrphanCount = 0;
  let storageOrphanBytes = 0;
  let storageOrphanCount = 0;

  for (const asset of opts.assetRows) {
    if (opts.allReferencedAssetIds.has(asset.id)) continue;
    if (!matchesTimePreset(asset.createdAt, opts.time, opts.nowMs)) continue;
    orphans.push({
      kind: "db",
      assetId: asset.id,
      relPath: asset.relPath,
      filename: asset.filename,
      mimeType: asset.mimeType,
      size: asset.size,
      createdAt: asset.createdAt,
    });
    dbOrphanBytes += asset.size;
    dbOrphanCount += 1;
  }

  if (opts.scanStorageOrphans) {
    const store = getAssetStore();
    const knownRelPaths = new Set(opts.assetRows.map((a) => a.relPath));
    const entries = store.listEntries ? await store.listEntries() : [];
    for (const entry of entries) {
      if (knownRelPaths.has(entry.relPath)) continue;
      if (
        opts.time !== "all" &&
        !matchesTimePreset(entry.modifiedAt, opts.time, opts.nowMs)
      ) {
        continue;
      }
      orphans.push({
        kind: "storage",
        assetId: null,
        relPath: entry.relPath,
        filename: path.basename(entry.relPath),
        mimeType: null,
        size: entry.size,
        createdAt: entry.modifiedAt,
      });
      storageOrphanBytes += entry.size;
      storageOrphanCount += 1;
    }
  }

  orphans.sort((a, b) => b.size - a.size);
  return {
    orphans,
    dbOrphanBytes,
    dbOrphanCount,
    storageOrphanBytes,
    storageOrphanCount,
  };
}
