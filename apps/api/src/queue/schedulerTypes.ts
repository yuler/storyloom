import type {
  ActiveSessionStatus,
  AllocProgressView,
  RunnerPhaseName,
} from "@storyloom/shared";
import type { ColabBackend } from "@storyloom/colab";

export class SchedulerError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409
  ) {
    super(message);
  }
}

export interface SchedulerOptions {
  createBackend: (ctx: {
    signal: AbortSignal;
    log: (line: string) => void;
  }) => ColabBackend;
  defaultBudget?: number;
  defaultIdleTimeoutMin?: number;
  /** Override idle timer unit in ms (60_000 in prod; small in tests). */
  idleMinuteMs?: number;
  /** Delay between round-robin GPU allocation retries in ms (default 5000). */
  allocRetryDelayMs?: number;
  /** Poll interval in ms while watching Colab for an L4+ GPU (default 30_000). */
  watchPollIntervalMs?: number;
  log?: (line: string) => void;
}

export interface WatchState {
  intervalMs: number;
  checks: number;
  startedAt: string;
  lastCheckedAt: string | null;
  budget: number | null;
  idleTimeoutMin: number;
  terminatedCount: number;
  lastTerminated: {
    gpu: string;
    endpoint: string;
    at: string;
  } | null;
  timer: ReturnType<typeof setTimeout> | null;
  abort: AbortController;
}

export interface ManagedSession {
  runId: string;
  name: string;
  gpu: string | null;
  gpuName: string | null;
  shape: string | null;
  variant: string | null;
  endpoint: string | null;
  status: ActiveSessionStatus;
  phase: RunnerPhaseName | null;
  alloc: AllocProgressView | null;
  generationId: string | null;
  cuBefore: number | null;
  cuUsed: number;
  budget: number | null;
  createdAt: string;
  idleTimeoutMin: number;
  idleDeadlineAt: number | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  idleSinceMs: number | null;
  accumulatedIdleSec: number;
  adopted: boolean;
  /** True for adopted sessions until uploadWorker + setup has been verified once. */
  needsSetup: boolean;
  createAbort: AbortController | null;
  renderAbort: AbortController | null;
}
