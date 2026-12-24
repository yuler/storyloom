import { rmSync } from "node:fs";
import path from "node:path";
import type { GenerationParams, RunnerEvent, RunnerPhaseName } from "@storyloom/shared";
import { renderShotsOnSession, type ColabBackend, type RunSummary } from "@storyloom/colab";
import { asc, eq, inArray } from "drizzle-orm";
import { getRunsDir } from "../config";
import type { AppDb } from "../db";
import { runs, tasks } from "../db/schema";
import { gpuChain, writeRunFiles } from "./jobFiles";
import { applyRemoteMetricsToRun, recordColabShotRun } from "./colabMetrics";
import {
  failShotTask,
  finishShotTask,
  settleUnfinishedTasks,
  type GenerationRow,
  type TaskRow,
} from "./store";

export interface RenderBatchParams {
  db: AppDb;
  runId: string;
  sessionName: string;
  gpu: string | null;
  gpuName?: string | null;
  colabUser?: string | null;
  ratePerHour?: number | null;
  cuBefore: number | null;
  budget: number | null;
  /** Live budget lookup so "+5 CU" takes effect mid-batch; falls back to `budget`. */
  getBudget?: () => number | null;
  rows: Array<{
    task: TaskRow;
    generation: GenerationRow;
    params: GenerationParams;
  }>;
  backend: ColabBackend;
  signal: AbortSignal;
  log: (line: string) => void;
  onPhase: (phase: RunnerPhaseName) => void;
  onShotStart: (generationId: string) => void;
  onShotSettle?: (generationId: string) => void;
  onCu: (balance: number | null, used: number | null) => void;
  notify: () => void;
}

export async function executeRenderBatch(
  p: RenderBatchParams
): Promise<RunSummary | null> {
  const batchDir = path.join(getRunsDir(), `${p.runId}-${Date.now()}`);
  const taskByGeneration = new Map(p.rows.map((r) => [r.generation.id, r]));
  const pending: Promise<unknown>[] = [];
  const patchRun = (patch: Partial<typeof runs.$inferInsert>) =>
    p.db.update(runs).set(patch).where(eq(runs.id, p.runId));

  const onEvent = (e: RunnerEvent) => {
    const job = async () => {
      switch (e.type) {
        case "phase":
          if (e.state === "start") p.onPhase(e.name);
          break;
        case "shot_start": {
          p.onShotStart(e.shot_id);
          const idx = p.rows.findIndex((r) => r.generation.id === e.shot_id);
          if (idx >= 0) {
            p.log(
              `[task] 当前任务 ${idx + 1}/${p.rows.length}：${p.rows[idx].params.shotName || e.shot_id}`
            );
          }
          break;
        }
        case "shot_done": {
          const row = taskByGeneration.get(e.shot_id);
          if (row) {
            await finishShotTask(p.db, row, e.path);
            await recordColabShotRun(p.db, {
              runId: p.runId,
              taskId: row.task.id,
              generationId: row.generation.id,
              shotId: row.generation.shotId,
              params: row.params,
              colabUser: p.colabUser ?? null,
              gpu: p.gpu,
              gpuName: p.gpuName ?? null,
              ratePerHour: p.ratePerHour ?? null,
              status: "done",
              startedAt: e.started_at ?? null,
              endedAt: e.ended_at ?? null,
              uploadWaitSec: e.upload_wait_sec ?? null,
              renderSec: e.render_sec ?? null,
              downloadSec: e.download_sec ?? null,
              totalSec: e.sec,
              outputBytes: e.output_bytes ?? null,
            });
          }
          p.onShotSettle?.(e.shot_id);
          break;
        }
        case "shot_error": {
          const row = taskByGeneration.get(e.shot_id);
          if (row) {
            await failShotTask(p.db, row.task.id, row.generation.id, e.error);
            await recordColabShotRun(p.db, {
              runId: p.runId,
              taskId: row.task.id,
              generationId: row.generation.id,
              shotId: row.generation.shotId,
              params: row.params,
              colabUser: p.colabUser ?? null,
              gpu: p.gpu,
              gpuName: p.gpuName ?? null,
              ratePerHour: p.ratePerHour ?? null,
              status: "failed",
              failureStage: e.failure_stage ?? "unknown",
              error: e.error,
              startedAt: e.started_at ?? null,
              endedAt: e.ended_at ?? null,
              uploadWaitSec: e.upload_wait_sec ?? null,
              renderSec: e.render_sec ?? null,
              downloadSec: e.download_sec ?? null,
              totalSec: e.sec ?? null,
            });
          }
          p.onShotSettle?.(e.shot_id);
          break;
        }
        case "cu":
          p.onCu(e.balance, e.used);
          if (e.used !== null) await patchRun({ cuUsed: e.used });
          break;
        default:
          break;
      }
      p.notify();
    };
    pending.push(job().catch((err) => p.log(`render event ${e.type} failed: ${err}`)));
  };

  let summary: RunSummary | null = null;
  let fatal: string | undefined;
  try {
    const job = await writeRunFiles(
      p.db,
      batchDir,
      { session: p.sessionName, gpu: gpuChain(p.gpu ?? "L4") },
      p.rows.map((r) => ({ id: r.generation.id, params: r.params }))
    );
    summary = await renderShotsOnSession({
      session: p.sessionName,
      job,
      baseDir: batchDir,
      outDir: path.join(batchDir, "out"),
      backend: p.backend,
      sessionCuBefore: p.cuBefore,
      budgetCu: p.budget ?? undefined,
      getBudgetCu: () => (p.getBudget ? p.getBudget() : p.budget) ?? undefined,
      // Honour drag-and-drop reordering of waiting tasks (earliest createdAt first).
      pickNextShot: async (ids) => {
        const rows = await p.db
          .select({ generationId: tasks.generationId })
          .from(tasks)
          .where(inArray(tasks.generationId, ids))
          .orderBy(asc(tasks.createdAt));
        return rows[0]?.generationId;
      },
      signal: p.signal,
      // A waiting task removed from the queue has no row left: skip its shot.
      shouldSkip: async (id) =>
        !(await p.db.query.tasks.findFirst({ where: eq(tasks.generationId, id) })),
      onEvent,
      log: p.log,
    });
  } catch (err) {
    fatal = (err as Error).message;
    p.log(`batch in run ${p.runId} crashed: ${fatal}`);
  }
  await Promise.all(pending);

  const requeue = summary?.status === "aborted" || summary?.status === "budget";
  await settleUnfinishedTasks(p.db, p.rows, requeue, fatal ?? summary?.error ?? "未完成");

  if (summary?.remote) {
    await applyRemoteMetricsToRun(
      p.db,
      p.runId,
      summary.remote,
      p.ratePerHour ?? null
    ).catch(() => {});
  }
  if (summary?.cuAfter != null || summary?.cuUsed != null) {
    p.onCu(summary.cuAfter, summary.cuUsed);
    if (summary.cuUsed != null) await patchRun({ cuUsed: summary.cuUsed });
  }
  rmSync(batchDir, { recursive: true, force: true });
  return summary;
}
