import { useEffect, useRef, useState } from "react";
import {
  MAX_SHOT_REF_IMAGES,
  durationSecToFrames,
  type Character,
  type ShotRefineTarget,
  type StoryboardShotMode,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
  ZoomIn,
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
import { extractFirstImageFileFromClipboard } from "@/lib/characterSheet";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";

interface StoryboardShotCardProps {
  shot: StoryboardShotPlan;
  fps: number;
  allCharacters: Character[];
  charactersById: ReadonlyMap<string, Character>;
  uploading: boolean;
  copiedPrompt: boolean;
  copiedImages: boolean;
  copyingImages: boolean;
  hasCharacterImages: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  textModelConfigured?: boolean;
  onRefine?: (target: ShotRefineTarget, instruction: string) => Promise<void>;
  onUpdate: (patch: Partial<StoryboardShotPlan>) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
  onCopyPrompt: () => void;
  onCopyImages: () => void;
  onUploadImage: (file: File) => Promise<void>;
  onPreviewImage: (image: StoryboardPreviewImage) => void;
}

export function StoryboardShotCard({
  shot,
  fps,
  allCharacters,
  charactersById,
  uploading,
  copiedPrompt,
  copiedImages,
  copyingImages,
  hasCharacterImages,
  canMoveUp,
  canMoveDown,
  textModelConfigured = true,
  onRefine,
  onUpdate,
  onMoveUp,
  onMoveDown,
  onDelete,
  onCopyPrompt,
  onCopyImages,
  onUploadImage,
  onPreviewImage,
}: StoryboardShotCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(shot.title);
  const [durationStr, setDurationStr] = useState(String(shot.durationSec));
  const [imagePrompt, setImagePrompt] = useState(shot.imagePrompt);
  const [videoPrompt, setVideoPrompt] = useState(shot.videoPrompt);
  const [subtitle, setSubtitle] = useState(shot.subtitle ?? "");
  const [editingChars, setEditingChars] = useState(false);
  const [colabPromptOpen, setColabPromptOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const shotMode: StoryboardShotMode = shot.mode ?? "i2v";
  const isRef2va = shotMode === "ref2va";

  useEffect(() => {
    setTitle(shot.title);
    setDurationStr(String(shot.durationSec));
    setImagePrompt(shot.imagePrompt);
    setVideoPrompt(shot.videoPrompt);
    setSubtitle(shot.subtitle ?? "");
  }, [
    shot.id,
    shot.title,
    shot.durationSec,
    shot.imagePrompt,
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

  const commitImagePrompt = () => {
    if (imagePrompt !== shot.imagePrompt) {
      onUpdate({ imagePrompt });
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

  const toggleCharacter = (characterId: string) => {
    const exists = shot.characterIds.includes(characterId);
    const nextIds = exists
      ? shot.characterIds.filter((id) => id !== characterId)
      : [...shot.characterIds, characterId];
    onUpdate({ characterIds: nextIds });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void onUploadImage(file);
  };

  const handleSlotPaste = (e: React.ClipboardEvent) => {
    if (uploading) return;
    const file = extractFirstImageFileFromClipboard(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    void onUploadImage(file);
  };

  const handleSlotDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (uploading) return;
    const file = Array.from(e.dataTransfer.files).find((f) =>
      f.type.startsWith("image/")
    );
    if (file) {
      void onUploadImage(file);
    }
  };

  return (
    <div className="flex flex-col rounded-xl border bg-card p-2.5 shadow-xs space-y-2">
      {/* Row 1: Order, Title, Duration, Mode, Reorder/Delete */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge
          variant="secondary"
          className="h-5 shrink-0 px-1.5 font-mono text-[10px]"
        >
          镜 {shot.order}
        </Badge>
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

      {/* Row 2: Characters + Quick Copy Actions */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {shot.characterIds.map((id) => {
            const ch = charactersById.get(id);
            if (!ch) return null;
            return (
              <Badge
                key={id}
                variant="outline"
                className="h-5 gap-0.5 px-1.5 pr-0.5 text-[10px]"
              >
                <span>{ch.name}</span>
                <button
                  type="button"
                  onClick={() => toggleCharacter(id)}
                  className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title={`移除 ${ch.name}`}
                >
                  <X className="size-2.5" />
                </button>
              </Badge>
            );
          })}

          {allCharacters.length > 0 && (
            <Button
              type="button"
              variant={editingChars ? "secondary" : "ghost"}
              size="sm"
              className="h-5.5 gap-0.5 px-1.5 text-[10px] text-muted-foreground"
              onClick={() => setEditingChars((v) => !v)}
            >
              <Plus className="size-2.5" />
              人物
            </Button>
          )}
        </div>

        {!isRef2va && (
          <div className="flex items-center gap-1">
            {hasCharacterImages && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={copyingImages}
                title="复制本镜人物图到剪贴板"
                className="h-6 gap-1 px-2 text-[10px]"
                onClick={onCopyImages}
              >
                {copyingImages ? (
                  <Loader2 className="size-2.5 animate-spin" />
                ) : copiedImages ? (
                  <Check className="size-2.5 text-emerald-600" />
                ) : (
                  <ImageIcon className="size-2.5" />
                )}
                {copiedImages ? "已复制" : "人物图"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 gap-1 px-2 text-[10px]"
              onClick={onCopyPrompt}
            >
              {copiedPrompt ? (
                <>
                  <Check className="size-2.5 text-emerald-600" />
                  已复制
                </>
              ) : (
                <>
                  <Copy className="size-2.5" />
                  Prompt
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      {editingChars && allCharacters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 rounded-md border bg-muted/30 px-2 py-1.5">
          <span className="mr-1 text-[10px] text-muted-foreground">
            出场人物：
          </span>
          {allCharacters.map((ch) => {
            const active = shot.characterIds.includes(ch.id);
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => toggleCharacter(ch.id)}
                className={`rounded border px-1.5 py-0.5 text-[10px] transition ${
                  active
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "bg-background text-muted-foreground hover:bg-muted"
                }`}
              >
                {active ? "✓ " : "+ "}
                {ch.name}
              </button>
            );
          })}
        </div>
      )}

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
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-[164px_1fr]">
            {/* Keyframe image slot */}
            <div className="space-y-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileChange}
              />
              <div
                role="button"
                tabIndex={uploading ? -1 : 0}
                onClick={() => {
                  if (uploading) return;
                  if (shot.imageAssetUrl) {
                    onPreviewImage({
                      url: shot.imageAssetUrl,
                      title: `镜 ${shot.order}：${shot.title}`,
                      subtitle: "首帧图",
                    });
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !uploading) {
                    e.preventDefault();
                    if (shot.imageAssetUrl) {
                      onPreviewImage({
                        url: shot.imageAssetUrl,
                        title: `镜 ${shot.order}：${shot.title}`,
                        subtitle: "首帧图",
                      });
                    } else {
                      fileInputRef.current?.click();
                    }
                  }
                }}
                onPaste={handleSlotPaste}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!uploading && !isDragging) setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setIsDragging(false);
                  }
                }}
                onDrop={handleSlotDrop}
                className={`group relative flex aspect-video w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed text-xs text-muted-foreground transition focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                  isDragging
                    ? "border-primary bg-primary/10 text-primary"
                    : "bg-muted/40 hover:border-primary/60 hover:bg-muted/70"
                }`}
              >
                {uploading ? (
                  <div className="flex flex-col items-center gap-1">
                    <Loader2 className="size-4 animate-spin text-primary" />
                    <span className="text-[10px]">上传中...</span>
                  </div>
                ) : shot.imageAssetUrl ? (
                  <>
                    <img
                      src={shot.imageAssetUrl}
                      alt={shot.title}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                      <span className="flex items-center gap-1 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                        <ZoomIn className="size-3" />
                        放大
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-1 px-2 text-center">
                    <ImagePlus className="size-4 opacity-60" />
                    <span className="text-[10px]">点击/拖拽/粘贴首帧</span>
                  </div>
                )}
              </div>

              {shot.imageAssetUrl ? (
                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>Ctrl+V 可替换</span>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground hover:text-primary"
                  >
                    <Upload className="size-2.5" />
                    替换
                  </button>
                </div>
              ) : null}
            </div>

            {/* Gemini Image Prompt */}
            <div className="flex min-w-0 flex-col space-y-1">
              <Label className="flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-300">
                <Sparkles className="size-3" />
                Gemini 首帧图 Prompt
              </Label>
              <Textarea
                rows={4}
                value={imagePrompt}
                onChange={(e) => setImagePrompt(e.target.value)}
                onBlur={commitImagePrompt}
                className="min-h-[82px] flex-1 text-xs leading-snug"
                placeholder="静态构图、角色外观、场景光线..."
              />
            </div>
          </div>

          {/* Subtitle (supports multi-line [0.2-3.8] timestamps) */}
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">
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

          {/* Collapsible Colab Video Prompt */}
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
        </div>
      )}
    </div>
  );
}
