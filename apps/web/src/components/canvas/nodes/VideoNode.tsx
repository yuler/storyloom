import { Handle, Position, useStore, type NodeProps } from "@xyflow/react";
import { Film, Loader2, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { generationStatusLabel, labelGenerations } from "@/lib/generations";
import type { VideoFlowNode } from "@/types/canvas";
import { useCanvasContext } from "../CanvasContext";

export function VideoNode({ id, data, selected }: NodeProps<VideoFlowNode>) {
  const { updateNodeData, generationsByShotId, queue } = useCanvasContext();
  // The shot feeding this video node (shot -> video edge).
  const shotId = useStore((s) => {
    const edge = s.edges.find((e) => e.target === id);
    const source = edge ? s.nodeLookup.get(edge.source) : undefined;
    return source?.type === "shot" ? (source.data.shotId as string) : undefined;
  });

  const versions = labelGenerations(shotId ? generationsByShotId.get(shotId) : []);
  const active =
    versions.find((v) => v.id === data.activeVersionId) ?? versions.at(-1);
  const inProgress = active?.status === "queued" || active?.status === "running";

  return (
    <div
      className={`w-64 overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow ${
        selected ? "border-primary ring-2 ring-primary/25" : "border-border"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!size-3 !border-2 !border-card !bg-emerald-500"
      />

      <div className="flex items-center justify-between border-b bg-emerald-500/10 px-2.5 py-1.5">
        <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          <Film className="size-3" />
          {data.label || "视频输出"}
        </span>
        {active && (
          <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
            {active.label} · {generationStatusLabel(active, queue).slice(0, 12)}
          </Badge>
        )}
      </div>

      <div className="space-y-2 p-2.5">
        <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-zinc-950">
          {active?.assetUrl ? (
            <video
              key={active.id}
              src={active.assetUrl}
              controls
              className="nodrag size-full object-contain"
            />
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-1 px-2 text-center text-zinc-400">
              <div className="flex size-8 items-center justify-center rounded-full bg-white/10">
                {inProgress ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Play className="size-3.5 fill-current" />
                )}
              </div>
              <span className="line-clamp-3 text-[11px]">
                {active
                  ? generationStatusLabel(active, queue)
                  : shotId
                    ? "点分镜上的「生成」入队"
                    : "连接分镜节点后可生成"}
              </span>
            </div>
          )}
        </div>

        {versions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {versions.map((ver) => (
              <button
                key={ver.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  updateNodeData(id, { activeVersionId: ver.id });
                }}
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                  ver.id === active?.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {ver.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
