import { useRef, useState } from "react";
import { Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import type { ImageFlowNode } from "@/types/canvas";

interface ImageInspectorProps {
  node: ImageFlowNode;
  onUpdateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onDeleteNode: () => void;
}

export function ImageInspector({
  node,
  onUpdateNodeData,
  onDeleteNode,
}: ImageInspectorProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const asset = await api.assets.upload(file);
      onUpdateNodeData(node.id, {
        assetId: asset.id,
        assetUrl: asset.url,
        filename: asset.filename,
        label: node.data.label || asset.filename,
      });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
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
      {node.data.assetUrl ? (
        <button
          type="button"
          className="block w-full overflow-hidden rounded-lg border bg-muted"
          title="点击更换图片"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          <img
            src={node.data.assetUrl}
            alt={node.data.label || "图片"}
            className="w-full object-contain"
          />
        </button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="flex h-24 w-full flex-col gap-1.5 border-dashed text-xs text-muted-foreground"
        >
          <Upload className="size-4" />
          <span>{uploading ? "上传中..." : "点击上传图片"}</span>
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? "上传中..." : node.data.assetUrl ? "更换图片" : "上传图片"}
      </Button>
    </div>
  );
}
