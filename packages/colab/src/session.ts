import { existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import type { RunnerEndStatus, RunnerEvent, RunnerPhaseName } from "@storyloom/shared";
import { sleep } from "./exec";
import { prepareRemoteJob } from "./prepareJob";
import {
  AbortedError,
  ColabAuthError,
  type CreatedSessionResult,
  type CreateSessionOptions,
  type RenderOnSessionOptions,
  type RunSummary,
  type ShotResult,
} from "./types";

const round = (n: number, digits = 1) => Number(n.toFixed(digits));

/**
 * Allocate a Colab GPU (with round-robin retry pool, e.g. A100 <-> L4), upload
 * `remote_worker.py`, and run `setup` (ComfyUI + default fl2va weights + server)
 * so the session is ready for instant rendering. If setup fails or is aborted,
 * stops the session before throwing.
 */
export async function createColabSession(
  opts: CreateSessionOptions
): Promise<CreatedSessionResult> {
  const {
    backend,
    session,
    signal,
    allocRetryDelayMs = 5_000,
    maxAllocRounds = Number.POSITIVE_INFINITY,
  } = opts;
  const emit = (e: RunnerEvent) => opts.onEvent?.(e);
  const log = opts.log ?? (() => {});
  const gpus = opts.gpu
    .split(",")
    .map((g) => g.trim())
    .filter(Boolean);
  if (gpus.length === 0) throw new Error("No GPU candidates");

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
  log(`[colab] Balance before session create: ${usageBefore.balance} CU`);

  let gpu: string | null = null;
  let allocated = false;

  try {
    await phase("allocate", async () => {
      let lastErr: Error | null = null;
      let attempt = 0;
      for (let roundNum = 1; roundNum <= maxAllocRounds; roundNum++) {
        for (const candidate of gpus) {
          if (signal?.aborted) throw new AbortedError();
          attempt += 1;
          emit({ type: "alloc_start", gpu: candidate, attempt });
          try {
            await backend.allocate(session, candidate);
            emit({ type: "alloc", gpu: candidate, attempt, ok: true });
            gpu = candidate;
            allocated = true;
            return;
          } catch (err) {
            if (err instanceof AbortedError || err instanceof ColabAuthError) throw err;
            lastErr = err as Error;
            emit({
              type: "alloc",
              gpu: candidate,
              attempt,
              ok: false,
              error: lastErr.message,
            });
            log(
              `[warn] Failed to allocate ${candidate} (attempt #${attempt}): ${lastErr.message}`
            );
            if (roundNum < maxAllocRounds || candidate !== gpus[gpus.length - 1]) {
              if (allocRetryDelayMs > 0) {
                await sleep(allocRetryDelayMs, signal);
              }
            }
          }
        }
      }
      throw lastErr ?? new Error("No GPU candidates");
    });

    await phase("upload", () => backend.uploadWorker(session));
    await phase("setup", () => backend.phase(session, "setup"));

    const usageAfter = await backend.usage().catch(() => null);
    const cuAfter = usageAfter?.balance ?? null;
    const cuUsed =
      usageBefore.balance !== null && cuAfter !== null
        ? round(usageBefore.balance - cuAfter, 4)
        : null;
    if (cuAfter !== null || cuUsed !== null) {
      emit({ type: "cu", balance: cuAfter, used: cuUsed });
    }

    return {
      session,
      gpu: gpu!,
      cuBefore: usageBefore.balance,
      cuAfter,
      cuUsed,
      ratePerHour: usageAfter?.ratePerHour ?? usageBefore.ratePerHour,
      wallSec: elapsed(t0),
    };
  } catch (err) {
    if (allocated) {
      emit({ type: "phase", name: "stop", state: "start" });
      const tStop = Date.now();
      try {
        await backend.stop(session);
      } catch (stopErr) {
        log(`[warn] colab stop after setup failure failed: ${(stopErr as Error).message}`);
      }
      emit({ type: "phase", name: "stop", state: "end", sec: elapsed(tStop) });
    }
    throw err;
  }
}

/**
 * Render a batch of shots on an already-ready Colab session without stopping it.
 * Uploads job.json + refs, renders each shot sequentially, downloads clips, and
 * enforces cumulative session CU budget if provided.
 */
export async function renderShotsOnSession(
  opts: RenderOnSessionOptions
): Promise<RunSummary> {
  const { backend, session, outDir, signal, budgetCu } = opts;
  const emit = (e: RunnerEvent) => opts.onEvent?.(e);
  const log = opts.log ?? (() => {});
  const { job, uploads } = prepareRemoteJob(opts.job, opts.baseDir);
  mkdirSync(outDir, { recursive: true });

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

  let cuBefore = opts.sessionCuBefore ?? null;
  if (cuBefore === null) {
    const u = await backend.usage().catch(() => null);
    cuBefore = u?.balance ?? null;
  }

  let status: RunnerEndStatus = "done";
  let error: string | undefined;
  const prefetchAbort = new AbortController();

  try {
    await phase("upload", () =>
      backend.prepare(session, JSON.stringify(job, null, 2), uploads)
    );

    // Session warm-up only fetches fl2va weights; pull ref2va ones in the background
    // while earlier shots render. Failure is non-fatal: render falls back to on-demand.
    if (job.shots.some((s) => s.mode === "ref2va")) {
      void backend
        .phase(session, "prefetch", undefined, { signal: prefetchAbort.signal })
        .catch((err: Error) => {
          if (prefetchAbort.signal.aborted || signal?.aborted) return;
          log(`[warn] 后台预取 ref2va 权重失败，将在首个 ref2va 镜头时按需下载: ${err.message}`);
        });
    }

    await phase("render", async () => {
      for (const shot of job.shots) {
        if (signal?.aborted) throw new AbortedError();
        if (await opts.shouldSkip?.(shot.id)) {
          log(`[skip] ${shot.id} 已从队列移除，跳过`);
          continue;
        }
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

        const used = await checkUsage();
        if (budgetCu !== undefined && used !== null && used >= budgetCu) {
          status = "budget";
          log(`[budget] Session spent ${used} CU >= budget ${budgetCu}, stopping.`);
          return;
        }
      }
    });
  } catch (err) {
    if (err instanceof AbortedError) {
      status = "aborted";
    } else {
      status = "error";
      error = (err as Error).message;
      log(`[error] ${error}`);
    }
  } finally {
    prefetchAbort.abort();
  }

  async function checkUsage(): Promise<number | null> {
    try {
      const u = await backend.usage();
      const used =
        cuBefore !== null && u.balance !== null
          ? round(cuBefore - u.balance, 4)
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
    cuBefore !== null && cuAfter !== null ? round(cuBefore - cuAfter, 4) : null;

  return {
    status,
    gpu: job.gpu,
    cuBefore,
    cuAfter,
    cuUsed,
    wallSec: elapsed(t0),
    error,
    shots,
  };
}
