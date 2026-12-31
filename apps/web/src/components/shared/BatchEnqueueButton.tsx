import { Fragment, useEffect, useMemo, useRef, useState } from "react";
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
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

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

  const options = useMemo<
    Array<{
      filter: EnqueueFilter;
      shortcut: string;
      label: string;
      desc: string;
      count: number;
    }>
  >(
    () => [
      {
        filter: "needs_rerun",
        shortcut: "1",
        label: "待重跑",
        desc: "仅入队标记为待重跑的镜头",
        count: counts.needs_rerun,
      },
      {
        filter: "needs_rerun_and_pending",
        shortcut: "2",
        label: "待重跑 + 待定",
        desc: "入队待重跑和待定的镜头",
        count: counts.needs_rerun_and_pending,
      },
      {
        filter: "unrendered",
        shortcut: "3",
        label: "未出片",
        desc: "仅尚未生成可用视频的镜头",
        count: counts.unrendered,
      },
      {
        filter: "not_ok",
        shortcut: "4",
        label: "未 OK",
        desc: "跳过已标记 OK 的镜头",
        count: counts.not_ok,
      },
      {
        filter: "all",
        shortcut: "5",
        label: "全部镜头",
        desc: "无论状态，本集全部入队",
        count: counts.all,
      },
    ],
    [counts]
  );

  const primaryFilter = primary.filter;

  useEffect(() => {
    if (!open) return;
    const primaryIdx = options.findIndex(
      (opt) => opt.filter === primaryFilter && opt.count > 0
    );
    const firstEnabledIdx =
      primaryIdx >= 0
        ? primaryIdx
        : options.findIndex((opt) => opt.count > 0);
    if (firstEnabledIdx >= 0) {
      itemRefs.current[firstEnabledIdx]?.focus();
    } else {
      menuRef.current?.focus();
    }
  }, [open, options, primaryFilter]);

  useEffect(() => {
    if (!open) return;
    const enabledIndices = options
      .map((opt, idx) => (opt.count > 0 ? idx : -1))
      .filter((idx) => idx >= 0);

    const moveFocus = (delta: 1 | -1) => {
      if (enabledIndices.length === 0) return;
      const activeIdx = itemRefs.current.findIndex(
        (el) => el === document.activeElement
      );
      const pos = enabledIndices.indexOf(activeIdx);
      const nextPos =
        pos === -1
          ? delta === 1
            ? 0
            : enabledIndices.length - 1
          : (pos + delta + enabledIndices.length) % enabledIndices.length;
      itemRefs.current[enabledIndices[nextPos]]?.focus();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        moveFocus(1);
        return;
      }

      if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        moveFocus(-1);
        return;
      }

      if (e.key === "Home" && enabledIndices.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        itemRefs.current[enabledIndices[0]]?.focus();
        return;
      }

      if (e.key === "End" && enabledIndices.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        itemRefs.current[enabledIndices[enabledIndices.length - 1]]?.focus();
        return;
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        const matched = options.find((opt) => opt.shortcut === e.key);
        if (matched) {
          e.preventDefault();
          e.stopPropagation();
          if (matched.count > 0) {
            setOpen(false);
            onEnqueue(matched.filter);
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, options, onEnqueue]);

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
          ref={triggerRef}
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
          ref={menuRef}
          role="menu"
          tabIndex={-1}
          className="absolute right-0 top-full z-50 mt-1.5 w-56 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none"
        >
          <div className="px-2 py-1 text-[10px] font-medium text-muted-foreground">
            入队范围
          </div>
          {options.map((opt, idx) => (
            <Fragment key={opt.filter}>
              {opt.filter === "all" && (
                <div
                  role="separator"
                  className="my-1 border-t border-border/60"
                />
              )}
              <button
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                title={opt.desc}
                disabled={opt.count === 0}
                onClick={() => {
                  setOpen(false);
                  onEnqueue(opt.filter);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted focus:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span className="truncate text-xs font-medium">
                  {opt.label}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-foreground">
                    {opt.count}
                  </span>
                  <ShortcutKbd keys={opt.shortcut} />
                </div>
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
