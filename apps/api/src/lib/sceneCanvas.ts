import type {
  CanvasData,
  CharacterStyling,
  Scene,
  SceneTransition,
} from "@storyloom/shared";
import { asc, eq } from "drizzle-orm";
import type { AppDb } from "../db";
import { episodes, scenes, shots } from "../db/schema";
import { newId, nowIso, parseJson } from "./ids";

const EMPTY_CANVAS: CanvasData = { nodes: [], edges: [] };

export function toSceneDto(row: typeof scenes.$inferSelect): Scene {
  return {
    id: row.id,
    episodeId: row.episodeId,
    sortOrder: row.sortOrder,
    title: row.title,
    summary: row.summary,
    location: row.location,
    targetDurationSec: row.targetDurationSec ?? null,
    characterIds: parseJson<string[]>(row.characterIdsJson, []),
    characterOutfits: parseJson<Record<string, CharacterStyling>>(
      row.characterOutfitsJson,
      {}
    ),
    projectAssetIds: parseJson<string[]>(row.projectAssetIdsJson, []),
    canvas: parseJson<CanvasData>(row.canvasJson, EMPTY_CANVAS),
    bgmAssetId: row.bgmAssetId ?? null,
    bgmVolume: row.bgmVolume ?? 0.25,
    transitionOut: (row.transitionOut === "fade_black"
      ? "fade_black"
      : "none") as SceneTransition,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** List all scenes for an episode in display order. */
export async function listEpisodeScenes(
  db: AppDb,
  episodeId: string
): Promise<Array<typeof scenes.$inferSelect>> {
  return db
    .select()
    .from(scenes)
    .where(eq(scenes.episodeId, episodeId))
    .orderBy(asc(scenes.sortOrder), asc(scenes.createdAt));
}

/**
 * Ensure an episode has at least one scene and return the first (default) scene.
 * Copies `episode.canvasJson` when bootstrapping a legacy episode.
 */
export async function ensureDefaultScene(
  db: AppDb,
  episodeId: string,
  initialCanvasJson?: string
): Promise<typeof scenes.$inferSelect> {
  const existing = await listEpisodeScenes(db, episodeId);
  if (existing.length > 0) return existing[0];

  let canvasJson = initialCanvasJson;
  if (canvasJson === undefined) {
    const ep = await db.query.episodes.findFirst({
      where: eq(episodes.id, episodeId),
    });
    canvasJson = ep?.canvasJson || JSON.stringify(EMPTY_CANVAS);
  }

  const now = nowIso();
  const row: typeof scenes.$inferInsert = {
    id: newId("scn"),
    episodeId,
    sortOrder: 0,
    title: "第 1 场",
    summary: "",
    location: "",
    targetDurationSec: null,
    characterIdsJson: "[]",
    characterOutfitsJson: "{}",
    projectAssetIdsJson: "[]",
    canvasJson,
    bgmAssetId: null,
    bgmVolume: 0.25,
    transitionOut: "none",
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(scenes).values(row);
  const created = await db.query.scenes.findFirst({
    where: eq(scenes.id, row.id),
  });
  return created!;
}

/**
 * Merge all scene canvases for an episode into a single CanvasData view.
 * Falls back to `episode.canvasJson` when no scenes exist yet.
 */
export async function getMergedEpisodeCanvas(
  db: AppDb,
  episodeId: string,
  fallbackCanvasJson?: string
): Promise<CanvasData> {
  const sceneRows = await listEpisodeScenes(db, episodeId);
  if (sceneRows.length === 0) {
    if (fallbackCanvasJson !== undefined) {
      return parseJson<CanvasData>(fallbackCanvasJson, EMPTY_CANVAS);
    }
    const ep = await db.query.episodes.findFirst({
      where: eq(episodes.id, episodeId),
    });
    return parseJson<CanvasData>(ep?.canvasJson ?? "{}", EMPTY_CANVAS);
  }
  if (sceneRows.length === 1) {
    return parseJson<CanvasData>(sceneRows[0].canvasJson, EMPTY_CANVAS);
  }

  const nodeMap = new Map<string, CanvasData["nodes"][number]>();
  const edgeMap = new Map<string, CanvasData["edges"][number]>();
  for (const s of sceneRows) {
    const c = parseJson<CanvasData>(s.canvasJson, EMPTY_CANVAS);
    for (const n of c.nodes) nodeMap.set(n.id, n);
    for (const e of c.edges) edgeMap.set(e.id, e);
  }
  return {
    nodes: Array.from(nodeMap.values()),
    edges: Array.from(edgeMap.values()),
  };
}

/**
 * Update the canvas that owns `shotId` (its scene canvas, and also `episodes.canvasJson`
 * if the episode has a single scene or the legacy episode canvas contains the shot).
 */
export async function updateCanvasForShot(
  db: AppDb,
  episodeId: string,
  shotId: string,
  updater: (canvas: CanvasData) => { canvas: CanvasData; changed: boolean }
): Promise<boolean> {
  const shotRow = await db.query.shots.findFirst({
    where: eq(shots.id, shotId),
  });
  const sceneRows = await listEpisodeScenes(db, episodeId);
  let targetScene =
    (shotRow?.sceneId
      ? sceneRows.find((s) => s.id === shotRow.sceneId)
      : undefined) ??
    sceneRows.find((s) => {
      const c = parseJson<CanvasData>(s.canvasJson, EMPTY_CANVAS);
      return c.nodes.some((n) => n.type === "shot" && n.data?.shotId === shotId);
    });

  const now = nowIso();
  let anyChanged = false;

  if (targetScene) {
    const sceneCanvas = parseJson<CanvasData>(targetScene.canvasJson, EMPTY_CANVAS);
    const res = updater(sceneCanvas);
    if (res.changed) {
      anyChanged = true;
      await db
        .update(scenes)
        .set({ canvasJson: JSON.stringify(res.canvas), updatedAt: now })
        .where(eq(scenes.id, targetScene.id));
      if (sceneRows.length === 1) {
        await db
          .update(episodes)
          .set({ canvasJson: JSON.stringify(res.canvas), updatedAt: now })
          .where(eq(episodes.id, episodeId));
        return true;
      }
    }
  }

  // Fallback / legacy episode canvas sync
  const ep = await db.query.episodes.findFirst({
    where: eq(episodes.id, episodeId),
  });
  if (ep) {
    const epCanvas = parseJson<CanvasData>(ep.canvasJson, EMPTY_CANVAS);
    const res = updater(epCanvas);
    if (res.changed) {
      anyChanged = true;
      await db
        .update(episodes)
        .set({ canvasJson: JSON.stringify(res.canvas), updatedAt: now })
        .where(eq(episodes.id, episodeId));
    }
  }

  return anyChanged;
}
