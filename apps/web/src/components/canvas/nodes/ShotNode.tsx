import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Clapperboard, Lock, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ShotFlowNode } from "@/types/canvas";
import {
  useCanvasActions,
  useCanvasShot,
  useCanvasVideoDefaults,
  useIsNodeSelected,
} from "../CanvasContext";

const MODE_STYLE: Record<string, string> = {
  t2v: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  i2v: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  ref2va: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
};

export const ShotNode = memo(function ShotNode({
  id,
  data,
  selected: flowSelected,
}: NodeProps<ShotFlowNode>) {
  const shot = useCanvasShot(data.shotId);
  const videoDefaults = useCanvasVideoDefaults();
  const isNodeSelected = useIsNodeSelected(id);
  const { enqueueShots } = useCanvasActions();
  const selected = flowSelected || isNodeSelected;
  // Planned duration = frames / fps (shot length falls back to episode default).
  const frames = shot ? (shot.length ?? videoDefaults.length) : 0;
  const durationLabel =
    frames > 0 && videoDefaults.fps > 0
      ? `${String(Math.round(frames / videoDefaults.fps)).padStart(2, "0")}s`
      : undefined;

  return (
    <div
      className={`w-64 overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow ${
        selected ? "border-primary ring-2 ring-primary/40" : "border-border"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!size-3 !border-2 !border-card !bg-violet-500"
      />

      <div className="flex items-center justify-between gap-2 border-b bg-violet-500/10 px-2.5 py-1.5">
        <span className="flex min-w-0 items-center gap-1 text-[11px] font-medium text-violet-700 dark:text-violet-300">
          <Clapperboard className="size-3 shrink-0" />
          <span className="truncate">{shot?.name ?? "分镜"}</span>
        </span>
        {shot && (
          <Badge
            variant="secondary"
            className={`h-4 gap-0.5 px-1.5 font-mono text-[10px] ${MODE_STYLE[shot.mode] ?? ""}`}
          >
            {shot.modeManual && <Lock className="size-2.5" />}
            {shot.mode}
          </Badge>
        )}
      </div>

      <div className="space-y-2 p-2.5">
        <p className="line-clamp-3 min-h-[3rem] text-xs leading-relaxed text-foreground/90">
          {shot?.prompt ? (
            shot.prompt
          ) : (
            <span className="italic text-muted-foreground">
              点击在右侧面板编写分镜 prompt...
            </span>
          )}
        </p>

        <div className="flex items-center justify-between border-t pt-1.5 font-mono text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            {durationLabel && (
              <span className="rounded bg-muted px-1 py-px text-foreground/80 tabular-nums">
                {durationLabel}
              </span>
            )}
            <span>seed: {shot?.seed ?? "-"}</span>
          </span>
          <span>{shot?.length ? `${shot.length}f` : "默认帧数"}</span>
          <Button
            variant="secondary"
            size="sm"
            className="nodrag h-5 gap-1 px-1.5 text-[10px]"
            disabled={!shot}
            onClick={(e) => {
              e.stopPropagation();
              enqueueShots([data.shotId]);
            }}
          >
            <Play className="size-2.5 fill-current" />
            生成
          </Button>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!size-3 !border-2 !border-card !bg-violet-500"
      />
    </div>
  );
});
