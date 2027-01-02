import type { QueueSnapshot } from "@storyloom/shared";

export const PHASE_LABEL: Record<string, string> = {
  allocate: "分配 GPU",
  upload: "上传素材",
  setup: "预热环境",
  render: "渲染中",
  stop: "释放会话",
};

export const GPU_OPTIONS = [
  { value: "L4", label: "仅 L4" },
  { value: "L4,A100", label: "L4 ⇄ A100 轮询" },
  { value: "A100,L4", label: "A100 ⇄ L4 轮询" },
  { value: "A100", label: "仅 A100" },
];

export const COLAB_WEB_URL = "https://colab.research.google.com";

export const QUEUE_EXPANDED_KEY = "storyloom:queueExpanded";
export const BUDGET_STEP_CU = 5;
export const DEFAULT_IDLE_MIN = 10;
export const EXTEND_STEPS_MIN = [10, 30] as const;

export function formatCountdown(
  deadlineIso: string | null,
  nowMs: number
): string | null {
  if (!deadlineIso) return null;
  const remainingSec = Math.max(
    0,
    Math.floor((Date.parse(deadlineIso) - nowMs) / 1000)
  );
  const min = Math.floor(remainingSec / 60);
  const sec = remainingSec % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

export function getSessionSummary(params: {
  session: QueueSnapshot["session"] | null;
  watch?: QueueSnapshot["watch"] | null;
  checkingSession: boolean;
  run: QueueSnapshot["run"] | undefined;
  currentTask: QueueSnapshot["tasks"][number] | null;
  latestLog: QueueSnapshot["logs"][number] | null;
}): string {
  const { session, watch, checkingSession, run, currentTask, latestLog } = params;
  if (!session) {
    if (watch?.active) {
      const base = `监听 Colab 领卡中（每 ${watch.intervalSec}s · 已查 ${watch.checks} 次 · 最低 L4，低于 L4 自动结束）`;
      if (watch.terminatedCount > 0 && watch.lastTerminated) {
        return `${base} · 已自动结束 ${watch.terminatedCount} 张低档卡（最近 ${watch.lastTerminated.gpu}）`;
      }
      return base;
    }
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
    if (
      !currentTask &&
      (session.phase === "upload" || session.phase === "setup")
    ) {
      return `复用会话校验中 · ${PHASE_LABEL[session.phase]}...`;
    }
    const target = currentTask ? `「${currentTask.shotName}」` : "";
    const tail = latestLog ? ` · ${latestLog.line}` : "";
    return `渲染中${target} · 已用 ${session.cuUsed} CU${tail}`;
  }
  return session.adopted
    ? `已检测到活跃会话 · 无需新建，可直接生成 · 已用 ${session.cuUsed} CU`
    : `已就绪 · 无需新建，可直接生成 · 已用 ${session.cuUsed} CU`;
}

export function getStatusDotClass(
  session: QueueSnapshot["session"] | null,
  checkingSession: boolean,
  watching = false
): string {
  if (!session) {
    return checkingSession || watching
      ? "bg-amber-500 animate-pulse"
      : "bg-muted-foreground/50";
  }
  if (session.status === "ready") return "bg-emerald-500";
  if (session.status === "rendering") return "bg-blue-500 animate-pulse";
  return "bg-amber-500 animate-pulse";
}

/** Colorful Google Colab interlocking CO loops icon. */
export function ColabIcon({ className }: { className?: string }) {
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
