import { useState } from "react";
import {
  describeAspectRatio,
  formatFrameAnchorLabel,
  MAX_SHOT_REF_IMAGES,
  type Character,
  type ShotMode,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { Image as ImageIcon, Maximize2, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import { listShotLinkedImages, type ShotLinkedImage } from "@/lib/shotImages";
import type { StoryFlowNode } from "@/types/canvas";

interface ShotLinkedImagesProps {
  shotNodeId: string;
  shotMode: ShotMode;
  nodes: StoryFlowNode[];
  edges: Edge[];
  charactersById: Map<string, Character>;
  characterRefsContext?: ResolveNodeImagesContext;
  targetAspect?: { width: number; height: number };
  highlightedNodeId: string | null;
  onHighlightNode: (nodeId: string) => void;
  /** When true (e.g. Review view), clicking a thumbnail opens lightbox preview directly and corner action jumps to Canvas. */
  preferPreviewOnClick?: boolean;
  /** "rail" stacks keyframes vertically for narrow side columns next to the video monitor. */
  layout?: "grid" | "rail";
  /** Restrict which group is rendered (defaults to "all"). */
  section?: "all" | "frames" | "characterRefs";
}

interface PreviewTarget {
  url: string;
  title: string;
  badge: string;
}

export function ShotLinkedImages({
  shotNodeId,
  shotMode,
  nodes,
  edges,
  charactersById,
  characterRefsContext,
  targetAspect,
  highlightedNodeId,
  onHighlightNode,
  preferPreviewOnClick = false,
  layout = "grid",
  section = "all",
}: ShotLinkedImagesProps) {
  const [preview, setPreview] = useState<PreviewTarget | null>(null);

  const images = listShotLinkedImages(
    shotNodeId,
    nodes,
    edges,
    charactersById,
    characterRefsContext
  );
  const showFrames = section === "all" || section === "frames";
  const showCharacterRefs = section === "all" || section === "characterRefs";
  const frames = showFrames
    ? images.filter((img) => img.role === "firstFrame")
    : [];
  const characterRefs = showCharacterRefs
    ? images.filter((img) => img.role === "characterRef")
    : [];
  const overRefLimit =
    shotMode === "ref2va" && characterRefs.length > MAX_SHOT_REF_IMAGES;
  const targetInfo = targetAspect
    ? describeAspectRatio(targetAspect.width, targetAspect.height)
    : null;
  const isPortrait = targetInfo?.orientation === "portrait";

  const openPreview = (img: ShotLinkedImage, badge: string) => {
    if (!img.assetUrl) return;
    setPreview({
      url: img.assetUrl,
      title: img.label,
      badge,
    });
  };

  if (frames.length === 0 && characterRefs.length === 0) {
    if (section === "characterRefs") {
      return (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">角色参考图</span>
            <span className="text-[11px] text-muted-foreground">未关联</span>
          </div>
          <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
            当前分镜未连接角色参考图。
          </p>
        </div>
      );
    }
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium">关联图片</span>
          <span className="text-[11px] text-muted-foreground">未连接</span>
        </div>
        <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
          把图片节点或角色节点连到此分镜后，这里会只读展示首帧 / 中间帧 / 尾帧与角色参考图。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {frames.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">关键帧</span>
            <span className="text-[11px] text-muted-foreground">
              {frames.length} 张 · 只读
            </span>
          </div>
          <div
            className={
              layout === "rail"
                ? "grid grid-cols-1 gap-2"
                : isPortrait
                  ? "flex flex-wrap items-start gap-2"
                  : frames.length >= 3
                    ? "grid grid-cols-3 gap-2"
                    : "grid grid-cols-2 gap-2"
            }
          >
            {frames.map((img, idx) => {
              const active = highlightedNodeId === img.nodeId;
              const roleLabel = img.frameRole
                ? formatFrameAnchorLabel(img.frameRole, img.framePosition)
                : "首帧";
              return (
                <div
                  key={`${img.nodeId}-${img.edgeId ?? "frame"}-${idx}`}
                  className={`group relative overflow-hidden rounded-lg border bg-card transition-shadow ${
                    isPortrait
                      ? layout === "rail"
                        ? "mx-auto w-fit max-w-full"
                        : "w-fit max-w-full"
                      : "w-full"
                  } ${
                    active
                      ? "border-primary ring-2 ring-primary/30"
                      : "border-border hover:border-primary/50"
                  }`}
                >
                  <button
                    type="button"
                    title={
                      preferPreviewOnClick
                        ? `放大预览 · ${roleLabel} · ${img.label}`
                        : `定位画布节点 · ${roleLabel} · ${img.label}`
                    }
                    onClick={() => {
                      if (preferPreviewOnClick && img.assetUrl) {
                        openPreview(img, roleLabel);
                      } else {
                        onHighlightNode(img.nodeId);
                      }
                    }}
                    className="block w-full text-left"
                  >
                    <div
                      style={
                        targetInfo
                          ? {
                              aspectRatio: `${targetInfo.width} / ${targetInfo.height}`,
                            }
                          : undefined
                      }
                      className={`relative flex items-center justify-center bg-muted ${
                        isPortrait
                          ? "h-44 max-w-full"
                          : targetInfo
                            ? "w-full"
                            : "aspect-video w-full"
                      }`}
                    >
                      {img.assetUrl ? (
                        <img
                          src={img.assetUrl}
                          alt={`${roleLabel} · ${img.label}`}
                          className="size-full object-contain"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-1 text-muted-foreground">
                          <ImageIcon className="size-4" />
                          <span className="text-[10px]">待上传</span>
                        </div>
                      )}
                      <span className="absolute left-1.5 top-1.5 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-medium text-foreground shadow-xs">
                        {roleLabel}
                      </span>
                    </div>
                    <div className="w-0 min-w-full truncate px-2 py-1.5 text-[11px] text-muted-foreground">
                      {img.label}
                    </div>
                  </button>
                  {preferPreviewOnClick ? (
                    <button
                      type="button"
                      title="去画布定位该图片节点"
                      onClick={(e) => {
                        e.stopPropagation();
                        onHighlightNode(img.nodeId);
                      }}
                      className="absolute right-1.5 top-1.5 rounded-md bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground opacity-0 shadow-xs transition-opacity hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      画布
                    </button>
                  ) : (
                    img.assetUrl && (
                      <button
                        type="button"
                        title="放大预览原图"
                        aria-label={`放大预览${roleLabel}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openPreview(img, roleLabel);
                        }}
                        className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-background/85 text-foreground opacity-0 shadow-xs transition-opacity hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <Maximize2 className="size-3" />
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {characterRefs.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">角色参考图</span>
            <span
              className={`text-[11px] ${
                overRefLimit ? "font-medium text-destructive" : "text-muted-foreground"
              }`}
            >
              {shotMode === "ref2va"
                ? `${characterRefs.length}/${MAX_SHOT_REF_IMAGES} 张`
                : `${characterRefs.length} 张 · 仅造型/音色参考`}
            </span>
          </div>
          {overRefLimit && (
            <p className="text-[11px] text-destructive">
              超出 ref2va 上限（最多 {MAX_SHOT_REF_IMAGES} 张），请在角色节点里减少勾选。
            </p>
          )}
          <div
            className={`grid gap-2 ${
              layout === "rail" ? "grid-cols-2" : "grid-cols-3"
            }`}
          >
            {characterRefs.map((img, idx) => {
              const active = highlightedNodeId === img.nodeId;
              return (
                <div
                  key={`${img.nodeId}-ref-${idx}`}
                  className={`group relative overflow-hidden rounded-lg border bg-card transition-shadow ${
                    active
                      ? "border-primary ring-2 ring-primary/30"
                      : "border-border hover:border-primary/50"
                  }`}
                >
                  <button
                    type="button"
                    title={
                      preferPreviewOnClick
                        ? `放大预览角色参考图 · ${img.label}`
                        : `定位角色节点 · ${img.label}`
                    }
                    onClick={() => {
                      if (preferPreviewOnClick && img.assetUrl) {
                        openPreview(img, "角色参考");
                      } else {
                        onHighlightNode(img.nodeId);
                      }
                    }}
                    className="block w-full text-left"
                  >
                    <div className="relative flex aspect-[3/4] max-h-32 w-full items-center justify-center bg-muted/70">
                      {img.assetUrl ? (
                        <img
                          src={img.assetUrl}
                          alt={img.label}
                          className="size-full object-contain"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-1 text-muted-foreground">
                          <User className="size-4" />
                          <span className="text-[10px]">暂无参考图</span>
                        </div>
                      )}
                    </div>
                    <div className="truncate px-1.5 py-1 text-[10px] text-muted-foreground">
                      {img.label}
                    </div>
                  </button>
                  {img.assetUrl && (
                    <button
                      type="button"
                      title="放大预览角色参考图"
                      aria-label={`放大预览 ${img.label}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openPreview(img, "角色参考");
                      }}
                      className="absolute right-1 top-1 grid size-5 place-items-center rounded bg-background/85 text-foreground opacity-0 shadow-xs transition-opacity hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <Maximize2 className="size-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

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
    </div>
  );
}
