import type { ColabBenchmarkRow, UsagePagination } from "@storyloom/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const PAGE_SIZE_OPTIONS = [20, 50] as const;

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatSec(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return "—";
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m${pad2(s)}s`;
}

export function formatCuValue(cu: number | null | undefined): string {
  if (cu === null || cu === undefined) return "—";
  if (cu === 0) return "0";
  if (cu < 0.01) return cu.toFixed(4);
  if (cu < 1) return cu.toFixed(3);
  return cu.toFixed(2);
}

function buildPageNumbers(current: number, total: number): Array<number | "..."> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: Array<number | "..."> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("...");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("...");
  pages.push(total);
  return pages;
}

export function ColabBenchmarkTable({
  rows,
}: {
  rows: ColabBenchmarkRow[];
}) {
  if (rows.length === 0) return null;
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold">GPU × 模式性能对比</h3>
          <p className="text-xs text-muted-foreground">
            按成功镜头统计平均耗时与单镜头估算 CU，辅助选择性价比最高的卡型与参数
          </p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b bg-muted/40 text-muted-foreground">
              <th className="whitespace-nowrap px-4 py-2.5 font-medium">GPU</th>
              <th className="whitespace-nowrap px-4 py-2.5 font-medium">模式</th>
              <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                样本数
              </th>
              <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                成功率
              </th>
              <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                平均渲染
              </th>
              <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                平均下载
              </th>
              <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                平均总耗时
              </th>
              <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                均耗估算 CU
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row) => (
              <tr
                key={`${row.gpu}-${row.mode}`}
                className="hover:bg-muted/30"
              >
                <td className="whitespace-nowrap px-4 py-2.5 font-medium">
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {row.gpu}
                  </Badge>
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 font-mono">
                  {row.mode}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                  {row.totalShots}{" "}
                  <span className="text-muted-foreground">
                    ({row.doneShots}/{row.failedShots})
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                  {row.successRate !== null ? `${row.successRate}%` : "—"}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                  {formatSec(row.avgRenderSec)}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                  {formatSec(row.avgDownloadSec)}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                  {formatSec(row.avgTotalSec)}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium tabular-nums text-primary">
                  {formatCuValue(row.avgEstimatedCu)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ColabPaginationFooter({
  pagination,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  pagination: UsagePagination;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const pageNumbers = buildPageNumbers(pagination.page, pagination.totalPages);
  return (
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
              onClick={() => onPageSizeChange(size)}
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
          onClick={() => onPageChange(Math.max(1, pagination.page - 1))}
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
              onClick={() => onPageChange(entry)}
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
            onPageChange(Math.min(pagination.totalPages, pagination.page + 1))
          }
        >
          下一页
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
