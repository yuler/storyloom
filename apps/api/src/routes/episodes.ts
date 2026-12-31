import {
  addShotToCanvas,
  buildStoryboardCanvasSync,
  CanvasDataSchema,
  CharacterStylingSchema,
  clampMiddleFramePosition,
  collectStoryboardCharacterIds,
  EpisodeStoryboardSchema,
  findShotIdsWithManualVideo,
  FrameAnchorRoleSchema,
  remapOrphanCanvasShotIds,
  removeShotsFromCanvas,
  resolveDefaults,
  StitchEpisodeRequestSchema,
  StoryboardKeyframeStrategySchema,
  StoryboardLongTakeStrategySchema,
  StoryboardModeStrategySchema,
  StoryboardShotRefineRequestSchema,
  upsertShotImageOnCanvas,
  VideoDefaultsSchema,
  type CanvasData,
  type CharacterImage,
  type EpisodeExport,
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
import { saveUploadedFile } from "../lib/assets";
import { planEpisodeScenes } from "../lib/deepseekScenePlan";
import { generateEpisodeStoryboardWithAssets } from "../lib/deepseekStoryboard";
import { generateEpisodeSubtitles } from "../lib/deepseekSubtitles";
import { BundleError, exportEpisodeBundle } from "../lib/episodeBundle";
import { newId, nowIso, parseJson } from "../lib/ids";
import {
  ensureDefaultScene,
  listEpisodeScenes,
  toSceneDto,
} from "../lib/sceneCanvas";
import {
  appendNewProjectAssets,
  extractEpisodeProjectAssets,
  loadProjectAssets,
} from "../lib/projectAssets";
import { refineShotContent } from "../lib/shotRefine";
import { shotFieldsFromPlan, toShotDto } from "../lib/storyboardSync";
import { orderEpisodeShots, stitchEpisode } from "../lib/stitch";
import { TextModelConfigError } from "../lib/textModel";

const updateEpisodeSchema = z.object({
  name: z.string().trim().min(1).optional(),
  sortOrder: z.number().int().optional(),
  defaults: VideoDefaultsSchema.optional(),
  archived: z.boolean().optional(),
});

const generateStoryboardSchema = z.object({
  story: z.string().trim().min(1, "请输入故事概要"),
  durationSec: z.coerce.number().positive().max(600).nullable().optional(),
  shotCount: z.coerce.number().int().positive().max(50).nullable().optional(),
  modeStrategy: StoryboardModeStrategySchema.optional().default("i2v"),
  keyframeStrategy: StoryboardKeyframeStrategySchema.optional(),
  longTakeStrategy: StoryboardLongTakeStrategySchema.optional().default("auto"),
  characterIds: z.array(z.string()).optional().default([]),
  characterStylingMap: z.record(CharacterStylingSchema).optional(),
  projectAssetIds: z.array(z.string()).optional(),
  styleHint: z.string().optional().default(""),
});

const planScenesSchema = z.object({
  story: z.string().trim().min(1, "请输入整集剧本或故事大纲"),
  totalDurationSec: z.coerce.number().positive().max(1800).nullable().optional(),
  sceneCount: z.coerce.number().int().positive().max(20).nullable().optional(),
  characterIds: z.array(z.string()).optional(),
  replace: z.boolean().optional().default(true),
});

function toEpisodeDto(
  row: typeof episodes.$inferSelect,
  shotRows?: Array<typeof shots.$inferSelect>,
  sceneRows?: Array<typeof scenes.$inferSelect>
) {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    sortOrder: row.sortOrder,
    defaults: parseJson(row.defaultsJson, {}),
    canvas: parseJson(row.canvasJson, { nodes: [], edges: [] }),
    ...(sceneRows ? { scenes: sceneRows.map(toSceneDto) } : {}),
    storyboard: row.storyboardJson
      ? parseJson<EpisodeStoryboard | null>(row.storyboardJson, null)
      : null,
    lastExport: row.lastExportJson
      ? parseJson<EpisodeExport | null>(row.lastExportJson, null)
      : null,
    archivedAt: row.archivedAt,
    ...(shotRows ? { shots: shotRows.map(toShotDto) } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function reconcileCanvasWithShots(
  canvas: CanvasData,
  shotRows: Array<typeof shots.$inferSelect>
): { canvas: CanvasData; updated: boolean } {
  const remapped = remapOrphanCanvasShotIds({
    shots: shotRows,
    nodes: canvas.nodes,
  });
  if (!remapped.updated) return { canvas, updated: false };
  return {
    canvas: { ...canvas, nodes: remapped.nodes },
    updated: true,
  };
}

function nextCanvasImagePosition(
  nodes: CanvasData["nodes"]
): { x: number; y: number } {
  const BASE_X = 80;
  const BASE_Y = 80;
  const COL_STEP = 240;
  const ROW_STEP = 260;
  const MAX_PER_ROW = 4;

  if (nodes.length === 0) {
    return { x: BASE_X, y: BASE_Y };
  }

  let maxY = -Infinity;
  for (const node of nodes) {
    if (node.position.y > maxY) {
      maxY = node.position.y;
    }
  }

  const bottomRow = nodes.filter((n) => Math.abs(n.position.y - maxY) < 10);
  if (
    bottomRow.length > 0 &&
    bottomRow.length < MAX_PER_ROW &&
    bottomRow.every((n) => n.type === "image")
  ) {
    const maxX = Math.max(...bottomRow.map((n) => n.position.x));
    return { x: maxX + COL_STEP, y: maxY };
  }

  return { x: BASE_X, y: maxY + ROW_STEP };
}

export function createEpisodesRoutes(db: AppDb, fetchImpl?: typeof fetch) {
  const app = new Hono();

  app.get("/:id", async (c) => {
    const id = c.req.param("id");
    const row = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!row) return c.json({ error: "Episode not found" }, 404);
    let sceneRows = await listEpisodeScenes(db, id);
    if (sceneRows.length === 0) {
      sceneRows = [await ensureDefaultScene(db, id, row.canvasJson)];
    }
    const sceneOrderMap = new Map(sceneRows.map((s, idx) => [s.id, idx]));
    const rawShotRows = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, id))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    const shotRows =
      sceneRows.length > 1
        ? [...rawShotRows].sort((a, b) => {
            const sa = a.sceneId ? (sceneOrderMap.get(a.sceneId) ?? 9999) : 9999;
            const sb = b.sceneId ? (sceneOrderMap.get(b.sceneId) ?? 9999) : 9999;
            if (sa !== sb) return sa - sb;
            return a.sortOrder - b.sortOrder;
          })
        : rawShotRows;
    const currentCanvas = CanvasDataSchema.parse(
      parseJson<CanvasData>(row.canvasJson, { nodes: [], edges: [] })
    );
    const reconciled = reconcileCanvasWithShots(currentCanvas, shotRows);
    if (!reconciled.updated) {
      return c.json(toEpisodeDto(row, shotRows, sceneRows));
    }

    const updatedAt = nowIso();
    const canvasJson = JSON.stringify(reconciled.canvas);
    await db
      .update(episodes)
      .set({ canvasJson, updatedAt })
      .where(eq(episodes.id, id));
    if (sceneRows.length === 1) {
      await db
        .update(scenes)
        .set({ canvasJson, updatedAt })
        .where(eq(scenes.id, sceneRows[0].id));
      sceneRows = [{ ...sceneRows[0], canvasJson, updatedAt }];
    }
    return c.json(
      toEpisodeDto({ ...row, canvasJson, updatedAt }, shotRows, sceneRows)
    );
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const parsed = updateEpisodeSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const now = nowIso();
    const updated = {
      name: parsed.data.name ?? existing.name,
      sortOrder: parsed.data.sortOrder ?? existing.sortOrder,
      defaultsJson:
        parsed.data.defaults !== undefined
          ? JSON.stringify(parsed.data.defaults)
          : existing.defaultsJson,
      archivedAt:
        parsed.data.archived === undefined
          ? existing.archivedAt
          : parsed.data.archived
            ? (existing.archivedAt ?? now)
            : null,
      updatedAt: now,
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

    const shotRows = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, id))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    const reconciled = reconcileCanvasWithShots(parsed.data, shotRows);

    const updatedAt = nowIso();
    const canvasJson = JSON.stringify(reconciled.canvas);
    await db
      .update(episodes)
      .set({
        canvasJson,
        updatedAt,
      })
      .where(eq(episodes.id, id));

    // Keep default Scene 1 synced when single-scene.
    const sceneRows = await listEpisodeScenes(db, id);
    if (sceneRows.length === 1) {
      await db
        .update(scenes)
        .set({ canvasJson, updatedAt })
        .where(eq(scenes.id, sceneRows[0].id));
    }

    return c.json({ ok: true, updatedAt });
  });

  app.post("/:id/canvas/images", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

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
    const rawShotId =
      typeof body.shotId === "string" && body.shotId.trim()
        ? body.shotId.trim()
        : null;
    const rawStoryboardShotId =
      typeof body.storyboardShotId === "string" && body.storyboardShotId.trim()
        ? body.storyboardShotId.trim()
        : null;
    const parsedRole = FrameAnchorRoleSchema.safeParse(
      typeof body.frameRole === "string" ? body.frameRole.trim() : undefined
    );
    const frameRole = parsedRole.success ? parsedRole.data : "first";
    const framePosition =
      frameRole === "middle"
        ? clampMiddleFramePosition(body.framePosition, 50)
        : undefined;

    const shotRows = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, id))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    const sceneRows = await listEpisodeScenes(db, id);
    const updatedAt = nowIso();

    if (rawShotId || rawStoryboardShotId) {
      const targetShotId = rawShotId ?? rawStoryboardShotId!;
      const shotRow = shotRows.find((row) => row.id === targetShotId);
      const targetScene =
        shotRow?.sceneId
          ? sceneRows.find((s) => s.id === shotRow.sceneId) ?? null
          : sceneRows.length === 1
            ? sceneRows[0]
            : null;
      const sourceCanvasRaw = targetScene
        ? targetScene.canvasJson
        : existing.canvasJson;
      const parsedCanvas = CanvasDataSchema.parse(
        parseJson<CanvasData>(sourceCanvasRaw, { nodes: [], edges: [] })
      );
      const currentCanvas = reconcileCanvasWithShots(
        parsedCanvas,
        targetScene
          ? shotRows.filter((s) => s.sceneId === targetScene.id)
          : shotRows
      ).canvas;

      const shotLabel =
        typeof body.label === "string" && body.label.trim()
          ? body.label.trim()
          : shotRow?.name || label;

      let canvasNodes = currentCanvas.nodes;
      let canvasEdges = currentCanvas.edges;
      const hasShotNode = canvasNodes.some(
        (node) => node.type === "shot" && node.data.shotId === targetShotId
      );
      if (!hasShotNode && shotRow) {
        const added = addShotToCanvas({
          shotId: shotRow.id,
          label: shotRow.name,
          nodes: canvasNodes,
          edges: canvasEdges,
        });
        canvasNodes = added.nodes;
        canvasEdges = added.edges;
      }

      const synced = upsertShotImageOnCanvas({
        shotId: targetShotId,
        label: shotLabel,
        assetId: asset.id,
        assetUrl: asset.url,
        frameRole,
        framePosition,
        nodes: canvasNodes,
        edges: canvasEdges,
      });

      if (!synced.updated) {
        return c.json({ error: "Target shot not found in episode" }, 404);
      }

      const nextCanvas: CanvasData = {
        ...currentCanvas,
        nodes: synced.nodes,
        edges: synced.edges,
      };
      const nextCanvasJson = JSON.stringify(nextCanvas);
      if (targetScene) {
        await db
          .update(scenes)
          .set({ canvasJson: nextCanvasJson, updatedAt })
          .where(eq(scenes.id, targetScene.id));
      }
      if (!targetScene || sceneRows.length <= 1) {
        await db
          .update(episodes)
          .set({
            canvasJson: nextCanvasJson,
            updatedAt,
          })
          .where(eq(episodes.id, id));
      }

      if (shotRow && !shotRow.modeManual && shotRow.mode !== "i2v") {
        await db
          .update(shots)
          .set({ mode: "i2v", updatedAt })
          .where(eq(shots.id, shotRow.id));
      }

      return c.json({ asset, canvasUpdated: true, updatedAt }, 201);
    }

    const fallbackCanvas = reconcileCanvasWithShots(
      CanvasDataSchema.parse(
        parseJson<CanvasData>(existing.canvasJson, { nodes: [], edges: [] })
      ),
      shotRows
    ).canvas;
    const position = nextCanvasImagePosition(fallbackCanvas.nodes);
    const node = {
      id: newId("img"),
      type: "image" as const,
      position,
      data: {
        assetId: asset.id,
        assetUrl: asset.url,
        filename: asset.filename,
        label,
      },
    };

    const nextCanvas: CanvasData = {
      ...fallbackCanvas,
      nodes: [...fallbackCanvas.nodes, node],
    };
    await db
      .update(episodes)
      .set({
        canvasJson: JSON.stringify(nextCanvas),
        updatedAt,
      })
      .where(eq(episodes.id, id));

    return c.json({ asset, node, updatedAt }, 201);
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
      shots: [],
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

    const prevStoryboard = existing.storyboardJson
      ? EpisodeStoryboardSchema.safeParse(JSON.parse(existing.storyboardJson))
      : null;
    const effectiveStylingMap =
      parsed.data.characterStylingMap ??
      (prevStoryboard?.success ? prevStoryboard.data.characterStylingMap : undefined) ??
      {};
    const prevImageMap = prevStoryboard?.success
      ? prevStoryboard.data.characterImageMap
      : {};
    const prevAssetIds =
      parsed.data.projectAssetIds ??
      (prevStoryboard?.success ? prevStoryboard.data.projectAssetIds ?? [] : []);
    const prevAssetImageMap = prevStoryboard?.success
      ? prevStoryboard.data.projectAssetImageMap ?? {}
      : {};

    const existingProjectAssets = await loadProjectAssets(db, existing.projectId);
    const resolvedDefaults = resolveDefaults(
      { defaults: parseJson(project?.defaultsJson ?? "{}", {}) },
      { defaults: parseJson(existing.defaultsJson ?? "{}", {}) }
    );

    const isLiveActionVertical =
      project?.productionPreset === "live_action_vertical";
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
          story: parsed.data.story,
          projectDescription: project?.description ?? "",
          durationSec: parsed.data.durationSec ?? null,
          shotCount: parsed.data.shotCount ?? null,
          modeStrategy: parsed.data.modeStrategy,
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
        await appendNewProjectAssets(db, existing.projectId, newProjectAssets);

      const generatedShots = rawGeneratedShots.map((shot, idx) => {
        const mergedIds = new Set<string>(shot.projectAssetIds ?? []);
        for (const name of shotProposedAssetNames[idx] ?? []) {
          const resolvedId = idByNormalizedName.get(name.trim().toLowerCase());
          if (resolvedId) mergedIds.add(resolvedId);
        }
        return {
          ...shot,
          projectAssetIds: Array.from(mergedIds),
        };
      });

      const mergedEpisodeAssetIds = Array.from(
        new Set<string>([
          ...prevAssetIds,
          ...createdProjectAssets.map((a) => a.id),
          ...generatedShots.flatMap((s) => s.projectAssetIds ?? []),
        ])
      );

      const now = nowIso();
      const storyboardMeta: EpisodeStoryboard = {
        story: parsed.data.story,
        durationSec: parsed.data.durationSec ?? null,
        shotCount: parsed.data.shotCount ?? null,
        modeStrategy: parsed.data.modeStrategy,
        keyframeStrategy: effectiveKeyframeStrategy,
        longTakeStrategy: parsed.data.longTakeStrategy,
        characterIds: charRows.map((ch) => ch.id),
        characterImageMap: prevImageMap,
        characterStylingMap: effectiveStylingMap,
        projectAssetIds: mergedEpisodeAssetIds,
        projectAssetImageMap: prevAssetImageMap,
        styleHint: parsed.data.styleHint,
        shots: [],
        updatedAt: now,
      };

      const projectDefaults = project ? parseJson(project.defaultsJson, {}) : {};
      const episodeDefaults = parseJson(existing.defaultsJson, {});
      const resolved = resolveDefaults(
        { defaults: projectDefaults },
        { defaults: episodeDefaults }
      );

      const existingCanvas = parseJson<CanvasData>(existing.canvasJson, {
        nodes: [],
        edges: [],
      });
      const oldShots = await db
        .select()
        .from(shots)
        .where(eq(shots.episodeId, id))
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

      const incremental = keptShotIds.size > 0;
      const base = incremental
        ? removeShotsFromCanvas({
            nodes: existingCanvas.nodes,
            edges: existingCanvas.edges,
            shotIds: removedShotIds,
          })
        : { nodes: existingCanvas.nodes, edges: existingCanvas.edges };

      const keptShots = oldShots.filter((s) => keptShotIds.has(s.id));
      for (let i = 0; i < keptShots.length; i++) {
        await db
          .update(shots)
          .set({ sortOrder: i })
          .where(eq(shots.id, keptShots[i].id));
      }
      const orderOffset = keptShots.length;

      const createdShots: Array<typeof shots.$inferSelect> = [];
      const pairs: Array<{
        plan: EpisodeStoryboard["shots"][number];
        shot: typeof shots.$inferSelect;
      }> = [];

      const defaultScene = await ensureDefaultScene(db, id, existing.canvasJson);
      const sortedPlans = [...generatedShots].sort((a, b) => a.order - b.order);
      for (let idx = 0; idx < sortedPlans.length; idx++) {
        const plan = sortedPlans[idx];
        const f = shotFieldsFromPlan(plan, resolved.fps);
        const inserted: typeof shots.$inferSelect = {
          id: newId("sht"),
          episodeId: id,
          sceneId: defaultScene.id,
          ...f,
          sortOrder: orderOffset + idx,
          modeManual: false,
          seed: Math.floor(Math.random() * 2_000_000_000) + 1,
          seedLocked: false,
          reviewStatus: "unreviewed",
          reviewNote: "",
          reviewUpdatedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        await db.insert(shots).values(inserted);
        createdShots.push(inserted);
        pairs.push({ plan, shot: inserted });
      }

      const syncCharIds = collectStoryboardCharacterIds({
        characterIds: storyboardMeta.characterIds,
        shots: generatedShots,
      });
      const syncCharRows =
        syncCharIds.length > 0
          ? await db
              .select()
              .from(characters)
              .where(inArray(characters.id, syncCharIds))
          : [];
      const syncImageRows =
        syncCharIds.length > 0
          ? await db
              .select()
              .from(characterImages)
              .where(inArray(characterImages.characterId, syncCharIds))
              .orderBy(asc(characterImages.createdAt))
          : [];
      const syncCharsById = new Map<string, StoryboardCharacterLike>();
      for (const ch of syncCharRows) {
        syncCharsById.set(ch.id, {
          id: ch.id,
          name: ch.name,
          summary: ch.summary,
          description: ch.description,
          images: syncImageRows
            .filter((img) => img.characterId === ch.id)
            .map((img) => ({
              id: img.id,
              characterId: img.characterId,
              kind: (img.kind === "outfit"
                ? "portrait"
                : img.kind) as CharacterImage["kind"],
              label: img.label,
              assetId: img.assetId,
              assetUrl: `/api/assets/${img.assetId}/file`,
              isDefault: img.isDefault,
              createdAt: img.createdAt,
            })),
        });
      }
      const projectCast = project
        ? parseJson<ProjectCastMember[]>(project.castJson, [])
        : [];

      const { nodes, edges } = buildStoryboardCanvasSync({
        mode: incremental ? "append" : "replace",
        storyboard: { ...storyboardMeta, shots: generatedShots },
        pairs,
        existingNodes: base.nodes,
        existingEdges: base.edges,
        placeByOrder: incremental,
        charactersById: syncCharsById,
        projectCast,
      });
      const nextCanvas: CanvasData = {
        nodes,
        edges,
        ...(existingCanvas.viewport ? { viewport: existingCanvas.viewport } : {}),
      };

      await db
        .update(episodes)
        .set({
          canvasJson: JSON.stringify(nextCanvas),
          storyboardJson: JSON.stringify(storyboardMeta),
          updatedAt: now,
        })
        .where(eq(episodes.id, id));

      const allShots = await db
        .select()
        .from(shots)
        .where(eq(shots.episodeId, id))
        .orderBy(asc(shots.sortOrder), asc(shots.createdAt));

      return c.json({
        createdShots: createdShots.map(toShotDto),
        createdProjectAssets,
        keptShotIds: [...keptShotIds],
        removedShotIds: [...removedShotIds],
        episode: toEpisodeDto(
          {
            ...existing,
            canvasJson: JSON.stringify(nextCanvas),
            storyboardJson: JSON.stringify(storyboardMeta),
            updatedAt: now,
          },
          allShots
        ),
      });
    } catch (err) {
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message =
        err instanceof Error ? err.message : "AI 分镜生成失败";
      return c.json({ error: message }, 502);
    }
  });

  app.post("/:id/storyboard/extract-assets", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const rawBody = await c.req.json().catch(() => ({}));
    const bodySchema = z.object({
      story: z.string().optional(),
      styleHint: z.string().optional(),
    });
    const parsed = bodySchema.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, existing.projectId),
    });
    const prevStoryboard = existing.storyboardJson
      ? EpisodeStoryboardSchema.safeParse(JSON.parse(existing.storyboardJson))
      : null;
    const story = (
      parsed.data.story ??
      (prevStoryboard?.success ? prevStoryboard.data.story : "")
    ).trim();
    const epShots = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, id))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));

    if (!story && epShots.length === 0) {
      return c.json({ error: "请先填写故事概要或生成分镜后再提取素材" }, 400);
    }

    const existingProjectAssets = await loadProjectAssets(db, existing.projectId);
    const styleHint =
      parsed.data.styleHint ??
      (prevStoryboard?.success ? prevStoryboard.data.styleHint : "");
    const resolvedDefaults = resolveDefaults(
      { defaults: parseJson(project?.defaultsJson ?? "{}", {}) },
      { defaults: parseJson(existing.defaultsJson ?? "{}", {}) }
    );

    try {
      const extracted = await extractEpisodeProjectAssets(
        {
          story,
          projectDescription: project?.description ?? "",
          shots: epShots.map((s) => ({
            name: s.name,
            imagePrompt: s.imagePrompt,
            prompt: s.prompt,
          })),
          stylePrefix: project?.stylePrefix ?? "",
          styleSuffix: project?.styleSuffix ?? "",
          styleHint,
          aspectRatio: {
            width: resolvedDefaults.width,
            height: resolvedDefaults.height,
          },
          existingAssets: existingProjectAssets.map((a) => ({
            id: a.id,
            kind: a.kind,
            name: a.name,
            description: a.description,
          })),
        },
        fetchImpl
      );

      const { created: createdAssets } = await appendNewProjectAssets(
        db,
        existing.projectId,
        extracted.newAssets
      );

      const now = nowIso();
      const baseSb: EpisodeStoryboard = prevStoryboard?.success
        ? prevStoryboard.data
        : {
            story,
            durationSec: null,
            shotCount: null,
            modeStrategy: "i2v",
            characterIds: [],
            characterImageMap: {},
            projectAssetIds: [],
            projectAssetImageMap: {},
            styleHint,
            shots: [],
            updatedAt: now,
          };

      const nextProjectAssetIds = Array.from(
        new Set<string>([
          ...(baseSb.projectAssetIds ?? []),
          ...extracted.existingAssetIds,
          ...createdAssets.map((a) => a.id),
        ])
      );

      const nextSb: EpisodeStoryboard = {
        ...baseSb,
        story: story || baseSb.story,
        styleHint,
        projectAssetIds: nextProjectAssetIds,
        shots: [],
        updatedAt: now,
      };

      await db
        .update(episodes)
        .set({
          storyboardJson: JSON.stringify(nextSb),
          updatedAt: now,
        })
        .where(eq(episodes.id, id));

      const allProjectAssets = await loadProjectAssets(db, existing.projectId);
      return c.json({
        createdAssets,
        reusedAssetIds: extracted.existingAssetIds,
        episodeProjectAssetIds: nextProjectAssetIds,
        allProjectAssets,
      });
    } catch (err) {
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message =
        err instanceof Error ? err.message : "AI 提取项目素材失败";
      return c.json({ error: message }, 502);
    }
  });

  app.post("/:id/storyboard/refine-shot", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const parsed = StoryboardShotRefineRequestSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, existing.projectId),
    });
    const storyboard = existing.storyboardJson
      ? parseJson<EpisodeStoryboard | null>(existing.storyboardJson, null)
      : null;

    const charIds =
      parsed.data.characterIds.length > 0
        ? parsed.data.characterIds
        : storyboard?.characterIds ?? [];
    const charRows =
      charIds.length > 0
        ? await db.select().from(characters).where(inArray(characters.id, charIds))
        : [];

    const styleHint = [
      project?.stylePrefix?.trim(),
      storyboard?.styleHint?.trim(),
      project?.styleSuffix?.trim(),
    ]
      .filter(Boolean)
      .join("；");
    const resolvedDefaults = resolveDefaults(
      { defaults: parseJson(project?.defaultsJson ?? "{}", {}) },
      { defaults: parseJson(existing.defaultsJson ?? "{}", {}) }
    );

    try {
      const refined = await refineShotContent(
        {
          target: parsed.data.target,
          instruction: parsed.data.instruction,
          keyframeStrategy:
            parsed.data.keyframeStrategy ??
            storyboard?.keyframeStrategy ??
            "balanced",
          title: parsed.data.title,
          durationSec: parsed.data.durationSec,
          mode: parsed.data.mode,
          imagePrompt: parsed.data.imagePrompt,
          keyframePrompts: parsed.data.keyframePrompts,
          videoPrompt: parsed.data.videoPrompt,
          subtitle: parsed.data.subtitle,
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
      return c.json({ refined });
    } catch (err) {
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message = err instanceof Error ? err.message : "单镜 AI 优化失败";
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
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    if (shotRows.length === 0) {
      return c.json({ error: "当前分集还没有分镜" }, 400);
    }

    const storyboard = existing.storyboardJson
      ? parseJson<EpisodeStoryboard | null>(existing.storyboardJson, null)
      : null;
    const orderedShots = orderEpisodeShots(shotRows, storyboard);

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
            const dur = s.length ? Math.round((s.length / 24) * 10) / 10 : 4;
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
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message =
        err instanceof Error ? err.message : "AI 字幕生成失败";
      return c.json({ error: message }, 502);
    }
  });

  app.post("/:id/plan-scenes", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const parsed = planScenesSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, existing.projectId),
    });
    const projectCast = project
      ? parseJson<ProjectCastMember[]>(project.castJson, [])
      : [];
    const targetCharIds =
      parsed.data.characterIds && parsed.data.characterIds.length > 0
        ? parsed.data.characterIds
        : projectCast.map((m) => m.characterId);

    const charRows =
      targetCharIds.length > 0
        ? await db
            .select()
            .from(characters)
            .where(inArray(characters.id, targetCharIds))
        : await db.select().from(characters).orderBy(asc(characters.sortOrder));

    const existingProjectAssets = await loadProjectAssets(db, existing.projectId);
    const resolvedDefaults = resolveDefaults(
      { defaults: parseJson(project?.defaultsJson ?? "{}", {}) },
      { defaults: parseJson(existing.defaultsJson ?? "{}", {}) }
    );

    try {
      const { scenes: planned, newProjectAssets } = await planEpisodeScenes(
        {
          story: parsed.data.story,
          projectDescription: project?.description ?? "",
          totalDurationSec: parsed.data.totalDurationSec ?? null,
          sceneCount: parsed.data.sceneCount ?? null,
          aspectRatio: {
            width: resolvedDefaults.width,
            height: resolvedDefaults.height,
          },
          characters: charRows.map((ch) => ({
            id: ch.id,
            name: ch.name,
            summary: ch.summary,
            description: ch.description,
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
        await appendNewProjectAssets(db, existing.projectId, newProjectAssets);

      const existingScenes = await listEpisodeScenes(db, id);
      const keptScenes: Array<typeof scenes.$inferSelect> = [];
      if (parsed.data.replace) {
        // Keep scenes that already have shots; delete empty scenes so we don't wipe work.
        const episodeShots = await db
          .select({ sceneId: shots.sceneId })
          .from(shots)
          .where(eq(shots.episodeId, id));
        const nonEmptySceneIds = new Set(
          episodeShots.map((s) => s.sceneId).filter((s): s is string => Boolean(s))
        );
        for (const s of existingScenes) {
          if (nonEmptySceneIds.has(s.id)) {
            keptScenes.push(s);
          } else {
            await db.delete(scenes).where(eq(scenes.id, s.id));
          }
        }
      } else {
        keptScenes.push(...existingScenes);
      }

      const now = nowIso();
      const baseOrder = keptScenes.length;
      for (let i = 0; i < planned.length; i++) {
        const p = planned[i];
        const assetIds = new Set<string>(p.projectAssetIds);
        for (const name of p.proposedAssetNames) {
          const matched = idByNormalizedName.get(name.trim().toLowerCase());
          if (matched) assetIds.add(matched);
        }
        await db.insert(scenes).values({
          id: newId("scn"),
          episodeId: id,
          sortOrder: baseOrder + i,
          title: p.title,
          summary: p.summary,
          location: p.location,
          targetDurationSec: p.targetDurationSec,
          characterIdsJson: JSON.stringify(p.characterIds),
          characterOutfitsJson: "{}",
          projectAssetIdsJson: JSON.stringify(Array.from(assetIds)),
          canvasJson: JSON.stringify({ nodes: [], edges: [] }),
          bgmAssetId: null,
          bgmVolume: 0.25,
          transitionOut: p.transitionOut,
          createdAt: now,
          updatedAt: now,
        });
      }

      const finalScenes = await listEpisodeScenes(db, id);
      return c.json({
        scenes: finalScenes.map(toSceneDto),
        newProjectAssets: createdProjectAssets,
      });
    } catch (err) {
      if (err instanceof TextModelConfigError) {
        return c.json({ error: err.message }, 503);
      }
      const message = err instanceof Error ? err.message : "AI 拆场失败";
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

  app.get("/:id/bundle", async (c) => {
    const id = c.req.param("id");
    try {
      const { filename, bytes } = await exportEpisodeBundle(db, id);
      const asciiFallback =
        filename.replace(/[^\x20-\x7e]+/g, "_").replace(/^_+|_+$/g, "") ||
        `${id}.zip`;
      const encoded = encodeURIComponent(filename);
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`,
          "Content-Length": String(bytes.byteLength),
        },
      });
    } catch (err) {
      if (err instanceof BundleError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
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
