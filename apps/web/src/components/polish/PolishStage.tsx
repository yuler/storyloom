import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  describeAspectRatio,
  isGenerationDiscarded,
  type Character,
  type FrameAnchorRole,
  type GenerationView,
  type QueueSnapshot,
  type Shot,
  type ShotReviewStatus,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { Film, Loader2 } from "lucide-react";
import { ShotLinkedImages } from "@/components/inspector/ShotLinkedImages";
import { Badge } from "@/components/ui/badge";
import { useRegisterCommandContext } from "@/hooks/useCommandPaletteStore";
import { useHotkeys } from "@/hooks/useHotkeys";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import { generationStatusLabel, labelGenerations } from "@/lib/generations";
import { cn } from "@/lib/utils";
import type { StoryFlowNode } from "@/types/canvas";
import { PolishCompareView } from "./PolishCompareView";
import { PolishKeyframeRail } from "./PolishKeyframeRail";
import { PolishReviewBar } from "./PolishReviewBar";
import { PolishStageHeader } from "./PolishStageHeader";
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
  onUpdateImageNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onRemoveKeyframeSlot: (args: {
    shotId: string;
    shotNodeId: string;
    nodeId: string;
    edgeId?: string;
    frameRole: FrameAnchorRole;
    framePosition?: number;
  }) => Promise<void> | void;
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
  onUpdateImageNodeData,
  onRemoveKeyframeSlot,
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

  const togglePlayback = useCallback(() => {
    if (compareMode && playableVersions.length >= 2) {
      toggleSyncPlayback();
      return;
    }
    const vid = singleVideoRef.current;
    if (!vid) return;
    if (vid.paused || vid.ended) {
      if (vid.ended) vid.currentTime = 0;
      setPlaybackEnded(false);
      void vid.play();
    } else {
      vid.pause();
    }
  }, [compareMode, playableVersions.length, toggleSyncPlayback]);

  useRegisterCommandContext("reviewStage", () => ({
    canPlay: playableVersions.length > 0,
    canCompare: playableVersions.length >= 2,
    compareMode,
    togglePlay: togglePlayback,
    toggleCompare: () => {
      if (playableVersions.length >= 2) {
        setCompareMode((v) => !v);
      }
    },
  }));

  // Space toggles play/pause on the active video (never auto-plays on shot switch).
  useHotkeys(
    [
      {
        key: (e) => e.code === "Space",
        noModifiers: true,
        handler: (e) => {
          if (
            (compareMode && playableVersions.length >= 2) ||
            singleVideoRef.current
          ) {
            e.preventDefault();
            togglePlayback();
          }
        },
      },
      {
        key: "c",
        noModifiers: true,
        shift: false,
        enabled: playableVersions.length >= 2,
        preventDefault: true,
        handler: () => setCompareMode((v) => !v),
      },
    ],
    { scope: "review" }
  );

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
      <PolishStageHeader
        shotPositionLabel={shotPositionLabel}
        shotName={shot.name}
        activeVersions={activeVersions}
        discardedVersions={discardedVersions}
        playableCount={playableVersions.length}
        currentId={current?.id}
        queue={queue}
        showDiscarded={showDiscarded}
        compareMode={compareMode}
        hasPrev={hasPrev}
        hasNext={hasNext}
        editorOpen={editorOpen}
        busyAction={busyAction}
        onSelectActiveVersion={onSelectActiveVersion}
        onToggleShowDiscarded={() => setShowDiscarded((v) => !v)}
        onSetCompareMode={setCompareMode}
        onPrevShot={onPrevShot}
        onNextShot={onNextShot}
        onToggleEditor={onToggleEditor}
        onRestoreVersion={(verId) =>
          void runAction(`restore:${verId}`, () =>
            onToggleDiscardVersion(verId, false)
          )
        }
      />

      {/* Video Monitor Stage (never auto-plays, never loops) */}
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 py-6">
        {compareMode && playableVersions.length >= 2 && leftVer && rightVer ? (
          <div className="my-auto flex w-full justify-center">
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
          </div>
        ) : (
          <div className="my-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-8 lg:flex-nowrap xl:gap-10">
            {/* Left group: Keyframes + Character Refs side-by-side */}
            {shotNodeId ? (
              <div className="flex shrink-0 items-center justify-center gap-7 xl:gap-9">
                <div className="flex flex-col items-center justify-center">
                  <PolishKeyframeRail
                    shotId={shot.id}
                    shotNodeId={shotNodeId}
                    nodes={nodes}
                    edges={edges}
                    charactersById={charactersById}
                    characterRefsContext={characterRefsContext}
                    targetAspect={targetAspect}
                    onJumpToCanvasNode={onJumpToCanvasNode}
                    onUpdateImageNodeData={onUpdateImageNodeData}
                    onRemoveKeyframeSlot={onRemoveKeyframeSlot}
                  />
                </div>
                <div className="flex flex-col items-center justify-center">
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
                    section="characterRefs"
                  />
                </div>
              </div>
            ) : (
              <p className="py-4 text-center text-[11px] text-muted-foreground">
                画布未关联此分镜
              </p>
            )}

            {/* Right group: Video Monitor (with metadata below) + Vertically-centered Subtitles */}
            <div className="flex min-w-0 flex-col items-center gap-6 md:flex-row md:items-center xl:gap-8">
              <div className="flex min-w-0 flex-col items-center gap-2">
                {current?.assetUrl ? (
                  <>
                    <div
                      style={{
                        aspectRatio: `${aspectInfo.width} / ${aspectInfo.height}`,
                      }}
                      className={cn(
                        "relative overflow-hidden rounded-xl border bg-zinc-950 shadow-sm",
                        aspectInfo.orientation === "portrait"
                          ? "h-[48vh] max-w-full"
                          : "max-h-[50vh] w-full max-w-lg"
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
                  </>
                ) : (
                  <div className="flex w-full max-w-md flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card/60 px-8 py-12 text-center text-muted-foreground">
                    {current &&
                    (current.status === "queued" ||
                      current.status === "running") ? (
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
              </div>

              <PolishSubtitleRail subtitle={shot.subtitle} />
            </div>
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
