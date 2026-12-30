import { useEffect, useMemo, useRef, useState } from "react";
import {
  getActiveGenerations,
  type EnqueueFilter,
  type GenerationView,
  type Shot,
} from "@storyloom/shared";
import { ChevronDown, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ShortcutKbd } from "@/components/ui/kbd";
import { useHotkeys } from "@/hooks/useHotkeys";
import { cn } from "@/lib/utils";

interface BatchEnqueueButtonProps {
  shots: Shot[];
  generationsByShotId: Map<string, GenerationView[]>;
  disabled?: boolean;
  hotkey?: string;
  onEnqueue: (filter: EnqueueFilter) => void;
}

export function BatchEnqueueButton({
  shots,
  generationsByShotId,
  disabled = false,
  hotkey,
  onEnqueue,
}: BatchEnqueueButtonProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  useHotkeys(
    [{ key: "Escape", allowInInput: true, handler: () => setOpen(false) }],
    { scope: "dialog", enabled: open }
  );

  useHotkeys(
    [
      {
        key: hotkey ?? "",
        noModifiers: true,
        shift: false,
        enabled: Boolean(hotkey) && !disabled && shots.length > 0,
        preventDefault: true,
        handler: () => setOpen((v) => !v),
      },
    ],
    { scope: "canvas", enabled: Boolean(hotkey) }
  );

  const counts = useMemo(() => {
    let needsRerun = 0;
    let pending = 0;
    let notOk = 0;
    let unrendered = 0;
    let rendered = 0;

    for (const s of shots) {
      const status = s.reviewStatus ?? "unreviewed";
      if (status === "needs_rerun") needsRerun += 1;
      if (status === "pending") pending += 1;
      if (status !== "ok") notOk += 1;
      const activeDone = getActiveGenerations(generationsByShotId.get(s.id)).some(
        (g) => g.status === "done"
      );
      if (activeDone) rendered += 1;
      else unrendered += 1;
    }

    return {
      all: shots.length,
      needs_rerun: needsRerun,
      needs_rerun_and_pending: needsRerun + pending,
      unrendered,
      not_ok: notOk,
      rendered,
    };
  }, [shots, generationsByShotId]);

  // Smart default: if any shot needs rerun -> rerun needs_rerun; else if partially rendered -> unrendered; else all.
  const primary: { filter: EnqueueFilter; label: string; isRerun: boolean } =
    counts.needs_rerun > 0
      ? {
          filter: "needs_rerun",
          label: `重跑待改 (${counts.needs_rerun})`,
          isRerun: true,
        }
      : counts.rendered > 0 && counts.unrendered > 0
        ? {
            filter: "unrendered",
            label: `补跑未出片 (${counts.unrendered})`,
            isRerun: false,
          }
        : {
            filter: "all",
            label: "批量生成",
            isRerun: false,
          };

  const options: Array<{
    filter: EnqueueFilter;
    label: string;
    desc: string;
    count: number;
  }> = [
    {
      filter: "needs_rerun",
      label: "仅重跑「待重跑」",
      desc: "把标记不满意的镜头一键加入队列",
      count: counts.needs_rerun,
    },
    {
      filter: "needs_rerun_and_pending",
      label: "重跑「待重跑 + 待定」",
      desc: "包含待重跑和待定镜头",
      count: counts.needs_rerun_and_pending,
    },
    {
      filter: "unrendered",
      label: "补跑未出片镜头",
      desc: "仅尚未生成可用视频的镜头",
      count: counts.unrendered,
    },
    {
      filter: "not_ok",
      label: "重跑全部未 OK 镜头",
      desc: "跳过已标记 OK 的镜头",
      count: counts.not_ok,
    },
    {
      filter: "all",
      label: "全集全部生成",
      desc: "无论状态，本集全部镜头入队",
      count: counts.all,
    },
  ];

  const isDisabled = disabled || shots.length === 0;

  return (
    <div ref={rootRef} className="relative inline-flex items-center">
      <div className="inline-flex overflow-hidden rounded-lg">
        <Button
          size="sm"
          disabled={isDisabled}
          onClick={() => onEnqueue(primary.filter)}
          className={cn(
            "rounded-r-none pr-2",
            primary.isRerun &&
              "bg-rose-600 text-white hover:bg-rose-600/90"
          )}
          title={primary.label}
        >
          {primary.isRerun ? (
            <RotateCcw className="size-3.5" />
          ) : (
            <Play className="size-3.5 fill-current" />
          )}
          <span>{primary.label}</span>
          {hotkey && (
            <ShortcutKbd
              keys={hotkey}
              kbdClassName="border-white/25 bg-white/15 text-white"
            />
          )}
        </Button>
        <Button
          size="sm"
          disabled={isDisabled}
          aria-label="选择批量生成范围"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={cn(
            "rounded-l-none border-l border-white/20 px-1.5",
            primary.isRerun &&
              "bg-rose-600 text-white hover:bg-rose-600/90"
          )}
        >
          <ChevronDown className="size-3.5" />
        </Button>
      </div>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg"
        >
          <div className="px-2 py-1 text-[10px] font-medium text-muted-foreground">
            选择批量入队范围
          </div>
          {options.map((opt) => (
            <button
              key={opt.filter}
              type="button"
              role="menuitem"
              disabled={opt.count === 0}
              onClick={() => {
                setOpen(false);
                onEnqueue(opt.filter);
              }}
              className="flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-45"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium">{opt.label}</div>
                <div className="text-[10px] text-muted-foreground">
                  {opt.desc}
                </div>
              </div>
              <span className="mt-0.5 shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-foreground">
                {opt.count}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
