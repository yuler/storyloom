import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Film, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { VideoFlowNode } from "@/types/canvas";
import { useCanvasContext } from "../CanvasContext";

export function VideoNode({ id, data, selected }: NodeProps<VideoFlowNode>) {
  const { updateNodeData } = useCanvasContext();
  const versions = data.versions ?? [];
  const active =
    versions.find((v) => v.id === data.activeVersionId) ?? versions[0];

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
            {active.label} · {active.status}
          </Badge>
        )}
      </div>

      <div className="space-y-2 p-2.5">
        <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-zinc-950">
          {active?.url ? (
            <video
              src={active.url}
              controls
              className="size-full object-contain"
            />
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-1 text-zinc-400">
              <div className="flex size-8 items-center justify-center rounded-full bg-white/10">
                <Play className="size-3.5 fill-current" />
              </div>
              <span className="text-[11px]">
                {active ? `${active.label} 占位预览（M1 假数据）` : "等待生成"}
              </span>
            </div>
          )}
        </div>

        {versions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {versions.map((ver) => {
              const isActive = ver.id === active?.id;
              return (
                <button
                  key={ver.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateNodeData(id, { activeVersionId: ver.id });
                  }}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {ver.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
