import type { QueueSnapshot } from "@storyloom/shared";
import {
  ExternalLink,
  Loader2,
  Play,
  Power,
  PowerOff,
  Radar,
  Square,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { COLAB_WEB_URL, GPU_OPTIONS } from "./queueHelpers";

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
}

interface QueueSessionControlsProps {
  session: QueueSnapshot["session"] | null;
  watch: QueueSnapshot["watch"] | null;
  checkingSession: boolean;
  running: boolean;
  queuedCount: number;
  autoStopWhenDone: boolean;
  gpu: string;
  budget: string;
  idleMin: string;
  busy: boolean;
  onGpuChange: (gpu: string) => void;
  onBudgetChange: (budget: string) => void;
  onIdleMinChange: (idleMin: string) => void;
  onCreateSession: () => void;
  onStartWatch: () => void;
  onStopWatch: () => void;
  onStopRender: () => void;
  onResumeRender: () => void;
  onStopSession: () => void;
  onAutoStopChange: (enabled: boolean) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

export function QueueSessionControls({
  session,
  watch,
  checkingSession,
  running,
  queuedCount,
  autoStopWhenDone,
  gpu,
  budget,
  idleMin,
  busy,
  onGpuChange,
  onBudgetChange,
  onIdleMinChange,
  onCreateSession,
  onStartWatch,
  onStopWatch,
  onStopRender,
  onResumeRender,
  onStopSession,
  onAutoStopChange,
  confirm,
}: QueueSessionControlsProps) {
  const gpuLabel = GPU_OPTIONS.find((opt) => opt.value === gpu)?.label ?? gpu;
  const watching = Boolean(watch?.active);

  return (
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
                if (value) onGpuChange(value);
              }}
              disabled={busy || watching}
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
                  <SelectItem
                    key={opt.value}
                    value={opt.value}
                    className="text-xs"
                  >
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
                disabled={busy || watching}
                onChange={(e) => onBudgetChange(e.target.value)}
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
                disabled={busy || watching}
                onChange={(e) => onIdleMinChange(e.target.value)}
                className="h-7 w-14 px-1.5 text-xs"
              />
              <span>分</span>
            </label>
            <Button
              size="sm"
              className="h-7 gap-1 px-2.5 text-xs"
              disabled={busy || watching}
              onClick={onCreateSession}
            >
              <Power className="size-3" />
              创建 Session
            </Button>
            {watching ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1 border-amber-500/50 bg-amber-500/10 px-2.5 text-xs text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                disabled={busy}
                title="点击停止后台领卡监听"
                onClick={onStopWatch}
              >
                <Radar className="size-3 animate-pulse" />
                停止监听
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                className="h-7 gap-1 px-2.5 text-xs"
                disabled={busy}
                title="开启后端定时监听（每 30 秒查一次）：领到 L4 及以上自动接管预热，低于 L4 的 GPU（如 T4）自动结束"
                onClick={onStartWatch}
              >
                <Radar className="size-3" />
                监听领卡
              </Button>
            )}
            <a
              href={COLAB_WEB_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="打开 Google Colab 网页手动申请 L4 / A100"
              className="inline-flex h-7 items-center gap-1 rounded-md border bg-background px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ExternalLink className="size-3" />
              <span>打开 Colab</span>
            </a>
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
              onClick={onStopRender}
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
              onClick={onResumeRender}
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
                if (ok) onStopSession();
              })
            }
          >
            <PowerOff className="size-3" />
            {session.status === "creating" ? "取消创建" : "结束 Session"}
          </Button>
        </>
      )}

      <label
        className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground"
        title="勾选后，当前所有排队和渲染任务完成时立即释放 Colab Session（偏好会记住，刷新后仍保持）"
      >
        <input
          type="checkbox"
          className="size-3.5 cursor-pointer accent-primary"
          checked={autoStopWhenDone}
          disabled={busy}
          onChange={(e) => onAutoStopChange(e.target.checked)}
        />
        <span
          className={
            autoStopWhenDone ? "font-medium text-foreground" : undefined
          }
        >
          完成后自动结束
        </span>
      </label>
    </div>
  );
}
