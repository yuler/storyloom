import type { Character } from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { Image as ImageIcon } from "lucide-react";
import { listShotLinkedImages } from "@/lib/shotImages";
import type { StoryFlowNode } from "@/types/canvas";

interface ShotLinkedImagesProps {
  shotNodeId: string;
  nodes: StoryFlowNode[];
  edges: Edge[];
  charactersById: Map<string, Character>;
  highlightedNodeId: string | null;
  onHighlightNode: (nodeId: string) => void;
}

export function ShotLinkedImages({
  shotNodeId,
  nodes,
  edges,
  charactersById,
  highlightedNodeId,
  onHighlightNode,
}: ShotLinkedImagesProps) {
  const images = listShotLinkedImages(
    shotNodeId,
    nodes,
    edges,
    charactersById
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
          把图片节点或角色节点连到此分镜后，会显示在这里。点击可在画布上定位。
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-1.5">
          {images.map((img, idx) => {
            const active = highlightedNodeId === img.nodeId;
            return (
              <button
                key={`${img.nodeId}-${img.role}-${idx}`}
                type="button"
                title={`${img.role === "firstFrame" ? "首帧" : "角色参考"} · ${img.label}`}
                onClick={() => onHighlightNode(img.nodeId)}
                className={`overflow-hidden rounded-md border text-left transition-shadow ${
                  active
                    ? "border-primary ring-2 ring-primary/30"
                    : "border-border hover:border-primary/50"
                }`}
              >
                <div className="flex aspect-square w-full items-center justify-center bg-muted">
                  {img.assetUrl ? (
                    <img
                      src={img.assetUrl}
                      alt={img.label}
                      className="size-full object-cover"
                    />
                  ) : (
                    <ImageIcon className="size-4 text-muted-foreground" />
                  )}
                </div>
                <div className="truncate px-1 py-0.5 text-[9px]">{img.label}</div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
