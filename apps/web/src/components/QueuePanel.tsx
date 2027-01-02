import { memo, useEffect, useState } from "react";
import type { QueueSnapshot } from "@storyloom/shared";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  ListVideo,
  Plus,
  Radar,
  RefreshCw,
  Terminal,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { QueueDrawer } from "./QueueDrawer";
import { QueueExpandedPanel } from "./queue/QueueExpandedPanel";
import { QueueSessionControls } from "./queue/QueueSessionControls";
import {
  BUDGET_STEP_CU,
  ColabIcon,
  DEFAULT_IDLE_MIN,
  EXTEND_STEPS_MIN,
  QUEUE_EXPANDED_KEY,
  formatCountdown,
  getSessionSummary,
  getStatusDotClass,
} from "./queue/queueHelpers";
import { useHotkeys } from "@/hooks/useHotkeys";
import { usePersistedBool } from "@/hooks/usePersistedBool";
import { useQueueSnapshot } from "@/hooks/useQueue";
import { subscribeQueueToggle } from "@/hooks/useShortcutStore";
import {
  bringFloatingPanelToFront,
  useEnqueueAllHandler,
  useFloatingPanelZ,
} from "@/hooks/useWorkspacePanels";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

interface QueuePanelProps {
  queue?: QueueSnapshot | undefined;
  drawerZIndex?: number;
  onDrawerFocus?: () => void;
  onEnqueueAll?: () => void;
}

export const QueuePanel = memo(function QueuePanel({
  queue: queueProp,
  drawerZIndex: drawerZIndexProp,
  onDrawerFocus: onDrawerFocusProp,
  onEnqueueAll: onEnqueueAllProp,
}: QueuePanelProps) {
  const liveQueue = useQueueSnapshot(queueProp === undefined);
  const queue = queueProp !== undefined ? queueProp : liveQueue;
  const liveZIndex = useFloatingPanelZ("queue");
  const drawerZIndex = drawerZIndexProp ?? liveZIndex;
  const onDrawerFocus =
    onDrawerFocusProp ?? (() => bringFloatingPanelToFront("queue"));
  const registeredEnqueueAll = useEnqueueAllHandler();
  const onEnqueueAll = onEnqueueAllProp ?? registeredEnqueueAll;
  const [expanded, setExpanded] = usePersistedBool(QUEUE_EXPANDED_KEY, false);
  const [taskDrawerOpen, setTaskDrawerOpen] = useState(false);
  const [gpu, setGpu] = useState("L4");
  const [budget, setBudget] = useState("20");
  const [idleMin, setIdleMin] = useState(String(DEFAULT_IDLE_MIN));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const { confirm, confirmDialog } = useConfirm();

  const tasks = queue?.tasks ?? [];
  const logs = queue?.logs ?? [];
  const queuedTasks = tasks.filter((t) => t.status === "queued");
  const queuedCount = queuedTasks.length;
  const finishedCount = tasks.filter(
    (t) =>
      t.status === "done" || t.status === "failed" || t.status === "skipped"
  ).length;
  const session = queue?.session ?? null;
  const watch = queue?.watch ?? null;
  const watching = Boolean(watch?.active);
  const syncing = queue?.syncing ?? false;
  const checkingSession = !queue || (!session && !watching && syncing);
  const autoStopWhenDone = queue?.autoStopWhenDone ?? true;
  const externalSessions = queue?.externalSessions ?? [];
  const running = queue?.running ?? false;
  const run = queue?.run;
  const currentTask =
    tasks.find(
      (t) =>
        t.status === "running" && t.generationId === queue?.currentGenerationId
    ) ?? null;
  const waitingTasks = queuedTasks;
  const waitingCount = waitingTasks.length;
  const queueBadgeLabel = currentTask
    ? waitingCount > 0
      ? `1 生成中 · ${waitingCount} 排队`
      : "1 生成中"
    : `${waitingCount} 排队`;
  const latestLog = logs.length > 0 ? logs[logs.length - 1] : null;

  useEffect(() => {
    if (!session?.idleDeadlineAt) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [session?.idleDeadlineAt]);

  useEffect(() => {
    return subscribeQueueToggle(() => {
      setExpanded((prev) => !prev);
    });
  }, [setExpanded]);

  useHotkeys(
    [
      {
        key: "Escape",
        handler: () => setTaskDrawerOpen(false),
      },
    ],
    { scope: "global", enabled: taskDrawerOpen }
  );

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const parseSessionParams = () => {
    const trimmedBudget = budget.trim();
    const parsedBudget = trimmedBudget ? Number(trimmedBudget) : null;
    const parsedIdle = Number(idleMin.trim());
    return {
      budget:
        parsedBudget !== null && Number.isFinite(parsedBudget)
          ? parsedBudget
          : null,
      idleTimeoutMin:
        Number.isFinite(parsedIdle) && parsedIdle > 0
          ? parsedIdle
          : DEFAULT_IDLE_MIN,
    };
  };

  const createSession = () =>
    act(() =>
      api.queue.createSession({
        gpu,
        ...parseSessionParams(),
      })
    );

  const startWatch = () =>
    act(() => api.queue.startWatch(parseSessionParams()));

  const countdown = formatCountdown(session?.idleDeadlineAt ?? null, nowMs);

  const sessionSpec = session
    ? [session.variant || "GPU", session.gpu ?? session.alloc?.gpu, session.shape]
        .filter(Boolean)
        .join(" · ")
    : null;
  const isAllocatedCreating =
    session?.status === "creating" && session.alloc?.state === "allocated";
  const showGpuBadge = Boolean(
    session &&
      sessionSpec &&
      (session.status === "ready" ||
        session.status === "rendering" ||
        isAllocatedCreating)
  );

  const sessionSummary = getSessionSummary({
    session,
    watch,
    checkingSession,
    run,
    currentTask,
    latestLog,
  });
  const statusDotClass = getStatusDotClass(session, checkingSession, watching);

  return (
    <section className="shrink-0 border-t bg-card">
      {queue?.colabError && (
        <div className="flex items-center justify-between gap-2 border-b bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span>{queue.colabError}</span>
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-6 gap-1 px-2 text-[11px]"
            disabled={busy || syncing}
            onClick={() => void act(() => api.queue.sync())}
          >
            <RefreshCw className={cn("size-3", syncing && "animate-spin")} />
            重试同步
          </Button>
        </div>
      )}

      <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
            <ColabIcon className="size-5 shrink-0" />
            <span className="shrink-0 font-semibold">Colab 渲染</span>

            <span className={`size-2 shrink-0 rounded-full ${statusDotClass}`} />
            {!session && watching && watch && (
              <Badge
                variant="outline"
                className="h-5 shrink-0 gap-1 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
              >
                <Radar className="size-3 animate-pulse" />
                监听中 · 最低 L4
                {watch.terminatedCount > 0
                  ? ` · 已结束 ${watch.terminatedCount} 张低档卡`
                  : ""}
              </Badge>
            )}
            {showGpuBadge && sessionSpec && (
              <Badge
                variant="outline"
                className="h-5 shrink-0 gap-1 border-emerald-500/40 bg-emerald-500/10 px-1.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
              >
                <Cpu className="size-3" />
                {sessionSpec}
                {session?.alloc?.recovered || session?.adopted ? " · 已复用" : ""}
              </Badge>
            )}

            {countdown && session?.status === "ready" && (
              <span className="hidden items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground md:inline-flex">
                <Clock className="size-3" />
                <span>{countdown} 后自动关机</span>
                {EXTEND_STEPS_MIN.map((m) => (
                  <button
                    key={m}
                    type="button"
                    title={`空闲倒计时追加 ${m} 分钟`}
                    className="ml-0.5 font-medium text-foreground underline-offset-2 hover:underline disabled:opacity-50"
                    disabled={busy}
                    onClick={() => void act(() => api.queue.extendSession(m))}
                  >
                    +{m}m
                  </button>
                ))}
              </span>
            )}

            {session &&
              session.budget != null &&
              session.status !== "stopping" && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  <span>
                    CU {session.cuUsed} / {session.budget}
                  </span>
                  <button
                    type="button"
                    title={`给当前 Session 追加 ${BUDGET_STEP_CU} CU 预算（渲染中也立即生效）`}
                    className="inline-flex items-center font-medium text-foreground underline-offset-2 hover:underline disabled:opacity-50"
                    disabled={busy}
                    onClick={() =>
                      void act(() => api.queue.addBudget(BUDGET_STEP_CU))
                    }
                  >
                    <Plus className="size-3" />
                    {BUDGET_STEP_CU}
                  </button>
                </span>
              )}

            {externalSessions.length > 0 && (
              <Badge
                variant="outline"
                className="hidden h-5 shrink-0 border-amber-500/50 text-[10px] text-amber-700 sm:inline-flex dark:text-amber-300"
              >
                +{externalSessions.length} 外部会话
              </Badge>
            )}

            {queue?.colabUser && (
              <span
                className="hidden max-w-44 shrink-0 items-center gap-1 truncate rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground sm:inline-flex"
                title={`当前 Colab 账号：${queue.colabUser}`}
              >
                <User className="size-3 shrink-0" />
                <span className="truncate">{queue.colabUser}</span>
              </span>
            )}

            <span className="hidden shrink-0 items-center gap-1 text-muted-foreground lg:inline-flex">
              <span>
                余额 {queue?.balance != null ? `${queue.balance} CU` : "--"}
                {queue?.ratePerHour ? ` (${queue.ratePerHour}/hr)` : ""}
              </span>
              <button
                type="button"
                title="刷新余额与会话状态"
                className="rounded p-0.5 hover:bg-muted hover:text-foreground disabled:opacity-50"
                disabled={busy || syncing}
                onClick={() => void act(() => api.queue.sync())}
              >
                <RefreshCw className={cn("size-3", syncing && "animate-spin")} />
              </button>
            </span>

            <span className="hidden h-3.5 w-px bg-border sm:inline-block" />

            <QueueSessionControls
              session={session}
              watch={watch}
              checkingSession={checkingSession}
              running={running}
              queuedCount={queuedCount}
              autoStopWhenDone={autoStopWhenDone}
              gpu={gpu}
              budget={budget}
              idleMin={idleMin}
              busy={busy}
              onGpuChange={setGpu}
              onBudgetChange={setBudget}
              onIdleMinChange={setIdleMin}
              onCreateSession={() => void createSession()}
              onStartWatch={() => void startWatch()}
              onStopWatch={() => void act(() => api.queue.stopWatch())}
              onStopRender={() => void act(() => api.queue.stop())}
              onResumeRender={() => void act(() => api.queue.start())}
              onStopSession={() => void act(() => api.queue.stopSession())}
              onAutoStopChange={(enabled) =>
                void act(() => api.queue.setAutoStop(enabled))
              }
              confirm={confirm}
            />
          </div>

          <div
            className="flex items-center gap-2 truncate text-[11px] text-muted-foreground"
            title={sessionSummary}
          >
            <span className="truncate">{sessionSummary}</span>
            {error && <span className="shrink-0 text-destructive">{error}</span>}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onEnqueueAll && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-1 px-2.5 text-xs"
              onClick={onEnqueueAll}
            >
              <Plus className="size-3" />
              全部入队
            </Button>
          )}

          <Button
            size="sm"
            variant={taskDrawerOpen ? "default" : "secondary"}
            className="h-7 gap-1.5 px-2.5 text-xs"
            aria-expanded={taskDrawerOpen}
            title="点击展开/收起右侧任务队列窗口"
            onClick={() =>
              setTaskDrawerOpen((v) => {
                const next = !v;
                if (next) onDrawerFocus?.();
                return next;
              })
            }
          >
            <ListVideo className="size-3.5" />
            <span>队列 · {queueBadgeLabel}</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            title={expanded ? "收起 Colab 日志" : "展开 Colab 日志"}
            onClick={() => setExpanded((v) => !v)}
          >
            <Terminal className="size-3.5" />
            <span>{expanded ? "收起日志" : "日志"}</span>
            {expanded ? (
              <ChevronDown className="size-3.5" />
            ) : (
              <ChevronUp className="size-3.5" />
            )}
          </Button>
        </div>
      </div>

      <QueueDrawer
        open={taskDrawerOpen}
        zIndex={drawerZIndex}
        onBringToFront={onDrawerFocus}
        onClose={() => setTaskDrawerOpen(false)}
        tasks={tasks}
        waitingTasks={waitingTasks}
        queuedCount={queuedCount}
        finishedCount={finishedCount}
        currentGenerationId={queue?.currentGenerationId ?? null}
        queueBadgeLabel={queueBadgeLabel}
        running={running}
        sessionStatus={session?.status ?? null}
        busy={busy}
        onPause={() => void act(() => api.queue.stop())}
        onResume={() => void act(() => api.queue.start())}
        onClearWaiting={() =>
          void act(() =>
            Promise.all(waitingTasks.map((t) => api.queue.cancelTask(t.id)))
          )
        }
        onClearFinished={() => void act(() => api.queue.clearFinished())}
        onCancelTask={(id) => void act(() => api.queue.cancelTask(id))}
        onRetryTask={(id) => void act(() => api.queue.retryTask(id))}
        onReorderTasks={(ids) => act(() => api.queue.reorderTasks(ids))}
      />

      <QueueExpandedPanel
        expanded={expanded}
        session={session}
        externalSessions={externalSessions}
        logs={logs}
        currentTask={currentTask}
        busy={busy}
        onStopExternalSession={(name) =>
          void act(() => api.queue.stopExternalSession(name))
        }
        confirm={confirm}
      />

      {confirmDialog}
    </section>
  );
});
