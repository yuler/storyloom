import { memo, useCallback, useEffect, useRef, useState } from "react";
import { describeAspectRatio } from "@storyloom/shared";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Film, Image as ImageIcon, Link2, Upload } from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  getCachedMediaDimensions,
  setCachedMediaDimensions,
  type MediaDimensions,
} from "@/lib/mediaDimensions";
import {
  isEditableEventTarget,
  isMediaFile,
  captureClipboardMedia,
} from "@/lib/mediaClipboard";
import { showPasteErrorToast, showPasteUndoToast } from "@/lib/pasteWithUndo";
import type { ImageFlowNode } from "@/types/canvas";
import {
  useAutoHandoffState,
  useCanvasActions,
  useCanvasVideoDefaults,
  useIsNodeHighlighted,
  useIsNodeSelected,
  useMirrorLinkState,
} from "../CanvasContext";

export const ImageNode = memo(function ImageNode({
  id,
  data,
  selected: flowSelected,
}: NodeProps<ImageFlowNode>) {
  const { updateNodeData } = useCanvasActions();
  const videoDefaults = useCanvasVideoDefaults();
  const isNodeSelected = useIsNodeSelected(id);
  const highlighted = useIsNodeHighlighted(id);
  const mirrorLink = useMirrorLinkState(id, data.mirrorOfNodeId);
  const autoHandoff = useAutoHandoffState(id);
  const selected = flowSelected || isNodeSelected;
  const effectiveAssetUrl = data.mirrorOfNodeId
    ? (mirrorLink.sourceAssetUrl || data.assetUrl)
    : data.assetUrl;
  const isWaitingAutoHandoff =
    !effectiveAssetUrl && autoHandoff?.state === "waiting";
  const mirrorDisplayLabel =
    mirrorLink.sourceLabel || data.mirrorOfLabel || "上镜尾帧";
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [mediaDims, setMediaDims] = useState<
    { url: string; dims: MediaDimensions } | undefined
  >(() => {
    const cached = getCachedMediaDimensions(effectiveAssetUrl);
    return effectiveAssetUrl && cached
      ? { url: effectiveAssetUrl, dims: cached }
      : undefined;
  });
  const dataRef = useRef(data);
  dataRef.current = data;

  const targetAspect = describeAspectRatio(
    videoDefaults.width,
    videoDefaults.height
  );
  const nodeWidthClass =
    targetAspect.orientation === "portrait"
      ? "w-36"
      : targetAspect.orientation === "square"
        ? "w-40"
        : "w-48";
  const actualDims =
    effectiveAssetUrl && mediaDims?.url === effectiveAssetUrl
      ? mediaDims.dims
      : getCachedMediaDimensions(effectiveAssetUrl);

  const applyAsset = useCallback(
    (asset: { id: string; url: string; filename: string }) => {
      updateNodeData(id, {
        assetId: asset.id,
        assetUrl: asset.url,
        filename: asset.filename,
        label: dataRef.current.label || asset.filename,
      });
    },
    [id, updateNodeData]
  );

  const handleUpload = async (file: File | undefined) => {
    if (!file || uploading || !isMediaFile(file, "image")) return;
    setUploading(true);
    try {
      const asset = await api.assets.upload(file);
      applyAsset(asset);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  useEffect(() => {
    if (!selected || isWaitingAutoHandoff) return;
    const onPaste = (e: ClipboardEvent) => {
      if (uploading) return;
      if (isEditableEventTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const captured = captureClipboardMedia(e.clipboardData, "image");
      if (!captured) return;
      e.preventDefault();
      void (async () => {
        setUploading(true);
        try {
          const asset = await captured.upload();
          if (!asset) return;
          const prev = {
            assetId: dataRef.current.assetId,
            assetUrl: dataRef.current.assetUrl,
            filename: dataRef.current.filename,
            label: dataRef.current.label,
          };
          applyAsset(asset);
          showPasteUndoToast({
            key: `node:${id}`,
            kind: "image",
            undo: () => updateNodeData(id, prev),
          });
        } catch (err) {
          showPasteErrorToast(err, "粘贴图片失败");
        } finally {
          setUploading(false);
        }
      })();
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [id, selected, isWaitingAutoHandoff, uploading, applyAsset, updateNodeData]);

  const canDropFiles = (dt: DataTransfer) =>
    !uploading &&
    !isWaitingAutoHandoff &&
    Array.from(dt.types).includes("Files");

  return (
    <div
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
        e.stopPropagation();
        setDragging(false);
        void handleUpload(e.dataTransfer.files?.[0]);
      }}
      className={`${nodeWidthClass} overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow ${
        dragging
          ? "border-primary ring-2 ring-primary/40"
          : highlighted
            ? "border-amber-500 ring-4 ring-amber-400/50"
            : mirrorLink.isPeerActive || (selected && mirrorLink.isLinked)
              ? "border-cyan-500 ring-4 ring-cyan-400/50"
              : selected
                ? "border-primary ring-2 ring-primary/40"
                : data.mirrorOfNodeId
                  ? "border-cyan-500/60"
                  : data.extractedFromShotId || isWaitingAutoHandoff
                    ? "border-emerald-500/60"
                    : "border-border"
      }`}
    >
      <div className="flex items-center justify-between border-b bg-sky-500/10 px-2.5 py-1.5">
        <span className="flex items-center gap-1 text-[11px] font-medium text-sky-700 dark:text-sky-400">
          <ImageIcon className="size-3" />
          图片
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            inputRef.current?.click();
          }}
          title={
            isWaitingAutoHandoff
              ? "默认自动截取上镜视频尾帧；点击可手动指定静态图覆盖"
              : undefined
          }
          className={`text-[10px] hover:text-foreground ${
            isWaitingAutoHandoff
              ? "text-muted-foreground/75"
              : "text-muted-foreground"
          }`}
        >
          {uploading
            ? "上传中..."
            : effectiveAssetUrl
              ? "更换"
              : isWaitingAutoHandoff
                ? "手动指定"
                : "上传"}
        </button>
      </div>

      {data.mirrorOfNodeId ? (
        <div
          className="flex items-center gap-1 border-b border-cyan-500/20 bg-cyan-500/10 px-2 py-1 text-[10px] font-medium text-cyan-700 dark:text-cyan-300"
          title={`与源图片节点（${mirrorDisplayLabel}）双向同步`}
        >
          <Link2 className="size-2.5 shrink-0" />
          <span className="truncate">
            镜像自 {mirrorDisplayLabel}
          </span>
        </div>
      ) : data.extractedFromShotId ? (
        <div
          className="flex items-center gap-1 border-b border-emerald-500/20 bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
          title={`提取自「${data.extractedFromLabel || data.extractedFromShotId}」已生成视频的最后一帧`}
        >
          <Film className="size-2.5 shrink-0" />
          <span className="truncate">
            {data.extractedFromLabel ? `${data.extractedFromLabel} 视频尾帧` : "上镜视频尾帧"}
          </span>
        </div>
      ) : isWaitingAutoHandoff ? (
        <div
          className="flex items-center gap-1 border-b border-emerald-500/20 bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
          title={
            autoHandoff.prevHasVideo
              ? `入队时将自动截取「${autoHandoff.prevShotName}」的视频尾帧作为本镜首帧`
              : `将等待「${autoHandoff.prevShotName}」渲染完成后自动截取尾帧作为本镜首帧`
          }
        >
          <Link2 className="size-2.5 shrink-0" />
          <span className="truncate">自动接力 · 上镜尾帧</span>
        </div>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleUpload(e.target.files?.[0])}
      />

      <div className="p-2.5">
        {effectiveAssetUrl ? (
          <div
            title="选中后可 Ctrl+V 粘贴或拖入更换图片"
            style={{
              aspectRatio: `${targetAspect.width} / ${targetAspect.height}`,
            }}
            className="relative w-full overflow-hidden rounded-lg bg-muted"
          >
            <img
              src={effectiveAssetUrl}
              alt={data.label || data.filename || "图片"}
              loading="lazy"
              decoding="async"
              onLoad={(e) => {
                const dims = setCachedMediaDimensions(
                  effectiveAssetUrl,
                  e.currentTarget.naturalWidth,
                  e.currentTarget.naturalHeight
                );
                if (dims && effectiveAssetUrl) {
                  setMediaDims({ url: effectiveAssetUrl, dims });
                }
              }}
              className="size-full object-contain"
              draggable={false}
            />
            {data.mirrorOfNodeId && (
              <span
                title={`镜像自 ${mirrorDisplayLabel}`}
                className="pointer-events-none absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-md bg-cyan-600/85 text-white shadow-sm backdrop-blur-xs"
              >
                <Link2 className="size-3.5" aria-hidden="true" />
              </span>
            )}
          </div>
        ) : isWaitingAutoHandoff ? (
          <div
            style={{
              aspectRatio: `${targetAspect.width} / ${targetAspect.height}`,
            }}
            title={
              autoHandoff.prevHasVideo
                ? `入队时将自动截取「${autoHandoff.prevShotName}」的视频尾帧作为首帧，无需手动上传`
                : `等待「${autoHandoff.prevShotName}」出片后自动截取尾帧作为首帧，无需手动上传`
            }
            className="flex w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-emerald-500/40 bg-emerald-500/5 px-2 text-center text-emerald-700 dark:text-emerald-300"
          >
            <Film className="size-4 opacity-80" />
            <span className="text-[11px] font-medium leading-tight">
              {uploading ? "上传中..." : "自动接力"}
            </span>
            <span className="line-clamp-3 text-[10px] leading-snug text-emerald-700/80 dark:text-emerald-300/80">
              {autoHandoff.prevHasVideo
                ? `入队时自动截取「${autoHandoff.prevShotName}」尾帧`
                : `等待「${autoHandoff.prevShotName}」出片后自动接力`}
            </span>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={(e) => {
              e.stopPropagation();
              inputRef.current?.click();
            }}
            style={{
              aspectRatio: `${targetAspect.width} / ${targetAspect.height}`,
            }}
            className="flex h-auto w-full flex-col gap-1.5 border-dashed px-2 text-xs text-muted-foreground"
          >
            <Upload className="size-4" />
            <span className="whitespace-normal text-center leading-tight">
              {uploading ? "上传中..." : "上传 / 粘贴图片"}
            </span>
          </Button>
        )}
        <div className="mt-1.5 flex items-center justify-between gap-1.5">
          <div className="min-w-0 truncate text-[11px] text-muted-foreground">
            {data.label || data.filename || "选中后可 Ctrl+V 粘贴"}
          </div>
          <AspectRatioBadge
            actual={actualDims}
            target={{ width: targetAspect.width, height: targetAspect.height }}
          />
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!size-3 !border-2 !border-card !bg-sky-500"
      />
    </div>
  );
});
