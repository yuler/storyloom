import {
  SHOT_REVIEW_STATUS_LABELS,
  type ShotReviewStatus,
} from "@storyloom/shared";
import {
  CheckCircle2,
  Circle,
  Clock,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useShowKbdHints } from "@/hooks/useShortcutStore";
import { cn } from "@/lib/utils";

export const REVIEW_STATUS_ORDER: ShotReviewStatus[] = [
  "ok",
  "needs_rerun",
  "pending",
  "unreviewed",
];

export const REVIEW_STATUS_STYLES: Record<
  ShotReviewStatus,
  { badge: string; activeBtn: string; dot: string }
> = {
  ok: {
    badge:
      "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    activeBtn:
      "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-600/90",
    dot: "bg-emerald-500",
  },
  needs_rerun: {
    badge: "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300",
    activeBtn: "border-rose-600 bg-rose-600 text-white hover:bg-rose-600/90",
    dot: "bg-rose-500",
  },
  pending: {
    badge:
      "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300",
    activeBtn: "border-amber-500 bg-amber-500 text-white hover:bg-amber-500/90",
    dot: "bg-amber-500",
  },
  unreviewed: {
    badge: "border-border bg-muted/70 text-muted-foreground",
    activeBtn: "border-foreground/30 bg-muted text-foreground",
    dot: "bg-muted-foreground/50",
  },
};

export function ReviewStatusIcon({
  status,
  className,
}: {
  status: ShotReviewStatus;
  className?: string;
}) {
  switch (status) {
    case "ok":
      return <CheckCircle2 className={className} />;
    case "needs_rerun":
      return <RotateCcw className={className} />;
    case "pending":
      return <Clock className={className} />;
    default:
      return <Circle className={className} />;
  }
}

export function ShotReviewBadge({
  status,
  hasNewVersion = false,
  compact = false,
  className,
}: {
  status?: ShotReviewStatus | null;
  hasNewVersion?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const safeStatus: ShotReviewStatus = status ?? "unreviewed";
  const style = REVIEW_STATUS_STYLES[safeStatus];
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border font-medium leading-none",
          compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]",
          style.badge
        )}
      >
        <ReviewStatusIcon
          status={safeStatus}
          className={compact ? "size-2.5 shrink-0" : "size-3 shrink-0"}
        />
        <span>{SHOT_REVIEW_STATUS_LABELS[safeStatus]}</span>
      </span>
      {hasNewVersion && (
        <span
          title="已有新渲染完成的版本待复审"
          className={cn(
            "inline-flex items-center gap-0.5 rounded-full border border-sky-500/40 bg-sky-500/15 font-medium leading-none text-sky-700 dark:text-sky-300",
            compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
          )}
        >
          <Sparkles className={compact ? "size-2.5 shrink-0" : "size-3 shrink-0"} />
          <span>新版</span>
        </span>
      )}
    </span>
  );
}

export function ShotReviewStatusSwitcher({
  value,
  onChange,
  compact = false,
  showShortcuts = false,
}: {
  value?: ShotReviewStatus | null;
  onChange: (next: ShotReviewStatus) => void;
  compact?: boolean;
  showShortcuts?: boolean;
}) {
  const [showKbdHints] = useShowKbdHints();
  const current: ShotReviewStatus = value ?? "unreviewed";
  const items: Array<{ status: ShotReviewStatus; shortcut?: string }> = [
    { status: "ok", shortcut: "1" },
    { status: "needs_rerun", shortcut: "2" },
    { status: "pending", shortcut: "3" },
    { status: "unreviewed", shortcut: "0" },
  ];

  return (
    <div className="inline-flex flex-wrap items-center gap-1">
      {items.map(({ status, shortcut }) => {
        const active = current === status;
        const style = REVIEW_STATUS_STYLES[status];
        return (
          <button
            key={status}
            type="button"
            onClick={() => onChange(status)}
            className={cn(
              "inline-flex items-center gap-1 rounded-md border font-medium transition-colors",
              compact ? "h-6 px-2 text-[11px]" : "h-8 px-2.5 text-xs",
              active
                ? style.activeBtn
                : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <ReviewStatusIcon
              status={status}
              className={compact ? "size-3" : "size-3.5"}
            />
            <span>{SHOT_REVIEW_STATUS_LABELS[status]}</span>
            {showShortcuts && showKbdHints && shortcut && (
              <kbd
                className={cn(
                  "ml-0.5 rounded px-1 font-mono text-[10px]",
                  active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                )}
              >
                {shortcut}
              </kbd>
            )}
          </button>
        );
      })}
    </div>
  );
}
