import { useRef, useState } from "react";
import {
  describeAspectRatio,
  formatFrameAnchorLabel,
  type Character,
  type FrameAnchorRole,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import {
  ClipboardPaste,
  Eraser,
  ImagePlus,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useHorizontalWheel } from "@/hooks/useHorizontalWheel";
import { api } from "@/lib/api";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import { extractFirstImageFileFromClipboard } from "@/lib/characterSheet";
import {
  isMediaFile,
  uploadMediaFromClipboardButton,
} from "@/lib/mediaClipboard";
import {
  showPasteButtonError,
  showPasteErrorToast,
  showPasteUndoToast,
} from "@/lib/pasteWithUndo";
import { listShotLinkedImages, type ShotLinkedImage } from "@/lib/shotImages";
import { cn } from "@/lib/utils";
import type { StoryFlowNode } from "@/types/canvas";

interface PolishKeyframeRailProps {
  shotId: string;
  shotNodeId: string;
  nodes: StoryFlowNode[];
  edges: Edge[];
  charactersById: Map<string, Character>;
  characterRefsContext?: ResolveNodeImagesContext;
  targetAspect: { width: number; height: number };
  onJumpToCanvasNode: (nodeId: string) => void;
  onUpdateImageNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onRemoveKeyframeSlot: (args: {
    shotId: string;
    shotNodeId: string;
    nodeId: string;
    edgeId?: string;
    frameRole: FrameAnchorRole;
    framePosition?: number;
  }) => Promise<void> | void;
}

interface PreviewTarget {
  url: string;
  title: string;
  badge: string;
}

interface KeyframeCardProps {
  img: ShotLinkedImage;
  targetInfo: { width: number; height: number; orientation: string };
  isPortrait: boolean;
  isSingle: boolean;
  onPreview: (img: ShotLinkedImage, badge: string) => void;
  onJumpToCanvasNode: (nodeId: string) => void;
  onUpdateImageNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onRemoveSlot?: () => void;
}

function KeyframeCard({
  img,
  targetInfo,
  isPortrait,
  isSingle,
  onPreview,
  onJumpToCanvasNode,
  onUpdateImageNodeData,
  onRemoveSlot,
}: KeyframeCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);

  const roleLabel = img.frameRole
    ? formatFrameAnchorLabel(img.frameRole, img.framePosition)
    : "首帧";

  const applyAsset = (asset: { id: string; url: string; filename: string }) => {
    onUpdateImageNodeData(img.nodeId, {
      assetId: asset.id,
      assetUrl: asset.url,
      filename: asset.filename,
      label: img.label && img.label !== "关键帧" ? img.label : asset.filename,
    });
  };

  const handleUploadFile = async (file: File | undefined) => {
    if (!file || uploading) return;
    if (!isMediaFile(file, "image")) {
      toast.add({ type: "error", title: "请选择、拖入或粘贴图片文件" });
      return;
    }
    setUploading(true);
    try {
      const asset = await api.assets.upload(file);
      applyAsset(asset);
      toast.add({ type: "success", title: `已更新${roleLabel}` });
    } catch (err) {
      toast.add({
        type: "error",
        title: `上传${roleLabel}失败`,
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handlePasteButton = async () => {
    if (uploading) return;
    setUploading(true);
    try {
      const asset = await uploadMediaFromClipboardButton("image");
      const prev = {
        assetId: img.assetId,
        assetUrl: img.assetUrl,
        filename: img.filename,
        label: img.label,
      };
      applyAsset(asset);
      showPasteUndoToast({
        key: `node:${img.nodeId}`,
        kind: "image",
        undo: () => onUpdateImageNodeData(img.nodeId, prev),
      });
    } catch (err) {
      showPasteButtonError(err, "image");
    } finally {
      setUploading(false);
    }
  };

  const handleCardPaste = (e: React.ClipboardEvent) => {
    if (uploading) return;
    const file = extractFirstImageFileFromClipboard(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    void (async () => {
      setUploading(true);
      try {
        const asset = await api.assets.upload(file);
        const prev = {
          assetId: img.assetId,
          assetUrl: img.assetUrl,
          filename: img.filename,
          label: img.label,
        };
        applyAsset(asset);
        showPasteUndoToast({
          key: `node:${img.nodeId}`,
          kind: "image",
          undo: () => onUpdateImageNodeData(img.nodeId, prev),
        });
      } catch (err) {
        showPasteErrorToast(err, "粘贴图片失败");
      } finally {
        setUploading(false);
      }
    })();
  };

  const handleClearImage = () => {
    onUpdateImageNodeData(img.nodeId, {
      assetId: undefined,
      assetUrl: undefined,
      filename: undefined,
    });
    toast.add({ type: "info", title: `已清空${roleLabel}图片` });
  };

  const canDropFiles = (dt: DataTransfer) =>
    !uploading && Array.from(dt.types).includes("Files");

  return (
    <div
      tabIndex={0}
      onPaste={handleCardPaste}
      onDragEnter={(e) => {
        if (!canDropFiles(e.dataTransfer)) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!canDropFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        if (!canDropFiles(e.dataTransfer)) return;
        e.preventDefault();
        setDragging(false);
        void handleUploadFile(e.dataTransfer.files?.[0]);
      }}
      className={cn(
        "group relative shrink-0 overflow-hidden rounded-lg border bg-card transition-all focus:outline-none focus:ring-2 focus:ring-primary/40",
        isPortrait ? "w-fit" : isSingle ? "w-52" : "w-40",
        dragging
          ? "border-primary ring-2 ring-primary/40"
          : "border-border hover:border-primary/50"
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleUploadFile(e.target.files?.[0])}
      />

      <button
        type="button"
        disabled={uploading}
        title={
          img.assetUrl
            ? `点击放大预览 · ${roleLabel} · 可拖拽或聚焦后粘贴替换`
            : `点击上传${roleLabel}，或直接拖入 / 粘贴图片`
        }
        onClick={() => {
          if (img.assetUrl) {
            onPreview(img, roleLabel);
          } else {
            fileInputRef.current?.click();
          }
        }}
        className="block text-left"
      >
        <div
          style={{
            aspectRatio: `${targetInfo.width} / ${targetInfo.height}`,
          }}
          className={cn(
            "relative flex items-center justify-center bg-muted/60",
            isPortrait ? (isSingle ? "h-60 max-w-full" : "h-52 max-w-full") : "w-full"
          )}
        >
          {uploading ? (
            <div className="flex flex-col items-center gap-1 text-primary">
              <Loader2 className="size-4 animate-spin" />
              <span className="text-[10px]">上传中...</span>
            </div>
          ) : img.assetUrl ? (
            <img
              src={img.assetUrl}
              alt={`${roleLabel} · ${img.label}`}
              className="size-full object-contain"
            />
          ) : (
            <div className="flex flex-col items-center gap-1 px-2 text-center text-muted-foreground">
              <ImagePlus className="size-4 opacity-70" />
              <span className="text-[10px]">上传/拖入</span>
            </div>
          )}

          <span className="absolute left-1.5 top-1.5 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-medium text-foreground shadow-xs">
            {roleLabel}
          </span>
        </div>
      </button>

      <button
        type="button"
        title="去画布定位该图片节点"
        onClick={(e) => {
          e.stopPropagation();
          onJumpToCanvasNode(img.nodeId);
        }}
        className="absolute right-1.5 top-1.5 rounded-md bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground opacity-0 shadow-xs transition-opacity hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
      >
        画布
      </button>

      <div className="w-0 min-w-full border-t bg-card/90 px-1.5 py-1">
        <div
          className="truncate text-[10px] text-muted-foreground"
          title={img.label}
        >
          {img.label}
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-1">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              title={img.assetUrl ? `替换${roleLabel}图片` : `上传${roleLabel}图片`}
              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-foreground/85 hover:bg-muted hover:text-primary disabled:opacity-50"
            >
              <Upload className="size-2.5" />
              <span>{img.assetUrl ? "替换" : "上传"}</span>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => void handlePasteButton()}
              title="从剪贴板粘贴图片"
              className="inline-flex items-center rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <ClipboardPaste className="size-3" />
            </button>
          </div>
          <div className="flex items-center gap-0.5">
            {img.assetUrl && (
              <button
                type="button"
                disabled={uploading}
                onClick={handleClearImage}
                title={`清空${roleLabel}图片（保留槽位）`}
                className="inline-flex items-center rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-amber-600 disabled:opacity-50"
              >
                <Eraser className="size-3" />
              </button>
            )}
            {onRemoveSlot && (
              <button
                type="button"
                disabled={uploading}
                onClick={onRemoveSlot}
                title={`移除${roleLabel}槽位（同步移除画布连线）`}
                className="inline-flex items-center rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
              >
                <Trash2 className="size-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PolishKeyframeRail({
  shotId,
  shotNodeId,
  nodes,
  edges,
  charactersById,
  characterRefsContext,
  targetAspect,
  onJumpToCanvasNode,
  onUpdateImageNodeData,
  onRemoveKeyframeSlot,
}: PolishKeyframeRailProps) {
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const trackWheelRef = useHorizontalWheel<HTMLDivElement>();

  const frames = listShotLinkedImages(
    shotNodeId,
    nodes,
    edges,
    charactersById,
    characterRefsContext
  ).filter((img) => img.role === "firstFrame");

  const targetInfo = describeAspectRatio(targetAspect.width, targetAspect.height);
  const isPortrait = targetInfo.orientation === "portrait";

  const handleRequestRemoveSlot = async (img: ShotLinkedImage) => {
    const role = img.frameRole;
    if (!role || role === "first") return;
    const roleLabel = formatFrameAnchorLabel(role, img.framePosition);
    const ok = await confirm({
      title: `移除${roleLabel}？`,
      description: `将断开该分镜的${roleLabel}连线并移除此关键帧槽位，重新生成时不再使用该帧。`,
      confirmLabel: "确认移除",
    });
    if (!ok) return;
    await onRemoveKeyframeSlot({
      shotId,
      shotNodeId,
      nodeId: img.nodeId,
      edgeId: img.edgeId,
      frameRole: role,
      framePosition: img.framePosition,
    });
    toast.add({ type: "info", title: `已移除${roleLabel}` });
  };

  if (frames.length === 0) {
    return (
      <div className="w-44 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium">关键帧</span>
          <span className="text-[11px] text-muted-foreground">未关联</span>
        </div>
        <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
          当前分镜没有关键帧节点。
        </p>
      </div>
    );
  }

  const isSingle = frames.length === 1;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="whitespace-nowrap text-xs font-medium">关键帧</span>
        <span className="whitespace-nowrap text-[11px] text-muted-foreground">
          {frames.length} 张 · 可编辑
        </span>
      </div>

      <div
        ref={trackWheelRef}
        className="flex flex-nowrap items-start gap-2 overflow-x-auto pb-0.5"
      >
        {frames.map((img, idx) => {
          const canRemoveSlot =
            img.frameRole === "middle" || img.frameRole === "last";
          return (
            <KeyframeCard
              key={`${img.nodeId}-${img.edgeId ?? "frame"}-${idx}`}
              img={img}
              targetInfo={targetInfo}
              isPortrait={isPortrait}
              isSingle={isSingle}
              onPreview={(target, badge) => {
                if (!target.assetUrl) return;
                setPreview({
                  url: target.assetUrl,
                  title: target.label,
                  badge,
                });
              }}
              onJumpToCanvasNode={onJumpToCanvasNode}
              onUpdateImageNodeData={onUpdateImageNodeData}
              onRemoveSlot={
                canRemoveSlot
                  ? () => void handleRequestRemoveSlot(img)
                  : undefined
              }
            />
          );
        })}
      </div>

      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 pr-6 text-sm">
              {preview && (
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {preview.badge}
                </Badge>
              )}
              <span className="truncate">{preview?.title}</span>
            </DialogTitle>
          </DialogHeader>
          {preview && (
            <div className="flex max-h-[75vh] items-center justify-center overflow-hidden rounded-lg bg-muted/40">
              <img
                src={preview.url}
                alt={preview.title}
                className="max-h-[75vh] max-w-full object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {confirmDialog}
    </div>
  );
}
