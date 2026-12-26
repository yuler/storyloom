import { useEffect, useState } from "react";
import {
  alignH3Frames,
  describeAspectRatio,
  framesToDurationSec,
  getSubtitleMaxEndSec,
  readImageEdgeAnchor,
  resolveDefaults,
  resolveShot,
  scaleTimestampedSubtitles,
  type Character,
  type Episode,
  type GenerationView,
  type Project,
  type Shot,
  type ShotKeyframePrompt,
  type ShotMode,
  type ShotReviewStatus,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import {
  ClockAlert,
  Dices,
  Link2,
  Lock,
  LockOpen,
  Play,
  RotateCcw,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { ShotRefineBar } from "@/components/shared/ShotRefineBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { labelGenerations } from "@/lib/generations";
import type { ImageFlowNode, StoryFlowNode } from "@/types/canvas";
import { ShotDurationControl } from "./ShotDurationControl";
import { ShotLinkedImages } from "./ShotLinkedImages";
import { ShotReviewSection } from "./ShotReviewSection";

const SHOT_MODE_LABELS: Record<ShotMode, string> = {
  t2v: "t2v（纯文生视频）",
  i2v: "i2v（首帧图生视频）",
  ref2va: "ref2va（角色参考生成）",
};

interface ShotInspectorProps {
  project: Project;
  episode: Episode;
  shot: Shot;
  shotNodeId: string;
  inferredMode: ShotMode;
  /** Total character ref images wired into this shot. */
  refImageCount: number;
  generations?: GenerationView[];
  nodes: StoryFlowNode[];
  edges: Edge[];
  charactersById: Map<string, Character>;
  highlightedNodeId: string | null;
  textModelConfigured: boolean;
  prevShotLastImageNode?: ImageFlowNode;
  onHighlightNode: (nodeId: string) => void;
  onInspectEpisode?: () => void;
  onUpdateNodeData?: (nodeId: string, patch: Record<string, unknown>) => void;
  onUpdateShot: (
    shotId: string,
    patch: {
      name?: string;
      imagePrompt?: string;
      keyframePrompts?: ShotKeyframePrompt[];
      prompt?: string;
      subtitle?: string;
      mode?: ShotMode;
      modeManual?: boolean;
      seed?: number;
      seedLocked?: boolean;
      continueFromPrev?: boolean;
      length?: number | null;
      reviewStatus?: ShotReviewStatus;
      reviewNote?: string;
      touchReview?: boolean;
    }
  ) => void;
  onDeleteNode: () => void;
  onEnqueue?: () => void;
}

function formatSecShort(sec: number): string {
  const rounded = Math.round(sec * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function ShotInspector({
  project,
  episode,
  shot,
  shotNodeId,
  inferredMode,
  refImageCount,
  generations,
  nodes,
  edges,
  charactersById,
  highlightedNodeId,
  textModelConfigured,
  prevShotLastImageNode,
  onHighlightNode,
  onInspectEpisode,
  onUpdateNodeData,
  onUpdateShot,
  onDeleteNode,
  onEnqueue,
}: ShotInspectorProps) {
  const [name, setName] = useState(shot.name);
  const [prompt, setPrompt] = useState(shot.prompt);
  const [subtitle, setSubtitle] = useState(shot.subtitle ?? "");
  const [seedStr, setSeedStr] = useState(String(shot.seed));

  useEffect(() => {
    setName(shot.name);
    setPrompt(shot.prompt);
    setSubtitle(shot.subtitle ?? "");
    setSeedStr(String(shot.seed));
  }, [shot.id, shot.name, shot.prompt, shot.subtitle, shot.seed]);

  const inheritedDefaults = resolveDefaults(project, episode);
  const draftShot: Shot = {
    ...shot,
    name,
    prompt,
    seed: Number.isFinite(Number(seedStr)) ? Number(seedStr) : shot.seed,
  };
  const hasLastFrame =
    shot.mode === "i2v" &&
    edges.some((edge) => {
      if (edge.target !== shotNodeId) return false;
      const src = nodes.find((n) => n.id === edge.source);
      if (src?.type !== "image") return false;
      return (
        readImageEdgeAnchor(edge.data as Record<string, unknown> | undefined)
          .role === "last"
      );
    });

  const resolved = resolveShot(project, episode, {
    ...draftShot,
    ...(shot.mode === "i2v" && hasLastFrame ? { hasLastFrame: true } : {}),
    ...(shot.mode === "ref2va" && refImageCount > 0
      ? { refCount: refImageCount }
      : {}),
  });

  const aspectInfo = describeAspectRatio(resolved.width, resolved.height);
  const alignedFrames = alignH3Frames(resolved.length);
  const alignedSec = alignedFrames / resolved.fps;
  const targetDurationSec = framesToDurationSec(resolved.length, resolved.fps);

  const latestDoneGen = labelGenerations(generations)
    .filter((g) => g.status === "done")
    .at(-1);
  const latestDoneLength =
    typeof latestDoneGen?.length === "number" && latestDoneGen.length > 0
      ? latestDoneGen.length
      : null;
  const latestDoneFps =
    typeof latestDoneGen?.fps === "number" && latestDoneGen.fps > 0
      ? latestDoneGen.fps
      : resolved.fps;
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

  const commitName = () => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== shot.name) {
      onUpdateShot(shot.id, { name: trimmed });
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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">分镜属性</h3>
          <p className="font-mono text-[11px] text-muted-foreground">
            {shot.id}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground hover:text-destructive"
          title="删除分镜"
          onClick={onDeleteNode}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      {/* Read-only video spec bar (aspect ratio, dimensions, fps, aligned duration) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/35 px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <AspectRatioBadge
            target={{ width: resolved.width, height: resolved.height }}
            showDimensions
            className="text-foreground"
          />
          <span className="text-border">·</span>
          <span className="font-mono tabular-nums">{resolved.fps}fps</span>
          <span className="text-border">·</span>
          <span
            className="font-mono tabular-nums text-foreground/85"
            title={`设定 ${resolved.length}f → H3 实际渲染 ${alignedFrames}f`}
          >
            约 {formatSecShort(alignedSec)}s ({alignedFrames}f)
          </span>
        </div>
        {onInspectEpisode && (
          <button
            type="button"
            onClick={onInspectEpisode}
            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
          >
            <Settings2 className="size-3" />
            改分集画幅
          </button>
        )}
      </div>

      {onEnqueue && (
        <div className="space-y-1.5">
          <Button size="sm" className="w-full gap-1.5" onClick={onEnqueue}>
            <Play className="size-3 fill-current" />
            生成此镜
          </Button>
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
      )}

      <ShotReviewSection
        shot={shot}
        generations={generations}
        onChangeStatus={(reviewStatus) =>
          onUpdateShot(shot.id, { reviewStatus, touchReview: true })
        }
        onChangeNote={(reviewNote) => onUpdateShot(shot.id, { reviewNote })}
      />

      <div className="space-y-1.5">
        <Label className="text-xs">名称</Label>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          className="h-8 text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-xs">生成模式</Label>
          {shot.modeManual ? (
            <button
              type="button"
              onClick={() =>
                onUpdateShot(shot.id, {
                  mode: inferredMode,
                  modeManual: false,
                })
              }
              className="flex items-center gap-1 text-[11px] text-primary hover:underline"
            >
              <RotateCcw className="size-3" />
              恢复自动 ({inferredMode})
            </button>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              自动推断
            </span>
          )}
        </div>
        <Select
          value={shot.mode}
          onValueChange={(value) => {
            if (!value) return;
            onUpdateShot(shot.id, {
              mode: value as ShotMode,
              modeManual: true,
            });
          }}
        >
          <SelectTrigger className="h-8 w-full text-xs">
            <SelectValue>{SHOT_MODE_LABELS[shot.mode]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="t2v">{SHOT_MODE_LABELS.t2v}</SelectItem>
            <SelectItem value="i2v">{SHOT_MODE_LABELS.i2v}</SelectItem>
            <SelectItem value="ref2va">{SHOT_MODE_LABELS.ref2va}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <ShotDurationControl
        shotId={shot.id}
        shotLength={shot.length}
        inheritedLength={inheritedDefaults.length}
        fps={resolved.fps}
        onChangeLength={(nextLength) =>
          onUpdateShot(shot.id, { length: nextLength })
        }
      />

      <div className="space-y-1.5 rounded-lg border bg-muted/25 p-2.5 text-xs">
        <label className="flex cursor-pointer items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <Link2 className="size-3.5 text-primary" />
            <span>
              <span className="font-medium">接力长镜（承接上镜）</span>
              <span className="block text-[10px] text-muted-foreground">
                拼接时与上镜强制 0s 硬切并去重 1 帧交接帧
              </span>
            </span>
          </span>
          <input
            type="checkbox"
            checked={Boolean(shot.continueFromPrev)}
            onChange={(e) =>
              onUpdateShot(shot.id, { continueFromPrev: e.target.checked })
            }
            className="size-3.5 accent-primary"
          />
        </label>
        {prevShotLastImageNode &&
          onUpdateNodeData &&
          (() => {
            const firstEdge = edges.find((e) => {
              if (e.target !== shotNodeId) return false;
              const src = nodes.find((n) => n.id === e.source);
              if (src?.type !== "image") return false;
              return (
                readImageEdgeAnchor(
                  e.data as Record<string, unknown> | undefined
                ).role === "first"
              );
            });
            const firstImgNode = firstEdge
              ? nodes.find((n) => n.id === firstEdge.source)
              : undefined;
            if (firstImgNode?.type !== "image") return null;
            const alreadyMirrored =
              firstImgNode.data.mirrorOfNodeId === prevShotLastImageNode.id;
            return (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={alreadyMirrored}
                className="h-7 w-full gap-1.5 text-[11px]"
                onClick={() => {
                  onUpdateNodeData(firstImgNode.id, {
                    assetId: prevShotLastImageNode.data.assetId,
                    assetUrl: prevShotLastImageNode.data.assetUrl,
                    filename: prevShotLastImageNode.data.filename,
                    label: `镜像自 ${prevShotLastImageNode.data.label || "上镜尾帧"}`,
                    mirrorOfNodeId: prevShotLastImageNode.id,
                    mirrorOfLabel:
                      prevShotLastImageNode.data.label || "上镜尾帧",
                    extractedFromShotId: undefined,
                    extractedFromLabel: undefined,
                  });
                  if (!shot.continueFromPrev) {
                    onUpdateShot(shot.id, {
                      continueFromPrev: true,
                      mode: "i2v",
                    });
                  }
                }}
              >
                <Link2 className="size-3" />
                {alreadyMirrored
                  ? "已镜像上镜尾帧（双向同步中）"
                  : "镜像上镜尾帧作为本镜首帧"}
              </Button>
            );
          })()}
      </div>

      <ShotLinkedImages
        shotNodeId={shotNodeId}
        shotMode={shot.mode}
        nodes={nodes}
        edges={edges}
        charactersById={charactersById}
        characterRefsContext={{
          projectCast: project.cast,
          episodeStoryboard: episode.storyboard,
        }}
        targetAspect={{ width: resolved.width, height: resolved.height }}
        highlightedNodeId={highlightedNodeId}
        onHighlightNode={onHighlightNode}
      />

      <div className="space-y-1.5">
        <Label className="text-xs">Prompt 正文（MiniMax H3）</Label>
        <Textarea
          rows={5}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onBlur={commitPrompt}
          placeholder="描述本镜画面、运镜、声音；对白写成 <d>[Chinese] 原话</d>，不要用引号..."
          className="text-xs leading-relaxed"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">台词字幕（支持多行 [0.2-3.8] 时间戳）</Label>
        <Textarea
          rows={2}
          value={subtitle}
          onChange={(e) => setSubtitle(e.target.value)}
          onBlur={commitSubtitle}
          placeholder="单句直接写，长镜多句可写：[0.2-3.8] 第一句"
          className="text-xs leading-relaxed"
        />
        {subtitleDurationDrift && subtitleMaxEnd !== null && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-primary/25 bg-primary/5 px-2 py-1.5 text-[11px]">
            <span className="text-muted-foreground">
              字幕末尾为 {formatSecShort(subtitleMaxEnd)}s，与当前{" "}
              {formatSecShort(targetDurationSec)}s 有偏差
            </span>
            <button
              type="button"
              onClick={handleScaleSubtitles}
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              <Sparkles className="size-3" />
              按比例适配至 {formatSecShort(targetDurationSec)}s
            </button>
          </div>
        )}
      </div>

      <ShotRefineBar
        compact
        disabled={!textModelConfigured}
        hideImageTarget={shot.mode === "ref2va"}
        reviewNote={shot.reviewNote}
        onRefine={async (target, instruction) => {
          const res = await api.shots.refine(shot.id, { target, instruction });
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
            {shot.seedLocked ? "已锁定（重渲保留）" : "未锁定（重渲自动换新）"}
          </span>
        </div>
        <div className="flex gap-1.5">
          <Input
            type="number"
            value={seedStr}
            onChange={(e) => setSeedStr(e.target.value)}
            onBlur={commitSeed}
            className="h-8 flex-1 font-mono text-xs"
          />
          <Button
            type="button"
            variant={shot.seedLocked ? "secondary" : "outline"}
            size="icon"
            className="size-8 shrink-0"
            title={
              shot.seedLocked
                ? "已锁定 Seed：重渲保留当前 Seed（方便调 Prompt 对照），点击解锁"
                : "未锁定 Seed：重渲自动换新 Seed（防重复抽卡），点击锁定"
            }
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

      <Separator />

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-xs font-medium">最终 Prompt 预览</span>
          <Badge variant="outline" className="font-mono text-[10px]">
            {aspectInfo.label} · {resolved.width}×{resolved.height} ·{" "}
            {formatSecShort(alignedSec)}s ({alignedFrames}f) · {resolved.steps}步 ·{" "}
            {resolved.gpu}
          </Badge>
        </div>
        <div className="rounded-lg border bg-muted/40 p-2.5 text-xs leading-relaxed text-foreground/90 whitespace-pre-wrap">
          {resolved.prompt || (
            <span className="italic text-muted-foreground">（空）</span>
          )}
        </div>
      </div>
    </div>
  );
}
