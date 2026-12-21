import { useEffect, useRef, useState } from "react";
import {
  durationSecToFrames,
  type Character,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import {
  Check,
  Copy,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Plus,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { extractFirstImageFileFromClipboard } from "@/lib/characterSheet";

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
  onUpdate: (patch: Partial<StoryboardShotPlan>) => void;
  onCopyPrompt: () => void;
  onCopyImages: () => void;
  onUploadImage: (file: File) => Promise<void>;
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
  onUpdate,
  onCopyPrompt,
  onCopyImages,
  onUploadImage,
}: StoryboardShotCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(shot.title);
  const [durationStr, setDurationStr] = useState(String(shot.durationSec));
  const [imagePrompt, setImagePrompt] = useState(shot.imagePrompt);
  const [videoPrompt, setVideoPrompt] = useState(shot.videoPrompt);
  const [editingChars, setEditingChars] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    setTitle(shot.title);
    setDurationStr(String(shot.durationSec));
    setImagePrompt(shot.imagePrompt);
    setVideoPrompt(shot.videoPrompt);
  }, [shot.id, shot.title, shot.durationSec, shot.imagePrompt, shot.videoPrompt]);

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
          {shot.syncedShotId && (
            <Badge
              variant="outline"
              className="border-emerald-500/40 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
            >
              已同步画布
            </Badge>
          )}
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

          {hasCharacterImages && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={copyingImages}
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
        </div>
      </div>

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

      <div className="grid gap-3 md:grid-cols-[200px_1fr]">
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
              if (!uploading) fileInputRef.current?.click();
            }}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && !uploading) {
                e.preventDefault();
                fileInputRef.current?.click();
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
                    <Upload className="size-3" />
                    点击/粘贴替换首帧图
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
          <p className="text-[10px] text-muted-foreground">
            {shot.imageAssetUrl
              ? "已绑定首帧图（同步画布后自动 i2v）"
              : "支持单张上传、选中 Ctrl+V 粘贴，或点上方批量上传"}
          </p>
        </div>

        {/* Prompts */}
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
              Colab 视频动作 Prompt（动态运镜 / 表演）
            </Label>
            <Textarea
              rows={4}
              value={videoPrompt}
              onChange={(e) => setVideoPrompt(e.target.value)}
              onBlur={commitVideoPrompt}
              className="text-xs leading-relaxed"
              placeholder="运镜、人物动作、表情变化、音效台词..."
            />
          </div>
        </div>
      </div>
    </div>
  );
}
