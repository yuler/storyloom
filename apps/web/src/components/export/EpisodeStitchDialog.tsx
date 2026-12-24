import { useEffect, useMemo, useState } from "react";
import type {
  EpisodeExport,
  GenerationView,
  Shot,
  StitchTransition,
} from "@storyloom/shared";
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Sparkles,
  Volume2,
  VolumeX,
  AlertCircle,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const TRANSITION_LABELS: Record<StitchTransition, string> = {
  fade: "淡入淡出 (0.35s)",
  none: "无转场直切",
  fadeblack: "黑场过渡 (0.35s)",
};
import { api, type EpisodeDetail } from "@/lib/api";

interface EpisodeStitchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  episode: EpisodeDetail;
  generations: GenerationView[];
  textModelConfigured: boolean;
  onStitched: () => void;
}

export function EpisodeStitchDialog({
  open,
  onOpenChange,
  episode,
  generations,
  textModelConfigured,
  onStitched,
}: EpisodeStitchDialogProps) {
  const orderedShots = useMemo<Shot[]>(() => {
    return [...episode.shots].sort(
      (a, b) =>
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
        a.createdAt.localeCompare(b.createdAt)
    );
  }, [episode.shots]);

  const doneByShotId = useMemo(() => {
    const map = new Map<string, GenerationView[]>();
    for (const g of generations) {
      if (g.status === "done" && g.assetUrl) {
        const list = map.get(g.shotId) ?? [];
        list.push(g);
        map.set(g.shotId, list);
      }
    }
    return map;
  }, [generations]);

  const readyCount = useMemo(
    () => orderedShots.filter((s) => (doneByShotId.get(s.id)?.length ?? 0) > 0).length,
    [orderedShots, doneByShotId]
  );

  const [subtitles, setSubtitles] = useState<Record<string, string>>({});
  const [muteAudio, setMuteAudio] = useState(false);
  const [transition, setTransition] = useState<StitchTransition>("fade");
  const [burnSubtitles, setBurnSubtitles] = useState(true);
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
    setExportInfo(episode.lastExport ?? null);
    setError(null);
  }, [open, episode.id, episode.shots, episode.lastExport]);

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
        muteAudio,
        transition,
        transitionSec: transition === "none" ? 0 : 0.35,
        burnSubtitles,
        subtitles,
      });
      setExportInfo(res.exportInfo);
      onStitched();
    } catch (err) {
      setError(err instanceof Error ? err.message : "视频合成失败");
    } finally {
      setStitching(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Film className="size-4 text-primary" />
            <span>合成成片 · {episode.name}</span>
            <Badge variant="secondary" className="ml-1 font-normal">
              {readyCount} / {orderedShots.length} 镜已出片
            </Badge>
          </DialogTitle>
          <DialogDescription>
            使用本机 ffmpeg 按分镜顺序拼接已完成视频，支持原声或静音合成，并可烧录硬字幕与导出 SRT。
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          {/* Options row */}
          <div className="grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">音轨模式</Label>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={!muteAudio ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setMuteAudio(false)}
                >
                  <Volume2 className="size-3.5" />
                  保留原声
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={muteAudio ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setMuteAudio(true)}
                >
                  <VolumeX className="size-3.5" />
                  静音合成
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stitch-transition" className="text-xs text-muted-foreground">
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
                  onChange={(e) => setBurnSubtitles(e.target.checked)}
                  className="size-3.5 accent-primary"
                />
                <span>烧录硬字幕（白字黑描边）</span>
              </label>
            </div>
          </div>

          {/* Per-shot subtitle list */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium">
                分镜顺序与字幕（共 {orderedShots.length} 镜）
              </Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  generatingSubtitles ||
                  !textModelConfigured ||
                  orderedShots.length === 0
                }
                title={
                  textModelConfigured
                    ? "根据故事梗概与各镜动作，用 AI 生成台词字幕草案（长镜支持 [0.2-3.8] 时间戳）"
                    : "未配置文本模型 API Key"
                }
                onClick={() => void handleGenerateSubtitles()}
              >
                {generatingSubtitles ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Sparkles className="size-3.5 text-primary" />
                )}
                <span>AI 生成字幕</span>
              </Button>
            </div>

            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border p-2">
              {orderedShots.map((shot, idx) => {
                const done = (doneByShotId.get(shot.id)?.length ?? 0) > 0;
                return (
                  <div
                    key={shot.id}
                    className="flex items-center gap-2 rounded-md bg-muted/20 px-2 py-1.5"
                  >
                    <span className="w-6 shrink-0 text-center text-xs text-muted-foreground tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="w-32 shrink-0 truncate text-xs font-medium" title={shot.name}>
                      {shot.name}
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
                      onChange={(e) =>
                        setSubtitles((prev) => ({
                          ...prev,
                          [shot.id]: e.target.value,
                        }))
                      }
                      placeholder="本镜字幕（长镜可多行带时间戳：[0.2-3.8] 第一句）"
                      className="min-h-7 flex-1 py-1 text-xs leading-snug"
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
                      onClick={() => void handleRefineSingleSubtitle(shot.id)}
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

          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          {/* Latest stitched output preview */}
          {exportInfo && (
            <div className="space-y-2 rounded-lg border bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium">最新成片</span>
                  <Badge variant="outline">{exportInfo.clipCount} 镜</Badge>
                  <Badge variant="outline">{exportInfo.durationSec.toFixed(1)}s</Badge>
                  <Badge variant="outline">
                    {exportInfo.muteAudio ? "静音" : "含原声"}
                  </Badge>
                  {exportInfo.burnSubtitles && (
                    <Badge variant="outline">含硬字幕</Badge>
                  )}
                </div>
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
              <video
                key={exportInfo.videoAssetId}
                src={exportInfo.videoUrl}
                controls
                className="max-h-64 w-full rounded-md bg-black"
              />
            </div>
          )}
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
