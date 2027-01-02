import { useEffect, useRef, useState } from "react";
import {
  clampMiddleFramePosition,
  describeAspectRatio,
  formatFrameAnchorLabel,
  type StoryboardShotKeyframe,
} from "@storyloom/shared";
import {
  Check,
  Copy,
  Film,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { extractFirstImageFileFromClipboard } from "@/lib/characterSheet";
import {
  getCachedMediaDimensions,
  setCachedMediaDimensions,
  type MediaDimensions,
} from "@/lib/mediaDimensions";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";

interface StoryboardKeyframeThumbProps {
  shotId: string;
  shotOrder: number;
  shotTitle: string;
  keyframe: StoryboardShotKeyframe;
  /** True when this first frame belongs to a chained (`continueFromPrev`) shot. */
  autoHandoffFirst?: boolean;
  targetAspect?: { width: number; height: number };
  showCopySingle?: boolean;
  copiedSingle?: boolean;
  uploading: boolean;
  onChangePrompt: (prompt: string) => void;
  onCopySinglePrompt?: () => void;
  onChangePosition?: (position: number) => void;
  onRemoveFrame?: () => void;
  onUploadImage: (
    file: File,
    options?: { isPaste?: boolean }
  ) => Promise<void>;
  onClearImage?: () => void;
  onPreviewImage: (image: StoryboardPreviewImage) => void;
}

export function StoryboardKeyframeThumb({
  shotId,
  shotOrder,
  shotTitle,
  keyframe,
  autoHandoffFirst = false,
  targetAspect,
  showCopySingle = false,
  copiedSingle = false,
  uploading,
  onChangePrompt,
  onCopySinglePrompt,
  onChangePosition,
  onRemoveFrame,
  onUploadImage,
  onClearImage,
  onPreviewImage,
}: StoryboardKeyframeThumbProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState(keyframe.prompt);
  const [promptDialogOpen, setPromptDialogOpen] = useState(false);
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

  useEffect(() => {
    setPrompt(keyframe.prompt);
  }, [keyframe.prompt]);

  useEffect(() => {
    setPosStr(String(keyframe.position ?? 50));
  }, [keyframe.position]);

  const roleLabel = formatFrameAnchorLabel(keyframe.role, keyframe.position);
  const isFirst = keyframe.role === "first";
  const isMiddle = keyframe.role === "middle";
  const isWaitingAutoHandoff = Boolean(autoHandoffFirst && !keyframe.assetUrl);

  const commitPrompt = () => {
    if (prompt !== keyframe.prompt) {
      onChangePrompt(prompt);
    }
  };

  const handlePromptDialogChange = (open: boolean) => {
    if (!open) {
      commitPrompt();
    }
    setPromptDialogOpen(open);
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
    if (uploading || isWaitingAutoHandoff) return;
    const file = extractFirstImageFileFromClipboard(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    void onUploadImage(file, { isPaste: true });
  };

  const handleSlotDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (uploading || isWaitingAutoHandoff) return;
    const file = Array.from(e.dataTransfer.files).find((f) =>
      f.type.startsWith("image/")
    );
    if (file) {
      void onUploadImage(file);
    }
  };

  const openPreviewOrPicker = () => {
    if (uploading || isWaitingAutoHandoff) return;
    if (keyframe.assetUrl) {
      onPreviewImage({
        key: `shot:${shotId}:${keyframe.role}`,
        url: keyframe.assetUrl,
        title: `镜 ${shotOrder}：${shotTitle}`,
        subtitle: roleLabel,
      });
    } else {
      fileInputRef.current?.click();
    }
  };

  return (
    <div
      className={`flex shrink-0 flex-col space-y-1 ${
        isPortrait ? "w-[116px]" : "w-[168px]"
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="flex items-center justify-between gap-1 text-[10px]">
        <div className="flex items-center gap-1">
          <span className="font-medium text-foreground/85">
            {isFirst ? "首帧" : isMiddle ? "中间帧" : "尾帧"}
          </span>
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
                className="h-4.5 w-10 px-1 font-mono text-[10px]"
              />
              <span className="text-[10px] text-muted-foreground">%</span>
            </div>
          )}
        </div>
        {!isFirst && onRemoveFrame ? (
          <button
            type="button"
            onClick={onRemoveFrame}
            title={`删除${roleLabel}槽位`}
            className="inline-flex items-center rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <X className="size-3" />
          </button>
        ) : isWaitingAutoHandoff ? (
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            title="默认自动截取上镜视频尾帧；点击可手动指定静态图覆盖"
            className="text-[10px] text-muted-foreground/75 hover:text-foreground"
          >
            手动指定
          </button>
        ) : null}
      </div>

      <div className="flex w-full justify-start">
        <div
          role={isWaitingAutoHandoff ? undefined : "button"}
          tabIndex={uploading || isWaitingAutoHandoff ? -1 : 0}
          onClick={openPreviewOrPicker}
          onKeyDown={(e) => {
            if (
              (e.key === "Enter" || e.key === " ") &&
              !uploading &&
              !isWaitingAutoHandoff
            ) {
              e.preventDefault();
              openPreviewOrPicker();
            }
          }}
          onPaste={handleSlotPaste}
          onDragOver={(e) => {
            if (isWaitingAutoHandoff) return;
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
          title={
            isWaitingAutoHandoff
              ? `接力长镜：渲染时自动截取镜 ${shotOrder - 1} 视频尾帧作为首帧，无需手动上传`
              : undefined
          }
          className={`group relative flex flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed text-xs transition focus:outline-none focus:ring-2 focus:ring-primary/50 ${
            isPortrait ? "h-40 max-w-full" : "w-full"
          } ${
            isWaitingAutoHandoff
              ? "border-emerald-500/40 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300"
              : isDragging
                ? "cursor-pointer border-primary bg-primary/10 text-primary"
                : "cursor-pointer bg-muted/40 text-muted-foreground hover:border-primary/60 hover:bg-muted/70"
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
          ) : isWaitingAutoHandoff ? (
            <div className="flex flex-col items-center gap-1 px-1.5 text-center">
              <Film className="size-4 opacity-80" />
              <span className="text-[10px] font-medium leading-tight">
                自动接力
              </span>
              <span className="text-[9px] leading-tight opacity-80">
                承接镜 {shotOrder - 1} 尾帧
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1 px-1.5 text-center">
              <ImagePlus className="size-4 opacity-60" />
              <span className="text-[10px] leading-tight">
                点击/拖拽/粘贴{roleLabel}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
        <AspectRatioBadge
          actual={actualDims}
          target={{ width: targetInfo.width, height: targetInfo.height }}
        />
        {keyframe.assetUrl ? (
          <div className="flex items-center gap-1">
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

      <button
        type="button"
        onClick={() => setPromptDialogOpen(true)}
        title={prompt.trim() || `查看/编辑${roleLabel} Prompt`}
        className="flex w-full items-center gap-1 rounded-md border bg-muted/25 px-1.5 py-1 text-left text-[10px] text-sky-700 transition hover:border-primary/40 hover:bg-muted/60 dark:text-sky-300"
      >
        <Sparkles className="size-2.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate font-medium">
          {prompt.trim() ? "Prompt" : "写 Prompt"}
        </span>
      </button>

      <Dialog open={promptDialogOpen} onOpenChange={handlePromptDialogChange}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1.5 text-sm">
              <Sparkles className="size-4 text-sky-600 dark:text-sky-400" />
              <span>
                镜 {shotOrder} ·{" "}
                {isFirst ? "Gemini 首帧图 Prompt" : `Gemini ${roleLabel} Prompt`}
              </span>
            </DialogTitle>
          </DialogHeader>
          <Textarea
            rows={8}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onBlur={commitPrompt}
            className="text-xs leading-relaxed"
            placeholder={
              isFirst
                ? "静态构图、角色外观、场景光线..."
                : "承接首帧场景与穿搭，描写此时间节点的姿态、表情与机位变化..."
            }
          />
          <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
            {showCopySingle && onCopySinglePrompt ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={onCopySinglePrompt}
              >
                {copiedSingle ? (
                  <>
                    <Check className="size-3.5 text-emerald-600" />
                    已复制此帧 Prompt
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" />
                    仅复制此帧 Prompt
                  </>
                )}
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="button"
              size="sm"
              className="text-xs"
              onClick={() => handlePromptDialogChange(false)}
            >
              完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
