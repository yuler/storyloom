import { useState } from "react";
import type { QueueTaskView } from "@storyloom/shared";
import { ArrowUpToLine, GripVertical, RotateCw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useFlipList } from "@/hooks/useFlipList";
import { moveId, promoteId } from "@/lib/reorder";
import { cn } from "@/lib/utils";

const STATUS_LABEL: Record<string, string> = {
  queued: "排队中",
  running: "运行中",
  done: "完成",
  failed: "失败",
  skipped: "跳过",
};

export type QueueViewMode = "list" | "grid";

interface QueueTaskListProps {
  tasks: QueueTaskView[];
  currentGenerationId: string | null;
  busy?: boolean;
  layout?: QueueViewMode;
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
 * Compact task list or adaptive multi-column grid. Tasks that have not started
 * rendering can be dragged to reorder or promoted directly to the next slot.
 */
export function QueueTaskList({
  tasks,
  currentGenerationId,
  busy,
  layout = "list",
  onCancel,
  onRetry,
  onReorder,
}: QueueTaskListProps) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const [optimistic, setOptimistic] = useState<string[] | null>(null);

  const isList = layout === "list";
  const isCurrent = (t: QueueTaskView) => t.generationId === currentGenerationId;
  const isDraggable = (t: QueueTaskView) => t.status === "queued";

  // Draggable tasks swap places among their own slots; the rest keep theirs.
  const slotIds = tasks.filter(isDraggable).map((t) => t.id);
  const slotIdSet = new Set(slotIds);
  const orderedIds =
    optimistic &&
    optimistic.length === slotIds.length &&
    optimistic.every((id) => slotIdSet.has(id))
      ? optimistic
      : slotIds;
  const firstWaitingId = orderedIds[0] ?? null;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  let next = 0;
  const display = tasks.map((t) =>
    isDraggable(t) ? (byId.get(orderedIds[next++]) ?? t) : t
  );
  const { listRef, getItemRef } = useFlipList(
    display.map((t) => t.id),
    layout
  );

  const applyReorder = (reordered: string[]) => {
    if (reordered === orderedIds) return;
    setOptimistic(reordered);
    void onReorder(reordered).finally(() => setOptimistic(null));
  };

  const endDrag = () => {
    setDragId(null);
    setDrop(null);
  };

  const commitDrop = () => {
    if (dragId && drop) {
      applyReorder(moveId(orderedIds, dragId, drop.id, drop.after));
    }
    endDrag();
  };

  const handlePromote = (taskId: string) => {
    applyReorder(promoteId(orderedIds, taskId));
  };

  return (
    <ul
      ref={listRef}
      className={cn(
        "relative",
        isList
          ? "flex flex-col gap-1"
          : "grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-1.5"
      )}
    >
      {display.map((t) => {
        const current = isCurrent(t);
        const draggable = isDraggable(t);
        const isFirstWaiting = draggable && t.id === firstWaitingId;
        const statusText = current
          ? "生成中"
          : (STATUS_LABEL[t.status] ?? t.status);
        const taskNote = (t.generationNote || t.shotReviewNote || "").trim();
        const fullTitle = [
          `${t.projectName} / ${t.episodeName} / ${t.shotName}`,
          taskNote ? `备注：${taskNote}` : "",
        ]
          .filter(Boolean)
          .join("\n");

        const badge = (
          <Badge
            variant={t.status === "failed" ? "destructive" : "secondary"}
            className={cn(
              "h-4 shrink-0 px-1 text-[10px]",
              current && "bg-blue-500/20 text-blue-700 dark:text-blue-300",
              t.status === "done" &&
                "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
            )}
            title={t.error ?? undefined}
          >
            {statusText}
          </Badge>
        );

        const actions = (
          <div className="flex shrink-0 items-center gap-0.5">
            {draggable && (
              <button
                type="button"
                title={
                  isFirstWaiting
                    ? "已是下一个优先执行"
                    : "优先执行（插到正在执行之后）"
                }
                aria-label="优先执行"
                disabled={busy || isFirstWaiting}
                className="grid size-5 place-items-center rounded text-muted-foreground/75 transition-colors hover:bg-muted hover:text-primary disabled:pointer-events-none disabled:opacity-25"
                onClick={() => handlePromote(t.id)}
              >
                <ArrowUpToLine className="size-3" />
              </button>
            )}
            {(t.status === "failed" || t.status === "skipped") && (
              <button
                type="button"
                title="重试该镜头"
                aria-label="重试该镜头"
                disabled={busy}
                className="grid size-5 place-items-center rounded text-muted-foreground/75 transition-colors hover:bg-muted hover:text-primary disabled:opacity-50"
                onClick={() => onRetry(t.id)}
              >
                <RotateCw className="size-3" />
              </button>
            )}
            {draggable && (
              <button
                type="button"
                title="移出队列"
                aria-label="移出队列"
                disabled={busy}
                className="grid size-5 place-items-center rounded text-muted-foreground/75 transition-colors hover:bg-muted hover:text-destructive disabled:opacity-50"
                onClick={() => onCancel(t.id)}
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        );

        return (
          <li
            key={t.id}
            ref={getItemRef(t.id)}
            draggable={draggable}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              setDragId(t.id);
            }}
            onDragOver={(e) => {
              if (!dragId || !draggable || dragId === t.id) return;
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              const after = isList
                ? e.clientY > rect.top + rect.height / 2
                : e.clientX > rect.left + rect.width / 2;
              if (drop?.id !== t.id || drop.after !== after) {
                setDrop({ id: t.id, after });
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              commitDrop();
            }}
            onDragEnd={endDrag}
            className={cn(
              "relative rounded-md border bg-card text-xs",
              isList
                ? "flex w-full items-center gap-1 px-1.5 py-1"
                : "flex flex-col justify-between gap-1.5 p-2",
              draggable && "cursor-grab active:cursor-grabbing",
              current && "border-blue-500/60 bg-blue-500/10",
              t.status === "done" && "border-emerald-500/30 bg-emerald-500/5",
              dragId === t.id && "opacity-40",
              drop?.id === t.id &&
                (isList
                  ? drop.after
                    ? "shadow-[0_2px_0_0_var(--color-primary)]"
                    : "shadow-[0_-2px_0_0_var(--color-primary)]"
                  : drop.after
                    ? "shadow-[2px_0_0_0_var(--color-primary)]"
                    : "shadow-[-2px_0_0_0_var(--color-primary)]")
            )}
          >
            {isList ? (
              <>
                {draggable && (
                  <GripVertical className="size-3 shrink-0 text-muted-foreground/50" />
                )}
                {current && (
                  <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-blue-500" />
                )}
                <div className="min-w-0 flex-1" title={fullTitle}>
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate font-medium leading-tight">
                      {t.shotName}
                    </span>
                    <span className="truncate text-[10px] text-muted-foreground/80">
                      {t.episodeName}
                    </span>
                  </div>
                  {taskNote && (
                    <p className="truncate text-[10px] text-amber-700/90 dark:text-amber-300/90">
                      备注：{taskNote}
                    </p>
                  )}
                </div>
                {badge}
                {actions}
              </>
            ) : (
              <>
                <div className="flex items-center gap-1" title={fullTitle}>
                  {draggable && (
                    <GripVertical className="size-3 shrink-0 text-muted-foreground/50" />
                  )}
                  {current && (
                    <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-blue-500" />
                  )}
                  <span className="min-w-0 flex-1 truncate font-medium leading-tight">
                    {t.shotName}
                  </span>
                  {badge}
                </div>
                {taskNote && (
                  <p
                    className="line-clamp-1 text-[10px] text-amber-700/90 dark:text-amber-300/90"
                    title={taskNote}
                  >
                    备注：{taskNote}
                  </p>
                )}
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground"
                    title={fullTitle}
                  >
                    {t.projectName} · {t.episodeName}
                  </span>
                  {actions}
                </div>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
