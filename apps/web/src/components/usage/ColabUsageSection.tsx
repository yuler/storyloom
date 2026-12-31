import { useCallback, useEffect } from "react";
import { useSearchParams } from "react-router";
import type {
  ColabOverheadBreakdown,
  ColabShotStatusFilter,
  ColabUsageView,
  UsageRange,
} from "@storyloom/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { ColabTimelineChart } from "./ColabTimelineChart";
import {
  ColabBenchmarkTable,
  ColabPaginationFooter,
  formatCuValue,
  formatSec,
} from "./ColabBenchmarkTable";
import { ColabScopeFilter, resolveStaleScope } from "./ColabScopeFilter";
import { ColabSessionsTable, ColabShotsTable } from "./ColabUsageTables";

const STATUS_OPTIONS: Array<{ value: ColabShotStatusFilter; label: string }> = [
  { value: "all", label: "全部状态" },
  { value: "done", label: "成功" },
  { value: "failed", label: "失败" },
  { value: "skipped", label: "跳过" },
];

const VALID_COLAB_VIEWS = new Set<ColabUsageView>(["shots", "sessions"]);
const VALID_COLAB_STATUSES = new Set<ColabShotStatusFilter>([
  "all",
  "done",
  "failed",
  "skipped",
]);

function parseColabView(raw: string | null): ColabUsageView {
  return raw && VALID_COLAB_VIEWS.has(raw as ColabUsageView)
    ? (raw as ColabUsageView)
    : "shots";
}

function parseColabStatus(raw: string | null): ColabShotStatusFilter {
  return raw && VALID_COLAB_STATUSES.has(raw as ColabShotStatusFilter)
    ? (raw as ColabShotStatusFilter)
    : "all";
}

function parsePositiveInt(raw: string | null, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function ColabUsageSection({
  range,
  refreshToken,
}: {
  range: UsageRange;
  refreshToken: number;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const view = parseColabView(searchParams.get("colabView"));
  const gpu = searchParams.get("gpu") || "all";
  const mode = searchParams.get("mode") || "all";
  const status = parseColabStatus(searchParams.get("status"));
  const account = searchParams.get("account") || "all";
  const scope = {
    project: searchParams.get("project") || "all",
    episode: searchParams.get("episode") || "all",
  };
  const page = parsePositiveInt(searchParams.get("colabPage"), 1);
  const pageSize = parsePositiveInt(searchParams.get("colabPageSize"), 20) === 50 ? 50 : 20;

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

  const query = useQuery({
    queryKey: [
      "usage-colab",
      range,
      view,
      gpu,
      mode,
      status,
      account,
      scope.project,
      scope.episode,
      page,
      pageSize,
      refreshToken,
    ],
    queryFn: () =>
      api.usage.colab({
        range,
        view,
        gpu,
        mode,
        status,
        account,
        project: scope.project,
        episode: scope.episode,
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const summary = data?.summary;
  const options = data?.options;
  const scoped = scope.project !== "all";

  // Drop a project/episode selection that no longer exists in the new range.
  useEffect(() => {
    if (!options || query.isPlaceholderData) return;
    const next = resolveStaleScope(options, scope.project, scope.episode);
    if (next) {
      updateParams({
        project: next.project === "all" ? null : next.project,
        episode: next.episode === "all" ? null : next.episode,
        colabPage: null,
      });
    }
  }, [options, query.isPlaceholderData, scope.project, scope.episode, updateParams]);

  return (
    <section className="flex flex-col gap-4 border-t pt-6">
      {/* Section Header & Local Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight">
            Colab 渲染用量分析
          </h2>
          <p className="text-xs text-muted-foreground">
            统计镜头渲染耗时、GPU × 模式性能对比、Session 真实 CU 账单与冷启动/空转开销
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-card p-0.5">
            {(
              [
                { value: "shots", label: "镜头视角" },
                { value: "sessions", label: "Session 会话" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  updateParams({
                    colabView: opt.value === "shots" ? null : opt.value,
                    colabPage: null,
                  })
                }
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  view === opt.value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <ColabScopeFilter
            options={options}
            project={scope.project}
            episode={scope.episode}
            onChange={(next) =>
              updateParams({
                project: next.project === "all" ? null : next.project,
                episode: next.episode === "all" ? null : next.episode,
                colabPage: null,
              })
            }
          />

          <Select
            value={gpu}
            onValueChange={(value) => {
              if (value) {
                updateParams({
                  gpu: value === "all" ? null : value,
                  colabPage: null,
                });
              }
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label="GPU 筛选"
              className="h-7 bg-card px-2.5 text-xs"
            >
              <SelectValue>{gpu === "all" ? "全部 GPU" : gpu}</SelectValue>
            </SelectTrigger>
            <SelectContent className="w-auto min-w-32">
              <SelectItem value="all" className="text-xs">
                全部 GPU
              </SelectItem>
              {(options?.gpus ?? []).map((g) => (
                <SelectItem key={g} value={g} className="text-xs">
                  {g}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {view === "shots" && (
            <>
              <Select
                value={mode}
                onValueChange={(value) => {
                  if (value) {
                    updateParams({
                      mode: value === "all" ? null : value,
                      colabPage: null,
                    });
                  }
                }}
              >
                <SelectTrigger
                  size="sm"
                  aria-label="模式筛选"
                  className="h-7 bg-card px-2.5 text-xs"
                >
                  <SelectValue>{mode === "all" ? "全部模式" : mode}</SelectValue>
                </SelectTrigger>
                <SelectContent className="w-auto min-w-32">
                  <SelectItem value="all" className="text-xs">
                    全部模式
                  </SelectItem>
                  {(options?.modes ?? []).map((m) => (
                    <SelectItem key={m} value={m} className="text-xs">
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={status}
                onValueChange={(value) => {
                  if (value) {
                    updateParams({
                      status: value === "all" ? null : value,
                      colabPage: null,
                    });
                  }
                }}
              >
                <SelectTrigger
                  size="sm"
                  aria-label="状态筛选"
                  className="h-7 bg-card px-2.5 text-xs"
                >
                  <SelectValue>
                    {STATUS_OPTIONS.find((opt) => opt.value === status)
                      ?.label ?? "全部状态"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="w-auto min-w-28">
                  {STATUS_OPTIONS.map((opt) => (
                    <SelectItem
                      key={opt.value}
                      value={opt.value}
                      className="text-xs"
                    >
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}

          {(options?.accounts.length ?? 0) > 0 && (
            <Select
              value={account}
              onValueChange={(value) => {
                if (value) {
                  updateParams({
                    account: value === "all" ? null : value,
                    colabPage: null,
                  });
                }
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label="Colab 账号筛选"
                className="h-7 max-w-44 bg-card px-2.5 text-xs"
              >
                <SelectValue>
                  <span className="truncate">
                    {account === "all" ? "全部账号" : account}
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="w-auto min-w-36">
                <SelectItem value="all" className="text-xs">
                  全部账号
                </SelectItem>
                {(options?.accounts ?? []).map((acc) => (
                  <SelectItem key={acc} value={acc} className="text-xs">
                    {acc}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiCard
          label="渲染镜头数"
          value={summary ? summary.totalShots.toLocaleString() : "—"}
          sub={
            summary
              ? `成功 ${summary.doneShots} · 失败 ${summary.failedShots}${summary.successRate !== null ? ` (${summary.successRate}%)` : ""}`
              : "加载中..."
          }
        />
        <KpiCard
          label={scoped ? "Session 分摊 CU" : "Session 实耗 CU"}
          value={
            summary ? `${formatCuValue(summary.totalSessionCuUsed)} CU` : "—"
          }
          sub={
            summary
              ? `${scoped ? "涉及" : "共"} ${summary.totalSessions} 次开卡 · 估算镜头 ${formatCuValue(summary.totalEstimatedShotCu)} CU`
              : "加载中..."
          }
          highlight
        />
        <KpiCard
          label="平均渲染耗时"
          value={summary ? formatSec(summary.avgRenderSec) : "—"}
          sub={
            summary
              ? `平均下载 ${formatSec(summary.avgDownloadSec)} · 总计 ${formatSec(summary.avgTotalSec)}`
              : "按成功镜头统计"
          }
        />
        <KpiCard
          label="单镜头均耗 CU"
          value={
            summary && summary.avgEstimatedShotCu !== null
              ? `${formatCuValue(summary.avgEstimatedShotCu)} CU`
              : "—"
          }
          sub="按 GPU 费率 × 渲染时长估算"
        />
        <KpiCard
          label="有效渲染占比"
          value={
            summary?.overhead.renderPct !== null && summary
              ? `${summary.overhead.renderPct}%`
              : "—"
          }
          sub={
            summary
              ? `冷启动 ${summary.overhead.setupPct ?? 0}% · 空转 ${summary.overhead.idlePct ?? 0}%`
              : "Session 时长利用率"
          }
        />
      </div>

      {/* Overhead Breakdown Bar */}
      {summary && summary.overhead.totalWallSec > 0 && (
        <OverheadBar overhead={summary.overhead} />
      )}

      {/* Timeline */}
      {data && (
        <ColabTimelineChart
          buckets={data.timeline}
          granularity={data.granularity}
          view={view}
        />
      )}

      {/* GPU x Mode Benchmark Table */}
      {data && <ColabBenchmarkTable rows={data.benchmarks} />}

      {/* Dual-View Detail Table */}
      <section className="overflow-hidden rounded-xl border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="text-sm font-semibold">
            {view === "shots" ? "镜头渲染明细" : "Session 会话明细"}
          </h3>
          <span className="text-xs text-muted-foreground">
            {data ? `共 ${data.pagination.total.toLocaleString()} 条记录` : ""}
          </span>
        </div>

        {view === "shots" ? (
          <ColabShotsTable
            items={data?.shots ?? []}
            range={range}
            loading={!data}
            error={query.isError}
          />
        ) : (
          <ColabSessionsTable
            items={data?.sessions ?? []}
            range={range}
            scoped={scoped}
            loading={!data}
            error={query.isError}
          />
        )}

        {data && (
          <ColabPaginationFooter
            pagination={data.pagination}
            pageSize={pageSize}
            onPageChange={(next) =>
              updateParams({ colabPage: next <= 1 ? null : String(next) })
            }
            onPageSizeChange={(next) =>
              updateParams({
                colabPageSize: next === 20 ? null : String(next),
                colabPage: null,
              })
            }
          />
        )}
      </section>
    </section>
  );
}

function KpiCard({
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

function OverheadBar({ overhead }: { overhead: ColabOverheadBreakdown }) {
  const total = overhead.totalWallSec || 1;
  const renderW = (overhead.renderSec / total) * 100;
  const setupW = (overhead.setupSec / total) * 100;
  const idleW = (overhead.idleSec / total) * 100;
  const otherW = Math.max(0, 100 - renderW - setupW - idleW);

  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-foreground">
          Session 时长与 CU 开销拆解
        </span>
        <span className="text-muted-foreground">
          估算有效渲染 {formatCuValue(overhead.estimatedRenderCu)} CU · 冷启动/空转等开销{" "}
          {formatCuValue(overhead.estimatedOverheadCu)} CU
        </span>
      </div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
        {renderW > 0 && (
          <div
            className="h-full bg-emerald-500"
            style={{ width: `${renderW}%` }}
            title={`有效渲染 ${formatSec(overhead.renderSec)}`}
          />
        )}
        {setupW > 0 && (
          <div
            className="h-full bg-amber-500"
            style={{ width: `${setupW}%` }}
            title={`冷启动 Setup ${formatSec(overhead.setupSec)}`}
          />
        )}
        {idleW > 0 && (
          <div
            className="h-full bg-rose-500"
            style={{ width: `${idleW}%` }}
            title={`空转等待 ${formatSec(overhead.idleSec)}`}
          />
        )}
        {otherW > 0 && (
          <div
            className="h-full bg-muted-foreground/30"
            style={{ width: `${otherW}%` }}
            title={`其他/传输 ${formatSec(overhead.otherSec)}`}
          />
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-emerald-500" />
          有效渲染 {formatSec(overhead.renderSec)} ({overhead.renderPct ?? 0}%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-amber-500" />
          冷启动 Setup {formatSec(overhead.setupSec)} ({overhead.setupPct ?? 0}%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-rose-500" />
          空转等待 {formatSec(overhead.idleSec)} ({overhead.idlePct ?? 0}%)
        </span>
        {overhead.otherSec > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-muted-foreground/30" />
            其他/传输 {formatSec(overhead.otherSec)}
          </span>
        )}
      </div>
    </section>
  );
}
