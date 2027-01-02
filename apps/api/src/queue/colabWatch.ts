import type { ColabWatchView } from "@storyloom/shared";
import {
  AbortedError,
  ColabAuthError,
  type ColabBackend,
  type ColabSessionInfo,
} from "@storyloom/colab";
import { nowIso } from "../lib/ids";
import { isBelowL4GpuSession } from "./gpuTier";
import type { WatchState } from "./schedulerTypes";
import { adoptableLocalName } from "./sessionFactory";

export const DEFAULT_WATCH_POLL_INTERVAL_MS = 30_000;

export function toWatchView(state: WatchState): ColabWatchView {
  return {
    active: true,
    intervalSec: Math.max(1, Math.round(state.intervalMs / 1000)),
    checks: state.checks,
    startedAt: state.startedAt,
    lastCheckedAt: state.lastCheckedAt,
    budget: state.budget,
    idleTimeoutMin: state.idleTimeoutMin,
    terminatedCount: state.terminatedCount,
    lastTerminated: state.lastTerminated ? { ...state.lastTerminated } : null,
  };
}

/**
 * Terminate any active Colab GPU session strictly below L4 (e.g. T4, V100) while
 * leaving pure CPU and qualifying L4+ sessions untouched. Returns the set of
 * endpoints successfully terminated so callers can prune them from externalSessions.
 */
export async function terminateBelowL4Sessions(params: {
  liveSessions: ColabSessionInfo[];
  backend: ColabBackend;
  signal: AbortSignal;
  log: (line: string) => void;
  onTerminated: (info: { gpu: string; endpoint: string; at: string }) => void;
}): Promise<Set<string>> {
  const { liveSessions, backend, signal, log, onTerminated } = params;
  const terminatedEndpoints = new Set<string>();
  const lowTier = liveSessions.filter(isBelowL4GpuSession);

  for (const session of lowTier) {
    if (signal.aborted) throw new AbortedError();
    const targetName =
      session.stoppable && session.name !== "?"
        ? session.name
        : adoptableLocalName(session);
    try {
      if (!session.stoppable || session.name === "?") {
        await backend.registerSession(targetName, session);
      }
      await backend.stop(targetName);
      const at = nowIso();
      terminatedEndpoints.add(session.endpoint);
      onTerminated({ gpu: session.gpu, endpoint: session.endpoint, at });
      log(
        `[watch] 检测到低于 L4 的 GPU (${session.gpu}, ${session.endpoint})，已自动结束释放`
      );
    } catch (err) {
      if (err instanceof ColabAuthError || err instanceof AbortedError || signal.aborted) {
        throw err;
      }
      log(
        `[watch] 自动结束低档 GPU ${session.gpu} (${session.endpoint}) 失败: ${(err as Error).message}`
      );
    }
  }

  return terminatedEndpoints;
}
