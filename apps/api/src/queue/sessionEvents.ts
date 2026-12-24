import type { RunnerEvent } from "@storyloom/shared";
import type { runs } from "../db/schema";
import type { ManagedSession } from "./schedulerTypes";

export interface CreateEventEffect {
  /** New CU balance to remember (ignored when null/undefined). */
  balance?: number | null;
  /** Columns to persist on the run row. */
  runPatch?: Partial<typeof runs.$inferInsert>;
}

/** Fold a session-creation runner event into the in-memory session. */
export function applyCreateEvent(session: ManagedSession, e: RunnerEvent): CreateEventEffect {
  switch (e.type) {
    case "run_start":
      session.cuBefore = e.cu_before;
      return { balance: e.cu_before, runPatch: { cuBefore: e.cu_before } };
    case "alloc_start":
      session.alloc = {
        gpu: e.gpu,
        attempt: e.attempt,
        retries: e.attempt - 1,
        state: "trying",
        lastError: session.alloc?.lastError,
      };
      return {};
    case "alloc":
      if (e.ok) {
        session.gpu = e.gpu;
        if (e.endpoint) session.endpoint = e.endpoint;
        if (e.shape) session.shape = e.shape;
        if (e.variant) session.variant = e.variant;
        session.alloc = {
          gpu: e.gpu,
          attempt: e.attempt,
          retries: e.attempt - 1,
          state: "allocated",
          recovered: e.recovered,
        };
        return { runPatch: { gpu: e.gpu } };
      }
      session.alloc = {
        gpu: e.gpu,
        attempt: e.attempt,
        retries: e.attempt,
        state: "waiting",
        lastError: e.error,
      };
      return {};
    case "phase":
      if (e.state === "start") session.phase = e.name;
      return {};
    case "cu":
      if (e.used === null) return { balance: e.balance };
      session.cuUsed = e.used;
      return { balance: e.balance, runPatch: { cuUsed: e.used } };
    default:
      return {};
  }
}
