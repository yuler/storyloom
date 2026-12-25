import { useEffect, useId, useRef, useState } from "react";
import {
  clampMiddleFramePosition,
  describeAspectRatio,
  formatFrameAnchorLabel,
  type StoryboardShotKeyframe,
} from "@storyloom/shared";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { extractFirstImageFileFromClipboard } from "@/lib/characterSheet";
import { deferPasteWithUndo } from "@/lib/deferredPaste";
import {
  getCachedMediaDimensions,
  setCachedMediaDimensions,
  type MediaDimensions,
} from "@/lib/mediaDimensions";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";

interface StoryboardKeyframeSlotProps {
  shotOrder: number;
  shotTitle: string;
  keyframe: StoryboardShotKeyframe;
  targetAspect?: { width: number; height: number };
  showCopySingle: boolean;
  copiedSingle: boolean;
  uploading: boolean;
  onChangePrompt: (prompt: string) => void;
  onChangePosition?: (position: number) => void;
  onRemoveFrame?: () => void;
  onCopySinglePrompt?: () => void;
  onUploadImage: (file: File) => Promise<void>;
  onClearImage?: () => void;
  onPreviewImage: (image: StoryboardPreviewImage) => void;
}

export function StoryboardKeyframeSlot({
  shotOrder,
  shotTitle,
  keyframe,
  targetAspect,
  showCopySingle,
  copiedSingle,
  uploading,
  onChangePrompt,
  onChangePosition,
  onRemoveFrame,
  onCopySinglePrompt,
  onUploadImage,
  onClearImage,
  onPreviewImage,
}: StoryboardKeyframeSlotProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState(keyframe.prompt);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [posStr, setPosStr] = useState(String(keyframe.position ?? 50));
  const [isDragging, setIsDragging] = useState(false);
  const [mediaDims, setMediaDims] = useState<
    { url: string; dims: MediaDimensions } | undefined
  >(() => {
    const cached = getCachedMediaDimensions(keyframe.assetUrl);
    return keyframe.assetUrl && cached
      ? { url: keyframe.assetUrl, dims: cached }
      : undefined;
  });
  const targetInfo = describeAspectRatio(
    targetAspect?.width,
    targetAspect?.height
  );
  const isPortrait = targetInfo.orientation === "portrait";
  const actualDims =
    keyframe.assetUrl && mediaDims?.url === keyframe.assetUrl
      ? mediaDims.dims
      : getCachedMediaDimensions(keyframe.assetUrl);
  const pasteKey = useId();

  useEffect(() => {
    setPrompt(keyframe.prompt);
  }, [keyframe.prompt]);

  useEffect(() => {
    setPosStr(String(keyframe.position ?? 50));
  }, [keyframe.position]);

  const roleLabel = formatFrameAnchorLabel(keyframe.role, keyframe.position);
  const isFirst = keyframe.role === "first";
  const isMiddle = keyframe.role === "middle";

  const commitPrompt = () => {
    if (prompt !== keyframe.prompt) {
      onChangePrompt(prompt);
    }
  };

  const commitPosition = () => {
    if (!isMiddle || !onChangePosition) return;
    const clamped = clampMiddleFramePosition(posStr, keyframe.position ?? 50);
    setPosStr(String(clamped));
    if (clamped !== (keyframe.position ?? 50)) {
      onChangePosition(clamped);
    }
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
    deferPasteWithUndo({
      key: `keyframe:${pasteKey}`,
      title: `即将粘贴到 镜 ${shotOrder} · ${roleLabel}`,
      files: [file],
      commit: () => onUploadImage(file),
    });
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

  const openPreviewOrPicker = () => {
    if (uploading) return;
    if (keyframe.assetUrl) {
      onPreviewImage({
        url: keyframe.assetUrl,
        title: `镜 ${shotOrder}：${shotTitle}`,
        subtitle: roleLabel,
      });
    } else {
      fileInputRef.current?.click();
    }
  };

  return (
    <div className="grid gap-2 sm:grid-cols-[164px_1fr]">
      <div className="space-y-1">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />
        <div className="flex w-full justify-center">
          <div
            role="button"
            tabIndex={uploading ? -1 : 0}
            onClick={openPreviewOrPicker}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && !uploading) {
                e.preventDefault();
                openPreviewOrPicker();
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
            style={{
              aspectRatio: `${targetInfo.width} / ${targetInfo.height}`,
            }}
            className={`group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed text-xs text-muted-foreground transition focus:outline-none focus:ring-2 focus:ring-primary/50 ${
              isPortrait ? "h-56 max-w-full" : "w-full"
            } ${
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
            ) : keyframe.assetUrl ? (
              <>
                <img
                  src={keyframe.assetUrl}
                  alt={`${shotTitle} ${roleLabel}`}
                  onLoad={(e) => {
                    const dims = setCachedMediaDimensions(
                      keyframe.assetUrl,
                      e.currentTarget.naturalWidth,
                      e.currentTarget.naturalHeight
                    );
                    if (dims && keyframe.assetUrl) {
                      setMediaDims({ url: keyframe.assetUrl, dims });
                    }
                  }}
                  className="h-full w-full object-contain"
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
                <span className="text-[10px]">点击/拖拽/粘贴{roleLabel}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-1.5 text-[10px] text-muted-foreground">
          <AspectRatioBadge
            actual={actualDims}
            target={{ width: targetInfo.width, height: targetInfo.height }}
          />
          {keyframe.assetUrl ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground hover:text-primary"
              >
                <Upload className="size-2.5" />
                替换
              </button>
              {onClearImage && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={onClearImage}
                  title={`清除${roleLabel}图`}
                  className="inline-flex shrink-0 items-center text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-2.5" />
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex min-w-0 flex-col space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="flex items-center gap-1.5">
            <Label className="flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-300">
              <Sparkles className="size-3" />
              {isFirst ? "Gemini 首帧图 Prompt" : `Gemini ${roleLabel} Prompt`}
            </Label>
            {isMiddle && onChangePosition && (
              <div className="flex items-center gap-0.5">
                <Input
                  type="number"
                  min={1}
                  max={99}
                  value={posStr}
                  onChange={(e) => setPosStr(e.target.value)}
                  onBlur={commitPosition}
                  title="中间帧时间位置（1%~99%）"
                  className="h-5 w-11 px-1 font-mono text-[10px]"
                />
                <span className="text-[10px] text-muted-foreground">%</span>
              </div>
            )}
            {!isFirst && (
              <Badge
                variant="outline"
                className="h-4 px-1 text-[9px] font-normal text-muted-foreground"
              >
                {keyframe.role === "last" ? "尾帧锚点" : "中间锚点"}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPromptExpanded((v) => !v)}
              title={promptExpanded ? "收起提示词" : "展开完整提示词"}
              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {promptExpanded ? (
                <>
                  <ChevronUp className="size-2.5" />
                  收起
                </>
              ) : (
                <>
                  <ChevronDown className="size-2.5" />
                  展开
                </>
              )}
            </button>
            {showCopySingle && onCopySinglePrompt && (
              <button
                type="button"
                onClick={onCopySinglePrompt}
                title={`仅复制${roleLabel}提示词`}
                className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {copiedSingle ? (
                  <>
                    <Check className="size-2.5 text-emerald-600" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="size-2.5" />
                    仅此帧
                  </>
                )}
              </button>
            )}
            {!isFirst && onRemoveFrame && (
              <button
                type="button"
                onClick={onRemoveFrame}
                title={`删除${roleLabel}槽位`}
                className="inline-flex items-center rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        </div>

        {promptExpanded ? (
          <Textarea
            autoFocus
            rows={isFirst ? 4 : 3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onBlur={commitPrompt}
            className={
              isFirst
                ? "min-h-[82px] flex-1 text-xs leading-snug"
                : "min-h-[64px] flex-1 text-xs leading-snug"
            }
            placeholder={
              isFirst
                ? "静态构图、角色外观、场景光线..."
                : "承接首帧场景与穿搭，描写此时间节点的姿态、表情与机位变化..."
            }
          />
        ) : (
          <button
            type="button"
            onClick={() => setPromptExpanded(true)}
            title="点击展开查看或编辑完整 Prompt"
            className="w-full flex-1 rounded-lg border border-input bg-muted/20 px-2.5 py-1.5 text-left text-xs leading-snug text-foreground/90 transition hover:border-primary/50 hover:bg-muted/40"
          >
            <p className="line-clamp-3 whitespace-pre-wrap break-words">
              {prompt.trim() ? (
                prompt
              ) : (
                <span className="italic text-muted-foreground">
                  {isFirst
                    ? "静态构图、角色外观、场景光线..."
                    : "承接首帧场景与穿搭，描写此时间节点的姿态、表情与机位变化..."}
                </span>
              )}
            </p>
          </button>
        )}
      </div>
    </div>
  );
}
