import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getAssetsDir } from "../config";
import type { AppDb } from "../db";
import { assets } from "../db/schema";
import { saveUploadedFile, toAssetDto } from "../lib/assets";
import {
  copyFileUrisToSystemClipboard,
  readFirstMediaFileFromSystemClipboard,
  readImagesFromSystemClipboard,
} from "../lib/clipboard";

export type { ClipboardImagePayload } from "../lib/clipboard";

const CopyFilesBodySchema = z.object({
  assetIds: z.array(z.string().min(1)).min(1),
  text: z.string().optional(),
});

const PasteFromClipboardBodySchema = z.object({
  kind: z.enum(["image", "video"]),
});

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

  app.post("/copy-files", async (c) => {
    const parsed = CopyFilesBodySchema.safeParse(
      await c.req.json().catch(() => null)
    );
    if (!parsed.success) {
      return c.json({ error: "请提供至少一个有效的 assetId" }, 400);
    }

    const { assetIds, text } = parsed.data;
    const rows = await db
      .select()
      .from(assets)
      .where(inArray(assets.id, assetIds));
    const rowById = new Map(rows.map((r) => [r.id, r]));

    const assetsDir = path.resolve(getAssetsDir());
    const absPaths: string[] = [];
    for (const id of assetIds) {
      const row = rowById.get(id);
      if (!row) {
        return c.json({ error: `Asset not found: ${id}` }, 404);
      }
      const absPath = path.resolve(assetsDir, row.relPath);
      if (
        absPath !== assetsDir &&
        !absPath.startsWith(assetsDir + path.sep)
      ) {
        return c.json({ error: `Invalid asset path: ${id}` }, 400);
      }
      if (!(await Bun.file(absPath).exists())) {
        return c.json({ error: `Asset file missing on disk: ${id}` }, 404);
      }
      absPaths.push(absPath);
    }

    const res = await copyFileUrisToSystemClipboard(
      absPaths,
      undefined,
      text ? { text } : undefined
    );
    if (!res.ok) {
      if (res.unsupported) {
        return c.json({
          ok: false,
          count: 0,
          unsupported: true,
          error: res.error,
        });
      }
      return c.json({ error: res.error }, 500);
    }

    return c.json({ ok: true, count: absPaths.length });
  });

  app.post("/clipboard-images", async (c) => {
    const files = await readImagesFromSystemClipboard();
    return c.json({ files });
  });

  app.post("/paste-from-clipboard", async (c) => {
    const parsed = PasteFromClipboardBodySchema.safeParse(
      await c.req.json().catch(() => null)
    );
    if (!parsed.success) {
      return c.json({ error: "kind must be 'image' or 'video'" }, 400);
    }
    const file = await readFirstMediaFileFromSystemClipboard(parsed.data.kind);
    if (!file) {
      return c.json({ asset: null });
    }
    const asset = await saveUploadedFile(db, file);
    return c.json({ asset }, 201);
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
