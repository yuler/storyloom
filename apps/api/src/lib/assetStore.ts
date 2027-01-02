import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import path from "node:path";
import { getAssetStorageConfig, type AssetStorageConfig } from "../config";

export interface StoredAssetEntry {
  relPath: string;
  size: number;
  modifiedAt: string | null;
}

export interface AssetStore {
  readonly driver: "local" | "s3";
  put(
    relPath: string,
    data: Uint8Array | ArrayBuffer | Blob | string,
    contentType?: string
  ): Promise<void>;
  putFromFile(
    relPath: string,
    localFilePath: string,
    contentType?: string,
    opts?: { move?: boolean }
  ): Promise<number>;
  readBytes(relPath: string): Promise<Uint8Array | null>;
  ensureLocalFile(relPath: string): Promise<string | null>;
  exists(relPath: string): Promise<boolean>;
  listKeys?(): Promise<Set<string>>;
  listEntries?(): Promise<StoredAssetEntry[]>;
  delete(relPath: string): Promise<void>;
  serveResponse(relPath: string, mimeType: string): Promise<Response | null>;
}

/** Minimal surface of Bun.S3Client used by S3AssetStore (easily mockable in tests). */
export interface S3ClientLike {
  file(key: string): {
    exists(): Promise<boolean>;
    arrayBuffer(): Promise<ArrayBuffer>;
    delete(): Promise<void>;
  };
  write(
    key: string,
    data: Uint8Array | ArrayBuffer | Blob | string,
    options?: { type?: string }
  ): Promise<number>;
  presign(
    key: string,
    options?: { expiresIn?: number; method?: "GET" | "PUT" | "HEAD" | "DELETE" }
  ): string;
  list?(input?: {
    prefix?: string;
    maxKeys?: number;
    continuationToken?: string;
  }): Promise<{
    contents?: Array<{
      key: string;
      size?: number;
      lastModified?: string | Date;
    }>;
    isTruncated?: boolean;
    nextContinuationToken?: string;
  }>;
}

function safeJoin(rootDir: string, relPath: string): string {
  const root = path.resolve(rootDir);
  const abs = path.resolve(root, relPath);
  if (!abs.startsWith(root + path.sep)) {
    throw new Error(`Invalid asset path: ${relPath}`);
  }
  return abs;
}

const SAFE_INLINE_MEDIA_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/mp4",
  "audio/aac",
  "audio/flac",
  "audio/webm",
  "application/x-subrip",
  "text/plain",
]);

function moveFile(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch {
    copyFileSync(from, to);
    rmSync(from, { force: true });
  }
}

export function evictCacheIfNeeded(cacheDir: string, maxBytes: number): void {
  if (!existsSync(cacheDir) || maxBytes <= 0) return;
  const entries: Array<{ fullPath: string; size: number; mtimeMs: number }> = [];
  let totalBytes = 0;

  for (const name of readdirSync(cacheDir)) {
    if (name.endsWith(".part")) continue;
    const fullPath = path.join(cacheDir, name);
    try {
      const st = statSync(fullPath);
      if (!st.isFile()) continue;
      entries.push({ fullPath, size: st.size, mtimeMs: st.mtimeMs });
      totalBytes += st.size;
    } catch {
      // Ignore concurrent removals.
    }
  }

  if (totalBytes <= maxBytes) return;
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
  for (const item of entries) {
    if (totalBytes <= maxBytes) break;
    try {
      rmSync(item.fullPath, { force: true });
      totalBytes -= item.size;
    } catch {
      // Ignore cleanup errors.
    }
  }
}

export function createLocalAssetStore(assetsDir: string): AssetStore {
  return {
    driver: "local",

    async put(relPath, data) {
      mkdirSync(assetsDir, { recursive: true });
      const absPath = safeJoin(assetsDir, relPath);
      mkdirSync(path.dirname(absPath), { recursive: true });
      await Bun.write(absPath, data);
    },

    async putFromFile(relPath, localFilePath, _contentType, opts) {
      mkdirSync(assetsDir, { recursive: true });
      const absPath = safeJoin(assetsDir, relPath);
      mkdirSync(path.dirname(absPath), { recursive: true });
      if (path.resolve(localFilePath) !== absPath) {
        if (opts?.move) {
          moveFile(localFilePath, absPath);
        } else {
          copyFileSync(localFilePath, absPath);
        }
      }
      return statSync(absPath).size;
    },

    async readBytes(relPath) {
      const absPath = safeJoin(assetsDir, relPath);
      const file = Bun.file(absPath);
      if (!(await file.exists())) return null;
      return new Uint8Array(await file.arrayBuffer());
    },

    async ensureLocalFile(relPath) {
      const absPath = safeJoin(assetsDir, relPath);
      if (!(await Bun.file(absPath).exists())) return null;
      return absPath;
    },

    async exists(relPath) {
      const absPath = safeJoin(assetsDir, relPath);
      return await Bun.file(absPath).exists();
    },

    async listKeys() {
      const keys = new Set<string>();
      if (!existsSync(assetsDir)) return keys;
      for (const name of readdirSync(assetsDir)) {
        keys.add(name);
      }
      return keys;
    },

    async listEntries() {
      const entries: StoredAssetEntry[] = [];
      if (!existsSync(assetsDir)) return entries;
      for (const name of readdirSync(assetsDir)) {
        if (name.endsWith(".part")) continue;
        const fullPath = path.join(assetsDir, name);
        try {
          const st = statSync(fullPath);
          if (!st.isFile()) continue;
          entries.push({
            relPath: name,
            size: st.size,
            modifiedAt: new Date(st.mtimeMs).toISOString(),
          });
        } catch {
          // Ignore concurrent removals.
        }
      }
      return entries;
    },

    async delete(relPath) {
      const absPath = safeJoin(assetsDir, relPath);
      rmSync(absPath, { force: true });
    },

    async serveResponse(relPath, mimeType) {
      const absPath = safeJoin(assetsDir, relPath);
      const bunFile = Bun.file(absPath);
      if (!(await bunFile.exists())) return null;
      const normalized = mimeType.toLowerCase().split(";")[0].trim();
      const isSafeInline = SAFE_INLINE_MEDIA_MIMES.has(normalized);
      const headers: Record<string, string> = {
        "Content-Type": isSafeInline ? normalized : "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      };
      if (!isSafeInline) {
        headers["Content-Disposition"] = "attachment";
      }
      return new Response(bunFile, { headers });
    },
  };
}

export function createS3AssetStore(
  cfg: Extract<AssetStorageConfig, { driver: "s3" }>,
  clientOverride?: S3ClientLike
): AssetStore {
  const client: S3ClientLike =
    clientOverride ??
    new Bun.S3Client({
      endpoint: cfg.endpoint,
      bucket: cfg.bucket,
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
      region: cfg.region,
    });

  const objectKey = (relPath: string): string => {
    const normalized = path.posix.normalize(relPath.replace(/\\/g, "/"));
    if (normalized.startsWith("..") || path.posix.isAbsolute(normalized)) {
      throw new Error(`Invalid asset path: ${relPath}`);
    }
    return `${cfg.prefix}${normalized}`;
  };

  return {
    driver: "s3",

    async put(relPath, data, contentType) {
      const key = objectKey(relPath);
      await client.write(key, data, contentType ? { type: contentType } : undefined);
    },

    async putFromFile(relPath, localFilePath, contentType, opts) {
      const key = objectKey(relPath);
      const bunFile = Bun.file(localFilePath);
      const size = bunFile.size;
      await client.write(
        key,
        bunFile,
        contentType ? { type: contentType } : undefined
      );
      if (opts?.move) {
        rmSync(localFilePath, { force: true });
      }
      return size;
    },

    async readBytes(relPath) {
      const cached = safeJoin(cfg.cacheDir, relPath);
      if (existsSync(cached)) {
        try {
          const now = new Date();
          utimesSync(cached, now, now);
        } catch {
          // Best-effort LRU touch.
        }
        return new Uint8Array(await Bun.file(cached).arrayBuffer());
      }
      const s3File = client.file(objectKey(relPath));
      if (!(await s3File.exists())) return null;
      return new Uint8Array(await s3File.arrayBuffer());
    },

    async ensureLocalFile(relPath) {
      mkdirSync(cfg.cacheDir, { recursive: true });
      const cached = safeJoin(cfg.cacheDir, relPath);
      if (existsSync(cached)) {
        try {
          const now = new Date();
          utimesSync(cached, now, now);
        } catch {
          // Best-effort LRU touch.
        }
        return cached;
      }

      const s3File = client.file(objectKey(relPath));
      if (!(await s3File.exists())) return null;

      const bytes = new Uint8Array(await s3File.arrayBuffer());
      mkdirSync(path.dirname(cached), { recursive: true });
      const tmpPath = `${cached}.${process.pid}.${Date.now()}.part`;
      await Bun.write(tmpPath, bytes);
      renameSync(tmpPath, cached);
      evictCacheIfNeeded(cfg.cacheDir, cfg.cacheMaxBytes);
      return cached;
    },

    async exists(relPath) {
      return await client.file(objectKey(relPath)).exists();
    },

    async listKeys() {
      const keys = new Set<string>();
      if (!client.list) return keys;
      let continuationToken: string | undefined;
      do {
        const res = await client.list({
          ...(cfg.prefix ? { prefix: cfg.prefix } : {}),
          maxKeys: 1000,
          ...(continuationToken ? { continuationToken } : {}),
        });
        for (const item of res.contents ?? []) {
          const rel = cfg.prefix && item.key.startsWith(cfg.prefix)
            ? item.key.slice(cfg.prefix.length)
            : item.key;
          if (rel) keys.add(rel);
        }
        continuationToken = res.isTruncated
          ? res.nextContinuationToken
          : undefined;
      } while (continuationToken);
      return keys;
    },

    async listEntries() {
      const entries: StoredAssetEntry[] = [];
      if (!client.list) return entries;
      let continuationToken: string | undefined;
      do {
        const res = await client.list({
          ...(cfg.prefix ? { prefix: cfg.prefix } : {}),
          maxKeys: 1000,
          ...(continuationToken ? { continuationToken } : {}),
        });
        for (const item of res.contents ?? []) {
          const rel =
            cfg.prefix && item.key.startsWith(cfg.prefix)
              ? item.key.slice(cfg.prefix.length)
              : item.key;
          if (!rel) continue;
          const modifiedAt =
            item.lastModified instanceof Date
              ? item.lastModified.toISOString()
              : typeof item.lastModified === "string"
                ? item.lastModified
                : null;
          entries.push({
            relPath: rel,
            size: typeof item.size === "number" ? item.size : 0,
            modifiedAt,
          });
        }
        continuationToken = res.isTruncated
          ? res.nextContinuationToken
          : undefined;
      } while (continuationToken);
      return entries;
    },

    async delete(relPath) {
      await client.file(objectKey(relPath)).delete();
      const cached = safeJoin(cfg.cacheDir, relPath);
      rmSync(cached, { force: true });
    },

    async serveResponse(relPath, _mimeType) {
      const key = objectKey(relPath);
      if (cfg.publicUrl) {
        const encodedKey = key
          .split("/")
          .map((seg) => encodeURIComponent(seg))
          .join("/");
        const location = `${cfg.publicUrl}/${encodedKey}`;
        return new Response(null, {
          status: 302,
          headers: {
            Location: location,
            "Cache-Control": "public, max-age=3600",
          },
        });
      }

      const location = client.presign(key, {
        expiresIn: 3600,
        method: "GET",
      });
      return new Response(null, {
        status: 302,
        headers: {
          Location: location,
          "Cache-Control": "private, max-age=1800",
        },
      });
    },
  };
}

let cachedStore: { key: string; store: AssetStore } | null = null;

export function getAssetStore(): AssetStore {
  const cfg = getAssetStorageConfig();
  const key = JSON.stringify(cfg);
  if (cachedStore && cachedStore.key === key) {
    return cachedStore.store;
  }
  const store =
    cfg.driver === "s3"
      ? createS3AssetStore(cfg)
      : createLocalAssetStore(cfg.assetsDir);
  cachedStore = { key, store };
  return store;
}
