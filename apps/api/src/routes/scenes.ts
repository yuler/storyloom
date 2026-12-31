import {
  buildStoryboardCanvasSync,
  CanvasDataSchema,
  CharacterStylingSchema,
  findShotIdsWithManualVideo,
  remapOrphanCanvasShotIds,
  removeShotsFromCanvas,
  resolveDefaults,
  SceneTransitionSchema,
  StoryboardKeyframeStrategySchema,
  StoryboardLongTakeStrategySchema,
  StoryboardModeStrategySchema,
  type CanvasData,
  type CharacterImage,
  type EpisodeStoryboard,
  type ProjectCastMember,
  type StoryboardCharacterLike,
} from "@storyloom/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import {
  characterImages,
  characters,
  episodes,
  generations,
  projects,
  scenes,
  shots,
} from "../db/schema";
import { generateEpisodeStoryboardWithAssets } from "../lib/deepseekStoryboard";
import { setDataEventHint } from "../lib/events";
import { newId, nowIso, parseJson } from "../lib/ids";
import {
  appendNewProjectAssets,
  loadProjectAssets,
} from "../lib/projectAssets";
import {
  ensureDefaultScene,
  listEpisodeScenes,
  toSceneDto,
} from "../lib/sceneCanvas";
import { shotFieldsFromPlan, toShotDto } from "../lib/storyboardSync";
import { TextModelConfigError } from "../lib/textModel";

const createSceneSchema = z.object({
  episodeId: z.string().min(1),
  title: z.string().trim().min(1).optional(),
  summary: z.string().optional().default(""),
  location: z.string().optional().default(""),
  targetDurationSec: z.coerce.number().int().positive().nullable().optional(),
  characterIds: z.array(z.string()).optional().default([]),
  characterOutfits: z.record(CharacterStylingSchema).optional().default({}),
  projectAssetIds: z.array(z.string()).optional().default([]),
  bgmAssetId: z.string().nullable().optional(),
  bgmVolume: z.number().min(0).max(2).optional().default(0.25),
  transitionOut: SceneTransitionSchema.optional().default("none"),
});

const updateSceneSchema = z.object({
  title: z.string().trim().min(1).optional(),
  summary: z.string().optional(),
  location: z.string().optional(),
  targetDurationSec: z.coerce.number().int().positive().nullable().optional(),
  characterIds: z.array(z.string()).optional(),
  characterOutfits: z.record(CharacterStylingSchema).optional(),
  projectAssetIds: z.array(z.string()).optional(),
  bgmAssetId: z.string().nullable().optional(),
  bgmVolume: z.number().min(0).max(2).optional(),
  transitionOut: SceneTransitionSchema.optional(),
});

const reorderScenesSchema = z.object({
  episodeId: z.string().min(1),
  sceneIds: z.array(z.string().min(1)).min(1),
});

const generateSceneStoryboardSchema = z.object({
  story: z.string().trim().optional(),
  durationSec: z.coerce.number().positive().max(300).nullable().optional(),
  shotCount: z.coerce.number().int().positive().max(40).nullable().optional(),
  modeStrategy: StoryboardModeStrategySchema.optional().default("i2v"),
  keyframeStrategy: StoryboardKeyframeStrategySchema.optional(),
  longTakeStrategy: StoryboardLongTakeStrategySchema.optional().default("auto"),
  characterIds: z.array(z.string()).optional(),
  styleHint: z.string().optional().default(""),
});

export function createScenesRoutes(db: AppDb, fetchImpl?: typeof fetch) {
  const app = new Hono();

  app.get("/", async (c) => {
    const episodeId = c.req.query("episodeId");
    if (!episodeId) {
      return c.json({ error: "Query parameter 'episodeId' is required" }, 400);
    }
    const ep = await db.query.episodes.findFirst({
      where: eq(episodes.id, episodeId),
    });
    if (!ep) return c.json({ error: "Episode not found" }, 404);

    let rows = await listEpisodeScenes(db, episodeId);
    if (rows.length === 0) {
      rows = [await ensureDefaultScene(db, episodeId, ep.canvasJson)];
    }
    return c.json(rows.map(toSceneDto));
  });

  app.put("/order", async (c) => {
    const parsed = reorderScenesSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const { episodeId, sceneIds } = parsed.data;
    const ep = await db.query.episodes.findFirst({
      where: eq(episodes.id, episodeId),
    });
    if (!ep) return c.json({ error: "Episode not found" }, 404);

    setDataEventHint(c, { episodeId });
    const now = nowIso();
    for (let i = 0; i < sceneIds.length; i++) {
      await db
        .update(scenes)
        .set({ sortOrder: i, updatedAt: now })
        .where(and(eq(scenes.id, sceneIds[i]), eq(scenes.episodeId, episodeId)));
    }
    const rows = await listEpisodeScenes(db, episodeId);
    return c.json(rows.map(toSceneDto));
  });

  app.get("/:id", async (c) => {
    const id = c.req.param("id");
    const row = await db.query.scenes.findFirst({
      where: eq(scenes.id, id),
    });
    if (!row) return c.json({ error: "Scene not found" }, 404);
    const shotRows = await db
      .select()
      .from(shots)
      .where(eq(shots.sceneId, id))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    return c.json({
      ...toSceneDto(row),
      shots: shotRows.map(toShotDto),
    });
  });

  app.post("/", async (c) => {
    const parsed = createSceneSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const ep = await db.query.episodes.findFirst({
      where: eq(episodes.id, parsed.data.episodeId),
    });
    if (!ep) return c.json({ error: "Episode not found" }, 404);

    setDataEventHint(c, { episodeId: ep.id });
    const existing = await listEpisodeScenes(db, ep.id);
    const nextOrder =
      existing.length > 0
        ? Math.max(...existing.map((s) => s.sortOrder)) + 1
        : 0;
    const now = nowIso();
    const id = newId("scn");
    const title = parsed.data.title ?? `第 ${existing.length + 1} 场`;

    const row: typeof scenes.$inferInsert = {
      id,
      episodeId: ep.id,
      sortOrder: nextOrder,
      title,
      summary: parsed.data.summary,
      location: parsed.data.location,
      targetDurationSec: parsed.data.targetDurationSec ?? null,
      characterIdsJson: JSON.stringify(parsed.data.characterIds),
      characterOutfitsJson: JSON.stringify(parsed.data.characterOutfits),
      projectAssetIdsJson: JSON.stringify(parsed.data.projectAssetIds),
      canvasJson: JSON.stringify({ nodes: [], edges: [] }),
      bgmAssetId: parsed.data.bgmAssetId ?? null,
      bgmVolume: parsed.data.bgmVolume,
      transitionOut: parsed.data.transitionOut,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(scenes).values(row);
    const created = await db.query.scenes.findFirst({
      where: eq(scenes.id, id),
    });
    return c.json(toSceneDto(created!), 201);
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.scenes.findFirst({
      where: eq(scenes.id, id),
    });
    if (!existing) return c.json({ error: "Scene not found" }, 404);

    const parsed = updateSceneSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    setDataEventHint(c, { episodeId: existing.episodeId });
    const now = nowIso();
    const updated = {
      title: parsed.data.title ?? existing.title,
      summary: parsed.data.summary ?? existing.summary,
      location: parsed.data.location ?? existing.location,
      targetDurationSec:
        parsed.data.targetDurationSec !== undefined
          ? parsed.data.targetDurationSec
          : existing.targetDurationSec,
      characterIdsJson:
        parsed.data.characterIds !== undefined
          ? JSON.stringify(parsed.data.characterIds)
          : existing.characterIdsJson,
      characterOutfitsJson:
        parsed.data.characterOutfits !== undefined
          ? JSON.stringify(parsed.data.characterOutfits)
          : existing.characterOutfitsJson,
      projectAssetIdsJson:
        parsed.data.projectAssetIds !== undefined
          ? JSON.stringify(parsed.data.projectAssetIds)
          : existing.projectAssetIdsJson,
      bgmAssetId:
        parsed.data.bgmAssetId !== undefined
          ? parsed.data.bgmAssetId
          : existing.bgmAssetId,
      bgmVolume: parsed.data.bgmVolume ?? existing.bgmVolume,
      transitionOut: parsed.data.transitionOut ?? existing.transitionOut,
      updatedAt: now,
    };
    await db.update(scenes).set(updated).where(eq(scenes.id, id));
    return c.json(toSceneDto({ ...existing, ...updated }));
  });

  app.put("/:id/canvas", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.scenes.findFirst({
      where: eq(scenes.id, id),
    });
    if (!existing) return c.json({ error: "Scene not found" }, 404);

    const parsed = CanvasDataSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    setDataEventHint(c, {
      episodeId: existing.episodeId,
      resources: ["episodes"],
    });

    const shotRows = await db
      .select()
      .from(shots)
      .where(eq(shots.sceneId, id))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));

    const remapped = remapOrphanCanvasShotIds({
      shots: shotRows,
      nodes: parsed.data.nodes,
    });
    const nextCanvas: CanvasData = remapped.updated
      ? { ...parsed.data, nodes: remapped.nodes }
      : parsed.data;
    const canvasJson = JSON.stringify(nextCanvas);
    const updatedAt = nowIso();

    await db
      .update(scenes)
      .set({ canvasJson, updatedAt })
      .where(eq(scenes.id, id));

    // Keep episodes.canvasJson synced when the episode has only 1 scene.
    const allScenes = await listEpisodeScenes(db, existing.episodeId);
    if (allScenes.length <= 1) {
      await db
        .update(episodes)
        .set({ canvasJson, updatedAt })
        .where(eq(episodes.id, existing.episodeId));
    }

    return c.json({ ok: true, updatedAt });
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.scenes.findFirst({
      where: eq(scenes.id, id),
    });
    if (!existing) return c.json({ error: "Scene not found" }, 404);

    const allScenes = await listEpisodeScenes(db, existing.episodeId);
    if (allScenes.length <= 1) {
      return c.json(
        { error: "Cannot delete the last remaining scene of an episode" },
        400
      );
    }

    setDataEventHint(c, { episodeId: existing.episodeId });
    await db.delete(scenes).where(eq(scenes.id, id));
    return c.json({ ok: true, id });
  });

  app.post("/:id/storyboard/generate", async (c) => {
    const id = c.req.param("id");
    const sceneRow = await db.query.scenes.findFirst({
      where: eq(scenes.id, id),
    });
    if (!sceneRow) return c.json({ error: "Scene not found" }, 404);

    const ep = await db.query.episodes.findFirst({
      where: eq(episodes.id, sceneRow.episodeId),
    });
    if (!ep) return c.json({ error: "Episode not found" }, 404);

    const parsed = generateSceneStoryboardSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    setDataEventHint(c, { episodeId: ep.id });

    const allScenes = await listEpisodeScenes(db, ep.id);
    const sceneIdx = allScenes.findIndex((s) => s.id === id);
    const prevScene = sceneIdx > 0 ? allScenes[sceneIdx - 1] : null;

    const rawStory = (parsed.data.story ?? sceneRow.summary).trim();
    if (!rawStory) {
      return c.json(
        { error: "请先填写本场剧情梗概（summary）或传入 story" },
        400
      );
    }

    const contextualStory = [
      sceneRow.location ? `【本场地点与时间】${sceneRow.location}` : null,
      prevScene?.summary
        ? `【上一场结尾衔接】${prevScene.title}：${prevScene.summary.slice(-260)}`
        : null,
      `【本场剧情（${sceneRow.title}）】\n${rawStory}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, ep.projectId),
    });
    const projectCast = project
      ? parseJson<ProjectCastMember[]>(project.castJson, [])
      : [];

    const sceneCharIds = parseJson<string[]>(sceneRow.characterIdsJson, []);
    const targetCharIds =
      parsed.data.characterIds && parsed.data.characterIds.length > 0
        ? parsed.data.characterIds
        : sceneCharIds.length > 0
          ? sceneCharIds
          : projectCast.map((m) => m.characterId);

    const charRows =
      targetCharIds.length > 0
        ? await db
            .select()
            .from(characters)
            .where(inArray(characters.id, targetCharIds))
        : [];
    const charImgRows =
      charRows.length > 0
        ? await db
            .select()
            .from(characterImages)
            .where(
              inArray(
                characterImages.characterId,
                charRows.map((ch) => ch.id)
              )
            )
        : [];
    const imgsByChar = new Map<string, CharacterImage[]>();
    for (const img of charImgRows) {
      imgsByChar.set(img.characterId, [
        ...(imgsByChar.get(img.characterId) ?? []),
        img as unknown as CharacterImage,
      ]);
    }

    const existingProjectAssets = await loadProjectAssets(db, ep.projectId);
    const resolvedDefaults = resolveDefaults(
      { defaults: parseJson(project?.defaultsJson ?? "{}", {}) },
      { defaults: parseJson(ep.defaultsJson ?? "{}", {}) }
    );
    const isLiveActionVertical =
      project?.productionPreset === "live_action_vertical";
    const effectiveModeStrategy = isLiveActionVertical
      ? "i2v"
      : parsed.data.modeStrategy;
    const effectiveKeyframeStrategy =
      parsed.data.keyframeStrategy ??
      (isLiveActionVertical ? "rich" : "balanced");

    try {
      const {
        shots: rawGeneratedShots,
        newProjectAssets,
        shotProposedAssetNames,
      } = await generateEpisodeStoryboardWithAssets(
        {
          story: contextualStory,
          projectDescription: project?.description ?? "",
          durationSec:
            parsed.data.durationSec ?? sceneRow.targetDurationSec ?? null,
          shotCount: parsed.data.shotCount ?? null,
          modeStrategy: effectiveModeStrategy,
          keyframeStrategy: effectiveKeyframeStrategy,
          longTakeStrategy: parsed.data.longTakeStrategy,
          stylePrefix: project?.stylePrefix ?? "",
          styleSuffix: project?.styleSuffix ?? "",
          styleHint: parsed.data.styleHint,
          productionPreset:
            project?.productionPreset === "live_action_vertical"
              ? "live_action_vertical"
              : "general",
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
          projectAssets: existingProjectAssets.map((a) => ({
            id: a.id,
            kind: a.kind,
            name: a.name,
            description: a.description,
          })),
        },
        fetchImpl
      );

      const { created: createdProjectAssets, idByNormalizedName } =
        await appendNewProjectAssets(db, ep.projectId, newProjectAssets);

      const generatedShots = rawGeneratedShots.map((shot, idx) => {
        const mergedIds = new Set<string>(shot.projectAssetIds ?? []);
        for (const name of shotProposedAssetNames[idx] ?? []) {
          const resolvedId = idByNormalizedName.get(name.trim().toLowerCase());
          if (resolvedId) mergedIds.add(resolvedId);
        }
        return { ...shot, projectAssetIds: Array.from(mergedIds) };
      });

      const existingCanvas = parseJson<CanvasData>(sceneRow.canvasJson, {
        nodes: [],
        edges: [],
      });
      const oldShots = await db
        .select()
        .from(shots)
        .where(eq(shots.sceneId, id))
        .orderBy(asc(shots.sortOrder), asc(shots.createdAt));

      const withVideo = new Set(
        findShotIdsWithManualVideo(existingCanvas.nodes, existingCanvas.edges)
      );
      if (oldShots.length > 0) {
        const doneRows = await db
          .select({ shotId: generations.shotId })
          .from(generations)
          .where(
            and(
              inArray(
                generations.shotId,
                oldShots.map((s) => s.id)
              ),
              eq(generations.status, "done")
            )
          );
        for (const r of doneRows) withVideo.add(r.shotId);
      }

      const keptShotIds = new Set<string>();
      const removedShotIds = new Set<string>();
      for (const s of oldShots) {
        if (withVideo.has(s.id)) keptShotIds.add(s.id);
        else removedShotIds.add(s.id);
      }
      if (removedShotIds.size > 0) {
        await db.delete(shots).where(inArray(shots.id, [...removedShotIds]));
      }

      const base =
        keptShotIds.size > 0
          ? removeShotsFromCanvas({
              nodes: existingCanvas.nodes,
              edges: existingCanvas.edges,
              shotIds: removedShotIds,
            })
          : { nodes: existingCanvas.nodes, edges: existingCanvas.edges };

      const now = nowIso();
      const keptCount = keptShotIds.size;
      const pairs: Array<{
        plan: (typeof generatedShots)[number];
        shot: typeof shots.$inferSelect;
      }> = [];
      for (let idx = 0; idx < generatedShots.length; idx++) {
        const plan = generatedShots[idx];
        const fields = shotFieldsFromPlan(plan, resolvedDefaults.fps);
        const inserted: typeof shots.$inferSelect = {
          id: newId("sht"),
          episodeId: ep.id,
          sceneId: id,
          ...fields,
          sortOrder: keptCount + idx,
          modeManual: false,
          seed: Math.floor(1000 + Math.random() * 9000),
          seedLocked: false,
          reviewStatus: "unreviewed",
          reviewNote: "",
          reviewUpdatedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        await db.insert(shots).values(inserted);
        pairs.push({ plan, shot: inserted });
      }

      const charactersById = new Map<string, StoryboardCharacterLike>(
        charRows.map((ch) => [
          ch.id,
          { id: ch.id, name: ch.name, images: imgsByChar.get(ch.id) ?? [] },
        ])
      );
      const sceneOutfits = parseJson<Record<string, { portraitImageId?: string }>>(
        sceneRow.characterOutfitsJson,
        {}
      );
      const fakeStoryboard: EpisodeStoryboard = {
        story: rawStory,
        durationSec:
          parsed.data.durationSec ?? sceneRow.targetDurationSec ?? null,
        shotCount: parsed.data.shotCount ?? null,
        modeStrategy: effectiveModeStrategy,
        keyframeStrategy: effectiveKeyframeStrategy,
        longTakeStrategy: parsed.data.longTakeStrategy,
        characterIds: charRows.map((ch) => ch.id),
        characterImageMap: {},
        characterStylingMap: sceneOutfits,
        projectAssetIds: parseJson<string[]>(sceneRow.projectAssetIdsJson, []),
        styleHint: parsed.data.styleHint,
        shots: generatedShots,
        updatedAt: now,
      };
      const syncResult = buildStoryboardCanvasSync({
        storyboard: fakeStoryboard,
        pairs,
        mode: keptShotIds.size > 0 ? "append" : "replace",
        existingNodes: base.nodes,
        existingEdges: base.edges,
        placeByOrder: keptShotIds.size > 0,
        charactersById,
        projectCast,
      });

      const nextCanvas: CanvasData = {
        nodes: syncResult.nodes,
        edges: syncResult.edges,
        ...(existingCanvas.viewport ? { viewport: existingCanvas.viewport } : {}),
      };
      const canvasJson = JSON.stringify(nextCanvas);
      const mergedAssetIds = Array.from(
        new Set<string>([
          ...parseJson<string[]>(sceneRow.projectAssetIdsJson, []),
          ...createdProjectAssets.map((a) => a.id),
          ...generatedShots.flatMap((s) => s.projectAssetIds ?? []),
        ])
      );

      await db
        .update(scenes)
        .set({
          summary: rawStory,
          canvasJson,
          projectAssetIdsJson: JSON.stringify(mergedAssetIds),
          updatedAt: now,
        })
        .where(eq(scenes.id, id));

      if (allScenes.length <= 1) {
        await db
          .update(episodes)
          .set({ canvasJson, updatedAt: now })
          .where(eq(episodes.id, ep.id));
      }

      const updatedScene = await db.query.scenes.findFirst({
        where: eq(scenes.id, id),
      });
      const finalShots = await db
        .select()
        .from(shots)
        .where(eq(shots.sceneId, id))
        .orderBy(asc(shots.sortOrder), asc(shots.createdAt));

      return c.json({
        scene: toSceneDto(updatedScene!),
        shots: finalShots.map(toShotDto),
        newProjectAssets: createdProjectAssets,
      });
    } catch (err) {
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message =
        err instanceof Error ? err.message : "生成本场分镜失败";
      return c.json({ error: message }, 502);
    }
  });

  return app;
}
