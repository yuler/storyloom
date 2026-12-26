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
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
      <div className="flex h-6 items-center justify-between gap-2">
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

      {/* 4 style presets */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {PRESET_ORDER.map((presetKey) => {
          const cfg = SUBTITLE_STYLE_PRESETS[presetKey];
          const active = value.preset === presetKey;
          return (
            <button
              key={presetKey}
              type="button"
              onClick={() => update({ preset: presetKey })}
              className={cn(
                "flex flex-col items-center gap-1 rounded-md border px-2 py-1.5 text-center transition-colors",
                active
                  ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                  : "border-border bg-background hover:bg-muted/60"
              )}
            >
              <span
                className="flex h-6 w-full items-center justify-center rounded bg-zinc-800 px-1.5 text-xs font-medium leading-none"
                style={{
                  color: cfg.cssColor,
                }}
              >
                <span
                  style={{
                    backgroundColor: cfg.cssBoxBg ?? "transparent",
                    padding: cfg.cssBoxBg ? "2px 5px" : undefined,
                    borderRadius: cfg.cssBoxBg ? "3px" : undefined,
                    WebkitTextStroke: cfg.cssOutlineColor
                      ? `2px ${cfg.cssOutlineColor}`
                      : undefined,
                    paintOrder: cfg.cssOutlineColor ? "stroke fill" : undefined,
                    textShadow: cfg.cssShadowColor
                      ? cfg.cssOutlineColor
                        ? `0 1px 2px ${cfg.cssShadowColor}`
                        : `0 1px 4px ${cfg.cssShadowColor}, 0 0 2px ${cfg.cssShadowColor}`
                      : undefined,
                  }}
                >
                  字幕 Aa
                </span>
              </span>
              <span className="text-[11px] font-medium leading-tight">
                {cfg.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Font scale & bottom margin sliders */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label
              htmlFor="subtitle-font-scale"
              className="text-xs text-muted-foreground"
            >
              字号大小
            </Label>
            <div className="flex items-center gap-1">
              {SUBTITLE_FONT_SCALE_PRESETS.map((p) => {
                const active = Math.abs(value.fontScale - p.value) < 0.025;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => update({ fontScale: p.value })}
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[11px] transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
              <span className="ml-1 w-9 text-right text-[11px] text-muted-foreground tabular-nums">
                {Math.round(value.fontScale * 100)}%
              </span>
            </div>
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
            className="h-1.5 w-full cursor-pointer accent-primary"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label
              htmlFor="subtitle-margin-bottom"
              className="text-xs text-muted-foreground"
            >
              底部边距
            </Label>
            <div className="flex items-center gap-1">
              {SUBTITLE_MARGIN_PRESETS.map((p) => {
                const active = Math.abs(value.marginBottomPct - p.value) < 0.5;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => update({ marginBottomPct: p.value })}
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[11px] transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
              <span className="ml-1 w-9 text-right text-[11px] text-muted-foreground tabular-nums">
                {value.marginBottomPct.toFixed(0)}%
              </span>
            </div>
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
            className="h-1.5 w-full cursor-pointer accent-primary"
          />
        </div>
      </div>
    </div>
  );
}
