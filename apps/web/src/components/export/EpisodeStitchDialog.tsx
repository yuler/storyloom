import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_SUBTITLE_STYLE,
  resolveSubtitleStyle,
  type EpisodeExport,
  type GenerationView,
  type Shot,
  type StitchTransition,
  type SubtitleStyle,
  type VideoDefaults,
} from "@storyloom/shared";
import {
  AlertTriangle,
  Film,
  Loader2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, type EpisodeDetail } from "@/lib/api";
import { StitchExportPreviewPane } from "./StitchExportPreviewPane";
import { StitchShotSubtitleList } from "./StitchShotSubtitleList";
import { SubtitleStyleControls } from "./SubtitleStyleControls";
import {
  orderEpisodeShots,
  resolveActiveVideoByShotId,
  summarizeReviewWarnings,
} from "./stitchUtils";

const TRANSITION_LABELS: Record<StitchTransition, string> = {
  fade: "淡入淡出 (0.35s)",
  none: "无转场直切",
  fadeblack: "黑场过渡 (0.35s)",
};

interface EpisodeStitchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  episode: EpisodeDetail;
  generations: GenerationView[];
  projectDefaults?: VideoDefaults | null;
  defaultWidth?: number;
  defaultHeight?: number;
  textModelConfigured: boolean;
  onStitched: () => void;
}

export function EpisodeStitchDialog({
  open,
  onOpenChange,
  episode,
  generations,
  projectDefaults,
  defaultWidth = 960,
  defaultHeight = 544,
  textModelConfigured,
  onStitched,
}: EpisodeStitchDialogProps) {
  const orderedShots = useMemo<Shot[]>(
    () => orderEpisodeShots(episode.shots, episode.storyboard, episode.scenes),
    [episode.shots, episode.storyboard, episode.scenes]
  );

  const activeVideoByShotId = useMemo(() => {
    const canvases =
      episode.scenes && episode.scenes.length > 1
        ? episode.scenes.map((sc) => sc.canvas)
        : [episode.canvas];
    return resolveActiveVideoByShotId(canvases, generations);
  }, [episode.canvas, episode.scenes, generations]);

  const [excludedShotIds, setExcludedShotIds] = useState<Set<string>>(
    () => new Set()
  );

  const includedReadyShots = useMemo(
    () =>
      orderedShots.filter(
        (s) => activeVideoByShotId.has(s.id) && !excludedShotIds.has(s.id)
      ),
    [orderedShots, activeVideoByShotId, excludedShotIds]
  );

  const readyCount = includedReadyShots.length;

  const reviewWarningSummary = useMemo(
    () => summarizeReviewWarnings(includedReadyShots),
    [includedReadyShots]
  );

  const [subtitles, setSubtitles] = useState<Record<string, string>>({});
  const [muteAudio, setMuteAudio] = useState(false);
  const [transition, setTransition] = useState<StitchTransition>("none");
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>(
    DEFAULT_SUBTITLE_STYLE
  );
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<"preview" | "export">("preview");
  const [generatingSubtitles, setGeneratingSubtitles] = useState(false);
  const [refiningShotId, setRefiningShotId] = useState<string | null>(null);
  const [stitching, setStitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportInfo, setExportInfo] = useState<EpisodeExport | null>(
    episode.lastExport ?? null
  );

  useEffect(() => {
    if (!open) return;
    const initial: Record<string, string> = {};
    for (const s of episode.shots) {
      initial[s.id] = s.subtitle ?? "";
    }
    setSubtitles(initial);
    setExcludedShotIds(new Set());
    setExportInfo(episode.lastExport ?? null);
    setMuteAudio(episode.lastExport?.muteAudio ?? false);
    setTransition(episode.lastExport?.transition ?? "none");
    setBurnSubtitles(episode.lastExport?.burnSubtitles ?? true);
    setSubtitleStyle(
      resolveSubtitleStyle(
        episode.lastExport?.subtitleStyle,
        projectDefaults?.subtitleStyle
      )
    );
    const firstReady =
      orderedShots.find((s) => activeVideoByShotId.has(s.id)) ??
      orderedShots[0] ??
      null;
    setSelectedShotId(firstReady?.id ?? null);
    setRightTab("preview");
    setError(null);
  }, [open, episode.id]);

  // Keep exportInfo synced if parent refreshes episode while open
  useEffect(() => {
    if (!open) return;
    if (episode.lastExport) {
      setExportInfo(episode.lastExport);
    }
  }, [open, episode.lastExport]);

  const handleSubtitleStyleChange = (next: SubtitleStyle) => {
    setSubtitleStyle(next);
    setRightTab("preview");
  };

  const handleSelectShot = (shotId: string) => {
    setSelectedShotId(shotId);
    setRightTab("preview");
  };

  const handleGenerateSubtitles = async () => {
    setGeneratingSubtitles(true);
    setError(null);
    try {
      const res = await api.episodes.generateSubtitles(episode.id);
      const next = { ...subtitles };
      for (const item of res.subtitles) {
        next[item.shotId] = item.subtitle;
      }
      setSubtitles(next);
      onStitched();
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成字幕失败");
    } finally {
      setGeneratingSubtitles(false);
    }
  };

  const handleRefineSingleSubtitle = async (shotId: string) => {
    if (refiningShotId || !textModelConfigured) return;
    setRefiningShotId(shotId);
    setError(null);
    try {
      const res = await api.shots.refine(shotId, {
        target: "subtitle",
        instruction: "",
      });
      if (res.refined.subtitle !== undefined) {
        setSubtitles((prev) => ({
          ...prev,
          [shotId]: res.refined.subtitle ?? "",
        }));
        onStitched();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "单镜字幕优化失败");
    } finally {
      setRefiningShotId(null);
    }
  };

  const handleStitch = async () => {
    setStitching(true);
    setError(null);
    try {
      const res = await api.episodes.stitch(episode.id, {
        shotIds: includedReadyShots.map((s) => s.id),
        muteAudio,
        transition,
        transitionSec: transition === "none" ? 0 : 0.35,
        burnSubtitles,
        subtitleStyle,
        subtitles,
      });
      setExportInfo(res.exportInfo);
      setRightTab("export");
      onStitched();
    } catch (err) {
      setError(err instanceof Error ? err.message : "视频合成失败");
    } finally {
      setStitching(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Film className="size-4 text-primary" />
            <span>合成成片 · {episode.name}</span>
            <Badge variant="secondary" className="ml-1 font-normal">
              {readyCount} / {orderedShots.length} 镜已出片
            </Badge>
          </DialogTitle>
          <DialogDescription>
            使用本机 ffmpeg 按分镜顺序拼接已完成视频，可实时预览并微调硬字幕样式，并同时导出 SRT。
          </DialogDescription>
        </DialogHeader>

        {reviewWarningSummary && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="size-4 shrink-0" />
            <span>
              当前参与合成的镜头中含 <strong>{reviewWarningSummary}</strong>
              （已自动排除作废版本；仍可合成粗剪，或在下方取消勾选跳过特定镜头）。
            </span>
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.95fr)]">
          {/* Left column: stitch options, subtitle style controls, and per-shot subtitle editor */}
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
            <div className="grid gap-2.5 rounded-lg border bg-muted/30 p-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">音轨模式</Label>
                <div className="flex gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={!muteAudio ? "default" : "outline"}
                    className="h-8 flex-1 px-2 text-xs"
                    onClick={() => setMuteAudio(false)}
                  >
                    <Volume2 className="size-3.5" />
                    原声
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={muteAudio ? "default" : "outline"}
                    className="h-8 flex-1 px-2 text-xs"
                    onClick={() => setMuteAudio(true)}
                  >
                    <VolumeX className="size-3.5" />
                    静音
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="stitch-transition"
                  className="text-xs text-muted-foreground"
                >
                  镜头转场
                </Label>
                <Select
                  value={transition}
                  onValueChange={(value) => {
                    if (value) setTransition(value as StitchTransition);
                  }}
                >
                  <SelectTrigger
                    id="stitch-transition"
                    className="h-8 w-full bg-background text-xs"
                  >
                    <SelectValue>{TRANSITION_LABELS[transition]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fade" className="text-xs">
                      {TRANSITION_LABELS.fade}
                    </SelectItem>
                    <SelectItem value="none" className="text-xs">
                      {TRANSITION_LABELS.none}
                    </SelectItem>
                    <SelectItem value="fadeblack" className="text-xs">
                      {TRANSITION_LABELS.fadeblack}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">字幕选项</Label>
                <label className="flex h-8 cursor-pointer items-center gap-2 rounded-md border bg-background px-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={burnSubtitles}
                    onChange={(e) => {
                      setBurnSubtitles(e.target.checked);
                      setRightTab("preview");
                    }}
                    className="size-3.5 accent-primary"
                  />
                  <span>烧录硬字幕</span>
                </label>
              </div>
            </div>

            {burnSubtitles && (
              <SubtitleStyleControls
                value={subtitleStyle}
                onChange={handleSubtitleStyleChange}
              />
            )}

            <StitchShotSubtitleList
              shots={orderedShots}
              subtitles={subtitles}
              selectedShotId={selectedShotId}
              activeVideoByShotId={activeVideoByShotId}
              excludedShotIds={excludedShotIds}
              onToggleIncludeShot={(shotId, include) =>
                setExcludedShotIds((prev) => {
                  const next = new Set(prev);
                  if (include) next.delete(shotId);
                  else next.add(shotId);
                  return next;
                })
              }
              textModelConfigured={textModelConfigured}
              generatingSubtitles={generatingSubtitles}
              refiningShotId={refiningShotId}
              onSelectShot={handleSelectShot}
              onSubtitleChange={(shotId, value) =>
                setSubtitles((prev) => ({ ...prev, [shotId]: value }))
              }
              onGenerateAll={() => void handleGenerateSubtitles()}
              onRefineShot={(shotId) => void handleRefineSingleSubtitle(shotId)}
            />

            {error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {error}
              </div>
            )}
          </div>

          {/* Right column: tabbed Live Subtitle Preview / Latest Stitched Export */}
          <StitchExportPreviewPane
            episodeName={episode.name}
            rightTab={rightTab}
            onRightTabChange={setRightTab}
            orderedShots={orderedShots}
            selectedShotId={selectedShotId}
            onSelectShotId={handleSelectShot}
            subtitles={subtitles}
            activeVideoByShotId={activeVideoByShotId}
            burnSubtitles={burnSubtitles}
            subtitleStyle={subtitleStyle}
            defaultWidth={defaultWidth}
            defaultHeight={defaultHeight}
            exportInfo={exportInfo}
          />
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            关闭
          </Button>
          <Button
            type="button"
            disabled={stitching || readyCount === 0}
            onClick={() => void handleStitch()}
          >
            {stitching ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>正在合成…</span>
              </>
            ) : (
              <>
                <Film className="size-4" />
                <span>开始合成 ({readyCount} 镜)</span>
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
