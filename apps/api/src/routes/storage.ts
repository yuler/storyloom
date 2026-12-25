import { Hono } from "hono";
import { z } from "zod";
import {
  getAssetStorageConfig,
  getDatabaseConfig,
  getMachineId,
} from "../config";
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

export function createStorageRoutes() {
  const app = new Hono();

  app.get("/status", (c) => {
    return c.json(getStorageStatusSnapshot());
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
