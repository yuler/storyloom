import { useEffect, useRef, useState } from "react";
import type { QueueSnapshot } from "@storyloom/shared";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  ListVideo,
  Loader2,
  Pause,
  Play,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Square,
  Terminal,
  Trash2,
  User,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ActiveSessionBanner } from "./ActiveSessionBanner";
import { QueueTaskList } from "./QueueTaskList";
import { usePersistedBool } from "@/hooks/usePersistedBool";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const PHASE_LABEL: Record<string, string> = {
  allocate: "分配 GPU",
  upload: "上传素材",
  setup: "预热环境",
  render: "渲染中",
  stop: "释放会话",
};

const GPU_OPTIONS = [
  { value: "A100", label: "仅 A100" },
  { value: "A100,L4", label: "A100 ⇄ L4 轮询" },
  { value: "L4,A100", label: "L4 ⇄ A100 轮询" },
  { value: "L4", label: "仅 L4" },
];

const QUEUE_EXPANDED_KEY = "storyloom:queueExpanded";
const BUDGET_STEP_CU = 5;
const DEFAULT_IDLE_MIN = 10;
const EXTEND_STEPS_MIN = [10, 30] as const;

function formatCountdown(deadlineIso: string | null, nowMs: number): string | null {
  if (!deadlineIso) return null;
  const remainingSec = Math.max(0, Math.floor((Date.parse(deadlineIso) - nowMs) / 1000));
  const min = Math.floor(remainingSec / 60);
  const sec = remainingSec % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

/** Colorful Google Colab interlocking CO loops icon. */
function ColabIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M4.54 9.46a4.5 4.5 0 0 1 6.36 0l1.1 1.1-1.98 1.98-1.1-1.1a1.7 1.7 0 1 0 0 2.4l1.1-1.1 1.98 1.98-1.1 1.1a4.5 4.5 0 1 1-6.36-6.36Z"
        fill="#F9AB00"
      />
      <path
        d="M19.46 9.46a4.5 4.5 0 0 0-6.36 0l-1.1 1.1 1.98 1.98 1.1-1.1a1.7 1.7 0 1 1 0 2.4l-1.1-1.1-1.98 1.98 1.1 1.1a4.5 4.5 0 1 0 6.36-6.36Z"
        fill="#E37400"
      />
      <path
        d="M10.9 10.56 12 9.46l1.1 1.1-1.1 1.1-1.1-1.1Z"
        fill="#F9AB00"
      />
    </svg>
  );
}

interface QueuePanelProps {
  queue: QueueSnapshot | undefined;
  onEnqueueAll?: () => void;
}

export function QueuePanel({
  queue,
  onEnqueueAll,
}: QueuePanelProps) {
  const [expanded, setExpanded] = usePersistedBool(QUEUE_EXPANDED_KEY, false);
  const [taskDrawerOpen, setTaskDrawerOpen] = useState(false);
  const [gpu, setGpu] = useState("A100");
  const gpuLabel =
    GPU_OPTIONS.find((opt) => opt.value === gpu)?.label ?? gpu;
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
    (t) => t.status === "done" || t.status === "failed" || t.status === "skipped"
  ).length;
  const session = queue?.session ?? null;
  const syncing = queue?.syncing ?? false;
  const checkingSession = !queue || (!session && syncing);
  const autoStopWhenDone = queue?.autoStopWhenDone ?? false;
  const externalSessions = queue?.externalSessions ?? [];
  const running = queue?.running ?? false;
  const run = queue?.run;
  const currentTask =
    tasks.find(
      (t) => t.status === "running" && t.generationId === queue?.currentGenerationId
    ) ?? null;
  const waitingTasks = tasks.filter(
    (t) =>
      t.status === "queued" ||
      (t.status === "running" && t.generationId !== currentTask?.generationId)
  );
  const waitingCount = waitingTasks.length;
  const queueBadgeLabel = currentTask
    ? waitingCount > 0
      ? `1 生成中 · ${waitingCount} 排队`
      : "1 生成中"
    : `${waitingCount} 排队`;
  const latestLog = logs.length > 0 ? logs[logs.length - 1] : null;
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!expanded || !logBoxRef.current) return;
    logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
  }, [expanded, logs.length]);

  useEffect(() => {
    if (!session?.idleDeadlineAt) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [session?.idleDeadlineAt]);

  useEffect(() => {
    if (!taskDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTaskDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [taskDrawerOpen]);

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

  const createSession = () =>
    act(() => {
      const trimmedBudget = budget.trim();
      const parsedBudget = trimmedBudget ? Number(trimmedBudget) : null;
      const parsedIdle = Number(idleMin.trim());
      return api.queue.createSession({
        gpu,
        budget: parsedBudget !== null && Number.isFinite(parsedBudget) ? parsedBudget : null,
        idleTimeoutMin:
          Number.isFinite(parsedIdle) && parsedIdle > 0 ? parsedIdle : DEFAULT_IDLE_MIN,
      });
    });

  const budgetButton = (
    <button
      type="button"
      title={`给当前 Session 追加 ${BUDGET_STEP_CU} CU 预算（渲染中也立即生效）`}
      className="inline-flex items-center font-medium text-foreground underline-offset-2 hover:underline disabled:opacity-50"
      disabled={busy}
      onClick={() => void act(() => api.queue.addBudget(BUDGET_STEP_CU))}
    >
      <Plus className="size-3" />
      {BUDGET_STEP_CU}
    </button>
  );

  const autoStopToggle = (
    <label
      className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground"
      title="勾选后，当前所有排队和渲染任务完成时立即释放 Colab Session（触发后自动取消勾选）"
    >
      <input
        type="checkbox"
        className="size-3.5 cursor-pointer accent-primary"
        checked={autoStopWhenDone}
        disabled={busy}
        onChange={(e) =>
          void act(() => api.queue.setAutoStop(e.target.checked))
        }
      />
      <span className={autoStopWhenDone ? "font-medium text-foreground" : undefined}>
        完成后自动结束
      </span>
    </label>
  );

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

  const sessionSummary = (() => {
    if (!session) {
      if (checkingSession) {
        return "正在读取 Colab 账号可复用会话...";
      }
      if (run) {
        return `Colab 未连接 · 最近一次：${run.sessionName} · ${run.status}${run.cuUsed ? ` · ${run.cuUsed} CU` : ""}`;
      }
      return "Colab 未连接";
    }
    const alloc = session.alloc;
    if (session.status === "creating") {
      if (alloc?.state === "trying") {
        return `未申到 · 正在申请 ${alloc.gpu}（第 ${alloc.attempt} 次，已重试 ${alloc.retries} 次）`;
      }
      if (alloc?.state === "waiting") {
        return `未申到 · ${alloc.gpu} 失败（已重试 ${alloc.retries} 次），即将切换重试...`;
      }
      if (alloc?.state === "allocated") {
        const tag = alloc.recovered ? "（已复用）" : `（第 ${alloc.attempt} 次）`;
        return `已申到 ${session.gpu ?? alloc.gpu}${tag} · ${PHASE_LABEL[session.phase ?? "setup"] ?? "预热中"}`;
      }
      return `创建中 · ${PHASE_LABEL[session.phase ?? "allocate"] ?? "准备中"}`;
    }
    if (session.status === "stopping") {
      return `释放中 · ${session.gpu ?? ""}`;
    }
    if (session.status === "rendering") {
      if (!currentTask && (session.phase === "upload" || session.phase === "setup")) {
        return `复用会话校验中 · ${PHASE_LABEL[session.phase]}...`;
      }
      const target = currentTask ? `「${currentTask.shotName}」` : "";
      const tail = latestLog ? ` · ${latestLog.line}` : "";
      return `渲染中${target} · 已用 ${session.cuUsed} CU${tail}`;
    }
    return session.adopted
      ? `已检测到活跃会话 · 无需新建，可直接生成 · 已用 ${session.cuUsed} CU`
      : `已就绪 · 无需新建，可直接生成 · 已用 ${session.cuUsed} CU`;
  })();

  const statusDotClass = !session
    ? checkingSession
      ? "bg-amber-500 animate-pulse"
      : "bg-muted-foreground/50"
    : session.status === "ready"
      ? "bg-emerald-500"
      : session.status === "rendering"
        ? "bg-blue-500 animate-pulse"
        : "bg-amber-500 animate-pulse";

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

            {session && session.budget != null && session.status !== "stopping" && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                <span>
                  CU {session.cuUsed} / {session.budget}
                </span>
                {budgetButton}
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

            <div className="flex flex-wrap items-center gap-1.5">
              {!session ? (
                checkingSession ? (
                  <span
                    className="inline-flex h-7 items-center gap-1.5 rounded-md border bg-muted/50 px-2.5 text-xs text-muted-foreground"
                    role="status"
                    aria-live="polite"
                  >
                    <Loader2 className="size-3.5 animate-spin text-primary" />
                    <span>检测 Colab 可复用会话中...</span>
                  </span>
                ) : (
                <>
                  <Select
                    value={gpu}
                    onValueChange={(value) => {
                      if (value) setGpu(value);
                    }}
                    disabled={busy}
                  >
                    <SelectTrigger
                      size="sm"
                      aria-label="选择 GPU"
                      className="h-7 bg-background px-2 text-xs"
                    >
                      <SelectValue>{gpuLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {GPU_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="text-xs">
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <label
                    className="hidden items-center gap-1 text-[11px] text-muted-foreground xl:inline-flex"
                    title="Session 预算 (CU)，留空不限"
                  >
                    <span>预算</span>
                    <Input
                      type="number"
                      min={0}
                      step="0.5"
                      value={budget}
                      placeholder="不限"
                      onChange={(e) => setBudget(e.target.value)}
                      className="h-7 w-16 px-1.5 text-xs"
                    />
                  </label>
                  <label
                    className="hidden items-center gap-1 text-[11px] text-muted-foreground xl:inline-flex"
                    title="空闲自动关机时间（分钟）"
                  >
                    <span>空闲</span>
                    <Input
                      type="number"
                      min={1}
                      value={idleMin}
                      onChange={(e) => setIdleMin(e.target.value)}
                      className="h-7 w-14 px-1.5 text-xs"
                    />
                    <span>分</span>
                  </label>
                  <Button
                    size="sm"
                    className="h-7 gap-1 px-2.5 text-xs"
                    disabled={busy}
                    onClick={() => void createSession()}
                  >
                    <Power className="size-3" />
                    创建 Session
                  </Button>
                </>
                )
              ) : (
                <>
                  {running && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 px-2.5 text-xs"
                      disabled={busy}
                      onClick={() => void act(() => api.queue.stop())}
                    >
                      <Square className="size-3" />
                      停止渲染
                    </Button>
                  )}
                  {session.status === "ready" && queuedCount > 0 && (
                    <Button
                      size="sm"
                      className="h-7 gap-1 px-2.5 text-xs"
                      disabled={busy}
                      onClick={() => void act(() => api.queue.start())}
                    >
                      <Play className="size-3 fill-current" />
                      继续渲染
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="destructive"
                    className="h-7 gap-1 px-2.5 text-xs"
                    disabled={busy || session.status === "stopping"}
                    onClick={() =>
                      void confirm({
                        title:
                          session.status === "creating"
                            ? "取消创建 Session"
                            : "结束 Colab Session",
                        description:
                          session.status === "creating"
                            ? "确定要取消正在创建的 Colab GPU 会话吗？"
                            : `确定要结束当前 Colab 会话「${session.name}」并释放 GPU 吗？正在渲染的任务将被中断并退回队列。`,
                        confirmLabel:
                          session.status === "creating" ? "确认取消" : "确认结束",
                      }).then((ok) => {
                        if (ok) void act(() => api.queue.stopSession());
                      })
                    }
                  >
                    <PowerOff className="size-3" />
                    {session.status === "creating" ? "取消创建" : "结束 Session"}
                  </Button>
                </>
              )}
              {autoStopToggle}
            </div>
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
            onClick={() => setTaskDrawerOpen((v) => !v)}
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

      {/* Floating right-hand task queue drawer */}
      <div
        className={cn(
          "pointer-events-none fixed bottom-16 right-3 top-[4.5rem] z-40 flex transition-opacity duration-200",
          taskDrawerOpen ? "opacity-100" : "opacity-0"
        )}
        aria-hidden={!taskDrawerOpen}
      >
        <aside
          className={cn(
            "flex h-full w-80 flex-col overflow-hidden rounded-xl border bg-card shadow-lg shadow-indigo-950/15 transition-transform duration-200 ease-out",
            taskDrawerOpen
              ? "pointer-events-auto translate-x-0"
              : "pointer-events-none translate-x-4"
          )}
          inert={!taskDrawerOpen}
        >
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3.5 text-sm font-semibold">
            <div className="flex items-center gap-2">
              <ListVideo className="size-4 text-primary" />
              <span>任务队列</span>
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-medium">
                {queueBadgeLabel}
              </Badge>
            </div>
            <button
              type="button"
              onClick={() => setTaskDrawerOpen(false)}
              title="关闭任务队列"
              aria-label="关闭任务队列"
              className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>

          {(running ||
            (session?.status === "ready" && queuedCount > 0) ||
            waitingTasks.length > 0 ||
            finishedCount > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/20 px-3 py-2">
              {running ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2 text-xs"
                  disabled={busy}
                  onClick={() => void act(() => api.queue.stop())}
                >
                  <Pause className="size-3" />
                  一键暂停
                </Button>
              ) : (
                session?.status === "ready" &&
                queuedCount > 0 && (
                  <Button
                    size="sm"
                    className="h-7 gap-1 px-2 text-xs"
                    disabled={busy}
                    onClick={() => void act(() => api.queue.start())}
                  >
                    <Play className="size-3 fill-current" />
                    继续渲染
                  </Button>
                )
              )}

              {waitingTasks.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                  disabled={busy}
                  title="移除全部排队中的任务"
                  onClick={() =>
                    void act(() =>
                      Promise.all(waitingTasks.map((t) => api.queue.cancelTask(t.id)))
                    )
                  }
                >
                  <Trash2 className="size-3" />
                  一键清除 ({waitingTasks.length})
                </Button>
              )}

              {finishedCount > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto h-7 px-2 text-[11px] text-muted-foreground"
                  disabled={busy}
                  onClick={() => void act(() => api.queue.clearFinished())}
                >
                  清已完成 ({finishedCount})
                </Button>
              )}
            </div>
          )}

          <ScrollArea className="min-h-0 flex-1">
            <div className="p-3">
              {tasks.length === 0 ? (
                <p className="py-8 text-center text-xs leading-relaxed text-muted-foreground">
                  队列为空。创建并预热 Session 后，在分镜节点上点「生成」或点「全部入队」即可开始渲染。
                </p>
              ) : (
                <QueueTaskList
                  tasks={tasks}
                  currentGenerationId={queue?.currentGenerationId ?? null}
                  busy={busy}
                  layout="vertical"
                  onCancel={(id) => void act(() => api.queue.cancelTask(id))}
                  onRetry={(id) => void act(() => api.queue.retryTask(id))}
                  onReorder={(ids) => act(() => api.queue.reorderTasks(ids))}
                />
              )}
            </div>
          </ScrollArea>
        </aside>
      </div>

      <div
        className={`grid transition-[grid-template-rows] duration-300 ease-out ${
          expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="min-h-0 overflow-hidden" inert={!expanded}>
          <div className="max-h-[min(22rem,45vh)] space-y-3 overflow-y-auto border-t bg-muted/20 px-4 py-3 text-xs">
          {session && (session.status === "ready" || session.status === "rendering") && (
            <ActiveSessionBanner session={session} />
          )}

          {session?.alloc && session.status === "creating" && (
            <div
              className={
                session.alloc.state === "allocated"
                  ? "flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-emerald-800 dark:text-emerald-300"
                  : "flex flex-wrap items-center gap-2 rounded border bg-card px-2.5 py-1.5"
              }
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={session.alloc.state === "allocated" ? "secondary" : "outline"}
                  className={
                    session.alloc.state === "allocated"
                      ? "h-5 bg-emerald-500/20 text-[10px] text-emerald-900 dark:text-emerald-200"
                      : "h-5 text-[10px]"
                  }
                >
                  {session.alloc.state === "allocated"
                    ? session.alloc.recovered
                      ? "已申请到卡（已复用）"
                      : "已申请到卡"
                    : "尚未申请到卡"}
                </Badge>
                {session.alloc.state === "allocated" ? (
                  <>
                    <span className="font-medium">
                      类型：{session.variant ?? "GPU"} · 显卡：
                      {session.gpu ?? session.alloc.gpu}
                      {session.shape ? ` · 规格：${session.shape}` : ""}
                    </span>
                    {session.endpoint && (
                      <span className="text-[11px] opacity-80">({session.endpoint})</span>
                    )}
                  </>
                ) : (
                  <>
                    <span>当前申请：{session.alloc.gpu}</span>
                    <span className="text-muted-foreground">
                      尝试 {session.alloc.attempt} 次 · 重试 {session.alloc.retries} 次
                    </span>
                  </>
                )}
              </div>
              {session.alloc.state === "allocated" && (
                <span className="text-[11px]">
                  正在{PHASE_LABEL[session.phase ?? "setup"] ?? "预热环境"}，就绪后自动开始渲染
                </span>
              )}
              {session.alloc.lastError && session.alloc.state !== "allocated" && (
                <span
                  className="max-w-md truncate text-amber-700 dark:text-amber-300"
                  title={session.alloc.lastError}
                >
                  上次原因：{session.alloc.lastError}
                </span>
              )}
            </div>
          )}

          {externalSessions.length > 0 && (
            <div className="space-y-1">
              <p className="font-medium text-amber-700 dark:text-amber-300">
                检测到其他活跃 Colab 会话（注意按时释放防止漏费）：
              </p>
              <ul className="space-y-1">
                {externalSessions.map((ext) => (
                  <li
                    key={`${ext.name}-${ext.endpoint}`}
                    className="flex items-center justify-between gap-2 rounded border border-amber-500/30 bg-card px-2 py-1"
                  >
                    <span className="truncate">
                      <span className="font-medium">{ext.name}</span> · {ext.gpu} ·{" "}
                      <span className="text-muted-foreground">{ext.endpoint}</span>
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[11px]"
                      disabled={busy || !ext.stoppable}
                      title={
                        ext.stoppable
                          ? `结束会话 ${ext.name}`
                          : "服务端孤儿会话无本地名称，请在 Colab 网页端释放"
                      }
                      onClick={() =>
                        void confirm({
                          title: "结束外部 Colab 会话",
                          description: `确定要停止外部 Colab 会话「${ext.name}」(${ext.gpu}) 吗？该会话上未保存的运行进度将丢失。`,
                          confirmLabel: "确认结束",
                        }).then((ok) => {
                          if (ok) {
                            void act(() =>
                              api.queue.stopExternalSession(ext.name)
                            );
                          }
                        })
                      }
                    >
                      {ext.stoppable ? "结束" : "无法按名停止"}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Terminal className="size-3.5" />
                Colab 执行日志
                <span className="font-normal text-muted-foreground">({logs.length})</span>
              </span>
              {currentTask && (
                <span className="text-[11px] text-blue-600 dark:text-blue-400">
                  正在渲染：{currentTask.shotName} ({currentTask.generationId})
                </span>
              )}
            </div>
            <div
              ref={logBoxRef}
              className="h-44 overflow-y-auto rounded border bg-zinc-950 p-2 font-mono text-[11px] leading-relaxed text-zinc-200"
            >
              {logs.length === 0 ? (
                <div className="text-zinc-500">暂无日志输出</div>
              ) : (
                logs.map((entry, idx) => (
                  <div key={`${entry.ts}-${idx}`} className="whitespace-pre-wrap break-all">
                    <span className="mr-2 select-none text-zinc-500">
                      {new Date(entry.ts).toLocaleTimeString("zh-CN", { hour12: false })}
                    </span>
                    <span>{entry.line}</span>
                  </div>
                ))
              )}
            </div>
          </div>
          </div>
        </div>
      </div>
      {confirmDialog}
    </section>
  );
}
