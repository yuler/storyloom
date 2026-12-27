import { readImageEdgeAnchor, type ShotMode } from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ImageFlowNode, StoryFlowNode } from "@/types/canvas";

interface ShotContinuitySectionProps {
  shotId: string;
  shotNodeId: string;
  continueFromPrev?: boolean;
  nodes: StoryFlowNode[];
  edges: Edge[];
  prevShotLastImageNode?: ImageFlowNode;
  onUpdateNodeData?: (nodeId: string, patch: Record<string, unknown>) => void;
  onUpdateShot: (
    shotId: string,
    patch: {
      continueFromPrev?: boolean;
      mode?: ShotMode;
    }
  ) => void;
}

export function ShotContinuitySection({
  shotId,
  shotNodeId,
  continueFromPrev,
  nodes,
  edges,
  prevShotLastImageNode,
  onUpdateNodeData,
  onUpdateShot,
}: ShotContinuitySectionProps) {
  const renderMirrorButton = () => {
    if (!prevShotLastImageNode || !onUpdateNodeData) return null;
    const firstEdge = edges.find((e) => {
      if (e.target !== shotNodeId) return false;
      const src = nodes.find((n) => n.id === e.source);
      if (src?.type !== "image") return false;
      return (
        readImageEdgeAnchor(e.data as Record<string, unknown> | undefined)
          .role === "first"
      );
    });
    const firstImgNode = firstEdge
      ? nodes.find((n) => n.id === firstEdge.source)
      : undefined;
    if (firstImgNode?.type !== "image") return null;

    const alreadyMirrored =
      firstImgNode.data.mirrorOfNodeId === prevShotLastImageNode.id;

    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={alreadyMirrored}
        className="h-7 w-full gap-1.5 text-[11px]"
        onClick={() => {
          onUpdateNodeData(firstImgNode.id, {
            assetId: prevShotLastImageNode.data.assetId,
            assetUrl: prevShotLastImageNode.data.assetUrl,
            filename: prevShotLastImageNode.data.filename,
            label: `镜像自 ${prevShotLastImageNode.data.label || "上镜尾帧"}`,
            mirrorOfNodeId: prevShotLastImageNode.id,
            mirrorOfLabel: prevShotLastImageNode.data.label || "上镜尾帧",
            extractedFromShotId: undefined,
            extractedFromLabel: undefined,
          });
          if (!continueFromPrev) {
            onUpdateShot(shotId, {
              continueFromPrev: true,
              mode: "i2v",
            });
          }
        }}
      >
        <Link2 className="size-3" />
        {alreadyMirrored
          ? "已镜像上镜尾帧（双向同步中）"
          : "镜像上镜尾帧作为本镜首帧"}
      </Button>
    );
  };

  return (
    <div className="space-y-1.5 rounded-lg border bg-muted/25 p-2.5 text-xs">
      <label className="flex cursor-pointer items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <Link2 className="size-3.5 text-primary" />
          <span>
            <span className="font-medium">接力长镜（承接上镜）</span>
            <span className="block text-[10px] text-muted-foreground">
              拼接时与上镜强制 0s 硬切并去重 1 帧交接帧
            </span>
          </span>
        </span>
        <input
          type="checkbox"
          checked={Boolean(continueFromPrev)}
          onChange={(e) =>
            onUpdateShot(shotId, { continueFromPrev: e.target.checked })
          }
          className="size-3.5 accent-primary"
        />
      </label>
      {renderMirrorButton()}
    </div>
  );
}
