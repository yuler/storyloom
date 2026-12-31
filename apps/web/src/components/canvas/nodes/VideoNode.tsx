import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  describeAspectRatio,
  hasNewVersionToReview,
  isGenerationDiscarded,
  type ShotReviewStatus,
} from "@storyloom/shared";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
import { generationStatusLabel, labelGenerations } from "@/lib/generations";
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
import type { VideoFlowNode } from "@/types/canvas";
import {
  matchesCanvasReviewFilter,
  useCanvasActions,
  useCanvasGenerations,
  useCanvasQueue,
  useCanvasReviewFilter,
  useCanvasShot,
  useCanvasVideoDefaults,
  useCanvasVideoMeta,
  useIsNodeSelected,
} from "../CanvasContext";

export const VideoNode = memo(function VideoNode({
  id,
  data,
  selected: flowSelected,
}: NodeProps<VideoFlowNode>) {
  const { updateNodeData, updateShotReview } = useCanvasActions();
  const videoDefaults = useCanvasVideoDefaults();
  const reviewFilter = useCanvasReviewFilter();
  const isNodeSelected = useIsNodeSelected(id);
  const selected = flowSelected || isNodeSelected;
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [playerActive, setPlayerActive] = useState(false);
  const [autoPlayRequested, setAutoPlayRequested] = useState(false);

  // Upstream shot ID and first-frame poster URL (no React Flow store scan on pan/zoom).
  const { shotId, posterUrl } = useCanvasVideoMeta(id);
  const shot = useCanvasShot(shotId ?? "");
  const generations = useCanvasGenerations(shotId);
  const allVersions = useMemo(() => labelGenerations(generations), [generations]);
  const versions = useMemo(
    () => allVersions.filter((v) => !isGenerationDiscarded(v)),
    [allVersions]
  );
  const discardedCount = allVersions.length - versions.length;
  const active =
    versions.find((v) => v.id === data.activeVersionId) ?? versions.at(-1);
  const hasNewVersion = shot ? hasNewVersionToReview(shot, generations) : false;
  const dimmed =
    reviewFilter !== "all" &&
    shot !== undefined &&
    !matchesCanvasReviewFilter(shot.reviewStatus, reviewFilter);
  const showUploaded =
    Boolean(data.assetUrl) &&
    (data.activeVersionId === "uploaded" || !active?.assetUrl);
  const displayUrl = showUploaded ? data.assetUrl : active?.assetUrl;
  const inProgress =
    !showUploaded &&
    (active?.status === "queued" || active?.status === "running");
  const queue = useCanvasQueue(!showUploaded && active?.status === "running");

  // Real length & natural dimensions of the displayed video, read from its metadata.
  const [durationInfo, setDurationInfo] = useState<{ url: string; sec: number }>();
  const [videoDims, setVideoDims] = useState<
    { url: string; dims: MediaDimensions } | undefined
  >();
  const durationLabel =
    displayUrl && durationInfo?.url === displayUrl
      ? `${String(Math.round(durationInfo.sec)).padStart(2, "0")}s`
      : undefined;

  const targetAspect = describeAspectRatio(
    videoDefaults.width,
    videoDefaults.height
  );
  const nodeWidthClass =
    targetAspect.orientation === "portrait"
      ? "w-44"
      : targetAspect.orientation === "square"
        ? "w-52"
        : "w-64";

  const actualDims: MediaDimensions | undefined =
    (displayUrl && videoDims?.url === displayUrl ? videoDims.dims : undefined) ??
    getCachedMediaDimensions(displayUrl) ??
    (!showUploaded && active?.width && active?.height
      ? { width: active.width, height: active.height }
      : undefined);

  // Reset manual playback state when the active video source changes.
  useEffect(() => {
    setAutoPlayRequested(false);
  }, [displayUrl]);

  const showNativeVideo = Boolean(displayUrl) && (selected || playerActive);

  const dataRef = useRef(data);
  dataRef.current = data;
  const applyAsset = useCallback(
    (asset: { id: string; url: string; filename: string }) => {
      updateNodeData(id, {
        assetId: asset.id,
        assetUrl: asset.url,
        filename: asset.filename,
        activeVersionId: "uploaded",
        label: dataRef.current.label || asset.filename,
      });
    },
    [id, updateNodeData]
  );

  const handleUpload = async (file: File | undefined) => {
    if (!file || uploading || !isMediaFile(file, "video")) return;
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
      const captured = captureClipboardMedia(e.clipboardData, "video");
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
            activeVersionId: dataRef.current.activeVersionId,
            label: dataRef.current.label,
          };
          applyAsset(asset);
          showPasteUndoToast({
            key: `node:${id}`,
            kind: "video",
            undo: () => updateNodeData(id, prev),
          });
        } catch (err) {
          showPasteErrorToast(err, "粘贴视频失败");
        } finally {
          setUploading(false);
        }
      })();
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [id, selected, uploading, applyAsset, updateNodeData]);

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
      className={`${nodeWidthClass} overflow-hidden rounded-xl border bg-card shadow-sm transition-all ${
        dimmed ? "opacity-30" : ""
      } ${
        dragging
          ? "border-primary ring-2 ring-primary/40"
          : selected
            ? "border-primary ring-2 ring-primary/40"
            : shot?.reviewStatus === "needs_rerun"
              ? "border-rose-500/60"
              : shot?.reviewStatus === "ok"
                ? "border-emerald-500/50"
                : "border-border"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!size-3 !border-2 !border-card !bg-emerald-500"
      />

      <div className="flex items-center justify-between gap-1 border-b bg-emerald-500/10 px-2.5 py-1.5">
        <span className="flex min-w-0 items-center gap-1 truncate text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          <Film className="size-3 shrink-0" />
          <span className="truncate">{data.label || "视频输出"}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {!showUploaded && active && (
            <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
              {active.label} · {generationStatusLabel(active, queue).slice(0, 12)}
            </Badge>
          )}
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
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => void handleUpload(e.target.files?.[0])}
      />

      <div className="space-y-2 p-2.5">
        <div
          style={{
            aspectRatio: `${targetAspect.width} / ${targetAspect.height}`,
          }}
          className="relative w-full overflow-hidden rounded-lg bg-zinc-950"
        >
          {durationLabel && (
            <span className="pointer-events-none absolute top-1.5 left-1.5 z-10 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-white tabular-nums">
              {durationLabel}
            </span>
          )}
          {displayUrl ? (
            showNativeVideo ? (
              <video
                key={displayUrl}
                src={displayUrl}
                poster={posterUrl}
                controls
                autoPlay={autoPlayRequested}
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const sec = e.currentTarget.duration;
                  if (Number.isFinite(sec)) {
                    setDurationInfo({ url: displayUrl, sec });
                  }
                  const dims = setCachedMediaDimensions(
                    displayUrl,
                    e.currentTarget.videoWidth,
                    e.currentTarget.videoHeight
                  );
                  if (dims) {
                    setVideoDims({ url: displayUrl, dims });
                  }
                }}
                onEnded={() => {
                  setAutoPlayRequested(false);
                  setPlayerActive(false);
                }}
                className="nodrag size-full object-contain"
              />
            ) : (
              <button
                type="button"
                title="点击播放视频"
                onClick={(e) => {
                  e.stopPropagation();
                  setAutoPlayRequested(true);
                  setPlayerActive(true);
                }}
                className="nodrag group relative flex size-full items-center justify-center overflow-hidden bg-zinc-950 text-white"
              >
                {posterUrl && (
                  <img
                    src={posterUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="size-full object-contain opacity-85 transition-opacity group-hover:opacity-100"
                  />
                )}
                <span className="absolute flex size-9 items-center justify-center rounded-full bg-black/55 text-white shadow-md backdrop-blur-[2px] transition-transform group-hover:scale-105 group-hover:bg-black/75">
                  <Play className="ml-0.5 size-4 fill-current" />
                </span>
              </button>
            )
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-1 px-2 text-center text-zinc-400">
              <div className="flex size-8 items-center justify-center rounded-full bg-white/10">
                {inProgress || uploading ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Play className="size-3.5 fill-current" />
                )}
              </div>
              <span className="line-clamp-3 text-[11px]">
                {uploading
                  ? "视频上传中..."
                  : active
                    ? generationStatusLabel(active, queue)
                    : shotId
                      ? "点分镜「生成」，或拖入 / Ctrl+V 粘贴视频"
                      : "连接分镜生成，或拖入 / Ctrl+V 粘贴视频"}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {versions.length > 0 &&
              versions.map((ver) => (
                <button
                  key={ver.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateNodeData(id, { activeVersionId: ver.id });
                  }}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                    !showUploaded && ver.id === active?.id
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {ver.label}
                </button>
              ))}
            {discardedCount > 0 && (
              <span
                title={`另有 ${discardedCount} 个已软作废版本（在右侧属性或审片页可查看/恢复）`}
                className="rounded border border-dashed px-1 py-0.5 font-mono text-[9px] text-muted-foreground"
              >
                废{discardedCount}
              </span>
            )}
            {versions.length > 0 && data.assetUrl && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  updateNodeData(id, { activeVersionId: "uploaded" });
                }}
                className={`rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                  showUploaded
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                上传
              </button>
            )}
          </div>
          <AspectRatioBadge
            actual={actualDims}
            target={{ width: targetAspect.width, height: targetAspect.height }}
          />
        </div>

        {shot && (
          <div
            className="nodrag flex flex-wrap items-center justify-between gap-1 border-t pt-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-1">
              {(
                [
                  {
                    status: "ok" as ShotReviewStatus,
                    label: "OK",
                    title: "标为 OK（再点取消）",
                    Icon: CheckCircle2,
                    activeCls:
                      "border-emerald-600 bg-emerald-600 text-white",
                    idleCls:
                      "border-border bg-background text-muted-foreground hover:border-emerald-500/50 hover:text-emerald-700 dark:hover:text-emerald-300",
                  },
                  {
                    status: "needs_rerun" as ShotReviewStatus,
                    label: "重跑",
                    title: "标为不 OK / 待重跑（再点取消）",
                    Icon: RotateCcw,
                    activeCls: "border-rose-600 bg-rose-600 text-white",
                    idleCls:
                      "border-border bg-background text-muted-foreground hover:border-rose-500/50 hover:text-rose-700 dark:hover:text-rose-300",
                  },
                  {
                    status: "pending" as ShotReviewStatus,
                    label: "待定",
                    title: "标为待定（再点取消）",
                    Icon: Clock,
                    activeCls: "border-amber-500 bg-amber-500 text-white",
                    idleCls:
                      "border-border bg-background text-muted-foreground hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-300",
                  },
                ] as const
              ).map(({ status, label, title, Icon, activeCls, idleCls }) => {
                const isActive = (shot.reviewStatus ?? "unreviewed") === status;
                return (
                  <button
                    key={status}
                    type="button"
                    title={title}
                    onClick={() =>
                      updateShotReview(shot.id, {
                        reviewStatus: isActive ? "unreviewed" : status,
                        touchReview: true,
                      })
                    }
                    className={`inline-flex h-6 items-center justify-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-[10px] font-medium leading-none transition-colors ${
                      isActive ? activeCls : idleCls
                    }`}
                  >
                    <Icon className="size-2.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            {hasNewVersion && (
              <span
                title="已有新渲染完成的版本待复审"
                className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-medium leading-none text-sky-700 dark:text-sky-300"
              >
                <Sparkles className="size-2.5" />
                新版
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
