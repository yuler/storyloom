import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type {
  Job,
  RunnerEndStatus,
  RunnerEvent,
  RunnerPhaseName,
} from "@storyloom/shared";
import {
  AbortedError,
  ColabAuthError,
  type ColabBackend,
  type RunSummary,
  type ShotResult,
  type Upload,
} from "./types";
import { DEFAULT_UPLOAD_CONCURRENCY } from "./uploadQueue";

const round = (n: number, digits = 1) => Number(n.toFixed(digits));
const DEFAULT_PREUPLOAD_WINDOW = 3;
const USAGE_SYNC_MARGIN_CU = 2;

export interface DynamicShotSpec {
  id: string;
  defaults: Job["defaults"];
  shot: Job["shots"][number];
  uploads: Upload[];
}

export interface RenderDynamicQueueOptions {
  session: string;
  gpu: string | null;
  outDir: string;
  backend: ColabBackend;
  sessionCuBefore?: number | null;
  budgetCu?: number;
  getBudgetCu?: () => number | undefined;
  /** Claim the next queued shot (highest priority) to render, or return null when empty. */
  claimNextShot: () => Promise<DynamicShotSpec | null>;
  /** Peek up to `limit` upcoming queued shots for background pre-uploading. */
  peekUpcomingShots: (limit: number) => Promise<DynamicShotSpec[]>;
  /** Return true if any queued shot in the queue needs ref2va weights. */
  hasQueuedRef2va?: () => Promise<boolean>;
  /** Subscribe to queue changes (enqueue / reorder / cancel) to refresh pre-upload priorities. */
  subscribeQueueChange?: (onChange: () => void) => () => void;
  preuploadWindow?: number;
  uploadConcurrency?: number;
  signal?: AbortSignal;
  onEvent?: (event: RunnerEvent) => void;
  log?: (line: string) => void;
}

interface UploadTaskEntry {
  key: string;
  run: () => Promise<void>;
  promise: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
  started: boolean;
  settled: boolean;
}

interface DynamicPreuploader {
  prioritize(specs: DynamicShotSpec[]): void;
  ensureReady(spec: DynamicShotSpec): Promise<void>;
  stop(): Promise<void>;
}

function createDynamicPreuploader(opts: {
  backend: ColabBackend;
  session: string;
  concurrency: number;
  signal?: AbortSignal;
  log: (line: string) => void;
}): DynamicPreuploader {
  const { backend, session, signal, log } = opts;
  const concurrency = Math.max(1, opts.concurrency);
  const entries = new Map<string, UploadTaskEntry>();
  const pending: string[] = [];
  const inFlight = new Set<Promise<void>>();
  let active = 0;
  let stopped = false;

  const ensureEntry = (key: string, run: () => Promise<void>): UploadTaskEntry => {
    const existing = entries.get(key);
    if (existing) return existing;
    let resolve!: () => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    // Prevent unhandled rejection when a background pre-upload fails before a shot awaits it.
    promise.catch(() => {});
    const entry: UploadTaskEntry = {
      key,
      run,
      promise,
      resolve,
      reject,
      started: false,
      settled: false,
    };
    entries.set(key, entry);
    pending.push(key);
    return entry;
  };

  const rejectPending = () => {
    while (pending.length > 0) {
      const key = pending.shift()!;
      const entry = entries.get(key);
      if (entry && !entry.started && !entry.settled) {
        entry.settled = true;
        entry.reject(new AbortedError());
      }
    }
  };

  const onAbort = () => {
    stopped = true;
    rejectPending();
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  const pump = () => {
    if (stopped || signal?.aborted) {
      rejectPending();
      return;
    }
    while (!stopped && !signal?.aborted && active < concurrency && pending.length > 0) {
      const key = pending.shift()!;
      const entry = entries.get(key);
      if (!entry || entry.started || entry.settled) continue;

      entry.started = true;
      active += 1;
      let task!: Promise<void>;
      task = (async () => {
        try {
          await entry.run();
          entry.settled = true;
          entry.resolve();
        } catch (err) {
          entry.settled = true;
          // Evict failed entries so transient pre-upload errors don't permanently poison shared refs.
          if (entries.get(key) === entry) {
            entries.delete(key);
          }
          entry.reject(err);
        } finally {
          active -= 1;
          inFlight.delete(task);
          pump();
        }
      })();
      inFlight.add(task);
    }
  };

  const registerSpec = (spec: DynamicShotSpec): string[] => {
    const keys: string[] = [];
    for (const upload of spec.uploads) {
      const key = `ref:${upload.remote}`;
      ensureEntry(key, async () => {
        const t0 = Date.now();
        const uploaded = await backend.uploadRef(session, upload);
        if (uploaded) {
          log(`[upload] 参考图 ${upload.name} (${round((Date.now() - t0) / 1000)}s)`);
        } else {
          log(`[upload] 参考图 ${upload.name} (已缓存跳过)`);
        }
      });
      keys.push(key);
    }
    const specKey = `shot:${spec.id}`;
    const shotPayload = JSON.stringify(
      { defaults: spec.defaults, shot: spec.shot },
      null,
      2
    );
    ensureEntry(specKey, async () => {
      if (backend.uploadShotSpec) {
        await backend.uploadShotSpec(session, spec.id, shotPayload);
      } else {
        const fallbackJob = JSON.stringify(
          {
            gpu: "L4",
            session,
            defaults: spec.defaults,
            shots: [spec.shot],
          },
          null,
          2
        );
        await backend.prepare(session, fallbackJob, []);
      }
    });
    keys.push(specKey);
    return keys;
  };

  const moveKeysToFront = (keys: string[]) => {
    const toFront: string[] = [];
    const seen = new Set<string>();
    for (const key of keys) {
      if (seen.has(key)) continue;
      seen.add(key);
      const idx = pending.indexOf(key);
      if (idx >= 0) {
        pending.splice(idx, 1);
        toFront.push(key);
      }
    }
    if (toFront.length > 0) {
      pending.unshift(...toFront);
    }
  };

  return {
    prioritize(specs) {
      if (stopped || signal?.aborted || specs.length === 0) return;
      const orderedKeys: string[] = [];
      for (const spec of specs) {
        orderedKeys.push(...registerSpec(spec));
      }
      moveKeysToFront(orderedKeys);
      pump();
    },

    async ensureReady(spec) {
      if (signal?.aborted) throw new AbortedError();
      const keys = registerSpec(spec);
      moveKeysToFront(keys);
      pump();
      await Promise.all(
        keys.map((key) => entries.get(key)?.promise ?? Promise.resolve())
      );
    },

    async stop() {
      stopped = true;
      signal?.removeEventListener("abort", onAbort);
      rejectPending();
      if (inFlight.size > 0) {
        await Promise.allSettled([...inFlight]);
      }
    },
  };
}

/**
 * Dynamically claim and render queued shots one at a time on an active Colab session.
 * Maintains a background pre-upload window for the next N queued shots (re-prioritized
 * whenever queue order changes) and overlaps the previous shot's clip download with
 * the next shot's GPU render.
 */
export async function renderDynamicQueueOnSession(
  opts: RenderDynamicQueueOptions
): Promise<RunSummary> {
  const { backend, session, outDir, signal, budgetCu } = opts;
  const emit = (e: RunnerEvent) => opts.onEvent?.(e);
  const log = opts.log ?? (() => {});
  const preuploadWindow = Math.max(1, opts.preuploadWindow ?? DEFAULT_PREUPLOAD_WINDOW);
  const uploadConcurrency = Math.max(
    1,
    opts.uploadConcurrency ?? DEFAULT_UPLOAD_CONCURRENCY
  );
  mkdirSync(outDir, { recursive: true });

  const shots: Record<string, ShotResult> = {};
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
  let inFlightDownload: Promise<void> | null = null;
  let inFlightUsage: Promise<void> | null = null;
  let lastKnownUsed: number | null = null;

  const preuploader = createDynamicPreuploader({
    backend,
    session,
    concurrency: uploadConcurrency,
    signal,
    log,
  });

  let refreshInFlight = false;
  let refreshQueued = false;
  const refreshPreupload = () => {
    if (signal?.aborted) return;
    if (refreshInFlight) {
      refreshQueued = true;
      return;
    }
    refreshInFlight = true;
    void (async () => {
      try {
        do {
          refreshQueued = false;
          if (signal?.aborted) break;
          const upcoming = await opts.peekUpcomingShots(preuploadWindow);
          preuploader.prioritize(upcoming);
        } while (refreshQueued && !signal?.aborted);
      } catch {
        // Upcoming shot prep errors are surfaced when that shot is actually claimed.
      } finally {
        refreshInFlight = false;
      }
    })();
  };

  const unsubscribeQueue = opts.subscribeQueueChange?.(refreshPreupload);

  const drainInFlightDownload = async () => {
    if (!inFlightDownload) return;
    const current = inFlightDownload;
    inFlightDownload = null;
    await current;
  };

  const drainInFlightUsage = async () => {
    if (!inFlightUsage) return;
    const current = inFlightUsage;
    inFlightUsage = null;
    await current;
  };

  const startDownload = (
    shotId: string,
    fileName: string,
    localClip: string,
    tShot: number,
    startedAt: string,
    uploadWaitSec: number,
    renderSec: number
  ): Promise<void> => {
    const partPath = `${localClip}.part`;
    const tDownload = Date.now();
    return (async () => {
      try {
        rmSync(partPath, { force: true });
        await backend.download(session, fileName, partPath);
        const size = existsSync(partPath) ? statSync(partPath).size : 0;
        if (size === 0) {
          throw new Error(`Downloaded clip is empty: ${fileName}`);
        }
        renameSync(partPath, localClip);
        const downloadSec = elapsed(tDownload);
        const sec = elapsed(tShot);
        const endedAt = new Date().toISOString();
        shots[shotId] = {
          status: "done",
          path: localClip,
          sec,
          uploadWaitSec,
          renderSec,
          downloadSec,
          outputBytes: size,
        };
        log(`[download] Ready ${shotId} (${fileName}, ${sec}s)`);
        emit({
          type: "shot_done",
          shot_id: shotId,
          path: localClip,
          sec,
          upload_wait_sec: uploadWaitSec,
          render_sec: renderSec,
          download_sec: downloadSec,
          output_bytes: size,
          started_at: startedAt,
          ended_at: endedAt,
        });
      } catch (err) {
        rmSync(partPath, { force: true });
        const message = (err as Error).message;
        const downloadSec = elapsed(tDownload);
        const sec = elapsed(tShot);
        const endedAt = new Date().toISOString();
        shots[shotId] = {
          status: "failed",
          error: message,
          sec,
          uploadWaitSec,
          renderSec,
          downloadSec,
          failureStage: "download",
        };
        log(`[download] Failed ${shotId} (${fileName}): ${message}`);
        emit({
          type: "shot_error",
          shot_id: shotId,
          error: message,
          failure_stage: "download",
          upload_wait_sec: uploadWaitSec,
          render_sec: renderSec,
          download_sec: downloadSec,
          sec,
          started_at: startedAt,
          ended_at: endedAt,
        });
      }
    })();
  };

  const fallbackRatePerHour =
    opts.gpu && /A100|H100|G4/i.test(opts.gpu) ? 11.77 : 2.0;
  let lastKnownRatePerHour: number | null = null;
  const estimateSpentCu = () =>
    round(((Date.now() - t0) / 3_600_000) * (lastKnownRatePerHour ?? fallbackRatePerHour), 4);

  async function checkUsage(): Promise<number | null> {
    try {
      const u = await backend.usage();
      if (u.ratePerHour !== null && Number.isFinite(u.ratePerHour)) {
        lastKnownRatePerHour = u.ratePerHour;
      }
      const used =
        cuBefore !== null && u.balance !== null
          ? round(cuBefore - u.balance, 4)
          : null;
      if (used !== null) lastKnownUsed = used;
      emit({ type: "cu", balance: u.balance, used });
      return used;
    } catch {
      return null;
    }
  }

  try {
    await phase("render", async () => {
      for (;;) {
        if (signal?.aborted) throw new AbortedError();

        // Pre-shot budget check before claiming/rendering the next shot.
        const preLimit = opts.getBudgetCu ? opts.getBudgetCu() : budgetCu;
        if (preLimit !== undefined) {
          const currentUsed = lastKnownUsed ?? (cuBefore === null ? estimateSpentCu() : null);
          if (currentUsed !== null && currentUsed >= preLimit) {
            status = "budget";
            log(`[budget] Session spent ${currentUsed} CU >= budget ${preLimit} before next shot, stopping.`);
            break;
          }
        }

        const spec = await opts.claimNextShot();
        if (!spec) break;

        shots[spec.id] = { status: "skipped" };
        // Immediately start pre-uploading the next lookahead window in background.
        refreshPreupload();

        const fileName = `${spec.id}.mp4`;
        const localClip = path.join(outDir, fileName);
        const tShot = Date.now();
        const startedAt = new Date(tShot).toISOString();
        emit({ type: "shot_start", shot_id: spec.id });

        let stage: "upload" | "render" | "download" | "unknown" = "unknown";
        let uploadWaitSec = 0;
        let renderSec = 0;
        try {
          const already = existsSync(localClip) && statSync(localClip).size > 0;
          if (already) {
            const size = statSync(localClip).size;
            const sec = elapsed(tShot);
            const endedAt = new Date().toISOString();
            shots[spec.id] = {
              status: "done",
              path: localClip,
              sec,
              uploadWaitSec: 0,
              renderSec: 0,
              downloadSec: 0,
              outputBytes: size,
            };
            emit({
              type: "shot_done",
              shot_id: spec.id,
              path: localClip,
              sec,
              upload_wait_sec: 0,
              render_sec: 0,
              download_sec: 0,
              output_bytes: size,
              started_at: startedAt,
              ended_at: endedAt,
            });
          } else {
            if (!(await backend.remoteClipExists(session, fileName))) {
              stage = "upload";
              const tUpload = Date.now();
              await preuploader.ensureReady(spec);
              uploadWaitSec = elapsed(tUpload);
              if (signal?.aborted) throw new AbortedError();
              stage = "render";
              const prefetchRef2va =
                spec.shot.mode !== "ref2va" &&
                Boolean(await opts.hasQueuedRef2va?.().catch(() => false));
              const tRender = Date.now();
              await backend.phase(session, "render", spec.id, { prefetchRef2va });
              renderSec = elapsed(tRender);
            }
            await drainInFlightDownload();
            inFlightDownload = startDownload(
              spec.id,
              fileName,
              localClip,
              tShot,
              startedAt,
              uploadWaitSec,
              renderSec
            );
          }
        } catch (err) {
          if (err instanceof AbortedError || err instanceof ColabAuthError) throw err;
          const message = (err as Error).message;
          if (/unavailable during|no such session|session.*not found|preempt/i.test(message)) {
            throw err;
          }
          const sec = elapsed(tShot);
          const endedAt = new Date().toISOString();
          shots[spec.id] = {
            status: "failed",
            error: message,
            sec,
            uploadWaitSec,
            renderSec,
            failureStage: stage,
          };
          emit({
            type: "shot_error",
            shot_id: spec.id,
            error: message,
            failure_stage: stage,
            upload_wait_sec: uploadWaitSec,
            render_sec: renderSec,
            sec,
            started_at: startedAt,
            ended_at: endedAt,
          });
        }

        if (signal?.aborted) throw new AbortedError();

        const limit = opts.getBudgetCu ? opts.getBudgetCu() : budgetCu;
        const mustCheckSync =
          limit !== undefined &&
          (lastKnownUsed === null || limit - lastKnownUsed <= USAGE_SYNC_MARGIN_CU);

        if (mustCheckSync) {
          await drainInFlightUsage();
          const measured = await checkUsage();
          const effectiveUsed = measured ?? estimateSpentCu();
          if (effectiveUsed >= limit) {
            status = "budget";
            const modeLabel = measured === null ? "estimated " : "";
            log(`[budget] Session spent ${modeLabel}${effectiveUsed} CU >= budget ${limit}, stopping.`);
            break;
          }
        } else if (!inFlightUsage) {
          const p: Promise<void> = checkUsage()
            .then(() => {})
            .finally(() => {
              if (inFlightUsage === p) inFlightUsage = null;
            });
          inFlightUsage = p;
        }
      }
    });
  } catch (err) {
    if (err instanceof AbortedError || signal?.aborted) {
      status = "aborted";
    } else {
      status = "error";
      error = (err as Error).message;
      log(`[error] ${error}`);
    }
  } finally {
    unsubscribeQueue?.();
    await Promise.all([
      preuploader.stop(),
      drainInFlightDownload(),
      drainInFlightUsage(),
    ]);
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
    gpu: opts.gpu,
    cuBefore,
    cuAfter,
    cuUsed,
    wallSec: elapsed(t0),
    error,
    shots,
    remote,
  };
}
