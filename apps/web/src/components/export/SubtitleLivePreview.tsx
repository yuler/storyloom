import { useEffect, useMemo, useRef, useState } from "react";
import {
  computeSubtitleLayout,
  parseShotSubtitles,
  wrapSubtitleText,
  type GenerationView,
  type Shot,
  type SubtitleStyle,
} from "@storyloom/shared";
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const SAMPLE_SUBTITLE_TEXT =
  "这是示例字幕，拖动左侧参数即可实时预览字号、样式与底部边距。";

interface SubtitleLivePreviewProps {
  shots: Shot[];
  selectedShotId: string | null;
  onSelectShotId: (shotId: string) => void;
  subtitles: Record<string, string>;
  activeVideoByShotId: Map<string, GenerationView>;
  burnSubtitles: boolean;
  subtitleStyle: SubtitleStyle;
  defaultWidth: number;
  defaultHeight: number;
}

export function SubtitleLivePreview({
  shots,
  selectedShotId,
  onSelectShotId,
  subtitles,
  activeVideoByShotId,
  burnSubtitles,
  subtitleStyle,
  defaultWidth,
  defaultHeight,
}: SubtitleLivePreviewProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [viewportSize, setViewportSize] = useState({ width: 320, height: 380 });
  const [videoMeta, setVideoMeta] = useState<{
    width: number;
    height: number;
    duration: number;
  } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  const selectedIndex = useMemo(() => {
    if (shots.length === 0) return -1;
    const idx = shots.findIndex((s) => s.id === selectedShotId);
    return idx >= 0 ? idx : 0;
  }, [shots, selectedShotId]);

  const currentShot = selectedIndex >= 0 ? shots[selectedIndex] : null;
  const activeGen = currentShot
    ? activeVideoByShotId.get(currentShot.id) ?? null
    : null;
  const videoUrl = activeGen?.assetUrl ?? null;

  // Reset playback state when switching shot / video source
  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setVideoMeta(null);
  }, [currentShot?.id, videoUrl]);

  // Track viewport size to fit any aspect ratio without distortion
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const videoWidth = videoMeta?.width ?? defaultWidth;
  const videoHeight = videoMeta?.height ?? defaultHeight;
  const durationSec = videoMeta?.duration ?? 4;

  // Fit video frame cleanly inside viewport box
  const stageSize = useMemo(() => {
    const pad = 16;
    const maxW = Math.max(80, viewportSize.width - pad);
    const maxH = Math.max(80, viewportSize.height - pad);
    const aspect = videoWidth / Math.max(1, videoHeight);
    let width = maxW;
    let height = width / aspect;
    if (height > maxH) {
      height = maxH;
      width = height * aspect;
    }
    return {
      width: Math.max(60, Math.floor(width)),
      height: Math.max(60, Math.floor(height)),
    };
  }, [viewportSize, videoWidth, videoHeight]);

  const scale = stageSize.width / Math.max(1, videoWidth);
  const layout = useMemo(
    () => computeSubtitleLayout(videoWidth, videoHeight, subtitleStyle),
    [videoWidth, videoHeight, subtitleStyle]
  );

  // Resolve displayed subtitle text (syncs with playback time for multi-line cues)
  const rawSubtitle = currentShot ? (subtitles[currentShot.id] ?? "").trim() : "";
  const cues = useMemo(
    () => (rawSubtitle ? parseShotSubtitles(rawSubtitle, durationSec) : []),
    [rawSubtitle, durationSec]
  );

  const { displayText, isSample } = useMemo(() => {
    if (cues.length === 0) {
      return { displayText: SAMPLE_SUBTITLE_TEXT, isSample: true };
    }
    const activeCue = cues.find(
      (c) => currentTime >= c.startSec && currentTime <= c.endSec
    );
    if (activeCue) {
      return { displayText: activeCue.text, isSample: false };
    }
    // When paused (or before first cue starts), show the nearest cue so style edits stay visible
    if (!playing) {
      const nextOrLast =
        cues.find((c) => c.startSec >= currentTime) ?? cues[cues.length - 1];
      return { displayText: nextOrLast.text, isSample: false };
    }
    return { displayText: "", isSample: false };
  }, [cues, currentTime, playing]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  };

  const handleSeek = (nextSec: number) => {
    setCurrentTime(nextSec);
    if (videoRef.current) {
      videoRef.current.currentTime = nextSec;
    }
  };

  const handleStepShot = (delta: number) => {
    if (shots.length === 0) return;
    const nextIdx = (selectedIndex + delta + shots.length) % shots.length;
    onSelectShotId(shots[nextIdx].id);
  };

  const wrappedDisplayText = useMemo(
    () =>
      displayText
        ? wrapSubtitleText(displayText, layout.maxCharsPerLine)
        : "",
    [displayText, layout.maxCharsPerLine]
  );

  const fontSizePx = Math.max(8, layout.fontSize * scale);
  const outlinePx = layout.outline * scale;
  const shadowPx = layout.shadow * scale;
  const marginVPx = layout.marginV * scale;
  const marginHPx = layout.marginH * scale;
  const boxPadX = layout.boxPaddingX * scale;
  const boxPadY = layout.boxPaddingY * scale;
  const p = layout.presetConfig;

  const textShadow = (() => {
    if (!p.cssShadowColor) return undefined;
    if (p.cssOutlineColor) {
      const offset = Math.max(0.75, shadowPx);
      return `${offset.toFixed(2)}px ${offset.toFixed(2)}px ${(offset * 1.4).toFixed(2)}px ${p.cssShadowColor}`;
    }
    // Soft shadow preset (no hard stroke)
    const blur = Math.max(2, shadowPx * 2.4);
    const offsetY = Math.max(1, shadowPx * 0.9);
    return `0 ${offsetY.toFixed(2)}px ${blur.toFixed(2)}px ${p.cssShadowColor}, 0 0 ${(blur * 0.6).toFixed(2)}px ${p.cssShadowColor}`;
  })();

  return (
    <div className="flex h-full flex-col gap-2">
      {/* Preview header: shot selector + resolution telemetry */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-6"
            disabled={shots.length <= 1}
            onClick={() => handleStepShot(-1)}
            title="上一镜"
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <span className="max-w-[160px] truncate px-1 font-medium">
            {currentShot
              ? `镜 ${selectedIndex + 1} · ${currentShot.name}`
              : "暂无分镜"}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-6"
            disabled={shots.length <= 1}
            onClick={() => handleStepShot(1)}
            title="下一镜"
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
          <span>
            {videoWidth}×{videoHeight}
          </span>
          <span>·</span>
          <span>字号 {layout.fontSize}px</span>
          {isSample && burnSubtitles && (
            <Badge variant="secondary" className="h-4 px-1 text-[10px]">
              示例文案
            </Badge>
          )}
        </div>
      </div>

      {/* Stage viewport */}
      <div
        ref={viewportRef}
        className="relative flex min-h-[300px] flex-1 items-center justify-center overflow-hidden rounded-lg border bg-zinc-950"
      >
        <div
          className="relative overflow-hidden bg-zinc-900 shadow-lg ring-1 ring-white/10"
          style={{
            width: stageSize.width,
            height: stageSize.height,
          }}
        >
          {videoUrl ? (
            <video
              key={videoUrl}
              ref={videoRef}
              src={videoUrl}
              muted={muted}
              playsInline
              preload="metadata"
              onClick={togglePlay}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setVideoMeta({
                  width: v.videoWidth || defaultWidth,
                  height: v.videoHeight || defaultHeight,
                  duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 4,
                });
              }}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              className="size-full cursor-pointer object-contain"
            />
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-1.5 bg-gradient-to-b from-zinc-800 via-zinc-900 to-zinc-950 p-4 text-center text-zinc-400">
              <Film className="size-7 opacity-40" />
              <span className="text-xs">本镜暂无已出片视频</span>
              <span className="text-[11px] text-zinc-500">
                按分集默认画幅 ({videoWidth}×{videoHeight}) 预览字幕比例
              </span>
            </div>
          )}

          {/* Subtitle overlay */}
          {burnSubtitles && wrappedDisplayText && (
            <div
              className="pointer-events-none absolute inset-x-0 flex justify-center"
              style={{
                bottom: marginVPx,
                paddingLeft: marginHPx,
                paddingRight: marginHPx,
              }}
            >
              <div
                className="max-w-full whitespace-pre-wrap break-words text-center"
                style={{
                  fontFamily:
                    '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif',
                  fontSize: fontSizePx,
                  lineHeight: 1.32,
                  fontWeight: p.bold ? 700 : 500,
                  color: p.cssColor,
                  backgroundColor: p.cssBoxBg ?? "transparent",
                  padding: p.cssBoxBg
                    ? `${boxPadY.toFixed(1)}px ${boxPadX.toFixed(1)}px`
                    : undefined,
                  borderRadius: p.cssBoxBg
                    ? `${Math.max(2, fontSizePx * 0.14).toFixed(1)}px`
                    : undefined,
                  WebkitTextStroke:
                    p.cssOutlineColor && outlinePx > 0
                      ? `${(outlinePx * 2).toFixed(2)}px ${p.cssOutlineColor}`
                      : undefined,
                  paintOrder:
                    p.cssOutlineColor && outlinePx > 0
                      ? "stroke fill"
                      : undefined,
                  textShadow,
                }}
              >
                {wrappedDisplayText}
              </div>
            </div>
          )}

          {!burnSubtitles && (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
              <span className="rounded-full bg-black/70 px-2.5 py-0.5 text-[11px] text-zinc-300">
                已关闭硬字幕烧录（仅导出外挂 SRT）
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Unobstructed playback controls below frame */}
      <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6 shrink-0"
          disabled={!videoUrl}
          onClick={togglePlay}
          title={playing ? "暂停" : "播放预览"}
        >
          {playing ? (
            <Pause className="size-3.5" />
          ) : (
            <Play className="size-3.5" />
          )}
        </Button>
        <input
          type="range"
          min={0}
          max={Math.max(0.1, durationSec)}
          step={0.05}
          value={Math.min(currentTime, durationSec)}
          disabled={!videoUrl}
          onChange={(e) => handleSeek(Number(e.target.value))}
          className="h-1.5 flex-1 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-40"
        />
        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
          {currentTime.toFixed(1)}s / {durationSec.toFixed(1)}s
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6 shrink-0"
          disabled={!videoUrl}
          onClick={() => setMuted((m) => !m)}
          title={muted ? "取消静音" : "静音"}
        >
          {muted ? (
            <VolumeX className="size-3.5" />
          ) : (
            <Volume2 className="size-3.5" />
          )}
        </Button>
      </div>
    </div>
  );
}
