import { useEffect, useState } from "react";
import {
  MAX_SHOT_REF_IMAGES,
  compareFrameAnchorRoles,
  durationSecToFrames,
  resolveShotKeyframes,
  type Character,
  type FrameAnchorRole,
  type ProjectAsset,
  type ShotRefineTarget,
  type StoryboardShotMode,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import {
  ArrowDown,
  ArrowUp,
  Captions,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Link2,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { ShotRefineBar } from "@/components/shared/ShotRefineBar";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";
import { StoryboardKeyframeThumb } from "./StoryboardKeyframeSlot";
import { StoryboardShotRefsRow } from "./StoryboardShotRefsRow";

interface StoryboardShotCardProps {
  shot: StoryboardShotPlan;
  fps: number;
  targetAspect?: { width: number; height: number };
  allCharacters: Character[];
  charactersById: ReadonlyMap<string, Character>;
  allProjectAssets?: ProjectAsset[];
  projectAssetsById?: ReadonlyMap<string, ProjectAsset>;
  uploadingFrameKey: string | null;
  copiedKey: string | null;
  copiedImages: boolean;
  copyingImages: boolean;
  hasCharacterImages: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  textModelConfigured?: boolean;
  layout?: "grid" | "list";
  onRefine?: (target: ShotRefineTarget, instruction: string) => Promise<void>;
  onUpdate: (patch: Partial<StoryboardShotPlan>) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
  onCopyPrompt: (frameRole?: FrameAnchorRole) => void;
  onCopyImages: () => void;
  onUploadImage: (
    file: File,
    frameRole: FrameAnchorRole,
    framePosition?: number,
    options?: { isPaste?: boolean }
  ) => Promise<void>;
  onClearImage: (frameRole: FrameAnchorRole) => void;
  onPreviewImage: (image: StoryboardPreviewImage) => void;
}

export function StoryboardShotCard({
  shot,
  fps,
  targetAspect,
  allCharacters,
  charactersById,
  allProjectAssets = [],
  projectAssetsById,
  uploadingFrameKey,
  copiedKey,
  copiedImages,
  copyingImages,
  hasCharacterImages,
  canMoveUp,
  canMoveDown,
  textModelConfigured = true,
  layout = "grid",
  onRefine,
  onUpdate,
  onMoveUp,
  onMoveDown,
  onDelete,
  onCopyPrompt,
  onCopyImages,
  onUploadImage,
  onClearImage,
  onPreviewImage,
}: StoryboardShotCardProps) {
  const [title, setTitle] = useState(shot.title);
  const [durationStr, setDurationStr] = useState(String(shot.durationSec));
  const [videoPrompt, setVideoPrompt] = useState(shot.videoPrompt);
  const [subtitle, setSubtitle] = useState(shot.subtitle ?? "");
  const [colabPromptOpen, setColabPromptOpen] = useState(true);

  const toggleProjectAsset = (assetId: string) => {
    const cur = shot.projectAssetIds ?? [];
    const next = cur.includes(assetId)
      ? cur.filter((x) => x !== assetId)
      : [...cur, assetId];
    onUpdate({ projectAssetIds: next });
  };

  const shotMode: StoryboardShotMode = shot.mode ?? "i2v";
  const isRef2va = shotMode === "ref2va";
  const keyframes = resolveShotKeyframes(shot);
  const hasMiddleFrame = keyframes.some((k) => k.role === "middle");
  const hasLastFrame = keyframes.some((k) => k.role === "last");
  const copiedPrompt = copiedKey === shot.id;

  useEffect(() => {
    setTitle(shot.title);
    setDurationStr(String(shot.durationSec));
    setVideoPrompt(shot.videoPrompt);
    setSubtitle(shot.subtitle ?? "");
  }, [
    shot.id,
    shot.title,
    shot.durationSec,
    shot.videoPrompt,
    shot.subtitle,
  ]);

  const parsedDuration = Number.parseFloat(durationStr);
  const frames = durationSecToFrames(
    Number.isFinite(parsedDuration) && parsedDuration > 0
      ? parsedDuration
      : shot.durationSec,
    fps
  );

  const commitTitle = () => {
    const trimmed = title.trim();
    if (trimmed && trimmed !== shot.title) {
      onUpdate({ title: trimmed });
    }
  };

  const commitDuration = () => {
    const val = Number.parseFloat(durationStr);
    if (Number.isFinite(val) && val > 0 && val !== shot.durationSec) {
      onUpdate({ durationSec: Math.round(val * 10) / 10 });
    }
  };

  const commitVideoPrompt = () => {
    if (videoPrompt !== shot.videoPrompt) {
      onUpdate({ videoPrompt });
    }
  };

  const commitSubtitle = () => {
    if (subtitle !== (shot.subtitle ?? "")) {
      onUpdate({ subtitle });
    }
  };

  const handleUpdateKeyframePrompt = (
    role: FrameAnchorRole,
    nextPrompt: string
  ) => {
    const nextKeyframes = keyframes.map((kf) =>
      kf.role === role ? { ...kf, prompt: nextPrompt } : kf
    );
    onUpdate({
      keyframes: nextKeyframes,
      ...(role === "first" ? { imagePrompt: nextPrompt } : {}),
    });
  };

  const handleUpdateMiddlePosition = (position: number) => {
    const nextKeyframes = keyframes.map((kf) =>
      kf.role === "middle" ? { ...kf, position } : kf
    );
    onUpdate({ keyframes: nextKeyframes });
  };

  const handleAddKeyframe = (role: "middle" | "last") => {
    if (keyframes.some((k) => k.role === role)) return;
    const nextKeyframes = [
      ...keyframes,
      role === "middle"
        ? { role: "middle" as const, position: 50, prompt: "" }
        : { role: "last" as const, prompt: "" },
    ].sort(compareFrameAnchorRoles);
    onUpdate({ keyframes: nextKeyframes });
  };

  const handleRemoveKeyframe = (role: "middle" | "last") => {
    const nextKeyframes = keyframes.filter((k) => k.role !== role);
    onUpdate({ keyframes: nextKeyframes });
  };

  const toggleCharacter = (characterId: string) => {
    const exists = shot.characterIds.includes(characterId);
    const nextIds = exists
      ? shot.characterIds.filter((id) => id !== characterId)
      : [...shot.characterIds, characterId];
    onUpdate({ characterIds: nextIds });
  };

  return (
    <div className="flex flex-col space-y-2 rounded-xl border bg-card p-2.5 shadow-xs">
      {/* Row 1: Order, Title, Duration, Mode, Reorder/Delete */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge
          variant="secondary"
          className="h-5 shrink-0 px-1.5 font-mono text-[10px]"
        >
          镜 {shot.order}
        </Badge>
        {shot.order > 1 && (
          <button
            type="button"
            onClick={() =>
              onUpdate({ continueFromPrev: !shot.continueFromPrev })
            }
            title={
              shot.continueFromPrev
                ? "已开启接力长镜（承接上一镜尾帧，拼接强制 0s 硬切），点击取消"
                : "点击标记为承接上一镜的接力长镜"
            }
            className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-1.5 text-[10px] font-medium transition-colors ${
              shot.continueFromPrev
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
            }`}
          >
            <Link2 className="size-2.5" />
            {shot.continueFromPrev ? "承接上镜" : "接力"}
          </button>
        )}
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          className="h-6.5 min-w-[110px] flex-1 px-2 text-xs font-medium"
          placeholder="镜头标题"
        />
        <div className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
          <Input
            type="number"
            step="0.5"
            min="1"
            value={durationStr}
            onChange={(e) => setDurationStr(e.target.value)}
            onBlur={commitDuration}
            className="h-6.5 w-13 px-1.5 font-mono text-xs"
          />
          <span className="text-[10px]" title={`${frames} 帧`}>
            s
          </span>
        </div>
        <Select
          value={shotMode}
          onValueChange={(value) => {
            if (value) onUpdate({ mode: value as StoryboardShotMode });
          }}
        >
          <SelectTrigger className="h-6.5 w-[86px] shrink-0 px-2 text-[11px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="i2v">i2v</SelectItem>
            <SelectItem value="ref2va">ref2va</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={!canMoveUp}
            title="上移镜头"
            className="size-6 text-muted-foreground"
            onClick={onMoveUp}
          >
            <ArrowUp className="size-3" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={!canMoveDown}
            title="下移镜头"
            className="size-6 text-muted-foreground"
            onClick={onMoveDown}
          >
            <ArrowDown className="size-3" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="删除镜头（同步移除画布节点）"
            className="size-6 text-muted-foreground hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 className="size-3" />
          </Button>
        </div>
      </div>

      {/* Row 2: Characters, Assets & Quick Copy Actions */}
      <StoryboardShotRefsRow
        characterIds={shot.characterIds}
        projectAssetIds={shot.projectAssetIds ?? []}
        allCharacters={allCharacters}
        charactersById={charactersById}
        allProjectAssets={allProjectAssets}
        projectAssetsById={projectAssetsById}
        isRef2va={isRef2va}
        keyframeCount={keyframes.length}
        copiedPrompt={copiedPrompt}
        copiedImages={copiedImages}
        copyingImages={copyingImages}
        hasCharacterImages={hasCharacterImages}
        onToggleCharacter={toggleCharacter}
        onToggleProjectAsset={toggleProjectAsset}
        onCopyPrompt={() => onCopyPrompt()}
        onCopyImages={onCopyImages}
      />

      {isRef2va ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-violet-500/25 bg-violet-500/8 px-2 py-1.5 text-[10px] text-violet-700 dark:text-violet-300">
            <Users className="size-3 shrink-0" />
            <span>ref2va 角色参考直出（无需首帧图）</span>
            {shot.characterIds.length === 0 && (
              <span className="font-medium text-destructive">
                · 请至少关联 1 位角色
              </span>
            )}
            {shot.characterIds.length > MAX_SHOT_REF_IMAGES && (
              <span className="font-medium text-destructive">
                · 超过 {MAX_SHOT_REF_IMAGES} 人上限
              </span>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] text-violet-700 dark:text-violet-300">
              <Clapperboard className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
              Colab 视频 Prompt（ref2va）
            </Label>
            <Textarea
              rows={3}
              value={videoPrompt}
              onChange={(e) => setVideoPrompt(e.target.value)}
              onBlur={commitVideoPrompt}
              className="text-xs leading-snug"
              placeholder="场景环境、景别光线、运镜动作、现场音效；对白写成 <d>[Chinese] 原话</d>..."
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">
              <Captions className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              台词字幕（长镜可多行带时间戳：[0.2-3.8] 第一句）
            </Label>
            <Textarea
              rows={2}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              onBlur={commitSubtitle}
              className="min-h-10 text-xs leading-snug"
              placeholder="无对白留空；长镜支持多行 [0.2-3.8] 台词"
            />
          </div>
          {onRefine && (
            <ShotRefineBar
              compact
              hideImageTarget
              disabled={!textModelConfigured}
              onRefine={onRefine}
            />
          )}
        </div>
      ) : (
        <div
          className={
            layout === "list"
              ? "grid grid-cols-1 gap-3 md:grid-cols-[auto_1fr]"
              : "space-y-2"
          }
        >
          {/* Keyframe image thumbnails row */}
          <div className="flex flex-wrap items-start gap-2">
            {keyframes.map((kf) => {
              const slotKey = `${shot.id}::${kf.role}`;
              return (
                <StoryboardKeyframeThumb
                  key={kf.role}
                  shotId={shot.id}
                  shotOrder={shot.order}
                  shotTitle={shot.title}
                  keyframe={kf}
                  autoHandoffFirst={
                    Boolean(shot.continueFromPrev) &&
                    shot.order > 1 &&
                    kf.role === "first"
                  }
                  targetAspect={targetAspect}
                  showCopySingle={keyframes.length > 1}
                  copiedSingle={copiedKey === slotKey}
                  uploading={uploadingFrameKey === slotKey}
                  onChangePrompt={(p) => handleUpdateKeyframePrompt(kf.role, p)}
                  onCopySinglePrompt={() => onCopyPrompt(kf.role)}
                  onChangePosition={
                    kf.role === "middle"
                      ? handleUpdateMiddlePosition
                      : undefined
                  }
                  onRemoveFrame={
                    kf.role === "middle" || kf.role === "last"
                      ? () => handleRemoveKeyframe(kf.role as "middle" | "last")
                      : undefined
                  }
                  onUploadImage={(file, options) =>
                    onUploadImage(file, kf.role, kf.position, options)
                  }
                  onClearImage={() => onClearImage(kf.role)}
                  onPreviewImage={onPreviewImage}
                />
              );
            })}

            {(!hasMiddleFrame || !hasLastFrame) && (
              <div className="flex flex-col gap-1 pt-5">
                {!hasMiddleFrame && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 justify-start gap-1 px-2 text-[10px] text-muted-foreground hover:text-foreground"
                    onClick={() => handleAddKeyframe("middle")}
                  >
                    <Plus className="size-2.5" />
                    添加中间帧
                  </Button>
                )}
                {!hasLastFrame && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 justify-start gap-1 px-2 text-[10px] text-muted-foreground hover:text-foreground"
                    onClick={() => handleAddKeyframe("last")}
                  >
                    <Plus className="size-2.5" />
                    添加尾帧
                  </Button>
                )}
              </div>
            )}
          </div>

          <div className="min-w-0 space-y-2">
            {/* Shot Video Prompt (open by default, collapsible) */}
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setColabPromptOpen((v) => !v)}
                className="flex w-full items-center gap-1.5 rounded-md border bg-muted/25 px-2 py-1 text-left text-[11px] transition hover:bg-muted/50"
              >
                {colabPromptOpen ? (
                  <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
                )}
                <Clapperboard className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
                <span className="shrink-0 font-medium text-violet-700 dark:text-violet-300">
                  Colab 视频动作 Prompt
                </span>
                {!colabPromptOpen && videoPrompt.trim() && (
                  <span className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground">
                    {videoPrompt.trim()}
                  </span>
                )}
              </button>
              {colabPromptOpen && (
                <Textarea
                  rows={3}
                  value={videoPrompt}
                  onChange={(e) => setVideoPrompt(e.target.value)}
                  onBlur={commitVideoPrompt}
                  className="text-xs leading-snug"
                  placeholder="运镜、人物动作、表情变化、现场音效；对白写成 <d>[Chinese] 原话</d>..."
                />
              )}
            </div>

            {/* Subtitle (supports multi-line [0.2-3.8] timestamps) */}
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">
                <Captions className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                台词字幕（长镜可多行带时间戳：[0.2-3.8] 第一句）
              </Label>
              <Textarea
                rows={2}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                onBlur={commitSubtitle}
                className="min-h-10 text-xs leading-snug"
                placeholder="与原话台词一致；无对白留空；长镜可写 [0.2-3.8] 第一句"
              />
            </div>

            {onRefine && (
              <ShotRefineBar
                compact
                disabled={!textModelConfigured}
                onRefine={onRefine}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
