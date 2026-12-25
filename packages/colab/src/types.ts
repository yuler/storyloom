import type { Job, RunnerEndStatus, RunnerEvent } from "@storyloom/shared";

export interface ColabUsage {
  balance: number | null;
  ratePerHour: number | null;
  activeAssignments: number;
  raw: string;
}

export interface ColabSessionInfo {
  name: string;
  endpoint: string;
  gpu: string;
  shape: string;
  variant: string;
  /** False when server-side assignment has no local session name (`?`). */
  stoppable: boolean;
}

export interface Upload {
  local: string;
  remote: string;
  /** Remote filename inside `${REMOTE_JOB_DIR}/refs/`, e.g. `<sha256_16>.png`. */
  name: string;
  /** Local file size in bytes, used to verify completeness on the remote VM. */
  size: number;
}

export interface RemoteInventory {
  /** Remote ref filename -> byte size inside `${REMOTE_JOB_DIR}/refs/`. */
  refs: Record<string, number>;
  /** Remote worker filename -> sha256 hex inside `${REMOTE_JOB_DIR}/`. */
  worker: Record<string, string>;
  /** Remote clip filenames present inside `${REMOTE_JOB_DIR}/out/`. */
  out?: Set<string>;
  /** Shot spec ids already uploaded to `${REMOTE_JOB_DIR}/shots/<id>.json`. */
  shots?: Set<string>;
}

export type RemoteAction = "setup" | "render";

export interface PhaseOptions {
  /** Signal remote_worker to lazily spawn background ref2va weight prefetch. */
  prefetchRef2va?: boolean;
}

export interface AllocateResult {
  /** True when an existing server-side assignment was recovered/reused. */
  recovered?: boolean;
  /** Server-side assignment metadata if already known at allocation time. */
  sessionInfo?: ColabSessionInfo;
}

/** Everything the runner needs from a Colab session; real CLI or dry-run fake. */
export interface ColabBackend {
  usage(): Promise<ColabUsage>;
  /** Active Colab Google account email from `colab whoami` (best-effort). */
  whoami?(): Promise<string | null>;
  listSessions(): Promise<ColabSessionInfo[]>;
  /** Bind an existing server-side assignment (e.g. `[?]`) to a local session name. */
  registerSession(name: string, info: ColabSessionInfo): Promise<void>;
  allocate(session: string, gpu: string): Promise<AllocateResult | void>;
  /** Create remote dirs and upload the remote worker files (for session pre-warming). */
  uploadWorker(session: string): Promise<void>;
  /** Create remote dirs, sync worker files, upload job.json, and optionally upload refs. */
  prepare(session: string, jobJson: string, uploads: Upload[]): Promise<void>;
  /** Upload a single shot's spec to `${REMOTE_JOB_DIR}/shots/<shotId>.json`. */
  uploadShotSpec?(session: string, shotId: string, shotJson: string): Promise<void>;
  /** Upload a single ref image if not already present with matching size; returns true if uploaded. */
  uploadRef(session: string, upload: Upload): Promise<boolean>;
  /** Run a remote_worker phase to completion; throws if it fails. */
  phase(
    session: string,
    action: RemoteAction,
    shotId?: string,
    opts?: PhaseOptions
  ): Promise<void>;
  remoteClipExists(session: string, fileName: string): Promise<boolean>;
  download(session: string, fileName: string, localPath: string): Promise<void>;
  remoteMetrics(session: string): Promise<unknown>;
  /** Must work even after the run was aborted. */
  stop(session: string): Promise<void>;
}

export interface RunJobOptions {
  job: Job;
  /** Directory that job-relative ref image paths resolve against. */
  baseDir: string;
  /** Where downloaded <shot_id>.mp4 files and metrics land. */
  outDir: string;
  backend: ColabBackend;
  /** GPU or comma-separated fallback chain (e.g. "L4,A100"); defaults to job.gpu. */
  gpu?: string;
  /** Stop rendering new shots once this many CU were spent. */
  budgetCu?: number;
  /** Reuse an already-allocated session (skip `colab new` and `setup`). */
  reuseSession?: boolean;
  /** Keep the session alive when the run ends instead of calling `colab stop`. */
  keepSession?: boolean;
  signal?: AbortSignal;
  onEvent?: (event: RunnerEvent) => void;
  log?: (line: string) => void;
}

export interface CreateSessionOptions {
  session: string;
  /** GPU or comma-separated round-robin pool (e.g. "A100,L4"). */
  gpu: string;
  backend: ColabBackend;
  /** Delay between failed GPU allocation attempts in ms (default 5000). */
  allocRetryDelayMs?: number;
  /** Maximum rounds through the GPU pool before giving up (default Infinity). */
  maxAllocRounds?: number;
  signal?: AbortSignal;
  onEvent?: (event: RunnerEvent) => void;
  log?: (line: string) => void;
}

export interface CreatedSessionResult {
  session: string;
  gpu: string;
  cuBefore: number | null;
  cuAfter: number | null;
  cuUsed: number | null;
  ratePerHour: number | null;
  wallSec: number;
  allocateSec?: number;
  setupSec?: number;
  remote?: unknown;
}

export interface RenderOnSessionOptions {
  session: string;
  job: Job;
  baseDir: string;
  outDir: string;
  backend: ColabBackend;
  /** Starting balance of the session (used to compute cumulative session CU). */
  sessionCuBefore?: number | null;
  /** Use an already-allocated session (job.session) instead of calling `colab new`. */
  reuseSession?: boolean;
  /** Leave the session running after the run (no `colab stop`). */
  keepSession?: boolean;
  /** Stop rendering new shots once cumulative session CU reaches this limit. */
  budgetCu?: number;
  /** Live budget lookup, checked after each shot; overrides `budgetCu` so it can be raised mid-batch. */
  getBudgetCu?: () => number | undefined;
  /** Called before each shot with the unrendered shot ids; return the one to render next. */
  pickNextShot?: (remainingIds: string[]) => string | undefined | Promise<string | undefined>;
  /** Checked before each shot; return true to skip it (e.g. removed from the queue). */
  shouldSkip?: (shotId: string) => boolean | Promise<boolean>;
  signal?: AbortSignal;
  onEvent?: (event: RunnerEvent) => void;
  log?: (line: string) => void;
}

export interface ShotResult {
  status: "done" | "failed" | "skipped";
  path?: string;
  error?: string;
  sec?: number;
  uploadWaitSec?: number;
  renderSec?: number;
  downloadSec?: number;
  outputBytes?: number;
  failureStage?: "upload" | "render" | "download" | "unknown";
}

export interface RunSummary {
  status: RunnerEndStatus;
  gpu: string | null;
  cuBefore: number | null;
  cuAfter: number | null;
  cuUsed: number | null;
  wallSec: number;
  error?: string;
  shots: Record<string, ShotResult>;
  remote?: unknown;
}

export class AbortedError extends Error {
  constructor() {
    super("Aborted");
    this.name = "AbortedError";
  }
}

export class ColabAuthError extends Error {
  constructor(
    message = "Colab CLI 未授权或授权已过期：请在终端运行 `colab usage` 完成浏览器授权后重试"
  ) {
    super(message);
    this.name = "ColabAuthError";
  }
}
