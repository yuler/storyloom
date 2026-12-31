import {
  LIVE_ACTION_VERTICAL_DEFAULTS,
  LIVE_ACTION_VERTICAL_STYLE_PREFIX,
  LIVE_ACTION_VERTICAL_STYLE_SUFFIX,
  ProductionPresetSchema,
  ProjectAssetKindSchema,
  ProjectCastMemberSchema,
  VideoDefaultsSchema,
  type EpisodeStoryboard,
  type ProductionPreset,
  type ProjectCastMember,
} from "@storyloom/shared";
import { asc, eq, inArray, max } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDb } from "../db";
import { characters, episodes, projectAssets, projects, shots } from "../db/schema";
import { BundleError, importEpisodeBundle } from "../lib/episodeBundle";
import { newId, nowIso, parseJson } from "../lib/ids";
import { ensureDefaultScene } from "../lib/sceneCanvas";
import {
  loadProjectAssetFull,
  loadProjectAssets,
} from "../lib/projectAssets";
import { parseShotProjectAssetIds } from "../lib/storyboardSync";

const createProjectSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().optional().default(""),
  productionPreset: ProductionPresetSchema.optional().default("general"),
  stylePrefix: z.string().optional().default(""),
  styleSuffix: z.string().optional().default(""),
  defaults: VideoDefaultsSchema.optional().default({}),
  cast: z.array(ProjectCastMemberSchema).optional().default([]),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  productionPreset: ProductionPresetSchema.optional(),
  stylePrefix: z.string().optional(),
  styleSuffix: z.string().optional(),
  defaults: VideoDefaultsSchema.optional(),
  cast: z.array(ProjectCastMemberSchema).optional(),
  archived: z.boolean().optional(),
});

const reorderProjectsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
});

function toProjectDto(
  row: typeof projects.$inferSelect,
  epRows?: Array<typeof episodes.$inferSelect>
) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    productionPreset: (row.productionPreset === "live_action_vertical"
      ? "live_action_vertical"
      : "general") as ProductionPreset,
    stylePrefix: row.stylePrefix,
    styleSuffix: row.styleSuffix,
    defaults: parseJson(row.defaultsJson, {}),
    cast: parseJson(row.castJson, []),
    sortOrder: row.sortOrder,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(epRows
      ? {
          episodes: epRows.map((ep) => ({
            id: ep.id,
            projectId: ep.projectId,
            name: ep.name,
            sortOrder: ep.sortOrder,
            defaults: parseJson(ep.defaultsJson, {}),
            archivedAt: ep.archivedAt,
            createdAt: ep.createdAt,
            updatedAt: ep.updatedAt,
          })),
        }
      : {}),
  };
}

export function createProjectsRoutes(db: AppDb) {
  const app = new Hono();

  app.get("/", async (c) => {
    const projRows = await db
      .select()
      .from(projects)
      .orderBy(asc(projects.sortOrder), asc(projects.createdAt));
    const epRows = await db
      .select()
      .from(episodes)
      .orderBy(asc(episodes.sortOrder), asc(episodes.createdAt));

    const epsByProj = new Map<string, Array<typeof episodes.$inferSelect>>();
    for (const ep of epRows) {
      const list = epsByProj.get(ep.projectId) ?? [];
      list.push(ep);
      epsByProj.set(ep.projectId, list);
    }

    return c.json(
      projRows.map((p) => toProjectDto(p, epsByProj.get(p.id) ?? []))
    );
  });

  app.post("/", async (c) => {
    const parsed = createProjectSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const now = nowIso();
    const id = newId("prj");
    const [{ top }] = await db
      .select({ top: max(projects.sortOrder) })
      .from(projects);
    const isLiveActionVertical =
      parsed.data.productionPreset === "live_action_vertical";
    const effectiveDefaults = isLiveActionVertical
      ? { ...LIVE_ACTION_VERTICAL_DEFAULTS, ...parsed.data.defaults }
      : parsed.data.defaults;
    const effectiveStylePrefix =
      parsed.data.stylePrefix.trim() ||
      (isLiveActionVertical ? LIVE_ACTION_VERTICAL_STYLE_PREFIX : "");
    const effectiveStyleSuffix =
      parsed.data.styleSuffix.trim() ||
      (isLiveActionVertical ? LIVE_ACTION_VERTICAL_STYLE_SUFFIX : "");

    const row = {
      id,
      name: parsed.data.name,
      description: parsed.data.description,
      productionPreset: parsed.data.productionPreset,
      stylePrefix: effectiveStylePrefix,
      styleSuffix: effectiveStyleSuffix,
      defaultsJson: JSON.stringify(effectiveDefaults),
      castJson: JSON.stringify(parsed.data.cast),
      sortOrder: (top ?? -1) + 1,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(projects).values(row);

    const firstEpisode = {
      id: newId("ep"),
      projectId: id,
      name: "第 1 集",
      sortOrder: 0,
      defaultsJson: "{}",
      canvasJson: JSON.stringify({ nodes: [], edges: [] }),
      storyboardJson: null,
      lastExportJson: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(episodes).values(firstEpisode);
    await ensureDefaultScene(db, firstEpisode.id, firstEpisode.canvasJson);

    return c.json(toProjectDto(row, [firstEpisode]), 201);
  });

  app.put("/order", async (c) => {
    const parsed = reorderProjectsSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    for (const [index, id] of parsed.data.ids.entries()) {
      await db
        .update(projects)
        .set({ sortOrder: index })
        .where(eq(projects.id, id));
    }
    return c.json({ ok: true });
  });

  app.get("/:id", async (c) => {
    const id = c.req.param("id");
    const row = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });
    if (!row) return c.json({ error: "Project not found" }, 404);
    const epRows = await db
      .select()
      .from(episodes)
      .where(eq(episodes.projectId, id))
      .orderBy(asc(episodes.sortOrder), asc(episodes.createdAt));
    return c.json(toProjectDto(row, epRows));
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });
    if (!existing) return c.json({ error: "Project not found" }, 404);

    const parsed = updateProjectSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const now = nowIso();
    const existingDefaults = parseJson<Record<string, unknown>>(
      existing.defaultsJson,
      {}
    );
    const nextDefaults =
      parsed.data.defaults !== undefined
        ? {
            ...(existingDefaults.subtitleStyle !== undefined
              ? { subtitleStyle: existingDefaults.subtitleStyle }
              : {}),
            ...parsed.data.defaults,
          }
        : undefined;
    const updated = {
      name: parsed.data.name ?? existing.name,
      description: parsed.data.description ?? existing.description,
      productionPreset:
        parsed.data.productionPreset ?? existing.productionPreset,
      stylePrefix: parsed.data.stylePrefix ?? existing.stylePrefix,
      styleSuffix: parsed.data.styleSuffix ?? existing.styleSuffix,
      defaultsJson:
        nextDefaults !== undefined
          ? JSON.stringify(nextDefaults)
          : existing.defaultsJson,
      castJson:
        parsed.data.cast !== undefined
          ? JSON.stringify(parsed.data.cast)
          : existing.castJson,
      archivedAt:
        parsed.data.archived === undefined
          ? existing.archivedAt
          : parsed.data.archived
            ? (existing.archivedAt ?? now)
            : null,
      updatedAt: now,
    };

    await db.update(projects).set(updated).where(eq(projects.id, id));
    return c.json(toProjectDto({ ...existing, ...updated }));
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });
    if (!existing) return c.json({ error: "Project not found" }, 404);
    await db.delete(projects).where(eq(projects.id, id));
    return c.json({ ok: true });
  });

  app.post("/:id/cast", async (c) => {
    const id = c.req.param("id");
    const existing = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });
    if (!existing) return c.json({ error: "Project not found" }, 404);

    const bodySchema = z.union([
      ProjectCastMemberSchema,
      z.object({ members: z.array(ProjectCastMemberSchema).min(1) }),
    ]);
    const parsed = bodySchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const incoming =
      "members" in parsed.data ? parsed.data.members : [parsed.data];
    const incomingIds = [...new Set(incoming.map((m) => m.characterId))];
    const foundChars = await db
      .select({ id: characters.id })
      .from(characters)
      .where(inArray(characters.id, incomingIds));
    const foundSet = new Set(foundChars.map((ch) => ch.id));
    const missing = incomingIds.filter((cid) => !foundSet.has(cid));
    if (missing.length > 0) {
      return c.json(
        { error: `Character not found: ${missing.join(", ")}` },
        404
      );
    }

    const prevCast = parseJson<ProjectCastMember[]>(existing.castJson, []);
    const nextCast = [...prevCast];
    for (const member of incoming) {
      const idx = nextCast.findIndex(
        (m) => m.characterId === member.characterId
      );
      if (idx >= 0) {
        nextCast[idx] = { ...nextCast[idx], ...member };
      } else {
        nextCast.push(member);
      }
    }

    const now = nowIso();
    const castJson = JSON.stringify(nextCast);
    await db
      .update(projects)
      .set({ castJson, updatedAt: now })
      .where(eq(projects.id, id));

    return c.json(toProjectDto({ ...existing, castJson, updatedAt: now }));
  });

  app.delete("/:id/cast/:characterId", async (c) => {
    const id = c.req.param("id");
    const characterId = c.req.param("characterId");
    const existing = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });
    if (!existing) return c.json({ error: "Project not found" }, 404);

    const prevCast = parseJson<ProjectCastMember[]>(existing.castJson, []);
    const nextCast = prevCast.filter((m) => m.characterId !== characterId);
    const now = nowIso();
    const castJson = JSON.stringify(nextCast);
    await db
      .update(projects)
      .set({ castJson, updatedAt: now })
      .where(eq(projects.id, id));

    return c.json(toProjectDto({ ...existing, castJson, updatedAt: now }));
  });

  app.post("/:id/episodes", async (c) => {
    const projectId = c.req.param("id");
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
    });
    if (!project) return c.json({ error: "Project not found" }, 404);

    const bodySchema = z.object({
      name: z.string().trim().min(1),
      defaults: VideoDefaultsSchema.optional().default({}),
    });
    const parsed = bodySchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const existingEps = await db
      .select()
      .from(episodes)
      .where(eq(episodes.projectId, projectId));
    const sortOrder = existingEps.length;

    const now = nowIso();
    const id = newId("ep");
    const row = {
      id,
      projectId,
      name: parsed.data.name,
      sortOrder,
      defaultsJson: JSON.stringify(parsed.data.defaults),
      canvasJson: JSON.stringify({ nodes: [], edges: [] }),
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(episodes).values(row);
    const defaultScene = await ensureDefaultScene(db, row.id, row.canvasJson);

    return c.json(
      {
        id: row.id,
        projectId: row.projectId,
        name: row.name,
        sortOrder: row.sortOrder,
        defaults: parsed.data.defaults,
        canvas: { nodes: [], edges: [] },
        scenes: [
          {
            id: defaultScene.id,
            episodeId: defaultScene.episodeId,
            sortOrder: defaultScene.sortOrder,
            title: defaultScene.title,
            summary: defaultScene.summary,
            location: defaultScene.location,
            targetDurationSec: defaultScene.targetDurationSec ?? null,
            characterIds: [],
            characterOutfits: {},
            projectAssetIds: [],
            canvas: { nodes: [], edges: [] },
            bgmAssetId: null,
            bgmVolume: defaultScene.bgmVolume ?? 0.25,
            transitionOut: "none",
            createdAt: defaultScene.createdAt,
            updatedAt: defaultScene.updatedAt,
          },
        ],
        archivedAt: null,
        shots: [],
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
      201
    );
  });

  app.get("/:id/assets", async (c) => {
    const projectId = c.req.param("id");
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
    });
    if (!project) return c.json({ error: "Project not found" }, 404);

    let list = await loadProjectAssets(db, projectId);
    const episodeId = c.req.query("episodeId")?.trim();
    const missingFirst = c.req.query("missingFirst") === "true";

    if (episodeId) {
      const ep = await db.query.episodes.findFirst({
        where: eq(episodes.id, episodeId),
      });
      if (ep && ep.projectId === projectId) {
        const sb = ep.storyboardJson
          ? parseJson<EpisodeStoryboard | null>(ep.storyboardJson, null)
          : null;
        const epShots = await db
          .select({ projectAssetIdsJson: shots.projectAssetIdsJson })
          .from(shots)
          .where(eq(shots.episodeId, episodeId));
        const usedIds = new Set<string>([
          ...(sb?.projectAssetIds ?? []),
          ...epShots.flatMap((s) => parseShotProjectAssetIds(s)),
        ]);
        list = list.filter((item) => usedIds.has(item.id));
      }
    }

    if (missingFirst) {
      list = [...list].sort((a, b) => {
        const aMissing = a.images.length === 0 ? 0 : 1;
        const bMissing = b.images.length === 0 ? 0 : 1;
        if (aMissing !== bMissing) return aMissing - bMissing;
        return a.sortOrder - b.sortOrder;
      });
    }

    return c.json(list);
  });

  app.post("/:id/assets", async (c) => {
    const projectId = c.req.param("id");
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
    });
    if (!project) return c.json({ error: "Project not found" }, 404);

    const bodySchema = z.object({
      kind: ProjectAssetKindSchema.optional().default("scene"),
      name: z.string().trim().min(1),
      description: z.string().optional().default(""),
      imagePrompt: z.string().optional().default(""),
    });
    const parsed = bodySchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const [{ top }] = await db
      .select({ top: max(projectAssets.sortOrder) })
      .from(projectAssets)
      .where(eq(projectAssets.projectId, projectId));
    const now = nowIso();
    const id = newId("pas");
    await db.insert(projectAssets).values({
      id,
      projectId,
      kind: parsed.data.kind,
      name: parsed.data.name,
      description: parsed.data.description,
      imagePrompt: parsed.data.imagePrompt,
      sortOrder: (top ?? -1) + 1,
      createdAt: now,
      updatedAt: now,
    });

    const created = await loadProjectAssetFull(db, id);
    return c.json(created, 201);
  });

  app.post("/:id/episodes/import-bundle", async (c) => {
    const projectId = c.req.param("id");
    const contentType = c.req.header("content-type") ?? "";
    let zipBytes: Uint8Array;

    if (contentType.includes("multipart/form-data")) {
      const form = await c.req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return c.json({ error: "请上传分集包文件（字段名 file）" }, 400);
      }
      zipBytes = new Uint8Array(await file.arrayBuffer());
    } else {
      zipBytes = new Uint8Array(await c.req.arrayBuffer());
    }

    if (zipBytes.byteLength === 0) {
      return c.json({ error: "上传的文件为空" }, 400);
    }

    try {
      const result = await importEpisodeBundle(db, projectId, zipBytes);
      return c.json(result, 201);
    } catch (err) {
      if (err instanceof BundleError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  return app;
}
