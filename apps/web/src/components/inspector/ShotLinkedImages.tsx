import {
  formatFrameAnchorLabel,
  type Character,
  type FrameAnchorRole,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { Image as ImageIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ResolveNodeImagesContext } from "@/lib/characterRefs";
import { listShotLinkedImages } from "@/lib/shotImages";
import type { StoryFlowNode } from "@/types/canvas";

interface ShotLinkedImagesProps {
  shotNodeId: string;
  nodes: StoryFlowNode[];
  edges: Edge[];
  charactersById: Map<string, Character>;
  characterRefsContext?: ResolveNodeImagesContext;
  targetAspect?: { width: number; height: number };
  highlightedNodeId: string | null;
  onHighlightNode: (nodeId: string) => void;
  onUpdateEdgeFrameAnchor?: (
    edgeId: string,
    role: FrameAnchorRole,
    position?: number
  ) => void;
}

export function ShotLinkedImages({
  shotNodeId,
  nodes,
  edges,
  charactersById,
  characterRefsContext,
  targetAspect,
  highlightedNodeId,
  onHighlightNode,
  onUpdateEdgeFrameAnchor,
}: ShotLinkedImagesProps) {
  const images = listShotLinkedImages(
    shotNodeId,
    nodes,
    edges,
    charactersById,
    characterRefsContext
  );

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium">关联图片</span>
        <span className="text-[11px] text-muted-foreground">
          {images.length > 0 ? `${images.length} 张` : "未连接"}
        </span>
      </div>
      {images.length === 0 ? (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          把图片节点或角色节点连到此分镜后，会显示在这里。可连多张图片分别设为首帧 / 中间帧 / 尾帧。
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-1.5">
          {images.map((img, idx) => {
            const active = highlightedNodeId === img.nodeId;
            const roleLabel =
              img.role === "firstFrame" && img.frameRole
                ? formatFrameAnchorLabel(img.frameRole, img.framePosition)
                : "角色参考";
            return (
              <div
                key={`${img.nodeId}-${img.edgeId ?? img.role}-${idx}`}
                className={`overflow-hidden rounded-md border transition-shadow ${
                  active
                    ? "border-primary ring-2 ring-primary/30"
                    : "border-border hover:border-primary/50"
                }`}
              >
                <button
                  type="button"
                  title={`${roleLabel} · ${img.label}`}
                  onClick={() => onHighlightNode(img.nodeId)}
                  className="block w-full text-left"
                >
                  <div
                    style={
                      img.role === "firstFrame" && targetAspect
                        ? {
                            aspectRatio: `${targetAspect.width} / ${targetAspect.height}`,
                          }
                        : undefined
                    }
                    className={`relative flex w-full items-center justify-center bg-muted ${
                      img.role === "firstFrame" && targetAspect
                        ? "max-h-44"
                        : "aspect-video"
                    }`}
                  >
                    {img.assetUrl ? (
                      <img
                        src={img.assetUrl}
                        alt={img.label}
                        className="size-full object-contain"
                      />
                    ) : (
                      <ImageIcon className="size-4 text-muted-foreground" />
                    )}
                    <span className="absolute left-1 top-1 rounded bg-background/85 px-1 py-0.5 text-[9px] font-medium text-foreground shadow-xs">
                      {roleLabel}
                    </span>
                  </div>
                  <div className="truncate px-1.5 pt-1 text-[10px] text-muted-foreground">
                    {img.label}
                  </div>
                </button>
                {img.role === "firstFrame" &&
                  img.edgeId &&
                  img.frameRole &&
                  onUpdateEdgeFrameAnchor && (
                    <div className="flex items-center gap-1 px-1.5 py-1">
                      <Select
                        value={img.frameRole}
                        onValueChange={(value) => {
                          if (!value) return;
                          onUpdateEdgeFrameAnchor(
                            img.edgeId!,
                            value as FrameAnchorRole,
                            img.framePosition ?? 50
                          );
                        }}
                      >
                        <SelectTrigger className="h-6 flex-1 px-1.5 text-[10px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="first">首帧</SelectItem>
                          <SelectItem value="middle">中间帧</SelectItem>
                          <SelectItem value="last">尾帧</SelectItem>
                        </SelectContent>
                      </Select>
                      {img.frameRole === "middle" && (
                        <div className="flex items-center gap-0.5">
                          <Input
                            type="number"
                            min={1}
                            max={99}
                            value={img.framePosition ?? 50}
                            onChange={(e) => {
                              const next = Number.parseInt(e.target.value, 10);
                              if (!Number.isNaN(next)) {
                                onUpdateEdgeFrameAnchor(
                                  img.edgeId!,
                                  "middle",
                                  next
                                );
                              }
                            }}
                            className="h-6 w-11 px-1 font-mono text-[10px]"
                            title="中间帧位置（1%~99%）"
                          />
                          <span className="text-[10px] text-muted-foreground">%</span>
                        </div>
                      )}
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
