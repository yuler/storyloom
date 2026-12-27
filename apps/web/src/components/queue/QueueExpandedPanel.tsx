import { useEffect, useRef } from "react";
import type { QueueSnapshot } from "@storyloom/shared";
import { Terminal } from "lucide-react";
import { ActiveSessionBanner } from "@/components/ActiveSessionBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PHASE_LABEL } from "./queueHelpers";

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
}

interface QueueExpandedPanelProps {
  expanded: boolean;
  session: QueueSnapshot["session"] | null;
  externalSessions: QueueSnapshot["externalSessions"];
  logs: QueueSnapshot["logs"];
  currentTask: QueueSnapshot["tasks"][number] | null;
  busy: boolean;
  onStopExternalSession: (name: string) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

export function QueueExpandedPanel({
  expanded,
  session,
  externalSessions,
  logs,
  currentTask,
  busy,
  onStopExternalSession,
  confirm,
}: QueueExpandedPanelProps) {
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!expanded || !logBoxRef.current) return;
    logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
  }, [expanded, logs.length]);

  return (
    <div
      className={`grid transition-[grid-template-rows] duration-300 ease-out ${
        expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
      }`}
    >
      <div className="min-h-0 overflow-hidden" inert={!expanded}>
        <div className="max-h-[min(22rem,45vh)] space-y-3 overflow-y-auto border-t bg-muted/20 px-4 py-3 text-xs">
          {session &&
            (session.status === "ready" || session.status === "rendering") && (
              <ActiveSessionBanner session={session} />
            )}

          {session?.alloc && session.status === "creating" && (
            <div
              className={
                session.alloc.state === "allocated"
                  ? "flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-emerald-800 dark:text-emerald-300"
                  : "flex flex-wrap items-center gap-2 rounded border bg-card px-2.5 py-1.5"
              }
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    session.alloc.state === "allocated"
                      ? "secondary"
                      : "outline"
                  }
                  className={
                    session.alloc.state === "allocated"
                      ? "h-5 bg-emerald-500/20 text-[10px] text-emerald-900 dark:text-emerald-200"
                      : "h-5 text-[10px]"
                  }
                >
                  {session.alloc.state === "allocated"
                    ? session.alloc.recovered
                      ? "已申请到卡（已复用）"
                      : "已申请到卡"
                    : "尚未申请到卡"}
                </Badge>
                {session.alloc.state === "allocated" ? (
                  <>
                    <span className="font-medium">
                      类型：{session.variant ?? "GPU"} · 显卡：
                      {session.gpu ?? session.alloc.gpu}
                      {session.shape ? ` · 规格：${session.shape}` : ""}
                    </span>
                    {session.endpoint && (
                      <span className="text-[11px] opacity-80">
                        ({session.endpoint})
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span>当前申请：{session.alloc.gpu}</span>
                    <span className="text-muted-foreground">
                      尝试 {session.alloc.attempt} 次 · 重试{" "}
                      {session.alloc.retries} 次
                    </span>
                  </>
                )}
              </div>
              {session.alloc.state === "allocated" && (
                <span className="text-[11px]">
                  正在{PHASE_LABEL[session.phase ?? "setup"] ?? "预热环境"}
                  ，就绪后自动开始渲染
                </span>
              )}
              {session.alloc.lastError &&
                session.alloc.state !== "allocated" && (
                  <span
                    className="max-w-md truncate text-amber-700 dark:text-amber-300"
                    title={session.alloc.lastError}
                  >
                    上次原因：{session.alloc.lastError}
                  </span>
                )}
            </div>
          )}

          {externalSessions.length > 0 && (
            <div className="space-y-1">
              <p className="font-medium text-amber-700 dark:text-amber-300">
                检测到其他活跃 Colab 会话（注意按时释放防止漏费）：
              </p>
              <ul className="space-y-1">
                {externalSessions.map((ext) => (
                  <li
                    key={`${ext.name}-${ext.endpoint}`}
                    className="flex items-center justify-between gap-2 rounded border border-amber-500/30 bg-card px-2 py-1"
                  >
                    <span className="truncate">
                      <span className="font-medium">{ext.name}</span> ·{" "}
                      {ext.gpu} ·{" "}
                      <span className="text-muted-foreground">
                        {ext.endpoint}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[11px]"
                      disabled={busy || !ext.stoppable}
                      title={
                        ext.stoppable
                          ? `结束会话 ${ext.name}`
                          : "服务端孤儿会话无本地名称，请在 Colab 网页端释放"
                      }
                      onClick={() =>
                        void confirm({
                          title: "结束外部 Colab 会话",
                          description: `确定要停止外部 Colab 会话「${ext.name}」(${ext.gpu}) 吗？该会话上未保存的运行进度将丢失。`,
                          confirmLabel: "确认结束",
                        }).then((ok) => {
                          if (ok) onStopExternalSession(ext.name);
                        })
                      }
                    >
                      {ext.stoppable ? "结束" : "无法按名停止"}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Terminal className="size-3.5" />
                Colab 执行日志
                <span className="font-normal text-muted-foreground">
                  ({logs.length})
                </span>
              </span>
              {currentTask && (
                <span className="text-[11px] text-blue-600 dark:text-blue-400">
                  正在渲染：{currentTask.shotName} ({currentTask.generationId})
                </span>
              )}
            </div>
            <div
              ref={logBoxRef}
              className="h-44 overflow-y-auto rounded border bg-zinc-950 p-2 font-mono text-[11px] leading-relaxed text-zinc-200"
            >
              {logs.length === 0 ? (
                <div className="text-zinc-500">暂无日志输出</div>
              ) : (
                logs.map((entry, idx) => (
                  <div
                    key={`${entry.ts}-${idx}`}
                    className="whitespace-pre-wrap break-all"
                  >
                    <span className="mr-2 select-none text-zinc-500">
                      {new Date(entry.ts).toLocaleTimeString("zh-CN", {
                        hour12: false,
                      })}
                    </span>
                    <span>{entry.line}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
