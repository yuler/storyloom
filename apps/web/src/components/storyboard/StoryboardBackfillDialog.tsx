import { useRef, useState } from "react";
import {
  describeAspectRatio,
  flattenStoryboardKeyframeSlots,
  sortNamedItemsNaturally,
  type FlattenedKeyframeSlot,
  type FrameAnchorRole,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import {
  Check,
  ClipboardPaste,
  Image as ImageIcon,
  Images,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import {
  extractClipboardImages,
  readClipboardImageFiles,
} from "@/components/characters/CharacterImageDropzone";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface StoryboardBackfillDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shots: StoryboardShotPlan[];
  targetAspect?: { width: number; height: number };
  batchUploading: boolean;
  onUploadShotImage: (
    planShotId: string,
    file: File,
    frameRole: FrameAnchorRole,
    framePosition?: number
  ) => Promise<void>;
  onClearShotImage: (planShotId: string, frameRole: FrameAnchorRole) => void;
  onBatchUploadImages: (files: File[]) => Promise<void>;
}

interface ShotBackfillSlotProps {
  slot: FlattenedKeyframeSlot;
  targetAspect?: { width: number; height: number };
  disabled: boolean;
  onUploadFile: (file: File) => Promise<void>;
  onClearImage: () => void;
  onPreview: (slot: FlattenedKeyframeSlot) => void;
}

function ShotBackfillSlot({
  slot,
  targetAspect,
  disabled,
  onUploadFile,
  onClearImage,
  onPreview,
}: ShotBackfillSlotProps) {
  const { shot, keyframe, roleLabel } = slot;
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const isDisabled = busy || disabled;

  const handleFiles = async (raw: FileList | File[] | null | undefined) => {
    if (!raw || raw.length === 0 || isDisabled) return;
    const file = Array.from(raw).find((f) => f.type.startsWith("image/"));
    if (!file) {
      setError("请选择或粘贴图片文件");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onUploadFile(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败，请重试");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handlePasteButton = async () => {
    if (isDisabled) return;
    setError(null);
    try {
      const files = await readClipboardImageFiles();
      if (files.length === 0) {
        setError("剪贴板里没有图片");
        return;
      }
      await handleFiles(files);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "读取剪贴板失败，请点击该区域后按 Ctrl+V"
      );
    }
  };

  return (
    <div
      tabIndex={0}
      onPaste={(e) => {
        const files = extractClipboardImages(e.clipboardData);
        if (files.length === 0) return;
        e.preventDefault();
        void handleFiles(files);
      }}
      onDragEnter={(e) => {
        e.preventDefault();
        if (!isDisabled) setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!isDisabled && !dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
      className={`space-y-2.5 rounded-xl border p-3.5 transition-colors outline-none focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/40 ${
        dragging ? "border-primary bg-primary/5" : "bg-muted/20"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Badge variant="outline" className="h-5 shrink-0 px-1.5 text-[10px]">
            镜 {shot.order} · {roleLabel}
          </Badge>
          <span className="truncate text-xs font-semibold">{shot.title}</span>
          {keyframe.assetUrl ? (
            <Badge
              variant="secondary"
              className="h-4 shrink-0 gap-0.5 bg-emerald-500/15 px-1.5 text-[10px] font-normal text-emerald-700 dark:text-emerald-300"
            >
              <Check className="size-2.5" />
              已回传
            </Badge>
          ) : (
            <Badge
              variant="secondary"
              className="h-4 shrink-0 px-1.5 text-[10px] font-normal text-muted-foreground"
            >
              待回传
            </Badge>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isDisabled}
            onClick={() => void handlePasteButton()}
            className="h-7 gap-1 px-2 text-[11px]"
          >
            {busy ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <ClipboardPaste className="size-3" />
            )}
            粘贴
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isDisabled}
            onClick={() => fileRef.current?.click()}
            className="h-7 gap-1 px-2 text-[11px]"
          >
            <Upload className="size-3" />
            上传
          </Button>
        </div>
      </div>

      {keyframe.assetUrl ? (
        <div className="flex items-start gap-3">
          {(() => {
            const ar = describeAspectRatio(
              targetAspect?.width,
              targetAspect?.height
            );
            return (
              <div
                style={{ aspectRatio: `${ar.width} / ${ar.height}` }}
                className={`group relative shrink-0 overflow-hidden rounded-lg border bg-muted ${
                  ar.orientation === "portrait" ? "w-20" : "w-36"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPreview(slot)}
                  className="block size-full"
                  title={`预览：${slot.label}`}
                >
                  <img
                    src={keyframe.assetUrl}
                    alt={slot.label}
                    className="size-full object-contain"
                  />
                </button>
                <button
                  type="button"
                  onClick={onClearImage}
                  title={`清除${roleLabel}图`}
                  className="absolute right-1 top-1 rounded bg-black/65 p-0.5 text-white opacity-0 transition-opacity hover:bg-destructive group-hover:opacity-100"
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
            );
          })()}
          {keyframe.prompt.trim() && (
            <p className="line-clamp-3 text-[11px] leading-relaxed text-muted-foreground">
              {keyframe.prompt.trim()}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-1 rounded-lg border border-dashed px-3 py-2.5 text-center">
          {keyframe.prompt.trim() && (
            <p className="line-clamp-2 text-[11px] text-muted-foreground/85">
              {keyframe.prompt.trim()}
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">
            点击「粘贴」/ 拖入图片 / 点击此区域后按 Ctrl+V 回填{roleLabel}图
          </p>
        </div>
      )}

      {error && (
        <p className="rounded-md bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function StoryboardBackfillDialog({
  open,
  onOpenChange,
  shots,
  targetAspect,
  batchUploading,
  onUploadShotImage,
  onClearShotImage,
  onBatchUploadImages,
}: StoryboardBackfillDialogProps) {
  const batchInputRef = useRef<HTMLInputElement>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [previewSlot, setPreviewSlot] = useState<FlattenedKeyframeSlot | null>(
    null
  );

  const slots = flattenStoryboardKeyframeSlots(shots);
  const uploadedCount = slots.filter((s) => Boolean(s.keyframe.assetUrl)).length;

  const handleBatchFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (fileList.length === 0) return;

    const sorted = sortNamedItemsNaturally(fileList);
    setBatchError(null);
    try {
      await onBatchUploadImages(sorted);
    } catch (err) {
      setBatchError(
        err instanceof Error ? err.message : "按顺序批量上传关键帧图失败"
      );
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <div className="flex items-center gap-2">
                <ImageIcon className="size-4 text-primary" />
                <DialogTitle className="text-sm">批量回传关键帧图</DialogTitle>
                <Badge
                  variant="secondary"
                  className="h-5 px-1.5 text-[10px] font-normal"
                >
                  已回传 {uploadedCount}/{slots.length} 张
                </Badge>
              </div>

              <div>
                <input
                  ref={batchInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleBatchFileChange(e)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={batchUploading || slots.length === 0}
                  onClick={() => batchInputRef.current?.click()}
                  className="h-7 gap-1 px-2 text-[11px]"
                >
                  {batchUploading ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Images className="size-3" />
                  )}
                  {batchUploading ? "批量上传中..." : "按顺序批量选图"}
                </Button>
              </div>
            </div>
            <DialogDescription className="text-xs">
              按「镜号 → 首帧 / 中间帧 / 尾帧」顺序展开（与 Gemini
              整集提示词出图顺序一一对应，已跳过 ref2va）。支持按顺序批量选图或逐张粘贴回填。
            </DialogDescription>
          </DialogHeader>

          {batchError && (
            <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {batchError}
            </p>
          )}

          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
            {slots.map((slot) => (
              <ShotBackfillSlot
                key={slot.key}
                slot={slot}
                targetAspect={targetAspect}
                disabled={batchUploading}
                onUploadFile={(file) =>
                  onUploadShotImage(
                    slot.shot.id,
                    file,
                    slot.keyframe.role,
                    slot.keyframe.position
                  )
                }
                onClearImage={() =>
                  onClearShotImage(slot.shot.id, slot.keyframe.role)
                }
                onPreview={setPreviewSlot}
              />
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(previewSlot?.keyframe.assetUrl)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPreviewSlot(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          {previewSlot?.keyframe.assetUrl && (
            <>
              <DialogHeader>
                <DialogTitle className="text-sm">{previewSlot.label}</DialogTitle>
              </DialogHeader>
              <div className="overflow-hidden rounded-lg border bg-muted">
                <img
                  src={previewSlot.keyframe.assetUrl}
                  alt={previewSlot.label}
                  className="max-h-[70vh] w-full object-contain"
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
