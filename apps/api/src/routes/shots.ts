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
  name: z.string().trim().min(1).optional(),
  prompt: z.string().optional().default(""),
  subtitle: z.string().optional().default(""),
  mode: ShotModeSchema.optional().default("t2v"),
  modeManual: z.boolean().optional().default(false),
  seed: z.number().int().optional(),
  length: z.number().int().positive().nullable().optional(),
});

const updateShotSchema = z.object({
  name: z.string().trim().min(1).optional(),
  prompt: z.string().optional(),
  subtitle: z.string().optional(),
  mode: ShotModeSchema.optional(),
  modeManual: z.boolean().optional(),
  seed: z.number().int().optional(),
  length: z.number().int().positive().nullable().optional(),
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
      .orderBy(asc(shots.createdAt));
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

    const row = {
      id,
      episodeId: parsed.data.episodeId,
      name,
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
