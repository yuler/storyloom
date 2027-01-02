import type {
  ExternalColabSession,
  QueueSnapshot,
  Run,
  RunnerEvent,
} from "@storyloom/shared";
import { AbortedError, createColabSession } from "@storyloom/colab";
import { eq } from "drizzle-orm";
import type { AppDb } from "../db";
import { formatLogLines } from "../lib/log";
import { generations, runs, tasks } from "../db/schema";
import {
  DEFAULT_AUTO_STOP_WHEN_DONE,
  loadAutoStopWhenDone,
  saveAutoStopWhenDone,
} from "./autoStopPref";
import { enqueueShots } from "./enqueue";
import { newId, nowIso } from "../lib/ids";
import { applyRemoteMetricsToRun } from "./colabMetrics";
import { executeRenderBatch } from "./renderBatch";
import {
  buildQueueSnapshot,
  cancelPendingTask,
  countQueuedTasks,
  dismissFinishedTasks,
  findOrCreateAdoptedRun,
  newRunningRunRow,
  recoverStaleTasks,
  reorderPendingTasks,
  toRun,
} from "./store";
import { decorateShotNames } from "./logFormat";
import { QueueLogBuffer } from "./queueLog";
import { SchedulerError, type ManagedSession, type SchedulerOptions } from "./schedulerTypes";
import { applyCreateEvent } from "./sessionEvents";
import {
  adoptableLocalName,
  applyLiveInfo,
  buildAdoptedSession,
  buildCreatingSession,
  pickAdoptable,
} from "./sessionFactory";
import { toSessionView } from "./sessionView";

/**
 * Persistent Colab session + serial render queue:
 * - User manually creates a session (allocate GPU + pre-warm ComfyUI & fl2va weights; ref2va weights are lazily prefetched only when a batch includes ref2va shots).
 * - While session is ready, enqueued shots render immediately in serial order.
 * - Idle timer (default 10 min) auto-stops the session when idle; extend adds time to the remaining countdown.
 * - Persisted `autoStopWhenDone` preference (default on) stops the session once all queued/running tasks finish.
 * - Session-level CU budget auto-stops the session and requeues remaining shots if exceeded.
 */
export class Scheduler {
  private session: ManagedSession | null = null;
  private externalSessions: ExternalColabSession[] = [];
  private syncing = false;
  private syncOp: Promise<{ balance: number | null; ratePerHour: number | null }> | null = null;
  private balance: number | null = null;
  private ratePerHour: number | null = null;
  private colabUser: string | null = null;
  private colabError: string | null = null;
  private autoStopWhenDone = DEFAULT_AUTO_STOP_WHEN_DONE;
  private readonly logBuffer = new QueueLogBuffer();
  private listeners = new Set<(s: QueueSnapshot) => void>();
  private queueChangeListeners = new Set<() => void>();
  private broadcastChain: Promise<void> = Promise.resolve();
  private createOp: Promise<void> | null = null;
  private kickOp: Promise<void> | null = null;
  private renderOp: Promise<void> | null = null;
  private stopOp: Promise<void> | null = null;
  /** Generations currently rendering or downloading in the active batch. */
  private activeGenerationIds = new Set<string>();
  readonly defaultBudget: number;
  readonly defaultIdleTimeoutMin: number;
  private readonly idleMinuteMs: number;
  private readonly allocRetryDelayMs: number;
  private readonly log: (line: string) => void;

  constructor(
    private readonly db: AppDb,
    private readonly options: SchedulerOptions
  ) {
    this.defaultBudget = options.defaultBudget ?? 20;
    this.defaultIdleTimeoutMin = options.defaultIdleTimeoutMin ?? 10;
    this.idleMinuteMs = options.idleMinuteMs ?? 60_000;
    this.allocRetryDelayMs = options.allocRetryDelayMs ?? 5_000;
    const rawLog =
      options.log ??
      ((l) => {
        const formatted = formatLogLines("queue", l);
        if (formatted) console.log(formatted);
      });
    this.log = (msg: string) => {
      rawLog(msg);
      if (this.logBuffer.add(msg)) this.notify();
    };
  }

  /** Wait until all in-flight create/render/stop operations settle. */
  async idle(): Promise<void> {
    while (this.createOp || this.kickOp || this.renderOp || this.stopOp) {
      await Promise.allSettled(
        [this.createOp, this.kickOp, this.renderOp, this.stopOp].filter(Boolean)
      );
    }
  }

  /** Clear timers (call in tests or process shutdown). */
  dispose(): void {
    this.disarmIdleTimer();
  }

  async recover(): Promise<void> {
    this.autoStopWhenDone = await loadAutoStopWhenDone(this.db);
    await recoverStaleTasks(this.db);
  }

  subscribe(listener: (s: QueueSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(): void {
    if (this.listeners.size === 0) return;
    this.broadcastChain = this.broadcastChain
      .then(async () => {
        const snapshot = await this.snapshot();
        for (const l of this.listeners) l(snapshot);
      })
      .catch((err) => {
        console.error("[queue] broadcast snapshot failed:", err);
      });
  }

  async snapshot(): Promise<QueueSnapshot> {
    return buildQueueSnapshot(this.db, {
      session: this.session ? toSessionView(this.session) : null,
      externalSessions: this.externalSessions,
      syncing: this.syncing,
      balance: this.balance,
      ratePerHour: this.ratePerHour,
      colabUser: this.colabUser,
      colabError: this.colabError,
      defaultBudget: this.defaultBudget,
      defaultIdleTimeoutMin: this.defaultIdleTimeoutMin,
      autoStopWhenDone: this.autoStopWhenDone,
      currentGenerationId: this.session?.generationId ?? null,
      logs: this.logBuffer.entries,
    });
  }

  /** Sync CU balance + active sessions from `colab usage` and `colab sessions`. */
  async syncColab(): Promise<{ balance: number | null; ratePerHour: number | null }> {
    if (this.syncOp) return this.syncOp;
    const op = this.runSyncColab().finally(() => {
      if (this.syncOp === op) this.syncOp = null;
    });
    this.syncOp = op;
    return op;
  }

  private async runSyncColab(): Promise<{ balance: number | null; ratePerHour: number | null }> {
    this.syncing = true;
    this.notify();
    const backend = this.options.createBackend({
      signal: new AbortController().signal,
      log: this.log,
    });
    try {
      const [usage, liveSessions, whoami] = await Promise.all([
        backend.usage(),
        backend.listSessions(),
        backend.whoami ? backend.whoami().catch(() => null) : Promise.resolve(null),
      ]);
      this.balance = usage.balance;
      this.ratePerHour = usage.ratePerHour;
      if (whoami) this.colabUser = whoami;
      this.colabError = null;

      if (this.session && this.session.status === "ready") {
        const matched = liveSessions.find((s) => s.name === this.session!.name);
        if (!matched) {
          this.log(`[session] Managed session ${this.session.name} no longer active on Colab.`);
          const runId = this.session.runId;
          const idleSec = this.flushIdleSec(this.session);
          this.disarmIdleTimer();
          this.session = null;
          await this.db
            .update(runs)
            .set({
              status: "stopped",
              stopReason: "vanished",
              idleSec,
              endedAt: nowIso(),
            })
            .where(eq(runs.id, runId));
        } else {
          applyLiveInfo(this.session, matched);
        }
      }

      let adoptedEndpoint: string | null = null;
      let justAdopted = false;
      if (!this.session) {
        const adoptable = pickAdoptable(liveSessions);
        if (adoptable) {
          const localName = adoptableLocalName(adoptable);
          if (!adoptable.stoppable || adoptable.name === "?") {
            await backend.registerSession(localName, adoptable);
          }
          const adopted = await findOrCreateAdoptedRun(
            this.db,
            localName,
            adoptable.gpu,
            this.balance,
            this.defaultBudget
          );
          adoptedEndpoint = adoptable.endpoint;
          this.session = buildAdoptedSession(
            adopted,
            localName,
            adoptable,
            this.defaultIdleTimeoutMin
          );
          this.armIdleTimer();
          this.log(`[session] Adopted existing Colab session ${localName} (${adoptable.gpu})`);
          justAdopted = true;
        }
      }

      this.externalSessions = liveSessions.filter(
        (s) =>
          (!this.session || s.name !== this.session.name) &&
          (!adoptedEndpoint || s.endpoint !== adoptedEndpoint)
      );
      this.syncing = false;
      if (justAdopted) {
        // After an API restart, stale running tasks were reset to queued: resume them.
        this.onTasksEnqueued();
      } else {
        this.notify();
      }
      return { balance: this.balance, ratePerHour: this.ratePerHour };
    } catch (err) {
      this.colabError = (err as Error).message;
      this.syncing = false;
      this.notify();
      throw err;
    }
  }

  async refreshBalance(): Promise<number | null> {
    return (await this.syncColab()).balance;
  }

  private subscribeQueueChange(listener: () => void): () => void {
    this.queueChangeListeners.add(listener);
    return () => this.queueChangeListeners.delete(listener);
  }

  private emitQueueChange(): void {
    for (const listener of this.queueChangeListeners) listener();
  }

  /** Remove a queued task, or a waiting one not currently rendering/downloading. */
  async cancelQueued(taskId: string): Promise<boolean> {
    const cancelled = await cancelPendingTask(
      this.db,
      taskId,
      this.activeGenerationIds
    );
    if (cancelled) {
      this.emitQueueChange();
      this.notify();
    }
    return cancelled;
  }

  /** Drag-and-drop reorder of tasks that have not started rendering. */
  async reorderTasks(orderedIds: string[]): Promise<void> {
    await reorderPendingTasks(this.db, orderedIds, this.activeGenerationIds);
    this.emitQueueChange();
    this.notify();
  }

  /** Raise the CU budget of the active session (takes effect mid-batch). */
  async addBudget(amount: number): Promise<number> {
    const sess = this.session;
    if (!sess) throw new SchedulerError("当前没有活跃 Session", 409);
    if (sess.budget === null) throw new SchedulerError("当前 Session 不限预算，无需追加", 409);
    sess.budget = Number((sess.budget + amount).toFixed(4));
    await this.db.update(runs).set({ budget: sess.budget }).where(eq(runs.id, sess.runId));
    this.notify();
    return sess.budget;
  }

  async clearFinished(): Promise<number> {
    const n = await dismissFinishedTasks(this.db);
    if (n > 0) this.notify();
    return n;
  }

  /** True if a generation is currently rendering or downloading on the active session. */
  isGenerationActive(generationId: string): boolean {
    return (
      this.session?.generationId === generationId ||
      this.activeGenerationIds.has(generationId)
    );
  }

  /** Delete a generation version (including done/failed/queued) unless it is currently rendering or downloading. */
  async deleteGeneration(
    generationId: string
  ): Promise<"deleted" | "not_found" | "rendering"> {
    if (this.isGenerationActive(generationId)) {
      return "rendering";
    }
    const row = await this.db.query.generations.findFirst({
      where: eq(generations.id, generationId),
    });
    if (!row) return "not_found";
    await this.db.delete(generations).where(eq(generations.id, generationId));
    this.notify();
    return "deleted";
  }

  /** Re-enqueue a failed or skipped task's shot and hide the old failed chip. */
  async retryTask(taskId: string) {
    const task = await this.db.query.tasks.findFirst({
      where: eq(tasks.id, taskId),
    });
    if (!task) throw new SchedulerError("任务不存在", 404);
    if (task.status !== "failed" && task.status !== "skipped") {
      throw new SchedulerError("只能重试失败或已跳过的任务", 409);
    }
    const gen = await this.db.query.generations.findFirst({
      where: eq(generations.id, task.generationId),
    });
    if (!gen) throw new SchedulerError("关联的分镜生成记录不存在", 404);

    const result = await enqueueShots(this.db, { shotIds: [gen.shotId] });
    if (result.queued.length === 0) {
      const reason = result.skipped[0]?.reason ?? "无法重新加入队列";
      throw new SchedulerError(reason, 400);
    }
    await this.db
      .update(tasks)
      .set({ dismissed: true })
      .where(eq(tasks.id, taskId));
    this.onTasksEnqueued();
    return result;
  }

  async setAutoStopWhenDone(enabled: boolean): Promise<boolean> {
    this.autoStopWhenDone = await saveAutoStopWhenDone(this.db, enabled);
    this.notify();
    return this.autoStopWhenDone;
  }

  async createSession(
    opts: {
      gpu?: string;
      budget?: number | null;
      idleTimeoutMin?: number;
      autoStopWhenDone?: boolean;
    } = {}
  ): Promise<Run> {
    if (this.session) {
      throw new SchedulerError("已有活跃 Session，请先结束当前 Session", 409);
    }

    const runId = newId("run");
    const now = nowIso();
    const sessionName = `storyloom-${runId}`;
    const requestedGpu = opts.gpu?.trim() || "A100,L4";
    const budget = opts.budget === undefined ? this.defaultBudget : opts.budget;
    const idleTimeoutMin =
      opts.idleTimeoutMin && opts.idleTimeoutMin > 0
        ? opts.idleTimeoutMin
        : this.defaultIdleTimeoutMin;

    // Reserve session slot synchronously before any await so concurrent calls cannot allocate two GPUs.
    const createAbort = new AbortController();
    this.session = buildCreatingSession({
      runId,
      name: sessionName,
      budget,
      createdAt: now,
      idleTimeoutMin,
      createAbort,
    });
    this.colabError = null;

    const runRow = newRunningRunRow({ id: runId, sessionName, budget, createdAt: now });
    try {
      if (opts.autoStopWhenDone !== undefined) {
        this.autoStopWhenDone = await saveAutoStopWhenDone(
          this.db,
          opts.autoStopWhenDone
        );
      }
      await this.db.insert(runs).values(runRow);
    } catch (err) {
      if (this.session?.runId === runId) this.session = null;
      throw err;
    }
    this.notify();

    const op = this.runCreateSession(runId, sessionName, requestedGpu, createAbort).finally(() => {
      if (this.createOp === op) this.createOp = null;
    });
    this.createOp = op;
    return toRun(runRow);
  }

  private async runCreateSession(
    runId: string,
    sessionName: string,
    requestedGpu: string,
    abort: AbortController
  ): Promise<void> {
    const patchRun = (patch: Partial<typeof runs.$inferInsert>) =>
      this.db.update(runs).set(patch).where(eq(runs.id, runId));
    const pending: Promise<unknown>[] = [];

    const backend = this.options.createBackend({ signal: abort.signal, log: this.log });

    const pruneExternal = (endpoint?: string | null) => {
      if (this.externalSessions.length === 0) return;
      this.externalSessions = this.externalSessions.filter(
        (s) => s.name !== sessionName && (!endpoint || s.endpoint !== endpoint)
      );
    };

    const onEvent = (e: RunnerEvent) => {
      const job = async () => {
        if (!this.session || this.session.runId !== runId) return;
        const { balance, runPatch } = applyCreateEvent(this.session, e);
        if (balance != null) this.balance = balance;
        if (e.type === "alloc" && e.ok) {
          pruneExternal(e.endpoint);
          if (!e.endpoint) {
            // Best-effort non-blocking lookup so shape/endpoint appear during setup.
            void backend
              .listSessions()
              .then((live) => {
                if (!this.session || this.session.runId !== runId) return;
                const info = live.find((s) => s.name === sessionName);
                if (!info) return;
                applyLiveInfo(this.session, info, false);
                pruneExternal(info.endpoint);
                this.notify();
              })
              .catch(() => {});
          }
        }
        if (runPatch) await patchRun(runPatch);
        this.notify();
      };
      pending.push(job().catch((err) => this.log(`session event ${e.type} failed: ${err}`)));
    };

    try {
      const res = await createColabSession({
        session: sessionName,
        gpu: requestedGpu,
        backend,
        allocRetryDelayMs: this.allocRetryDelayMs,
        signal: abort.signal,
        onEvent,
        log: this.log,
      });
      await Promise.all(pending);

      if (abort.signal.aborted) {
        await backend.stop(sessionName).catch((stopErr) => {
          this.log(`[warn] colab stop after post-create abort failed: ${(stopErr as Error).message}`);
        });
        throw new AbortedError();
      }
      if (!this.session || this.session.runId !== runId) return;
      this.session.gpu = res.gpu;
      this.session.status = "ready";
      this.session.phase = null;
      this.session.createAbort = null;
      this.session.cuBefore = res.cuBefore;
      if (res.cuUsed !== null) this.session.cuUsed = res.cuUsed;
      if (res.cuAfter !== null) this.balance = res.cuAfter;
      if (res.ratePerHour !== null) this.ratePerHour = res.ratePerHour;
      const liveAfterCreate = await backend.listSessions().catch(() => []);
      const createdInfo = liveAfterCreate.find((s) => s.name === sessionName);
      if (createdInfo) applyLiveInfo(this.session, createdInfo, false);
      if (!this.colabUser && backend.whoami) {
        const whoami = await backend.whoami().catch(() => null);
        if (whoami) this.colabUser = whoami;
      }
      const remoteMetrics = res.remote
        ? await applyRemoteMetricsToRun(
            this.db,
            runId,
            res.remote,
            this.ratePerHour
          ).catch(() => null)
        : null;
      if (remoteMetrics?.gpuName) {
        this.session.gpuName = remoteMetrics.gpuName;
      }
      await patchRun({
        gpu: res.gpu,
        colabUser: this.colabUser,
        cuBefore: res.cuBefore,
        cuUsed: this.session.cuUsed,
        ratePerHour: this.ratePerHour,
        allocateSec: res.allocateSec ?? null,
        setupSec: res.setupSec ?? remoteMetrics?.totalSetupSec ?? null,
        status: "idle",
      });
      this.session.idleSinceMs = Date.now();
      this.armIdleTimer();
      this.notify();
      await this.kickRender();
    } catch (err) {
      await Promise.all(pending);
      const aborted = err instanceof AbortedError || abort.signal.aborted;
      const message = (err as Error).message;
      if (!aborted) {
        this.colabError = message;
        this.log(`[session] createSession failed: ${message}`);
      }
      await patchRun({
        colabUser: this.colabUser,
        status: aborted ? "stopped" : "failed",
        stopReason: aborted ? "user" : "error",
        error: aborted ? null : message,
        endedAt: nowIso(),
      });
      if (this.session?.runId === runId) {
        this.disarmIdleTimer();
        this.session = null;
      }
      this.notify();
    }
  }

  onTasksEnqueued(): void {
    this.emitQueueChange();
    if (this.session?.status === "ready") {
      this.armIdleTimer();
      const op = this.kickRender()
        .catch((err) => {
          this.log(`[queue] kickRender failed: ${(err as Error).message}`);
        })
        .finally(() => {
          if (this.kickOp === op) this.kickOp = null;
        });
      this.kickOp = op;
    }
    this.notify();
  }

  async start(opts: { budget?: number; gpu?: string } = {}): Promise<Run> {
    if (!this.session) throw new SchedulerError("请先在底部创建 Session", 409);
    if (this.session.status === "rendering") throw new SchedulerError("已有任务在运行", 409);
    if (this.session.status !== "ready") {
      throw new SchedulerError("Session 正在准备中，就绪后会自动开始渲染", 409);
    }
    const queued = await this.db
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.status, "queued"))
      .limit(1);
    if (queued.length === 0) throw new SchedulerError("队列为空", 400);

    if (opts.budget !== undefined) {
      this.session.budget = opts.budget;
      await this.db
        .update(runs)
        .set({ budget: opts.budget })
        .where(eq(runs.id, this.session.runId));
    }

    await this.kickRender();
    const runRow = await this.db.query.runs.findFirst({
      where: eq(runs.id, this.session.runId),
    });
    return toRun(runRow!);
  }

  private async kickRender(): Promise<void> {
    if (!this.session || this.session.status !== "ready") return;
    const targetRunId = this.session.runId;
    // Synchronously reserve rendering state before awaiting DB to prevent concurrent render loops.
    const idleSec = this.flushIdleSec(this.session);
    this.disarmIdleTimer();
    const renderAbort = new AbortController();
    this.session.status = "rendering";
    this.session.phase = "upload";
    this.session.renderAbort = renderAbort;

    const queued = await this.db
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.status, "queued"))
      .limit(1);
    if (
      !this.session ||
      this.session.runId !== targetRunId ||
      this.session.status !== "rendering" ||
      renderAbort.signal.aborted
    ) {
      return;
    }
    if (queued.length === 0) {
      this.session.status = "ready";
      this.session.phase = null;
      this.session.renderAbort = null;
      this.session.idleSinceMs = Date.now();
      this.armIdleTimer();
      return;
    }

    await this.db
      .update(runs)
      .set({ status: "running", idleSec })
      .where(eq(runs.id, targetRunId));
    if (
      !this.session ||
      this.session.runId !== targetRunId ||
      this.session.status !== "rendering" ||
      renderAbort.signal.aborted
    ) {
      return;
    }
    this.notify();

    const op = this.runRenderLoop(targetRunId, renderAbort).finally(() => {
      if (this.renderOp === op) this.renderOp = null;
    });
    this.renderOp = op;
  }

  private async runRenderLoop(runId: string, abort: AbortController): Promise<void> {
    let budgetExceeded = false;
    let userStopped = false;
    let runnerErrored = false;

    if (
      this.session &&
      this.session.runId === runId &&
      this.session.status === "rendering" &&
      this.session.needsSetup
    ) {
      const setupBackend = this.options.createBackend({
        signal: abort.signal,
        log: this.log,
      });
      try {
        this.log(`[session] Verifying worker & environment on adopted session ${this.session.name}...`);
        this.session.phase = "upload";
        this.notify();
        await setupBackend.uploadWorker(this.session.name);
        if (abort.signal.aborted) throw new AbortedError();
        this.session.phase = "setup";
        this.notify();
        await setupBackend.phase(this.session.name, "setup");
        if (this.session?.runId === runId) {
          this.session.needsSetup = false;
        }
      } catch (err) {
        if (err instanceof AbortedError || abort.signal.aborted) {
          userStopped = true;
        } else {
          const message = (err as Error).message;
          this.colabError = message;
          this.log(`[session] Adopted session setup failed: ${message}`);
          runnerErrored = true;
        }
      }
    }

    while (
      !userStopped &&
      !runnerErrored &&
      this.session &&
      this.session.runId === runId &&
      this.session.status === "rendering"
    ) {
      if (abort.signal.aborted) {
        userStopped = true;
        break;
      }

      if ((await countQueuedTasks(this.db)) === 0) break;

      const nameById = new Map<string, string>();
      const batchLog = (line: string) =>
        this.log(decorateShotNames(line, nameById));

      const summary = await executeRenderBatch({
        db: this.db,
        runId,
        sessionName: this.session.name,
        gpu: this.session.gpu,
        gpuName: this.session.gpuName,
        colabUser: this.colabUser,
        ratePerHour: this.ratePerHour,
        cuBefore: this.session.cuBefore,
        budget: this.session.budget,
        getBudget: () => this.session?.budget ?? null,
        backend: this.options.createBackend({ signal: abort.signal, log: batchLog }),
        signal: abort.signal,
        log: batchLog,
        onRegisterShotName: (generationId, shotName) => {
          nameById.set(generationId, shotName);
        },
        subscribeQueueChange: (listener) => this.subscribeQueueChange(listener),
        onPhase: (phase) => {
          if (this.session) this.session.phase = phase;
        },
        onShotStart: (generationId) => {
          this.activeGenerationIds.add(generationId);
          if (this.session) this.session.generationId = generationId;
        },
        onShotSettle: (generationId) => {
          this.activeGenerationIds.delete(generationId);
        },
        onCu: (balance, used) => {
          if (balance !== null) this.balance = balance;
          if (used !== null && this.session) this.session.cuUsed = used;
        },
        notify: () => this.notify(),
      });
      this.activeGenerationIds.clear();
      if (!summary || summary.status === "error") {
        runnerErrored = true;
        break;
      }
      if (summary.status === "budget") {
        budgetExceeded = true;
        break;
      }
      if (summary.status === "aborted") {
        userStopped = true;
        break;
      }
      // If no shots were claimable in this batch (e.g. all remaining are waiting on cross-machine handoff), exit instead of spinning.
      if (Object.keys(summary.shots).length === 0) {
        break;
      }
    }

    if (!this.session || this.session.runId !== runId) return;
    this.session.renderAbort = null;
    this.session.generationId = null;

    if (budgetExceeded) {
      this.log(`[budget] Session ${this.session.name} hit CU budget; stopping session.`);
      this.notify();
      await this.requestStop("budget");
      return;
    }

    if (this.session.status === "rendering") {
      if (this.autoStopWhenDone && !userStopped && !abort.signal.aborted) {
        const remaining = await this.db
          .select({ id: tasks.id })
          .from(tasks)
          .where(eq(tasks.status, "queued"))
          .limit(1);
        if (remaining.length > 0 && !runnerErrored) {
          const nextAbort = new AbortController();
          this.session.renderAbort = nextAbort;
          await this.runRenderLoop(runId, nextAbort);
          return;
        }
        if (remaining.length === 0) {
          this.log(`[auto-stop] All queued tasks finished; stopping session ${this.session.name}.`);
          this.notify();
          await this.requestStop("auto_done");
          return;
        }
      }

      this.session.status = "ready";
      this.session.phase = null;
      this.session.idleSinceMs = Date.now();
      await this.db.update(runs).set({ status: "idle" }).where(eq(runs.id, runId));
      this.armIdleTimer();
      this.notify();
    }
  }

  /** Stop active rendering while keeping the Colab session alive. */
  stop(): void {
    if (this.session?.status === "rendering" && this.session.renderAbort) {
      this.session.renderAbort.abort();
      return;
    }
    throw new SchedulerError("当前没有运行中的任务", 409);
  }

  /** Terminate the managed Colab session and release the GPU. */
  async stopSession(): Promise<void> {
    if (!this.session) throw new SchedulerError("当前没有活跃 Session", 409);
    await this.requestStop("user");
  }

  private async requestStop(
    reason: "user" | "idle" | "budget" | "auto_done"
  ): Promise<void> {
    if (this.stopOp) {
      await this.stopOp;
      return;
    }
    const op = this.stopSessionInternal(reason).finally(() => {
      if (this.stopOp === op) this.stopOp = null;
    });
    this.stopOp = op;
    await op;
  }

  private async stopSessionInternal(reason: "user" | "idle" | "budget" | "auto_done"): Promise<void> {
    const sess = this.session;
    if (!sess) return;
    const idleSec = this.flushIdleSec(sess);
    this.disarmIdleTimer();
    sess.status = "stopping";
    sess.phase = "stop";
    this.notify();

    if (sess.createAbort) {
      sess.createAbort.abort();
      if (this.createOp) await this.createOp.catch(() => {});
      return;
    }
    if (sess.renderAbort) {
      sess.renderAbort.abort();
      if (this.renderOp) await this.renderOp.catch(() => {});
    }

    const backend = this.options.createBackend({
      signal: new AbortController().signal,
      log: this.log,
    });
    try {
      await backend.stop(sess.name);
    } catch (err) {
      this.log(`[warn] colab stop (${sess.name}, reason=${reason}) failed: ${(err as Error).message}`);
    }

    const usageAfter = await backend.usage().catch(() => null);
    const cuAfter = usageAfter?.balance ?? this.balance;
    const cuUsed =
      sess.cuBefore !== null && cuAfter !== null
        ? Number((sess.cuBefore - cuAfter).toFixed(4))
        : sess.cuUsed;
    if (cuAfter !== null) this.balance = cuAfter;
    if (usageAfter?.ratePerHour !== undefined) this.ratePerHour = usageAfter.ratePerHour;

    await this.db
      .update(runs)
      .set({
        status: reason === "user" || reason === "auto_done" ? "completed" : "stopped",
        stopReason: reason,
        colabUser: this.colabUser,
        ratePerHour: this.ratePerHour,
        idleSec,
        cuAfter,
        cuUsed,
        endedAt: nowIso(),
      })
      .where(eq(runs.id, sess.runId));

    if (this.session?.runId === sess.runId) this.session = null;
    this.notify();
  }

  private flushIdleSec(sess: ManagedSession): number {
    if (sess.idleSinceMs !== null) {
      const delta = Math.max(0, (Date.now() - sess.idleSinceMs) / 1000);
      sess.accumulatedIdleSec = Number((sess.accumulatedIdleSec + delta).toFixed(1));
      sess.idleSinceMs = null;
    }
    return sess.accumulatedIdleSec;
  }

  async stopExternalSession(name: string): Promise<void> {
    if (!name || name === "?") {
      throw new SchedulerError("无法按名称停止匿名外部会话", 400);
    }
    if (this.session?.name === name) {
      await this.stopSession();
      return;
    }
    const backend = this.options.createBackend({
      signal: new AbortController().signal,
      log: this.log,
    });
    await backend.stop(name);
    await this.syncColab().catch(() => {});
  }

  extendIdle(minutes?: number): { idleDeadlineAt: string } {
    const sess = this.session;
    if (!sess) throw new SchedulerError("当前没有活跃 Session", 409);
    if (sess.status !== "ready") {
      throw new SchedulerError("当前 Session 不在空闲倒计时中，无法加时", 409);
    }
    const addMin =
      minutes !== undefined && minutes > 0 ? minutes : this.defaultIdleTimeoutMin;
    const baseMs = Math.max(Date.now(), sess.idleDeadlineAt ?? Date.now());
    const newDeadlineMs = baseMs + addMin * this.idleMinuteMs;
    this.armIdleTimerUntil(newDeadlineMs);
    this.notify();
    return { idleDeadlineAt: new Date(newDeadlineMs).toISOString() };
  }

  private armIdleTimer(): void {
    const sess = this.session;
    if (!sess || sess.status !== "ready") {
      this.disarmIdleTimer();
      return;
    }
    this.armIdleTimerUntil(Date.now() + sess.idleTimeoutMin * this.idleMinuteMs);
  }

  private armIdleTimerUntil(deadlineMs: number): void {
    this.disarmIdleTimer();
    const sess = this.session;
    if (!sess || sess.status !== "ready") return;
    // Clamp below 2^31-1 ms (~24.8 days) to prevent 32-bit setTimeout overflow to 1ms.
    const MAX_TIMEOUT_MS = 2_000_000_000;
    const ms = Math.min(MAX_TIMEOUT_MS, Math.max(0, deadlineMs - Date.now()));
    sess.idleDeadlineAt = deadlineMs;
    sess.idleTimer = setTimeout(() => {
      if (this.session?.runId === sess.runId && this.session.status === "ready") {
        this.log(`[idle] Session ${sess.name} idle timer expired; auto-stopping.`);
        void this.requestStop("idle");
      }
    }, ms);
  }

  private disarmIdleTimer(): void {
    if (!this.session) return;
    if (this.session.idleTimer) {
      clearTimeout(this.session.idleTimer);
      this.session.idleTimer = null;
    }
    this.session.idleDeadlineAt = null;
  }
}
