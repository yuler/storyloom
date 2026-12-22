import { useRef, useState } from "react";
import { ClipboardPaste, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import {
  isMediaFile,
  uploadMediaFromClipboardButton,
} from "@/lib/mediaClipboard";
import type { VideoFlowNode } from "@/types/canvas";

interface VideoInspectorProps {
  node: VideoFlowNode;
  onUpdateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onDeleteNode: () => void;
}

export function VideoInspector({
  node,
  onUpdateNodeData,
  onDeleteNode,
}: VideoInspectorProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyAsset = (asset: {
    id: string;
    url: string;
    filename: string;
  }) => {
    onUpdateNodeData(node.id, {
      assetId: asset.id,
      assetUrl: asset.url,
      filename: asset.filename,
      activeVersionId: "uploaded",
      label: node.data.label || asset.filename,
    });
  };

  const handleUpload = async (file: File | undefined) => {
    if (!file || uploading) return;
    if (!isMediaFile(file, "video")) {
      setError("请选择、拖入或粘贴视频文件");
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const asset = await api.assets.upload(file);
      applyAsset(asset);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传视频失败");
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
      const asset = await uploadMediaFromClipboardButton("video");
      applyAsset(asset);
    } catch (err) {
      setError(err instanceof Error ? err.message : "粘贴视频失败");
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
          <h3 className="text-sm font-semibold">视频节点</h3>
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
        <Label className="text-xs">标题</Label>
        <Input
          value={node.data.label ?? ""}
          onChange={(e) => onUpdateNodeData(node.id, { label: e.target.value })}
          placeholder="视频输出"
          className="h-8 text-xs"
        />
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => void handleUpload(e.target.files?.[0])}
      />

      {node.data.assetUrl ? (
        <div className="overflow-hidden rounded-lg border bg-zinc-950">
          <video
            key={node.data.assetUrl}
            src={node.data.assetUrl}
            controls
            className="aspect-video w-full object-contain"
          />
        </div>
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
          <span>{uploading ? "上传中..." : "点击上传、拖拽或 Ctrl+V 粘贴视频"}</span>
        </Button>
      )}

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
          {uploading ? "上传中..." : node.data.assetUrl ? "更换视频" : "上传视频"}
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
          粘贴视频
        </Button>
      </div>

      {error && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {error}
        </p>
      )}

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        连接分镜节点后，点分镜上的「生成」入队，在底部队列面板点「开始跑」；也可以直接上传、拖入或按 Ctrl+V 粘贴本地视频。
      </p>
    </div>
  );
}
