import type { ShotReviewStatus } from "./review";
import type { RunnerPhaseName } from "./runnerEvents";
import type { Run, TaskStatus } from "./schemas";

export interface QueueLogEntry {
  ts: string;
  line: string;
}

/** One queue row as the UI sees it (task + generation + shot). */
export interface QueueTaskView {
  id: string;
  generationId: string;
  shotId: string;
  shotName: string;
  episodeId: string;
  episodeName: string;
  projectName: string;
  status: TaskStatus;
  error: string | null;
  assetId: string | null;
  shotReviewStatus?: ShotReviewStatus;
  shotReviewNote?: string;
  generationNote?: string;
}

export type ActiveSessionStatus =
  | "creating"
  | "ready"
  | "rendering"
  | "stopping";

/** An active Colab session detected via `colab sessions`. */
export interface ExternalColabSession {
  name: string;
  endpoint: string;
  gpu: string;
  shape: string;
  variant: string;
  /** False for server-side orphaned sessions (`?`) that `colab stop -s` cannot target. */
  stoppable: boolean;
}

export interface AllocProgressView {
  /** GPU currently being requested, or the GPU that was allocated. */
  gpu: string;
  /** 1-based attempt number. */
  attempt: number;
  /** Number of failed retries so far. */
  retries: number;
  /** Live allocation stage: trying `colab new`, waiting before next GPU, or allocated. */
  state: "trying" | "waiting" | "allocated";
  /** True when the GPU was recovered/reused from an existing server-side assignment. */
  recovered?: boolean;
  lastError?: string;
}

/** The Storyloom-managed persistent Colab GPU session. */
export interface ActiveSessionView {
  runId: string;
  name: string;
  gpu: string | null;
  /** Hardware machine shape from `colab sessions`, e.g. `Standard` / `High-RAM`. */
  shape: string | null;
  /** Runtime variant from `colab sessions`, e.g. `GPU`. */
  variant: string | null;
  /** Colab runtime endpoint id, e.g. `gpu-l4-s-...`. */
  endpoint: string | null;
  status: ActiveSessionStatus;
  phase: RunnerPhaseName | null;
  /** Live GPU allocation progress (current GPU, attempts, retries, acquired or not). */
  alloc: AllocProgressView | null;
  cuBefore: number | null;
  cuUsed: number;
  budget: number | null;
  createdAt: string;
  /** ISO timestamp when idle auto-stop fires; null while creating/rendering/stopping. */
  idleDeadlineAt: string | null;
  idleTimeoutMin: number;
  /** True when adopted from an existing `colab sessions` entry after API restart. */
  adopted: boolean;
}

/** Backend polling state while watching Colab for a manually-allocated L4+ GPU. */
export interface ColabWatchView {
  active: boolean;
  /** Poll interval in seconds. */
  intervalSec: number;
  /** Completed poll ticks since watch started. */
  checks: number;
  /** ISO timestamp when watch was enabled. */
  startedAt: string;
  /** ISO timestamp of the most recent completed check. */
  lastCheckedAt: string | null;
  /** CU budget snapshot to apply when a qualifying GPU is adopted (null = unlimited). */
  budget: number | null;
  /** Idle auto-stop timeout (minutes) snapshot to apply when adopted. */
  idleTimeoutMin: number;
  /** Count of below-L4 GPU runtimes auto-terminated during this watch. */
  terminatedCount: number;
  /** Details of the most recently auto-terminated low-tier GPU. */
  lastTerminated: {
    gpu: string;
    endpoint: string;
    at: string;
  } | null;
}

/** Full queue state pushed over SSE (`GET /api/events`) and returned by `GET /api/queue`. */
export interface QueueSnapshot {
  /** True while actively rendering shots on the session. */
  running: boolean;
  /** True while querying Colab for active sessions and balance (`syncColab`). */
  syncing: boolean;
  /** Active watch state while polling Colab for an L4+ GPU, or null when watch is off. */
  watch: ColabWatchView | null;
  /** Current runner phase while creating, rendering, or stopping a session. */
  phase: RunnerPhaseName | null;
  /** Generation being rendered right now. */
  currentGenerationId: string | null;
  /** Managed persistent Colab session, or null when no session is active. */
  session: ActiveSessionView | null;
  /** Other active Colab sessions found via `colab sessions`. */
  externalSessions: ExternalColabSession[];
  /** Active session's run record, or the latest finished one. */
  run: Run | null;
  /** Queued tasks plus every task of `run`. */
  tasks: QueueTaskView[];
  /** Recent Colab runner log lines (oldest -> newest). */
  logs: QueueLogEntry[];
  /** Last known Colab CU balance. */
  balance: number | null;
  /** Last known Colab CU burn rate per hour. */
  ratePerHour: number | null;
  /** Active Colab account email/username from `colab whoami`. */
  colabUser?: string | null;
  /** Last Colab CLI error (e.g. OAuth not authorized or expired). */
  colabError: string | null;
  defaultBudget: number;
  defaultIdleTimeoutMin: number;
  /** When true, automatically stop the Colab session once all queued/running tasks finish. Persisted; defaults to on. */
  autoStopWhenDone: boolean;
}

export interface GenerationView {
  id: string;
  shotId: string;
  status: TaskStatus;
  error: string | null;
  assetId: string | null;
  assetUrl: string | null;
  mode: string;
  seed: number;
  width?: number | null;
  height?: number | null;
  length?: number | null;
  fps?: number | null;
  note?: string;
  discardedAt?: string | null;
  completedAt?: string | null;
  assetSize?: number | null;
  createdAt: string;
}
