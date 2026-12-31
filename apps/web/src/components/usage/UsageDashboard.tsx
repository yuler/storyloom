import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
  TEXT_MODEL_ACTION_LABELS,
  type TextModelCallItem,
  type UsageProviderFilter,
  type UsageRange,
} from "@storyloom/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ColabUsageSection } from "@/components/usage/ColabUsageSection";
import { UsageTimelineChart } from "@/components/usage/UsageTimelineChart";
import { api } from "@/lib/api";

const RANGE_OPTIONS: Array<{ value: UsageRange; label: string }> = [
  { value: "today", label: "今天" },
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
  { value: "all", label: "全部" },
];

const PROVIDER_OPTIONS: Array<{ value: UsageProviderFilter; label: string }> = [
  { value: "all", label: "全部厂商" },
  { value: "deepseek", label: "DeepSeek" },
  { value: "google", label: "Google" },
];

const PAGE_SIZE_OPTIONS = [20, 50] as const;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatCallTime(iso: string, range: UsageRange): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const hms = `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  if (range === "today") return hms;
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${hms}`;
}

function formatCostCny(cost: number | null): string {
  if (cost === null) return "—";
  if (cost === 0) return "¥0.00";
  if (cost < 0.01) return `¥${cost.toFixed(4)}`;
  if (cost < 1) return `¥${cost.toFixed(3)}`;
  return `¥${cost.toFixed(2)}`;
}

function buildPageNumbers(current: number, total: number): Array<number | "..."> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "..."> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("...");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("...");
  pages.push(total);
  return pages;
}

const VALID_RANGES = new Set<UsageRange>(["today", "7d", "30d", "all"]);
const VALID_PROVIDERS = new Set<UsageProviderFilter>([
  "all",
  "deepseek",
  "google",
]);

function parseUsageRange(raw: string | null): UsageRange {
  return raw && VALID_RANGES.has(raw as UsageRange) ? (raw as UsageRange) : "7d";
}

function parseUsageProvider(raw: string | null): UsageProviderFilter {
  return raw && VALID_PROVIDERS.has(raw as UsageProviderFilter)
    ? (raw as UsageProviderFilter)
    : "all";
}

function parsePositiveInt(raw: string | null, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parsePageSize(raw: string | null): number {
  const parsed = parsePositiveInt(raw, 20);
  return parsed === 50 ? 50 : 20;
}

export function UsageDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const range = parseUsageRange(searchParams.get("range"));
  const provider = parseUsageProvider(searchParams.get("provider"));
  const page = parsePositiveInt(searchParams.get("page"), 1);
  const pageSize = parsePageSize(searchParams.get("pageSize"));
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null) next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const usageQuery = useQuery({
    queryKey: ["usage", range, provider, page, pageSize],
    queryFn: () => api.usage.list({ range, provider, page, pageSize }),
    placeholderData: keepPreviousData,
  });

  const data = usageQuery.data;
  const summary = data?.summary;
  const pagination = data?.pagination;

  const cacheHitRate = useMemo(() => {
    if (!summary || summary.inputTokens <= 0) return null;
    return `${((summary.cachedTokens / summary.inputTokens) * 100).toFixed(1)}%`;
  }, [summary]);

  const pageNumbers = useMemo(
    () =>
      pagination
        ? buildPageNumbers(pagination.page, pagination.totalPages)
        : [1],
    [pagination]
  );

  const handleRangeChange = (next: UsageRange) => {
    updateParams({
      range: next === "7d" ? null : next,
      page: null,
      colabPage: null,
    });
  };

  const handleProviderChange = (next: UsageProviderFilter) => {
    updateParams({
      provider: next === "all" ? null : next,
      page: null,
    });
  };

  const handlePageSizeChange = (next: number) => {
    updateParams({
      pageSize: next === 20 ? null : String(next),
      page: null,
    });
  };

  const setPage = (next: number) => {
    updateParams({
      page: next <= 1 ? null : String(next),
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-muted/20">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-5 py-5">
        {/* Shared Page Header & Time Range */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <SidebarExpandButton />
            <div>
              <h1 className="text-lg font-semibold tracking-tight">用量统计</h1>
              <p className="text-xs text-muted-foreground">
                统一查看文本模型 Token/费用（¥）与 Colab GPU 渲染耗时/CU 消耗
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border bg-card p-0.5">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleRangeChange(opt.value)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    range === opt.value
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void usageQuery.refetch();
                setRefreshToken((n) => n + 1);
              }}
              disabled={usageQuery.isFetching}
              className="gap-1.5 text-xs"
            >
              <RefreshCw
                className={`size-3.5 ${usageQuery.isFetching ? "animate-spin" : ""}`}
              />
              刷新
            </Button>
          </div>
        </header>

        {/* Text Model Section Header & Provider Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              文本模型用量
            </h2>
            <p className="text-xs text-muted-foreground">
              DeepSeek / Google 文本模型调用次数、时间线、Token 与预估费用（¥）
            </p>
          </div>
          <div className="inline-flex rounded-lg border bg-card p-0.5">
            {PROVIDER_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleProviderChange(opt.value)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  provider === opt.value
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Summary KPI Cards */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <SummaryCard
            label="调用次数"
            value={summary ? summary.totalCalls.toLocaleString() : "—"}
            sub={
              summary
                ? `成功 ${summary.successCalls} · 失败 ${summary.errorCalls}`
                : "加载中..."
            }
          />
          <SummaryCard
            label="输入 Token"
            value={summary ? summary.inputTokens.toLocaleString() : "—"}
            sub="总 Prompt Token"
          />
          <SummaryCard
            label="输出 Token"
            value={summary ? summary.outputTokens.toLocaleString() : "—"}
            sub="含思考 Token"
          />
          <SummaryCard
            label="缓存命中"
            value={summary ? summary.cachedTokens.toLocaleString() : "—"}
            sub={cacheHitRate ? `缓存命中率 ${cacheHitRate}` : "暂无输入记录"}
          />
          <SummaryCard
            label="预估总费用"
            value={summary ? formatCostCny(summary.totalCostCny) : "—"}
            sub={
              summary && summary.unpricedCalls > 0
                ? `另有 ${summary.unpricedCalls} 次未计价`
                : "按内置单价折算 ¥"
            }
            highlight
          />
        </section>

        {/* Timeline Bar Chart */}
        {data && (
          <UsageTimelineChart
            buckets={data.timeline}
            granularity={data.granularity}
            formatCost={(c) => formatCostCny(c)}
          />
        )}

        {/* Paginated Call Log Table */}
        <section className="overflow-hidden rounded-xl border bg-card">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">调用明细</h2>
            <span className="text-xs text-muted-foreground">
              {pagination ? `共 ${pagination.total.toLocaleString()} 条记录` : ""}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b bg-muted/40 text-muted-foreground">
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                    调用时间
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                    厂商 / 模型
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                    调用来源
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                    状态
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                    输入 Token
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                    输出 Token
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                    缓存
                  </th>
                  <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                    预估价格
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {usageQuery.isError ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-10 text-center text-destructive"
                    >
                      加载用量记录失败，请点击右上角刷新重试
                    </td>
                  </tr>
                ) : !data ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-10 text-center text-muted-foreground"
                    >
                      加载中...
                    </td>
                  </tr>
                ) : data.items.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-10 text-center text-muted-foreground"
                    >
                      当前筛选条件下暂无文本模型调用记录
                    </td>
                  </tr>
                ) : (
                  data.items.map((item) => (
                    <UsageRow
                      key={item.id}
                      item={item}
                      range={range}
                      expanded={expandedErrorId === item.id}
                      onToggleError={() =>
                        setExpandedErrorId((prev) =>
                          prev === item.id ? null : item.id
                        )
                      }
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {pagination && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <span>共 {pagination.total.toLocaleString()} 条</span>
                <span>·</span>
                <span>每页</span>
                <div className="inline-flex rounded-md border bg-background p-0.5">
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => handlePageSizeChange(size)}
                      className={`rounded px-2 py-0.5 text-xs transition-colors ${
                        pageSize === size
                          ? "bg-accent font-medium text-accent-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
                <span>条</span>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage(Math.max(1, page - 1))}
                >
                  <ChevronLeft className="size-3.5" />
                  上一页
                </Button>

                {pageNumbers.map((entry, idx) =>
                  entry === "..." ? (
                    <span
                      key={`ellipsis-${idx}`}
                      className="px-1.5 text-muted-foreground"
                    >
                      …
                    </span>
                  ) : (
                    <Button
                      key={entry}
                      variant={entry === pagination.page ? "default" : "ghost"}
                      size="sm"
                      className="h-7 min-w-7 px-2 text-xs"
                      onClick={() => setPage(entry)}
                    >
                      {entry}
                    </Button>
                  )
                )}

                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() =>
                    setPage(Math.min(pagination.totalPages, page + 1))
                  }
                >
                  下一页
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          )}
        </section>

        {/* Colab Render Usage Section */}
        <ColabUsageSection range={range} refreshToken={refreshToken} />
      </div>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  sub,
  highlight = false,
}: {
  label: string;
  value: string;
  sub: string;
  highlight?: boolean;
}) {
  return (
    <div className="rounded-xl border bg-card p-3.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={`mt-1.5 text-xl font-semibold tabular-nums tracking-tight ${
          highlight ? "text-primary" : ""
        }`}
      >
        {value}
      </div>
      <div className="mt-1 text-[11px] text-muted-foreground">{sub}</div>
    </div>
  );
}

function UsageRow({
  item,
  range,
  expanded,
  onToggleError,
}: {
  item: TextModelCallItem;
  range: UsageRange;
  expanded: boolean;
  onToggleError: () => void;
}) {
  const isError = item.status === "error";
  return (
    <>
      <tr className="hover:bg-muted/30">
        <td
          className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted-foreground"
          title={new Date(item.createdAt).toLocaleString()}
        >
          {formatCallTime(item.createdAt, range)}
        </td>
        <td className="whitespace-nowrap px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <Badge
              variant={item.provider === "google" ? "secondary" : "outline"}
              className="px-1.5 py-0 text-[10px]"
            >
              {item.provider === "google" ? "Google" : "DeepSeek"}
            </Badge>
            <span className="font-mono text-[11px]">{item.model}</span>
          </div>
        </td>
        <td className="whitespace-nowrap px-4 py-2.5 text-foreground">
          {TEXT_MODEL_ACTION_LABELS[item.action] ?? item.action}
        </td>
        <td className="whitespace-nowrap px-4 py-2.5">
          {isError ? (
            <button
              type="button"
              onClick={onToggleError}
              title={item.error ?? "调用失败"}
              className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/20"
            >
              <AlertCircle className="size-3" />
              失败
            </button>
          ) : (
            <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              成功
            </span>
          )}
        </td>
        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
          {item.inputTokens.toLocaleString()}
        </td>
        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
          {item.outputTokens.toLocaleString()}
        </td>
        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
          {item.cachedTokens.toLocaleString()}
        </td>
        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium tabular-nums">
          {formatCostCny(item.estimatedCostCny)}
        </td>
      </tr>
      {isError && expanded && item.error && (
        <tr className="bg-destructive/5">
          <td
            colSpan={8}
            className="px-4 py-2 font-mono text-[11px] text-destructive"
          >
            {item.error}
          </td>
        </tr>
      )}
    </>
  );
}
