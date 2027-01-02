import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Clapperboard, Link2, Lock, Play, StickyNote, Subtitles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ShotFlowNode } from "@/types/canvas";
import {
  matchesCanvasReviewFilter,
  useCanvasActions,
  useCanvasReviewFilter,
  useCanvasShot,
  useCanvasVideoDefaults,
  useIsNodeSelected,
} from "../CanvasContext";

const MODE_STYLE: Record<string, string> = {
  t2v: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  i2v: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  ref2va: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
};

export const ShotNode = memo(function ShotNode({
  id,
  data,
  selected: flowSelected,
}: NodeProps<ShotFlowNode>) {
  const shot = useCanvasShot(data.shotId);
  const videoDefaults = useCanvasVideoDefaults();
  const reviewFilter = useCanvasReviewFilter();
  const isNodeSelected = useIsNodeSelected(id);
  const dimmed =
    reviewFilter !== "all" &&
    !matchesCanvasReviewFilter(shot?.reviewStatus, reviewFilter);
  const { enqueueShots, updateShotPrompt, updateShotSubtitle } = useCanvasActions();
  const selected = flowSelected || isNodeSelected;
  const [draft, setDraft] = useState(shot?.prompt ?? "");
  const [subtitleDraft, setSubtitleDraft] = useState(shot?.subtitle ?? "");
  const [isTextareaFocused, setIsTextareaFocused] = useState(false);
  const [isSubtitleFocused, setIsSubtitleFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const subtitleTextareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingAutoFocusRef = useRef<"prompt" | "subtitle" | null>(null);
  const lastCommittedRef = useRef(shot?.prompt ?? "");
  const lastCommittedSubtitleRef = useRef(shot?.subtitle ?? "");
  const debounceRef = useRef<number | null>(null);
  const subtitleDebounceRef = useRef<number | null>(null);

  const isEditing =
    Boolean(shot) && (selected || isTextareaFocused || isSubtitleFocused);
  const showSubtitle = Boolean(
    shot?.subtitle?.trim() || subtitleDraft.trim() || isSubtitleFocused
  );

  // Sync external prompt changes (e.g. from the inspector) when not actively typing.
  useEffect(() => {
    const next = shot?.prompt ?? "";
    lastCommittedRef.current = next;
    if (!isTextareaFocused) {
      setDraft(next);
    }
  }, [shot?.prompt, isTextareaFocused]);

  useEffect(() => {
    const next = shot?.subtitle ?? "";
    lastCommittedSubtitleRef.current = next;
    if (!isSubtitleFocused) {
      setSubtitleDraft(next);
    }
  }, [shot?.subtitle, isSubtitleFocused]);

  const commitDraft = useCallback(
    (value: string) => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      if (!shot || value === lastCommittedRef.current) return;
      lastCommittedRef.current = value;
      updateShotPrompt(data.shotId, value);
    },
    [shot, data.shotId, updateShotPrompt]
  );

  const commitSubtitle = useCallback(
    (value: string) => {
      if (subtitleDebounceRef.current !== null) {
        window.clearTimeout(subtitleDebounceRef.current);
        subtitleDebounceRef.current = null;
      }
      if (!shot || value === lastCommittedSubtitleRef.current) return;
      lastCommittedSubtitleRef.current = value;
      updateShotSubtitle(data.shotId, value);
    },
    [shot, data.shotId, updateShotSubtitle]
  );

  // Flush any pending edit when leaving edit mode or unmounting.
  useEffect(() => {
    if (!isEditing) {
      commitDraft(draft);
      commitSubtitle(subtitleDraft);
    }
  }, [isEditing, draft, subtitleDraft, commitDraft, commitSubtitle]);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const subtitleDraftRef = useRef(subtitleDraft);
  subtitleDraftRef.current = subtitleDraft;
  const commitDraftRef = useRef(commitDraft);
  commitDraftRef.current = commitDraft;
  const commitSubtitleRef = useRef(commitSubtitle);
  commitSubtitleRef.current = commitSubtitle;

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
        commitDraftRef.current(draftRef.current);
      }
      if (subtitleDebounceRef.current !== null) {
        window.clearTimeout(subtitleDebounceRef.current);
        subtitleDebounceRef.current = null;
        commitSubtitleRef.current(subtitleDraftRef.current);
      }
    };
  }, []);

  // Focus textarea if user clicked directly on the prompt or subtitle text to start editing.
  useEffect(() => {
    if (!isEditing || !pendingAutoFocusRef.current) return;
    const target =
      pendingAutoFocusRef.current === "subtitle"
        ? subtitleTextareaRef.current
        : textareaRef.current;
    pendingAutoFocusRef.current = null;
    if (target) {
      target.focus();
      const len = target.value.length;
      target.setSelectionRange(len, len);
    }
  }, [isEditing]);

  // Planned duration = frames / fps (shot length falls back to episode default).
  const frames = shot ? (shot.length ?? videoDefaults.length) : 0;
  const durationLabel =
    frames > 0 && videoDefaults.fps > 0
      ? `${String(Math.round(frames / videoDefaults.fps)).padStart(2, "0")}s`
      : undefined;

  return (
    <div
      className={`w-64 overflow-hidden rounded-xl border bg-card shadow-sm transition-all ${
        dimmed ? "opacity-30" : ""
      } ${
        selected
          ? "border-primary ring-2 ring-primary/40"
          : shot?.reviewStatus === "needs_rerun"
            ? "border-rose-500/60"
            : shot?.continueFromPrev
              ? "border-emerald-500/60"
              : "border-border"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!size-3 !border-2 !border-card !bg-violet-500"
      />

      <div className="flex items-center justify-between gap-2 border-b bg-violet-500/10 px-2.5 py-1.5">
        <span className="flex min-w-0 items-center gap-1 text-[11px] font-medium text-violet-700 dark:text-violet-300">
          <Clapperboard className="size-3 shrink-0" />
          <span className="truncate">{shot?.name ?? "分镜"}</span>
        </span>
        {shot && (
          <Badge
            variant="secondary"
            className={`h-4 gap-0.5 px-1.5 font-mono text-[10px] ${MODE_STYLE[shot.mode] ?? ""}`}
          >
            {shot.modeManual && <Lock className="size-2.5" />}
            {shot.mode}
          </Badge>
        )}
      </div>

      {shot?.continueFromPrev && (
        <div
          className="flex items-center gap-1.5 border-b border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
          title="接力长镜：首帧承接上一镜尾帧，合成时强制 0s 硬切并去重 1 帧"
        >
          <Link2 className="size-3 shrink-0" />
          <span>承接上镜 · 接力长镜</span>
        </div>
      )}

      {shot?.reviewNote?.trim() && (
        <div
          className={`flex items-center gap-1.5 border-b px-2.5 py-1 text-[10px] ${
            shot.reviewStatus === "ok"
              ? "border-border/60 bg-muted/35 text-muted-foreground"
              : shot.reviewStatus === "needs_rerun"
                ? "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                : "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          }`}
          title={`审片备注：${shot.reviewNote}`}
        >
          <StickyNote className="size-3 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{shot.reviewNote}</span>
        </div>
      )}

      <div className="space-y-2 p-2.5">
        {isEditing ? (
          <div className="grid grid-cols-[minmax(0,1fr)]">
            <div
              aria-hidden="true"
              className="pointer-events-none invisible col-start-1 row-start-1 min-h-[3rem] min-w-0 whitespace-pre-wrap break-words rounded-md border border-transparent px-1.5 py-1 text-xs leading-relaxed"
            >
              {draft ? (draft.endsWith("\n") ? `${draft} ` : draft) : " "}
            </div>
            <textarea
              ref={textareaRef}
              value={draft}
              placeholder="编写分镜 prompt..."
              rows={1}
              className="nodrag col-start-1 row-start-1 block h-full min-h-[3rem] w-full min-w-0 resize-none overflow-hidden whitespace-pre-wrap break-words rounded-md border border-input bg-background/80 px-1.5 py-1 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/40"
              onClick={(e) => e.stopPropagation()}
              onFocus={() => setIsTextareaFocused(true)}
              onBlur={() => {
                setIsTextareaFocused(false);
                commitDraft(draft);
              }}
              onChange={(e) => {
                const next = e.target.value;
                setDraft(next);
                if (debounceRef.current !== null) {
                  window.clearTimeout(debounceRef.current);
                }
                debounceRef.current = window.setTimeout(() => {
                  commitDraft(next);
                }, 400);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.currentTarget.blur();
                  return;
                }
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  commitDraft(draft);
                  e.currentTarget.blur();
                  return;
                }
                e.stopPropagation();
              }}
            />
          </div>
        ) : (
          <p
            className="min-h-[3rem] cursor-text whitespace-pre-wrap break-words rounded-md border border-transparent px-1.5 py-1 text-xs leading-relaxed text-foreground/90"
            onClick={() => {
              pendingAutoFocusRef.current = "prompt";
            }}
          >
            {shot?.prompt ? (
              shot.prompt
            ) : (
              <span className="italic text-muted-foreground">
                点击编写分镜 prompt...
              </span>
            )}
          </p>
        )}

        {showSubtitle &&
          (isEditing ? (
            <div className="flex items-start gap-1.5 rounded-md border border-input bg-background/80 px-2 py-1.5 text-[11px] leading-snug focus-within:border-primary focus-within:ring-1 focus-within:ring-primary/40">
              <Subtitles className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
              <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)]">
                <div
                  aria-hidden="true"
                  className="pointer-events-none invisible col-start-1 row-start-1 min-w-0 whitespace-pre-wrap break-words"
                >
                  {subtitleDraft
                    ? subtitleDraft.endsWith("\n")
                      ? `${subtitleDraft} `
                      : subtitleDraft
                    : " "}
                </div>
                <textarea
                  ref={subtitleTextareaRef}
                  value={subtitleDraft}
                  placeholder="台词字幕（无对白可留空）..."
                  rows={1}
                  className="nodrag col-start-1 row-start-1 block h-full w-full min-w-0 resize-none overflow-hidden whitespace-pre-wrap break-words border-0 bg-transparent p-0 text-[11px] leading-snug text-foreground focus:outline-none"
                  onClick={(e) => e.stopPropagation()}
                  onFocus={() => setIsSubtitleFocused(true)}
                  onBlur={() => {
                    setIsSubtitleFocused(false);
                    commitSubtitle(subtitleDraft);
                  }}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSubtitleDraft(next);
                    if (subtitleDebounceRef.current !== null) {
                      window.clearTimeout(subtitleDebounceRef.current);
                    }
                    subtitleDebounceRef.current = window.setTimeout(() => {
                      commitSubtitle(next);
                    }, 400);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.currentTarget.blur();
                      return;
                    }
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      commitSubtitle(subtitleDraft);
                      e.currentTarget.blur();
                      return;
                    }
                    e.stopPropagation();
                  }}
                />
              </div>
            </div>
          ) : (
            <div
              className="flex cursor-text items-start gap-1.5 rounded-md border border-border/60 bg-muted/40 px-2 py-1.5 text-[11px] leading-snug text-foreground/85"
              title="点击编辑台词字幕"
              onClick={() => {
                pendingAutoFocusRef.current = "subtitle";
              }}
            >
              <Subtitles className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
              <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                {shot?.subtitle}
              </p>
            </div>
          ))}

        <div className="flex items-center justify-between border-t pt-1.5 font-mono text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            {durationLabel && (
              <span className="rounded bg-muted px-1 py-px text-foreground/80 tabular-nums">
                {durationLabel}
              </span>
            )}
            <span>seed: {shot?.seed ?? "-"}</span>
          </span>
          <span>{shot?.length ? `${shot.length}f` : "默认帧数"}</span>
          <Button
            variant="secondary"
            size="sm"
            className="nodrag h-5 gap-1 px-1.5 text-[10px]"
            disabled={!shot}
            onClick={(e) => {
              e.stopPropagation();
              commitDraft(draft);
              commitSubtitle(subtitleDraft);
              enqueueShots([data.shotId]);
            }}
          >
            <Play className="size-2.5 fill-current" />
            生成
          </Button>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!size-3 !border-2 !border-card !bg-violet-500"
      />
    </div>
  );
});
