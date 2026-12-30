import {
  type GenerationView,
  type QueueSnapshot,
} from "@storyloom/shared";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Columns2,
  PanelRightClose,
  PanelRightOpen,
  RectangleHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ShortcutKbd } from "@/components/ui/kbd";
import { generationStatusLabel } from "@/lib/generations";
import { cn } from "@/lib/utils";

type LabeledVersion = GenerationView & { label: string };

interface PolishStageHeaderProps {
  shotPositionLabel: string;
  shotName: string;
  activeVersions: LabeledVersion[];
  discardedVersions: LabeledVersion[];
  playableCount: number;
  currentId?: string;
  queue?: QueueSnapshot;
  showDiscarded: boolean;
  compareMode: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  editorOpen: boolean;
  busyAction: string | null;
  onSelectActiveVersion: (generationId: string) => void;
  onToggleShowDiscarded: () => void;
  onSetCompareMode: (compare: boolean) => void;
  onPrevShot: () => void;
  onNextShot: () => void;
  onToggleEditor: () => void;
  onRestoreVersion: (generationId: string) => void;
}

export function PolishStageHeader({
  shotPositionLabel,
  shotName,
  activeVersions,
  discardedVersions,
  playableCount,
  currentId,
  queue,
  showDiscarded,
  compareMode,
  hasPrev,
  hasNext,
  editorOpen,
  busyAction,
  onSelectActiveVersion,
  onToggleShowDiscarded,
  onSetCompareMode,
  onPrevShot,
  onNextShot,
  onToggleEditor,
  onRestoreVersion,
}: PolishStageHeaderProps) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/70 px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {shotPositionLabel}
          </span>
          <span className="text-xs font-semibold">{shotName}</span>
          <span className="text-border">·</span>
          {activeVersions.length === 0 ? (
            <span className="text-xs text-muted-foreground">暂无可用版本</span>
          ) : (
            activeVersions.map((ver) => {
              const isSelected = currentId === ver.id;
              return (
                <button
                  key={ver.id}
                  type="button"
                  onClick={() => onSelectActiveVersion(ver.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span>{ver.label}</span>
                  {ver.status !== "done" && (
                    <span className="text-[10px] opacity-80">
                      {generationStatusLabel(ver, queue)}
                    </span>
                  )}
                </button>
              );
            })
          )}
          {discardedVersions.length > 0 && (
            <button
              type="button"
              onClick={onToggleShowDiscarded}
              className={cn(
                "inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-[11px] transition-colors",
                showDiscarded
                  ? "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : "border-border text-muted-foreground hover:text-foreground"
              )}
            >
              <Archive className="size-3" />
              <span>已作废 ({discardedVersions.length})</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {playableCount >= 2 && (
            <div className="inline-flex items-center rounded-lg border bg-muted/50 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onSetCompareMode(false)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition",
                  !compareMode
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <RectangleHorizontal className="size-3" />
                单屏
              </button>
              <button
                type="button"
                onClick={() => onSetCompareMode(true)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition",
                  compareMode
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Columns2 className="size-3" />
                双屏对比
                <ShortcutKbd keys="C" />
              </button>
            </div>
          )}

          <div className="inline-flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!hasPrev}
              onClick={onPrevShot}
              className="h-7 gap-0.5 px-2 text-xs"
              title="上一镜 (←)"
            >
              <ChevronLeft className="size-3.5" />
              上一镜
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!hasNext}
              onClick={onNextShot}
              className="h-7 gap-0.5 px-2 text-xs"
              title="跳过 / 下一镜 (→)"
            >
              下一镜
              <ChevronRight className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={onToggleEditor}
              title={
                editorOpen
                  ? "收起右侧精修栏（扩大审片视野）"
                  : "展开右侧精修栏"
              }
              className="size-7 text-muted-foreground hover:text-foreground"
            >
              {editorOpen ? (
                <PanelRightClose className="size-4" />
              ) : (
                <PanelRightOpen className="size-4" />
              )}
            </Button>
          </div>
        </div>
      </div>

      {showDiscarded && discardedVersions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b bg-amber-500/5 px-4 py-1.5 text-xs">
          <span className="text-[11px] text-amber-700 dark:text-amber-300">
            已作废版本（点击可预览或恢复）：
          </span>
          {discardedVersions.map((ver) => (
            <span
              key={ver.id}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-background px-1.5 py-0.5 font-mono text-[11px]"
            >
              <button
                type="button"
                onClick={() => onSelectActiveVersion(ver.id)}
                className={cn(
                  "line-through decoration-amber-600/70",
                  currentId === ver.id
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {ver.label}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                title={`恢复 ${ver.label}`}
                onClick={() => onRestoreVersion(ver.id)}
                className="text-primary hover:underline"
              >
                恢复
              </button>
            </span>
          ))}
        </div>
      )}
    </>
  );
}
