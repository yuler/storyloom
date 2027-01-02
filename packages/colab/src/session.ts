import { mkdirSync } from "node:fs";
import type { RunnerEndStatus, RunnerEvent, RunnerPhaseName } from "@storyloom/shared";
import { sleep } from "./exec";
import { prepareRemoteJob } from "./prepareJob";
import { runRenderPipeline } from "./renderPipeline";
import { createRefUploadQueue, type RefUploadQueue } from "./uploadQueue";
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
 * `remote_worker.py`, and run `setup` (ComfyUI + default fl2va weights + server;
 * `ref2va` weights are lazily prefetched in the background only when a batch
 * actually contains `ref2va` shots) so the session is ready for instant rendering.
 * If setup fails or is aborted, stops the session before throwing.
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
  let allocateSec: number | undefined;
  let setupSec: number | undefined;

  try {
    const tAlloc = Date.now();
    await phase("allocate", async () => {
      let lastErr: Error | null = null;
      let attempt = 0;
      for (let roundNum = 1; roundNum <= maxAllocRounds; roundNum++) {
        for (const candidate of gpus) {
          if (signal?.aborted) throw new AbortedError();
          attempt += 1;
          emit({ type: "alloc_start", gpu: candidate, attempt });
          try {
            const allocResult = await backend.allocate(session, candidate);
            const info = allocResult?.sessionInfo;
            const resolvedGpu = info?.gpu || candidate;
            emit({
              type: "alloc",
              gpu: resolvedGpu,
              attempt,
              ok: true,
              recovered: allocResult?.recovered,
              endpoint: info?.endpoint,
              shape: info?.shape,
              variant: info?.variant,
            });
            gpu = resolvedGpu;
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
    allocateSec = elapsed(tAlloc);

    await phase("upload", () => backend.uploadWorker(session));
    const tSetup = Date.now();
    await phase("setup", () => backend.phase(session, "setup"));
    setupSec = elapsed(tSetup);

    const [usageAfter, remote] = await Promise.all([
      backend.usage().catch((err) => {
        if (err instanceof AbortedError || signal?.aborted) throw new AbortedError();
        return null;
      }),
      backend.remoteMetrics(session).catch((err) => {
        if (err instanceof AbortedError || signal?.aborted) throw new AbortedError();
        return undefined;
      }),
    ]);
    if (signal?.aborted) throw new AbortedError();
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
      allocateSec,
      setupSec,
      remote,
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
  const { job, uploads, shotUploads } = prepareRemoteJob(opts.job, opts.baseDir);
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
  let uploadQueue: RefUploadQueue | null = null;

  try {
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
        const firstId = opts.pickNextShot
          ? (await opts.pickNextShot(job.shots.map((s) => s.id))) ?? job.shots[0].id
          : job.shots[0].id;
        // Wait only for the first shot's refs before entering render; swallow per-shot
        // upload errors here so runRenderPipeline isolates them to that shot.
        await queue.waitForShot(firstId).catch((err) => {
          if (signal?.aborted || err instanceof AbortedError) throw new AbortedError();
        });
      }
      return queue;
    });

    const activeUploads = uploadQueue;
    await phase("render", async () => {
      const { budgetExceeded } = await runRenderPipeline({
        backend,
        session,
        shots: job.shots,
        outDir,
        signal,
        cuBefore,
        budgetCu,
        getBudgetCu: opts.getBudgetCu,
        pickNextShot: opts.pickNextShot,
        shouldSkip: opts.shouldSkip,
        waitForShotUploads: activeUploads
          ? (shotId) => activeUploads.waitForShot(shotId)
          : undefined,
        onEvent: emit,
        log,
        results: shots,
      });
      if (budgetExceeded) status = "budget";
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
    await uploadQueue?.stop();
  }

  const [usageAfter, remote] = await Promise.all([
    backend.usage().catch(() => null),
    status === "aborted"
      ? Promise.resolve(undefined)
      : backend.remoteMetrics(session).catch(() => undefined),
  ]);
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
    remote,
  };
}
