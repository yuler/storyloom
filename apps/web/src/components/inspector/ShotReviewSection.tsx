import { useEffect, useState } from "react";
import {
  hasNewVersionToReview,
  type GenerationView,
  type Shot,
  type ShotReviewStatus,
} from "@storyloom/shared";
import { ChevronDown, ChevronRight, Eraser, StickyNote } from "lucide-react";
import {
  ShotReviewBadge,
  ShotReviewStatusSwitcher,
} from "@/components/shared/ShotReviewBadge";
import { Textarea } from "@/components/ui/textarea";

interface ShotReviewSectionProps {
  shot: Shot;
  generations?: GenerationView[];
  onChangeStatus: (status: ShotReviewStatus) => void;
  onChangeNote: (note: string) => void;
}

export function ShotReviewSection({
  shot,
  generations,
  onChangeStatus,
  onChangeNote,
}: ShotReviewSectionProps) {
  const [note, setNote] = useState(shot.reviewNote ?? "");
  const [expandedWhenOk, setExpandedWhenOk] = useState(false);

  useEffect(() => {
    setNote(shot.reviewNote ?? "");
    setExpandedWhenOk(false);
  }, [shot.id, shot.reviewNote]);

  const isOk = shot.reviewStatus === "ok";
  const collapsed = isOk && !expandedWhenOk;
  const hasNew = hasNewVersionToReview(shot, generations);

  const commit = () => {
    if (note !== (shot.reviewNote ?? "")) {
      onChangeNote(note);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border bg-muted/25 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-xs font-medium">
          <StickyNote className="size-3.5 text-amber-500" />
          <span>审片状态</span>
        </span>
        <ShotReviewBadge status={shot.reviewStatus} hasNewVersion={hasNew} compact />
      </div>

      <ShotReviewStatusSwitcher
        compact
        value={shot.reviewStatus}
        onChange={onChangeStatus}
      />

      {collapsed ? (
        <button
          type="button"
          onClick={() => setExpandedWhenOk(true)}
          className="flex w-full items-center gap-1 rounded border border-dashed bg-background/60 px-2 py-1 text-left text-[11px] text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className="size-3 shrink-0" />
          <span className="truncate">
            {note.trim() ? `备注（已折叠）：${note}` : "已通过（点击补充备注）"}
          </span>
        </button>
      ) : (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => isOk && setExpandedWhenOk(false)}
              className="flex items-center gap-1 text-[11px] text-muted-foreground"
            >
              {isOk && <ChevronDown className="size-3" />}
              <span>审片备注（同步到队列与新版本）</span>
            </button>
            {note.trim() && (
              <button
                type="button"
                onClick={() => {
                  setNote("");
                  onChangeNote("");
                }}
                className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground hover:text-foreground"
              >
                <Eraser className="size-2.5" />
                清空
              </button>
            )}
          </div>
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={commit}
            placeholder="写下哪里不满意或重跑理由..."
            className="bg-background text-xs leading-relaxed"
          />
        </div>
      )}
    </div>
  );
}
