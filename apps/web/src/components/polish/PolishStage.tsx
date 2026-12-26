import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  describeAspectRatio,
  isGenerationDiscarded,
  type Character,
  type GenerationView,
  type QueueSnapshot,
  type Shot,
  type ShotReviewStatus,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Film,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  RectangleHorizontal,
} from "lucide-react";
import { ShotLinkedImages } from "@/components/inspector/ShotLinkedImages";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import { generationStatusLabel, labelGenerations } from "@/lib/generations";
import { isEditableEventTarget } from "@/lib/mediaClipboard";
import { cn } from "@/lib/utils";
import type { StoryFlowNode } from "@/types/canvas";
import { PolishCompareView } from "./PolishCompareView";
import { PolishReviewBar } from "./PolishReviewBar";
import { PolishSubtitleRail } from "./PolishSubtitleRail";

interface PolishStageProps {
  shot: Shot;
  shotNodeId?: string;
  nodes: StoryFlowNode[];
  edges: Edge[];
  charactersById: Map<string, Character>;
  characterRefsContext?: ResolveNodeImagesContext;
  shotPositionLabel: string;
  hasPrev: boolean;
  hasNext: boolean;
  posterUrl?: string;
  generations: GenerationView[];
  activeVersionId?: string;
  targetAspect: { width: number; height: number };
  queue?: QueueSnapshot;
  autoAdvance: boolean;
  editorOpen: boolean;
  onAutoAdvanceChange: (next: boolean) => void;
  onToggleEditor: () => void;
  onJumpToCanvasNode: (nodeId: string) => void;
  onPrevShot: () => void;
  onNextShot: () => void;
  onSelectActiveVersion: (generationId: string) => void;
  onSetReviewStatus: (status: ShotReviewStatus) => void;
  onAcceptAndDiscardOthers: (generationId: string) => Promise<void>;
  onToggleDiscardVersion: (generationId: string, discarded: boolean) => Promise<void>;
}

export function PolishStage({
  shot,
  shotNodeId,
  nodes,
  edges,
  charactersById,
  characterRefsContext,
  shotPositionLabel,
  hasPrev,
  hasNext,
  posterUrl,
  generations,
  activeVersionId,
  targetAspect,
  queue,
  autoAdvance,
  editorOpen,
  onAutoAdvanceChange,
  onToggleEditor,
  onJumpToCanvasNode,
  onPrevShot,
  onNextShot,
  onSelectActiveVersion,
  onSetReviewStatus,
  onAcceptAndDiscardOthers,
  onToggleDiscardVersion,
}: PolishStageProps) {
  const allVersions = useMemo(() => labelGenerations(generations), [generations]);
  const activeVersions = useMemo(
    () => allVersions.filter((v) => !isGenerationDiscarded(v)),
    [allVersions]
  );
  const discardedVersions = useMemo(
    () => allVersions.filter((v) => isGenerationDiscarded(v)),
    [allVersions]
  );

  const [showDiscarded, setShowDiscarded] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [leftId, setLeftId] = useState<string | null>(null);
  const [rightId, setRightId] = useState<string | null>(null);
  const [syncPlaying, setSyncPlaying] = useState(false);
  const [playbackEnded, setPlaybackEnded] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const singleVideoRef = useRef<HTMLVideoElement>(null);
  const leftVideoRef = useRef<HTMLVideoElement>(null);
  const rightVideoRef = useRef<HTMLVideoElement>(null);

  const current = useMemo(() => {
    const picked = allVersions.find((v) => v.id === activeVersionId);
    if (picked && (!isGenerationDiscarded(picked) || showDiscarded)) {
      return picked;
    }
    const latestDone = [...activeVersions]
      .reverse()
      .find((v) => v.status === "done");
    return latestDone ?? activeVersions.at(-1) ?? allVersions.at(-1);
  }, [allVersions, activeVersions, activeVersionId, showDiscarded]);

  const playableVersions = useMemo(
    () =>
      (showDiscarded ? allVersions : activeVersions).filter(
        (v) => v.status === "done" && Boolean(v.assetUrl)
      ),
    [allVersions, activeVersions, showDiscarded]
  );

  useEffect(() => {
    setSyncPlaying(false);
    setPlaybackEnded(false);
    setShowDiscarded(false);
    const done = activeVersions.filter((v) => v.status === "done" && v.assetUrl);
    if (done.length >= 2) {
      setLeftId(done[done.length - 2].id);
      setRightId(done[done.length - 1].id);
    } else {
      setCompareMode(false);
      setLeftId(done[0]?.id ?? null);
      setRightId(done[0]?.id ?? null);
    }
  }, [shot.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPlaybackEnded(false);
  }, [current?.assetUrl]);

  const aspectInfo = describeAspectRatio(targetAspect.width, targetAspect.height);
  const otherDiscardableCount = useMemo(() => {
    if (!current) return 0;
    return activeVersions.filter(
      (v) =>
        v.id !== current.id &&
        v.status !== "running" &&
        v.status !== "queued"
    ).length;
  }, [activeVersions, current]);

  const leftVer =
    playableVersions.find((v) => v.id === leftId) ??
    playableVersions[0];
  const rightVer =
    playableVersions.find((v) => v.id === rightId) ??
    playableVersions[playableVersions.length - 1];

  const toggleSyncPlayback = useCallback(() => {
    const lv = leftVideoRef.current;
    const rv = rightVideoRef.current;
    if (!lv && !rv) return;
    if (syncPlaying) {
      lv?.pause();
      rv?.pause();
      setSyncPlaying(false);
    } else {
      if (lv) lv.currentTime = 0;
      if (rv) rv.currentTime = 0;
      void lv?.play();
      void rv?.play();
      setSyncPlaying(true);
    }
  }, [syncPlaying]);

  // Space toggles play/pause on the active video (never auto-plays on shot switch).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableEventTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (compareMode && playableVersions.length >= 2) {
        e.preventDefault();
        toggleSyncPlayback();
        return;
      }
      const vid = singleVideoRef.current;
      if (!vid) return;
      e.preventDefault();
      if (vid.paused || vid.ended) {
        if (vid.ended) vid.currentTime = 0;
        setPlaybackEnded(false);
        void vid.play();
      } else {
        vid.pause();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [compareMode, playableVersions.length, toggleSyncPlayback]);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-muted/15">
      {/* Top monitor bar: shot info + version pills + compare toggle + prev/next skip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/70 px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {shotPositionLabel}
          </span>
          <span className="text-xs font-semibold">{shot.name}</span>
          <span className="text-border">·</span>
          {activeVersions.length === 0 ? (
            <span className="text-xs text-muted-foreground">暂无可用版本</span>
          ) : (
            activeVersions.map((ver) => {
              const isSelected = current?.id === ver.id;
              return (
                <button
                  key={ver.id}
                  type="button"
                  onClick={() => onSelectActiveVersion(ver.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span>{ver.label}</span>
                  {ver.status !== "done" && (
                    <span className="text-[10px] opacity-80">
                      {generationStatusLabel(ver, queue)}
                    </span>
                  )}
                </button>
              );
            })
          )}
          {discardedVersions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDiscarded((v) => !v)}
              className={cn(
                "inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-[11px] transition-colors",
                showDiscarded
                  ? "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : "border-border text-muted-foreground hover:text-foreground"
              )}
            >
              <Archive className="size-3" />
              <span>已作废 ({discardedVersions.length})</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {playableVersions.length >= 2 && (
            <div className="inline-flex items-center rounded-lg border bg-muted/50 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setCompareMode(false)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition",
                  !compareMode
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <RectangleHorizontal className="size-3" />
                单屏
              </button>
              <button
                type="button"
                onClick={() => setCompareMode(true)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition",
                  compareMode
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Columns2 className="size-3" />
                双屏对比
              </button>
            </div>
          )}

          <div className="inline-flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!hasPrev}
              onClick={onPrevShot}
              className="h-7 gap-0.5 px-2 text-xs"
              title="上一镜 (←)"
            >
              <ChevronLeft className="size-3.5" />
              上一镜
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!hasNext}
              onClick={onNextShot}
              className="h-7 gap-0.5 px-2 text-xs"
              title="跳过 / 下一镜 (→)"
            >
              下一镜
              <ChevronRight className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={onToggleEditor}
              title={editorOpen ? "收起右侧精修栏（扩大审片视野）" : "展开右侧精修栏"}
              className="size-7 text-muted-foreground hover:text-foreground"
            >
              {editorOpen ? (
                <PanelRightClose className="size-4" />
              ) : (
                <PanelRightOpen className="size-4" />
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Discarded collapsed tray */}
      {showDiscarded && discardedVersions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b bg-amber-500/5 px-4 py-1.5 text-xs">
          <span className="text-[11px] text-amber-700 dark:text-amber-300">
            已作废版本（点击可预览或恢复）：
          </span>
          {discardedVersions.map((ver) => (
            <span
              key={ver.id}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-background px-1.5 py-0.5 font-mono text-[11px]"
            >
              <button
                type="button"
                onClick={() => onSelectActiveVersion(ver.id)}
                className={cn(
                  "line-through decoration-amber-600/70",
                  current?.id === ver.id
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {ver.label}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                title={`恢复 ${ver.label}`}
                onClick={() =>
                  void runAction(`restore:${ver.id}`, () =>
                    onToggleDiscardVersion(ver.id, false)
                  )
                }
                className="text-primary hover:underline"
              >
                恢复
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Video Monitor Stage (never auto-plays, never loops) */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-auto p-3">
        {compareMode && playableVersions.length >= 2 && leftVer && rightVer ? (
          <PolishCompareView
            playableVersions={playableVersions}
            leftVer={leftVer}
            rightVer={rightVer}
            leftVideoRef={leftVideoRef}
            rightVideoRef={rightVideoRef}
            posterUrl={posterUrl}
            aspectRatio={{ width: aspectInfo.width, height: aspectInfo.height }}
            syncPlaying={syncPlaying}
            onToggleSyncPlayback={toggleSyncPlayback}
            onSyncEnded={() => setSyncPlaying(false)}
            onPickLeft={setLeftId}
            onPickRight={setRightId}
            onSelectActiveVersion={onSelectActiveVersion}
          />
        ) : (
          <div className="grid w-full max-w-6xl grid-cols-1 items-center gap-3 lg:grid-cols-[200px_minmax(0,1fr)_220px] xl:grid-cols-[224px_minmax(0,1fr)_248px]">
            {/* Left of monitor: Keyframes & Character Refs */}
            <div className="max-h-[48vh] overflow-y-auto rounded-xl border bg-card/85 p-2.5">
              {shotNodeId ? (
                <ShotLinkedImages
                  shotNodeId={shotNodeId}
                  shotMode={shot.mode}
                  nodes={nodes}
                  edges={edges}
                  charactersById={charactersById}
                  characterRefsContext={characterRefsContext}
                  targetAspect={targetAspect}
                  highlightedNodeId={null}
                  onHighlightNode={onJumpToCanvasNode}
                  preferPreviewOnClick
                  layout="rail"
                />
              ) : (
                <p className="py-4 text-center text-[11px] text-muted-foreground">
                  画布未关联此分镜
                </p>
              )}
            </div>

            {/* Center: Video Monitor */}
            {current?.assetUrl ? (
              <div className="flex min-w-0 flex-col items-center gap-2">
                <div
                  style={{
                    aspectRatio: `${aspectInfo.width} / ${aspectInfo.height}`,
                  }}
                  className={cn(
                    "relative overflow-hidden rounded-xl border bg-zinc-950 shadow-sm",
                    aspectInfo.orientation === "portrait"
                      ? "h-[46vh] max-w-full"
                      : "max-h-[48vh] w-full"
                  )}
                >
                  <video
                    ref={singleVideoRef}
                    key={current.assetUrl}
                    src={current.assetUrl}
                    poster={posterUrl}
                    controls
                    preload="metadata"
                    onPlay={() => setPlaybackEnded(false)}
                    onEnded={() => setPlaybackEnded(true)}
                    className="size-full object-contain"
                  />
                  {isGenerationDiscarded(current) && (
                    <Badge
                      variant="destructive"
                      className="absolute top-2 left-2 text-[10px]"
                    >
                      已作废版本
                    </Badge>
                  )}
                  {playbackEnded && (
                    <span className="pointer-events-none absolute top-2 right-2 rounded-md bg-black/70 px-2 py-0.5 text-[11px] text-white">
                      已播完 · 按 1/2/3 审片或点下一镜
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  <span className="font-mono font-medium text-foreground">
                    {current.label}
                  </span>
                  {current.mode && <span>{current.mode}</span>}
                  {current.seed ? <span>seed {current.seed}</span> : null}
                  <span>
                    {new Date(
                      current.completedAt ?? current.createdAt
                    ).toLocaleString("zh-CN", { hour12: false })}
                  </span>
                  {current.note?.trim() && (
                    <span className="text-foreground/85">
                      · 备注：{current.note}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card/60 px-8 py-12 text-center text-muted-foreground">
                {current &&
                (current.status === "queued" || current.status === "running") ? (
                  <Loader2 className="size-6 animate-spin text-primary" />
                ) : (
                  <Film className="size-6 opacity-60" />
                )}
                <p className="text-xs font-medium text-foreground">
                  {current
                    ? `${current.label} · ${generationStatusLabel(current, queue)}`
                    : "本镜暂无可用视频"}
                </p>
                <p className="text-[11px]">
                  可在右侧修改备注或 Prompt 后入队，或点右上角「下一镜」先跳过。
                </p>
              </div>
            )}

            {/* Right of monitor: Shot Subtitles */}
            <PolishSubtitleRail subtitle={shot.subtitle} />
          </div>
        )}
      </div>

      <PolishReviewBar
        shot={shot}
        current={current}
        otherDiscardableCount={otherDiscardableCount}
        busyAction={busyAction}
        autoAdvance={autoAdvance}
        onAutoAdvanceChange={onAutoAdvanceChange}
        onSetReviewStatus={onSetReviewStatus}
        onAcceptAndDiscardOthers={(genId) =>
          void runAction("accept", () => onAcceptAndDiscardOthers(genId))
        }
        onToggleDiscardVersion={(genId, discarded) =>
          void runAction("discard", () =>
            onToggleDiscardVersion(genId, discarded)
          )
        }
      />
    </section>
  );
}
