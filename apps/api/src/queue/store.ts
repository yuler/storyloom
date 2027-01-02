import {
  GenerationParamsSchema,
  type ActiveSessionView,
  type ColabWatchView,
  type ExternalColabSession,
  type QueueLogEntry,
  type QueueSnapshot,
  type QueueTaskView,
  type Run,
  type ShotReviewStatus,
} from "@storyloom/shared";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { getMachineId } from "../config";
import type { AppDb } from "../db";
import { assets, episodes, generations, projects, runs, shots, tasks } from "../db/schema";
import { getAssetStore } from "../lib/assetStore";
import { extractShotLastFrame } from "../lib/extractLastFrame";
import { newId, nowIso, parseJson } from "../lib/ids";
import { setCanvasActiveVersionForShot } from "../lib/shotCanvasSync";
import {
  blockDependentHandoffTasks,
  CHAIN_BLOCKED_ERROR,
  getHandoffDependencyState,
  type ExtractLastFrameFn,
} from "./handoff";

export type TaskRow = typeof tasks.$inferSelect;
export type GenerationRow = typeof generations.$inferSelect;
export type RunRow = typeof runs.$inferSelect;

export function toRun(row: RunRow): Run {
  return { ...row, status: row.status as Run["status"] };
}

export async function recoverStaleTasks(
  db: AppDb,
  machineId: string = getMachineId()
): Promise<void> {
  const sameOrLegacyTask = or(eq(tasks.machineId, machineId), isNull(tasks.machineId));
  const stale = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.status, "running"), sameOrLegacyTask));
  if (stale.length > 0) {
    const ids = stale.map((t) => t.id);
    await db
      .update(tasks)
      .set({ status: "queued", runId: null, machineId: null, updatedAt: nowIso() })
      .where(inArray(tasks.id, ids));
    await db
      .update(generations)
      .set({ status: "queued" })
      .where(inArray(generations.id, stale.map((t) => t.generationId)));
  }
  const sameOrLegacyRun = or(eq(runs.machineId, machineId), isNull(runs.machineId));
  await db
    .update(runs)
    .set({ status: "stopped", stopReason: "recovered", endedAt: nowIso() })
    .where(
      and(or(eq(runs.status, "running"), eq(runs.status, "idle")), sameOrLegacyRun)
    );
}

export async function buildQueueSnapshot(
  db: AppDb,
  state: {
    session: ActiveSessionView | null;
    externalSessions: ExternalColabSession[];
    syncing: boolean;
    watch: ColabWatchView | null;
    balance: number | null;
    ratePerHour: number | null;
    colabUser: string | null;
    colabError: string | null;
    defaultBudget: number;
    defaultIdleTimeoutMin: number;
    autoStopWhenDone: boolean;
    currentGenerationId: string | null;
    logs: QueueLogEntry[];
  }
): Promise<QueueSnapshot> {
  const lastRun =
    state.session !== null
      ? await db.query.runs.findFirst({ where: eq(runs.id, state.session.runId) })
      : (await db.select().from(runs).orderBy(desc(runs.createdAt)).limit(1))[0];

  const taskRows = await db
    .select({
      task: tasks,
      generation: generations,
      shot: shots,
      episodeName: episodes.name,
      projectName: projects.name,
    })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .innerJoin(shots, eq(generations.shotId, shots.id))
    .innerJoin(episodes, eq(shots.episodeId, episodes.id))
    .innerJoin(projects, eq(episodes.projectId, projects.id))
    .where(
      and(
        eq(tasks.dismissed, false),
        lastRun
          ? or(eq(tasks.status, "queued"), eq(tasks.runId, lastRun.id))
          : eq(tasks.status, "queued")
      )
    )
    .orderBy(asc(tasks.createdAt));

  const views: QueueTaskView[] = taskRows.map(
    ({ task, generation, shot, episodeName, projectName }) => ({
      id: task.id,
      generationId: generation.id,
      shotId: shot.id,
      shotName: shot.name,
      episodeId: shot.episodeId,
      episodeName,
      projectName,
      status: task.status as QueueTaskView["status"],
      error: task.error,
      assetId: generation.assetId,
      shotReviewStatus: (shot.reviewStatus || "unreviewed") as ShotReviewStatus,
      shotReviewNote: shot.reviewNote ?? "",
      generationNote: generation.note ?? "",
    })
  );

  return {
    running: state.session?.status === "rendering",
    syncing: state.syncing,
    watch: state.watch,
    phase: state.session?.phase ?? null,
    currentGenerationId: state.currentGenerationId,
    session: state.session,
    externalSessions: state.externalSessions,
    run: lastRun ? toRun(lastRun) : null,
    tasks: views,
    logs: state.logs,
    balance: state.balance,
    ratePerHour: state.ratePerHour,
    colabUser: state.colabUser,
    colabError: state.colabError,
    defaultBudget: state.defaultBudget,
    defaultIdleTimeoutMin: state.defaultIdleTimeoutMin,
    autoStopWhenDone: state.autoStopWhenDone,
  };
}

export async function finishShotTask(
  db: AppDb,
  row: { task: TaskRow; generation: GenerationRow; params: { shotName: string } },
  clipPath: string
): Promise<void> {
  const assetId = newId("ast");
  const relPath = `${assetId}.mp4`;
  const size = await getAssetStore().putFromFile(relPath, clipPath, "video/mp4", {
    move: true,
  });
  const now = nowIso();
  await db.insert(assets).values({
    id: assetId,
    filename: `${row.params.shotName || row.generation.id}.mp4`,
    mimeType: "video/mp4",
    size,
    relPath,
    createdAt: now,
  });
  await db
    .update(generations)
    .set({ status: "done", assetId, error: null, completedAt: now })
    .where(eq(generations.id, row.generation.id));
  await db
    .update(tasks)
    .set({ status: "done", error: null, updatedAt: now })
    .where(eq(tasks.id, row.task.id));

  const shot = await db.query.shots.findFirst({
    where: eq(shots.id, row.generation.shotId),
  });
  if (shot) {
    if (shot.reviewStatus === "needs_rerun") {
      await db
        .update(shots)
        .set({ reviewStatus: "unreviewed", updatedAt: now })
        .where(eq(shots.id, shot.id));
    }
    await setCanvasActiveVersionForShot(
      db,
      shot.episodeId,
      shot.id,
      row.generation.id
    );
  }
}

export async function failShotTask(
  db: AppDb,
  taskId: string,
  generationId: string,
  error: string
): Promise<void> {
  await db
    .update(tasks)
    .set({ status: "failed", error, updatedAt: nowIso() })
    .where(eq(tasks.id, taskId));
  await db
    .update(generations)
    .set({ status: "failed", error })
    .where(and(eq(generations.id, generationId)));
}

export async function settleUnfinishedTasks(
  db: AppDb,
  rows: Array<{ task: TaskRow; generation: GenerationRow }>,
  requeue: boolean,
  reason: string
): Promise<void> {
  for (const row of rows) {
    const fresh = await db.query.tasks.findFirst({ where: eq(tasks.id, row.task.id) });
    if (fresh?.status !== "running") continue;
    if (requeue) {
      await db
        .update(tasks)
        .set({ status: "queued", runId: null, updatedAt: nowIso() })
        .where(eq(tasks.id, row.task.id));
      await db
        .update(generations)
        .set({ status: "queued" })
        .where(eq(generations.id, row.generation.id));
    } else {
      await failShotTask(db, row.task.id, row.generation.id, reason);
    }
  }
}

export async function findOrCreateAdoptedRun(
  db: AppDb,
  name: string,
  gpu: string,
  balance: number | null,
  defaultBudget: number,
  opts?: { budgetOverride?: number | null; status?: "idle" | "running" }
): Promise<{
  runId: string;
  cuBefore: number | null;
  cuUsed: number;
  budget: number | null;
  createdAt: string;
}> {
  const existing = await db.query.runs.findFirst({
    where: eq(runs.sessionName, name),
    orderBy: [desc(runs.createdAt)],
  });
  const now = nowIso();
  const machineId = getMachineId();
  const runStatus = opts?.status ?? "idle";
  const hasBudgetOverride = opts !== undefined && "budgetOverride" in opts;
  if (existing) {
    const resolvedBudget = hasBudgetOverride
      ? (opts.budgetOverride ?? null)
      : (existing.budget ?? defaultBudget);
    await db
      .update(runs)
      .set({
        status: runStatus,
        endedAt: null,
        gpu,
        budget: resolvedBudget,
        machineId,
      })
      .where(eq(runs.id, existing.id));
    return {
      runId: existing.id,
      cuBefore: existing.cuBefore ?? balance,
      cuUsed: existing.cuUsed ?? 0,
      budget: resolvedBudget,
      createdAt: existing.createdAt,
    };
  }
  const runId = newId("run");
  const resolvedBudget = hasBudgetOverride
    ? (opts.budgetOverride ?? null)
    : defaultBudget;
  await db.insert(runs).values({
    id: runId,
    sessionName: name,
    machineId,
    gpu,
    cuBefore: balance,
    cuAfter: null,
    cuUsed: 0,
    budget: resolvedBudget,
    status: runStatus,
    createdAt: now,
    endedAt: null,
  });
  return {
    runId,
    cuBefore: balance,
    cuUsed: 0,
    budget: resolvedBudget,
    createdAt: now,
  };
}

/** Fresh `runs` row for a session that is being created. */
export function newRunningRunRow(p: {
  id: string;
  sessionName: string;
  budget: number | null;
  createdAt: string;
  machineId?: string;
}): RunRow {
  return {
    id: p.id,
    sessionName: p.sessionName,
    machineId: p.machineId ?? getMachineId(),
    gpu: null,
    gpuName: null,
    vramGb: null,
    colabUser: null,
    cuBefore: null,
    cuAfter: null,
    cuUsed: 0,
    budget: p.budget,
    ratePerHour: null,
    allocateSec: null,
    setupSec: null,
    setupComfyuiSec: null,
    downloadWeightsSec: null,
    startServerSec: null,
    idleSec: null,
    stopReason: null,
    error: null,
    status: "running",
    createdAt: p.createdAt,
    endedAt: null,
  };
}

type ActiveGenerationRef = string | null | ReadonlySet<string>;

function isActiveGeneration(id: string, active: ActiveGenerationRef): boolean {
  if (!active) return false;
  return typeof active === "string" ? id === active : active.has(id);
}

/**
 * Delete a task that has not started rendering (via its generation): either still
 * queued, or claimed by the running batch and neither rendering nor downloading.
 * The batch loop skips shots whose task no longer exists.
 */
export async function cancelPendingTask(
  db: AppDb,
  taskId: string,
  activeGenerations: ActiveGenerationRef
): Promise<boolean> {
  const task = await db.query.tasks.findFirst({ where: eq(tasks.id, taskId) });
  if (!task) return false;
  const waiting =
    task.status === "running" && !isActiveGeneration(task.generationId, activeGenerations);
  if (task.status !== "queued" && !waiting) return false;
  const gen = await db.query.generations.findFirst({
    where: eq(generations.id, task.generationId),
  });
  await db.delete(generations).where(eq(generations.id, task.generationId));
  if (gen) {
    const depState = await getHandoffDependencyState(db, gen.shotId);
    if (depState.status === "blocked") {
      await blockDependentHandoffTasks(db, gen.shotId, CHAIN_BLOCKED_ERROR);
    }
  }
  return true;
}

/**
 * Reorder tasks that have not started rendering (queued, or waiting in the running
 * batch and not currently rendering/downloading). `orderedIds` is the desired order;
 * pending tasks it omits keep their relative order after it. Order is `createdAt`, so
 * the pending tasks get fresh consecutive timestamps starting just after the earliest one.
 */
export async function reorderPendingTasks(
  db: AppDb,
  orderedIds: string[],
  activeGenerations: ActiveGenerationRef
): Promise<number> {
  const pending = (
    await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.dismissed, false), inArray(tasks.status, ["queued", "running"])))
      .orderBy(asc(tasks.createdAt))
  ).filter(
    (t) => t.status === "queued" || !isActiveGeneration(t.generationId, activeGenerations)
  );
  if (pending.length === 0) return 0;

  const byId = new Map(pending.map((t) => [t.id, t]));
  const wanted = orderedIds.flatMap((id) => byId.get(id) ?? []);
  const wantedIds = new Set(wanted.map((t) => t.id));
  const ordered = [...wanted, ...pending.filter((t) => !wantedIds.has(t.id))];

  const base = Date.parse(pending[0].createdAt);
  for (const [i, task] of ordered.entries()) {
    await db
      .update(tasks)
      .set({ createdAt: new Date(base + i + 1).toISOString() })
      .where(eq(tasks.id, task.id));
  }
  return ordered.length;
}

/** Hide finished (done / failed / skipped) tasks from the queue panel. */
export async function dismissFinishedTasks(db: AppDb): Promise<number> {
  const rows = await db
    .update(tasks)
    .set({ dismissed: true })
    .where(
      and(
        eq(tasks.dismissed, false),
        inArray(tasks.status, ["done", "failed", "skipped"])
      )
    )
    .returning({ id: tasks.id });
  return rows.length;
}

/** Mark the single earliest runnable queued task as running for this run and return it with parsed params. */
export async function claimNextQueuedTask(
  db: AppDb,
  runId: string,
  opts?: { extractLastFrameImpl?: ExtractLastFrameFn }
) {
  const queued = await db
    .select({ task: tasks, generation: generations })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .where(eq(tasks.status, "queued"))
    .orderBy(asc(tasks.createdAt));

  const extractImpl = opts?.extractLastFrameImpl ?? extractShotLastFrame;

  for (const next of queued) {
    const parsedParams = GenerationParamsSchema.safeParse(
      parseJson(next.generation.paramsSnapshotJson, {})
    );
    if (!parsedParams.success) {
      await failShotTask(
        db,
        next.task.id,
        next.generation.id,
        `任务参数快照损坏：${parsedParams.error.issues[0]?.message ?? "invalid params"}`
      );
      continue;
    }
    let params = parsedParams.data;

    if (params.handoffFromShotId) {
      const depState = await getHandoffDependencyState(db, params.handoffFromShotId);
      if (depState.status === "waiting") {
        // Previous shot is still queued/running; skip this chained shot for now.
        continue;
      }
      if (depState.status === "blocked") {
        await failShotTask(db, next.task.id, next.generation.id, depState.reason);
        await blockDependentHandoffTasks(db, next.generation.shotId, depState.reason);
        continue;
      }
      try {
        const extracted = await extractImpl(db, {
          shotId: params.handoffFromShotId,
          action: "attach_next",
          generationId: depState.sourceGenerationId,
          targetShotId: next.generation.shotId,
        });
        params = {
          ...params,
          refImageAssetId: extracted.asset.id,
        };
        delete params.handoffFromShotId;
        await db
          .update(generations)
          .set({ paramsSnapshotJson: JSON.stringify(params) })
          .where(eq(generations.id, next.generation.id));
      } catch (err) {
        const msg = `提取前镜真实尾帧失败，接力长镜已阻断：${(err as Error).message}`;
        await failShotTask(db, next.task.id, next.generation.id, msg);
        await blockDependentHandoffTasks(db, next.generation.shotId, CHAIN_BLOCKED_ERROR);
        continue;
      }
    }

    const now = nowIso();
    // Atomic CAS claim so concurrent machines on Turso never claim the same queued task.
    const claimed = await db
      .update(tasks)
      .set({
        status: "running",
        runId,
        machineId: getMachineId(),
        attempts: (next.task.attempts ?? 0) + 1,
        updatedAt: now,
      })
      .where(and(eq(tasks.id, next.task.id), eq(tasks.status, "queued")))
      .returning({ id: tasks.id });
    if (claimed.length === 0) {
      continue;
    }
    await db
      .update(generations)
      .set({ status: "running" })
      .where(eq(generations.id, next.generation.id));
    return {
      task: { ...next.task, status: "running", runId, updatedAt: now },
      generation: {
        ...next.generation,
        status: "running",
        paramsSnapshotJson: JSON.stringify(params),
      },
      params,
    };
  }

  return null;
}

/** Peek up to `limit` upcoming ready queued tasks in priority order (skipping chained shots waiting on handoff). */
export async function peekQueuedTasks(db: AppDb, limit: number) {
  if (limit <= 0) return [];
  const queued = await db
    .select({ task: tasks, generation: generations })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .where(eq(tasks.status, "queued"))
    .orderBy(asc(tasks.createdAt));

  const ready: Array<{
    task: TaskRow;
    generation: GenerationRow;
    params: ReturnType<typeof GenerationParamsSchema.parse>;
  }> = [];

  for (const { task, generation } of queued) {
    if (ready.length >= limit) break;
    const parsedParams = GenerationParamsSchema.safeParse(
      parseJson(generation.paramsSnapshotJson, {})
    );
    if (!parsedParams.success) continue;
    const params = parsedParams.data;
    if (params.handoffFromShotId) {
      // Do not pre-upload chained shots until their real last frame has been extracted.
      continue;
    }
    ready.push({ task, generation, params });
  }
  return ready;
}

/** Return true if any queued task in the queue uses `ref2va` mode. */
export async function hasQueuedRef2vaTask(db: AppDb): Promise<boolean> {
  const queued = await db
    .select({ paramsSnapshotJson: generations.paramsSnapshotJson })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .where(eq(tasks.status, "queued"));
  return queued.some((row) => {
    const parsed = parseJson<{ mode?: string }>(row.paramsSnapshotJson, {});
    return parsed.mode === "ref2va";
  });
}

/** Count currently queued (not yet started) tasks. */
export async function countQueuedTasks(db: AppDb): Promise<number> {
  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(eq(tasks.status, "queued"));
  return rows.length;
}

/** Mark every queued task as running for this run and return them with parsed params. */
export async function claimQueuedBatch(db: AppDb, runId: string) {
  const queued = await db
    .select({ task: tasks, generation: generations })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .where(eq(tasks.status, "queued"))
    .orderBy(asc(tasks.createdAt));
  const rows = queued.map(({ task, generation }) => ({
    task,
    generation,
    params: GenerationParamsSchema.parse(parseJson(generation.paramsSnapshotJson, {})),
  }));
  if (rows.length === 0) return rows;

  await db
    .update(tasks)
    .set({
      status: "running",
      runId,
      machineId: getMachineId(),
      attempts: 1,
      updatedAt: nowIso(),
    })
    .where(inArray(tasks.id, rows.map((r) => r.task.id)));
  await db
    .update(generations)
    .set({ status: "running" })
    .where(inArray(generations.id, rows.map((r) => r.generation.id)));
  return rows;
}
