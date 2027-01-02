import type { ColabSessionInfo } from "@storyloom/colab";
import type { findOrCreateAdoptedRun } from "./store";
import { isQualifyingGpuSession } from "./gpuTier";
import type { ManagedSession } from "./schedulerTypes";

/** Prefer a stoppable `storyloom-*` L4+ session, otherwise any qualifying L4+ GPU session. */
export function pickAdoptable(live: ColabSessionInfo[]): ColabSessionInfo | undefined {
  const qualifying = live.filter(isQualifyingGpuSession);
  return (
    qualifying.find((s) => s.stoppable && s.name.startsWith("storyloom-")) ??
    qualifying[0]
  );
}

/** Local name to bind to; anonymous `[?]` assignments get a name derived from the endpoint. */
export function adoptableLocalName(info: ColabSessionInfo): string {
  if (info.stoppable && info.name !== "?") return info.name;
  const suffix = info.endpoint.replace(/[^a-zA-Z0-9_-]/g, "").slice(-10) || "adopted";
  return `storyloom-${suffix}`;
}

export function buildAdoptedSession(
  adopted: Awaited<ReturnType<typeof findOrCreateAdoptedRun>>,
  localName: string,
  info: ColabSessionInfo,
  idleTimeoutMin: number
): ManagedSession {
  return {
    ...adopted,
    name: localName,
    gpu: info.gpu,
    gpuName: null,
    shape: info.shape,
    variant: info.variant,
    endpoint: info.endpoint,
    status: "ready",
    phase: null,
    alloc: { gpu: info.gpu, attempt: 1, retries: 0, state: "allocated" },
    generationId: null,
    idleTimeoutMin,
    idleDeadlineAt: null,
    idleTimer: null,
    idleSinceMs: Date.now(),
    accumulatedIdleSec: 0,
    adopted: true,
    needsSetup: true,
    createAbort: null,
    renderAbort: null,
  };
}

/** Adopted session that immediately enters upload + setup pre-warming before going ready. */
export function buildPrewarmingAdoptedSession(
  adopted: Awaited<ReturnType<typeof findOrCreateAdoptedRun>>,
  localName: string,
  info: ColabSessionInfo,
  idleTimeoutMin: number,
  createAbort: AbortController
): ManagedSession {
  return {
    ...adopted,
    name: localName,
    gpu: info.gpu,
    gpuName: null,
    shape: info.shape,
    variant: info.variant,
    endpoint: info.endpoint,
    status: "creating",
    phase: "upload",
    alloc: {
      gpu: info.gpu,
      attempt: 1,
      retries: 0,
      state: "allocated",
      recovered: true,
    },
    generationId: null,
    idleTimeoutMin,
    idleDeadlineAt: null,
    idleTimer: null,
    idleSinceMs: null,
    accumulatedIdleSec: 0,
    adopted: true,
    needsSetup: true,
    createAbort,
    renderAbort: null,
  };
}

/** Session placeholder while a new Colab GPU is being allocated and pre-warmed. */
export function buildCreatingSession(p: {
  runId: string;
  name: string;
  budget: number | null;
  createdAt: string;
  idleTimeoutMin: number;
  createAbort: AbortController;
}): ManagedSession {
  return {
    runId: p.runId,
    name: p.name,
    gpu: null,
    gpuName: null,
    shape: null,
    variant: "GPU",
    endpoint: null,
    status: "creating",
    phase: "allocate",
    alloc: null,
    generationId: null,
    cuBefore: null,
    cuUsed: 0,
    budget: p.budget,
    createdAt: p.createdAt,
    idleTimeoutMin: p.idleTimeoutMin,
    idleDeadlineAt: null,
    idleTimer: null,
    idleSinceMs: null,
    accumulatedIdleSec: 0,
    adopted: false,
    needsSetup: false,
    createAbort: p.createAbort,
    renderAbort: null,
  };
}

/** Copy server-side facts (shape/variant/endpoint, optionally gpu) onto the managed session. */
export function applyLiveInfo(
  session: ManagedSession,
  info: ColabSessionInfo,
  includeGpu = true
): void {
  if (includeGpu) session.gpu = info.gpu;
  session.shape = info.shape;
  session.variant = info.variant;
  session.endpoint = info.endpoint;
}
