import {
  hasNewVersionToReview,
  type GenerationView,
  type Shot,
} from "@storyloom/shared";
import { Clapperboard, LayoutGrid, ListOrdered } from "lucide-react";
import { ShortcutKbd } from "@/components/ui/kbd";
import type { EpisodeView } from "@/routes/routes";

export function countPolishAttention(
  shots: readonly Shot[],
  generationsByShotId: ReadonlyMap<string, GenerationView[]>
): number {
  let count = 0;
  for (const s of shots) {
    if (
      s.reviewStatus === "needs_rerun" ||
      hasNewVersionToReview(s, generationsByShotId.get(s.id))
    ) {
      count += 1;
    }
  }
  return count;
}

interface EpisodeViewTabsProps {
  active: EpisodeView;
  attentionCount?: number;
  onSelectCanvas?: () => void;
  onSelectStoryboard?: () => void;
  onSelectReview?: () => void;
}

export function EpisodeViewTabs({
  active,
  attentionCount = 0,
  onSelectCanvas,
  onSelectStoryboard,
  onSelectReview,
}: EpisodeViewTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="视图切换"
      className="inline-flex items-center rounded-lg border bg-muted/50 p-0.5 text-xs"
    >
      <button
        type="button"
        role="tab"
        aria-selected={active === "canvas"}
        onClick={active === "canvas" ? undefined : onSelectCanvas}
        className={
          active === "canvas"
            ? "inline-flex items-center gap-1 rounded-md bg-background px-2.5 py-1 font-medium text-foreground shadow-xs"
            : "inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-muted-foreground transition hover:text-foreground"
        }
      >
        <LayoutGrid
          className={`size-3.5 ${active === "canvas" ? "text-primary" : ""}`}
        />
        画布
        <ShortcutKbd keys="alt+1" className="ml-0.5" />
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={active === "storyboard"}
        onClick={active === "storyboard" ? undefined : onSelectStoryboard}
        className={
          active === "storyboard"
            ? "inline-flex items-center gap-1 rounded-md bg-background px-2.5 py-1 font-medium text-foreground shadow-xs"
            : "inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-muted-foreground transition hover:text-foreground"
        }
      >
        <ListOrdered
          className={`size-3.5 ${active === "storyboard" ? "text-primary" : ""}`}
        />
        分镜
        <ShortcutKbd keys="alt+2" className="ml-0.5" />
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={active === "review"}
        onClick={active === "review" ? undefined : onSelectReview}
        className={
          active === "review"
            ? "inline-flex items-center gap-1 rounded-md bg-background px-2.5 py-1 font-medium text-foreground shadow-xs"
            : "inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-muted-foreground transition hover:text-foreground"
        }
      >
        <Clapperboard
          className={`size-3.5 ${active === "review" ? "text-primary" : ""}`}
        />
        审片
        {attentionCount > 0 && (
          <span className="rounded-full bg-rose-500/15 px-1 font-mono text-[10px] text-rose-600 tabular-nums dark:text-rose-400">
            {attentionCount}
          </span>
        )}
        <ShortcutKbd keys="alt+3" className="ml-0.5" />
      </button>
    </div>
  );
}
