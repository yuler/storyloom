import { useEffect, useState } from "react";
import {
  readImageEdgeAnchor,
  resolveShot,
  type Character,
  type Episode,
  type FrameAnchorRole,
  type Project,
  MAX_SHOT_REF_IMAGES,
  type Shot,
  type ShotKeyframePrompt,
  type ShotMode,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { Dices, Lock, LockOpen, Play, RotateCcw, Trash2 } from "lucide-react";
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
import { ShotRefineBar } from "@/components/shared/ShotRefineBar";
import { api } from "@/lib/api";
import type { StoryFlowNode } from "@/types/canvas";
import { ShotLinkedImages } from "./ShotLinkedImages";

interface ShotInspectorProps {
  project: Project;
  episode: Episode;
  shot: Shot;
  shotNodeId: string;
  inferredMode: ShotMode;
  /** Total character ref images wired into this shot. */
  refImageCount: number;
  nodes: StoryFlowNode[];
  edges: Edge[];
  charactersById: Map<string, Character>;
  highlightedNodeId: string | null;
  textModelConfigured: boolean;
  onHighlightNode: (nodeId: string) => void;
  onUpdateEdgeFrameAnchor?: (
    edgeId: string,
    role: FrameAnchorRole,
    position?: number
  ) => void;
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
      length?: number | null;
    }
  ) => void;
  onDeleteNode: () => void;
  onEnqueue?: () => void;
}

export function ShotInspector({
  project,
  episode,
  shot,
  shotNodeId,
  inferredMode,
  refImageCount,
  nodes,
  edges,
  charactersById,
  highlightedNodeId,
  textModelConfigured,
  onHighlightNode,
  onUpdateEdgeFrameAnchor,
  onUpdateShot,
  onDeleteNode,
  onEnqueue,
}: ShotInspectorProps) {
  const [name, setName] = useState(shot.name);
  const [prompt, setPrompt] = useState(shot.prompt);
  const [subtitle, setSubtitle] = useState(shot.subtitle ?? "");
  const [seedStr, setSeedStr] = useState(String(shot.seed));
  const [lengthStr, setLengthStr] = useState(
    shot.length != null ? String(shot.length) : ""
  );

  useEffect(() => {
    setName(shot.name);
    setPrompt(shot.prompt);
    setSubtitle(shot.subtitle ?? "");
    setSeedStr(String(shot.seed));
    setLengthStr(shot.length != null ? String(shot.length) : "");
  }, [shot.id, shot.name, shot.prompt, shot.subtitle, shot.seed, shot.length]);

  const draftShot: Shot = {
    ...shot,
    name,
    prompt,
    seed: Number.isFinite(Number(seedStr)) ? Number(seedStr) : shot.seed,
    length: lengthStr.trim() ? Number(lengthStr) || null : null,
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

  const commitLength = () => {
    const trimmed = lengthStr.trim();
    const parsed = trimmed ? Number.parseInt(trimmed, 10) : null;
    if (parsed !== null && (Number.isNaN(parsed) || parsed <= 0)) return;
    if (parsed !== (shot.length ?? null)) {
      onUpdateShot(shot.id, { length: parsed });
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

      {onEnqueue && (
        <Button size="sm" className="w-full gap-1.5" onClick={onEnqueue}>
          <Play className="size-3 fill-current" />
          生成此镜
        </Button>
      )}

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
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="t2v">t2v（纯文生视频）</SelectItem>
            <SelectItem value="i2v">i2v（首帧图生视频）</SelectItem>
            <SelectItem value="ref2va">ref2va（角色参考生成）</SelectItem>
          </SelectContent>
        </Select>
        {refImageCount > 0 && (
          <p
            className={`text-[11px] ${
              refImageCount > MAX_SHOT_REF_IMAGES
                ? "text-destructive"
                : "text-muted-foreground"
            }`}
          >
            角色参考图 {refImageCount}/{MAX_SHOT_REF_IMAGES}
            {refImageCount > MAX_SHOT_REF_IMAGES &&
              "：超出上限，请在角色节点里减少勾选"}
          </p>
        )}
      </div>

      <ShotLinkedImages
        shotNodeId={shotNodeId}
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
        onUpdateEdgeFrameAnchor={onUpdateEdgeFrameAnchor}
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
      </div>

      <ShotRefineBar
        compact
        disabled={!textModelConfigured}
        hideImageTarget={shot.mode === "ref2va"}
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

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Seed</Label>
            <span className="text-[10px] text-muted-foreground">
              {shot.seedLocked ? "已锁定" : "重渲自动换新"}
            </span>
          </div>
          <div className="flex gap-1">
            <Input
              type="number"
              value={seedStr}
              onChange={(e) => setSeedStr(e.target.value)}
              onBlur={commitSeed}
              className="h-8 font-mono text-xs"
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

        <div className="space-y-1.5">
          <Label className="text-xs">帧数覆盖 (length)</Label>
          <Input
            type="number"
            value={lengthStr}
            onChange={(e) => setLengthStr(e.target.value)}
            onBlur={commitLength}
            placeholder={`继承 ${resolved.length}`}
            className="h-8 font-mono text-xs"
          />
        </div>
      </div>

      <Separator />

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium">最终 Prompt 预览</span>
          <Badge variant="outline" className="font-mono text-[10px]">
            {resolved.width}×{resolved.height} · {resolved.length}f ·{" "}
            {resolved.steps}步 · {resolved.gpu}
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
