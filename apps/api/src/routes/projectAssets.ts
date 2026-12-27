import { ProjectAssetKindSchema } from "@storyloom/shared";
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { projectAssetImages, projectAssets } from "../db/schema";
import { saveUploadedFile } from "../lib/assets";
import { setDataEventHint } from "../lib/events";
import { newId, nowIso } from "../lib/ids";
import {
  loadProjectAssetFull,
  toProjectAssetImageDto,
} from "../lib/projectAssets";

const updateProjectAssetSchema = z.object({
  kind: ProjectAssetKindSchema.optional(),
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  imagePrompt: z.string().optional(),
  sortOrder: z.number().int().optional(),
});

const updateProjectAssetImageSchema = z.object({
  label: z.string().trim().min(1).optional(),
  isDefault: z.boolean().optional(),
});

export function createProjectAssetsRoutes(db: AppDb) {
  const app = new Hono();

  app.get("/:id", async (c) => {
    const item = await loadProjectAssetFull(db, c.req.param("id"));
    if (!item) return c.json({ error: "Project asset not found" }, 404);
    return c.json(item);
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.projectAssets.findFirst({
      where: eq(projectAssets.id, id),
    });
    if (!existing) return c.json({ error: "Project asset not found" }, 404);

    const parsed = updateProjectAssetSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    await db
      .update(projectAssets)
      .set({
        ...parsed.data,
        updatedAt: nowIso(),
      })
      .where(eq(projectAssets.id, id));

    const updated = await loadProjectAssetFull(db, id);
    setDataEventHint(c, { projectId: existing.projectId });
    return c.json(updated);
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.projectAssets.findFirst({
      where: eq(projectAssets.id, id),
    });
    if (!existing) return c.json({ error: "Project asset not found" }, 404);
    await db.delete(projectAssets).where(eq(projectAssets.id, id));
    setDataEventHint(c, { projectId: existing.projectId });
    return c.json({ ok: true });
  });

  app.post("/:id/images", async (c) => {
    const projectAssetId = c.req.param("id");
    const existing = await db.query.projectAssets.findFirst({
      where: eq(projectAssets.id, projectAssetId),
    });
    if (!existing) return c.json({ error: "Project asset not found" }, 404);

    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      return c.json({ error: "Missing multipart field 'file'" }, 400);
    }

    const asset = await saveUploadedFile(db, file);
    const label =
      typeof body.label === "string" && body.label.trim()
        ? body.label.trim()
        : asset.filename;
    const setDefault =
      typeof body.setDefault === "string"
        ? body.setDefault !== "false"
        : true;

    const now = nowIso();
    const imgId = newId("pimg");

    if (setDefault) {
      await db
        .update(projectAssetImages)
        .set({ isDefault: false })
        .where(eq(projectAssetImages.projectAssetId, projectAssetId));
    }

    const existingImgs = await db
      .select()
      .from(projectAssetImages)
      .where(eq(projectAssetImages.projectAssetId, projectAssetId));
    const isDefault = setDefault || existingImgs.length === 0;

    const inserted = {
      id: imgId,
      projectAssetId,
      label,
      assetId: asset.id,
      isDefault,
      createdAt: now,
    };
    await db.insert(projectAssetImages).values(inserted);
    await db
      .update(projectAssets)
      .set({ updatedAt: now })
      .where(eq(projectAssets.id, projectAssetId));

    setDataEventHint(c, { projectId: existing.projectId });
    return c.json(toProjectAssetImageDto(inserted), 201);
  });

  app.patch("/:id/images/:imageId", async (c) => {
    const projectAssetId = c.req.param("id");
    const imageId = c.req.param("imageId");
    const existing = await db.query.projectAssetImages.findFirst({
      where: and(
        eq(projectAssetImages.id, imageId),
        eq(projectAssetImages.projectAssetId, projectAssetId)
      ),
    });
    if (!existing) return c.json({ error: "Project asset image not found" }, 404);

    const parsed = updateProjectAssetImageSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    if (parsed.data.isDefault === true) {
      await db
        .update(projectAssetImages)
        .set({ isDefault: false })
        .where(eq(projectAssetImages.projectAssetId, projectAssetId));
    }

    const updated = {
      label: parsed.data.label ?? existing.label,
      isDefault: parsed.data.isDefault ?? existing.isDefault,
    };
    await db
      .update(projectAssetImages)
      .set(updated)
      .where(eq(projectAssetImages.id, imageId));

    const parentAsset = await db.query.projectAssets.findFirst({
      where: eq(projectAssets.id, projectAssetId),
    });
    if (parentAsset) {
      setDataEventHint(c, { projectId: parentAsset.projectId });
    }
    return c.json(toProjectAssetImageDto({ ...existing, ...updated }));
  });

  app.delete("/:id/images/:imageId", async (c) => {
    const projectAssetId = c.req.param("id");
    const imageId = c.req.param("imageId");
    const existing = await db.query.projectAssetImages.findFirst({
      where: and(
        eq(projectAssetImages.id, imageId),
        eq(projectAssetImages.projectAssetId, projectAssetId)
      ),
    });
    if (!existing) return c.json({ error: "Project asset image not found" }, 404);

    await db
      .delete(projectAssetImages)
      .where(eq(projectAssetImages.id, imageId));

    if (existing.isDefault) {
      const remaining = await db
        .select()
        .from(projectAssetImages)
        .where(eq(projectAssetImages.projectAssetId, projectAssetId))
        .orderBy(asc(projectAssetImages.createdAt));
      const next = remaining[remaining.length - 1];
      if (next) {
        await db
          .update(projectAssetImages)
          .set({ isDefault: true })
          .where(eq(projectAssetImages.id, next.id));
      }
    }

    const parentAsset = await db.query.projectAssets.findFirst({
      where: eq(projectAssets.id, projectAssetId),
    });
    if (parentAsset) {
      setDataEventHint(c, { projectId: parentAsset.projectId });
    }
    return c.json({ ok: true });
  });

  return app;
}
