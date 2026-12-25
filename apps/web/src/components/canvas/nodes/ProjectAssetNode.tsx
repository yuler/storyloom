import { memo, useState } from "react";
import {
  describeAspectRatio,
  PROJECT_ASSET_KIND_LABELS,
  type ProjectAssetKind,
} from "@storyloom/shared";
import type { Node, NodeProps } from "@xyflow/react";
import { Layers } from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Badge } from "@/components/ui/badge";
import {
  getCachedMediaDimensions,
  setCachedMediaDimensions,
  type MediaDimensions,
} from "@/lib/mediaDimensions";
import { useCanvasVideoDefaults, useIsNodeSelected } from "../CanvasContext";

export const VIRTUAL_ASSET_PREFIX = "v_asset_";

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
  id,
  data,
  selected: flowSelected,
}: NodeProps<ProjectAssetFlowNode>) {
  const kindLabel = PROJECT_ASSET_KIND_LABELS[data.kind] ?? "素材";
  const videoDefaults = useCanvasVideoDefaults();
  const isNodeSelected = useIsNodeSelected(id);
  const selected = flowSelected || isNodeSelected;
  const targetAspect = describeAspectRatio(
    videoDefaults.width,
    videoDefaults.height
  );
  const [mediaDims, setMediaDims] = useState<
    { url: string; dims: MediaDimensions } | undefined
  >(() => {
    const cached = getCachedMediaDimensions(data.imageUrl);
    return data.imageUrl && cached ? { url: data.imageUrl, dims: cached } : undefined;
  });
  const actualDims =
    data.imageUrl && mediaDims?.url === data.imageUrl
      ? mediaDims.dims
      : getCachedMediaDimensions(data.imageUrl);
  const displayAspect = actualDims
    ? describeAspectRatio(actualDims.width, actualDims.height)
    : null;
  const nodeWidthClass =
    displayAspect?.orientation === "portrait"
      ? "w-40"
      : displayAspect?.orientation === "square"
        ? "w-44"
        : "w-52";

  return (
    <div
      className={`${nodeWidthClass} cursor-pointer overflow-hidden rounded-xl border bg-card/95 shadow-sm transition-shadow ${
        selected
          ? "border-primary ring-2 ring-primary/40"
          : "border-dashed border-teal-500/40"
      }`}
    >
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
        <div
          className={`mb-2 w-full overflow-hidden rounded-lg bg-muted ${
            data.imageUrl ? "" : "aspect-video"
          }`}
        >
          {data.imageUrl ? (
            <img
              src={data.imageUrl}
              alt={data.name}
              loading="lazy"
              decoding="async"
              onLoad={(e) => {
                const dims = setCachedMediaDimensions(
                  data.imageUrl,
                  e.currentTarget.naturalWidth,
                  e.currentTarget.naturalHeight
                );
                if (dims && data.imageUrl) {
                  setMediaDims({ url: data.imageUrl, dims });
                }
              }}
              className="block h-auto max-h-64 w-full object-contain"
              draggable={false}
            />
          ) : (
            <div className="flex size-full items-center justify-center text-xs text-muted-foreground">
              暂无参考图
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-1.5">
          <div className="min-w-0 truncate text-xs font-semibold">{data.name}</div>
          <AspectRatioBadge
            actual={actualDims}
            target={{ width: targetAspect.width, height: targetAspect.height }}
          />
        </div>
        {data.summary && (
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {data.summary}
          </div>
        )}
      </div>
    </div>
  );
});
