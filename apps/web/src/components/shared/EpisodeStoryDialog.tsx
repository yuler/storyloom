import { useCallback, useEffect, useRef, useState } from "react";
import type { Project } from "@storyloom/shared";
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ShortcutKbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useHotkeys } from "@/hooks/useHotkeys";
import type { EpisodeDetail } from "@/lib/api";
import { withShortcutTitle } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

interface EpisodeStoryButtonProps {
  hasStory: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function EpisodeStoryButton({
  hasStory,
  disabled = false,
  onClick,
}: EpisodeStoryButtonProps) {
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled}
      title={withShortcutTitle(
        hasStory ? "查看 / 编辑本集剧情概要" : "添加本集剧情概要",
        "S"
      )}
      onClick={onClick}
    >
      <span className="relative inline-flex items-center">
        <BookOpen
          className={cn(
            hasStory
              ? "text-amber-600 dark:text-amber-400"
              : "text-muted-foreground"
          )}
        />
        {hasStory && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-amber-500"
          />
        )}
      </span>
      <span className="hidden @[480px]:inline">剧情</span>
      <ShortcutKbd keys="S" className="hidden @[640px]:inline-flex" />
    </Button>
  );
}

interface EpisodeStoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project;
  episode: EpisodeDetail;
  onSaveStory: (story: string) => Promise<void>;
}

type SaveState = "idle" | "saving" | "saved" | "error";

export function EpisodeStoryDialog({
  open,
  onOpenChange,
  project,
  episode,
  onSaveStory,
}: EpisodeStoryDialogProps) {
  const remoteStory = episode.storyboard?.story ?? "";
  const [draft, setDraft] = useState(remoteStory);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [projectDescOpen, setProjectDescOpen] = useState(false);

  const lastSavedRef = useRef(remoteStory);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    setDraft(remoteStory);
    lastSavedRef.current = remoteStory;
    setSaveState("idle");
    setSaveError(null);
  }, [episode.id, remoteStory]);

  const flushSave = useCallback(
    async (value: string) => {
      if (value === lastSavedRef.current) return;
      setSaveState("saving");
      setSaveError(null);
      try {
        await onSaveStory(value);
        lastSavedRef.current = value;
        setSaveState("saved");
      } catch (err) {
        setSaveState("error");
        setSaveError(err instanceof Error ? err.message : "保存剧情失败");
      }
    },
    [onSaveStory]
  );

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && draftRef.current !== lastSavedRef.current) {
        void flushSave(draftRef.current);
      }
      onOpenChange(nextOpen);
    },
    [flushSave, onOpenChange]
  );

  // Press S outside the textarea to quickly close the dialog (mirrors opening with S).
  useHotkeys(
    [
      {
        key: "s",
        noModifiers: true,
        shift: false,
        preventDefault: true,
        handler: () => handleOpenChange(false),
      },
    ],
    { scope: "dialog", enabled: open }
  );

  const projectDesc = project.description?.trim() ?? "";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader className="pr-8">
          <div className="flex items-center justify-between gap-2">
            <DialogTitle className="flex items-center gap-2 text-base">
              <BookOpen className="size-4 text-amber-600 dark:text-amber-400" />
              <span>本集剧情</span>
            </DialogTitle>
            <span
              role="status"
              aria-live="polite"
              className="flex items-center gap-1 text-xs text-muted-foreground"
            >
              {saveState === "saving" ? (
                <>
                  <Loader2 className="size-3.5 animate-spin text-primary" />
                  <span>保存中...</span>
                </>
              ) : saveState === "saved" ? (
                <>
                  <Check className="size-3.5 text-emerald-600" />
                  <span>已保存</span>
                </>
              ) : saveState === "error" ? (
                <>
                  <AlertCircle className="size-3.5 text-destructive" />
                  <span className="text-destructive">保存失败</span>
                </>
              ) : draft !== lastSavedRef.current ? (
                <>
                  <span className="size-1.5 rounded-full bg-amber-500" />
                  <span>未保存</span>
                </>
              ) : null}
            </span>
          </div>
          <DialogDescription className="text-xs">
            {project.name} · {episode.name}（失焦或关闭弹窗时自动保存，不影响现有分镜）
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {projectDesc && (
            <div className="rounded-lg border bg-muted/30 px-3 py-2">
              <button
                type="button"
                onClick={() => setProjectDescOpen((v) => !v)}
                className="flex w-full items-center gap-1.5 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                {projectDescOpen ? (
                  <ChevronDown className="size-3.5 shrink-0" />
                ) : (
                  <ChevronRight className="size-3.5 shrink-0" />
                )}
                <span>项目世界观 / 背景简介（只读参考）</span>
              </button>
              {projectDescOpen && (
                <p className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                  {projectDesc}
                </p>
              )}
            </div>
          )}

          {saveError && (
            <div className="rounded-md bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
              {saveError}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="episode-story-textarea" className="text-xs font-medium">
              故事概要 / 背景故事
            </Label>
            <Textarea
              id="episode-story-textarea"
              rows={10}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (saveState === "saved" || saveState === "error") {
                  setSaveState("idle");
                  setSaveError(null);
                }
              }}
              onBlur={() => void flushSave(draftRef.current)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void flushSave(draftRef.current);
                }
              }}
              placeholder="写下这一集讲了什么故事、剧情起承转合、核心冲突或氛围基调..."
              className="min-h-[220px] max-h-[52vh] resize-y text-xs leading-relaxed"
            />
            <p className="text-[11px] text-muted-foreground">
              与分镜页「故事概要」共用同一份数据；按 <ShortcutKbd keys="Esc" /> 关闭。
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
