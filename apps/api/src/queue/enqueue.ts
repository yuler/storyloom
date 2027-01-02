import {
  MAX_SHOT_REF_IMAGES,
  orderEpisodeShots,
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
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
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
import { extractShotLastFrame } from "../lib/extractLastFrame";
import { newId, nowIso, parseJson } from "../lib/ids";
import { getMergedEpisodeCanvas, listEpisodeScenes } from "../lib/sceneCanvas";
import type { ExtractLastFrameFn } from "./handoff";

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
    sceneId?: string;
    filter?: EnqueueFilter;
    statuses?: ShotReviewStatus[];
    note?: string;
    extractLastFrameImpl?: ExtractLastFrameFn;
    log?: (line: string) => void;
  }
): Promise<EnqueueResult> {
  const rawShotRows = input.shotIds?.length
    ? await db.select().from(shots).where(inArray(shots.id, input.shotIds))
    : input.sceneId
      ? await db
          .select()
          .from(shots)
          .where(eq(shots.sceneId, input.sceneId))
          .orderBy(asc(shots.sortOrder), asc(shots.createdAt))
      : input.episodeId
        ? await db
            .select()
            .from(shots)
            .where(eq(shots.episodeId, input.episodeId))
            .orderBy(asc(shots.sortOrder), asc(shots.createdAt))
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
  const extractImpl = input.extractLastFrameImpl ?? extractShotLastFrame;
  const enqueuedInBatchShotIds = new Set<string>();
  const episodeCache = new Map<
    string,
    {
      episode: typeof episodes.$inferSelect;
      project: typeof projects.$inferSelect;
      orderedShots: Array<typeof shots.$inferSelect>;
    }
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
      const rawOrderedShots = await db
        .select()
        .from(shots)
        .where(eq(shots.episodeId, shot.episodeId))
        .orderBy(asc(shots.sortOrder), asc(shots.createdAt));
      const sceneRows = await listEpisodeScenes(db, shot.episodeId);
      const orderedShots = orderEpisodeShots(rawOrderedShots, {
        scenes: sceneRows,
      });
      ctx = { episode, project, orderedShots };
      episodeCache.set(shot.episodeId, ctx);
    }
    const { episode, project, orderedShots } = ctx;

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

    const canvas = await getMergedEpisodeCanvas(db, episode.id, episode.canvasJson);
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
    let firstFrameNode: CanvasData["nodes"][number] | undefined;
    let lastFrameAssetId: string | undefined;
    const middleFrames: GenerationMiddleFrame[] = [];
    for (const { edge, node } of imagePairs) {
      const assetId = node.data.assetId as string;
      const anchor = readImageEdgeAnchor(edge.data);
      if (anchor.role === "first") {
        if (!firstFrameAssetId) {
          firstFrameAssetId = assetId;
          firstFrameNode = node;
        }
      } else if (anchor.role === "last") {
        if (!lastFrameAssetId) lastFrameAssetId = assetId;
      } else {
        middleFrames.push({ assetId, position: anchor.position });
      }
    }
    if (!firstFrameAssetId && imagePairs.length > 0) {
      firstFrameAssetId = imagePairs[0].node.data.assetId as string;
      firstFrameNode = imagePairs[0].node;
    }
    middleFrames.sort((a, b) => a.position - b.position);

    let handoffFromShotId: string | undefined;
    if (shot.mode === "i2v" && shot.continueFromPrev) {
      const shotIdx = orderedShots.findIndex((s) => s.id === shot.id);
      const prevShot = shotIdx > 0 ? orderedShots[shotIdx - 1] : undefined;
      if (prevShot) {
        const prevPendingInDb =
          enqueuedInBatchShotIds.has(prevShot.id) ||
          (
            await db
              .select({ id: tasks.id })
              .from(tasks)
              .innerJoin(generations, eq(tasks.generationId, generations.id))
              .where(
                and(
                  eq(generations.shotId, prevShot.id),
                  inArray(tasks.status, ["queued", "running"])
                )
              )
              .limit(1)
          ).length > 0;

        if (prevPendingInDb) {
          handoffFromShotId = prevShot.id;
        } else {
          const prevDoneGens = await db
            .select({ id: generations.id, assetId: generations.assetId })
            .from(generations)
            .where(
              and(
                eq(generations.shotId, prevShot.id),
                eq(generations.status, "done"),
                isNull(generations.discardedAt)
              )
            )
            .orderBy(desc(generations.completedAt), desc(generations.createdAt))
            .limit(1);
          const prevDone = prevDoneGens.find((g) => Boolean(g.assetId));
          const hasManualCustomFirstFrame = Boolean(
            firstFrameNode && !firstFrameNode.data.extractedFromShotId
          );

          if (prevDone) {
            if (!hasManualCustomFirstFrame) {
              try {
                const extracted = await extractImpl(db, {
                  shotId: prevShot.id,
                  action: "attach_next",
                  generationId: prevDone.id,
                  targetShotId: shot.id,
                });
                firstFrameAssetId = extracted.asset.id;
                const refreshedEpisode = await db.query.episodes.findFirst({
                  where: eq(episodes.id, shot.episodeId),
                });
                if (refreshedEpisode) {
                  ctx.episode = refreshedEpisode;
                }
              } catch (err) {
                skip(`自动提取前镜尾帧失败：${(err as Error).message}`);
                continue;
              }
            }
          } else if (!firstFrameAssetId) {
            skip("前镜尚未生成视频且不在队列中，请先渲染前镜或一并入队");
            continue;
          }
        }
      }
    }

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

    if (shot.mode === "i2v" && !firstFrameAssetId && !handoffFromShotId) {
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
    if (resolved.sanitizedChanges?.length) {
      input.log?.(
        `[h3] 入队自动清洗 (${shot.name}): ${resolved.sanitizedChanges.join("、")}`
      );
    }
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
            ...(firstFrameAssetId ? { refImageAssetId: firstFrameAssetId } : {}),
            ...(lastFrameAssetId ? { lastFrameAssetId } : {}),
            ...(middleFrames.length > 0 ? { middleFrames } : {}),
            ...(handoffFromShotId ? { handoffFromShotId } : {}),
          }
        : {}),
      ...(mode === "ref2va" ? { refImageAssetIds } : {}),
      ...(resolved.sanitizedChanges?.length
        ? { sanitizedChanges: resolved.sanitizedChanges }
        : {}),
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
    enqueuedInBatchShotIds.add(shot.id);
    result.queued.push({ shotId: shot.id, generationId, taskId });
  }

  return result;
}

