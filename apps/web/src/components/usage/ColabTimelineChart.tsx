import { useState } from "react";
import type {
  ColabUsageTimelineBucket,
  ColabUsageView,
} from "@storyloom/shared";

interface ColabTimelineChartProps {
  buckets: ColabUsageTimelineBucket[];
  granularity: "hour" | "day";
  view: ColabUsageView;
}

function formatDurationShort(sec: number): string {
  if (sec < 60) return `${sec.toFixed(0)}s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function formatCu(cu: number): string {
  if (cu === 0) return "0 CU";
  if (cu < 0.01) return `${cu.toFixed(4)} CU`;
  if (cu < 1) return `${cu.toFixed(3)} CU`;
  return `${cu.toFixed(2)} CU`;
}

export function ColabTimelineChart({
  buckets,
  granularity,
  view,
}: ColabTimelineChartProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const metricOf = (b: ColabUsageTimelineBucket) =>
    view === "shots" ? b.shots : b.sessions;
  const maxVal = Math.max(1, ...buckets.map(metricOf));
  const totalVal = buckets.reduce((sum, b) => sum + metricOf(b), 0);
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
          <h3 className="text-sm font-semibold">
            {view === "shots" ? "镜头生成时间线" : "Session 开卡时间线"}
          </h3>
          <p className="text-xs text-muted-foreground">
            {granularity === "hour"
              ? view === "shots"
                ? "按小时统计今日镜头渲染次数（00:00 – 23:00）"
                : "按小时统计今日 Session 开卡次数（00:00 – 23:00）"
              : view === "shots"
                ? "按天统计镜头渲染次数与估算 CU 分布"
                : "按天统计 Session 开卡次数与真实 CU 消耗"}
          </p>
        </div>
        <div className="min-h-5 text-xs text-muted-foreground">
          {hovered ? (
            <span className="inline-flex flex-wrap items-center gap-2 rounded-md bg-muted/70 px-2.5 py-1 text-foreground">
              <span className="font-medium">{hovered.label}</span>
              {view === "shots" ? (
                <>
                  <span>
                    {hovered.shots} 镜头（成功 {hovered.doneShots} / 失败{" "}
                    {hovered.failedShots}）
                  </span>
                  {hovered.totalRenderSec > 0 && (
                    <span>
                      累计渲染 {formatDurationShort(hovered.totalRenderSec)}
                    </span>
                  )}
                  <span className="font-medium text-primary">
                    估算 {formatCu(hovered.estimatedShotCu)}
                  </span>
                </>
              ) : (
                <>
                  <span>{hovered.sessions} 次 Session</span>
                  <span className="font-medium text-primary">
                    实耗 {formatCu(hovered.sessionCuUsed)}
                  </span>
                </>
              )}
            </span>
          ) : totalVal > 0 ? (
            <span>悬停柱条查看该时段详情</span>
          ) : (
            <span>当前时段暂无记录</span>
          )}
        </div>
      </div>

      <div className="flex h-32 items-end gap-1 pt-2">
        {buckets.map((b, idx) => {
          const val = metricOf(b);
          const heightPct =
            val > 0 ? Math.max(8, Math.round((val / maxVal) * 100)) : 2;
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
                    val === 0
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
