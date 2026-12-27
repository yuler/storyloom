import { GenerationParamsSchema, type GenerationParams } from "@storyloom/shared";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { AppDb } from "../db";
import { generations, tasks } from "../db/schema";
import { extractShotLastFrame } from "../lib/extractLastFrame";
import { nowIso, parseJson } from "../lib/ids";

export const CHAIN_BLOCKED_ERROR =
  "前镜渲染失败，接力长镜已阻断，未用旧图硬跑";

export type ExtractLastFrameFn = typeof extractShotLastFrame;

export type HandoffDependencyState =
  | { status: "waiting" }
  | { status: "ready"; sourceGenerationId: string }
  | { status: "blocked"; reason: string };

/**
 * Inspect whether a preceding shot is still pending, ready with a usable video,
 * or failed/unavailable so a chained long-take shot can decide whether to wait,
 * extract its real last frame, or block.
 */
export async function getHandoffDependencyState(
  db: AppDb,
  prevShotId: string
): Promise<HandoffDependencyState> {
  const activePrevTasks = await db
    .select({ id: tasks.id })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .where(
      and(
        eq(generations.shotId, prevShotId),
        inArray(tasks.status, ["queued", "running"])
      )
    )
    .limit(1);

  if (activePrevTasks.length > 0) {
    return { status: "waiting" };
  }

  const latestPrevTask = await db
    .select({
      status: tasks.status,
      generationId: tasks.generationId,
      assetId: generations.assetId,
      discardedAt: generations.discardedAt,
    })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .where(eq(generations.shotId, prevShotId))
    .orderBy(desc(tasks.createdAt))
    .limit(1);

  if (latestPrevTask[0]?.status === "failed") {
    return { status: "blocked", reason: CHAIN_BLOCKED_ERROR };
  }

  const doneGens = await db
    .select({ id: generations.id, assetId: generations.assetId })
    .from(generations)
    .where(
      and(
        eq(generations.shotId, prevShotId),
        eq(generations.status, "done"),
        isNull(generations.discardedAt)
      )
    )
    .orderBy(desc(generations.completedAt), desc(generations.createdAt))
    .limit(1);

  const usable = doneGens.find((g) => Boolean(g.assetId));
  if (usable) {
    return { status: "ready", sourceGenerationId: usable.id };
  }

  return { status: "blocked", reason: CHAIN_BLOCKED_ERROR };
}

/**
 * Mark all queued chained tasks depending on `failedShotId` (transitively A -> B -> C)
 * as `failed` with a clear message so the queue can settle cleanly without wasting CU.
 */
export async function blockDependentHandoffTasks(
  db: AppDb,
  failedShotId: string,
  reason: string = CHAIN_BLOCKED_ERROR
): Promise<Array<{ taskId: string; generationId: string; shotId: string; shotName: string }>> {
  const blocked: Array<{
    taskId: string;
    generationId: string;
    shotId: string;
    shotName: string;
  }> = [];
  const frontier = [failedShotId];
  const visited = new Set<string>([failedShotId]);

  while (frontier.length > 0) {
    const sourceShotId = frontier.shift()!;
    const queued = await db
      .select({ task: tasks, generation: generations })
      .from(tasks)
      .innerJoin(generations, eq(tasks.generationId, generations.id))
      .where(eq(tasks.status, "queued"));

    for (const row of queued) {
      const parsed = GenerationParamsSchema.safeParse(
        parseJson(row.generation.paramsSnapshotJson, {})
      );
      if (!parsed.success) continue;
      if (parsed.data.handoffFromShotId !== sourceShotId) continue;

      const now = nowIso();
      await db
        .update(tasks)
        .set({ status: "failed", error: reason, updatedAt: now })
        .where(eq(tasks.id, row.task.id));
      await db
        .update(generations)
        .set({ status: "failed", error: reason })
        .where(eq(generations.id, row.generation.id));

      blocked.push({
        taskId: row.task.id,
        generationId: row.generation.id,
        shotId: row.generation.shotId,
        shotName: parsed.data.shotName,
      });

      if (!visited.has(row.generation.shotId)) {
        visited.add(row.generation.shotId);
        frontier.push(row.generation.shotId);
      }
    }
  }

  return blocked;
}

/**
 * Extract the real last frame of `completedShotId` and inject it into any queued
 * chained long-take task waiting on it, syncing the canvas node and clearing
 * `handoffFromShotId` so the dependent task becomes ready to pre-upload and render.
 */
export async function completeHandoffForDependentTasks(
  db: AppDb,
  completedShotId: string,
  completedGenerationId: string,
  extractImpl: ExtractLastFrameFn = extractShotLastFrame
): Promise<
  Array<{
    taskId: string;
    generationId: string;
    shotId: string;
    shotName: string;
    extractedAssetId: string;
  }>
> {
  const queued = await db
    .select({ task: tasks, generation: generations })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .where(eq(tasks.status, "queued"));

  const updated: Array<{
    taskId: string;
    generationId: string;
    shotId: string;
    shotName: string;
    extractedAssetId: string;
  }> = [];

  for (const row of queued) {
    const parsed = GenerationParamsSchema.safeParse(
      parseJson(row.generation.paramsSnapshotJson, {})
    );
    if (!parsed.success) continue;
    if (parsed.data.handoffFromShotId !== completedShotId) continue;

    try {
      const extracted = await extractImpl(db, {
        shotId: completedShotId,
        action: "attach_next",
        generationId: completedGenerationId,
        targetShotId: row.generation.shotId,
      });
      const nextParams: GenerationParams = {
        ...parsed.data,
        refImageAssetId: extracted.asset.id,
      };
      delete nextParams.handoffFromShotId;

      await db
        .update(generations)
        .set({ paramsSnapshotJson: JSON.stringify(nextParams) })
        .where(eq(generations.id, row.generation.id));

      updated.push({
        taskId: row.task.id,
        generationId: row.generation.id,
        shotId: row.generation.shotId,
        shotName: parsed.data.shotName,
        extractedAssetId: extracted.asset.id,
      });
    } catch (err) {
      const message = `提取前镜真实尾帧失败，接力长镜已阻断：${(err as Error).message}`;
      const now = nowIso();
      await db
        .update(tasks)
        .set({ status: "failed", error: message, updatedAt: now })
        .where(eq(tasks.id, row.task.id));
      await db
        .update(generations)
        .set({ status: "failed", error: message })
        .where(eq(generations.id, row.generation.id));
      await blockDependentHandoffTasks(db, row.generation.shotId, CHAIN_BLOCKED_ERROR);
    }
  }

  return updated;
}
