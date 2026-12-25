import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Image as ImageIcon, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  isEditableEventTarget,
  isMediaFile,
  captureClipboardMedia,
} from "@/lib/mediaClipboard";
import { deferPasteWithUndo } from "@/lib/deferredPaste";
import type { ImageFlowNode } from "@/types/canvas";
import {
  useCanvasActions,
  useIsNodeHighlighted,
  useIsNodeSelected,
} from "../CanvasContext";

export const ImageNode = memo(function ImageNode({
  id,
  data,
  selected: flowSelected,
}: NodeProps<ImageFlowNode>) {
  const { updateNodeData } = useCanvasActions();
  const isNodeSelected = useIsNodeSelected(id);
  const highlighted = useIsNodeHighlighted(id);
  const selected = flowSelected || isNodeSelected;
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const labelRef = useRef(data.label);
  labelRef.current = data.label;

  const applyAsset = useCallback(
    (asset: { id: string; url: string; filename: string }) => {
      updateNodeData(id, {
        assetId: asset.id,
        assetUrl: asset.url,
        filename: asset.filename,
        label: labelRef.current || asset.filename,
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
    if (!selected) return;
    const onPaste = (e: ClipboardEvent) => {
      if (uploading) return;
      if (isEditableEventTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const captured = captureClipboardMedia(e.clipboardData, "image");
      if (!captured) return;
      deferPasteWithUndo({
        key: `node:${id}`,
        title: "即将粘贴图片到节点",
        files: captured.file ? [captured.file] : [],
        commit: async () => {
          setUploading(true);
          try {
            const asset = await captured.upload();
            if (asset) applyAsset(asset);
          } finally {
            setUploading(false);
          }
        },
      });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [id, selected, uploading, applyAsset]);

  const canDropFiles = (dt: DataTransfer) =>
    !uploading && Array.from(dt.types).includes("Files");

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
      className={`w-48 overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow ${
        dragging
          ? "border-primary ring-2 ring-primary/40"
          : highlighted
            ? "border-amber-500 ring-4 ring-amber-400/50"
            : selected
              ? "border-primary ring-2 ring-primary/40"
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
          className="text-[10px] text-muted-foreground hover:text-foreground"
        >
          {uploading ? "上传中..." : data.assetUrl ? "更换" : "上传"}
        </button>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleUpload(e.target.files?.[0])}
      />

      <div className="p-2.5">
        {data.assetUrl ? (
          <div
            title="选中后可 Ctrl+V 粘贴或拖入更换图片"
            className="aspect-video w-full overflow-hidden rounded-lg bg-muted"
          >
            <img
              src={data.assetUrl}
              alt={data.label || data.filename || "图片"}
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
              draggable={false}
            />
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
            className="flex h-24 w-full flex-col gap-1.5 border-dashed text-xs text-muted-foreground"
          >
            <Upload className="size-4" />
            <span>{uploading ? "上传中..." : "上传 / 粘贴图片"}</span>
          </Button>
        )}
        <div className="mt-1.5 truncate text-[11px] text-muted-foreground">
          {data.label || data.filename || "选中后可 Ctrl+V 粘贴"}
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
