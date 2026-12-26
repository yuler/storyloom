import { useRef, useState } from "react";
import { describeAspectRatio } from "@storyloom/shared";
import { ClipboardPaste, Crosshair, Film, Link2, Trash2, Unlink, Upload } from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import {
  getCachedMediaDimensions,
  setCachedMediaDimensions,
  type MediaDimensions,
} from "@/lib/mediaDimensions";
import {
  isMediaFile,
  uploadMediaFromClipboardButton,
} from "@/lib/mediaClipboard";
import type { ImageFlowNode } from "@/types/canvas";

interface ImageInspectorProps {
  node: ImageFlowNode;
  mirrorSourceLabel?: string;
  targetAspect?: { width: number; height: number };
  onHighlightNode?: (nodeId: string) => void;
  onUpdateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onDeleteNode: () => void;
}

export function ImageInspector({
  node,
  mirrorSourceLabel,
  targetAspect,
  onHighlightNode,
  onUpdateNodeData,
  onDeleteNode,
}: ImageInspectorProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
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
      applyAsset(asset);
    } catch (err) {
      setError(err instanceof Error ? err.message : "粘贴图片失败");
    } finally {
      setUploading(false);
    }
  };

  const canDropFiles = (dt: DataTransfer) =>
    !uploading && Array.from(dt.types).includes("Files");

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
          <div className="flex w-full justify-center">
            <button
              type="button"
              style={{
                aspectRatio: `${targetInfo.width} / ${targetInfo.height}`,
              }}
              className={`block overflow-hidden rounded-lg border bg-muted ${
                isPortrait ? "h-72 max-w-full" : "w-full"
              }`}
              title="点击更换图片，或直接拖入 / Ctrl+V 粘贴"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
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
        ) : (
          <div className="flex w-full justify-center">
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
        <div className="flex items-center justify-end">
          <AspectRatioBadge
            actual={actualDims}
            target={{ width: targetInfo.width, height: targetInfo.height }}
            showDimensions
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="gap-1.5 text-xs"
        >
          <Upload className="size-3.5" />
          {uploading ? "上传中..." : node.data.assetUrl ? "更换图片" : "上传图片"}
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
          粘贴图片
        </Button>
      </div>
      {error && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
