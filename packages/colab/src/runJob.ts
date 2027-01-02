import { mkdirSync } from "node:fs";
import type { RunnerEndStatus, RunnerEvent, RunnerPhaseName } from "@storyloom/shared";
import { prepareRemoteJob } from "./prepareJob";
import { runRenderPipeline } from "./renderPipeline";
import { createRefUploadQueue, type RefUploadQueue } from "./uploadQueue";
import {
  AbortedError,
  ColabAuthError,
  type RunJobOptions,
  type RunSummary,
  type ShotResult,
} from "./types";

const round = (n: number, digits = 1) => Number(n.toFixed(digits));

/**
 * Run a job on Colab: allocate (with GPU fallback) -> upload -> setup ->
 * render each shot (download as it finishes) -> always `stop` the session.
 * A failing shot does not stop the batch; setup/allocation failures do.
 */
export async function runJob(opts: RunJobOptions): Promise<RunSummary> {
  const { backend, outDir, signal, budgetCu, reuseSession, keepSession } = opts;
  const emit = (e: RunnerEvent) => opts.onEvent?.(e);
  const log = opts.log ?? (() => {});
  const { job, uploads, shotUploads } = prepareRemoteJob(opts.job, opts.baseDir);
  mkdirSync(outDir, { recursive: true });

  const gpus = (opts.gpu ?? job.gpu)
    .split(",")
    .map((g) => g.trim())
    .filter(Boolean);
  const session = job.session;
  const shots: Record<string, ShotResult> = {};
  for (const s of job.shots) shots[s.id] = { status: "skipped" };

  const t0 = Date.now();
  const elapsed = (since: number) => round((Date.now() - since) / 1000);
  const phase = async <T>(name: RunnerPhaseName, fn: () => Promise<T>) => {
    const since = Date.now();
    emit({ type: "phase", name, state: "start" });
    const result = await fn();
    emit({ type: "phase", name, state: "end", sec: elapsed(since) });
    return result;
  };

  const usageBefore = await backend.usage();
  emit({ type: "run_start", cu_before: usageBefore.balance });
  log(`[colab] Balance before: ${usageBefore.balance} CU`);

  let gpu: string | null = null;
  let allocated = false;
  let status: RunnerEndStatus = "done";
  let error: string | undefined;
  let remote: unknown;
  let uploadQueue: RefUploadQueue | null = null;

  try {
    if (!reuseSession) {
      await phase("allocate", async () => {
        let lastErr: Error | null = null;
        for (const [i, candidate] of gpus.entries()) {
          try {
            await backend.allocate(session, candidate);
            emit({ type: "alloc", gpu: candidate, attempt: i + 1, ok: true });
            gpu = candidate;
            allocated = true;
            return;
          } catch (err) {
            if (err instanceof AbortedError || err instanceof ColabAuthError) throw err;
            lastErr = err as Error;
            emit({
              type: "alloc",
              gpu: candidate,
              attempt: i + 1,
              ok: false,
              error: lastErr.message,
            });
            log(`[warn] Failed to allocate ${candidate}, trying next GPU...`);
          }
        }
        throw lastErr ?? new Error("No GPU candidates");
      });
    } else {
      gpu = gpus[0] ?? null;
    }

    uploadQueue = await phase("upload", async () => {
      await backend.prepare(session, JSON.stringify(job, null, 2), []);
      if (uploads.length === 0) return null;
      const queue = createRefUploadQueue({
        backend,
        session,
        uploads,
        shotUploads,
        signal,
        log,
      });
      uploadQueue = queue;
      if (job.shots.length > 0) {
        await queue.waitForShot(job.shots[0].id).catch((err) => {
          if (signal?.aborted || err instanceof AbortedError) throw new AbortedError();
        });
      }
      return queue;
    });
    if (!reuseSession) {
      await phase("setup", () => backend.phase(session, "setup"));
    }

    const activeUploads = uploadQueue;
    await phase("render", async () => {
      const { budgetExceeded } = await runRenderPipeline({
        backend,
        session,
        shots: job.shots,
        outDir,
        signal,
        cuBefore: usageBefore.balance,
        budgetCu,
        waitForShotUploads: activeUploads
          ? (shotId) => activeUploads.waitForShot(shotId)
          : undefined,
        onEvent: emit,
        log,
        results: shots,
      });
      if (budgetExceeded) status = "budget";
    });

    remote = await backend.remoteMetrics(session).catch(() => undefined);
  } catch (err) {
    if (err instanceof AbortedError) {
      status = "aborted";
    } else {
      status = "error";
      error = (err as Error).message;
      log(`[error] ${error}`);
    }
  } finally {
    await uploadQueue?.stop();
    if (allocated && !keepSession) {
      emit({ type: "phase", name: "stop", state: "start" });
      const tStop = Date.now();
      try {
        await backend.stop(session);
      } catch (stopErr) {
        log(`[warn] colab stop failed after retries: ${(stopErr as Error).message}`);
      }
      emit({ type: "phase", name: "stop", state: "end", sec: elapsed(tStop) });
    }
  }

  const usageAfter = await backend.usage().catch(() => null);
  const cuAfter = usageAfter?.balance ?? null;
  const cuUsed =
    usageBefore.balance !== null && cuAfter !== null
      ? round(usageBefore.balance - cuAfter, 4)
      : null;
  emit({ type: "run_end", status, cu_after: cuAfter, cu_used: cuUsed, error });

  return {
    status,
    gpu,
    cuBefore: usageBefore.balance,
    cuAfter,
    cuUsed,
    wallSec: elapsed(t0),
    error,
    shots,
    remote,
  };
}
