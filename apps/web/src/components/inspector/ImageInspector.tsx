import { useRef, useState } from "react";
import { describeAspectRatio } from "@storyloom/shared";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Crosshair,
  Film,
  Link2,
  Trash2,
  Unlink,
  Upload,
} from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useHotkeys } from "@/hooks/useHotkeys";
import { api } from "@/lib/api";
import type { AutoHandoffInfo } from "@/lib/autoHandoff";
import {
  getCachedMediaDimensions,
  setCachedMediaDimensions,
  type MediaDimensions,
} from "@/lib/mediaDimensions";
import {
  isMediaFile,
  uploadMediaFromClipboardButton,
} from "@/lib/mediaClipboard";
import {
  showPasteButtonError,
  showPasteUndoToast,
} from "@/lib/pasteWithUndo";
import type { ImageFlowNode } from "@/types/canvas";

export interface ImagePreviewItem {
  nodeId: string;
  url: string;
  title: string;
  badge?: string;
}

interface ImageInspectorProps {
  node: ImageFlowNode;
  mirrorSourceLabel?: string;
  autoHandoff?: AutoHandoffInfo | null;
  targetAspect?: { width: number; height: number };
  previewGallery?: ImagePreviewItem[];
  onHighlightNode?: (nodeId: string) => void;
  onUpdateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onDeleteNode: () => void;
}

export function ImageInspector({
  node,
  mirrorSourceLabel,
  autoHandoff,
  targetAspect,
  previewGallery,
  onHighlightNode,
  onUpdateNodeData,
  onDeleteNode,
}: ImageInspectorProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [previewNodeId, setPreviewNodeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mediaDims, setMediaDims] = useState<
    { url: string; dims: MediaDimensions } | undefined
  >(() => {
    const cached = getCachedMediaDimensions(node.data.assetUrl);
    return node.data.assetUrl && cached
      ? { url: node.data.assetUrl, dims: cached }
      : undefined;
  });

  const targetInfo = describeAspectRatio(
    targetAspect?.width,
    targetAspect?.height
  );
  const isPortrait = targetInfo.orientation === "portrait";
  const actualDims =
    node.data.assetUrl && mediaDims?.url === node.data.assetUrl
      ? mediaDims.dims
      : getCachedMediaDimensions(node.data.assetUrl);

  const gallery: ImagePreviewItem[] =
    previewGallery && previewGallery.length > 0
      ? previewGallery
      : node.data.assetUrl
        ? [
            {
              nodeId: node.id,
              url: node.data.assetUrl,
              title: node.data.label || node.data.filename || "图片预览",
            },
          ]
        : [];
  const previewIndex = previewNodeId
    ? gallery.findIndex((item) => item.nodeId === previewNodeId)
    : -1;
  const activePreview: ImagePreviewItem | null =
    previewIndex >= 0
      ? gallery[previewIndex] ?? null
      : previewNodeId === node.id && node.data.assetUrl
        ? {
            nodeId: node.id,
            url: node.data.assetUrl,
            title: node.data.label || node.data.filename || "图片预览",
          }
        : null;
  const canNavigatePreview = gallery.length > 1 && previewIndex >= 0;

  const showAdjacentPreview = (delta: number) => {
    if (!canNavigatePreview) return;
    const next = (previewIndex + delta + gallery.length) % gallery.length;
    const nextItem = gallery[next];
    if (nextItem) setPreviewNodeId(nextItem.nodeId);
  };

  useHotkeys(
    [
      {
        key: "ArrowLeft",
        preventDefault: true,
        handler: () => showAdjacentPreview(-1),
      },
      {
        key: "ArrowRight",
        preventDefault: true,
        handler: () => showAdjacentPreview(1),
      },
    ],
    { scope: "dialog", enabled: Boolean(activePreview && canNavigatePreview) }
  );

  const applyAsset = (asset: {
    id: string;
    url: string;
    filename: string;
  }) => {
    onUpdateNodeData(node.id, {
      assetId: asset.id,
      assetUrl: asset.url,
      filename: asset.filename,
      label: node.data.label || asset.filename,
    });
  };

  const handleUpload = async (file: File | undefined) => {
    if (!file || uploading) return;
    if (!isMediaFile(file, "image")) {
      setError("请选择、拖入或粘贴图片文件");
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const asset = await api.assets.upload(file);
      applyAsset(asset);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传图片失败");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handlePasteButton = async () => {
    if (uploading) return;
    setError(null);
    setUploading(true);
    try {
      const asset = await uploadMediaFromClipboardButton("image");
      const prev = {
        assetId: node.data.assetId,
        assetUrl: node.data.assetUrl,
        filename: node.data.filename,
        label: node.data.label,
      };
      applyAsset(asset);
      showPasteUndoToast({
        key: `node:${node.id}`,
        kind: "image",
        undo: () => onUpdateNodeData(node.id, prev),
      });
    } catch (err) {
      showPasteButtonError(err, "image");
    } finally {
      setUploading(false);
    }
  };

  const hasImage = Boolean(node.data.assetUrl || node.data.assetId);
  const isWaitingAutoHandoff = !hasImage && autoHandoff?.state === "waiting";
  const isManualHandoffOverride =
    hasImage && autoHandoff?.state === "manual_override";

  const handleClearImage = () => {
    if (uploading || !hasImage) return;
    setError(null);
    setMediaDims(undefined);
    if (previewNodeId === node.id) {
      setPreviewNodeId(null);
    }
    onUpdateNodeData(node.id, {
      assetId: undefined,
      assetUrl: undefined,
      filename: undefined,
      extractedFromShotId: undefined,
      extractedFromLabel: undefined,
    });
  };

  const canDropFiles = (dt: DataTransfer) =>
    !uploading &&
    !isWaitingAutoHandoff &&
    Array.from(dt.types).includes("Files");

  return (
    <div
      className={`-m-1.5 space-y-4 rounded-lg p-1.5 transition-colors ${
        dragging ? "bg-primary/5 outline-2 outline-dashed outline-primary/60" : ""
      }`}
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
        void handleUpload(e.dataTransfer.files?.[0]);
      }}
    >
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">图片节点</h3>
          <p className="select-all font-mono text-[11px] text-muted-foreground">
            {node.id}
          </p>
          {node.data.assetId && (
            <p className="select-all font-mono text-[11px] text-muted-foreground">
              {node.data.assetId}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground hover:text-destructive"
          onClick={onDeleteNode}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      {node.data.mirrorOfNodeId && (
        <div className="space-y-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-2 text-[11px] text-cyan-800 dark:text-cyan-300">
          <div className="flex items-center gap-1.5 font-medium">
            <Link2 className="size-3.5 shrink-0" />
            <span className="truncate">
              与「{mirrorSourceLabel || node.data.mirrorOfLabel || node.data.mirrorOfNodeId}」双向同步中
            </span>
          </div>
          <p className="text-[10px] opacity-85">
            更换、上传或粘贴图片会自动同步到源节点与镜像节点。
          </p>
          <div className="flex items-center gap-1.5 pt-0.5">
            {onHighlightNode && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 gap-1 px-2 text-[10px]"
                onClick={() => onHighlightNode(node.data.mirrorOfNodeId!)}
              >
                <Crosshair className="size-3" />
                定位源节点
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 gap-1 px-2 text-[10px]"
              onClick={() =>
                onUpdateNodeData(node.id, {
                  mirrorOfNodeId: undefined,
                  mirrorOfLabel: undefined,
                })
              }
            >
              <Unlink className="size-3" />
              解除同步
            </Button>
          </div>
        </div>
      )}
      {!node.data.mirrorOfNodeId && node.data.extractedFromShotId && (
        <div className="flex items-start gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-[11px] text-emerald-800 dark:text-emerald-300">
          <Film className="mt-0.5 size-3.5 shrink-0" />
          <span>
            提取自「{node.data.extractedFromLabel || node.data.extractedFromShotId}」已生成视频尾帧（独立快照，换图不会影响上镜）。
          </span>
        </div>
      )}
      {isWaitingAutoHandoff && autoHandoff && (
        <div className="space-y-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-[11px] text-emerald-800 dark:text-emerald-300">
          <div className="flex items-center gap-1.5 font-medium">
            <Link2 className="size-3.5 shrink-0" />
            <span className="truncate">
              自动接力首帧 · 承接「{autoHandoff.prevShotName}」
            </span>
          </div>
          <p className="text-[10px] leading-relaxed opacity-90">
            {autoHandoff.prevHasVideo
              ? "前镜已出片，本镜入队时将自动截取其视频最后一帧作为首帧，无需手动上传。"
              : "前镜尚未出片，与前镜一并入队后将等待其出片并自动截取尾帧回填，无需手动上传。"}
          </p>
        </div>
      )}
      {isManualHandoffOverride && autoHandoff && (
        <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2 text-[11px] text-amber-800 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span className="leading-relaxed">
            当前为手动指定首帧，单独重跑本镜时不会自动截取「{autoHandoff.prevShotName}」的视频尾帧；点击下方「删除图片」可恢复自动接力。
          </span>
        </div>
      )}
      <div className="space-y-1.5">
        <Label className="text-xs">标签</Label>
        <Input
          value={node.data.label ?? ""}
          onChange={(e) => onUpdateNodeData(node.id, { label: e.target.value })}
          placeholder="图片名称"
          className="h-8 text-xs"
        />
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleUpload(e.target.files?.[0])}
      />
      <div className="space-y-1.5">
        {node.data.assetUrl ? (
          <div className="flex w-full justify-start">
            <button
              type="button"
              style={{
                aspectRatio: `${targetInfo.width} / ${targetInfo.height}`,
              }}
              className={`block cursor-zoom-in overflow-hidden rounded-lg border bg-muted ${
                isPortrait ? "h-72 max-w-full" : "w-full"
              }`}
              title="点击放大查看图片，或直接拖入 / Ctrl+V 粘贴"
              onClick={() => setPreviewNodeId(node.id)}
            >
              <img
                src={node.data.assetUrl}
                alt={node.data.label || "图片"}
                onLoad={(e) => {
                  const dims = setCachedMediaDimensions(
                    node.data.assetUrl,
                    e.currentTarget.naturalWidth,
                    e.currentTarget.naturalHeight
                  );
                  if (dims && node.data.assetUrl) {
                    setMediaDims({ url: node.data.assetUrl, dims });
                  }
                }}
                className="size-full object-contain"
              />
            </button>
          </div>
        ) : isWaitingAutoHandoff && autoHandoff ? (
          <div className="flex w-full justify-start">
            <div
              style={{
                aspectRatio: `${targetInfo.width} / ${targetInfo.height}`,
              }}
              className={`flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-emerald-500/40 bg-emerald-500/5 px-3 text-center text-emerald-700 dark:text-emerald-300 ${
                isPortrait ? "h-56 max-w-full" : "min-h-36 w-full"
              }`}
            >
              <Film className="size-5 opacity-80" />
              <span className="text-xs font-medium">自动接力首帧</span>
              <span className="text-[11px] leading-snug opacity-80">
                {autoHandoff.prevHasVideo
                  ? `入队时自动截取「${autoHandoff.prevShotName}」尾帧`
                  : `等待「${autoHandoff.prevShotName}」出片后自动接力`}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex w-full justify-start">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              style={{
                aspectRatio: `${targetInfo.width} / ${targetInfo.height}`,
              }}
              className={`flex flex-col gap-1.5 border-dashed px-3 text-xs text-muted-foreground ${
                isPortrait ? "h-56 max-w-full" : "h-auto w-full"
              }`}
            >
              <Upload className="size-4" />
              <span className="whitespace-normal text-center leading-tight">
                {uploading ? "上传中..." : "点击上传、拖拽或 Ctrl+V 粘贴"}
              </span>
            </Button>
          </div>
        )}
        <div className="flex items-center justify-start">
          <AspectRatioBadge
            actual={actualDims}
            target={{ width: targetInfo.width, height: targetInfo.height }}
            showDimensions
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="gap-1.5 text-xs"
        >
          <Upload className="size-3.5" />
          {uploading
            ? "上传中..."
            : node.data.assetUrl
              ? "更换图片"
              : isWaitingAutoHandoff
                ? "手动指定首帧"
                : "上传图片"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => void handlePasteButton()}
          className="gap-1.5 text-xs"
        >
          <ClipboardPaste className="size-3.5" />
          {isWaitingAutoHandoff ? "手动粘贴覆盖" : "粘贴图片"}
        </Button>
        {hasImage && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={handleClearImage}
            className="gap-1.5 text-xs text-destructive hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
            删除图片
          </Button>
        )}
      </div>
      {error && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {error}
        </p>
      )}
      <Dialog
        open={activePreview !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewNodeId(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 pr-8 text-sm">
              <span className="truncate">{activePreview?.title}</span>
              {activePreview?.badge && (
                <Badge variant="secondary" className="shrink-0 text-[11px] font-normal">
                  {activePreview.badge}
                </Badge>
              )}
              {canNavigatePreview && (
                <span className="shrink-0 text-[11px] font-normal text-muted-foreground tabular-nums">
                  {previewIndex + 1} / {gallery.length}
                </span>
              )}
            </DialogTitle>
          </DialogHeader>
          {activePreview && (
            <div className="relative flex max-h-[75vh] items-center justify-center overflow-hidden rounded-lg bg-muted/40">
              {canNavigatePreview && (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-sm"
                  aria-label="上一张关键帧"
                  title="上一张（←）"
                  onClick={() => showAdjacentPreview(-1)}
                  className="absolute left-2 top-1/2 z-10 -translate-y-1/2 bg-background/90 shadow-sm"
                >
                  <ChevronLeft className="size-4" />
                </Button>
              )}
              <img
                src={activePreview.url}
                alt={activePreview.title}
                className="max-h-[75vh] max-w-full object-contain"
              />
              {canNavigatePreview && (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-sm"
                  aria-label="下一张关键帧"
                  title="下一张（→）"
                  onClick={() => showAdjacentPreview(1)}
                  className="absolute right-2 top-1/2 z-10 -translate-y-1/2 bg-background/90 shadow-sm"
                >
                  <ChevronRight className="size-4" />
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
