import { useEffect, useState } from "react";
import {
  alignH3Frames,
  framesToDurationSec,
  getSubtitleMaxEndSec,
  scaleTimestampedSubtitles,
  type GenerationView,
  type Shot,
  type ShotKeyframePrompt,
  type ShotRefineTarget,
} from "@storyloom/shared";
import {
  ChevronDown,
  ChevronRight,
  ClockAlert,
  Dices,
  Eraser,
  ExternalLink,
  Lock,
  LockOpen,
  Play,
  Sparkles,
  StickyNote,
} from "lucide-react";
import { ShotDurationControl } from "@/components/inspector/ShotDurationControl";
import { ShotRefineBar } from "@/components/shared/ShotRefineBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { labelGenerations } from "@/lib/generations";

interface PolishEditorPaneProps {
  shot: Shot;
  shotNodeId?: string;
  generations: GenerationView[];
  currentVersion?: GenerationView & { label: string };
  inheritedLength: number;
  fps: number;
  textModelConfigured: boolean;
  onJumpToCanvasNode: (nodeId: string) => void;
  onUpdateShot: (
    shotId: string,
    patch: {
      prompt?: string;
      subtitle?: string;
      imagePrompt?: string;
      keyframePrompts?: ShotKeyframePrompt[];
      seed?: number;
      seedLocked?: boolean;
      length?: number | null;
      reviewNote?: string;
    }
  ) => void;
  onUpdateGenerationNote: (generationId: string, note: string) => Promise<void>;
  onEnqueueShot: (shotId: string) => void;
}

function formatSecShort(sec: number): string {
  const rounded = Math.round(sec * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function PolishEditorPane({
  shot,
  shotNodeId,
  generations,
  currentVersion,
  inheritedLength,
  fps,
  textModelConfigured,
  onJumpToCanvasNode,
  onUpdateShot,
  onUpdateGenerationNote,
  onEnqueueShot,
}: PolishEditorPaneProps) {
  const [reviewNote, setReviewNote] = useState(shot.reviewNote ?? "");
  const [versionNote, setVersionNote] = useState(currentVersion?.note ?? "");
  const [prompt, setPrompt] = useState(shot.prompt);
  const [subtitle, setSubtitle] = useState(shot.subtitle ?? "");
  const [seedStr, setSeedStr] = useState(String(shot.seed));
  const [noteExpandedWhenOk, setNoteExpandedWhenOk] = useState(false);

  useEffect(() => {
    setReviewNote(shot.reviewNote ?? "");
    setPrompt(shot.prompt);
    setSubtitle(shot.subtitle ?? "");
    setSeedStr(String(shot.seed));
    setNoteExpandedWhenOk(false);
  }, [shot.id, shot.reviewNote, shot.prompt, shot.subtitle, shot.seed]);

  useEffect(() => {
    setVersionNote(currentVersion?.note ?? "");
  }, [currentVersion?.id, currentVersion?.note]);

  const isOk = shot.reviewStatus === "ok";
  const collapseReviewNote = isOk && !noteExpandedWhenOk;

  const safeFps = fps > 0 ? fps : 24;
  const effectiveLength = shot.length ?? inheritedLength;
  const alignedFrames = alignH3Frames(effectiveLength);
  const alignedSec = alignedFrames / safeFps;
  const targetDurationSec = framesToDurationSec(effectiveLength, safeFps);

  const latestDoneGen = labelGenerations(generations)
    .filter((g) => g.status === "done" && !g.discardedAt)
    .at(-1);
  const latestDoneLength =
    typeof latestDoneGen?.length === "number" && latestDoneGen.length > 0
      ? latestDoneGen.length
      : null;
  const latestDoneFps =
    typeof latestDoneGen?.fps === "number" && latestDoneGen.fps > 0
      ? latestDoneGen.fps
      : safeFps;
  const durationChangedSinceRender =
    latestDoneLength !== null &&
    alignH3Frames(latestDoneLength) !== alignedFrames;
  const latestDoneSec =
    latestDoneLength !== null
      ? alignH3Frames(latestDoneLength) / latestDoneFps
      : null;

  const subtitleMaxEnd = getSubtitleMaxEndSec(subtitle);
  const subtitleDurationDrift =
    subtitleMaxEnd !== null &&
    Math.abs(subtitleMaxEnd - targetDurationSec) >= 0.4;

  const commitReviewNote = () => {
    if (reviewNote !== (shot.reviewNote ?? "")) {
      onUpdateShot(shot.id, { reviewNote });
    }
  };

  const commitVersionNote = () => {
    if (currentVersion && versionNote !== (currentVersion.note ?? "")) {
      void onUpdateGenerationNote(currentVersion.id, versionNote);
    }
  };

  const commitPrompt = () => {
    if (prompt !== shot.prompt) {
      onUpdateShot(shot.id, { prompt });
    }
  };

  const commitSubtitle = () => {
    if (subtitle !== (shot.subtitle ?? "")) {
      onUpdateShot(shot.id, { subtitle });
    }
  };

  const commitSeed = () => {
    const parsed = Number.parseInt(seedStr, 10);
    if (!Number.isNaN(parsed) && parsed !== shot.seed) {
      onUpdateShot(shot.id, { seed: parsed });
    }
  };

  const handleScaleSubtitles = () => {
    const scaled = scaleTimestampedSubtitles(subtitle, targetDurationSec);
    if (scaled !== subtitle) {
      setSubtitle(scaled);
      onUpdateShot(shot.id, { subtitle: scaled });
    }
  };

  const handleEnqueue = () => {
    commitReviewNote();
    commitPrompt();
    commitSubtitle();
    commitSeed();
    onEnqueueShot(shot.id);
  };

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l bg-card/50 xl:w-96">
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-4">
          {/* Header + jump to canvas */}
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-foreground">
              精修与参数
            </span>
            {shotNodeId && (
              <button
                type="button"
                onClick={() => onJumpToCanvasNode(shotNodeId)}
                className="inline-flex shrink-0 items-center gap-1 text-[11px] text-primary hover:underline"
                title="切换到画布并聚焦此分镜节点"
              >
                <ExternalLink className="size-3" />
                去画布定位
              </button>
            )}
          </div>

          {/* Shot-level review note */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => isOk && setNoteExpandedWhenOk((v) => !v)}
                className="flex items-center gap-1 text-xs font-medium"
              >
                {isOk &&
                  (noteExpandedWhenOk ? (
                    <ChevronDown className="size-3 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-3 text-muted-foreground" />
                  ))}
                <StickyNote className="size-3.5 text-amber-500" />
                <span>审片备注</span>
                {isOk && (
                  <span className="text-[10px] font-normal text-muted-foreground">
                    （已 OK，已折叠）
                  </span>
                )}
              </button>
              {!collapseReviewNote && reviewNote.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setReviewNote("");
                    onUpdateShot(shot.id, { reviewNote: "" });
                  }}
                  className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground hover:text-foreground"
                  title="清空备注重写"
                >
                  <Eraser className="size-3" />
                  清空
                </button>
              )}
            </div>

            {collapseReviewNote ? (
              <button
                type="button"
                onClick={() => setNoteExpandedWhenOk(true)}
                className="w-full rounded-md border border-dashed bg-muted/30 px-2.5 py-1.5 text-left text-[11px] text-muted-foreground hover:text-foreground"
              >
                {reviewNote.trim()
                  ? reviewNote
                  : "已通过（点击展开补充备注）"}
              </button>
            ) : (
              <Textarea
                rows={2}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                onBlur={commitReviewNote}
                placeholder="记录哪里不满意、为什么要重跑（入队时会自动同步到队列与新版本备注）..."
                className="bg-background text-xs leading-relaxed"
              />
            )}
          </div>

          {/* Per-version short note */}
          {currentVersion && (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                版本备注（{currentVersion.label}）
              </Label>
              <Input
                value={versionNote}
                onChange={(e) => setVersionNote(e.target.value)}
                onBlur={commitVersionNote}
                placeholder={`记录 ${currentVersion.label} 的表现、穿帮点或改动意图...`}
                className="h-8 bg-background text-xs"
              />
            </div>
          )}

          <Separator />

          {/* Video duration / length control */}
          <div className="space-y-1.5">
            <ShotDurationControl
              shotId={shot.id}
              shotLength={shot.length}
              inheritedLength={inheritedLength}
              fps={safeFps}
              onChangeLength={(nextLength) =>
                onUpdateShot(shot.id, { length: nextLength })
              }
            />
            {durationChangedSinceRender && latestDoneSec !== null && (
              <p className="flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2 py-1 text-[11px] text-amber-800 dark:text-amber-300">
                <ClockAlert className="size-3.5 shrink-0" />
                <span>
                  上次成片约 {formatSecShort(latestDoneSec)}s，当前已调为{" "}
                  {formatSecShort(alignedSec)}s，重新生成后生效。
                </span>
              </p>
            )}
          </div>

          {/* Prompt & Subtitle */}
          <div className="space-y-1.5">
            <Label className="text-xs">视频 Prompt（MiniMax H3）</Label>
            <Textarea
              rows={5}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onBlur={commitPrompt}
              placeholder="描述画面、运镜、声音与对白..."
              className="bg-background text-xs leading-relaxed"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">台词字幕</Label>
            <Textarea
              rows={2}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              onBlur={commitSubtitle}
              placeholder="单句直接写，长镜可带时间戳 [0.2-3.8]..."
              className="bg-background text-xs leading-relaxed"
            />
            {subtitleDurationDrift && subtitleMaxEnd !== null && (
              <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-primary/25 bg-primary/5 px-2 py-1.5 text-[11px]">
                <span className="text-muted-foreground">
                  字幕末尾 {formatSecShort(subtitleMaxEnd)}s，与当前{" "}
                  {formatSecShort(targetDurationSec)}s 有偏差
                </span>
                <button
                  type="button"
                  onClick={handleScaleSubtitles}
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  <Sparkles className="size-3" />
                  适配至 {formatSecShort(targetDurationSec)}s
                </button>
              </div>
            )}
          </div>

          <ShotRefineBar
            compact
            disabled={!textModelConfigured}
            hideImageTarget={shot.mode === "ref2va"}
            reviewNote={reviewNote}
            onRefine={async (target: ShotRefineTarget, instruction: string) => {
              const res = await api.shots.refine(shot.id, {
                target,
                instruction,
              });
              if (res.refined.videoPrompt !== undefined) {
                setPrompt(res.refined.videoPrompt);
              }
              if (res.refined.subtitle !== undefined) {
                setSubtitle(res.refined.subtitle);
              }
              onUpdateShot(shot.id, {
                ...(res.refined.imagePrompt !== undefined
                  ? { imagePrompt: res.refined.imagePrompt }
                  : {}),
                ...(res.refined.keyframePrompts !== undefined
                  ? { keyframePrompts: res.refined.keyframePrompts }
                  : {}),
                ...(res.refined.videoPrompt !== undefined
                  ? { prompt: res.refined.videoPrompt }
                  : {}),
                ...(res.refined.subtitle !== undefined
                  ? { subtitle: res.refined.subtitle }
                  : {}),
              });
            }}
          />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Seed</Label>
              <span className="text-[10px] text-muted-foreground">
                {shot.seedLocked ? "已锁定" : "重跑自动换新"}
              </span>
            </div>
            <div className="flex gap-1.5">
              <Input
                type="number"
                value={seedStr}
                onChange={(e) => setSeedStr(e.target.value)}
                onBlur={commitSeed}
                className="h-8 flex-1 bg-background font-mono text-xs"
              />
              <Button
                type="button"
                variant={shot.seedLocked ? "secondary" : "outline"}
                size="icon"
                className="size-8 shrink-0"
                title={shot.seedLocked ? "解锁 Seed" : "锁定 Seed"}
                onClick={() =>
                  onUpdateShot(shot.id, { seedLocked: !shot.seedLocked })
                }
              >
                {shot.seedLocked ? (
                  <Lock className="size-3.5" />
                ) : (
                  <LockOpen className="size-3.5" />
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8 shrink-0"
                title="随机 Seed"
                onClick={() => {
                  const next = Math.floor(1000 + Math.random() * 9000);
                  setSeedStr(String(next));
                  onUpdateShot(shot.id, { seed: next });
                }}
              >
                <Dices className="size-3.5" />
              </Button>
            </div>
          </div>

          <Button
            type="button"
            size="sm"
            className="w-full gap-1.5"
            onClick={handleEnqueue}
          >
            <Play className="size-3 fill-current" />
            单独加入队列重跑
          </Button>
        </div>
      </ScrollArea>
    </aside>
  );
}
