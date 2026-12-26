import {
  MAX_SHOT_REF_IMAGES,
  readImageEdgeAnchor,
  resolveShot,
  type CanvasData,
  type EnqueueFilter,
  type EpisodeStoryboard,
  type GenerationMiddleFrame,
  type GenerationParams,
  type ProjectCastMember,
  type ShotMode,
  type ShotReviewStatus,
  type ShotSpeakerVoice,
} from "@storyloom/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { AppDb } from "../db";
import {
  characterImages,
  characters,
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

/**
 * Asset ids a character node sends as ref_images:
 * explicit node selection -> episode styling -> project cast -> default portrait -> character default.
 */
function characterNodeAssetIds(
  data: Record<string, unknown>,
  images: Array<typeof characterImages.$inferSelect>,
  context?: {
    projectCast?: ReadonlyArray<ProjectCastMember>;
    episodeStoryboard?: Pick<
      EpisodeStoryboard,
      "characterStylingMap" | "characterImageMap"
    > | null;
  }
): string[] {
  const charId = typeof data.characterId === "string" ? data.characterId : "";
  const own = images.filter((img) => img.characterId === charId);
  const selected = (
    (data.imageIds as string[] | undefined) ??
    (data.imageId ? [data.imageId as string] : [])
  )
    .map((id) => own.find((img) => img.id === id))
    .filter((img): img is NonNullable<typeof img> => Boolean(img));
  if (selected.length > 0) {
    return selected.map((img) => img.assetId);
  }

  const portraits = own.filter((img) => img.kind === "portrait");
  const findPortrait = (id?: string | null) =>
    id ? (portraits.find((img) => img.id === id) ?? null) : null;

  const epStyling = context?.episodeStoryboard?.characterStylingMap?.[charId];
  const cast = context?.projectCast?.find((m) => m.characterId === charId);
  const legacyId = context?.episodeStoryboard?.characterImageMap?.[charId];
  const legacyImg = legacyId ? (own.find((img) => img.id === legacyId) ?? null) : null;

  const fallback =
    findPortrait(epStyling?.portraitImageId) ??
    findPortrait(epStyling?.outfitImageId) ??
    findPortrait(cast?.portraitImageId) ??
    findPortrait(cast?.outfitImageId) ??
    (legacyImg?.kind === "portrait" ? legacyImg : null) ??
    portraits.find((img) => img.isDefault) ??
    portraits[0] ??
    own.find((img) => img.isDefault) ??
    own[0];

  return fallback ? [fallback.assetId] : [];
}

/**
 * Freeze each shot (resolved prompt/params + connected reference images) into a
 * Generation and queue a Task for it. Shots that lack required references, or are
 * already queued/running, are skipped with a reason.
 */
export async function enqueueShots(
  db: AppDb,
  input: {
    shotIds?: string[];
    episodeId?: string;
    filter?: EnqueueFilter;
    statuses?: ShotReviewStatus[];
    note?: string;
  }
): Promise<EnqueueResult> {
  const rawShotRows = input.shotIds?.length
    ? await db.select().from(shots).where(inArray(shots.id, input.shotIds))
    : input.episodeId
      ? await db.select().from(shots).where(eq(shots.episodeId, input.episodeId))
      : [];

  let shotRows = rawShotRows;
  if (input.statuses && input.statuses.length > 0) {
    const allowed = new Set(input.statuses);
    shotRows = shotRows.filter((s) =>
      allowed.has((s.reviewStatus || "unreviewed") as ShotReviewStatus)
    );
  } else if (input.filter && input.filter !== "all") {
    if (input.filter === "needs_rerun") {
      shotRows = shotRows.filter((s) => s.reviewStatus === "needs_rerun");
    } else if (input.filter === "needs_rerun_and_pending") {
      shotRows = shotRows.filter(
        (s) => s.reviewStatus === "needs_rerun" || s.reviewStatus === "pending"
      );
    } else if (input.filter === "not_ok") {
      shotRows = shotRows.filter((s) => s.reviewStatus !== "ok");
    } else if (input.filter === "unrendered") {
      const ids = shotRows.map((s) => s.id);
      const doneRows =
        ids.length > 0
          ? await db
              .select({
                shotId: generations.shotId,
                status: generations.status,
                discardedAt: generations.discardedAt,
              })
              .from(generations)
              .where(inArray(generations.shotId, ids))
          : [];
      const renderedSet = new Set(
        doneRows
          .filter((g) => g.status === "done" && !g.discardedAt)
          .map((g) => g.shotId)
      );
      shotRows = shotRows.filter((s) => !renderedSet.has(s.id));
    }
  }

  const result: EnqueueResult = { queued: [], skipped: [] };
  const episodeCache = new Map<
    string,
    { episode: typeof episodes.$inferSelect; project: typeof projects.$inferSelect }
  >();

  for (const shot of shotRows.sort(
    (a, b) =>
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
      a.createdAt.localeCompare(b.createdAt)
  )) {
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
    const incomingPairs = shotNode
      ? canvas.edges
          .filter((e) => e.target === shotNode.id)
          .map((edge) => ({
            edge,
            node: canvas.nodes.find((n) => n.id === edge.source),
          }))
          .filter(
            (pair): pair is { edge: CanvasData["edges"][number]; node: CanvasData["nodes"][number] } =>
              Boolean(pair.node)
          )
      : [];

    const imagePairs = incomingPairs.filter(
      ({ node }) => node.type === "image" && typeof node.data.assetId === "string"
    );
    let firstFrameAssetId: string | undefined;
    let lastFrameAssetId: string | undefined;
    const middleFrames: GenerationMiddleFrame[] = [];
    for (const { edge, node } of imagePairs) {
      const assetId = node.data.assetId as string;
      const anchor = readImageEdgeAnchor(edge.data);
      if (anchor.role === "first") {
        if (!firstFrameAssetId) firstFrameAssetId = assetId;
      } else if (anchor.role === "last") {
        if (!lastFrameAssetId) lastFrameAssetId = assetId;
      } else {
        middleFrames.push({ assetId, position: anchor.position });
      }
    }
    if (!firstFrameAssetId && imagePairs.length > 0) {
      firstFrameAssetId = imagePairs[0].node.data.assetId as string;
    }
    middleFrames.sort((a, b) => a.position - b.position);

    const charNodes = incomingPairs
      .map(({ node }) => node)
      .filter((n) => n.type === "character");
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
    const projectCast = parseJson<ProjectCastMember[]>(project.castJson, []);
    const episodeStoryboard = episode.storyboardJson
      ? parseJson<EpisodeStoryboard | null>(episode.storyboardJson, null)
      : null;
    const refImageAssetIds = [
      ...new Set(
        charNodes.flatMap((n) =>
          characterNodeAssetIds(n.data, allImages, {
            projectCast,
            episodeStoryboard,
          })
        )
      ),
    ].slice(0, MAX_SHOT_REF_IMAGES);

    if (shot.mode === "i2v" && !firstFrameAssetId) {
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
    if (!shot.seedLocked && usedSeeds.has(seed)) {
      seed = nextUnusedSeed(usedSeeds);
      await db
        .update(shots)
        .set({ seed, updatedAt: now })
        .where(eq(shots.id, shot.id));
    }

    const mode = shot.mode as ShotMode;
    const storyboardShot = episodeStoryboard?.shots.find(
      (s) => s.syncedShotId === shot.id || s.title === shot.name
    );
    const linkedCharIdSet = new Set<string>([
      ...charNodes
        .map((n) => n.data.characterId)
        .filter((cid): cid is string => typeof cid === "string" && cid.length > 0),
      ...(storyboardShot?.characterIds ?? []),
    ]);
    const candidateCharIds = Array.from(
      new Set<string>([
        ...linkedCharIdSet,
        ...projectCast.map((m) => m.characterId),
      ])
    );
    const candidateChars = candidateCharIds.length
      ? await db
          .select({
            id: characters.id,
            name: characters.name,
            voiceProfile: characters.voiceProfile,
          })
          .from(characters)
          .where(inArray(characters.id, candidateCharIds))
      : [];
    const speakerVoices: ShotSpeakerVoice[] = candidateChars
      .filter((c) => c.voiceProfile.trim().length > 0)
      .map((c) => ({
        name: c.name,
        voiceProfile: c.voiceProfile,
        linked: linkedCharIdSet.has(c.id),
      }));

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
        ...(mode === "i2v" && lastFrameAssetId ? { hasLastFrame: true } : {}),
        ...(mode === "ref2va" ? { refCount: refImageAssetIds.length } : {}),
        ...(speakerVoices.length > 0 ? { speakerVoices } : {}),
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
      ...(mode === "i2v"
        ? {
            refImageAssetId: firstFrameAssetId!,
            ...(lastFrameAssetId ? { lastFrameAssetId } : {}),
            ...(middleFrames.length > 0 ? { middleFrames } : {}),
          }
        : {}),
      ...(mode === "ref2va" ? { refImageAssetIds } : {}),
    };

    const generationId = newId("gen");
    const taskId = newId("tsk");
    const snapshotNote = (input.note ?? shot.reviewNote ?? "").trim();
    await db.insert(generations).values({
      id: generationId,
      shotId: shot.id,
      status: "queued",
      paramsSnapshotJson: JSON.stringify(params),
      note: snapshotNote,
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

