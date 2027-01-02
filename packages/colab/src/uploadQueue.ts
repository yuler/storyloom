import { AbortedError, type ColabBackend, type Upload } from "./types";

export const DEFAULT_UPLOAD_CONCURRENCY = 3;

export interface UploadQueueOptions {
  backend: ColabBackend;
  session: string;
  uploads: Upload[];
  shotUploads: Record<string, Upload[]>;
  concurrency?: number;
  signal?: AbortSignal;
  log?: (line: string) => void;
}

export interface RefUploadQueue {
  /** Move any unstarted refs for `shotId` to the front of the queue and wait until all are ready. */
  waitForShot(shotId: string): Promise<void>;
  /** Cancel all unstarted uploads and wait for in-flight uploads to settle. */
  stop(): Promise<void>;
}

interface QueueEntry {
  upload: Upload;
  promise: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
  started: boolean;
  settled: boolean;
}

const round = (n: number, digits = 1) => Number(n.toFixed(digits));

/**
 * Concurrent background uploader for a render batch's reference images.
 * Uploads up to `concurrency` refs in parallel while rendering runs, lets
 * `waitForShot(shotId)` prioritize and await a specific shot's dependencies,
 * and isolates per-file errors to the shots that depend on them.
 */
export function createRefUploadQueue(opts: UploadQueueOptions): RefUploadQueue {
  const {
    backend,
    session,
    uploads,
    shotUploads,
    signal,
    log = () => {},
  } = opts;
  const concurrency = Math.max(1, opts.concurrency ?? DEFAULT_UPLOAD_CONCURRENCY);

  const entries = new Map<string, QueueEntry>();
  const pending: string[] = [];
  const inFlight = new Set<Promise<void>>();
  let active = 0;
  let stopped = false;
  let completedCount = 0;
  const total = uploads.length;

  for (const upload of uploads) {
    if (entries.has(upload.remote)) continue;
    let resolve!: () => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    // Prevent unhandled rejection when a background upload fails before a shot awaits it.
    promise.catch(() => {});
    entries.set(upload.remote, {
      upload,
      promise,
      resolve,
      reject,
      started: false,
      settled: false,
    });
    pending.push(upload.remote);
  }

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
      const t0 = Date.now();

      let task!: Promise<void>;
      task = (async () => {
        try {
          const uploaded = await backend.uploadRef(session, entry.upload);
          completedCount += 1;
          if (uploaded) {
            const sec = round((Date.now() - t0) / 1000);
            log(`[upload] 参考图 ${completedCount}/${total} ${entry.upload.name} (${sec}s)`);
          } else {
            log(`[upload] 参考图 ${completedCount}/${total} ${entry.upload.name} (已缓存跳过)`);
          }
          entry.settled = true;
          entry.resolve();
        } catch (err) {
          entry.settled = true;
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

  // Start background uploads immediately upon creation.
  pump();

  return {
    async waitForShot(shotId: string): Promise<void> {
      const deps = shotUploads[shotId] ?? [];
      if (deps.length === 0) return;
      if (signal?.aborted) throw new AbortedError();

      // Prioritize any unstarted dependencies of this shot so dynamic reordering never stalls.
      const toFront: string[] = [];
      for (const dep of deps) {
        const idx = pending.indexOf(dep.remote);
        if (idx >= 0) {
          pending.splice(idx, 1);
          toFront.push(dep.remote);
        }
      }
      if (toFront.length > 0) {
        pending.unshift(...toFront);
        pump();
      }

      await Promise.all(
        deps.map((dep) => {
          const entry = entries.get(dep.remote);
          return entry ? entry.promise : Promise.resolve();
        })
      );
    },

    async stop(): Promise<void> {
      stopped = true;
      signal?.removeEventListener("abort", onAbort);
      rejectPending();
      if (inFlight.size > 0) {
        await Promise.allSettled([...inFlight]);
      }
    },
  };
}
