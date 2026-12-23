import {
  buildStoryboardCanvasSync,
  CanvasDataSchema,
  CharacterStylingSchema,
  collectStoryboardCharacterIds,
  EpisodeStoryboardSchema,
  findShotIdsWithManualVideo,
  removeShotsFromCanvas,
  resolveDefaults,
  StitchEpisodeRequestSchema,
  StoryboardModeStrategySchema,
  SyncStoryboardRequestSchema,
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
  shots,
} from "../db/schema";
import { saveUploadedFile } from "../lib/assets";
import { DeepSeekConfigError } from "../lib/deepseek";
import { generateEpisodeStoryboard } from "../lib/deepseekStoryboard";
import { generateEpisodeSubtitles } from "../lib/deepseekSubtitles";
import { BundleError, exportEpisodeBundle } from "../lib/episodeBundle";
import { newId, nowIso, parseJson } from "../lib/ids";
import { shotFieldsFromPlan } from "../lib/storyboardSync";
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
  modeStrategy: StoryboardModeStrategySchema.optional().default("i2v"),
  characterIds: z.array(z.string()).optional().default([]),
  characterStylingMap: z.record(CharacterStylingSchema).optional(),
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

    const currentCanvas = CanvasDataSchema.parse(
      parseJson<CanvasData>(existing.canvasJson, { nodes: [], edges: [] })
    );
    const updatedAt = nowIso();

    if (rawShotId || rawStoryboardShotId) {
      let nextStoryboardJson = existing.storyboardJson;
      let storyboardUpdated = false;
      let resolvedShotId = rawShotId;
      let shotLabel = label;

      if (existing.storyboardJson) {
        const sb = parseJson<EpisodeStoryboard | null>(
          existing.storyboardJson,
          null
        );
        if (sb && Array.isArray(sb.shots)) {
          const match = sb.shots.find(
            (s) =>
              (rawStoryboardShotId && s.id === rawStoryboardShotId) ||
              (rawShotId && s.syncedShotId === rawShotId)
          );
          if (match) {
            if (!resolvedShotId && match.syncedShotId) {
              resolvedShotId = match.syncedShotId;
            }
            if (!body.label && match.title) {
              shotLabel = match.title;
            }
            const nextSb: EpisodeStoryboard = {
              ...sb,
              shots: sb.shots.map((s) =>
                s.id === match.id
                  ? { ...s, imageAssetId: asset.id, imageAssetUrl: asset.url }
                  : s
              ),
              updatedAt,
            };
            nextStoryboardJson = JSON.stringify(nextSb);
            storyboardUpdated = true;
          }
        }
      }

      let nextCanvas = currentCanvas;
      let canvasUpdated = false;
      if (resolvedShotId) {
        const synced = upsertShotImageOnCanvas({
          shotId: resolvedShotId,
          label: shotLabel,
          assetId: asset.id,
          assetUrl: asset.url,
          nodes: currentCanvas.nodes,
          edges: currentCanvas.edges,
        });
        if (synced.updated) {
          nextCanvas = {
            ...currentCanvas,
            nodes: synced.nodes,
            edges: synced.edges,
          };
          canvasUpdated = true;
        }
      }

      if (!storyboardUpdated && !canvasUpdated) {
        return c.json({ error: "Target shot not found in episode" }, 404);
      }

      await db
        .update(episodes)
        .set({
          storyboardJson: nextStoryboardJson,
          canvasJson: JSON.stringify(nextCanvas),
          updatedAt,
        })
        .where(eq(episodes.id, id));

      return c.json(
        { asset, storyboardUpdated, canvasUpdated, updatedAt },
        201
      );
    }

    const position = nextCanvasImagePosition(currentCanvas.nodes);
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
      ...currentCanvas,
      nodes: [...currentCanvas.nodes, node],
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
            summary: ch.summary,
            description: ch.description,
          })),
        },
        fetchImpl
      );

      const updatedAt = nowIso();
      const storyboard: EpisodeStoryboard = {
        story: parsed.data.story,
        durationSec: parsed.data.durationSec,
        shotCount: parsed.data.shotCount ?? null,
        modeStrategy: parsed.data.modeStrategy,
        characterIds: charRows.map((ch) => ch.id),
        characterImageMap: prevImageMap,
        characterStylingMap: effectiveStylingMap,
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

  app.post("/:id/storyboard/sync", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.episodes.findFirst({
      where: eq(episodes.id, id),
    });
    if (!existing) return c.json({ error: "Episode not found" }, 404);

    const storyboard = existing.storyboardJson
      ? parseJson<EpisodeStoryboard | null>(existing.storyboardJson, null)
      : null;
    if (!storyboard || storyboard.shots.length === 0) {
      return c.json({ error: "当前分集还没有可同步的分镜草稿" }, 400);
    }

    const body = await c.req.json().catch(() => ({}));
    const parsed = SyncStoryboardRequestSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    const { mode } = parsed.data;

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, existing.projectId),
    });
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
      .where(eq(shots.episodeId, id));

    // Replace is ID-aware: a plan whose syncedShotId still exists keeps that shot
    // (and its videos / queued tasks); only unmatched plans create new shots.
    const matched = new Map<string, typeof shots.$inferSelect>();
    const keptShotIds = new Set<string>(); // have a video, never touched
    const updatedShotIds = new Set<string>(); // matched, no video yet: refreshed from plan
    const removedShotIds = new Set<string>();
    const now = nowIso();
    if (mode === "replace") {
      const oldById = new Map(oldShots.map((s) => [s.id, s]));
      for (const plan of storyboard.shots) {
        const row = plan.syncedShotId ? oldById.get(plan.syncedShotId) : undefined;
        if (row) matched.set(plan.id, row);
      }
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
      const matchedIds = new Set([...matched.values()].map((r) => r.id));
      for (const s of oldShots) {
        if (withVideo.has(s.id)) keptShotIds.add(s.id);
        else if (matchedIds.has(s.id)) updatedShotIds.add(s.id);
        else removedShotIds.add(s.id);
      }
      if (removedShotIds.size > 0) {
        await db.delete(shots).where(inArray(shots.id, [...removedShotIds]));
      }
      for (const [planId, row] of matched) {
        if (!updatedShotIds.has(row.id)) continue;
        const plan = storyboard.shots.find((p) => p.id === planId)!;
        const f = shotFieldsFromPlan(plan, resolved.fps);
        await db
          .update(shots)
          .set({
            name: f.name,
            prompt: f.prompt,
            subtitle: f.subtitle,
            length: f.length,
            ...(row.modeManual ? {} : { mode: f.mode }),
            updatedAt: now,
          })
          .where(eq(shots.id, row.id));
      }
    }

    // With surviving shots, edit the canvas in place instead of rebuilding it.
    const incremental =
      mode === "replace" && keptShotIds.size + updatedShotIds.size > 0;
    // Canvas shot nodes whose shot row no longer exists are dropped too.
    const liveShotIds = new Set(oldShots.map((s) => s.id));
    const pruneShotIds = new Set(removedShotIds);
    for (const n of existingCanvas.nodes) {
      const sid = n.type === "shot" ? (n.data.shotId as string) : null;
      if (sid && !liveShotIds.has(sid)) pruneShotIds.add(sid);
    }
    const base = incremental
      ? removeShotsFromCanvas({
          nodes: existingCanvas.nodes,
          edges: existingCanvas.edges,
          shotIds: pruneShotIds,
        })
      : { nodes: existingCanvas.nodes, edges: existingCanvas.edges };
    const shotIdsOnCanvas = new Set(
      base.nodes
        .filter((n) => n.type === "shot")
        .map((n) => n.data.shotId as string)
    );

    const createdShots: Array<typeof shots.$inferSelect> = [];
    const pairs: Array<{
      plan: EpisodeStoryboard["shots"][number];
      shot: typeof shots.$inferSelect;
    }> = [];

    for (const plan of [...storyboard.shots].sort((a, b) => a.order - b.order)) {
      const row = matched.get(plan.id);
      if (row) {
        // Existing shot whose nodes went missing from the canvas: put them back.
        if (!shotIdsOnCanvas.has(row.id)) pairs.push({ plan, shot: row });
        continue;
      }
      const f = shotFieldsFromPlan(plan, resolved.fps);
      const inserted: typeof shots.$inferSelect = {
        id: newId("sht"),
        episodeId: id,
        ...f,
        modeManual: false,
        seed: Math.floor(Math.random() * 2_000_000_000) + 1,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(shots).values(inserted);
      createdShots.push(inserted);
      pairs.push({ plan, shot: inserted });
    }

    const syncCharIds = collectStoryboardCharacterIds(storyboard);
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
      mode: incremental ? "append" : mode,
      storyboard,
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

    const shotIdByPlanId = new Map([
      ...[...matched].map(([planId, row]) => [planId, row.id] as const),
      ...pairs.map((p) => [p.plan.id, p.shot.id] as const),
    ]);
    const nextStoryboard: EpisodeStoryboard = {
      ...storyboard,
      shots: storyboard.shots.map((s) => ({
        ...s,
        syncedShotId: shotIdByPlanId.get(s.id) ?? s.syncedShotId ?? null,
      })),
      updatedAt: now,
    };

    await db
      .update(episodes)
      .set({
        canvasJson: JSON.stringify(nextCanvas),
        storyboardJson: JSON.stringify(nextStoryboard),
        updatedAt: now,
      })
      .where(eq(episodes.id, id));

    const allShots = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, id))
      .orderBy(asc(shots.createdAt));

    return c.json({
      mode,
      createdShots,
      keptShotIds: [...keptShotIds],
      updatedShotIds: [...updatedShotIds],
      removedShotIds: [...removedShotIds],
      episode: toEpisodeDto(
        {
          ...existing,
          canvasJson: JSON.stringify(nextCanvas),
          storyboardJson: JSON.stringify(nextStoryboard),
          updatedAt: now,
        },
        allShots
      ),
    });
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
