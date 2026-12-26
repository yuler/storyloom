import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_SUBTITLE_STYLE,
  isGenerationDiscarded,
  SUBTITLE_STYLE_PRESETS,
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
  Download,
  Eye,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, type EpisodeDetail } from "@/lib/api";
import { StitchShotSubtitleList } from "./StitchShotSubtitleList";
import { SubtitleLivePreview } from "./SubtitleLivePreview";
import { SubtitleStyleControls } from "./SubtitleStyleControls";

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
  const orderedShots = useMemo<Shot[]>(() => {
    const sorted = [...episode.shots].sort(
      (a, b) =>
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
        a.createdAt.localeCompare(b.createdAt)
    );
    const sbShots = episode.storyboard?.shots;
    if (!sbShots || sbShots.length === 0) return sorted;

    const byId = new Map(sorted.map((s) => [s.id, s]));
    const ordered: Shot[] = [];
    const seen = new Set<string>();
    for (const sb of [...sbShots].sort((a, b) => a.order - b.order)) {
      if (sb.syncedShotId) {
        const row = byId.get(sb.syncedShotId);
        if (row && !seen.has(row.id)) {
          ordered.push(row);
          seen.add(row.id);
        }
      }
    }
    for (const row of sorted) {
      if (!seen.has(row.id)) {
        ordered.push(row);
        seen.add(row.id);
      }
    }
    return ordered;
  }, [episode.shots, episode.storyboard]);

  const activeVideoByShotId = useMemo(() => {
    const shotNodeToShotId = new Map<string, string>();
    const videoNodeActiveVersion = new Map<string, string>();
    for (const node of episode.canvas?.nodes ?? []) {
      if (node.type === "shot" && typeof node.data?.shotId === "string") {
        shotNodeToShotId.set(node.id, node.data.shotId);
      } else if (
        node.type === "video" &&
        typeof node.data?.activeVersionId === "string" &&
        node.data.activeVersionId.trim()
      ) {
        videoNodeActiveVersion.set(node.id, node.data.activeVersionId);
      }
    }
    const activeVersionByShot = new Map<string, string>();
    for (const edge of episode.canvas?.edges ?? []) {
      const shotId = shotNodeToShotId.get(edge.source);
      const versionId = videoNodeActiveVersion.get(edge.target);
      if (shotId && versionId) {
        activeVersionByShot.set(shotId, versionId);
      }
    }

    const doneByShot = new Map<string, GenerationView[]>();
    for (const g of generations) {
      if (g.status === "done" && g.assetUrl && !isGenerationDiscarded(g)) {
        const list = doneByShot.get(g.shotId) ?? [];
        list.push(g);
        doneByShot.set(g.shotId, list);
      }
    }

    const chosenMap = new Map<string, GenerationView>();
    for (const [shotId, list] of doneByShot.entries()) {
      const sortedList = [...list].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
      const activeId = activeVersionByShot.get(shotId);
      const chosen =
        (activeId ? sortedList.find((g) => g.id === activeId) : undefined) ??
        sortedList[sortedList.length - 1];
      if (chosen) chosenMap.set(shotId, chosen);
    }
    return chosenMap;
  }, [episode.canvas, generations]);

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

  const reviewWarningSummary = useMemo(() => {
    let needsRerun = 0;
    let pending = 0;
    let unreviewed = 0;
    for (const s of includedReadyShots) {
      const st = s.reviewStatus ?? "unreviewed";
      if (st === "needs_rerun") needsRerun += 1;
      else if (st === "pending") pending += 1;
      else if (st === "unreviewed") unreviewed += 1;
    }
    const parts: string[] = [];
    if (needsRerun > 0) parts.push(`${needsRerun} 镜待重跑`);
    if (pending > 0) parts.push(`${pending} 镜待定`);
    if (unreviewed > 0) parts.push(`${unreviewed} 镜未审`);
    return parts.join("、");
  }, [includedReadyShots]);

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
          <div className="flex min-h-0 flex-col gap-2.5 rounded-lg border bg-card p-3">
            <Tabs
              value={rightTab}
              onValueChange={(val) => {
                if (val === "preview" || val === "export") setRightTab(val);
              }}
              className="flex min-h-0 flex-1 flex-col gap-2.5"
            >
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="preview" className="gap-1.5 text-xs">
                  <Eye className="size-3.5" />
                  <span>字幕预览</span>
                </TabsTrigger>
                <TabsTrigger
                  value="export"
                  disabled={!exportInfo}
                  className="gap-1.5 text-xs"
                >
                  <Film className="size-3.5" />
                  <span>最新成片</span>
                  {exportInfo && (
                    <Badge
                      variant="secondary"
                      className="ml-0.5 h-4 px-1 text-[10px] font-normal"
                    >
                      {exportInfo.durationSec.toFixed(1)}s
                    </Badge>
                  )}
                </TabsTrigger>
              </TabsList>

              <TabsContent
                value="preview"
                className="mt-0 flex min-h-0 flex-1 flex-col"
              >
                <SubtitleLivePreview
                  shots={orderedShots}
                  selectedShotId={selectedShotId}
                  onSelectShotId={handleSelectShot}
                  subtitles={subtitles}
                  activeVideoByShotId={activeVideoByShotId}
                  burnSubtitles={burnSubtitles}
                  subtitleStyle={subtitleStyle}
                  defaultWidth={defaultWidth}
                  defaultHeight={defaultHeight}
                />
              </TabsContent>

              <TabsContent
                value="export"
                className="mt-0 flex min-h-0 flex-1 flex-col gap-2"
              >
                {exportInfo ? (
                  <>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <Badge variant="outline">{exportInfo.clipCount} 镜</Badge>
                      <Badge variant="outline">
                        {exportInfo.durationSec.toFixed(1)}s
                      </Badge>
                      <Badge variant="outline">
                        {exportInfo.muteAudio ? "静音" : "含原声"}
                      </Badge>
                      {exportInfo.burnSubtitles && (
                        <Badge variant="outline">
                          {exportInfo.subtitleStyle
                            ? SUBTITLE_STYLE_PRESETS[
                                exportInfo.subtitleStyle.preset
                              ].label
                            : "含硬字幕"}
                        </Badge>
                      )}
                    </div>
                    <div className="flex min-h-[300px] flex-1 items-center justify-center overflow-hidden rounded-lg border bg-black">
                      <video
                        key={exportInfo.videoAssetId}
                        src={exportInfo.videoUrl}
                        controls
                        className="max-h-full max-w-full"
                      />
                    </div>
                  </>
                ) : (
                  <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
                    尚未合成成片
                  </div>
                )}
              </TabsContent>
            </Tabs>

            {/* Persistent download bar when an export exists */}
            {exportInfo && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs">
                <span className="text-muted-foreground">
                  最新成片 · {exportInfo.clipCount} 镜 /{" "}
                  {exportInfo.durationSec.toFixed(1)}s
                </span>
                <div className="flex items-center gap-1.5">
                  {exportInfo.srtUrl && (
                    <a
                      href={exportInfo.srtUrl}
                      download={`${episode.name}.srt`}
                      className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-muted"
                    >
                      <Download className="size-3" />
                      下载 SRT
                    </a>
                  )}
                  <a
                    href={exportInfo.videoUrl}
                    download={`${episode.name}-stitched.mp4`}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-xs text-primary-foreground hover:bg-primary/90"
                  >
                    <Download className="size-3" />
                    下载 MP4
                  </a>
                </div>
              </div>
            )}
          </div>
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
