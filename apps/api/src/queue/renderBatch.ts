import { rmSync } from "node:fs";
import path from "node:path";
import type { GenerationParams, RunnerEvent, RunnerPhaseName } from "@storyloom/shared";
import {
  renderDynamicQueueOnSession,
  type ColabBackend,
  type DynamicShotSpec,
  type RunSummary,
} from "@storyloom/colab";
import { eq } from "drizzle-orm";
import { getRunsDir } from "../config";
import type { AppDb } from "../db";
import { runs } from "../db/schema";
import { gpuChain, prepareShotSpec } from "./jobFiles";
import { applyRemoteMetricsToRun, recordColabShotRun } from "./colabMetrics";
import {
  blockDependentHandoffTasks,
  completeHandoffForDependentTasks,
} from "./handoff";
import {
  claimNextQueuedTask,
  countQueuedTasks,
  failShotTask,
  finishShotTask,
  hasQueuedRef2vaTask,
  peekQueuedTasks,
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
  /** Live budget lookup so "+5 CU" takes effect mid-run; falls back to `budget`. */
  getBudget?: () => number | null;
  backend: ColabBackend;
  signal: AbortSignal;
  log: (line: string) => void;
  /** Register shot display name for log decoration as tasks are claimed. */
  onRegisterShotName?: (generationId: string, shotName: string) => void;
  /** Subscribe to queue mutations (enqueue / reorder / cancel) for live pre-upload reprioritization. */
  subscribeQueueChange?: (onChange: () => void) => () => void;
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
  const claimedRows: Array<{
    task: TaskRow;
    generation: GenerationRow;
    params: GenerationParams;
  }> = [];
  const taskByGeneration = new Map<
    string,
    { task: TaskRow; generation: GenerationRow; params: GenerationParams }
  >();
  const pending: Promise<unknown>[] = [];
  const drainPendingEvents = async () => {
    while (pending.length > 0) {
      const batch = pending.splice(0, pending.length);
      await Promise.all(batch);
    }
  };
  const patchRun = (patch: Partial<typeof runs.$inferInsert>) =>
    p.db.update(runs).set(patch).where(eq(runs.id, p.runId));
  const jobMeta = { session: p.sessionName, gpu: gpuChain(p.gpu ?? "L4") };

  const onEvent = (e: RunnerEvent) => {
    const job = async () => {
      switch (e.type) {
        case "phase":
          if (e.state === "start") p.onPhase(e.name);
          break;
        case "shot_start": {
          p.onShotStart(e.shot_id);
          const row = taskByGeneration.get(e.shot_id);
          const label = row?.params.shotName || e.shot_id;
          const remaining = await countQueuedTasks(p.db);
          const suffix = remaining > 0 ? `（剩余排队 ${remaining} 个）` : "";
          p.log(`[task] 开始渲染：${label}${suffix}`);
          if (row?.params.sanitizedChanges?.length) {
            p.log(
              `[h3] 自动清洗 (${label})：${row.params.sanitizedChanges.join("、")}`
            );
          }
          break;
        }
        case "shot_done": {
          const row = taskByGeneration.get(e.shot_id);
          if (row) {
            await finishShotTask(p.db, row, e.path);
            const handoffs = await completeHandoffForDependentTasks(
              p.db,
              row.generation.shotId,
              row.generation.id
            );
            for (const h of handoffs) {
              p.log(
                `[chain] 已从「${row.params.shotName || row.generation.shotId}」提取真实尾帧并注入接力镜「${h.shotName || h.shotId}」`
              );
            }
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
            const blocked = await blockDependentHandoffTasks(
              p.db,
              row.generation.shotId
            );
            for (const b of blocked) {
              p.log(
                `[chain] 前镜失败，已阻断接力镜「${b.shotName || b.shotId}」`
              );
            }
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
    summary = await renderDynamicQueueOnSession({
      session: p.sessionName,
      gpu: p.gpu,
      outDir: path.join(batchDir, "out"),
      backend: p.backend,
      sessionCuBefore: p.cuBefore,
      budgetCu: p.budget ?? undefined,
      getBudgetCu: () => (p.getBudget ? p.getBudget() : p.budget) ?? undefined,
      claimNextShot: async (): Promise<DynamicShotSpec | null> => {
        for (;;) {
          if (p.signal.aborted) return null;
          await drainPendingEvents();
          const row = await claimNextQueuedTask(p.db, p.runId);
          if (!row) return null;
          claimedRows.push(row);
          taskByGeneration.set(row.generation.id, row);
          p.onRegisterShotName?.(row.generation.id, row.params.shotName);
          p.notify();
          try {
            return await prepareShotSpec(p.db, jobMeta, {
              id: row.generation.id,
              params: row.params,
            });
          } catch (err) {
            const message = (err as Error).message;
            p.log(`[error] 准备任务失败 (${row.params.shotName || row.generation.id}): ${message}`);
            await failShotTask(p.db, row.task.id, row.generation.id, message);
            p.notify();
          }
        }
      },
      peekUpcomingShots: async (limit): Promise<DynamicShotSpec[]> => {
        const upcoming = await peekQueuedTasks(p.db, limit);
        const specs: DynamicShotSpec[] = [];
        for (const row of upcoming) {
          try {
            specs.push(
              await prepareShotSpec(p.db, jobMeta, {
                id: row.generation.id,
                params: row.params,
              })
            );
          } catch {
            // Invalid shot will be failed cleanly when claimed.
          }
        }
        return specs;
      },
      hasQueuedRef2va: () => hasQueuedRef2vaTask(p.db),
      subscribeQueueChange: p.subscribeQueueChange,
      signal: p.signal,
      onEvent,
      log: p.log,
    });
  } catch (err) {
    fatal = (err as Error).message;
    p.log(`batch in run ${p.runId} crashed: ${fatal}`);
  }
  try {
    await drainPendingEvents();

    const isDisconnect =
      Boolean(fatal) ||
      (summary?.status === "error" &&
        /(disconnect|closed|econnreset|timeout|timed out|preempt|terminated|ssh|broken pipe|not found)/i.test(
          summary.error ?? ""
        ));
    const requeue =
      summary?.status === "aborted" ||
      summary?.status === "budget" ||
      isDisconnect;
    if (isDisconnect) {
      p.log(
        `[recover] Colab 会话意外断开（${fatal ?? summary?.error ?? "unknown"}），未完成任务已自动退回队列，重连 Session 后可继续断点续跑。`
      );
    }
    await settleUnfinishedTasks(p.db, claimedRows, requeue, fatal ?? summary?.error ?? "未完成");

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
    if (!summary) {
      return {
        status: "error",
        gpu: p.gpu,
        cuBefore: p.cuBefore,
        cuAfter: null,
        cuUsed: null,
        wallSec: 0,
        error: fatal ?? "Render batch failed unexpectedly",
        shots: {},
      };
    }
    return summary;
  } finally {
    rmSync(batchDir, { recursive: true, force: true });
  }
}
