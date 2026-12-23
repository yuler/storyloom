import { ShotModeSchema } from "@storyloom/shared";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { episodes, shots } from "../db/schema";
import { newId, nowIso } from "../lib/ids";

const createShotSchema = z.object({
  id: z.string().trim().min(1).optional(),
  episodeId: z.string().min(1),
  sortOrder: z.number().int().optional(),
  name: z.string().trim().min(1).optional(),
  imagePrompt: z.string().optional().default(""),
  prompt: z.string().optional().default(""),
  subtitle: z.string().optional().default(""),
  mode: ShotModeSchema.optional().default("t2v"),
  modeManual: z.boolean().optional().default(false),
  seed: z.number().int().optional(),
  length: z.number().int().positive().nullable().optional(),
});

const updateShotSchema = z.object({
  sortOrder: z.number().int().optional(),
  name: z.string().trim().min(1).optional(),
  imagePrompt: z.string().optional(),
  prompt: z.string().optional(),
  subtitle: z.string().optional(),
  mode: ShotModeSchema.optional(),
  modeManual: z.boolean().optional(),
  seed: z.number().int().optional(),
  length: z.number().int().positive().nullable().optional(),
});

const reorderShotsSchema = z.object({
  episodeId: z.string().min(1),
  shotIds: z.array(z.string().min(1)),
});

export function createShotsRoutes(db: AppDb) {
  const app = new Hono();

  app.get("/", async (c) => {
    const episodeId = c.req.query("episodeId");
    if (!episodeId) {
      return c.json({ error: "Query parameter 'episodeId' is required" }, 400);
    }
    const rows = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, episodeId))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    return c.json(rows);
  });

  app.put("/order", async (c) => {
    const parsed = reorderShotsSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const { episodeId, shotIds } = parsed.data;
    const now = nowIso();
    for (let i = 0; i < shotIds.length; i++) {
      await db
        .update(shots)
        .set({ sortOrder: i, updatedAt: now })
        .where(eq(shots.id, shotIds[i]));
    }
    const rows = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, episodeId))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    return c.json(rows);
  });

  app.post("/", async (c) => {
    const parsed = createShotSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const ep = await db.query.episodes.findFirst({
      where: eq(episodes.id, parsed.data.episodeId),
    });
    if (!ep) return c.json({ error: "Episode not found" }, 404);

    const existingShots = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, parsed.data.episodeId));

    const now = nowIso();
    const id = parsed.data.id ?? newId("sht");
    const name =
      parsed.data.name ??
      `分镜 ${String(existingShots.length + 1).padStart(2, "0")}`;
    const seed =
      parsed.data.seed ?? Math.floor(1000 + Math.random() * 9000);

    const nextSortOrder =
      parsed.data.sortOrder ??
      (existingShots.length > 0
        ? Math.max(...existingShots.map((s) => s.sortOrder)) + 1
        : 0);

    const row = {
      id,
      episodeId: parsed.data.episodeId,
      sortOrder: nextSortOrder,
      name,
      imagePrompt: parsed.data.imagePrompt,
      prompt: parsed.data.prompt,
      subtitle: parsed.data.subtitle,
      mode: parsed.data.mode,
      modeManual: parsed.data.modeManual,
      seed,
      length: parsed.data.length ?? null,
      createdAt: now,
      updatedAt: now,
    };

    await db.insert(shots).values(row);
    return c.json(row, 201);
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.shots.findFirst({
      where: eq(shots.id, id),
    });
    if (!existing) return c.json({ error: "Shot not found" }, 404);

    const parsed = updateShotSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const updated = {
      ...parsed.data,
      updatedAt: nowIso(),
    };
    await db.update(shots).set(updated).where(eq(shots.id, id));
    const row = await db.query.shots.findFirst({ where: eq(shots.id, id) });
    return c.json(row);
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.shots.findFirst({
      where: eq(shots.id, id),
    });
    if (!existing) return c.json({ error: "Shot not found" }, 404);
    await db.delete(shots).where(eq(shots.id, id));
    return c.json({ ok: true });
  });

  return app;
}
