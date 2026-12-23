import {
  createColabBackend,
  createDryRunBackend,
  createDryRunState,
} from "@storyloom/colab";
import type { AppDb } from "../db";
import { Scheduler } from "./scheduler";

export { enqueueShots } from "./enqueue";
export { Scheduler } from "./scheduler";
export { SchedulerError } from "./schedulerTypes";

/**
 * Real Colab by default; `STORYLOOM_COLAB_DRY_RUN=1` swaps in the fake backend
 * (no Colab, no CU) so the whole session/queue/UI flow can be exercised offline.
 */
export function createScheduler(db: AppDb): Scheduler {
  const dryRun = process.env.STORYLOOM_COLAB_DRY_RUN === "1";
  const budget = Number(process.env.STORYLOOM_DEFAULT_BUDGET);
  const idleMin = Number(process.env.STORYLOOM_IDLE_TIMEOUT_MIN);
  const dryState = dryRun ? createDryRunState() : undefined;
  return new Scheduler(db, {
    defaultBudget: Number.isFinite(budget) && budget > 0 ? budget : 20,
    defaultIdleTimeoutMin: Number.isFinite(idleMin) && idleMin > 0 ? idleMin : 10,
    createBackend: ({ signal, log }) =>
      dryRun
        ? createDryRunBackend({ signal, log, stepMs: 800, state: dryState })
        : createColabBackend({ signal, log }),
  });
}
