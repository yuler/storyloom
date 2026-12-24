import { useState } from "react";
import type { UsageTimelineBucket } from "@storyloom/shared";

interface UsageTimelineChartProps {
  buckets: UsageTimelineBucket[];
  granularity: "hour" | "day";
  formatCost: (cost: number) => string;
}

export function UsageTimelineChart({
  buckets,
  granularity,
  formatCost,
}: UsageTimelineChartProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const maxCalls = Math.max(1, ...buckets.map((b) => b.calls));
  const totalCalls = buckets.reduce((sum, b) => sum + b.calls, 0);
  const hovered = buckets.find((b) => b.bucket === hoveredKey) ?? null;

  const showLabelEvery =
    buckets.length <= 10
      ? 1
      : buckets.length <= 24
        ? 3
        : Math.ceil(buckets.length / 8);

  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">调用时间线</h2>
          <p className="text-xs text-muted-foreground">
            {granularity === "hour"
              ? "按小时统计今日调用次数分布（00:00 – 23:00）"
              : "按天统计调用次数分布"}
          </p>
        </div>
        <div className="min-h-5 text-xs text-muted-foreground">
          {hovered ? (
            <span className="inline-flex flex-wrap items-center gap-2 rounded-md bg-muted/70 px-2.5 py-1 text-foreground">
              <span className="font-medium">{hovered.label}</span>
              <span>{hovered.calls} 次</span>
              <span>
                输入 {hovered.inputTokens.toLocaleString()} / 输出{" "}
                {hovered.outputTokens.toLocaleString()}
              </span>
              {hovered.cachedTokens > 0 && (
                <span>缓存 {hovered.cachedTokens.toLocaleString()}</span>
              )}
              <span className="font-medium text-primary">
                {formatCost(hovered.costCny)}
              </span>
            </span>
          ) : totalCalls > 0 ? (
            <span>悬停柱条查看该时段详情</span>
          ) : (
            <span>当前时段暂无调用</span>
          )}
        </div>
      </div>

      <div className="flex h-32 items-end gap-1 pt-2">
        {buckets.map((b, idx) => {
          const heightPct =
            b.calls > 0 ? Math.max(8, Math.round((b.calls / maxCalls) * 100)) : 2;
          const isHovered = hoveredKey === b.bucket;
          const showTick =
            idx === 0 ||
            idx === buckets.length - 1 ||
            idx % showLabelEvery === 0;

          return (
            <div
              key={b.bucket}
              className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end"
              onMouseEnter={() => setHoveredKey(b.bucket)}
              onMouseLeave={() => setHoveredKey(null)}
            >
              <div className="flex h-24 w-full items-end justify-center px-0.5">
                <div
                  className={`w-full max-w-7 rounded-t transition-colors ${
                    b.calls === 0
                      ? "bg-muted/70"
                      : isHovered
                        ? "bg-primary"
                        : "bg-primary/70 group-hover:bg-primary"
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              </div>
              <span className="mt-1.5 h-4 truncate text-[10px] text-muted-foreground">
                {showTick ? b.label : ""}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
