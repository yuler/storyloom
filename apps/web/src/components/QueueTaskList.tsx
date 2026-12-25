import { useState } from "react";
import type { QueueTaskView } from "@storyloom/shared";
import { GripVertical, RotateCw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { moveId } from "@/lib/reorder";
import { cn } from "@/lib/utils";

const STATUS_LABEL: Record<string, string> = {
  queued: "排队中",
  running: "运行中",
  done: "完成",
  failed: "失败",
  skipped: "跳过",
};

interface QueueTaskListProps {
  tasks: QueueTaskView[];
  currentGenerationId: string | null;
  busy?: boolean;
  layout?: "horizontal" | "vertical";
  onCancel: (taskId: string) => void;
  onRetry: (taskId: string) => void;
  /** Full desired order of the draggable (not yet rendering) tasks. */
  onReorder: (taskIds: string[]) => Promise<unknown>;
}

interface DropTarget {
  id: string;
  after: boolean;
}

/**
 * Task list (horizontal wrapped chips or vertical list). Tasks that have not
 * started rendering can be dragged to jump the queue.
 */
export function QueueTaskList({
  tasks,
  currentGenerationId,
  busy,
  layout = "vertical",
  onCancel,
  onRetry,
  onReorder,
}: QueueTaskListProps) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const [optimistic, setOptimistic] = useState<string[] | null>(null);

  const vertical = layout === "vertical";
  const isCurrent = (t: QueueTaskView) => t.generationId === currentGenerationId;
  const isDraggable = (t: QueueTaskView) =>
    t.status === "queued" || (t.status === "running" && !isCurrent(t));

  // Draggable tasks swap places among their own slots; the rest keep theirs.
  const slotIds = tasks.filter(isDraggable).map((t) => t.id);
  const orderedIds =
    optimistic && optimistic.length === slotIds.length ? optimistic : slotIds;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  let next = 0;
  const display = tasks.map((t) => (isDraggable(t) ? byId.get(orderedIds[next++])! : t));

  const endDrag = () => {
    setDragId(null);
    setDrop(null);
  };

  const commitDrop = () => {
    if (dragId && drop) {
      const reordered = moveId(orderedIds, dragId, drop.id, drop.after);
      if (reordered !== orderedIds) {
        setOptimistic(reordered);
        void onReorder(reordered).finally(() => setOptimistic(null));
      }
    }
    endDrag();
  };

  return (
    <ul className={cn("flex gap-1.5", vertical ? "flex-col" : "flex-wrap")}>
      {display.map((t) => {
        const current = isCurrent(t);
        const draggable = isDraggable(t);
        const statusText = current
          ? "生成中"
          : t.status === "running" && currentGenerationId
            ? "等待中"
            : (STATUS_LABEL[t.status] ?? t.status);
        return (
          <li
            key={t.id}
            draggable={draggable}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              setDragId(t.id);
            }}
            onDragOver={(e) => {
              if (!dragId || !draggable || dragId === t.id) return;
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              const after = vertical
                ? e.clientY > rect.top + rect.height / 2
                : e.clientX > rect.left + rect.width / 2;
              if (drop?.id !== t.id || drop.after !== after) setDrop({ id: t.id, after });
            }}
            onDrop={(e) => {
              e.preventDefault();
              commitDrop();
            }}
            onDragEnd={endDrag}
            className={cn(
              "relative flex items-center gap-1.5 rounded-md border bg-card px-2 py-1.5 text-xs",
              vertical ? "w-full" : "w-60 shrink-0",
              draggable && "cursor-grab active:cursor-grabbing",
              current && "border-blue-500/60 bg-blue-500/10",
              t.status === "done" && "border-emerald-500/30 bg-emerald-500/5",
              dragId === t.id && "opacity-40",
              drop?.id === t.id &&
                (vertical
                  ? drop.after
                    ? "shadow-[0_2px_0_0_var(--color-primary)]"
                    : "shadow-[0_-2px_0_0_var(--color-primary)]"
                  : drop.after
                    ? "shadow-[2px_0_0_0_var(--color-primary)]"
                    : "shadow-[-2px_0_0_0_var(--color-primary)]")
            )}
          >
            {draggable && (
              <GripVertical className="size-3 shrink-0 text-muted-foreground/60" />
            )}
            {current && (
              <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-blue-500" />
            )}
            <span
              className="min-w-0 flex-1 leading-tight"
              title={`${t.projectName} / ${t.episodeName} / ${t.shotName}`}
            >
              <span className="block truncate">{t.shotName}</span>
              <span className="block truncate text-[10px] text-muted-foreground">
                {t.projectName} · {t.episodeName}
              </span>
            </span>
            <Badge
              variant={t.status === "failed" ? "destructive" : "secondary"}
              className={cn(
                "h-4 shrink-0 px-1.5 text-[10px]",
                current && "bg-blue-500/20 text-blue-700 dark:text-blue-300",
                t.status === "done" &&
                  "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
              )}
              title={t.error ?? undefined}
            >
              {statusText}
            </Badge>
            {(t.status === "failed" || t.status === "skipped") && (
              <button
                type="button"
                title="重试该镜头"
                disabled={busy}
                className="shrink-0 text-muted-foreground hover:text-primary disabled:opacity-50"
                onClick={() => onRetry(t.id)}
              >
                <RotateCw className="size-3" />
              </button>
            )}
            {draggable && (
              <button
                type="button"
                title="移出队列"
                className="shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => onCancel(t.id)}
              >
                <X className="size-3" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
