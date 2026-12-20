import { useState } from "react";
import { ChevronDown, ChevronUp, Cpu, ListVideo } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function QueuePanel() {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="shrink-0 border-t bg-card">
      <div className="flex h-9 items-center justify-between px-3">
        <div className="flex items-center gap-2 text-xs">
          <ListVideo className="size-3.5 text-muted-foreground" />
          <span className="font-medium">渲染队列</span>
          <Badge variant="secondary" className="h-5 text-[10px]">
            0 排队
          </Badge>
          <span className="hidden items-center gap-1 text-muted-foreground sm:inline-flex">
            <Cpu className="size-3" />
            会话未启动 · M3 接入 Colab
          </span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 gap-1 px-2 text-xs"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "收起" : "展开"}
          {expanded ? (
            <ChevronDown className="size-3.5" />
          ) : (
            <ChevronUp className="size-3.5" />
          )}
        </Button>
      </div>

      {expanded && (
        <div className="border-t bg-muted/20 px-4 py-4 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              队列调度、CU 余额监控、预算控制与 SSE 实时进度将在 M3 接入。
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" disabled className="h-7 text-xs">
                开始跑
              </Button>
              <Button size="sm" variant="outline" disabled className="h-7 text-xs">
                停止会话
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
