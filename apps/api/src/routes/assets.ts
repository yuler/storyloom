import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { assets } from "../db/schema";
import { AssetUploadError, saveUploadedFile, toAssetDto } from "../lib/assets";
import { getAssetStore } from "../lib/assetStore";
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
    try {
      const asset = await saveUploadedFile(db, file);
      return c.json(asset, 201);
    } catch (err) {
      if (err instanceof AssetUploadError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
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

    const store = getAssetStore();
    const absPaths: string[] = [];
    for (const id of assetIds) {
      const row = rowById.get(id);
      if (!row) {
        return c.json({ error: `Asset not found: ${id}` }, 404);
      }
      let absPath: string | null;
      try {
        absPath = await store.ensureLocalFile(row.relPath);
      } catch {
        return c.json({ error: `Invalid asset path: ${id}` }, 400);
      }
      if (!absPath) {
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

    const response = await getAssetStore().serveResponse(
      row.relPath,
      row.mimeType
    );
    if (!response) {
      return c.json({ error: "Asset file missing on disk" }, 404);
    }
    return response;
  });

  return app;
}
