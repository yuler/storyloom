import { GenerationParamsSchema } from "@storyloom/shared";
import { eq, inArray } from "drizzle-orm";
import type { AppDb } from "./index";
import {
  assets,
  colabShotRuns,
  episodes,
  generations,
  projects,
  runs,
  shots,
  tasks,
} from "./schema";
import { newId, parseJson } from "../lib/ids";

function countRefImages(params: {
  refImageAssetId?: string | null;
  lastFrameAssetId?: string | null;
  middleFrames?: Array<{ assetId: string }>;
  refImageAssetIds?: string[];
}): number {
  const ids = new Set<string>();
  if (params.refImageAssetId) ids.add(params.refImageAssetId);
  if (params.lastFrameAssetId) ids.add(params.lastFrameAssetId);
  for (const frame of params.middleFrames ?? []) {
    if (frame.assetId) ids.add(frame.assetId);
  }
  for (const id of params.refImageAssetIds ?? []) {
    if (id) ids.add(id);
  }
  return ids.size;
}

/**
 * Idempotently backfill `colab_shot_runs` from historical finished `tasks`
 * so existing render history shows up immediately in the Colab Usage dashboard.
 */
export function backfillColabShotRuns(db: AppDb): void {
  const existingTaskIds = new Set(
    db
      .select({ taskId: colabShotRuns.taskId })
      .from(colabShotRuns)
      .all()
      .map((r) => r.taskId)
      .filter((id): id is string => Boolean(id))
  );

  const historical = db
    .select({
      task: tasks,
      generation: generations,
      shot: shots,
      episode: episodes,
      project: projects,
      run: runs,
      asset: assets,
    })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .leftJoin(shots, eq(generations.shotId, shots.id))
    .leftJoin(episodes, eq(shots.episodeId, episodes.id))
    .leftJoin(projects, eq(episodes.projectId, projects.id))
    .leftJoin(runs, eq(tasks.runId, runs.id))
    .leftJoin(assets, eq(generations.assetId, assets.id))
    .where(inArray(tasks.status, ["done", "failed", "skipped"]))
    .all();

  const toInsert: Array<typeof colabShotRuns.$inferInsert> = [];
  for (const row of historical) {
    if (existingTaskIds.has(row.task.id)) continue;
    const parsed = GenerationParamsSchema.safeParse(
      parseJson(row.generation.paramsSnapshotJson, {})
    );
    const params = parsed.success ? parsed.data : null;

    toInsert.push({
      id: newId("csr"),
      runId: row.task.runId ?? null,
      taskId: row.task.id,
      generationId: row.generation.id,
      projectId: row.project?.id ?? null,
      projectName: row.project?.name ?? null,
      episodeId: row.episode?.id ?? null,
      episodeName: row.episode?.name ?? null,
      shotId: row.shot?.id ?? row.generation.shotId ?? null,
      shotName: params?.shotName || row.shot?.name || row.generation.id,
      colabUser: row.run?.colabUser ?? null,
      gpu: row.run?.gpu ?? null,
      gpuName: row.run?.gpuName ?? null,
      mode: params?.mode ?? row.shot?.mode ?? "t2v",
      width: params?.width ?? null,
      height: params?.height ?? null,
      length: params?.length ?? null,
      steps: params?.steps ?? null,
      refImageCount: params ? countRefImages(params) : 0,
      seed: params?.seed ?? null,
      status: row.task.status,
      failureStage: row.task.status === "failed" ? "unknown" : null,
      error: row.task.error ?? row.generation.error ?? null,
      startedAt: null,
      endedAt: row.task.updatedAt || row.task.createdAt,
      uploadWaitSec: null,
      renderSec: null,
      downloadSec: null,
      totalSec: null,
      outputBytes: row.asset?.size ?? null,
      ratePerHour: row.run?.ratePerHour ?? null,
      estimatedCu: null,
    });
  }

  if (toInsert.length > 0) {
    db.insert(colabShotRuns).values(toInsert).run();
  }
}
