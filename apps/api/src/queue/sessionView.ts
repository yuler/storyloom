import type { ActiveSessionView } from "@storyloom/shared";
import type { ManagedSession } from "./schedulerTypes";

export function toSessionView(s: ManagedSession): ActiveSessionView {
  return {
    runId: s.runId,
    name: s.name,
    gpu: s.gpu,
    shape: s.shape,
    variant: s.variant,
    endpoint: s.endpoint,
    status: s.status,
    phase: s.phase,
    alloc: s.alloc,
    cuBefore: s.cuBefore,
    cuUsed: s.cuUsed,
    budget: s.budget,
    createdAt: s.createdAt,
    idleDeadlineAt: s.idleDeadlineAt ? new Date(s.idleDeadlineAt).toISOString() : null,
    idleTimeoutMin: s.idleTimeoutMin,
    adopted: s.adopted,
  };
}
