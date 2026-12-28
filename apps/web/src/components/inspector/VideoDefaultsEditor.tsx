import { useEffect, useRef, useState } from "react";
import {
  ASPECT_RATIO_PRESETS,
  matchAspectRatioPreset,
  type ResolvedVideoDefaults,
  type VideoDefaults,
} from "@storyloom/shared";
import { AspectRatioIcon } from "@/components/shared/AspectRatioBadge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const INHERIT_VALUE = "__inherit__";
const CUSTOM_VALUE = "__custom__";

export const FRAME_LENGTH_PRESETS = [73, 90, 107, 124, 141] as const;

export function formatFrameDuration(frames: number, fps: number): string {
  const safeFps = fps > 0 ? fps : 24;
  return `~${(frames / safeFps).toFixed(1)}s`;
}

export function buildFramePresets(fps: number): PresetOption[] {
  return FRAME_LENGTH_PRESETS.map((n) => ({
    value: String(n),
    label: `${n} 帧 (${formatFrameDuration(n, fps)})`,
    shortLabel: `${n} 帧 (${formatFrameDuration(n, fps)})`,
  }));
}

const STEPS_PRESETS: readonly PresetOption[] = [
  { value: "4", label: "4 步（快速 / ref2va）", shortLabel: "4 步" },
  { value: "6", label: "6 步", shortLabel: "6 步" },
  { value: "8", label: "8 步（默认 / i2v）", shortLabel: "8 步" },
  { value: "12", label: "12 步（精细）", shortLabel: "12 步" },
];

const FPS_PRESETS: readonly PresetOption[] = [
  { value: "24", label: "24 fps（默认）", shortLabel: "24 fps" },
  { value: "25", label: "25 fps", shortLabel: "25 fps" },
  { value: "30", label: "30 fps", shortLabel: "30 fps" },
];

const GPU_PRESETS: readonly PresetOption[] = [
  { value: "L4", label: "L4", shortLabel: "L4" },
  { value: "L4,A100", label: "L4,A100（优先 L4）", shortLabel: "L4,A100" },
  { value: "A100,L4", label: "A100,L4（优先 A100）", shortLabel: "A100,L4" },
  { value: "A100", label: "A100", shortLabel: "A100" },
  { value: "G4", label: "G4", shortLabel: "G4" },
];

const REF_IMAGE_SIZE_PRESETS: readonly PresetOption[] = [
  { value: "match", label: "match（匹配输出）", shortLabel: "match" },
  { value: "512", label: "512", shortLabel: "512" },
  { value: "768", label: "768", shortLabel: "768" },
  { value: "1024", label: "1024", shortLabel: "1024" },
];

export interface PresetOption {
  value: string;
  label: string;
  shortLabel?: string;
}

interface PresetSelectFieldProps {
  label?: string;
  value: string | undefined;
  /** When true, `undefined` shows an explicit "follow parent / unset" option. */
  allowUnset: boolean;
  unsetOptionLabel?: string;
  unsetTriggerLabel?: string;
  presets: readonly PresetOption[];
  inputType?: "number" | "text";
  inputStep?: string;
  inputPlaceholder?: string;
  onChange: (next: string | undefined) => void;
  className?: string;
}

export function PresetSelectField({
  label,
  value,
  allowUnset,
  unsetOptionLabel = "跟随项目",
  unsetTriggerLabel = "跟随项目",
  presets,
  inputType = "text",
  inputStep,
  inputPlaceholder,
  onChange,
  className,
}: PresetSelectFieldProps) {
  const isPreset =
    value !== undefined && presets.some((preset) => preset.value === value);
  const [forceCustom, setForceCustom] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(value ?? "");
    if (value === undefined || presets.some((p) => p.value === value)) {
      setForceCustom(false);
    }
  }, [value, presets]);

  const isCustom = forceCustom || (value !== undefined && !isPreset);

  const selectValue = isCustom
    ? CUSTOM_VALUE
    : value === undefined
      ? INHERIT_VALUE
      : value;

  const matchedPreset = presets.find((p) => p.value === value);
  const triggerText = isCustom
    ? value
      ? `自定义 (${value})`
      : "自定义"
    : value === undefined
      ? unsetTriggerLabel
      : (matchedPreset?.shortLabel ?? matchedPreset?.label ?? value);

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      setForceCustom(false);
      if (allowUnset) {
        onChange(undefined);
      } else {
        setDraft(value ?? "");
      }
      return;
    }
    if (inputType === "number") {
      const n = inputStep ? Number.parseFloat(trimmed) : Number.parseInt(trimmed, 10);
      if (Number.isNaN(n) || n <= 0) {
        setDraft(value ?? "");
        return;
      }
      const normalized = String(n);
      if (presets.some((p) => p.value === normalized)) {
        setForceCustom(false);
      }
      onChange(normalized);
      return;
    }
    if (presets.some((p) => p.value === trimmed)) {
      setForceCustom(false);
    }
    onChange(trimmed);
  };

  return (
    <div className={className ? `space-y-1 ${className}` : "space-y-1"}>
      {label && (
        <Label className="text-xs text-muted-foreground">{label}</Label>
      )}
      <Select
        value={selectValue}
        onValueChange={(next) => {
          if (!next) return;
          if (next === INHERIT_VALUE) {
            setForceCustom(false);
            setDraft("");
            onChange(undefined);
            return;
          }
          if (next === CUSTOM_VALUE) {
            setForceCustom(true);
            setDraft(value ?? inputPlaceholder ?? "");
            requestAnimationFrame(() => {
              inputRef.current?.focus();
              inputRef.current?.select();
            });
            return;
          }
          setForceCustom(false);
          setDraft(next);
          onChange(next);
        }}
      >
        <SelectTrigger className="h-8 w-full bg-background px-2.5 text-xs">
          <SelectValue>{triggerText}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {allowUnset && (
            <SelectItem value={INHERIT_VALUE} className="text-xs">
              {unsetOptionLabel}
            </SelectItem>
          )}
          {presets.map((preset) => (
            <SelectItem
              key={preset.value}
              value={preset.value}
              className="text-xs"
            >
              {preset.label}
            </SelectItem>
          ))}
          <SelectItem value={CUSTOM_VALUE} className="text-xs">
            自定义...
          </SelectItem>
        </SelectContent>
      </Select>
      {isCustom && (
        <Input
          ref={inputRef}
          type={inputType}
          step={inputStep}
          value={draft}
          placeholder={inputPlaceholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          className="h-8 bg-background font-mono text-xs"
        />
      )}
    </div>
  );
}

interface VideoDefaultsEditorProps {
  values: VideoDefaults;
  placeholders: ResolvedVideoDefaults;
  /** True in EpisodeInspector so fields explicitly distinguish inherited vs overridden values. */
  inheritMode?: boolean;
  onChange: (next: VideoDefaults) => void;
}

export function VideoDefaultsEditor({
  values,
  placeholders,
  inheritMode = false,
  onChange,
}: VideoDefaultsEditorProps) {
  const [widthDraft, setWidthDraft] = useState(
    values.width != null ? String(values.width) : ""
  );
  const [heightDraft, setHeightDraft] = useState(
    values.height != null ? String(values.height) : ""
  );
  const widthInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setWidthDraft(values.width != null ? String(values.width) : "");
    setHeightDraft(values.height != null ? String(values.height) : "");
  }, [values.width, values.height]);

  const effectiveFps = values.fps ?? placeholders.fps;
  const framePresets = buildFramePresets(effectiveFps);

  const patchValues = (patch: Partial<VideoDefaults>) => {
    const next: VideoDefaults = { ...values };
    for (const [k, v] of Object.entries(patch) as [
      keyof VideoDefaults,
      VideoDefaults[keyof VideoDefaults],
    ][]) {
      if (v === undefined) {
        delete next[k];
      } else {
        (next as Record<string, unknown>)[k] = v;
      }
    }
    onChange(next);
  };

  // --- Size (Aspect Ratio + Width × Height) ---
  const sizeOverridden = values.width != null || values.height != null;
  const effectiveWidth = values.width ?? placeholders.width;
  const effectiveHeight = values.height ?? placeholders.height;
  const matchedRatio = matchAspectRatioPreset(effectiveWidth, effectiveHeight);
  const inheritedRatio = matchAspectRatioPreset(
    placeholders.width,
    placeholders.height
  );

  const ratioSelectValue =
    inheritMode && !sizeOverridden
      ? INHERIT_VALUE
      : (matchedRatio?.label ?? CUSTOM_VALUE);

  const ratioTriggerLabel =
    inheritMode && !sizeOverridden
      ? inheritedRatio
        ? `跟随 ${inheritedRatio.label}`
        : "跟随项目"
      : (matchedRatio?.label ?? "自定义");

  const commitSizeDraft = (nextW = widthDraft, nextH = heightDraft) => {
    const wTrim = nextW.trim();
    const hTrim = nextH.trim();
    if (!wTrim && !hTrim) {
      patchValues({ width: undefined, height: undefined });
      return;
    }
    const wNum = wTrim
      ? Number.parseInt(wTrim, 10)
      : (values.width ?? placeholders.width);
    const hNum = hTrim
      ? Number.parseInt(hTrim, 10)
      : (values.height ?? placeholders.height);
    if (
      Number.isNaN(wNum) ||
      wNum <= 0 ||
      Number.isNaN(hNum) ||
      hNum <= 0
    ) {
      setWidthDraft(values.width != null ? String(values.width) : "");
      setHeightDraft(values.height != null ? String(values.height) : "");
      return;
    }
    patchValues({ width: wNum, height: hNum });
  };

  const inheritedRefLabel = placeholders.ref_image_size
    ? `跟随项目 (${placeholders.ref_image_size})`
    : "跟随项目 (不传 / 默认 match)";
  const inheritedRefTrigger = placeholders.ref_image_size
    ? `跟随 (${placeholders.ref_image_size})`
    : "跟随 (默认 match)";

  return (
    <div className="grid grid-cols-2 gap-3">
      {/* Aspect Ratio + W × H */}
      <div className="col-span-2 space-y-1">
        <Label className="text-xs text-muted-foreground">尺寸 (比例 / 宽 × 高)</Label>
        <div className="flex items-center gap-1.5">
          <Select
            value={ratioSelectValue}
            onValueChange={(next) => {
              if (!next) return;
              if (next === INHERIT_VALUE) {
                setWidthDraft("");
                setHeightDraft("");
                patchValues({ width: undefined, height: undefined });
                return;
              }
              if (next === CUSTOM_VALUE) {
                if (!sizeOverridden) {
                  setWidthDraft(String(placeholders.width));
                  setHeightDraft(String(placeholders.height));
                }
                requestAnimationFrame(() => {
                  widthInputRef.current?.focus();
                  widthInputRef.current?.select();
                });
                return;
              }
              const preset = ASPECT_RATIO_PRESETS.find((p) => p.label === next);
              if (preset) {
                setWidthDraft(String(preset.width));
                setHeightDraft(String(preset.height));
                patchValues({ width: preset.width, height: preset.height });
              }
            }}
          >
            <SelectTrigger className="h-8 w-[104px] shrink-0 bg-background px-2 text-xs">
              <SelectValue>{ratioTriggerLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent className="min-w-44">
              {inheritMode && (
                <SelectItem value={INHERIT_VALUE} className="text-xs">
                  跟随项目 ({placeholders.width}×{placeholders.height})
                </SelectItem>
              )}
              {ASPECT_RATIO_PRESETS.map((preset) => (
                <SelectItem
                  key={preset.label}
                  value={preset.label}
                  className="text-xs"
                >
                  <AspectRatioIcon width={preset.width} height={preset.height} />
                  {preset.label} ({preset.width}×{preset.height})
                </SelectItem>
              ))}
              <SelectItem value={CUSTOM_VALUE} className="text-xs">
                自定义
              </SelectItem>
            </SelectContent>
          </Select>

          <Input
            ref={widthInputRef}
            type="number"
            aria-label="宽度 (px)"
            value={
              inheritMode
                ? widthDraft
                : (widthDraft || String(placeholders.width))
            }
            placeholder={String(placeholders.width)}
            onChange={(e) => setWidthDraft(e.target.value)}
            onBlur={() => commitSizeDraft()}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="h-8 min-w-0 flex-1 bg-background px-2 font-mono text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span className="shrink-0 text-xs text-muted-foreground">×</span>
          <Input
            type="number"
            aria-label="高度 (px)"
            value={
              inheritMode
                ? heightDraft
                : (heightDraft || String(placeholders.height))
            }
            placeholder={String(placeholders.height)}
            onChange={(e) => setHeightDraft(e.target.value)}
            onBlur={() => commitSizeDraft()}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="h-8 min-w-0 flex-1 bg-background px-2 font-mono text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
        </div>
      </div>

      {/* Frame length */}
      <PresetSelectField
        label="帧数"
        value={
          values.length != null
            ? String(values.length)
            : inheritMode
              ? undefined
              : String(placeholders.length)
        }
        allowUnset={inheritMode}
        unsetOptionLabel={`跟随项目 (${placeholders.length} 帧 ${formatFrameDuration(placeholders.length, effectiveFps)})`}
        unsetTriggerLabel={`跟随 (${placeholders.length} 帧)`}
        presets={framePresets}
        inputType="number"
        inputPlaceholder={String(placeholders.length)}
        onChange={(next) =>
          patchValues({
            length: next !== undefined ? Number.parseInt(next, 10) : undefined,
          })
        }
      />

      {/* Steps */}
      <PresetSelectField
        label="步数"
        value={
          values.steps != null
            ? String(values.steps)
            : inheritMode
              ? undefined
              : String(placeholders.steps)
        }
        allowUnset={inheritMode}
        unsetOptionLabel={`跟随项目 (${placeholders.steps} 步)`}
        unsetTriggerLabel={`跟随 (${placeholders.steps} 步)`}
        presets={STEPS_PRESETS}
        inputType="number"
        inputPlaceholder={String(placeholders.steps)}
        onChange={(next) =>
          patchValues({
            steps: next !== undefined ? Number.parseInt(next, 10) : undefined,
          })
        }
      />

      {/* FPS */}
      <PresetSelectField
        label="帧率 (fps)"
        value={
          values.fps != null
            ? String(values.fps)
            : inheritMode
              ? undefined
              : String(placeholders.fps)
        }
        allowUnset={inheritMode}
        unsetOptionLabel={`跟随项目 (${placeholders.fps} fps)`}
        unsetTriggerLabel={`跟随 (${placeholders.fps} fps)`}
        presets={FPS_PRESETS}
        inputType="number"
        inputStep="0.5"
        inputPlaceholder={String(placeholders.fps)}
        onChange={(next) =>
          patchValues({
            fps: next !== undefined ? Number.parseFloat(next) : undefined,
          })
        }
      />

      {/* GPU fallback chain */}
      <PresetSelectField
        label="GPU 回退链"
        value={
          values.gpu ?? (inheritMode ? undefined : placeholders.gpu)
        }
        allowUnset={inheritMode}
        unsetOptionLabel={`跟随项目 (${placeholders.gpu})`}
        unsetTriggerLabel={`跟随 (${placeholders.gpu})`}
        presets={GPU_PRESETS}
        inputType="text"
        inputPlaceholder={placeholders.gpu}
        onChange={(next) => patchValues({ gpu: next })}
      />

      {/* Reference image size */}
      <PresetSelectField
        className="col-span-2"
        label="参考图尺寸"
        value={values.ref_image_size}
        allowUnset
        unsetOptionLabel={
          inheritMode ? inheritedRefLabel : "不传（默认 match）"
        }
        unsetTriggerLabel={
          inheritMode ? inheritedRefTrigger : "不传（默认 match）"
        }
        presets={REF_IMAGE_SIZE_PRESETS}
        inputType="text"
        inputPlaceholder="match"
        onChange={(next) => patchValues({ ref_image_size: next })}
      />
    </div>
  );
}
