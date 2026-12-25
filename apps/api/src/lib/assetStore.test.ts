import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  getAssetStorageConfig,
  getDatabaseConfig,
  getS3AssetStorageConfig,
} from "../config";
import { createDb } from "../db";
import { assets, episodes, generations, projects, runs, shots, tasks } from "../db/schema";
import { recoverStaleTasks } from "../queue/store";
import {
  createLocalAssetStore,
  createS3AssetStore,
  type S3ClientLike,
} from "./assetStore";
import { syncAssetFiles, syncDatabases } from "./storageSync";

const ENV_KEYS = [
  "TURSO_DATABASE_URL",
  "TURSO_AUTH_TOKEN",
  "STORAGE_PROVIDER",
  "S3_ENDPOINT",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_REGION",
  "S3_PREFIX",
  "S3_PUBLIC_URL",
  "S3_CACHE_MAX_MB",
] as const;

const savedEnv: Record<string, string | undefined> = {};
for (const k of ENV_KEYS) savedEnv[k] = process.env[k];

const tmpDirs: string[] = [];

function makeTmpDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function createMemoryS3Client(): {
  client: S3ClientLike;
  objects: Map<string, { bytes: Uint8Array; type?: string }>;
} {
  const objects = new Map<string, { bytes: Uint8Array; type?: string }>();
  const client: S3ClientLike = {
    file(key: string) {
      return {
        async exists() {
          return objects.has(key);
        },
        async arrayBuffer() {
          const entry = objects.get(key);
          if (!entry) throw new Error(`Missing key: ${key}`);
          return entry.bytes.buffer.slice(
            entry.bytes.byteOffset,
            entry.bytes.byteOffset + entry.bytes.byteLength
          ) as ArrayBuffer;
        },
        async delete() {
          objects.delete(key);
        },
      };
    },
    async write(key, data, options) {
      let bytes: Uint8Array;
      if (data instanceof Uint8Array) {
        bytes = new Uint8Array(data);
      } else if (data instanceof ArrayBuffer) {
        bytes = new Uint8Array(data.slice(0));
      } else if (typeof data === "string") {
        bytes = new TextEncoder().encode(data);
      } else {
        bytes = new Uint8Array(await data.arrayBuffer());
      }
      objects.set(key, { bytes, type: options?.type });
      return bytes.byteLength;
    },
    presign(key, opts) {
      return `https://signed.r2.example/${key}?expires=${opts?.expiresIn ?? 3600}`;
    },
  };
  return { client, objects };
}

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  for (const d of tmpDirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("Storage & DB config validation", () => {
  it("defaults to local drivers when no cloud env vars are set", () => {
    for (const k of ENV_KEYS) delete process.env[k];
    expect(getDatabaseConfig().driver).toBe("local");
    expect(getAssetStorageConfig().driver).toBe("local");
    expect(getS3AssetStorageConfig()).toBeNull();
  });

  it("defaults runtime asset storage to local even when S3_* vars are set, while S3 config remains available for sync", () => {
    for (const k of ENV_KEYS) delete process.env[k];
    process.env.S3_ENDPOINT = "https://acct.r2.cloudflarestorage.com";
    process.env.S3_BUCKET = "my-bucket";
    process.env.S3_ACCESS_KEY_ID = "ak";
    process.env.S3_SECRET_ACCESS_KEY = "sk";
    process.env.S3_PREFIX = "/storyloom/";

    expect(getAssetStorageConfig().driver).toBe("local");
    const s3 = getS3AssetStorageConfig();
    expect(s3?.driver).toBe("s3");
    expect(s3?.prefix).toBe("storyloom/");
    expect(s3?.region).toBe("auto");
  });

  it("fails fast on invalid STORAGE_PROVIDER or incomplete Turso/S3 configuration", () => {
    for (const k of ENV_KEYS) delete process.env[k];
    process.env.TURSO_AUTH_TOKEN = "secret";
    expect(() => getDatabaseConfig()).toThrow("TURSO_AUTH_TOKEN");

    delete process.env.TURSO_AUTH_TOKEN;
    process.env.STORAGE_PROVIDER = "invalid";
    expect(() => getAssetStorageConfig()).toThrow("STORAGE_PROVIDER");

    process.env.STORAGE_PROVIDER = "s3";
    expect(() => getAssetStorageConfig()).toThrow("STORAGE_PROVIDER=s3");

    process.env.S3_BUCKET = "storyloom";
    expect(() => getAssetStorageConfig()).toThrow("S3_ENDPOINT");
    expect(() => getS3AssetStorageConfig()).toThrow("S3_ENDPOINT");
  });

  it("enables S3 runtime driver when STORAGE_PROVIDER=s3", () => {
    for (const k of ENV_KEYS) delete process.env[k];
    process.env.STORAGE_PROVIDER = "s3";
    process.env.S3_ENDPOINT = "https://acct.r2.cloudflarestorage.com";
    process.env.S3_BUCKET = "my-bucket";
    process.env.S3_ACCESS_KEY_ID = "ak";
    process.env.S3_SECRET_ACCESS_KEY = "sk";
    process.env.S3_PREFIX = "/storyloom/";

    expect(getDatabaseConfig().driver).toBe("local");
    const s3 = getAssetStorageConfig();
    expect(s3.driver).toBe("s3");
    if (s3.driver === "s3") {
      expect(s3.prefix).toBe("storyloom/");
      expect(s3.region).toBe("auto");
    }
  });
});

describe("S3AssetStore", () => {
  it("writes, redirects via presigned or public URL, caches locally, and evicts LRU", async () => {
    const cacheDir = makeTmpDir("storyloom-s3-cache-");
    const { client, objects } = createMemoryS3Client();

    const store = createS3AssetStore(
      {
        driver: "s3",
        endpoint: "https://acct.r2.cloudflarestorage.com",
        bucket: "storyloom",
        accessKeyId: "ak",
        secretAccessKey: "sk",
        region: "auto",
        prefix: "prod/",
        cacheDir,
        cacheMaxBytes: 12,
      },
      client
    );

    await store.put("a.txt", new TextEncoder().encode("12345678"), "text/plain");
    expect(objects.has("prod/a.txt")).toBe(true);

    // Default private bucket: 302 to presigned URL
    const privRes = await store.serveResponse("a.txt", "text/plain");
    expect(privRes?.status).toBe(302);
    expect(privRes?.headers.get("Location")).toContain("https://signed.r2.example/prod/a.txt");

    // On-demand cache fetch + LRU eviction when second file exceeds 12 bytes
    const localA = await store.ensureLocalFile("a.txt");
    expect(localA).not.toBeNull();
    expect(existsSync(localA!)).toBe(true);
    // Make a.txt older so LRU evicts it first
    const oldTime = new Date(Date.now() - 60_000);
    utimesSync(localA!, oldTime, oldTime);

    await store.put("b.txt", new TextEncoder().encode("abcdefgh"), "text/plain");
    const localB = await store.ensureLocalFile("b.txt");
    expect(localB).not.toBeNull();
    expect(existsSync(localB!)).toBe(true);
    expect(existsSync(localA!)).toBe(false);

    // Public URL mode
    const pubStore = createS3AssetStore(
      {
        driver: "s3",
        endpoint: "https://acct.r2.cloudflarestorage.com",
        bucket: "storyloom",
        accessKeyId: "ak",
        secretAccessKey: "sk",
        region: "auto",
        prefix: "prod/",
        publicUrl: "https://cdn.example.com",
        cacheDir,
        cacheMaxBytes: 1024,
      },
      client
    );
    const pubRes = await pubStore.serveResponse("b.txt", "text/plain");
    expect(pubRes?.status).toBe(302);
    expect(pubRes?.headers.get("Location")).toBe("https://cdn.example.com/prod/b.txt");
  });
});

describe("Multi-machine crash recovery", () => {
  it("only recovers running tasks/runs belonging to the same machine or legacy null", async () => {
    const dir = makeTmpDir("storyloom-machine-");
    const ctx = await createDb(path.join(dir, "db.sqlite"));
    try {
      const now = new Date().toISOString();
      await ctx.db.insert(projects).values({ id: "p1", name: "P1", createdAt: now, updatedAt: now });
      await ctx.db.insert(episodes).values({ id: "e1", projectId: "p1", name: "E1", createdAt: now, updatedAt: now });
      await ctx.db.insert(shots).values({ id: "s1", episodeId: "e1", name: "S1", createdAt: now, updatedAt: now });
      await ctx.db.insert(runs).values([
        { id: "r_mine", sessionName: "mine", machineId: "machine-a", status: "running", createdAt: now },
        { id: "r_other", sessionName: "other", machineId: "machine-b", status: "running", createdAt: now },
        { id: "r_legacy", sessionName: "legacy", machineId: null, status: "idle", createdAt: now },
      ]);
      await ctx.db.insert(generations).values([
        { id: "g_mine", shotId: "s1", status: "running", createdAt: now },
        { id: "g_other", shotId: "s1", status: "running", createdAt: now },
        { id: "g_legacy", shotId: "s1", status: "running", createdAt: now },
      ]);
      await ctx.db.insert(tasks).values([
        { id: "t_mine", generationId: "g_mine", runId: "r_mine", machineId: "machine-a", status: "running", createdAt: now, updatedAt: now },
        { id: "t_other", generationId: "g_other", runId: "r_other", machineId: "machine-b", status: "running", createdAt: now, updatedAt: now },
        { id: "t_legacy", generationId: "g_legacy", runId: "r_legacy", machineId: null, status: "running", createdAt: now, updatedAt: now },
      ]);

      await recoverStaleTasks(ctx.db, "machine-a");

      const [tMine] = await ctx.db.select().from(tasks).where(eq(tasks.id, "t_mine"));
      const [tOther] = await ctx.db.select().from(tasks).where(eq(tasks.id, "t_other"));
      const [tLegacy] = await ctx.db.select().from(tasks).where(eq(tasks.id, "t_legacy"));
      const [rOther] = await ctx.db.select().from(runs).where(eq(runs.id, "r_other"));
      const [rMine] = await ctx.db.select().from(runs).where(eq(runs.id, "r_mine"));

      expect(tMine?.status).toBe("queued");
      expect(tLegacy?.status).toBe("queued");
      expect(tOther?.status).toBe("running");
      expect(rMine?.status).toBe("stopped");
      expect(rOther?.status).toBe("running");
    } finally {
      ctx.close();
    }
  });
});

describe("Bidirectional storage sync", () => {
  it("idempotently syncs DB rows and assets with dry-run support", async () => {
    const dir = makeTmpDir("storyloom-sync-");
    const srcCtx = await createDb(path.join(dir, "src.sqlite"));
    const dstCtx = await createDb(path.join(dir, "dst.sqlite"));
    const srcStore = createLocalAssetStore(path.join(dir, "src-assets"));
    const dstStore = createLocalAssetStore(path.join(dir, "dst-assets"));

    try {
      const now = new Date().toISOString();
      await srcStore.put("ast_1.png", new TextEncoder().encode("png-bytes"), "image/png");
      await srcCtx.db.insert(assets).values({
        id: "ast_1",
        filename: "hero.png",
        mimeType: "image/png",
        size: 9,
        relPath: "ast_1.png",
        createdAt: now,
      });
      await srcCtx.db.insert(projects).values({
        id: "prj_1",
        name: "Synced Project",
        createdAt: now,
        updatedAt: now,
      });

      // Dry-run reports counts without writing
      const dryDb = await syncDatabases(srcCtx.db, dstCtx.db, true);
      const dryAssets = await syncAssetFiles(srcCtx.db, srcStore, dstStore, true);
      expect(dryDb.find((t) => t.table === "projects")?.inserted).toBe(1);
      expect(dryAssets.transferred).toBe(1);
      expect(await dstCtx.db.select().from(projects)).toHaveLength(0);
      expect(await dstStore.exists("ast_1.png")).toBe(false);

      // Real sync
      await syncDatabases(srcCtx.db, dstCtx.db, false);
      const realAssets = await syncAssetFiles(srcCtx.db, srcStore, dstStore, false);
      expect(realAssets.transferred).toBe(1);
      expect(await dstCtx.db.select().from(projects)).toHaveLength(1);
      expect(await dstStore.exists("ast_1.png")).toBe(true);

      // Second sync is idempotent (0 inserted, 1 skipped)
      const secondDb = await syncDatabases(srcCtx.db, dstCtx.db, false);
      const secondAssets = await syncAssetFiles(srcCtx.db, srcStore, dstStore, false);
      expect(secondDb.find((t) => t.table === "projects")?.inserted).toBe(0);
      expect(secondDb.find((t) => t.table === "projects")?.skipped).toBe(1);
      expect(secondAssets.transferred).toBe(0);
      expect(secondAssets.skipped).toBe(1);
    } finally {
      srcCtx.close();
      dstCtx.close();
    }
  });
});
