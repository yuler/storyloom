import {
  DEFAULT_SUBTITLE_STYLE,
  SUBTITLE_FONT_SCALE_MAX,
  SUBTITLE_FONT_SCALE_MIN,
  SUBTITLE_FONT_SCALE_PRESETS,
  SUBTITLE_MARGIN_BOTTOM_MAX,
  SUBTITLE_MARGIN_BOTTOM_MIN,
  SUBTITLE_MARGIN_PRESETS,
  SUBTITLE_STYLE_PRESETS,
  type SubtitleStyle,
  type SubtitleStylePreset,
} from "@storyloom/shared";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const PRESET_ORDER: SubtitleStylePreset[] = [
  "classic",
  "warm_yellow",
  "dark_box",
  "soft_shadow",
];

interface SubtitleStyleControlsProps {
  value: SubtitleStyle;
  onChange: (next: SubtitleStyle) => void;
}

function subtitlePreviewStyle(
  cfg: (typeof SUBTITLE_STYLE_PRESETS)[SubtitleStylePreset]
) {
  return {
    color: cfg.cssColor,
    backgroundColor: cfg.cssBoxBg ?? "transparent",
    padding: cfg.cssBoxBg ? "1px 4px" : undefined,
    borderRadius: cfg.cssBoxBg ? "3px" : undefined,
    WebkitTextStroke: cfg.cssOutlineColor
      ? `1.5px ${cfg.cssOutlineColor}`
      : undefined,
    paintOrder: cfg.cssOutlineColor ? ("stroke fill" as const) : undefined,
    textShadow: cfg.cssShadowColor
      ? cfg.cssOutlineColor
        ? `0 1px 2px ${cfg.cssShadowColor}`
        : `0 1px 4px ${cfg.cssShadowColor}, 0 0 2px ${cfg.cssShadowColor}`
      : undefined,
  };
}

export function SubtitleStyleControls({
  value,
  onChange,
}: SubtitleStyleControlsProps) {
  const isDefault =
    value.preset === DEFAULT_SUBTITLE_STYLE.preset &&
    Math.abs(value.fontScale - DEFAULT_SUBTITLE_STYLE.fontScale) < 0.005 &&
    Math.abs(value.marginBottomPct - DEFAULT_SUBTITLE_STYLE.marginBottomPct) <
      0.05;

  const update = (patch: Partial<SubtitleStyle>) => {
    onChange({ ...value, ...patch });
  };

  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs font-medium">字幕样式</Label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isDefault}
          tabIndex={isDefault ? -1 : 0}
          aria-hidden={isDefault}
          className={cn(
            "h-6 gap-1 px-1.5 text-[11px] text-muted-foreground transition-opacity",
            isDefault ? "pointer-events-none opacity-0" : "opacity-100"
          )}
          onClick={() => onChange({ ...DEFAULT_SUBTITLE_STYLE })}
        >
          <RotateCcw className="size-3" />
          恢复默认
        </Button>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {PRESET_ORDER.map((presetKey) => {
          const cfg = SUBTITLE_STYLE_PRESETS[presetKey];
          const active = value.preset === presetKey;
          return (
            <Button
              key={presetKey}
              type="button"
              size="sm"
              variant={active ? "default" : "outline"}
              onClick={() => update({ preset: presetKey })}
              className="h-8 w-full min-w-0 gap-1 px-1.5 text-xs"
            >
              <span
                className="inline-flex h-4 min-w-6 shrink-0 items-center justify-center rounded bg-zinc-800 px-1 text-[10px] font-medium leading-none"
                style={subtitlePreviewStyle(cfg)}
              >
                Aa
              </span>
              <span className="truncate">{cfg.label}</span>
            </Button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <Label
          htmlFor="subtitle-font-scale"
          className="w-14 shrink-0 text-xs text-muted-foreground"
        >
          字号大小
        </Label>
        <div className="flex shrink-0 gap-1.5">
          {SUBTITLE_FONT_SCALE_PRESETS.map((p) => {
            const active = Math.abs(value.fontScale - p.value) < 0.025;
            return (
              <Button
                key={p.id}
                type="button"
                size="sm"
                variant={active ? "default" : "outline"}
                className="h-7 px-2 text-xs"
                onClick={() => update({ fontScale: p.value })}
              >
                {p.label}
              </Button>
            );
          })}
        </div>
        <input
          id="subtitle-font-scale"
          type="range"
          min={SUBTITLE_FONT_SCALE_MIN}
          max={SUBTITLE_FONT_SCALE_MAX}
          step={0.05}
          value={value.fontScale}
          onChange={(e) =>
            update({ fontScale: Number(Number(e.target.value).toFixed(2)) })
          }
          className="h-1.5 min-w-0 flex-1 cursor-pointer accent-primary"
        />
        <span className="w-9 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">
          {Math.round(value.fontScale * 100)}%
        </span>
      </div>

      <div className="flex items-center gap-2">
        <Label
          htmlFor="subtitle-margin-bottom"
          className="w-14 shrink-0 text-xs text-muted-foreground"
        >
          底部边距
        </Label>
        <div className="flex shrink-0 gap-1.5">
          {SUBTITLE_MARGIN_PRESETS.map((p) => {
            const active = Math.abs(value.marginBottomPct - p.value) < 0.5;
            return (
              <Button
                key={p.id}
                type="button"
                size="sm"
                variant={active ? "default" : "outline"}
                className="h-7 px-2 text-xs"
                onClick={() => update({ marginBottomPct: p.value })}
              >
                {p.label}
              </Button>
            );
          })}
        </div>
        <input
          id="subtitle-margin-bottom"
          type="range"
          min={SUBTITLE_MARGIN_BOTTOM_MIN}
          max={SUBTITLE_MARGIN_BOTTOM_MAX}
          step={0.5}
          value={value.marginBottomPct}
          onChange={(e) =>
            update({
              marginBottomPct: Number(Number(e.target.value).toFixed(1)),
            })
          }
          className="h-1.5 min-w-0 flex-1 cursor-pointer accent-primary"
        />
        <span className="w-9 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">
          {value.marginBottomPct.toFixed(0)}%
        </span>
      </div>
    </div>
  );
}
