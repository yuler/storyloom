import type {
  ColabFailureStage,
  ColabShotStatus,
  GenerationParams,
} from "@storyloom/shared";
import { and, eq } from "drizzle-orm";
import type { AppDb } from "../db";
import {
  colabShotRuns,
  episodes,
  projects,
  runs,
  shots,
} from "../db/schema";
import { newId, nowIso } from "../lib/ids";

export interface ParsedRemoteMetrics {
  gpuName: string | null;
  vramGb: number | null;
  setupComfyuiSec: number | null;
  downloadWeightsSec: number | null;
  startServerSec: number | null;
  totalSetupSec: number | null;
  shotElapsedSec: Map<string, number>;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

export function parseRemoteMetrics(remote: unknown): ParsedRemoteMetrics {
  const empty: ParsedRemoteMetrics = {
    gpuName: null,
    vramGb: null,
    setupComfyuiSec: null,
    downloadWeightsSec: null,
    startServerSec: null,
    totalSetupSec: null,
    shotElapsedSec: new Map(),
  };
  if (!remote || typeof remote !== "object") return empty;
  const obj = remote as Record<string, unknown>;

  const gpu =
    obj.gpu && typeof obj.gpu === "object"
      ? (obj.gpu as Record<string, unknown>)
      : null;
  const timings =
    obj.timings_sec && typeof obj.timings_sec === "object"
      ? (obj.timings_sec as Record<string, unknown>)
      : null;

  const shotElapsedSec = new Map<string, number>();
  if (Array.isArray(obj.shots)) {
    for (const item of obj.shots) {
      if (!item || typeof item !== "object") continue;
      const s = item as Record<string, unknown>;
      const id = asNonEmptyString(s.id);
      const sec = asFiniteNumber(s.elapsed_sec);
      if (id && sec !== null && sec >= 0) {
        shotElapsedSec.set(id, sec);
      }
    }
  }

  return {
    gpuName: gpu ? asNonEmptyString(gpu.gpu_name) : null,
    vramGb: gpu ? asFiniteNumber(gpu.vram_gb) : null,
    setupComfyuiSec: timings ? asFiniteNumber(timings.setup_comfyui) : null,
    downloadWeightsSec: timings
      ? asFiniteNumber(timings.download_weights)
      : null,
    startServerSec: timings ? asFiniteNumber(timings.start_server) : null,
    totalSetupSec: timings ? asFiniteNumber(timings.total_setup) : null,
    shotElapsedSec,
  };
}

/**
 * Estimate per-shot CU consumption from hourly GPU rate and GPU-occupied time.
 * Prefers `renderSec` so overlapped background downloads do not double-count CU.
 */
export function computeEstimatedShotCu(
  ratePerHour: number | null | undefined,
  renderSec: number | null | undefined,
  totalSec: number | null | undefined
): number | null {
  if (
    typeof ratePerHour !== "number" ||
    !Number.isFinite(ratePerHour) ||
    ratePerHour <= 0
  ) {
    return null;
  }
  const activeSec =
    typeof renderSec === "number" && Number.isFinite(renderSec) && renderSec > 0
      ? renderSec
      : typeof totalSec === "number" &&
          Number.isFinite(totalSec) &&
          totalSec > 0
        ? totalSec
        : null;
  if (activeSec === null) return null;
  return Number(((ratePerHour * activeSec) / 3600).toFixed(4));
}

function countRefImages(params: GenerationParams): number {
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

export interface RecordColabShotRunInput {
  runId: string | null;
  taskId: string;
  generationId: string;
  shotId: string;
  params: GenerationParams;
  colabUser: string | null;
  gpu: string | null;
  gpuName: string | null;
  ratePerHour: number | null;
  status: ColabShotStatus;
  failureStage?: ColabFailureStage | null;
  error?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  uploadWaitSec?: number | null;
  renderSec?: number | null;
  downloadSec?: number | null;
  totalSec?: number | null;
  outputBytes?: number | null;
}

export async function recordColabShotRun(
  db: AppDb,
  input: RecordColabShotRunInput
): Promise<void> {
  const [context] = await db
    .select({
      shotName: shots.name,
      episodeId: episodes.id,
      episodeName: episodes.name,
      projectId: projects.id,
      projectName: projects.name,
    })
    .from(shots)
    .leftJoin(episodes, eq(shots.episodeId, episodes.id))
    .leftJoin(projects, eq(episodes.projectId, projects.id))
    .where(eq(shots.id, input.shotId))
    .limit(1);

  const renderSec = input.renderSec ?? null;
  const totalSec = input.totalSec ?? null;
  const estimatedCu = computeEstimatedShotCu(
    input.ratePerHour,
    renderSec,
    totalSec
  );

  await db.insert(colabShotRuns).values({
    id: newId("csr"),
    runId: input.runId,
    taskId: input.taskId,
    generationId: input.generationId,
    projectId: context?.projectId ?? null,
    projectName: context?.projectName ?? null,
    episodeId: context?.episodeId ?? null,
    episodeName: context?.episodeName ?? null,
    shotId: input.shotId,
    shotName: input.params.shotName || context?.shotName || input.generationId,
    colabUser: input.colabUser,
    gpu: input.gpu,
    gpuName: input.gpuName,
    mode: input.params.mode ?? "t2v",
    width: input.params.width ?? null,
    height: input.params.height ?? null,
    length: input.params.length ?? null,
    steps: input.params.steps ?? null,
    refImageCount: countRefImages(input.params),
    seed: input.params.seed ?? null,
    status: input.status,
    failureStage: input.failureStage ?? null,
    error: input.error ?? null,
    startedAt: input.startedAt ?? null,
    endedAt: input.endedAt ?? nowIso(),
    uploadWaitSec: input.uploadWaitSec ?? null,
    renderSec,
    downloadSec: input.downloadSec ?? null,
    totalSec,
    outputBytes: input.outputBytes ?? null,
    ratePerHour: input.ratePerHour,
    estimatedCu,
  });
}

export async function applyRemoteMetricsToRun(
  db: AppDb,
  runId: string,
  remote: unknown,
  ratePerHour: number | null
): Promise<ParsedRemoteMetrics> {
  const parsed = parseRemoteMetrics(remote);
  const runPatch: Partial<typeof runs.$inferInsert> = {};
  if (parsed.gpuName) runPatch.gpuName = parsed.gpuName;
  if (parsed.vramGb !== null) runPatch.vramGb = parsed.vramGb;
  if (parsed.setupComfyuiSec !== null)
    runPatch.setupComfyuiSec = parsed.setupComfyuiSec;
  if (parsed.downloadWeightsSec !== null)
    runPatch.downloadWeightsSec = parsed.downloadWeightsSec;
  if (parsed.startServerSec !== null)
    runPatch.startServerSec = parsed.startServerSec;
  if (Object.keys(runPatch).length > 0) {
    await db.update(runs).set(runPatch).where(eq(runs.id, runId));
  }

  for (const [generationId, elapsedSec] of parsed.shotElapsedSec.entries()) {
    const [existing] = await db
      .select()
      .from(colabShotRuns)
      .where(
        and(
          eq(colabShotRuns.runId, runId),
          eq(colabShotRuns.generationId, generationId)
        )
      )
      .limit(1);
    if (!existing) continue;
    const effectiveRate = existing.ratePerHour ?? ratePerHour;
    const patch: Partial<typeof colabShotRuns.$inferInsert> = {
      renderSec: elapsedSec,
      estimatedCu: computeEstimatedShotCu(
        effectiveRate,
        elapsedSec,
        existing.totalSec
      ),
    };
    if (parsed.gpuName && !existing.gpuName) patch.gpuName = parsed.gpuName;
    await db
      .update(colabShotRuns)
      .set(patch)
      .where(eq(colabShotRuns.id, existing.id));
  }

  return parsed;
}
