import path from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { getAssetsDir } from "../config";
import type { AppDb } from "../db";
import { assets } from "../db/schema";
import { saveUploadedFile, toAssetDto } from "../lib/assets";

export function createAssetsRoutes(db: AppDb) {
  const app = new Hono();

  app.post("/", async (c) => {
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      return c.json({ error: "Missing multipart field 'file'" }, 400);
    }
    const asset = await saveUploadedFile(db, file);
    return c.json(asset, 201);
  });

  app.get("/:id", async (c) => {
    const id = c.req.param("id");
    const row = await db.query.assets.findFirst({
      where: eq(assets.id, id),
    });
    if (!row) return c.json({ error: "Asset not found" }, 404);
    return c.json(toAssetDto(row));
  });

  app.get("/:id/file", async (c) => {
    const id = c.req.param("id");
    const row = await db.query.assets.findFirst({
      where: eq(assets.id, id),
    });
    if (!row) return c.json({ error: "Asset not found" }, 404);

    const absPath = path.join(getAssetsDir(), row.relPath);
    const bunFile = Bun.file(absPath);
    if (!(await bunFile.exists())) {
      return c.json({ error: "Asset file missing on disk" }, 404);
    }

    return new Response(bunFile, {
      headers: {
        "Content-Type": row.mimeType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  });

  return app;
}
