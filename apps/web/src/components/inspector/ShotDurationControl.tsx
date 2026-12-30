import { useEffect, useState, type ReactNode } from "react";
import {
  alignH3Frames,
  durationSecToFrames,
  framesToDurationSec,
} from "@storyloom/shared";
import { AlertTriangle, Clock, RotateCcw, Settings2 } from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const DURATION_PRESETS_SEC = [4, 5, 6, 7, 8, 10] as const;
const SOFT_MAX_DURATION_SEC = 10;

interface ShotDurationControlProps {
  shotId: string;
  /** Optional section title (defaults to "视频时长与帧数"). */
  title?: string;
  /** Explicit per-shot frame override, or null/undefined when inheriting episode default. */
  shotLength: number | null | undefined;
  /** Inherited episode/project default length (frames). */
  inheritedLength: number;
  fps: number;
  /** Optional resolved video dimensions to display in a combined spec row. */
  width?: number;
  height?: number;
  onInspectEpisode?: () => void;
  /** Optional extra notice rendered inside the card footer (e.g. duration drift warning). */
  footerNotice?: ReactNode;
  onChangeLength: (length: number | null) => void;
}

function formatSec(sec: number): string {
  const rounded = Math.round(sec * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function ShotDurationControl({
  shotId,
  title = "视频时长与帧数",
  shotLength,
  inheritedLength,
  fps,
  width,
  height,
  onInspectEpisode,
  footerNotice,
  onChangeLength,
}: ShotDurationControlProps) {
  const safeFps = fps > 0 ? fps : 24;
  const effectiveLength = shotLength ?? inheritedLength;
  const isOverridden = shotLength != null;

  const [secStr, setSecStr] = useState(() =>
    formatSec(framesToDurationSec(effectiveLength, safeFps))
  );
  const [framesStr, setFramesStr] = useState(() =>
    shotLength != null ? String(shotLength) : ""
  );

  useEffect(() => {
    const nextLength = shotLength ?? inheritedLength;
    setSecStr(formatSec(framesToDurationSec(nextLength, safeFps)));
    setFramesStr(shotLength != null ? String(shotLength) : "");
  }, [shotId, shotLength, inheritedLength, safeFps]);

  const previewLength = (() => {
    const parsedFrames = Number.parseInt(framesStr.trim(), 10);
    if (framesStr.trim() !== "" && Number.isFinite(parsedFrames) && parsedFrames > 0) {
      return parsedFrames;
    }
    const parsedSec = Number.parseFloat(secStr.trim());
    if (secStr.trim() !== "" && Number.isFinite(parsedSec) && parsedSec > 0) {
      return durationSecToFrames(parsedSec, safeFps);
    }
    return inheritedLength;
  })();

  const plannedSec = previewLength / safeFps;
  const alignedFrames = alignH3Frames(previewLength);
  const alignedSec = alignedFrames / safeFps;
  const inheritedSec = framesToDurationSec(inheritedLength, safeFps);
  const overSoftLimit = plannedSec > SOFT_MAX_DURATION_SEC + 0.05;

  const applyFrames = (nextFrames: number) => {
    const clamped = Math.max(16, Math.round(nextFrames));
    setFramesStr(String(clamped));
    setSecStr(formatSec(framesToDurationSec(clamped, safeFps)));
    if (clamped !== (shotLength ?? null)) {
      onChangeLength(clamped);
    }
  };

  const applyPresetSec = (sec: number) => {
    const nextFrames = durationSecToFrames(sec, safeFps);
    setSecStr(formatSec(sec));
    setFramesStr(String(nextFrames));
    if (nextFrames !== (shotLength ?? null)) {
      onChangeLength(nextFrames);
    }
  };

  const handleSecChange = (val: string) => {
    setSecStr(val);
    const parsed = Number.parseFloat(val);
    if (Number.isFinite(parsed) && parsed > 0) {
      setFramesStr(String(durationSecToFrames(parsed, safeFps)));
    }
  };

  const commitSec = () => {
    const trimmed = secStr.trim();
    if (!trimmed) {
      resetToInherited();
      return;
    }
    const parsed = Number.parseFloat(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setSecStr(formatSec(framesToDurationSec(effectiveLength, safeFps)));
      setFramesStr(shotLength != null ? String(shotLength) : "");
      return;
    }
    applyFrames(durationSecToFrames(parsed, safeFps));
  };

  const handleFramesChange = (val: string) => {
    setFramesStr(val);
    const trimmed = val.trim();
    if (!trimmed) {
      setSecStr(formatSec(inheritedSec));
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      setSecStr(formatSec(framesToDurationSec(parsed, safeFps)));
    }
  };

  const commitFrames = () => {
    const trimmed = framesStr.trim();
    if (!trimmed) {
      resetToInherited();
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setFramesStr(shotLength != null ? String(shotLength) : "");
      setSecStr(formatSec(framesToDurationSec(effectiveLength, safeFps)));
      return;
    }
    applyFrames(parsed);
  };

  const resetToInherited = () => {
    setFramesStr("");
    setSecStr(formatSec(inheritedSec));
    if (shotLength != null) {
      onChangeLength(null);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="flex items-center gap-1.5 text-xs font-medium">
          <Clock className="size-3.5 text-primary" />
          {title}
        </Label>
        {isOverridden ? (
          <button
            type="button"
            onClick={resetToInherited}
            title={`清除单镜覆盖，恢复继承分集默认 ${inheritedLength}f（约 ${formatSec(inheritedSec)}s）`}
            className="flex items-center gap-1 text-[11px] text-primary hover:underline"
          >
            <RotateCcw className="size-3" />
            恢复默认 ({formatSec(inheritedSec)}s)
          </button>
        ) : (
          <span className="text-[11px] text-muted-foreground">
            继承分集默认
          </span>
        )}
      </div>

      {width && height ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background/70 px-2 py-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <AspectRatioBadge
              target={{ width, height }}
              showDimensions
              className="text-foreground"
            />
            <span className="text-border">·</span>
            <span className="font-mono tabular-nums">{safeFps}fps</span>
            <span className="text-border">·</span>
            <span
              className="font-mono tabular-nums text-foreground/85"
              title={`设定 ${previewLength}f → H3 实际渲染 ${alignedFrames}f`}
            >
              约 {formatSec(alignedSec)}s ({alignedFrames}f)
            </span>
          </div>
          {onInspectEpisode && (
            <button
              type="button"
              onClick={onInspectEpisode}
              className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
            >
              <Settings2 className="size-3" />
              改分集画幅
            </button>
          )}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-1">
        {DURATION_PRESETS_SEC.map((presetSec) => {
          const presetFrames = durationSecToFrames(presetSec, safeFps);
          const isActive = previewLength === presetFrames;
          return (
            <button
              key={presetSec}
              type="button"
              onClick={() => applyPresetSec(presetSec)}
              className={cn(
                "rounded-md border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors",
                isActive
                  ? "border-primary bg-primary/12 font-semibold text-primary"
                  : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
              )}
            >
              {presetSec}s
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[11px] text-muted-foreground">时长（秒）</Label>
          <div className="relative">
            <Input
              type="number"
              step="0.5"
              min="1"
              value={secStr}
              onChange={(e) => handleSecChange(e.target.value)}
              onBlur={commitSec}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className="h-8 bg-background pr-6 font-mono text-xs tabular-nums"
            />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[11px] text-muted-foreground">
              s
            </span>
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-[11px] text-muted-foreground">
            帧数 (length)
          </Label>
          <div className="relative">
            <Input
              type="number"
              step="1"
              min="16"
              value={framesStr}
              placeholder={`继承 ${inheritedLength}`}
              onChange={(e) => handleFramesChange(e.target.value)}
              onBlur={commitFrames}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className="h-8 bg-background pr-6 font-mono text-xs tabular-nums"
            />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[11px] text-muted-foreground">
              f
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
        <span className="font-mono tabular-nums">
          {previewLength}f ÷ {safeFps}fps = {formatSec(plannedSec)}s
        </span>
        <span
          className="font-mono tabular-nums text-foreground/80"
          title="MiniMax H3 渲染时会自动对齐到 17×k + 5 档位"
        >
          H3 实际 {alignedFrames}f · {formatSec(alignedSec)}s
        </span>
      </div>

      {overSoftLimit && (
        <p className="flex items-start gap-1.5 rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-800 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            超过 10 秒可能增加显存压力或降低动作稳定性（仍可直接保存生成）。
          </span>
        </p>
      )}

      {footerNotice}
    </div>
  );
}
