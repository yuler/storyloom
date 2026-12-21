import {
  CanvasDataSchema,
  EpisodeStoryboardSchema,
  StitchEpisodeRequestSchema,
  StoryboardModeStrategySchema,
  VideoDefaultsSchema,
  type EpisodeExport,
  type EpisodeStoryboard,
} from "@storyloom/shared";
import { asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { characters, episodes, projects, shots } from "../db/schema";
import { DeepSeekConfigError } from "../lib/deepseek";
import { generateEpisodeStoryboard } from "../lib/deepseekStoryboard";
import { generateEpisodeSubtitles } from "../lib/deepseekSubtitles";
import { nowIso, parseJson } from "../lib/ids";
import { orderEpisodeShots, stitchEpisode } from "../lib/stitch";

const updateEpisodeSchema = z.object({
  name: z.string().trim().min(1).optional(),
  sortOrder: z.number().int().optional(),
  defaults: VideoDefaultsSchema.optional(),
});

const generateStoryboardSchema = z.object({
  story: z.string().trim().min(1, "请输入故事概要"),
  durationSec: z.coerce.number().positive().max(600).default(30),
  shotCount: z.coerce.number().int().positive().max(30).nullable().optional(),
  modeStrategy: StoryboardModeStrategySchema.optional().default("auto"),
  characterIds: z.array(z.string()).optional().default([]),
  styleHint: z.string().optional().default(""),
});

function toEpisodeDto(
  row: typeof episodes.$inferSelect,
  shotRows?: Array<typeof shots.$inferSelect>
) {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    sortOrder: row.sortOrder,
    defaults: parseJson(row.defaultsJson, {}),
    canvas: parseJson(row.canvasJson, { nodes: [], edges: [] }),
    storyboard: row.storyboardJson
      ? parseJson<EpisodeStoryboard | null>(row.storyboardJson, null)
      : null,
    lastExport: row.lastExportJson
      ? parseJson<EpisodeExport | null>(row.lastExportJson, null)
      : null,
    ...(shotRows ? { shots: shotRows } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createEpisodesRoutes(db: AppDb, fetchImpl?: typeof fetch) {
  const app = new Hono();

  app.get("/:id", async (c) => {
    const id = c.req.param("id");
    const row = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!row) return c.json({ error: "Episode not found" }, 404);
    const shotRows = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, id))
      .orderBy(asc(shots.createdAt));
    return c.json(toEpisodeDto(row, shotRows));
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const parsed = updateEpisodeSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const updated = {
      name: parsed.data.name ?? existing.name,
      sortOrder: parsed.data.sortOrder ?? existing.sortOrder,
      defaultsJson:
        parsed.data.defaults !== undefined
          ? JSON.stringify(parsed.data.defaults)
          : existing.defaultsJson,
      updatedAt: nowIso(),
    };
    await db.update(episodes).set(updated).where(eq(episodes.id, id));
    return c.json(toEpisodeDto({ ...existing, ...updated }));
  });

  app.put("/:id/canvas", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const parsed = CanvasDataSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const updatedAt = nowIso();
    await db
      .update(episodes)
      .set({
        canvasJson: JSON.stringify(parsed.data),
        updatedAt,
      })
      .where(eq(episodes.id, id));

    return c.json({ ok: true, updatedAt });
  });

  app.put("/:id/storyboard", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const parsed = EpisodeStoryboardSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const updatedAt = nowIso();
    const storyboard: EpisodeStoryboard = {
      ...parsed.data,
      updatedAt,
    };

    await db
      .update(episodes)
      .set({
        storyboardJson: JSON.stringify(storyboard),
        updatedAt,
      })
      .where(eq(episodes.id, id));

    return c.json(storyboard);
  });

  app.post("/:id/storyboard/generate", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const parsed = generateStoryboardSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, existing.projectId),
    });

    const uniqueCharIds = Array.from(new Set(parsed.data.characterIds));
    const charRows =
      uniqueCharIds.length > 0
        ? await db
            .select()
            .from(characters)
            .where(inArray(characters.id, uniqueCharIds))
        : [];

    try {
      const generatedShots = await generateEpisodeStoryboard(
        {
          story: parsed.data.story,
          durationSec: parsed.data.durationSec,
          shotCount: parsed.data.shotCount ?? null,
          modeStrategy: parsed.data.modeStrategy,
          stylePrefix: project?.stylePrefix ?? "",
          styleSuffix: project?.styleSuffix ?? "",
          styleHint: parsed.data.styleHint,
          characters: charRows.map((ch) => ({
            id: ch.id,
            name: ch.name,
            description: ch.description,
            outfit: ch.outfit,
          })),
        },
        fetchImpl
      );

      const prevStoryboard = existing.storyboardJson
        ? EpisodeStoryboardSchema.safeParse(JSON.parse(existing.storyboardJson))
        : null;
      const updatedAt = nowIso();
      const storyboard: EpisodeStoryboard = {
        story: parsed.data.story,
        durationSec: parsed.data.durationSec,
        shotCount: parsed.data.shotCount ?? null,
        modeStrategy: parsed.data.modeStrategy,
        characterIds: charRows.map((ch) => ch.id),
        characterImageMap: prevStoryboard?.success
          ? prevStoryboard.data.characterImageMap
          : {},
        styleHint: parsed.data.styleHint,
        shots: generatedShots,
        updatedAt,
      };

      await db
        .update(episodes)
        .set({
          storyboardJson: JSON.stringify(storyboard),
          updatedAt,
        })
        .where(eq(episodes.id, id));

      return c.json(storyboard);
    } catch (err) {
      if (err instanceof DeepSeekConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message =
        err instanceof Error ? err.message : "DeepSeek 分镜生成失败";
      return c.json({ error: message }, 502);
    }
  });

  app.post("/:id/subtitles/generate", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const shotRows = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, id))
      .orderBy(asc(shots.createdAt));
    if (shotRows.length === 0) {
      return c.json({ error: "当前分集还没有分镜" }, 400);
    }

    const storyboard = existing.storyboardJson
      ? parseJson<EpisodeStoryboard | null>(existing.storyboardJson, null)
      : null;
    const orderedShots = orderEpisodeShots(shotRows, storyboard);
    const sbShotBySyncedId = new Map(
      (storyboard?.shots ?? [])
        .filter((s) => s.syncedShotId)
        .map((s) => [s.syncedShotId!, s])
    );

    const charIds = storyboard?.characterIds ?? [];
    const charRows =
      charIds.length > 0
        ? await db
            .select()
            .from(characters)
            .where(inArray(characters.id, charIds))
        : [];

    try {
      const generated = await generateEpisodeSubtitles(
        {
          episodeName: existing.name,
          story: storyboard?.story ?? "",
          characterNames: charRows.map((ch) => ch.name),
          shots: orderedShots.map((s, idx) => {
            const sb = sbShotBySyncedId.get(s.id);
            const dur =
              sb?.durationSec ??
              (s.length ? Math.round((s.length / 24) * 10) / 10 : 4);
            return {
              shotId: s.id,
              order: idx + 1,
              name: s.name,
              prompt: s.prompt,
              durationSec: dur,
            };
          }),
        },
        fetchImpl
      );

      const now = nowIso();
      for (const item of generated) {
        await db
          .update(shots)
          .set({ subtitle: item.subtitle, updatedAt: now })
          .where(eq(shots.id, item.shotId));
      }

      return c.json({ subtitles: generated });
    } catch (err) {
      if (err instanceof DeepSeekConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message =
        err instanceof Error ? err.message : "DeepSeek 字幕生成失败";
      return c.json({ error: message }, 502);
    }
  });

  app.post("/:id/stitch", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const body = await c.req.json().catch(() => ({}));
    const parsed = StitchEpisodeRequestSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    try {
      const result = await stitchEpisode(db, id, parsed.data);
      return c.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "视频合成失败";
      const status = message.includes("没有可合成") ? 400 : 500;
      return c.json({ error: message }, status);
    }
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);
    await db.delete(episodes).where(eq(episodes.id, id));
    return c.json({ ok: true });
  });

  return app;
}
