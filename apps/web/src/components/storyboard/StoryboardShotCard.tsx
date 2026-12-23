import { useEffect, useRef, useState } from "react";
import {
  MAX_SHOT_REF_IMAGES,
  durationSecToFrames,
  getShotPortraitOverrides,
  resolveCharacterStyling,
  type Character,
  type CharacterStyling,
  type ProjectCastMember,
  type StoryboardShotMode,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import {
  ArrowDown,
  ArrowUp,
  Check,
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
import { extractFirstImageFileFromClipboard } from "@/lib/characterSheet";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";

interface StoryboardShotCardProps {
  shot: StoryboardShotPlan;
  fps: number;
  allCharacters: Character[];
  charactersById: ReadonlyMap<string, Character>;
  projectCast?: readonly ProjectCastMember[];
  episodeStylingMap?: Readonly<Record<string, CharacterStyling>>;
  uploading: boolean;
  copiedPrompt: boolean;
  copiedImages: boolean;
  copyingImages: boolean;
  hasCharacterImages: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onUpdate: (patch: Partial<StoryboardShotPlan>) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
  onCopyPrompt: () => void;
  onCopyImages: () => void;
  onUploadImage: (file: File) => Promise<void>;
  onPreviewImage: (image: StoryboardPreviewImage) => void;
}

function getPortraitLabel(
  character: Character,
  imageId: string,
  idx: number
): string {
  const img = character.images.find((i) => i.id === imageId);
  return img?.label?.trim() || `定妆照 ${idx + 1}`;
}

export function StoryboardShotCard({
  shot,
  fps,
  allCharacters,
  charactersById,
  projectCast,
  episodeStylingMap,
  uploading,
  copiedPrompt,
  copiedImages,
  copyingImages,
  hasCharacterImages,
  canMoveUp,
  canMoveDown,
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
  const [isDragging, setIsDragging] = useState(false);

  const shotMode: StoryboardShotMode = shot.mode ?? "i2v";
  const isRef2va = shotMode === "ref2va";
  const shotOverrides = getShotPortraitOverrides(shot);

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
    if (exists && shotOverrides[characterId]) {
      const nextOverrides = { ...shotOverrides };
      delete nextOverrides[characterId];
      onUpdate({
        characterIds: nextIds,
        characterPortraitOverrides: nextOverrides,
        characterOutfitOverrides: undefined,
      });
    } else {
      onUpdate({ characterIds: nextIds });
    }
  };

  const setCharacterPortraitOverride = (
    characterId: string,
    portraitImageId: string
  ) => {
    const nextOverrides = { ...shotOverrides };
    if (portraitImageId) {
      nextOverrides[characterId] = portraitImageId;
    } else {
      delete nextOverrides[characterId];
    }
    onUpdate({
      characterPortraitOverrides: nextOverrides,
      characterOutfitOverrides: undefined,
    });
  };

  const castByCharId = new Map(
    (projectCast ?? []).map((m) => [m.characterId, m])
  );
  const charsWithMultiplePortraits = shot.characterIds
    .map((id) => charactersById.get(id))
    .filter((ch): ch is Character =>
      Boolean(ch && ch.images.filter((i) => i.kind === "portrait").length > 1)
    );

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
    <div className="rounded-xl border bg-card p-3.5 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Badge variant="secondary" className="shrink-0 font-mono text-[11px]">
            镜 {shot.order}
          </Badge>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            className="h-7 max-w-[220px] text-xs font-medium"
            placeholder="镜头标题"
          />
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Input
              type="number"
              step="0.5"
              min="1"
              value={durationStr}
              onChange={(e) => setDurationStr(e.target.value)}
              onBlur={commitDuration}
              className="h-7 w-16 font-mono text-xs"
            />
            <span>秒</span>
            <span className="font-mono text-[10px] opacity-75">
              ({frames}f)
            </span>
          </div>
          <Select
            value={shotMode}
            onValueChange={(value) => {
              if (value) onUpdate({ mode: value as StoryboardShotMode });
            }}
          >
            <SelectTrigger className="h-7 w-[132px] text-[11px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="i2v">i2v · 首帧图</SelectItem>
              <SelectItem value="ref2va">ref2va · 角色参考</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex items-center gap-0.5">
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

        <div className="flex flex-wrap items-center gap-1.5">
          {shot.characterIds.map((id) => {
            const ch = charactersById.get(id);
            if (!ch) return null;
            return (
              <Badge
                key={id}
                variant="outline"
                className="gap-1 pr-1 text-[10px]"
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
              className="h-7 gap-1 px-2 text-[11px]"
              onClick={() => setEditingChars((v) => !v)}
            >
              <Plus className="size-3" />
              关联人物
            </Button>
          )}

          {!isRef2va && hasCharacterImages && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={copyingImages}
              title="多张人物图作为独立文件一次复制，Ctrl+V 可一次粘贴多张"
              className="h-7 gap-1 px-2 text-[11px]"
              onClick={onCopyImages}
            >
              {copyingImages ? (
                <Loader2 className="size-3 animate-spin" />
              ) : copiedImages ? (
                <Check className="size-3 text-emerald-600" />
              ) : (
                <ImageIcon className="size-3" />
              )}
              {copiedImages ? "已复制人物图" : "复制本镜人物图"}
            </Button>
          )}

          {!isRef2va && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2 text-[11px]"
              onClick={onCopyPrompt}
            >
              {copiedPrompt ? (
                <>
                  <Check className="size-3 text-emerald-600" />
                  已复制 Prompt
                </>
              ) : (
                <>
                  <Copy className="size-3" />
                  复制本镜 Prompt
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {charsWithMultiplePortraits.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 px-2.5 py-1.5 text-[11px]">
          <span className="flex items-center gap-1 text-muted-foreground">
            <ImageIcon className="size-3" />
            单镜定妆
          </span>
          {charsWithMultiplePortraits.map((ch) => {
            const portraits = ch.images.filter((i) => i.kind === "portrait");
            const inherited = resolveCharacterStyling(ch, {
              projectCast: castByCharId.get(ch.id),
              episodeStyling: episodeStylingMap?.[ch.id],
            });
            const overrideId = shotOverrides[ch.id] ?? "";
            const inheritedName = inherited.portraitImage
              ? getPortraitLabel(ch, inherited.portraitImage.id, 0)
              : "默认";
            return (
              <div key={ch.id} className="flex items-center gap-1">
                <span className="font-medium">{ch.name}：</span>
                <select
                  value={overrideId}
                  onChange={(e) =>
                    setCharacterPortraitOverride(ch.id, e.target.value)
                  }
                  className={`h-5 max-w-[140px] rounded border px-1 text-[10px] ${
                    overrideId
                      ? "border-primary/60 bg-primary/10 font-medium text-primary"
                      : "bg-background text-muted-foreground"
                  }`}
                >
                  <option value="">跟随本集（{inheritedName}）</option>
                  {portraits.map((img, idx) => (
                    <option key={img.id} value={img.id}>
                      {getPortraitLabel(ch, img.id, idx)}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      )}

      {editingChars && allCharacters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/30 px-2.5 py-2">
          <span className="mr-1 text-[11px] text-muted-foreground">
            勾选本镜出场人物：
          </span>
          {allCharacters.map((ch) => {
            const active = shot.characterIds.includes(ch.id);
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => toggleCharacter(ch.id)}
                className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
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
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-violet-500/25 bg-violet-500/8 px-3 py-2 text-[11px] text-violet-700 dark:text-violet-300">
            <Users className="size-3.5 shrink-0" />
            <span>
              ref2va 角色参考直出（无需 Gemini 首帧图，同步画布时自动连角色节点，默认 4 步 Turbo）
            </span>
            {shot.characterIds.length === 0 && (
              <span className="font-medium text-destructive">
                · 请至少关联 1 位出场角色
              </span>
            )}
            {shot.characterIds.length > MAX_SHOT_REF_IMAGES && (
              <span className="font-medium text-destructive">
                · 角色数超过 {MAX_SHOT_REF_IMAGES} 人上限，请精简或改用 i2v
              </span>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] text-violet-700 dark:text-violet-300">
              Colab 视频 Prompt（ref2va：需自包含场景、景别、光线、动作、原话台词与音效）
            </Label>
            <Textarea
              rows={4}
              value={videoPrompt}
              onChange={(e) => setVideoPrompt(e.target.value)}
              onBlur={commitVideoPrompt}
              className="text-xs leading-relaxed"
              placeholder="场景环境、景别光线、运镜动作、现场音效；对白写成 <d>[Chinese] 原话</d>..."
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">
              本镜台词字幕（同步到画布分镜字幕）
            </Label>
            <Input
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              onBlur={commitSubtitle}
              className="h-7 text-xs"
              placeholder="与原话台词一致；无对白镜头留空"
            />
          </div>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-[240px_1fr]">
          {/* Keyframe image slot */}
          <div className="space-y-1.5">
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
                  <span className="text-[11px]">上传中...</span>
                </div>
              ) : shot.imageAssetUrl ? (
                <>
                  <img
                    src={shot.imageAssetUrl}
                    alt={shot.title}
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                    <span className="flex items-center gap-1 rounded bg-background/90 px-2 py-1 text-[11px] font-medium text-foreground">
                      <ZoomIn className="size-3" />
                      点击放大查看
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center gap-1 px-2 text-center">
                  <ImagePlus className="size-5 opacity-60" />
                  <span className="text-[11px]">点击、拖拽或粘贴首帧图</span>
                </div>
              )}
            </div>

            {shot.imageAssetUrl ? (
              <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                <span>支持拖拽或选中 Ctrl+V 替换</span>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground hover:text-primary"
                >
                  <Upload className="size-2.5" />
                  替换首帧图
                </button>
              </div>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                支持单张上传、选中 Ctrl+V 粘贴，或点上方批量上传
              </p>
            )}
          </div>

          {/* Prompts + Subtitle */}
          <div className="space-y-2.5">
            <div className="grid gap-2.5 lg:grid-cols-2">
              <div className="space-y-1">
                <Label className="flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-300">
                  <Sparkles className="size-3" />
                  Gemini 首帧图 Prompt（静态画面）
                </Label>
                <Textarea
                  rows={4}
                  value={imagePrompt}
                  onChange={(e) => setImagePrompt(e.target.value)}
                  onBlur={commitImagePrompt}
                  className="text-xs leading-relaxed"
                  placeholder="静态构图、角色外观、场景光线..."
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-violet-700 dark:text-violet-300">
                  Colab 视频动作 Prompt（动态运镜 / 原话台词与音效）
                </Label>
                <Textarea
                  rows={4}
                  value={videoPrompt}
                  onChange={(e) => setVideoPrompt(e.target.value)}
                  onBlur={commitVideoPrompt}
                  className="text-xs leading-relaxed"
                  placeholder="运镜、人物动作、表情变化、现场音效；对白写成 <d>[Chinese] 原话</d>..."
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">
                本镜台词字幕（同步到画布分镜字幕）
              </Label>
              <Input
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                onBlur={commitSubtitle}
                className="h-7 text-xs"
                placeholder="与原话台词一致；无对白镜头留空"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
