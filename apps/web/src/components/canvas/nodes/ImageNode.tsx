import { useRef, useState } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Image as ImageIcon, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { ImageFlowNode } from "@/types/canvas";
import { useCanvasContext } from "../CanvasContext";

export function ImageNode({ id, data, selected }: NodeProps<ImageFlowNode>) {
  const { updateNodeData, highlightedNodeId } = useCanvasContext();
  const highlighted = highlightedNodeId === id;
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const asset = await api.assets.upload(file);
      updateNodeData(id, {
        assetId: asset.id,
        assetUrl: asset.url,
        filename: asset.filename,
        label: data.label || asset.filename,
      });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className={`w-48 overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow ${
        highlighted
          ? "border-amber-500 ring-4 ring-amber-400/50"
          : selected
            ? "border-primary ring-2 ring-primary/25"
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
            title="点击后可在右侧更换图片"
            className="aspect-video w-full overflow-hidden rounded-lg bg-muted"
          >
            <img
              src={data.assetUrl}
              alt={data.label || data.filename || "图片"}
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
            <span>{uploading ? "上传中..." : "点击上传图片"}</span>
          </Button>
        )}
        <div className="mt-1.5 truncate text-[11px] text-muted-foreground">
          {data.label || data.filename || "未上传图片"}
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!size-3 !border-2 !border-card !bg-sky-500"
      />
    </div>
  );
}
