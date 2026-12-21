import type { ActiveSessionView } from "@storyloom/shared";
import { Badge } from "@/components/ui/badge";

export function ActiveSessionBanner({ session }: { session: ActiveSessionView }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-emerald-800 dark:text-emerald-300">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant="secondary"
          className="h-5 bg-emerald-500/20 text-[10px] text-emerald-900 dark:text-emerald-200"
        >
          {session.adopted ? "已检测到活跃 Session" : "活跃 Session"}
        </Badge>
        <span className="font-medium">
          类型：{session.variant ?? "GPU"} · 显卡：{session.gpu ?? "--"} · 规格：
          {session.shape ?? "--"}
        </span>
        {session.endpoint && (
          <span className="text-[11px] opacity-80">({session.endpoint})</span>
        )}
      </div>
      <span className="text-[11px]">
        当前已有可用会话，无需重复创建 Session，直接给分镜点「生成」或点「继续渲染」即可。
      </span>
    </div>
  );
}
