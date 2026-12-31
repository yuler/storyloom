import { and, asc, eq, isNull } from "drizzle-orm";
import type { AppDb } from "./index";
import { episodes, scenes, shots } from "./schema";
import { newId, nowIso } from "../lib/ids";

/**
 * Idempotent startup migration:
 * 1. Any episode with no scenes gets a default Scene 1 ("第 1 场") inheriting `episode.canvasJson`.
 * 2. Any shot in an episode with `sceneId IS NULL` is attached to that episode's first scene.
 */
export async function migrateEpisodeScenes(db: AppDb): Promise<void> {
  const allEpisodes = await db
    .select({
      id: episodes.id,
      canvasJson: episodes.canvasJson,
      createdAt: episodes.createdAt,
      updatedAt: episodes.updatedAt,
    })
    .from(episodes);

  if (allEpisodes.length === 0) return;

  const existingScenes = await db
    .select({
      id: scenes.id,
      episodeId: scenes.episodeId,
      sortOrder: scenes.sortOrder,
    })
    .from(scenes)
    .orderBy(asc(scenes.sortOrder), asc(scenes.createdAt));

  const firstSceneByEpisode = new Map<string, string>();
  for (const s of existingScenes) {
    if (!firstSceneByEpisode.has(s.episodeId)) {
      firstSceneByEpisode.set(s.episodeId, s.id);
    }
  }

  for (const ep of allEpisodes) {
    let defaultSceneId = firstSceneByEpisode.get(ep.id);
    if (!defaultSceneId) {
      defaultSceneId = newId("scn");
      const ts = ep.createdAt || nowIso();
      await db.insert(scenes).values({
        id: defaultSceneId,
        episodeId: ep.id,
        sortOrder: 0,
        title: "第 1 场",
        summary: "",
        location: "",
        targetDurationSec: null,
        characterIdsJson: "[]",
        characterOutfitsJson: "{}",
        projectAssetIdsJson: "[]",
        canvasJson: ep.canvasJson || '{"nodes":[],"edges":[]}',
        bgmAssetId: null,
        bgmVolume: 0.25,
        transitionOut: "none",
        createdAt: ts,
        updatedAt: ep.updatedAt || ts,
      });
      firstSceneByEpisode.set(ep.id, defaultSceneId);
    }

    await db
      .update(shots)
      .set({ sceneId: defaultSceneId })
      .where(and(eq(shots.episodeId, ep.id), isNull(shots.sceneId)));
  }
}
