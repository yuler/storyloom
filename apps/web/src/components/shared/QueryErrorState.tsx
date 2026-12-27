import { AlertTriangle, RotateCw } from "lucide-react";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { Button } from "@/components/ui/button";

interface QueryErrorStateProps {
  title: string;
  error?: unknown;
  onRetry: () => void;
  showSidebarExpand?: boolean;
}

export function QueryErrorState({
  title,
  error,
  onRetry,
  showSidebarExpand = true,
}: QueryErrorStateProps) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "请检查本地 Storyloom API 服务是否正常运行。";

  return (
    <div
      role="alert"
      className="relative flex flex-1 flex-col items-center justify-center gap-3 bg-background p-8 text-center"
    >
      {showSidebarExpand && (
        <SidebarExpandButton className="absolute left-4 top-4" />
      )}
      <div className="flex size-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <AlertTriangle className="size-5" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="max-w-md text-xs text-muted-foreground">{message}</p>
      </div>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RotateCw className="size-3.5" />
        重试加载
      </Button>
    </div>
  );
}
