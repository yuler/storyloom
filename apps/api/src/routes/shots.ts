import {
  getFirstKeyframePrompt,
  normalizeShotKeyframePrompts,
  orderEpisodeShots,
  resolveDefaults,
  ShotKeyframePromptSchema,
  ShotModeSchema,
  ShotReviewStatusSchema,
  ShotRefineRequestSchema,
  type EpisodeStoryboard,
  type ShotReviewStatus,
} from "@storyloom/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { characters, episodes, generations, projects, scenes, shots } from "../db/schema";
import { extractShotLastFrame } from "../lib/extractLastFrame";
import { newId, nowIso, parseJson } from "../lib/ids";
import { setDataEventHint } from "../lib/events";
import { ensureDefaultScene, listEpisodeScenes } from "../lib/sceneCanvas";
import { setCanvasActiveVersionForShot } from "../lib/shotCanvasSync";
import { refineShotContent } from "../lib/shotRefine";
import { parseShotKeyframePrompts, toShotDto } from "../lib/storyboardSync";
import { TextModelConfigError } from "../lib/textModel";

const createShotSchema = z.object({
  id: z.string().trim().min(1).optional(),
  episodeId: z.string().min(1),
  sceneId: z.string().min(1).optional(),
  sortOrder: z.number().int().optional(),
  name: z.string().trim().min(1).optional(),
  imagePrompt: z.string().optional().default(""),
  keyframePrompts: z.array(ShotKeyframePromptSchema).optional(),
  projectAssetIds: z.array(z.string()).optional().default([]),
  prompt: z.string().optional().default(""),
  subtitle: z.string().optional().default(""),
  mode: ShotModeSchema.optional().default("t2v"),
  modeManual: z.boolean().optional().default(false),
  seed: z.number().int().optional(),
  seedLocked: z.boolean().optional().default(false),
  continueFromPrev: z.boolean().optional().default(false),
  length: z.number().int().positive().nullable().optional(),
  reviewStatus: ShotReviewStatusSchema.optional().default("unreviewed"),
  reviewNote: z.string().optional().default(""),
});

const updateShotSchema = z.object({
  sceneId: z.string().min(1).optional(),
  sortOrder: z.number().int().optional(),
  name: z.string().trim().min(1).optional(),
  imagePrompt: z.string().optional(),
  keyframePrompts: z.array(ShotKeyframePromptSchema).optional(),
  projectAssetIds: z.array(z.string()).optional(),
  prompt: z.string().optional(),
  subtitle: z.string().optional(),
  mode: ShotModeSchema.optional(),
  modeManual: z.boolean().optional(),
  seed: z.number().int().optional(),
  seedLocked: z.boolean().optional(),
  continueFromPrev: z.boolean().optional(),
  length: z.number().int().positive().nullable().optional(),
  reviewStatus: ShotReviewStatusSchema.optional(),
  reviewNote: z.string().optional(),
  touchReview: z.boolean().optional(),
});

const acceptVersionSchema = z.object({
  generationId: z.string().min(1).optional(),
  discardOthers: z.boolean().optional().default(true),
});

const extractLastFrameSchema = z.object({
  action: z
    .enum(["attach_next", "create_next", "extract_only"])
    .optional()
    .default("attach_next"),
  generationId: z.string().min(1).optional(),
  targetShotId: z.string().min(1).optional(),
});

const reorderShotsSchema = z.object({
  episodeId: z.string().min(1),
  shotIds: z.array(z.string().min(1)),
});

export function createShotsRoutes(
  db: AppDb,
  fetchImpl: typeof fetch = fetch
) {
  const app = new Hono();

  app.get("/", async (c) => {
    const episodeId = c.req.query("episodeId");
    const sceneId = c.req.query("sceneId");
    if (!episodeId && !sceneId) {
      return c.json(
        { error: "Query parameter 'episodeId' or 'sceneId' is required" },
        400
      );
    }
    const whereClause =
      episodeId && sceneId
        ? and(eq(shots.episodeId, episodeId), eq(shots.sceneId, sceneId))
        : sceneId
          ? eq(shots.sceneId, sceneId)
          : eq(shots.episodeId, episodeId!);
    const rows = await db
      .select()
      .from(shots)
      .where(whereClause)
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    if (episodeId && !sceneId) {
      const sceneRows = await listEpisodeScenes(db, episodeId);
      const ordered = orderEpisodeShots(rows, { scenes: sceneRows });
      return c.json(ordered.map(toShotDto));
    }
    return c.json(rows.map(toShotDto));
  });

  app.put("/order", async (c) => {
    const parsed = reorderShotsSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const { episodeId, shotIds } = parsed.data;
    setDataEventHint(c, { episodeId });
    const now = nowIso();
    for (let i = 0; i < shotIds.length; i++) {
      await db
        .update(shots)
        .set({ sortOrder: i, updatedAt: now })
        .where(and(eq(shots.id, shotIds[i]), eq(shots.episodeId, episodeId)));
    }
    const rows = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, episodeId))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    const sceneRows = await listEpisodeScenes(db, episodeId);
    const ordered = orderEpisodeShots(rows, { scenes: sceneRows });
    return c.json(ordered.map(toShotDto));
  });

  app.post("/", async (c) => {
    const parsed = createShotSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const ep = await db.query.episodes.findFirst({
      where: eq(episodes.id, parsed.data.episodeId),
    });
    if (!ep) return c.json({ error: "Episode not found" }, 404);
    setDataEventHint(c, { episodeId: ep.id });

    let resolvedSceneId = parsed.data.sceneId;
    if (resolvedSceneId) {
      const targetScene = await db.query.scenes.findFirst({
        where: and(
          eq(scenes.id, resolvedSceneId),
          eq(scenes.episodeId, ep.id)
        ),
      });
      if (!targetScene) return c.json({ error: "Scene not found" }, 404);
    } else {
      const defaultScene = await ensureDefaultScene(db, ep.id, ep.canvasJson);
      resolvedSceneId = defaultScene.id;
    }

    const existingShots = await db
      .select()
      .from(shots)
      .where(eq(shots.sceneId, resolvedSceneId));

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

    const normalizedKeyframes = normalizeShotKeyframePrompts({
      imagePrompt: parsed.data.imagePrompt,
      keyframePrompts: parsed.data.keyframePrompts,
      mode: parsed.data.mode,
    });
    const row = {
      id,
      episodeId: parsed.data.episodeId,
      sceneId: resolvedSceneId,
      sortOrder: nextSortOrder,
      name,
      imagePrompt: getFirstKeyframePrompt(
        normalizedKeyframes,
        parsed.data.imagePrompt
      ),
      keyframePromptsJson: JSON.stringify(normalizedKeyframes),
      projectAssetIdsJson: JSON.stringify(
        Array.from(new Set(parsed.data.projectAssetIds))
      ),
      prompt: parsed.data.prompt,
      subtitle: parsed.data.subtitle,
      mode: parsed.data.mode,
      modeManual: parsed.data.modeManual,
      seed,
      seedLocked: parsed.data.seedLocked,
      continueFromPrev: parsed.data.continueFromPrev,
      length: parsed.data.length ?? null,
      reviewStatus: parsed.data.reviewStatus,
      reviewNote: parsed.data.reviewNote,
      reviewUpdatedAt:
        parsed.data.reviewStatus !== "unreviewed" ? now : null,
      createdAt: now,
      updatedAt: now,
    };

    await db.insert(shots).values(row);
    return c.json(toShotDto(row), 201);
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.shots.findFirst({
      where: eq(shots.id, id),
    });
    if (!existing) return c.json({ error: "Shot not found" }, 404);

    const parsed = updateShotSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const { keyframePrompts, projectAssetIds, touchReview, ...restData } =
      parsed.data;
    if (restData.sceneId) {
      const targetScene = await db.query.scenes.findFirst({
        where: and(
          eq(scenes.id, restData.sceneId),
          eq(scenes.episodeId, existing.episodeId)
        ),
      });
      if (!targetScene) {
        return c.json({ error: "Scene not found in this episode" }, 400);
      }
    }
    const nextMode = parsed.data.mode ?? existing.mode;
    const now = nowIso();
    const updated: Partial<typeof shots.$inferInsert> = {
      ...restData,
      updatedAt: now,
    };
    if (parsed.data.reviewStatus !== undefined || touchReview) {
      updated.reviewUpdatedAt = now;
    }
    if (projectAssetIds !== undefined) {
      updated.projectAssetIdsJson = JSON.stringify(
        Array.from(new Set(projectAssetIds))
      );
    }

    if (keyframePrompts !== undefined) {
      const normalized = normalizeShotKeyframePrompts({
        imagePrompt: parsed.data.imagePrompt ?? existing.imagePrompt,
        keyframePrompts,
        mode: nextMode,
      });
      updated.keyframePromptsJson = JSON.stringify(normalized);
      updated.imagePrompt = getFirstKeyframePrompt(
        normalized,
        parsed.data.imagePrompt ?? ""
      );
    } else if (parsed.data.imagePrompt !== undefined) {
      const currentKeyframes = parseShotKeyframePrompts(existing);
      const nextKeyframes = normalizeShotKeyframePrompts({
        imagePrompt: parsed.data.imagePrompt,
        keyframePrompts: currentKeyframes.map((kf) =>
          kf.role === "first" ? { ...kf, prompt: parsed.data.imagePrompt! } : kf
        ),
        mode: nextMode,
      });
      updated.keyframePromptsJson = JSON.stringify(nextKeyframes);
    }

    await db.update(shots).set(updated).where(eq(shots.id, id));
    setDataEventHint(c, { episodeId: existing.episodeId, shotId: id });
    const row = await db.query.shots.findFirst({ where: eq(shots.id, id) });
    return c.json(row ? toShotDto(row) : null);
  });

  app.post("/:id/refine", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.shots.findFirst({
      where: eq(shots.id, id),
    });
    if (!existing) return c.json({ error: "Shot not found" }, 404);

    const parsed = ShotRefineRequestSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const ep = await db.query.episodes.findFirst({
      where: eq(episodes.id, existing.episodeId),
    });
    const project = ep
      ? await db.query.projects.findFirst({ where: eq(projects.id, ep.projectId) })
      : null;
    const storyboard = ep?.storyboardJson
      ? parseJson<EpisodeStoryboard | null>(ep.storyboardJson, null)
      : null;
    const matchedPlan = storyboard?.shots.find((s) => s.syncedShotId === id);

    const charIds =
      matchedPlan?.characterIds.length
        ? matchedPlan.characterIds
        : storyboard?.characterIds ?? [];
    const charRows =
      charIds.length > 0
        ? await db.select().from(characters).where(inArray(characters.id, charIds))
        : [];

    const durationSec = existing.length
      ? Math.round((existing.length / 24) * 10) / 10
      : matchedPlan?.durationSec ?? 4;

    const styleHint = [
      project?.stylePrefix?.trim(),
      storyboard?.styleHint?.trim(),
      project?.styleSuffix?.trim(),
    ]
      .filter(Boolean)
      .join("；");
    const resolvedDefaults = resolveDefaults(
      { defaults: parseJson(project?.defaultsJson ?? "{}", {}) },
      { defaults: parseJson(ep?.defaultsJson ?? "{}", {}) }
    );

    try {
      const refined = await refineShotContent(
        {
          target: parsed.data.target,
          instruction: parsed.data.instruction,
          keyframeStrategy: storyboard?.keyframeStrategy ?? "balanced",
          title: existing.name,
          durationSec,
          mode: existing.mode as "i2v" | "ref2va" | "t2v",
          imagePrompt: existing.imagePrompt,
          keyframePrompts: parseShotKeyframePrompts(existing),
          videoPrompt: existing.prompt,
          subtitle: existing.subtitle,
          story: storyboard?.story,
          styleHint,
          aspectRatio: {
            width: resolvedDefaults.width,
            height: resolvedDefaults.height,
          },
          characters: charRows.map((ch) => ({
            id: ch.id,
            name: ch.name,
            summary: ch.summary,
            description: ch.description,
            voiceProfile: ch.voiceProfile,
          })),
        },
        fetchImpl
      );

      const now = nowIso();
      const patch: Partial<typeof shots.$inferInsert> = { updatedAt: now };
      if (refined.keyframePrompts !== undefined) {
        const normalized = normalizeShotKeyframePrompts({
          imagePrompt: refined.imagePrompt ?? existing.imagePrompt,
          keyframePrompts: refined.keyframePrompts,
          mode: existing.mode,
        });
        patch.keyframePromptsJson = JSON.stringify(normalized);
        patch.imagePrompt = getFirstKeyframePrompt(
          normalized,
          refined.imagePrompt ?? ""
        );
      } else if (refined.imagePrompt !== undefined) {
        patch.imagePrompt = refined.imagePrompt;
        const currentKeyframes = parseShotKeyframePrompts(existing);
        const nextKeyframes = normalizeShotKeyframePrompts({
          imagePrompt: refined.imagePrompt,
          keyframePrompts: currentKeyframes.map((kf) =>
            kf.role === "first" ? { ...kf, prompt: refined.imagePrompt! } : kf
          ),
          mode: existing.mode,
        });
        patch.keyframePromptsJson = JSON.stringify(nextKeyframes);
      }
      if (refined.videoPrompt !== undefined) {
        patch.prompt = refined.videoPrompt;
      }
      if (refined.subtitle !== undefined) {
        patch.subtitle = refined.subtitle;
      }

      await db.update(shots).set(patch).where(eq(shots.id, id));

      if (ep && storyboard && matchedPlan) {
        const nextStoryboard: EpisodeStoryboard = {
          ...storyboard,
          updatedAt: now,
          shots: storyboard.shots.map((s) =>
            s.syncedShotId === id
              ? {
                  ...s,
                  imagePrompt: refined.imagePrompt ?? s.imagePrompt,
                  videoPrompt: refined.videoPrompt ?? s.videoPrompt,
                  subtitle: refined.subtitle ?? s.subtitle,
                }
              : s
          ),
        };
        await db
          .update(episodes)
          .set({ storyboardJson: JSON.stringify(nextStoryboard), updatedAt: now })
          .where(eq(episodes.id, ep.id));
      }

      const row = await db.query.shots.findFirst({ where: eq(shots.id, id) });
      return c.json({ shot: row ? toShotDto(row) : null, refined });
    } catch (err) {
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message = err instanceof Error ? err.message : "单镜 AI 优化失败";
      return c.json({ error: message }, 502);
    }
  });

  app.post("/:id/extract-last-frame", async (c) => {
    const id = c.req.param("id");
    const parsed = extractLastFrameSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    try {
      const result = await extractShotLastFrame(db, {
        shotId: id,
        action: parsed.data.action,
        generationId: parsed.data.generationId,
        targetShotId: parsed.data.targetShotId,
      });
      if (result.targetShot?.episodeId) {
        setDataEventHint(c, {
          episodeId: result.targetShot.episodeId,
          shotId: id,
        });
      }
      return c.json(result, result.createdShot ? 201 : 200);
    } catch (err) {
      const message = err instanceof Error ? err.message : "提取尾帧失败";
      const status = message.includes("not found") ? 404 : 400;
      return c.json({ error: message }, status);
    }
  });

  app.post("/:id/accept-version", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.shots.findFirst({
      where: eq(shots.id, id),
    });
    if (!existing) return c.json({ error: "Shot not found" }, 404);

    const parsed = acceptVersionSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const shotGens = await db
      .select()
      .from(generations)
      .where(eq(generations.shotId, id))
      .orderBy(asc(generations.createdAt));

    const target = parsed.data.generationId
      ? shotGens.find((g) => g.id === parsed.data.generationId)
      : [...shotGens]
          .reverse()
          .find((g) => g.status === "done" && !g.discardedAt);
    if (!target) {
      return c.json({ error: "没有可采纳的视频版本" }, 400);
    }

    const now = nowIso();
    if (target.discardedAt) {
      await db
        .update(generations)
        .set({ discardedAt: null })
        .where(eq(generations.id, target.id));
    }

    let discardedCount = 0;
    if (parsed.data.discardOthers) {
      const toDiscard = shotGens.filter(
        (g) =>
          g.id !== target.id &&
          !g.discardedAt &&
          g.status !== "running" &&
          g.status !== "queued"
      );
      if (toDiscard.length > 0) {
        await db
          .update(generations)
          .set({ discardedAt: now })
          .where(
            inArray(
              generations.id,
              toDiscard.map((g) => g.id)
            )
          );
        discardedCount = toDiscard.length;
      }
    }

    await db
      .update(shots)
      .set({
        reviewStatus: "ok" as ShotReviewStatus,
        reviewUpdatedAt: now,
        updatedAt: now,
      })
      .where(eq(shots.id, id));

    await setCanvasActiveVersionForShot(db, existing.episodeId, id, target.id);
    setDataEventHint(c, {
      resources: ["shots", "episodes", "generations"],
      episodeId: existing.episodeId,
      shotId: id,
    });

    const updatedRow = await db.query.shots.findFirst({
      where: eq(shots.id, id),
    });
    return c.json({
      shot: updatedRow ? toShotDto(updatedRow) : null,
      activeGenerationId: target.id,
      discardedCount,
    });
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.shots.findFirst({
      where: eq(shots.id, id),
    });
    if (!existing) return c.json({ error: "Shot not found" }, 404);
    await db.delete(shots).where(eq(shots.id, id));
    setDataEventHint(c, { episodeId: existing.episodeId, shotId: id });
    return c.json({ ok: true });
  });

  return app;
}
