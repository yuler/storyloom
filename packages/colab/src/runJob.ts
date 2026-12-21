import { existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import type { RunnerEndStatus, RunnerEvent, RunnerPhaseName } from "@storyloom/shared";
import { prepareRemoteJob } from "./prepareJob";
import {
  AbortedError,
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
  const { job, uploads } = prepareRemoteJob(opts.job, opts.baseDir);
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
            if (err instanceof AbortedError) throw err;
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

    await phase("upload", () =>
      backend.prepare(session, JSON.stringify(job, null, 2), uploads)
    );
    if (!reuseSession) {
      await phase("setup", () => backend.phase(session, "setup"));
    }

    await phase("render", async () => {
      for (const shot of job.shots) {
        if (signal?.aborted) throw new AbortedError();
        const fileName = `${shot.id}.mp4`;
        const localClip = path.join(outDir, fileName);
        const tShot = Date.now();
        emit({ type: "shot_start", shot_id: shot.id });
        try {
          const already = existsSync(localClip) && statSync(localClip).size > 0;
          if (!already) {
            if (!(await backend.remoteClipExists(session, fileName))) {
              await backend.phase(session, "render", shot.id);
            }
            await backend.download(session, fileName, localClip);
          }
          const sec = elapsed(tShot);
          shots[shot.id] = { status: "done", path: localClip, sec };
          emit({ type: "shot_done", shot_id: shot.id, path: localClip, sec });
        } catch (err) {
          if (err instanceof AbortedError) throw err;
          const message = (err as Error).message;
          shots[shot.id] = { status: "failed", error: message };
          emit({ type: "shot_error", shot_id: shot.id, error: message });
        }

        const used = await currentUsage();
        if (budgetCu !== undefined && used !== null && used >= budgetCu) {
          status = "budget";
          log(`[budget] Spent ${used} CU >= budget ${budgetCu}, stopping.`);
          return;
        }
      }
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

  async function currentUsage(): Promise<number | null> {
    try {
      const u = await backend.usage();
      const used =
        usageBefore.balance !== null && u.balance !== null
          ? round(usageBefore.balance - u.balance, 4)
          : null;
      emit({ type: "cu", balance: u.balance, used });
      return used;
    } catch {
      return null;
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
