import { useCallback, useState } from "react";
import type { ActiveSessionStatus, QueueTaskView } from "@storyloom/shared";
import {
  LayoutGrid,
  List,
  ListVideo,
  Pause,
  Play,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useFloatingPanel } from "@/hooks/useFloatingPanel";
import type { ResizeDir } from "@/lib/floatingRect";
import { cn } from "@/lib/utils";
import { QueueTaskList, type QueueViewMode } from "./QueueTaskList";

const QUEUE_DRAWER_RECT_KEY = "storyloom:queueDrawerRect";
const QUEUE_VIEW_MODE_KEY = "storyloom:queueViewMode";

const RESIZE_HANDLES: { dir: ResizeDir; className: string }[] = [
  { dir: "n", className: "inset-x-2 top-0 h-1.5 cursor-ns-resize" },
  { dir: "s", className: "inset-x-2 bottom-0 h-1.5 cursor-ns-resize" },
  { dir: "w", className: "inset-y-2 left-0 w-1.5 cursor-ew-resize" },
  { dir: "e", className: "inset-y-2 right-0 w-1.5 cursor-ew-resize" },
  { dir: "nw", className: "left-0 top-0 size-2.5 cursor-nwse-resize" },
  { dir: "ne", className: "right-0 top-0 size-2.5 cursor-nesw-resize" },
  { dir: "sw", className: "bottom-0 left-0 size-2.5 cursor-nesw-resize" },
  { dir: "se", className: "bottom-0 right-0 size-2.5 cursor-nwse-resize" },
];

function readViewMode(): QueueViewMode {
  try {
    return localStorage.getItem(QUEUE_VIEW_MODE_KEY) === "grid"
      ? "grid"
      : "list";
  } catch {
    return "list";
  }
}

interface QueueDrawerProps {
  open: boolean;
  onClose: () => void;
  tasks: QueueTaskView[];
  waitingTasks: QueueTaskView[];
  queuedCount: number;
  finishedCount: number;
  currentGenerationId: string | null;
  queueBadgeLabel: string;
  running: boolean;
  sessionStatus: ActiveSessionStatus | null;
  busy: boolean;
  onPause: () => void;
  onResume: () => void;
  onClearWaiting: () => void;
  onClearFinished: () => void;
  onCancelTask: (taskId: string) => void;
  onRetryTask: (taskId: string) => void;
  onReorderTasks: (taskIds: string[]) => Promise<unknown>;
}

export function QueueDrawer({
  open,
  onClose,
  tasks,
  waitingTasks,
  queuedCount,
  finishedCount,
  currentGenerationId,
  queueBadgeLabel,
  running,
  sessionStatus,
  busy,
  onPause,
  onResume,
  onClearWaiting,
  onClearFinished,
  onCancelTask,
  onRetryTask,
  onReorderTasks,
}: QueueDrawerProps) {
  const [viewMode, setViewModeState] = useState<QueueViewMode>(readViewMode);
  const { rect, interacting, onDragPointerDown, getResizePointerDown, reset } =
    useFloatingPanel({
      storageKey: QUEUE_DRAWER_RECT_KEY,
      defaultWidth: 320,
      topOffset: 72,
      bottomOffset: 64,
      minWidth: 280,
      minHeight: 240,
      margin: 12,
    });

  const setViewMode = useCallback((mode: QueueViewMode) => {
    setViewModeState(mode);
    try {
      localStorage.setItem(QUEUE_VIEW_MODE_KEY, mode);
    } catch {
      /* ignore quota / private mode */
    }
  }, []);

  const showToolbar =
    running ||
    (sessionStatus === "ready" && queuedCount > 0) ||
    waitingTasks.length > 0 ||
    finishedCount > 0;

  return (
    <aside
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
      }}
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden rounded-xl border bg-card shadow-lg shadow-indigo-950/15 transition-opacity duration-200",
        open
          ? "pointer-events-auto opacity-100"
          : "pointer-events-none opacity-0",
        interacting && "select-none"
      )}
      aria-hidden={!open}
      inert={!open}
    >
      {RESIZE_HANDLES.map(({ dir, className }) => (
        <div
          key={dir}
          role="presentation"
          onPointerDown={getResizePointerDown(dir)}
          className={cn("absolute z-20", className)}
        />
      ))}

      <div
        onPointerDown={onDragPointerDown}
        onDoubleClick={(e) => {
          const el = e.target as HTMLElement | null;
          if (el?.closest("button, [data-no-drag]")) return;
          reset();
        }}
        title="拖动移动窗口，双击恢复默认位置与尺寸"
        className="flex h-11 shrink-0 cursor-move select-none items-center justify-between gap-2 border-b px-3 text-sm font-semibold"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <ListVideo className="size-4 shrink-0 text-primary" />
          <span className="shrink-0">任务队列</span>
          <Badge
            variant="secondary"
            className="h-5 shrink-0 px-1.5 text-[10px] font-medium"
          >
            {queueBadgeLabel}
          </Badge>
        </div>

        <div className="flex shrink-0 items-center gap-1.5" data-no-drag>
          <div
            role="group"
            aria-label="切换任务队列视图"
            className="inline-flex items-center rounded-md border bg-muted/40 p-0.5"
          >
            <button
              type="button"
              title="列表视图"
              aria-label="列表视图"
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
              className={cn(
                "grid size-5 place-items-center rounded-[4px] transition-colors",
                viewMode === "list"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <List className="size-3.5" />
            </button>
            <button
              type="button"
              title="网格视图"
              aria-label="网格视图"
              aria-pressed={viewMode === "grid"}
              onClick={() => setViewMode("grid")}
              className={cn(
                "grid size-5 place-items-center rounded-[4px] transition-colors",
                viewMode === "grid"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <LayoutGrid className="size-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="关闭任务队列"
            aria-label="关闭任务队列"
            className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {showToolbar && (
        <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/20 px-3 py-1.5">
          {running ? (
            <Button
              size="sm"
              variant="outline"
              className="h-6 gap-1 px-2 text-xs"
              disabled={busy}
              onClick={onPause}
            >
              <Pause className="size-3" />
              一键暂停
            </Button>
          ) : (
            sessionStatus === "ready" &&
            queuedCount > 0 && (
              <Button
                size="sm"
                className="h-6 gap-1 px-2 text-xs"
                disabled={busy}
                onClick={onResume}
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
              className="h-6 gap-1 px-2 text-xs text-destructive hover:text-destructive"
              disabled={busy}
              title="移除全部排队中的任务"
              onClick={onClearWaiting}
            >
              <Trash2 className="size-3" />
              一键清除 ({waitingTasks.length})
            </Button>
          )}

          {finishedCount > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto h-6 px-2 text-[11px] text-muted-foreground"
              disabled={busy}
              onClick={onClearFinished}
            >
              清已完成 ({finishedCount})
            </Button>
          )}
        </div>
      )}

      <ScrollArea className="min-h-0 flex-1">
        <div className="p-2.5">
          {tasks.length === 0 ? (
            <p className="py-8 text-center text-xs leading-relaxed text-muted-foreground">
              队列为空。创建并预热 Session 后，在分镜节点上点「生成」或点「全部入队」即可开始渲染。
            </p>
          ) : (
            <QueueTaskList
              tasks={tasks}
              currentGenerationId={currentGenerationId}
              busy={busy}
              layout={viewMode}
              onCancel={onCancelTask}
              onRetry={onRetryTask}
              onReorder={onReorderTasks}
            />
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
