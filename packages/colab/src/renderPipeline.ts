import { existsSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { Job, RunnerEvent } from "@storyloom/shared";
import { AbortedError, ColabAuthError, type ColabBackend, type ShotResult } from "./types";

const round = (n: number, digits = 1) => Number(n.toFixed(digits));

export interface RenderPipelineOptions {
  backend: ColabBackend;
  session: string;
  shots: Job["shots"];
  outDir: string;
  signal?: AbortSignal;
  /** Starting balance used to compute cumulative CU usage. */
  cuBefore: number | null;
  budgetCu?: number;
  getBudgetCu?: () => number | undefined;
  pickNextShot?: (
    remainingIds: string[]
  ) => string | undefined | Promise<string | undefined>;
  shouldSkip?: (shotId: string) => boolean | Promise<boolean>;
  /** Wait until a shot's reference images have been uploaded to the remote VM. */
  waitForShotUploads?: (shotId: string) => Promise<void>;
  onEvent: (event: RunnerEvent) => void;
  log: (line: string) => void;
  /** Mutable result map updated as shots complete or fail. */
  results: Record<string, ShotResult>;
}

export interface RenderPipelineResult {
  budgetExceeded: boolean;
}

/**
 * Render shots strictly one at a time on the GPU while overlapping the previous
 * shot's clip download with the next shot's remote render (at most 1 in-flight
 * download at any time). Always waits for the in-flight download to settle
 * before returning or throwing so `shot_done` / `shot_error` are emitted while
 * `outDir` is still alive.
 */
export async function runRenderPipeline(
  opts: RenderPipelineOptions
): Promise<RenderPipelineResult> {
  const { backend, session, outDir, signal, cuBefore, onEvent, log, results } =
    opts;
  const elapsed = (since: number) => round((Date.now() - since) / 1000);

  let inFlightDownload: Promise<void> | null = null;
  let inFlightUsage: Promise<void> | null = null;
  let lastKnownUsed: number | null = null;
  let budgetExceeded = false;
  // When remaining budget exceeds this margin, run `usage()` in the background
  // so it overlaps with the next shot's render instead of blocking between shots.
  const USAGE_SYNC_MARGIN_CU = 2;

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

  /**
   * Launch a background download to `<file>.part` and atomically rename on
   * success. Never rejects: download failures mark only this shot as failed.
   * `sec` measures total time from `shot_start` until the local `.mp4` is ready.
   */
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
        results[shotId] = {
          status: "done",
          path: localClip,
          sec,
          uploadWaitSec,
          renderSec,
          downloadSec,
          outputBytes: size,
        };
        log(`[download] Ready ${shotId} (${fileName}, ${sec}s)`);
        onEvent({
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
        results[shotId] = {
          status: "failed",
          error: message,
          sec,
          uploadWaitSec,
          renderSec,
          downloadSec,
          failureStage: "download",
        };
        log(`[download] Failed ${shotId} (${fileName}): ${message}`);
        onEvent({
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

  const tPipelineStart = Date.now();
  const fallbackRatePerHour = 11.77;
  let lastKnownRatePerHour: number | null = null;
  const estimateSpentCu = () =>
    round(((Date.now() - tPipelineStart) / 3_600_000) * (lastKnownRatePerHour ?? fallbackRatePerHour), 4);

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
      onEvent({ type: "cu", balance: u.balance, used });
      return used;
    } catch {
      return null;
    }
  }

  try {
    const remaining = [...opts.shots];
    while (remaining.length > 0) {
      if (signal?.aborted) throw new AbortedError();

      const preLimit = opts.getBudgetCu ? opts.getBudgetCu() : opts.budgetCu;
      if (preLimit !== undefined) {
        const preUsed = lastKnownUsed ?? (cuBefore === null ? estimateSpentCu() : null);
        if (preUsed !== null && preUsed >= preLimit) {
          budgetExceeded = true;
          log(`[budget] Session spent ${preUsed} CU >= budget ${preLimit} before next shot, stopping.`);
          break;
        }
      }

      let nextIdx = 0;
      if (opts.pickNextShot) {
        const preferredId = await opts.pickNextShot(remaining.map((s) => s.id));
        nextIdx = Math.max(
          0,
          remaining.findIndex((s) => s.id === preferredId)
        );
      }
      const [shot] = remaining.splice(nextIdx, 1);

      if (await opts.shouldSkip?.(shot.id)) {
        log(`[skip] ${shot.id} 已从队列移除，跳过`);
        continue;
      }

      const fileName = `${shot.id}.mp4`;
      const localClip = path.join(outDir, fileName);
      const tShot = Date.now();
      const startedAt = new Date(tShot).toISOString();
      onEvent({ type: "shot_start", shot_id: shot.id });

      let stage: "upload" | "render" | "download" | "unknown" = "unknown";
      let uploadWaitSec = 0;
      let renderSec = 0;
      try {
        const already = existsSync(localClip) && statSync(localClip).size > 0;
        if (already) {
          const size = statSync(localClip).size;
          const sec = elapsed(tShot);
          const endedAt = new Date().toISOString();
          results[shot.id] = {
            status: "done",
            path: localClip,
            sec,
            uploadWaitSec: 0,
            renderSec: 0,
            downloadSec: 0,
            outputBytes: size,
          };
          onEvent({
            type: "shot_done",
            shot_id: shot.id,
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
            await opts.waitForShotUploads?.(shot.id);
            uploadWaitSec = elapsed(tUpload);
            if (signal?.aborted) throw new AbortedError();
            stage = "render";
            const tRender = Date.now();
            await backend.phase(session, "render", shot.id);
            renderSec = elapsed(tRender);
          }
          // Ensure at most 1 in-flight download before starting this shot's download.
          await drainInFlightDownload();
          inFlightDownload = startDownload(
            shot.id,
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
        const sec = elapsed(tShot);
        const endedAt = new Date().toISOString();
        results[shot.id] = {
          status: "failed",
          error: message,
          sec,
          uploadWaitSec,
          renderSec,
          failureStage: stage,
        };
        onEvent({
          type: "shot_error",
          shot_id: shot.id,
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

      // Check CU right after remote render finishes without waiting for download.
      // When no budget is set or plenty of budget remains, run usage() in the
      // background so it overlaps with the next shot's render.
      const limit = opts.getBudgetCu ? opts.getBudgetCu() : opts.budgetCu;
      const mustCheckSync =
        limit !== undefined &&
        (lastKnownUsed === null || limit - lastKnownUsed <= USAGE_SYNC_MARGIN_CU);

      if (mustCheckSync) {
        await drainInFlightUsage();
        const measured = await checkUsage();
        const effectiveUsed = measured ?? estimateSpentCu();
        if (effectiveUsed >= limit) {
          budgetExceeded = true;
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
  } finally {
    await Promise.all([drainInFlightDownload(), drainInFlightUsage()]);
  }

  return { budgetExceeded };
}
