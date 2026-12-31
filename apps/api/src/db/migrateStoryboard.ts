import {
  buildStoryboardCanvasSync,
  collectStoryboardCharacterIds,
  resolveDefaults,
  upsertShotImageOnCanvas,
  type CanvasData,
  type CharacterImage,
  type EpisodeStoryboard,
  type ProjectCastMember,
  type StoryboardCharacterLike,
} from "@storyloom/shared";
import { asc, eq, inArray } from "drizzle-orm";
import {
  characterImages,
  characters,
  episodes,
  projects,
  shots,
} from "./schema";
import type { AppDb } from "./index";
import { newId, nowIso, parseJson } from "../lib/ids";
import { shotFieldsFromPlan } from "../lib/storyboardSync";

/**
 * One-time idempotent data migration: merges legacy `episodes.storyboard_json.shots`
 * into the unified `shots` table + `canvas_json`, leaving `storyboard_json` with
 * episode-level planning metadata only (`shots: []`).
 */
export async function migrateLegacyStoryboards(db: AppDb): Promise<void> {
  const epRows = await db.select().from(episodes);
  if (epRows.length === 0) return;

  for (const ep of epRows) {
    if (!ep.storyboardJson) continue;
    const sb = parseJson<EpisodeStoryboard | null>(ep.storyboardJson, null);
    if (!sb || !Array.isArray(sb.shots) || sb.shots.length === 0) continue;

    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, ep.projectId))
      .limit(1);
    const resolved = resolveDefaults(
      { defaults: project ? parseJson(project.defaultsJson, {}) : {} },
      { defaults: parseJson(ep.defaultsJson, {}) }
    );

    const existingShots = await db
      .select()
      .from(shots)
      .where(eq(shots.episodeId, ep.id))
      .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
    const existingById = new Map(existingShots.map((s) => [s.id, s]));

    let canvas = parseJson<CanvasData>(ep.canvasJson, {
      nodes: [],
      edges: [],
    });
    const shotIdsOnCanvas = new Set(
      canvas.nodes
        .filter((n) => n.type === "shot" && typeof n.data?.shotId === "string")
        .map((n) => n.data.shotId as string)
    );

    const sortedPlans = [...sb.shots].sort((a, b) => a.order - b.order);
    const now = nowIso();
    const handledShotIds = new Set<string>();
    const pairsToAddToCanvas: Array<{
      plan: EpisodeStoryboard["shots"][number];
      shot: typeof shots.$inferSelect;
    }> = [];

    for (const [idx, plan] of sortedPlans.entries()) {
      const existing = plan.syncedShotId
        ? existingById.get(plan.syncedShotId)
        : undefined;

      if (existing) {
        handledShotIds.add(existing.id);
        await db
          .update(shots)
          .set({
            sortOrder: idx,
            imagePrompt: existing.imagePrompt || plan.imagePrompt || "",
          })
          .where(eq(shots.id, existing.id));

        if (!shotIdsOnCanvas.has(existing.id)) {
          pairsToAddToCanvas.push({ plan, shot: existing });
        } else if (plan.imageAssetId && plan.imageAssetUrl) {
          const shotNode = canvas.nodes.find(
            (n) => n.type === "shot" && n.data?.shotId === existing.id
          );
          const hasImgEdge =
            shotNode &&
            canvas.edges.some((e) => {
              if (e.target !== shotNode.id) return false;
              const src = canvas.nodes.find((n) => n.id === e.source);
              return src?.type === "image";
            });
          if (!hasImgEdge) {
            const synced = upsertShotImageOnCanvas({
              shotId: existing.id,
              label: `镜 ${plan.order} 首帧：${plan.title}`,
              assetId: plan.imageAssetId,
              assetUrl: plan.imageAssetUrl,
              nodes: canvas.nodes,
              edges: canvas.edges,
            });
            if (synced.updated) {
              canvas = { ...canvas, nodes: synced.nodes, edges: synced.edges };
            }
          }
        }
        continue;
      }

      const f = shotFieldsFromPlan(plan, resolved.fps);
      const inserted: typeof shots.$inferSelect = {
        id: newId("sht"),
        episodeId: ep.id,
        sceneId: null,
        ...f,
        sortOrder: idx,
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
      handledShotIds.add(inserted.id);
      pairsToAddToCanvas.push({ plan, shot: inserted });
    }

    // Ensure any remaining manual shots get deterministic sortOrder after storyboard shots.
    let tailOrder = sortedPlans.length;
    for (const s of existingShots) {
      if (handledShotIds.has(s.id)) continue;
      await db
        .update(shots)
        .set({ sortOrder: tailOrder++ })
        .where(eq(shots.id, s.id));
    }

    if (pairsToAddToCanvas.length > 0) {
      const charIds = collectStoryboardCharacterIds(sb);
      const charRows =
        charIds.length > 0
          ? await db
              .select()
              .from(characters)
              .where(inArray(characters.id, charIds))
          : [];
      const imgRows =
        charIds.length > 0
          ? await db
              .select()
              .from(characterImages)
              .where(inArray(characterImages.characterId, charIds))
              .orderBy(asc(characterImages.createdAt))
          : [];
      const charsById = new Map<string, StoryboardCharacterLike>();
      for (const ch of charRows) {
        charsById.set(ch.id, {
          id: ch.id,
          name: ch.name,
          summary: ch.summary,
          description: ch.description,
          images: imgRows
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
      const built = buildStoryboardCanvasSync({
        mode: "append",
        storyboard: sb,
        pairs: pairsToAddToCanvas,
        existingNodes: canvas.nodes,
        existingEdges: canvas.edges,
        placeByOrder: true,
        charactersById: charsById,
        projectCast,
      });
      canvas = { ...canvas, nodes: built.nodes, edges: built.edges };
    }

    const strippedStoryboard: EpisodeStoryboard = {
      ...sb,
      shots: [],
    };
    await db
      .update(episodes)
      .set({
        canvasJson: JSON.stringify(canvas),
        storyboardJson: JSON.stringify(strippedStoryboard),
      })
      .where(eq(episodes.id, ep.id));
  }
}
