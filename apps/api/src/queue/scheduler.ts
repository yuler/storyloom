import {
  GenerationParamsSchema,
  type ActiveSessionStatus,
  type ActiveSessionView,
  type AllocProgressView,
  type ExternalColabSession,
  type QueueLogEntry,
  type QueueSnapshot,
  type Run,
  type RunnerEvent,
  type RunnerPhaseName,
} from "@storyloom/shared";
import {
  AbortedError,
  createColabSession,
  type ColabBackend,
} from "@storyloom/colab";
import { asc, eq, inArray } from "drizzle-orm";
import type { AppDb } from "../db";
import { generations, runs, tasks } from "../db/schema";
import { newId, nowIso, parseJson } from "../lib/ids";
import { executeRenderBatch } from "./renderBatch";
import {
  buildQueueSnapshot,
  findOrCreateAdoptedRun,
  recoverStaleTasks,
  toRun,
} from "./store";

export class SchedulerError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409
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
  log?: (line: string) => void;
}

interface ManagedSession {
  runId: string;
  name: string;
  gpu: string | null;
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
  adopted: boolean;
  createAbort: AbortController | null;
  renderAbort: AbortController | null;
}

/**
 * Persistent Colab session + serial render queue:
 * - User manually creates a session (allocate GPU + pre-warm ComfyUI & fl2va weights).
 * - While session is ready, enqueued shots render immediately in serial order.
 * - Idle timer (default 30 min) auto-stops the session when idle; resets on render/enqueue/extend.
 * - Session-level CU budget auto-stops the session and requeues remaining shots if exceeded.
 */
export class Scheduler {
  private session: ManagedSession | null = null;
  private externalSessions: ExternalColabSession[] = [];
  private balance: number | null = null;
  private ratePerHour: number | null = null;
  private colabError: string | null = null;
  private logs: QueueLogEntry[] = [];
  private listeners = new Set<(s: QueueSnapshot) => void>();
  private broadcastChain: Promise<void> = Promise.resolve();
  private createOp: Promise<void> | null = null;
  private kickOp: Promise<void> | null = null;
  private renderOp: Promise<void> | null = null;
  private stopOp: Promise<void> | null = null;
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
    this.defaultIdleTimeoutMin = options.defaultIdleTimeoutMin ?? 30;
    this.idleMinuteMs = options.idleMinuteMs ?? 60_000;
    this.allocRetryDelayMs = options.allocRetryDelayMs ?? 5_000;
    const rawLog = options.log ?? ((l) => console.log(`[queue] ${l}`));
    this.log = (msg: string) => {
      rawLog(msg);
      const lines = msg
        .split(/\r?\n/)
        .map((l) => l.trimEnd())
        .filter((l) => l.trim().length > 0);
      if (lines.length === 0) return;
      const ts = nowIso();
      for (const line of lines) {
        this.logs.push({ ts, line });
      }
      if (this.logs.length > 120) {
        this.logs = this.logs.slice(-120);
      }
      this.notify();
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
    await recoverStaleTasks(this.db);
  }

  subscribe(listener: (s: QueueSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(): void {
    if (this.listeners.size === 0) return;
    this.broadcastChain = this.broadcastChain.then(async () => {
      const snapshot = await this.snapshot();
      for (const l of this.listeners) l(snapshot);
    });
  }

  async snapshot(): Promise<QueueSnapshot> {
    const sessionView: ActiveSessionView | null = this.session
      ? {
          runId: this.session.runId,
          name: this.session.name,
          gpu: this.session.gpu,
          shape: this.session.shape,
          variant: this.session.variant,
          endpoint: this.session.endpoint,
          status: this.session.status,
          phase: this.session.phase,
          alloc: this.session.alloc,
          cuBefore: this.session.cuBefore,
          cuUsed: this.session.cuUsed,
          budget: this.session.budget,
          createdAt: this.session.createdAt,
          idleDeadlineAt: this.session.idleDeadlineAt
            ? new Date(this.session.idleDeadlineAt).toISOString()
            : null,
          idleTimeoutMin: this.session.idleTimeoutMin,
          adopted: this.session.adopted,
        }
      : null;

    return buildQueueSnapshot(this.db, {
      session: sessionView,
      externalSessions: this.externalSessions,
      balance: this.balance,
      ratePerHour: this.ratePerHour,
      colabError: this.colabError,
      defaultBudget: this.defaultBudget,
      defaultIdleTimeoutMin: this.defaultIdleTimeoutMin,
      currentGenerationId: this.session?.generationId ?? null,
      logs: this.logs,
    });
  }

  /** Sync CU balance + active sessions from `colab usage` and `colab sessions`. */
  async syncColab(): Promise<{ balance: number | null; ratePerHour: number | null }> {
    const backend = this.options.createBackend({
      signal: new AbortController().signal,
      log: this.log,
    });
    try {
      const [usage, liveSessions] = await Promise.all([
        backend.usage(),
        backend.listSessions(),
      ]);
      this.balance = usage.balance;
      this.ratePerHour = usage.ratePerHour;
      this.colabError = null;

      if (this.session && this.session.status === "ready") {
        const matched = liveSessions.find((s) => s.name === this.session!.name);
        if (!matched) {
          this.log(`[session] Managed session ${this.session.name} no longer active on Colab.`);
          const runId = this.session.runId;
          this.disarmIdleTimer();
          this.session = null;
          await this.db
            .update(runs)
            .set({ status: "stopped", endedAt: nowIso() })
            .where(eq(runs.id, runId));
        } else {
          this.session.gpu = matched.gpu;
          this.session.shape = matched.shape;
          this.session.variant = matched.variant;
          this.session.endpoint = matched.endpoint;
        }
      }

      let adoptedEndpoint: string | null = null;
      if (!this.session) {
        const adoptable =
          liveSessions.find((s) => s.stoppable && s.name.startsWith("storyloom-")) ??
          liveSessions.find((s) => s.variant.toUpperCase() === "GPU");
        if (adoptable) {
          let localName = adoptable.name;
          if (!adoptable.stoppable || localName === "?") {
            const suffix =
              adoptable.endpoint.replace(/[^a-zA-Z0-9_-]/g, "").slice(-10) || "adopted";
            localName = `storyloom-${suffix}`;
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
          this.session = {
            ...adopted,
            name: localName,
            gpu: adoptable.gpu,
            shape: adoptable.shape,
            variant: adoptable.variant,
            endpoint: adoptable.endpoint,
            status: "ready",
            phase: null,
            alloc: {
              gpu: adoptable.gpu,
              attempt: 1,
              retries: 0,
              state: "allocated",
            },
            generationId: null,
            idleTimeoutMin: this.defaultIdleTimeoutMin,
            idleDeadlineAt: null,
            idleTimer: null,
            adopted: true,
            createAbort: null,
            renderAbort: null,
          };
          this.armIdleTimer();
          this.log(`[session] Adopted existing Colab session ${localName} (${adoptable.gpu})`);
        }
      }

      this.externalSessions = liveSessions.filter(
        (s) =>
          (!this.session || s.name !== this.session.name) &&
          (!adoptedEndpoint || s.endpoint !== adoptedEndpoint)
      );
      this.notify();
      return { balance: this.balance, ratePerHour: this.ratePerHour };
    } catch (err) {
      this.colabError = (err as Error).message;
      this.notify();
      throw err;
    }
  }

  async refreshBalance(): Promise<number | null> {
    return (await this.syncColab()).balance;
  }

  async cancelQueued(taskId: string): Promise<boolean> {
    const task = await this.db.query.tasks.findFirst({ where: eq(tasks.id, taskId) });
    if (!task || task.status !== "queued") return false;
    await this.db.delete(generations).where(eq(generations.id, task.generationId));
    this.notify();
    return true;
  }

  async createSession(
    opts: { gpu?: string; budget?: number | null; idleTimeoutMin?: number } = {}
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

    const runRow = {
      id: runId,
      sessionName,
      gpu: null,
      cuBefore: null,
      cuAfter: null,
      cuUsed: 0,
      budget,
      status: "running",
      createdAt: now,
      endedAt: null,
    };
    await this.db.insert(runs).values(runRow);

    const createAbort = new AbortController();
    this.session = {
      runId,
      name: sessionName,
      gpu: null,
      shape: null,
      variant: "GPU",
      endpoint: null,
      status: "creating",
      phase: "allocate",
      alloc: null,
      generationId: null,
      cuBefore: null,
      cuUsed: 0,
      budget,
      createdAt: now,
      idleTimeoutMin,
      idleDeadlineAt: null,
      idleTimer: null,
      adopted: false,
      createAbort,
      renderAbort: null,
    };
    this.colabError = null;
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

    const onEvent = (e: RunnerEvent) => {
      const job = async () => {
        if (!this.session || this.session.runId !== runId) return;
        switch (e.type) {
          case "run_start":
            this.balance = e.cu_before ?? this.balance;
            this.session.cuBefore = e.cu_before;
            await patchRun({ cuBefore: e.cu_before });
            break;
          case "alloc_start":
            this.session.alloc = {
              gpu: e.gpu,
              attempt: e.attempt,
              retries: e.attempt - 1,
              state: "trying",
              lastError: this.session.alloc?.lastError,
            };
            break;
          case "alloc":
            if (e.ok) {
              this.session.gpu = e.gpu;
              this.session.alloc = {
                gpu: e.gpu,
                attempt: e.attempt,
                retries: e.attempt - 1,
                state: "allocated",
              };
              await patchRun({ gpu: e.gpu });
            } else {
              this.session.alloc = {
                gpu: e.gpu,
                attempt: e.attempt,
                retries: e.attempt,
                state: "waiting",
                lastError: e.error,
              };
            }
            break;
          case "phase":
            if (e.state === "start") this.session.phase = e.name;
            break;
          case "cu":
            if (e.balance !== null) this.balance = e.balance;
            if (e.used !== null) {
              this.session.cuUsed = e.used;
              await patchRun({ cuUsed: e.used });
            }
            break;
          default:
            break;
        }
        this.notify();
      };
      pending.push(job().catch((err) => this.log(`session event ${e.type} failed: ${err}`)));
    };

    try {
      const backend = this.options.createBackend({ signal: abort.signal, log: this.log });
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
      if (createdInfo) {
        this.session.shape = createdInfo.shape;
        this.session.variant = createdInfo.variant;
        this.session.endpoint = createdInfo.endpoint;
      }
      await patchRun({
        gpu: res.gpu,
        cuBefore: res.cuBefore,
        cuUsed: this.session.cuUsed,
        status: "idle",
      });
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
      await patchRun({ status: aborted ? "stopped" : "failed", endedAt: nowIso() });
      if (this.session?.runId === runId) {
        this.disarmIdleTimer();
        this.session = null;
      }
      this.notify();
    }
  }

  onTasksEnqueued(): void {
    if (this.session?.status === "ready") {
      this.armIdleTimer();
      const op = this.kickRender().finally(() => {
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
    const queued = await this.db
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.status, "queued"))
      .limit(1);
    if (queued.length === 0) return;

    this.disarmIdleTimer();
    const renderAbort = new AbortController();
    this.session.status = "rendering";
    this.session.phase = "upload";
    this.session.renderAbort = renderAbort;
    await this.db
      .update(runs)
      .set({ status: "running" })
      .where(eq(runs.id, this.session.runId));
    this.notify();

    const op = this.runRenderLoop(this.session.runId, renderAbort).finally(() => {
      if (this.renderOp === op) this.renderOp = null;
    });
    this.renderOp = op;
  }

  private async runRenderLoop(runId: string, abort: AbortController): Promise<void> {
    let budgetExceeded = false;

    while (this.session && this.session.runId === runId && this.session.status === "rendering") {
      if (abort.signal.aborted) break;

      const queued = await this.db
        .select({ task: tasks, generation: generations })
        .from(tasks)
        .innerJoin(generations, eq(tasks.generationId, generations.id))
        .where(eq(tasks.status, "queued"))
        .orderBy(asc(tasks.createdAt));
      if (queued.length === 0) break;

      const now = nowIso();
      const rows = queued.map(({ task, generation }) => ({
        task,
        generation,
        params: GenerationParamsSchema.parse(parseJson(generation.paramsSnapshotJson, {})),
      }));

      await this.db
        .update(tasks)
        .set({ status: "running", runId, attempts: 1, updatedAt: now })
        .where(inArray(tasks.id, rows.map((r) => r.task.id)));
      await this.db
        .update(generations)
        .set({ status: "running" })
        .where(inArray(generations.id, rows.map((r) => r.generation.id)));
      this.notify();

      const summary = await executeRenderBatch({
        db: this.db,
        runId,
        sessionName: this.session.name,
        gpu: this.session.gpu,
        cuBefore: this.session.cuBefore,
        budget: this.session.budget,
        rows,
        backend: this.options.createBackend({ signal: abort.signal, log: this.log }),
        signal: abort.signal,
        log: this.log,
        onPhase: (phase) => {
          if (this.session) this.session.phase = phase;
        },
        onShotStart: (generationId) => {
          if (this.session) this.session.generationId = generationId;
        },
        onCu: (balance, used) => {
          if (balance !== null) this.balance = balance;
          if (used !== null && this.session) this.session.cuUsed = used;
        },
        notify: () => this.notify(),
      });
      if (summary?.status === "budget") {
        budgetExceeded = true;
        break;
      }
      if (summary?.status === "aborted" || summary?.status === "error") break;
    }

    if (!this.session || this.session.runId !== runId) return;
    this.session.renderAbort = null;
    this.session.generationId = null;

    if (budgetExceeded) {
      this.log(`[budget] Session ${this.session.name} hit CU budget; stopping session.`);
      this.notify();
      await this.stopSessionInternal("budget");
      return;
    }

    if (this.session.status === "rendering") {
      this.session.status = "ready";
      this.session.phase = null;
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
    if (this.stopOp) {
      await this.stopOp;
      return;
    }
    const op = this.stopSessionInternal("user").finally(() => {
      if (this.stopOp === op) this.stopOp = null;
    });
    this.stopOp = op;
    await op;
  }

  private async stopSessionInternal(reason: "user" | "idle" | "budget"): Promise<void> {
    const sess = this.session;
    if (!sess) return;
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
        status: reason === "user" ? "completed" : "stopped",
        cuAfter,
        cuUsed,
        endedAt: nowIso(),
      })
      .where(eq(runs.id, sess.runId));

    if (this.session?.runId === sess.runId) this.session = null;
    this.notify();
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

  extendIdle(minutes?: number): void {
    if (!this.session) throw new SchedulerError("当前没有活跃 Session", 409);
    if (minutes !== undefined && minutes > 0) {
      this.session.idleTimeoutMin = minutes;
    }
    if (this.session.status === "ready") this.armIdleTimer();
    this.notify();
  }

  private armIdleTimer(): void {
    this.disarmIdleTimer();
    const sess = this.session;
    if (!sess || sess.status !== "ready") return;
    const ms = sess.idleTimeoutMin * this.idleMinuteMs;
    sess.idleDeadlineAt = Date.now() + ms;
    sess.idleTimer = setTimeout(() => {
      if (this.session?.runId === sess.runId && this.session.status === "ready") {
        this.log(`[idle] Session ${sess.name} idle for ${sess.idleTimeoutMin}m; auto-stopping.`);
        const op = this.stopSessionInternal("idle").finally(() => {
          if (this.stopOp === op) this.stopOp = null;
        });
        this.stopOp = op;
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
