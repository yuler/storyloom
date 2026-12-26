import type { GenerationView, Shot } from "@storyloom/shared";
import { AlertCircle, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { ShotReviewBadge } from "@/components/shared/ShotReviewBadge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface StitchShotSubtitleListProps {
  shots: Shot[];
  subtitles: Record<string, string>;
  selectedShotId: string | null;
  activeVideoByShotId: Map<string, GenerationView>;
  excludedShotIds?: ReadonlySet<string>;
  onToggleIncludeShot?: (shotId: string, include: boolean) => void;
  textModelConfigured: boolean;
  generatingSubtitles: boolean;
  refiningShotId: string | null;
  onSelectShot: (shotId: string) => void;
  onSubtitleChange: (shotId: string, value: string) => void;
  onGenerateAll: () => void;
  onRefineShot: (shotId: string) => void;
}

export function StitchShotSubtitleList({
  shots,
  subtitles,
  selectedShotId,
  activeVideoByShotId,
  excludedShotIds,
  onToggleIncludeShot,
  textModelConfigured,
  generatingSubtitles,
  refiningShotId,
  onSelectShot,
  onSubtitleChange,
  onGenerateAll,
  onRefineShot,
}: StitchShotSubtitleListProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-xs font-medium">
          分镜顺序与字幕（共 {shots.length} 镜，点击可切换右侧预览）
        </Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            generatingSubtitles || !textModelConfigured || shots.length === 0
          }
          title={
            textModelConfigured
              ? "根据故事梗概与各镜动作，用 AI 生成台词字幕草案（长镜支持 [0.2-3.8] 时间戳）"
              : "未配置文本模型 API Key"
          }
          onClick={onGenerateAll}
        >
          {generatingSubtitles ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5 text-primary" />
          )}
          <span>AI 生成字幕</span>
        </Button>
      </div>

      <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg border p-2 lg:max-h-none lg:flex-1">
        {shots.map((shot, idx) => {
          const done = activeVideoByShotId.has(shot.id);
          const included = done && !excludedShotIds?.has(shot.id);
          const isSelected = shot.id === selectedShotId;
          return (
            <div
              key={shot.id}
              onClick={() => onSelectShot(shot.id)}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 transition-colors",
                !included && done && "opacity-55",
                isSelected
                  ? "bg-primary/10 ring-1 ring-primary/40"
                  : "bg-muted/20 hover:bg-muted/40"
              )}
            >
              {onToggleIncludeShot && (
                <input
                  type="checkbox"
                  checked={included}
                  disabled={!done}
                  title={
                    !done
                      ? "暂无可用视频"
                      : included
                        ? "参与本次合成（取消勾选可临时跳过）"
                        : "已临时跳过本次合成"
                  }
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    onToggleIncludeShot(shot.id, e.target.checked)
                  }
                  className="size-3.5 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed"
                />
              )}
              <span className="w-5 shrink-0 text-center text-xs text-muted-foreground tabular-nums">
                {idx + 1}
              </span>
              <div className="w-24 shrink-0 space-y-0.5">
                <div
                  className="truncate text-xs font-medium"
                  title={shot.name}
                >
                  {shot.name}
                </div>
                {shot.reviewStatus && shot.reviewStatus !== "unreviewed" && (
                  <ShotReviewBadge status={shot.reviewStatus} compact />
                )}
              </div>
              {done ? (
                <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
              ) : (
                <span title="未出片，合成时跳过">
                  <AlertCircle className="size-3.5 shrink-0 text-amber-500" />
                </span>
              )}
              <Textarea
                rows={2}
                value={subtitles[shot.id] ?? ""}
                onFocus={() => onSelectShot(shot.id)}
                onChange={(e) => onSubtitleChange(shot.id, e.target.value)}
                placeholder="本镜字幕（长镜可多行带时间戳：[0.2-3.8] 第一句）"
                className="min-h-7 flex-1 bg-background/80 py-1 text-xs leading-snug"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 shrink-0"
                disabled={
                  !textModelConfigured ||
                  generatingSubtitles ||
                  refiningShotId !== null
                }
                title="AI 定向优化本镜字幕与时间戳"
                onClick={(e) => {
                  e.stopPropagation();
                  onRefineShot(shot.id);
                }}
              >
                {refiningShotId === shot.id ? (
                  <Loader2 className="size-3.5 animate-spin text-primary" />
                ) : (
                  <Sparkles className="size-3.5 text-primary" />
                )}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
