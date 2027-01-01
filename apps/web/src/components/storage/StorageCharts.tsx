import { formatBytes, formatPercent, SEGMENT_COLORS } from "./storageFormat";

export interface DonutSlice {
  id: string;
  label: string;
  bytes: number;
  count: number;
  color: string;
  onClick?: () => void;
}

export function StorageDonutChart({
  title,
  subtitle,
  slices,
  totalBytes,
  headerBadge,
  centerValue,
  centerLabel = "总占用",
}: {
  title: string;
  subtitle?: string;
  slices: DonutSlice[];
  totalBytes: number;
  headerBadge?: string;
  centerValue?: string;
  centerLabel?: string;
}) {
  const nonEmpty = slices.filter((s) => s.bytes > 0);
  const radius = 52;
  const strokeWidth = 18;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;
  const arcs = nonEmpty.map((slice) => {
    const ratio = totalBytes > 0 ? slice.bytes / totalBytes : 0;
    const dash = ratio * circumference;
    const offset = -cumulative * circumference;
    cumulative += ratio;
    return { ...slice, dash, offset };
  });

  return (
    <section className="flex h-full flex-col rounded-xl border bg-card p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {subtitle && (
            <p className="text-[11px] text-muted-foreground">{subtitle}</p>
          )}
        </div>
        {headerBadge && (
          <span className="shrink-0 rounded-full border bg-muted/40 px-2 py-0.5 text-[11px] font-medium tabular-nums text-foreground">
            {headerBadge}
          </span>
        )}
      </div>

      {totalBytes <= 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-muted-foreground">
          当前筛选条件下暂无存储占用
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center gap-4 sm:flex-row">
          <div className="relative flex shrink-0 items-center justify-center">
            <svg width="136" height="136" viewBox="0 0 136 136">
              <circle
                cx="68"
                cy="68"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth={strokeWidth}
                className="text-muted/40"
              />
              <g transform="rotate(-90 68 68)">
                {arcs.map((arc) => (
                  <circle
                    key={arc.id}
                    cx="68"
                    cy="68"
                    r={radius}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth={strokeWidth}
                    strokeDasharray={`${arc.dash} ${circumference}`}
                    strokeDashoffset={arc.offset}
                    className={
                      arc.onClick
                        ? "cursor-pointer transition-opacity hover:opacity-80"
                        : ""
                    }
                    onClick={arc.onClick}
                  />
                ))}
              </g>
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-xs font-semibold tabular-nums">
                {centerValue ?? formatBytes(totalBytes)}
              </span>
              <span className="text-[10px] text-muted-foreground">
                {centerLabel}
              </span>
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {slices.map((slice) => (
              <button
                key={slice.id}
                type="button"
                disabled={!slice.onClick}
                onClick={slice.onClick}
                className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs ${
                  slice.onClick
                    ? "hover:bg-muted/60"
                    : "cursor-default"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="truncate font-medium">{slice.label}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {formatBytes(slice.bytes)} · {formatPercent(slice.bytes, totalBytes)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export interface StackedBarItem {
  id: string;
  label: string;
  sublabel?: string;
  totalBytes: number;
  reclaimableBytes: number;
  currentVideoBytes: number;
  historicalVideoBytes: number;
  discardedVideoBytes: number;
  imageAndExportBytes: number;
  onClick?: () => void;
}

export function StorageStackedBarChart({
  title,
  subtitle,
  items,
  showLegend = true,
  emptyText = "当前筛选条件下暂无数据",
}: {
  title: string;
  subtitle?: string;
  items: StackedBarItem[];
  showLegend?: boolean;
  emptyText?: string;
}) {
  const maxBytes = items.reduce((m, item) => Math.max(m, item.totalBytes), 0);
  const topItems = items.slice(0, 12);

  return (
    <section className="flex max-h-[min(65vh,620px)] flex-col rounded-xl border bg-card p-4">
      <div className="mb-3 flex shrink-0 flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {subtitle && (
            <p className="text-[11px] text-muted-foreground">{subtitle}</p>
          )}
        </div>
        {showLegend && (
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-muted-foreground">
            {(
              ["current", "historical", "discarded", "imageAndExport"] as const
            ).map((key) => (
              <span key={key} className="flex items-center gap-1.5">
                <span
                  className={`size-2 rounded-full ${SEGMENT_COLORS[key].dot}`}
                />
                {SEGMENT_COLORS[key].label}
              </span>
            ))}
          </div>
        )}
      </div>

      {topItems.length === 0 || maxBytes <= 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-muted-foreground">
          {emptyText}
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
          {topItems.map((item) => {
            const totalPct =
              maxBytes > 0 ? Math.max((item.totalBytes / maxBytes) * 100, 1.5) : 0;
            const segPct = (part: number) =>
              item.totalBytes > 0 ? (part / item.totalBytes) * 100 : 0;

            return (
              <button
                key={item.id}
                type="button"
                disabled={!item.onClick}
                onClick={item.onClick}
                className={`group block w-full rounded-lg p-1.5 text-left transition-colors ${
                  item.onClick
                    ? "cursor-pointer hover:bg-muted/50"
                    : "cursor-default"
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium group-hover:text-primary">
                      {item.label}
                    </span>
                    {item.sublabel && (
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {item.sublabel}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 tabular-nums">
                    {item.reclaimableBytes > 0 && (
                      <span className="text-[10px] text-amber-600 dark:text-amber-400">
                        可释 {formatBytes(item.reclaimableBytes)}
                      </span>
                    )}
                    <span className="font-semibold">
                      {formatBytes(item.totalBytes)}
                    </span>
                  </div>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted/60">
                  <div
                    className="flex h-full overflow-hidden rounded-full"
                    style={{ width: `${totalPct}%` }}
                  >
                    {item.currentVideoBytes > 0 && (
                      <div
                        className={SEGMENT_COLORS.current.bar}
                        style={{ width: `${segPct(item.currentVideoBytes)}%` }}
                        title={`当前视频: ${formatBytes(item.currentVideoBytes)}`}
                      />
                    )}
                    {item.historicalVideoBytes > 0 && (
                      <div
                        className={SEGMENT_COLORS.historical.bar}
                        style={{
                          width: `${segPct(item.historicalVideoBytes)}%`,
                        }}
                        title={`历史版本: ${formatBytes(item.historicalVideoBytes)}`}
                      />
                    )}
                    {item.discardedVideoBytes > 0 && (
                      <div
                        className={SEGMENT_COLORS.discarded.bar}
                        style={{
                          width: `${segPct(item.discardedVideoBytes)}%`,
                        }}
                        title={`已废弃: ${formatBytes(item.discardedVideoBytes)}`}
                      />
                    )}
                    {item.imageAndExportBytes > 0 && (
                      <div
                        className={SEGMENT_COLORS.imageAndExport.bar}
                        style={{
                          width: `${segPct(item.imageAndExportBytes)}%`,
                        }}
                        title={`图片与成片: ${formatBytes(item.imageAndExportBytes)}`}
                      />
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
