import {
  StorageArchiveFilterSchema,
  StorageCategoryFilterSchema,
  StorageCleanupRequestSchema,
  StorageTimePresetSchema,
  StorageVersionStatusFilterSchema,
} from "@storyloom/shared";
import { Hono } from "hono";
import { z } from "zod";
import {
  getAssetStorageConfig,
  getDatabaseConfig,
  getMachineId,
} from "../config";
import type { AppDb } from "../db";
import { computeStorageStats } from "../lib/storageAnalytics";
import { runStorageCleanup } from "../lib/storageCleanup";
import { runStorageSync } from "../lib/storageSync";

const SyncBodySchema = z.object({
  direction: z.enum(["push", "pull"]),
  scope: z.enum(["auto", "all", "db", "assets"]).optional().default("auto"),
  dryRun: z.boolean().optional().default(false),
});

export function getStorageStatusSnapshot() {
  const dbCfg = getDatabaseConfig();
  const assetCfg = getAssetStorageConfig();
  return {
    dbDriver: dbCfg.driver,
    assetDriver: assetCfg.driver,
    machineId: getMachineId(),
    ...(assetCfg.driver === "s3"
      ? {
          s3Bucket: assetCfg.bucket,
          s3Prefix: assetCfg.prefix,
          s3PublicUrlConfigured: Boolean(assetCfg.publicUrl),
        }
      : {}),
  };
}

export function createStorageRoutes(
  db?: AppDb,
  isRendering?: (generationId: string) => boolean
) {
  const app = new Hono();

  app.get("/status", (c) => {
    return c.json(getStorageStatusSnapshot());
  });

  app.get("/stats", async (c) => {
    if (!db) {
      return c.json({ error: "Database unavailable" }, 500);
    }
    const timeRaw = c.req.query("time") ?? "all";
    const archiveRaw = c.req.query("archive") ?? "all";
    const categoryRaw = c.req.query("category") ?? "all";
    const versionStatusRaw = c.req.query("versionStatus") ?? "all";
    const scanRaw = c.req.query("scanStorageOrphans");

    const time = StorageTimePresetSchema.safeParse(timeRaw);
    const archive = StorageArchiveFilterSchema.safeParse(archiveRaw);
    const category = StorageCategoryFilterSchema.safeParse(categoryRaw);
    const versionStatus =
      StorageVersionStatusFilterSchema.safeParse(versionStatusRaw);

    if (
      !time.success ||
      !archive.success ||
      !category.success ||
      !versionStatus.success
    ) {
      return c.json({ error: "Invalid storage stats query parameters" }, 400);
    }

    const scanStorageOrphans =
      scanRaw === "true" || scanRaw === "1"
        ? true
        : scanRaw === "false" || scanRaw === "0"
          ? false
          : undefined;

    const stats = await computeStorageStats(db, {
      time: time.data,
      archive: archive.data,
      category: category.data,
      versionStatus: versionStatus.data,
      scanStorageOrphans,
    });
    return c.json(stats);
  });

  app.post("/cleanup", async (c) => {
    if (!db) {
      return c.json({ error: "Database unavailable" }, 500);
    }
    const parsed = StorageCleanupRequestSchema.safeParse(
      await c.req.json().catch(() => null)
    );
    if (!parsed.success) {
      return c.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Invalid storage cleanup payload",
        },
        400
      );
    }
    const result = await runStorageCleanup(db, parsed.data, isRendering);
    return c.json(result);
  });

  app.post("/sync", async (c) => {
    const parsed = SyncBodySchema.safeParse(
      await c.req.json().catch(() => null)
    );
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid sync payload" },
        400
      );
    }
    const result = await runStorageSync(parsed.data);
    return c.json(result);
  });

  return app;
}
