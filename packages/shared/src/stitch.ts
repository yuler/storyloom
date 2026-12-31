import { z } from "zod";

export const StitchTransitionSchema = z.enum(["fade", "none", "fadeblack"]);
export type StitchTransition = z.infer<typeof StitchTransitionSchema>;

export const SubtitleStylePresetSchema = z.enum([
  "classic",
  "warm_yellow",
  "dark_box",
  "soft_shadow",
]);
export type SubtitleStylePreset = z.infer<typeof SubtitleStylePresetSchema>;

export const SUBTITLE_FONT_SCALE_MIN = 0.65;
export const SUBTITLE_FONT_SCALE_MAX = 1.5;
export const SUBTITLE_MARGIN_BOTTOM_MIN = 2;
export const SUBTITLE_MARGIN_BOTTOM_MAX = 25;

export const SubtitleStyleSchema = z.object({
  preset: SubtitleStylePresetSchema.default("classic"),
  fontScale: z
    .number()
    .min(SUBTITLE_FONT_SCALE_MIN)
    .max(SUBTITLE_FONT_SCALE_MAX)
    .default(1),
  marginBottomPct: z
    .number()
    .min(SUBTITLE_MARGIN_BOTTOM_MIN)
    .max(SUBTITLE_MARGIN_BOTTOM_MAX)
    .default(8),
});
export type SubtitleStyle = z.infer<typeof SubtitleStyleSchema>;

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  preset: "classic",
  fontScale: 1,
  marginBottomPct: 8,
};

/** Safe-zone subtitle defaults for 9:16 vertical short dramas (clears bottom 22% mobile UI). */
export const VERTICAL_SHORT_DRAMA_SUBTITLE_STYLE: SubtitleStyle = {
  preset: "warm_yellow",
  fontScale: 1.15,
  marginBottomPct: 22,
};

export interface SubtitleStylePresetConfig {
  label: string;
  description: string;
  cssColor: string;
  cssOutlineColor: string | null;
  cssBoxBg: string | null;
  cssShadowColor: string | null;
  /** ASS `&HAABBGGRR` */
  assPrimaryColour: string;
  /** ASS `&HAABBGGRR` (also used as box color when assBorderStyle === 3) */
  assOutlineColour: string;
  /** ASS `&HAABBGGRR` */
  assBackColour: string;
  assBorderStyle: 1 | 3;
  outlineRatio: number;
  shadowRatio: number;
  bold: boolean;
}

export const SUBTITLE_STYLE_PRESETS: Record<
  SubtitleStylePreset,
  SubtitleStylePresetConfig
> = {
  classic: {
    label: "经典白字",
    description: "白字黑描边",
    cssColor: "#FFFFFF",
    cssOutlineColor: "#000000",
    cssBoxBg: null,
    cssShadowColor: "rgba(0, 0, 0, 0.55)",
    assPrimaryColour: "&H00FFFFFF",
    assOutlineColour: "&H00000000",
    assBackColour: "&H73000000",
    assBorderStyle: 1,
    outlineRatio: 0.068,
    shadowRatio: 0.032,
    bold: false,
  },
  warm_yellow: {
    label: "暖黄字幕",
    description: "黄字黑描边",
    cssColor: "#FFE066",
    cssOutlineColor: "#000000",
    cssBoxBg: null,
    cssShadowColor: "rgba(0, 0, 0, 0.55)",
    assPrimaryColour: "&H0066E0FF",
    assOutlineColour: "&H00000000",
    assBackColour: "&H73000000",
    assBorderStyle: 1,
    outlineRatio: 0.068,
    shadowRatio: 0.032,
    bold: false,
  },
  dark_box: {
    label: "黑底白字",
    description: "半透明黑底条",
    cssColor: "#FFFFFF",
    cssOutlineColor: null,
    cssBoxBg: "rgba(0, 0, 0, 0.62)",
    cssShadowColor: null,
    assPrimaryColour: "&H00FFFFFF",
    assOutlineColour: "&H61000000",
    assBackColour: "&H61000000",
    assBorderStyle: 3,
    outlineRatio: 0.22,
    shadowRatio: 0,
    bold: false,
  },
  soft_shadow: {
    label: "柔和投影",
    description: "无描边清新感",
    cssColor: "#FFFFFF",
    cssOutlineColor: null,
    cssBoxBg: null,
    cssShadowColor: "rgba(0, 0, 0, 0.78)",
    assPrimaryColour: "&H00FFFFFF",
    assOutlineColour: "&H00000000",
    assBackColour: "&H38000000",
    assBorderStyle: 1,
    outlineRatio: 0,
    shadowRatio: 0.075,
    bold: false,
  },
};

export const SUBTITLE_FONT_SCALE_PRESETS = [
  { id: "small", label: "小", value: 0.8 },
  { id: "standard", label: "标准", value: 1 },
  { id: "large", label: "偏大", value: 1.2 },
] as const;

export const SUBTITLE_MARGIN_PRESETS = [
  { id: "low", label: "偏低", value: 4 },
  { id: "standard", label: "标准", value: 8 },
  { id: "high", label: "偏高", value: 18 },
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function resolveSubtitleStyle(
  ...candidates: Array<Partial<SubtitleStyle> | null | undefined>
): SubtitleStyle {
  let preset: SubtitleStylePreset | undefined;
  let fontScale: number | undefined;
  let marginBottomPct: number | undefined;

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (preset === undefined && candidate.preset !== undefined) {
      const parsed = SubtitleStylePresetSchema.safeParse(candidate.preset);
      if (parsed.success) preset = parsed.data;
    }
    if (
      fontScale === undefined &&
      typeof candidate.fontScale === "number" &&
      Number.isFinite(candidate.fontScale)
    ) {
      fontScale = Number(
        clamp(
          candidate.fontScale,
          SUBTITLE_FONT_SCALE_MIN,
          SUBTITLE_FONT_SCALE_MAX
        ).toFixed(2)
      );
    }
    if (
      marginBottomPct === undefined &&
      typeof candidate.marginBottomPct === "number" &&
      Number.isFinite(candidate.marginBottomPct)
    ) {
      marginBottomPct = Number(
        clamp(
          candidate.marginBottomPct,
          SUBTITLE_MARGIN_BOTTOM_MIN,
          SUBTITLE_MARGIN_BOTTOM_MAX
        ).toFixed(1)
      );
    }
  }

  return {
    preset: preset ?? DEFAULT_SUBTITLE_STYLE.preset,
    fontScale: fontScale ?? DEFAULT_SUBTITLE_STYLE.fontScale,
    marginBottomPct: marginBottomPct ?? DEFAULT_SUBTITLE_STYLE.marginBottomPct,
  };
}

export interface ComputedSubtitleLayout {
  width: number;
  height: number;
  /** Visual em font size in native video pixels (used by CSS preview & wrap budget). */
  fontSize: number;
  /** Calibrated ASS Fontsize matching `fontSize` visually under libass + PingFang SC. */
  assFontSize: number;
  /** Approximate CJK full-width character budget per line inside safe horizontal margins. */
  maxCharsPerLine: number;
  outline: number;
  shadow: number;
  marginV: number;
  marginH: number;
  boxPaddingX: number;
  boxPaddingY: number;
  presetConfig: SubtitleStylePresetConfig;
}

const ASS_FONT_HEIGHT_RATIO = 1.35;

/**
 * Compute pixel-exact subtitle layout metrics in the video's native coordinate space.
 * Uses the video's short edge as the base reference so portrait (9:16), square (1:1),
 * and landscape (16:9) frames all stay balanced and readable.
 */
export function computeSubtitleLayout(
  width: number,
  height: number,
  styleInput?: Partial<SubtitleStyle> | null
): ComputedSubtitleLayout {
  const safeW = Math.max(64, Math.round(Number.isFinite(width) ? width : 960));
  const safeH = Math.max(64, Math.round(Number.isFinite(height) ? height : 544));
  const style = resolveSubtitleStyle(styleInput);
  const presetConfig = SUBTITLE_STYLE_PRESETS[style.preset];

  const shortEdge = Math.min(safeW, safeH);
  const fontSize = Math.max(12, Math.round(shortEdge * 0.056 * style.fontScale));
  const assFontSize = Math.max(14, Math.round(fontSize * ASS_FONT_HEIGHT_RATIO));
  const marginV = Math.max(6, Math.round((safeH * style.marginBottomPct) / 100));
  const marginH = Math.max(
    10,
    Math.round(safeW * (safeH > safeW ? 0.1 : 0.06))
  );
  const usableW = Math.max(fontSize * 4, safeW - marginH * 2);
  const maxCharsPerLine = Math.max(6, Math.floor(usableW / fontSize));
  const outline = Number((fontSize * presetConfig.outlineRatio).toFixed(2));
  const shadow = Number((fontSize * presetConfig.shadowRatio).toFixed(2));
  const boxPaddingX = Math.max(4, Math.round(fontSize * 0.28));
  const boxPaddingY = Math.max(2, Math.round(fontSize * 0.14));

  return {
    width: safeW,
    height: safeH,
    fontSize,
    assFontSize,
    maxCharsPerLine,
    outline,
    shadow,
    marginV,
    marginH,
    boxPaddingX,
    boxPaddingY,
    presetConfig,
  };
}

const BREAK_AFTER_PUNCT_RE = /[，。！？；：、,.!?;:）)」』”》】]/;
const NO_LINE_START_PUNCT_RE = /^[，。！？；：、,.!?;:）)」』”》】]/;
const ASCII_WORD_CHAR_RE = /[A-Za-z0-9]/;

function charVisualUnits(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code <= 0x007f) return ch === " " ? 0.35 : 0.56;
  return 1;
}

function measureVisualUnits(text: string): number {
  let total = 0;
  for (const ch of text) {
    total += charVisualUnits(ch);
  }
  return total;
}

function splitBalancedLine(line: string, maxUnits: number): string[] {
  const chars = Array.from(line);
  const totalUnits = measureVisualUnits(line);
  if (totalUnits <= maxUnits || chars.length <= 2) {
    return [line];
  }

  const prefix: number[] = [0];
  for (const ch of chars) {
    prefix.push(prefix[prefix.length - 1] + charVisualUnits(ch));
  }

  const lineCount = Math.max(2, Math.ceil(totalUnits / maxUnits));
  const lines: string[] = [];
  let start = 0;

  for (let remain = lineCount; remain > 1; remain--) {
    const remainingUnits = totalUnits - prefix[start];
    if (remainingUnits <= maxUnits) break;
    const targetUnits = prefix[start] + remainingUnits / remain;
    const hardLimitUnits = prefix[start] + maxUnits;

    let bestIdx = -1;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = start + 1; i < chars.length; i++) {
      const units = prefix[i];
      if (units > hardLimitUnits && bestIdx !== -1) break;
      const prev = chars[i - 1];
      const next = chars[i];
      if (NO_LINE_START_PUNCT_RE.test(next)) continue;

      let penalty = Math.abs(units - targetUnits);
      if (units > hardLimitUnits) penalty += 100;
      if (ASCII_WORD_CHAR_RE.test(prev) && ASCII_WORD_CHAR_RE.test(next)) {
        penalty += 6;
      }
      if (BREAK_AFTER_PUNCT_RE.test(prev) || prev === " ") {
        penalty -= 1.8;
      }
      if (penalty < bestScore) {
        bestScore = penalty;
        bestIdx = i;
      }
    }

    if (bestIdx <= start) {
      // Fallback hard split at maxUnits
      let fallback = start + 1;
      while (
        fallback < chars.length - 1 &&
        prefix[fallback + 1] <= hardLimitUnits
      ) {
        fallback++;
      }
      bestIdx = fallback;
    }

    const piece = chars.slice(start, bestIdx).join("").trim();
    if (piece) lines.push(piece);
    start = bestIdx;
    while (start < chars.length && chars[start] === " ") start++;
  }

  const tail = chars.slice(start).join("").trim();
  if (tail) lines.push(tail);
  return lines.length > 0 ? lines : [line];
}

/**
 * Wrap subtitle text into balanced lines fitting `maxCharsPerLine` visual units.
 * Prefers natural CJK/ASCII punctuation breaks and ensures libass never overflows
 * spaceless CJK text off the edge of portrait frames.
 */
export function wrapSubtitleText(
  text: string,
  maxCharsPerLine: number
): string {
  const limit = Math.max(6, maxCharsPerLine);
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .flatMap((line) => {
      const trimmed = line.trim();
      return trimmed ? splitBalancedLine(trimmed, limit) : [];
    })
    .join("\n");
}

export const EpisodeExportSchema = z.object({
  videoAssetId: z.string(),
  videoUrl: z.string(),
  srtAssetId: z.string().nullable().optional(),
  srtUrl: z.string().nullable().optional(),
  durationSec: z.number(),
  clipCount: z.number().int().positive(),
  skippedCount: z.number().int().nonnegative(),
  muteAudio: z.boolean(),
  burnSubtitles: z.boolean(),
  transition: StitchTransitionSchema,
  transitionSec: z.number().nonnegative(),
  subtitleStyle: SubtitleStyleSchema.optional(),
  createdAt: z.string(),
});
export type EpisodeExport = z.infer<typeof EpisodeExportSchema>;

export const StitchSubtitleStyleInputSchema = z.object({
  preset: SubtitleStylePresetSchema.optional(),
  fontScale: z
    .number()
    .min(SUBTITLE_FONT_SCALE_MIN)
    .max(SUBTITLE_FONT_SCALE_MAX)
    .optional(),
  marginBottomPct: z
    .number()
    .min(SUBTITLE_MARGIN_BOTTOM_MIN)
    .max(SUBTITLE_MARGIN_BOTTOM_MAX)
    .optional(),
});
export type StitchSubtitleStyleInput = z.infer<
  typeof StitchSubtitleStyleInputSchema
>;

export const StitchEpisodeRequestSchema = z.object({
  muteAudio: z.boolean().default(false),
  normalizeAudio: z.boolean().default(true),
  bgmAssetId: z.string().nullable().optional(),
  bgmVolume: z.number().min(0).max(2).default(0.22),
  bgmDucking: z.boolean().default(true),
  transition: StitchTransitionSchema.default("none"),
  transitionSec: z.number().min(0).max(2).default(0.35),
  burnSubtitles: z.boolean().default(true),
  subtitleStyle: StitchSubtitleStyleInputSchema.optional(),
  subtitles: z.record(z.string()).optional(),
  shotIds: z.array(z.string()).optional(),
});
export type StitchEpisodeRequest = z.infer<typeof StitchEpisodeRequestSchema>;

export const SubtitleItemSchema = z.object({
  shotId: z.string(),
  subtitle: z.string(),
});
export type SubtitleItem = z.infer<typeof SubtitleItemSchema>;

export const GenerateSubtitlesResponseSchema = z.object({
  subtitles: z.array(SubtitleItemSchema),
});
export type GenerateSubtitlesResponse = z.infer<
  typeof GenerateSubtitlesResponseSchema
>;
