import {
  isGenerationDiscarded,
  type GenerationView,
  type Shot,
  type ShotReviewStatus,
} from "@storyloom/shared";
import { Archive, ArchiveRestore, CheckCheck, Loader2 } from "lucide-react";
import { ShotReviewStatusSwitcher } from "@/components/shared/ShotReviewBadge";
import { Button } from "@/components/ui/button";

type LabeledVersion = GenerationView & { label: string };

interface PolishReviewBarProps {
  shot: Shot;
  current?: LabeledVersion;
  otherDiscardableCount: number;
  busyAction: string | null;
  autoAdvance: boolean;
  onAutoAdvanceChange: (next: boolean) => void;
  onSetReviewStatus: (status: ShotReviewStatus) => void;
  onAcceptAndDiscardOthers: (generationId: string) => void;
  onToggleDiscardVersion: (generationId: string, discarded: boolean) => void;
}

export function PolishReviewBar({
  shot,
  current,
  otherDiscardableCount,
  busyAction,
  autoAdvance,
  onAutoAdvanceChange,
  onSetReviewStatus,
  onAcceptAndDiscardOthers,
  onToggleDiscardVersion,
}: PolishReviewBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-card px-4 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <ShotReviewStatusSwitcher
          value={shot.reviewStatus}
          onChange={onSetReviewStatus}
          showShortcuts
        />

        {current &&
          current.status === "done" &&
          !isGenerationDiscarded(current) &&
          otherDiscardableCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => onAcceptAndDiscardOthers(current.id)}
              className="h-8 gap-1.5 border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
              title={`将本镜标为 OK、保留 ${current.label}，并软作废其余 ${otherDiscardableCount} 个旧版本`}
            >
              {busyAction === "accept" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <CheckCheck className="size-3.5" />
              )}
              采纳 {current.label} 并作废其余 ({otherDiscardableCount})
            </Button>
          )}
      </div>

      <div className="flex items-center gap-3">
        {current && current.status !== "running" && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busyAction !== null}
            onClick={() =>
              onToggleDiscardVersion(
                current.id,
                !isGenerationDiscarded(current)
              )
            }
            className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-destructive"
          >
            {isGenerationDiscarded(current) ? (
              <>
                <ArchiveRestore className="size-3.5" />
                恢复 {current.label}
              </>
            ) : (
              <>
                <Archive className="size-3.5" />
                作废 {current.label}
              </>
            )}
          </Button>
        )}

        <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground">
          <input
            type="checkbox"
            checked={autoAdvance}
            onChange={(e) => onAutoAdvanceChange(e.target.checked)}
            className="size-3.5 accent-primary"
          />
          <span>打标后跳下一镜</span>
        </label>
      </div>
    </div>
  );
}
