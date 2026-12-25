import { copyFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { sleep } from "./exec";
import type { ColabBackend, ColabSessionInfo } from "./types";

/** Shared mutable state so multiple dry-run backend instances see the same sessions & balance. */
export interface DryRunState {
  balance: number;
  sessions: Map<string, ColabSessionInfo>;
  rendered: Set<string>;
  /** Uploaded refs keyed by `<session>:<remoteName>` -> byte size. */
  uploadedRefs: Map<string, number>;
  /** Uploaded per-shot specs keyed by `<session>:<shotId>` -> JSON string. */
  uploadedShots: Map<string, string>;
  stopped: string[];
  /** Remote phases launched, e.g. "setup", "render:<shot>". */
  phases: string[];
}

export function createDryRunState(
  initial: { balance?: number; sessions?: ColabSessionInfo[] } = {}
): DryRunState {
  return {
    balance: initial.balance ?? 100,
    sessions: new Map((initial.sessions ?? []).map((s) => [s.name, s])),
    rendered: new Set<string>(),
    uploadedRefs: new Map<string, number>(),
    uploadedShots: new Map<string, string>(),
    stopped: [],
    phases: [],
  };
}

export interface DryRunOptions {
  signal?: AbortSignal;
  /** Delay per backend step; 0 in tests. */
  stepMs?: number;
  /** Override delay for ref image upload (defaults to stepMs); useful for overlap tests. */
  uploadDelayMs?: number;
  /** Override delay for clip download (defaults to stepMs); useful for overlap tests. */
  downloadDelayMs?: number;
  startBalance?: number;
  cuPerShot?: number;
  /** Shot ids whose render phase fails. */
  failShots?: string[];
  /** Ref filenames (local basename or remote hashed name) whose upload fails. */
  failUploads?: string[];
  /** Shot ids (or `<id>.mp4`) whose download fails. */
  failDownloads?: string[];
  /** GPU names whose allocation fails (exercise the fallback chain). */
  failGpus?: string[];
  /** Generate a real playable mp4 with ffmpeg (falls back to placeholder bytes). */
  ffmpeg?: boolean;
  /** Optional shared state across calls (tracks active sessions & balance). */
  state?: DryRunState;
  log?: (line: string) => void;
}

/** Fake Colab: same call sequence as the real backend, no network, fake mp4s. */
export function createDryRunBackend(options: DryRunOptions = {}): ColabBackend & {
  readonly stopped: string[];
  readonly state: DryRunState;
} {
  const {
    signal,
    stepMs = 300,
    uploadDelayMs,
    downloadDelayMs,
    startBalance = 100,
    cuPerShot = 0.2,
    failShots = [],
    failUploads = [],
    failDownloads = [],
    failGpus = [],
    ffmpeg = true,
    log = () => {},
  } = options;
  const state = options.state ?? createDryRunState({ balance: startBalance });
  let sampleClip: string | null = null;

  async function makeSampleClip(): Promise<string> {
    if (sampleClip) return sampleClip;
    const out = path.join(os.tmpdir(), `storyloom-dryrun-${process.pid}.mp4`);
    let ok = false;
    if (ffmpeg && Bun.which("ffmpeg")) {
      const proc = Bun.spawn(
        [
          "ffmpeg", "-y", "-loglevel", "error",
          "-f", "lavfi", "-i", "color=c=0x223344:s=320x180:d=1:r=12",
          "-f", "lavfi", "-i", "anullsrc=r=32000:cl=stereo",
          "-t", "1", "-shortest",
          "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", out,
        ],
        { stdout: "ignore", stderr: "ignore" }
      );
      ok = (await proc.exited) === 0;
    }
    if (!ok) await Bun.write(out, "storyloom dry-run placeholder\n");
    sampleClip = out;
    return out;
  }

  const step = (what: string) => {
    log(`[dry-run] ${what}`);
    return sleep(stepMs, signal);
  };

  return {
    stopped: state.stopped,
    state,
    async usage() {
      return {
        balance: Number(state.balance.toFixed(4)),
        ratePerHour: state.sessions.size > 0 ? 1.76 : 0,
        activeAssignments: state.sessions.size,
        raw: "dry-run",
      };
    },
    async listSessions() {
      return [...state.sessions.values()];
    },
    async registerSession(name, info) {
      for (const [k, v] of state.sessions) {
        if (v.endpoint === info.endpoint) state.sessions.delete(k);
      }
      state.sessions.set(name, { ...info, name, stoppable: true });
    },
    async allocate(session, gpu) {
      await step(`colab new -s ${session} --gpu ${gpu}`);
      if (failGpus.includes(gpu)) throw new Error(`503: no ${gpu} available (dry-run)`);
      state.sessions.set(session, {
        name: session,
        endpoint: `dryrun-${session}`,
        gpu,
        shape: "STANDARD",
        variant: "GPU",
        stoppable: true,
      });
    },
    async uploadWorker(session) {
      await step(`upload remote_worker.py -> ${session}`);
    },
    async prepare(session, _jobJson, uploads) {
      await step("upload job.json");
      for (const upload of uploads) {
        const key = `${session}:${upload.name}`;
        if (state.uploadedRefs.get(key) === upload.size) continue;
        await sleep(uploadDelayMs ?? stepMs, signal);
        if (
          failUploads.includes(upload.name) ||
          failUploads.includes(path.basename(upload.local))
        ) {
          throw new Error(`upload failed for ${upload.name} (dry-run)`);
        }
        state.uploadedRefs.set(key, upload.size);
      }
    },
    async uploadShotSpec(session, shotId, shotJson) {
      const key = `${session}:${shotId}`;
      log(`[dry-run] upload shot spec ${shotId}.json`);
      await sleep(stepMs, signal);
      state.uploadedShots.set(key, shotJson);
    },
    async uploadRef(session, upload) {
      const key = `${session}:${upload.name}`;
      if (state.uploadedRefs.get(key) === upload.size) {
        return false;
      }
      log(`[dry-run] upload ref ${upload.name}`);
      await sleep(uploadDelayMs ?? stepMs, signal);
      if (
        failUploads.includes(upload.name) ||
        failUploads.includes(path.basename(upload.local))
      ) {
        throw new Error(`upload failed for ${upload.name} (dry-run)`);
      }
      state.uploadedRefs.set(key, upload.size);
      return true;
    },
    async phase(_session, action, shotId) {
      state.phases.push(shotId ? `${action}:${shotId}` : action);
      await step(`phase ${action}${shotId ? ` ${shotId}` : ""}`);
      if (action !== "render" || !shotId) return;
      if (failShots.includes(shotId)) throw new Error(`render failed for ${shotId} (dry-run)`);
      state.balance -= cuPerShot;
      state.rendered.add(`${shotId}.mp4`);
    },
    async remoteClipExists(_session, fileName) {
      return state.rendered.has(fileName);
    },
    async download(_session, fileName, localPath) {
      // Like the real backend: in-flight download ignores abort so already-rendered
      // clips still finish transferring.
      log(`[dry-run] download ${fileName} -> ${localPath}`);
      await sleep(downloadDelayMs ?? stepMs);
      const shotId = fileName.replace(/\.mp4$/, "");
      if (failDownloads.includes(fileName) || failDownloads.includes(shotId)) {
        throw new Error(`download failed for ${fileName} (dry-run)`);
      }
      copyFileSync(await makeSampleClip(), localPath);
    },
    async remoteMetrics() {
      return { dryRun: true };
    },
    async stop(session) {
      // Like the real backend: teardown ignores the abort signal.
      log(`[dry-run] colab stop -s ${session}`);
      await sleep(stepMs);
      state.sessions.delete(session);
      for (const k of state.uploadedRefs.keys()) {
        if (k.startsWith(`${session}:`)) state.uploadedRefs.delete(k);
      }
      for (const k of state.uploadedShots.keys()) {
        if (k.startsWith(`${session}:`)) state.uploadedShots.delete(k);
      }
      state.stopped.push(session);
    },
  };
}
