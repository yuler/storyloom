import { Fragment, useState } from "react";
import {
  COLAB_FAILURE_STAGE_LABELS,
  COLAB_STOP_REASON_LABELS,
  type ColabSessionRunItem,
  type ColabShotRunItem,
  type UsageRange,
} from "@storyloom/shared";
import { AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatCuValue, formatSec, pad2 } from "./ColabBenchmarkTable";

function formatTime(iso: string, range: UsageRange): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const hms = `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  if (range === "today") return hms;
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${hms}`;
}

export function ColabShotsTable({
  items,
  range,
  loading,
  error,
}: {
  items: ColabShotRunItem[];
  range: UsageRange;
  loading: boolean;
  error: boolean;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b bg-muted/40 text-muted-foreground">
            <th className="whitespace-nowrap px-4 py-2.5 font-medium">
              生成时间
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 font-medium">
              镜头 / 所属
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 font-medium">
              GPU / 模式
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 font-medium">
              参数规格
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 font-medium">状态</th>
            <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
              渲染耗时
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
              下载 / 总耗时
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
              估算 CU
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {error ? (
            <tr>
              <td
                colSpan={8}
                className="px-4 py-10 text-center text-destructive"
              >
                加载 Colab 渲染记录失败，请点击右上角刷新重试
              </td>
            </tr>
          ) : loading ? (
            <tr>
              <td
                colSpan={8}
                className="px-4 py-10 text-center text-muted-foreground"
              >
                加载中...
              </td>
            </tr>
          ) : items.length === 0 ? (
            <tr>
              <td
                colSpan={8}
                className="px-4 py-10 text-center text-muted-foreground"
              >
                当前筛选条件下暂无 Colab 镜头渲染记录
              </td>
            </tr>
          ) : (
            items.map((item) => {
              const isFailed = item.status === "failed";
              const expanded = expandedId === item.id;
              const spec =
                item.width && item.height
                  ? `${item.width}×${item.height}${item.length ? ` · ${item.length}f` : ""}${item.steps ? ` · ${item.steps}st` : ""}`
                  : "—";
              return (
                <Fragment key={item.id}>
                  <tr className="hover:bg-muted/30">
                    <td
                      className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted-foreground"
                      title={new Date(item.endedAt).toLocaleString()}
                    >
                      {formatTime(item.endedAt, range)}
                    </td>
                    <td className="max-w-52 px-4 py-2.5">
                      <div className="truncate font-medium text-foreground">
                        {item.shotName || item.shotId || "未命名镜头"}
                      </div>
                      {(item.projectName || item.episodeName) && (
                        <div className="truncate text-[11px] text-muted-foreground">
                          {[item.projectName, item.episodeName]
                            .filter(Boolean)
                            .join(" / ")}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className="px-1.5 py-0 font-mono text-[10px]"
                          title={item.gpuName ?? undefined}
                        >
                          {item.gpu ?? "未知"}
                        </Badge>
                        <span className="font-mono text-[11px]">
                          {item.mode}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                      {spec}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {isFailed ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId(expanded ? null : item.id)
                          }
                          title={item.error ?? "渲染失败"}
                          className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/20"
                        >
                          <AlertCircle className="size-3" />
                          {item.failureStage
                            ? `失败·${COLAB_FAILURE_STAGE_LABELS[item.failureStage]}`
                            : "失败"}
                        </button>
                      ) : item.status === "skipped" ? (
                        <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          跳过
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          成功
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                      {formatSec(item.renderSec)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                      {formatSec(item.downloadSec)} / {formatSec(item.totalSec)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium tabular-nums">
                      {formatCuValue(item.estimatedCu)}
                    </td>
                  </tr>
                  {isFailed && expanded && item.error && (
                    <tr className="bg-destructive/5">
                      <td
                        colSpan={8}
                        className="px-4 py-2 font-mono text-[11px] text-destructive"
                      >
                        {item.error}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

export function ColabSessionsTable({
  items,
  range,
  scoped,
  loading,
  error,
}: {
  items: ColabSessionRunItem[];
  range: UsageRange;
  loading: boolean;
  error: boolean;
  /** A project/episode filter is active: show the apportioned CU column. */
  scoped: boolean;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const colCount = scoped ? 9 : 8;

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b bg-muted/40 text-muted-foreground">
            <th className="whitespace-nowrap px-4 py-2.5 font-medium">
              开卡时间
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 font-medium">
              GPU / 账号
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 font-medium">
              镜头数
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
              冷启动 Setup
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
              渲染 / 空转
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
              总时长
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 font-medium">
              停止原因
            </th>
            <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
              实耗 CU
            </th>
            {scoped && (
              <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                本项目分摊 CU
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y">
          {error ? (
            <tr>
              <td
                colSpan={colCount}
                className="px-4 py-10 text-center text-destructive"
              >
                加载 Colab Session 记录失败，请点击右上角刷新重试
              </td>
            </tr>
          ) : loading ? (
            <tr>
              <td
                colSpan={colCount}
                className="px-4 py-10 text-center text-muted-foreground"
              >
                加载中...
              </td>
            </tr>
          ) : items.length === 0 ? (
            <tr>
              <td
                colSpan={colCount}
                className="px-4 py-10 text-center text-muted-foreground"
              >
                当前筛选条件下暂无 Session 记录
              </td>
            </tr>
          ) : (
            items.map((sess) => {
              const coldStartSec =
                sess.allocateSec !== null || sess.setupSec !== null
                  ? (sess.allocateSec ?? 0) + (sess.setupSec ?? 0)
                  : null;
              const expanded = expandedId === sess.id;
              return (
                <Fragment key={sess.id}>
                  <tr className="hover:bg-muted/30">
                    <td
                      className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted-foreground"
                      title={new Date(sess.createdAt).toLocaleString()}
                    >
                      {formatTime(sess.createdAt, range)}
                    </td>
                    <td className="max-w-52 px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className="px-1.5 py-0 font-mono text-[10px]"
                          title={sess.gpuName ?? undefined}
                        >
                          {sess.gpu ?? "未知"}
                        </Badge>
                        {sess.ratePerHour !== null && (
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {sess.ratePerHour} CU/h
                          </span>
                        )}
                      </div>
                      {sess.colabUser && (
                        <div className="truncate text-[11px] text-muted-foreground">
                          {sess.colabUser}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums">
                      {sess.shotCount}{" "}
                      <span className="text-muted-foreground">
                        (成 {sess.doneShots} / 败 {sess.failedShots})
                      </span>
                    </td>
                    <td
                      className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums"
                      title={
                        sess.setupComfyuiSec !== null ||
                        sess.downloadWeightsSec !== null
                          ? `分配 ${formatSec(sess.allocateSec)} · ComfyUI ${formatSec(sess.setupComfyuiSec)} · 权重 ${formatSec(sess.downloadWeightsSec)} · 启动 ${formatSec(sess.startServerSec)}`
                          : undefined
                      }
                    >
                      {formatSec(coldStartSec)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                      {formatSec(sess.renderSec)} / {formatSec(sess.idleSec)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                      {formatSec(sess.wallSec)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {sess.error ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId(expanded ? null : sess.id)
                          }
                          className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/20"
                        >
                          <AlertCircle className="size-3" />
                          {sess.stopReason
                            ? COLAB_STOP_REASON_LABELS[sess.stopReason]
                            : "异常"}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">
                          {sess.stopReason
                            ? COLAB_STOP_REASON_LABELS[sess.stopReason]
                            : sess.status}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium tabular-nums text-primary">
                      {formatCuValue(sess.cuUsed)}
                    </td>
                    {scoped && (
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium tabular-nums text-primary">
                        {sess.attributedCu !== null
                          ? formatCuValue(sess.attributedCu)
                          : "—"}
                      </td>
                    )}
                  </tr>
                  {expanded && sess.error && (
                    <tr className="bg-destructive/5">
                      <td
                        colSpan={colCount}
                        className="px-4 py-2 font-mono text-[11px] text-destructive"
                      >
                        {sess.error}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
