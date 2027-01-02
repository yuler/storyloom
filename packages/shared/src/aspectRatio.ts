import { DEFAULT_VIDEO_PARAMS } from "./schemas";

export type AspectOrientation = "landscape" | "portrait" | "square";

export interface AspectRatioPreset {
  label: string;
  width: number;
  height: number;
  orientation: AspectOrientation;
}

/**
 * Common video/keyframe aspect ratio presets with 32-aligned dimensions
 * matching the default ~540p pixel budget (~520k px).
 */
export const ASPECT_RATIO_PRESETS: readonly AspectRatioPreset[] = [
  { label: "16:9", width: 960, height: 544, orientation: "landscape" },
  { label: "9:16", width: 544, height: 960, orientation: "portrait" },
  { label: "4:3", width: 832, height: 624, orientation: "landscape" },
  { label: "3:4", width: 624, height: 832, orientation: "portrait" },
  { label: "1:1", width: 704, height: 704, orientation: "square" },
] as const;

const STANDARD_ASPECT_RATIOS: ReadonlyArray<{ label: string; ratio: number }> = [
  { label: "16:9", ratio: 16 / 9 },
  { label: "9:16", ratio: 9 / 16 },
  { label: "4:3", ratio: 4 / 3 },
  { label: "3:4", ratio: 3 / 4 },
  { label: "3:2", ratio: 3 / 2 },
  { label: "2:3", ratio: 2 / 3 },
  { label: "1:1", ratio: 1 },
  { label: "21:9", ratio: 21 / 9 },
  { label: "9:21", ratio: 9 / 21 },
];

export interface AspectRatioInfo {
  width: number;
  height: number;
  ratio: number;
  label: string;
  orientation: AspectOrientation;
  orientationLabel: string;
  promptLabel: string;
}

function gcd(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (Number.isFinite(y) && y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatRatioLabel(width: number, height: number, tolerance = 0.05): string {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return "16:9";
  }
  const ratio = width / height;
  let best: { label: string; err: number } | null = null;
  for (const std of STANDARD_ASPECT_RATIOS) {
    const err = Math.abs(ratio - std.ratio) / std.ratio;
    if (err <= tolerance && (!best || err < best.err)) {
      best = { label: std.label, err };
    }
  }
  if (best) return best.label;

  const rw = Math.round(width);
  const rh = Math.round(height);
  if (rw > 0 && rh > 0) {
    const g = gcd(rw, rh);
    const sw = rw / g;
    const sh = rh / g;
    if (sw <= 25 && sh <= 25) {
      return `${sw}:${sh}`;
    }
  }

  if (ratio >= 1) {
    return `${Number(ratio.toFixed(2))}:1`;
  }
  return `1:${Number((1 / ratio).toFixed(2))}`;
}

export function describeAspectRatio(
  width?: number | null,
  height?: number | null
): AspectRatioInfo {
  const safeW =
    typeof width === "number" && Number.isFinite(width) && width > 0
      ? width
      : DEFAULT_VIDEO_PARAMS.width;
  const safeH =
    typeof height === "number" && Number.isFinite(height) && height > 0
      ? height
      : DEFAULT_VIDEO_PARAMS.height;
  const ratio = safeW / safeH;
  const label = formatRatioLabel(safeW, safeH);
  const orientation: AspectOrientation =
    ratio > 1.05 ? "landscape" : ratio < 0.95 ? "portrait" : "square";
  const orientationLabel =
    orientation === "landscape"
      ? "横屏"
      : orientation === "portrait"
        ? "竖屏"
        : "方形";
  return {
    width: safeW,
    height: safeH,
    ratio,
    label,
    orientation,
    orientationLabel,
    promptLabel: `${label} ${orientationLabel}`,
  };
}

export function isAspectRatioMismatch(
  actualWidth: number,
  actualHeight: number,
  targetWidth: number,
  targetHeight: number,
  tolerance = 0.06
): boolean {
  if (
    !(
      Number.isFinite(actualWidth) &&
      Number.isFinite(actualHeight) &&
      Number.isFinite(targetWidth) &&
      Number.isFinite(targetHeight) &&
      actualWidth > 0 &&
      actualHeight > 0 &&
      targetWidth > 0 &&
      targetHeight > 0
    )
  ) {
    return false;
  }
  const actual = actualWidth / actualHeight;
  const target = targetWidth / targetHeight;
  return Math.abs(actual - target) / target > tolerance;
}

export function matchAspectRatioPreset(
  width?: number | null,
  height?: number | null
): AspectRatioPreset | undefined {
  if (
    !(
      typeof width === "number" &&
      Number.isFinite(width) &&
      width > 0 &&
      typeof height === "number" &&
      Number.isFinite(height) &&
      height > 0
    )
  ) {
    return undefined;
  }
  const exact = ASPECT_RATIO_PRESETS.find(
    (p) => p.width === width && p.height === height
  );
  if (exact) return exact;
  const label = formatRatioLabel(width, height);
  return ASPECT_RATIO_PRESETS.find((p) => p.label === label);
}
