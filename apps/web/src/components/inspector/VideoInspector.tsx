import { useRef, useState } from "react";
import {
  describeAspectRatio,
  type GenerationView,
  type QueueSnapshot,
} from "@storyloom/shared";
import { ClipboardPaste, Film, PlusCircle, Trash2, Upload } from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { generationStatusLabel, labelGenerations } from "@/lib/generations";
import {
  getCachedMediaDimensions,
  setCachedMediaDimensions,
  type MediaDimensions,
} from "@/lib/mediaDimensions";
import {
  isMediaFile,
  uploadMediaFromClipboardButton,
} from "@/lib/mediaClipboard";
import { cn } from "@/lib/utils";
import type { VideoFlowNode } from "@/types/canvas";

interface VideoInspectorProps {
  node: VideoFlowNode;
  shotId?: string;
  targetAspect?: { width: number; height: number };
  generations?: GenerationView[];
  queue?: QueueSnapshot;
  onUpdateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  onDeleteGeneration?: (generationId: string) => Promise<void>;
  onDeleteNode: () => void;
}

export function VideoInspector({
  node,
  shotId,
  targetAspect,
  generations,
  queue,
  onUpdateNodeData,
  onDeleteGeneration,
  onDeleteNode,
}: VideoInspectorProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [extracting, setExtracting] = useState<"attach_next" | "create_next" | null>(null);
  const [extractNotice, setExtractNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [videoDims, setVideoDims] = useState<
    { url: string; dims: MediaDimensions } | undefined
  >();
  const { confirm, confirmDialog } = useConfirm();

  const versions = labelGenerations(generations);
  const active =
    versions.find((v) => v.id === node.data.activeVersionId) ?? versions.at(-1);
  const showUploaded =
    Boolean(node.data.assetUrl) &&
    (node.data.activeVersionId === "uploaded" || !active?.assetUrl);
  const previewUrl = showUploaded ? node.data.assetUrl : active?.assetUrl;
  const totalCount = versions.length + (node.data.assetUrl ? 1 : 0);

  const targetInfo = describeAspectRatio(
    targetAspect?.width,
    targetAspect?.height
  );
  const isPortrait = targetInfo.orientation === "portrait";
  const actualDims: MediaDimensions | undefined =
    (previewUrl && videoDims?.url === previewUrl ? videoDims.dims : undefined) ??
    getCachedMediaDimensions(previewUrl) ??
    (!showUploaded && active?.width && active?.height
      ? { width: active.width, height: active.height }
      : undefined);

  const handleDeleteVersion = async (ver: (typeof versions)[number]) => {
    if (!onDeleteGeneration || deletingId) return;
    if (ver.status === "done") {
      const ok = await confirm({
        title: `删除 ${ver.label} 视频`,
        description: `确定要删除生成版本 ${ver.label} 吗？此操作不可撤销。`,
        confirmLabel: "确认删除",
      });
      if (!ok) return;
    }
    setError(null);
    setDeletingId(ver.id);
    try {
      await onDeleteGeneration(ver.id);
      if (node.data.activeVersionId === ver.id) {
        onUpdateNodeData(node.id, { activeVersionId: undefined });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除版本失败");
    } finally {
      setDeletingId(null);
    }
  };

  const handleRemoveUploaded = () => {
    onUpdateNodeData(node.id, {
      assetId: undefined,
      assetUrl: undefined,
      filename: undefined,
      activeVersionId:
        node.data.activeVersionId === "uploaded"
          ? undefined
          : node.data.activeVersionId,
    });
  };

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

  const handleExtractLastFrame = async (action: "attach_next" | "create_next") => {
    if (!shotId || extracting) return;
    setError(null);
    setExtractNotice(null);
    setExtracting(action);
    try {
      const res = await api.shots.extractLastFrame(shotId, {
        action,
        ...(active?.status === "done" && !showUploaded
          ? { generationId: active.id }
          : {}),
      });
      setExtractNotice(
        res.createdShot
          ? `已提取尾帧并新建接力镜「${res.targetShot?.name ?? ""}」`
          : `已提取尾帧并设为「${res.targetShot?.name ?? "下一镜"}」首帧`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "提取尾帧失败");
    } finally {
      setExtracting(null);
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

      <div className="space-y-1.5">
        {previewUrl ? (
          <div className="flex w-full justify-center">
            <div
              style={{
                aspectRatio: `${targetInfo.width} / ${targetInfo.height}`,
              }}
              className={`overflow-hidden rounded-lg border bg-zinc-950 ${
                isPortrait ? "h-72 max-w-full" : "w-full"
              }`}
            >
              <video
                key={previewUrl}
                src={previewUrl}
                controls
                onLoadedMetadata={(e) => {
                  const dims = setCachedMediaDimensions(
                    previewUrl,
                    e.currentTarget.videoWidth,
                    e.currentTarget.videoHeight
                  );
                  if (dims) {
                    setVideoDims({ url: previewUrl, dims });
                  }
                }}
                className="size-full object-contain"
              />
            </div>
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
                {uploading ? "上传中..." : "点击上传、拖拽或 Ctrl+V 粘贴视频"}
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
        {shotId && versions.some((v) => v.status === "done") && (
          <div className="space-y-1.5 pt-1">
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={extracting !== null}
                onClick={() => void handleExtractLastFrame("attach_next")}
                className="h-7 gap-1 px-2 text-[11px]"
                title="提取当前视频最后一帧，设为下一镜的首帧并标记接力长镜"
              >
                <Film className="size-3 shrink-0" />
                {extracting === "attach_next" ? "提取中..." : "尾帧→下镜首帧"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={extracting !== null}
                onClick={() => void handleExtractLastFrame("create_next")}
                className="h-7 gap-1 px-2 text-[11px]"
                title="提取当前视频最后一帧，并紧随其后新建一段接力长镜"
              >
                <PlusCircle className="size-3 shrink-0" />
                {extracting === "create_next" ? "新建中..." : "尾帧+新建续段"}
              </Button>
            </div>
            {extractNotice && (
              <p className="rounded-md bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                {extractNotice}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-xs">视频版本</Label>
          <span className="text-[11px] text-muted-foreground">
            共 {totalCount} 个
          </span>
        </div>
        {totalCount === 0 ? (
          <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
            暂无视频版本。连接分镜后点「生成」，或上传本地视频。
          </p>
        ) : (
          <ul className="space-y-1.5">
            {versions.map((ver) => {
              const isSelected = !showUploaded && ver.id === active?.id;
              const isRendering = queue?.currentGenerationId === ver.id;
              const statusText = generationStatusLabel(ver, queue);
              return (
                <li
                  key={ver.id}
                  className={cn(
                    "flex items-start gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors",
                    isSelected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:bg-muted/40"
                  )}
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() =>
                      onUpdateNodeData(node.id, { activeVersionId: ver.id })
                    }
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold">
                        {ver.label}
                      </span>
                      <Badge
                        variant={
                          ver.status === "failed" ? "destructive" : "secondary"
                        }
                        className={cn(
                          "h-4 px-1.5 text-[10px]",
                          ver.status === "done" &&
                            "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300",
                          isRendering &&
                            "bg-blue-500/20 text-blue-700 dark:text-blue-300"
                        )}
                        title={ver.error ?? undefined}
                      >
                        {ver.status === "failed" ? "失败" : statusText}
                      </Badge>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-muted-foreground">
                      {ver.mode && <span>{ver.mode}</span>}
                      {ver.seed ? <span>seed {ver.seed}</span> : null}
                      <span>
                        {new Date(ver.createdAt).toLocaleTimeString("zh-CN", {
                          hour12: false,
                        })}
                      </span>
                    </div>
                    {ver.status === "failed" && ver.error && (
                      <p
                        className="mt-0.5 line-clamp-2 text-[10px] text-destructive"
                        title={ver.error}
                      >
                        {ver.error}
                      </p>
                    )}
                  </button>
                  {onDeleteGeneration && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={isRendering || deletingId === ver.id}
                      title={
                        isRendering
                          ? "正在渲染中，无法删除"
                          : `删除 ${ver.label}`
                      }
                      className="size-6 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => void handleDeleteVersion(ver)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </li>
              );
            })}
            {node.data.assetUrl && (
              <li
                className={cn(
                  "flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors",
                  showUploaded
                    ? "border-primary bg-primary/5"
                    : "border-border bg-card hover:bg-muted/40"
                )}
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() =>
                    onUpdateNodeData(node.id, { activeVersionId: "uploaded" })
                  }
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold">上传视频</span>
                    <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                      本地
                    </Badge>
                  </div>
                  {node.data.filename && (
                    <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                      {node.data.filename}
                    </p>
                  )}
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title="移除上传视频"
                  className="size-6 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={handleRemoveUploaded}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </li>
            )}
          </ul>
        )}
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
      {confirmDialog}
    </div>
  );
}
