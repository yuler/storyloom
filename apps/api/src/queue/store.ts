import { copyFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import {
  GenerationParamsSchema,
  type ActiveSessionView,
  type ExternalColabSession,
  type QueueLogEntry,
  type QueueSnapshot,
  type QueueTaskView,
  type Run,
} from "@storyloom/shared";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { getAssetsDir } from "../config";
import type { AppDb } from "../db";
import { assets, generations, runs, shots, tasks } from "../db/schema";
import { newId, nowIso, parseJson } from "../lib/ids";

export type TaskRow = typeof tasks.$inferSelect;
export type GenerationRow = typeof generations.$inferSelect;
export type RunRow = typeof runs.$inferSelect;

export function toRun(row: RunRow): Run {
  return { ...row, status: row.status as Run["status"] };
}

function moveFile(from: string, to: string) {
  try {
    renameSync(from, to);
  } catch {
    copyFileSync(from, to);
    rmSync(from, { force: true });
  }
}

export async function recoverStaleTasks(db: AppDb): Promise<void> {
  const stale = await db.select().from(tasks).where(eq(tasks.status, "running"));
  if (stale.length > 0) {
    const ids = stale.map((t) => t.id);
    await db
      .update(tasks)
      .set({ status: "queued", runId: null, updatedAt: nowIso() })
      .where(inArray(tasks.id, ids));
    await db
      .update(generations)
      .set({ status: "queued" })
      .where(inArray(generations.id, stale.map((t) => t.generationId)));
  }
  await db
    .update(runs)
    .set({ status: "stopped", endedAt: nowIso() })
    .where(or(eq(runs.status, "running"), eq(runs.status, "idle")));
}

export async function buildQueueSnapshot(
  db: AppDb,
  state: {
    session: ActiveSessionView | null;
    externalSessions: ExternalColabSession[];
    balance: number | null;
    ratePerHour: number | null;
    colabError: string | null;
    defaultBudget: number;
    defaultIdleTimeoutMin: number;
    currentGenerationId: string | null;
    logs: QueueLogEntry[];
  }
): Promise<QueueSnapshot> {
  const lastRun =
    state.session !== null
      ? await db.query.runs.findFirst({ where: eq(runs.id, state.session.runId) })
      : (await db.select().from(runs).orderBy(desc(runs.createdAt)).limit(1))[0];

  const taskRows = await db
    .select({ task: tasks, generation: generations, shot: shots })
    .from(tasks)
    .innerJoin(generations, eq(tasks.generationId, generations.id))
    .innerJoin(shots, eq(generations.shotId, shots.id))
    .where(
      lastRun
        ? or(eq(tasks.status, "queued"), eq(tasks.runId, lastRun.id))
        : eq(tasks.status, "queued")
    )
    .orderBy(asc(tasks.createdAt));

  const views: QueueTaskView[] = taskRows.map(({ task, generation, shot }) => ({
    id: task.id,
    generationId: generation.id,
    shotId: shot.id,
    shotName: shot.name,
    episodeId: shot.episodeId,
    status: task.status as QueueTaskView["status"],
    error: task.error,
    assetId: generation.assetId,
  }));

  return {
    running: state.session?.status === "rendering",
    phase: state.session?.phase ?? null,
    currentGenerationId: state.currentGenerationId,
    session: state.session,
    externalSessions: state.externalSessions,
    run: lastRun ? toRun(lastRun) : null,
    tasks: views,
    logs: state.logs,
    balance: state.balance,
    ratePerHour: state.ratePerHour,
    colabError: state.colabError,
    defaultBudget: state.defaultBudget,
    defaultIdleTimeoutMin: state.defaultIdleTimeoutMin,
  };
}

export async function finishShotTask(
  db: AppDb,
  row: { task: TaskRow; generation: GenerationRow; params: { shotName: string } },
  clipPath: string
): Promise<void> {
  const assetId = newId("ast");
  const relPath = `${assetId}.mp4`;
  mkdirSync(getAssetsDir(), { recursive: true });
  moveFile(clipPath, path.join(getAssetsDir(), relPath));
  const now = nowIso();
  await db.insert(assets).values({
    id: assetId,
    filename: `${row.params.shotName || row.generation.id}.mp4`,
    mimeType: "video/mp4",
    size: statSync(path.join(getAssetsDir(), relPath)).size,
    relPath,
    createdAt: now,
  });
  await db
    .update(generations)
    .set({ status: "done", assetId, error: null })
    .where(eq(generations.id, row.generation.id));
  await db
    .update(tasks)
    .set({ status: "done", error: null, updatedAt: now })
    .where(eq(tasks.id, row.task.id));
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
  defaultBudget: number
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
  if (existing) {
    await db
      .update(runs)
      .set({ status: "idle", endedAt: null, gpu })
      .where(eq(runs.id, existing.id));
    return {
      runId: existing.id,
      cuBefore: existing.cuBefore ?? balance,
      cuUsed: existing.cuUsed ?? 0,
      budget: existing.budget ?? defaultBudget,
      createdAt: existing.createdAt,
    };
  }
  const runId = newId("run");
  await db.insert(runs).values({
    id: runId,
    sessionName: name,
    gpu,
    cuBefore: balance,
    cuAfter: null,
    cuUsed: 0,
    budget: defaultBudget,
    status: "idle",
    createdAt: now,
    endedAt: null,
  });
  return { runId, cuBefore: balance, cuUsed: 0, budget: defaultBudget, createdAt: now };
}

/** Fresh `runs` row for a session that is being created. */
export function newRunningRunRow(p: {
  id: string;
  sessionName: string;
  budget: number | null;
  createdAt: string;
}) {
  return {
    id: p.id,
    sessionName: p.sessionName,
    gpu: null,
    cuBefore: null,
    cuAfter: null,
    cuUsed: 0,
    budget: p.budget,
    status: "running",
    createdAt: p.createdAt,
    endedAt: null,
  };
}

/** Delete a still-queued task (via its generation). Returns false if it is not queued. */
export async function cancelQueuedTask(db: AppDb, taskId: string): Promise<boolean> {
  const task = await db.query.tasks.findFirst({ where: eq(tasks.id, taskId) });
  if (!task || task.status !== "queued") return false;
  await db.delete(generations).where(eq(generations.id, task.generationId));
  return true;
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
    .set({ status: "running", runId, attempts: 1, updatedAt: nowIso() })
    .where(inArray(tasks.id, rows.map((r) => r.task.id)));
  await db
    .update(generations)
    .set({ status: "running" })
    .where(inArray(generations.id, rows.map((r) => r.generation.id)));
  return rows;
}
