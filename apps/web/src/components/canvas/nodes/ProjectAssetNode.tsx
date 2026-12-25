import { memo } from "react";
import {
  PROJECT_ASSET_KIND_LABELS,
  type ProjectAssetKind,
} from "@storyloom/shared";
import type { Node, NodeProps } from "@xyflow/react";
import { Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export interface ProjectAssetNodeData extends Record<string, unknown> {
  projectAssetId: string;
  name: string;
  kind: ProjectAssetKind;
  summary?: string;
  imageUrl?: string;
  imageLabel?: string;
}

export type ProjectAssetFlowNode = Node<ProjectAssetNodeData, "projectAsset">;

/**
 * Read-only reference card for episode-linked project assets (scenes / props / elements).
 * Intentionally omits React Flow Handles so no edges can be connected to or from it.
 */
export const ProjectAssetNode = memo(function ProjectAssetNode({
  data,
}: NodeProps<ProjectAssetFlowNode>) {
  const kindLabel = PROJECT_ASSET_KIND_LABELS[data.kind] ?? "素材";

  return (
    <div className="w-52 overflow-hidden rounded-xl border border-dashed border-teal-500/40 bg-card/95 shadow-sm">
      <div className="flex items-center justify-between gap-1.5 border-b bg-teal-500/10 px-2.5 py-1.5">
        <span className="flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-teal-400">
          <Layers className="size-3 shrink-0" />
          {kindLabel}
        </span>
        {data.imageLabel && (
          <Badge variant="secondary" className="h-4 max-w-[110px] truncate px-1 text-[10px]">
            {data.imageLabel}
          </Badge>
        )}
      </div>

      <div className="p-2.5">
        <div className="mb-2 aspect-video w-full overflow-hidden rounded-lg bg-muted">
          {data.imageUrl ? (
            <img
              src={data.imageUrl}
              alt={data.name}
              loading="lazy"
              decoding="async"
              className="size-full object-contain"
              draggable={false}
            />
          ) : (
            <div className="flex size-full items-center justify-center text-xs text-muted-foreground">
              暂无参考图
            </div>
          )}
        </div>
        <div className="truncate text-xs font-semibold">{data.name}</div>
        {data.summary && (
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {data.summary}
          </div>
        )}
      </div>
    </div>
  );
});
