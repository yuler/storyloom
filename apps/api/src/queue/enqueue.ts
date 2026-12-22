import {
  MAX_SHOT_REF_IMAGES,
  resolveShot,
  type CanvasData,
  type GenerationParams,
  type ShotMode,
} from "@storyloom/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { AppDb } from "../db";
import {
  characterImages,
  episodes,
  generations,
  projects,
  shots,
  tasks,
} from "../db/schema";
import { newId, nowIso, parseJson } from "../lib/ids";

function nextUnusedSeed(usedSeeds: Set<number>): number {
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidate = Math.floor(Math.random() * 2_000_000_000) + 1;
    if (!usedSeeds.has(candidate)) return candidate;
  }
  return ((Math.max(...usedSeeds, 0) + 1) % 2_000_000_000) + 1;
}

export interface EnqueueSkip {
  shotId: string;
  shotName: string;
  reason: string;
}

export interface EnqueueResult {
  queued: Array<{ shotId: string; generationId: string; taskId: string }>;
  skipped: EnqueueSkip[];
}

/** Asset ids a character node sends as ref_images: explicit selection, else default image. */
function characterNodeAssetIds(
  data: Record<string, unknown>,
  images: Array<typeof characterImages.$inferSelect>
): string[] {
  const own = images.filter((img) => img.characterId === data.characterId);
  const selected = (
    (data.imageIds as string[] | undefined) ??
    (data.imageId ? [data.imageId as string] : [])
  )
    .map((id) => own.find((img) => img.id === id))
    .filter((img): img is NonNullable<typeof img> => Boolean(img));
  const picked =
    selected.length > 0
      ? selected
      : [own.find((img) => img.isDefault) ?? own[0]].filter(Boolean);
  return picked.map((img) => img!.assetId);
}

/**
 * Freeze each shot (resolved prompt/params + connected reference images) into a
 * Generation and queue a Task for it. Shots that lack required references, or are
 * already queued/running, are skipped with a reason.
 */
export async function enqueueShots(
  db: AppDb,
  input: { shotIds?: string[]; episodeId?: string }
): Promise<EnqueueResult> {
  const shotRows = input.shotIds?.length
    ? await db.select().from(shots).where(inArray(shots.id, input.shotIds))
    : input.episodeId
      ? await db.select().from(shots).where(eq(shots.episodeId, input.episodeId))
      : [];

  const result: EnqueueResult = { queued: [], skipped: [] };
  const episodeCache = new Map<
    string,
    { episode: typeof episodes.$inferSelect; project: typeof projects.$inferSelect }
  >();

  for (const shot of shotRows.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const skip = (reason: string) =>
      result.skipped.push({ shotId: shot.id, shotName: shot.name, reason });

    let ctx = episodeCache.get(shot.episodeId);
    if (!ctx) {
      const episode = await db.query.episodes.findFirst({
        where: eq(episodes.id, shot.episodeId),
      });
      const project = episode
        ? await db.query.projects.findFirst({ where: eq(projects.id, episode.projectId) })
        : undefined;
      if (!episode || !project) {
        skip("找不到所属分集或项目");
        continue;
      }
      ctx = { episode, project };
      episodeCache.set(shot.episodeId, ctx);
    }
    const { episode, project } = ctx;

    const pending = await db
      .select({ id: tasks.id })
      .from(tasks)
      .innerJoin(generations, eq(tasks.generationId, generations.id))
      .where(
        and(
          eq(generations.shotId, shot.id),
          inArray(tasks.status, ["queued", "running"])
        )
      );
    if (pending.length > 0) {
      skip("已在队列中");
      continue;
    }

    const canvas = parseJson<CanvasData>(episode.canvasJson, { nodes: [], edges: [] });
    const shotNode = canvas.nodes.find(
      (n) => n.type === "shot" && n.data.shotId === shot.id
    );
    const sources = shotNode
      ? canvas.edges
          .filter((e) => e.target === shotNode.id)
          .map((e) => canvas.nodes.find((n) => n.id === e.source))
          .filter((n): n is NonNullable<typeof n> => Boolean(n))
      : [];

    const imageNode = sources.find(
      (n) => n.type === "image" && typeof n.data.assetId === "string"
    );
    const charNodes = sources.filter((n) => n.type === "character");
    const allImages = charNodes.length
      ? await db
          .select()
          .from(characterImages)
          .where(
            inArray(
              characterImages.characterId,
              charNodes.map((n) => n.data.characterId as string)
            )
          )
      : [];
    const refImageAssetIds = [
      ...new Set(charNodes.flatMap((n) => characterNodeAssetIds(n.data, allImages))),
    ].slice(0, MAX_SHOT_REF_IMAGES);

    if (shot.mode === "i2v" && !imageNode) {
      skip("缺少首帧图（i2v 需要图片节点连到分镜）");
      continue;
    }
    if (shot.mode === "ref2va" && refImageAssetIds.length === 0) {
      skip("缺少角色参考图（ref2va 需要角色节点连到分镜）");
      continue;
    }
    if (!shot.prompt.trim()) {
      skip("分镜 prompt 为空");
      continue;
    }

    const now = nowIso();
    const priorGens = await db
      .select({ paramsSnapshotJson: generations.paramsSnapshotJson })
      .from(generations)
      .where(eq(generations.shotId, shot.id));
    const usedSeeds = new Set<number>();
    for (const row of priorGens) {
      const snap = parseJson<{ seed?: number }>(row.paramsSnapshotJson, {});
      if (typeof snap.seed === "number") usedSeeds.add(snap.seed);
    }

    let seed = shot.seed;
    if (usedSeeds.has(seed)) {
      seed = nextUnusedSeed(usedSeeds);
      await db
        .update(shots)
        .set({ seed, updatedAt: now })
        .where(eq(shots.id, shot.id));
    }

    const mode = shot.mode as ShotMode;
    const resolved = resolveShot(
      {
        stylePrefix: project.stylePrefix,
        styleSuffix: project.styleSuffix,
        defaults: parseJson(project.defaultsJson, {}),
      },
      { defaults: parseJson(episode.defaultsJson, {}) },
      {
        ...shot,
        mode,
        seed,
        ...(mode === "ref2va" ? { refCount: refImageAssetIds.length } : {}),
      }
    );
    const params: GenerationParams = {
      shotName: shot.name,
      mode,
      prompt: resolved.prompt,
      seed: resolved.seed,
      width: resolved.width,
      height: resolved.height,
      length: resolved.length,
      steps: resolved.steps,
      fps: resolved.fps,
      gpu: resolved.gpu,
      ...(resolved.ref_image_size ? { ref_image_size: resolved.ref_image_size } : {}),
      ...(mode === "i2v" ? { refImageAssetId: imageNode!.data.assetId as string } : {}),
      ...(mode === "ref2va" ? { refImageAssetIds } : {}),
    };

    const generationId = newId("gen");
    const taskId = newId("tsk");
    await db.insert(generations).values({
      id: generationId,
      shotId: shot.id,
      status: "queued",
      paramsSnapshotJson: JSON.stringify(params),
      createdAt: now,
    });
    await db.insert(tasks).values({
      id: taskId,
      generationId,
      status: "queued",
      createdAt: now,
      updatedAt: now,
    });
    result.queued.push({ shotId: shot.id, generationId, taskId });
  }

  return result;
}

