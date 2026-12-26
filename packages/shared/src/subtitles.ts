import { z } from "zod";
import {
  ShotKeyframePromptSchema,
  StoryboardKeyframeStrategySchema,
} from "./schemas";

export const RelativeSubtitleCueSchema = z.object({
  startSec: z.number().nonnegative(),
  endSec: z.number().positive(),
  text: z.string().trim().min(1),
});
export type RelativeSubtitleCue = z.infer<typeof RelativeSubtitleCueSchema>;

const TIMESTAMP_LINE_RE =
  /^\[(\d+(?::\d{1,2}){0,2}(?:[.,]\d+)?)\s*(?:-|–|—|~|-->)\s*(\d+(?::\d{1,2}){0,2}(?:[.,]\d+)?)\]\s*(.+)$/;

/** Parse `3.5`, `00:03.5`, `00:00:03,500` into seconds. */
export function parseSubtitleTimestampSec(token: string): number | null {
  const normalized = token.trim().replace(",", ".");
  if (!normalized) return null;
  const parts = normalized.split(":");
  if (parts.length === 1) {
    const val = Number(parts[0]);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (!Number.isFinite(m) || !Number.isFinite(s) || m < 0 || s < 0) {
      return null;
    }
    return m * 60 + s;
  }
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (
      !Number.isFinite(h) ||
      !Number.isFinite(m) ||
      !Number.isFinite(s) ||
      h < 0 ||
      m < 0 ||
      s < 0
    ) {
      return null;
    }
    return h * 3600 + m * 60 + s;
  }
  return null;
}

export function hasSubtitleTimestamps(raw: string): boolean {
  return raw
    .split(/\r?\n/)
    .some((line) => TIMESTAMP_LINE_RE.test(line.trim()));
}

/**
 * Return the largest explicit end timestamp (in seconds) across timestamped lines,
 * or null if no timestamped lines exist.
 */
export function getSubtitleMaxEndSec(raw: string): number | null {
  let maxEnd: number | null = null;
  for (const rawLine of raw.split(/\r?\n/)) {
    const match = rawLine.trim().match(TIMESTAMP_LINE_RE);
    if (!match) continue;
    const endSec = parseSubtitleTimestampSec(match[2]);
    if (endSec !== null && (maxEnd === null || endSec > maxEnd)) {
      maxEnd = endSec;
    }
  }
  return maxEnd;
}

/**
 * Proportionally rescale timestamped subtitle cues to fit `targetDurationSec`.
 * Leaves plain (non-timestamped) subtitles unchanged.
 */
export function scaleTimestampedSubtitles(
  raw: string,
  targetDurationSec: number
): string {
  const maxEnd = getSubtitleMaxEndSec(raw);
  if (maxEnd === null || maxEnd <= 0) return raw;
  const target = Math.max(
    0.5,
    Number.isFinite(targetDurationSec) ? targetDurationSec : maxEnd
  );
  // Parse against an unconstrained ceiling so original cues are not prematurely clamped.
  const baseCues = parseShotSubtitles(raw, Math.max(maxEnd, target) + 1);
  if (baseCues.length === 0) return raw;

  const span = Math.max(
    0.1,
    baseCues.reduce((m, c) => Math.max(m, c.endSec), 0)
  );
  const ratio = target / span;
  const scaled: RelativeSubtitleCue[] = baseCues.map((cue) => {
    const startSec = Math.min(
      Math.max(0, Math.round(cue.startSec * ratio * 10) / 10),
      Math.max(0, target - 0.1)
    );
    const endSec = Math.min(
      target,
      Math.max(startSec + 0.1, Math.round(cue.endSec * ratio * 10) / 10)
    );
    return { startSec, endSec, text: cue.text };
  });

  for (let i = 0; i < scaled.length - 1; i++) {
    const nextStart = scaled[i + 1].startSec;
    if (scaled[i].endSec > nextStart) {
      scaled[i].endSec = Math.max(
        scaled[i].startSec + 0.1,
        Math.round(Math.max(0, nextStart - 0.1) * 10) / 10
      );
    }
  }
  return formatTimestampedSubtitles(scaled);
}

/**
 * Parse a shot's `subtitle` string into relative cues within `[0, clipDurationSec]`.
 *
 * Supported formats:
 * - Timestamped lines: `[0.2-3.8] 第一句` or `[00:00.2-00:03.8] 第一句`
 * - Plain single line: spans `[0, clipDurationSec]`
 * - Plain multi-line: split proportionally by character length across `[0, clipDurationSec]`
 */
export function parseShotSubtitles(
  raw: string,
  clipDurationSec: number
): RelativeSubtitleCue[] {
  const dur = Math.max(0.1, Number.isFinite(clipDurationSec) ? clipDurationSec : 4);
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const parsedLines = lines.map((line) => {
    const match = line.match(TIMESTAMP_LINE_RE);
    if (!match) return { text: line, startSec: null, endSec: null };
    const startSec = parseSubtitleTimestampSec(match[1]);
    const endSec = parseSubtitleTimestampSec(match[2]);
    const text = match[3].trim();
    if (startSec === null || endSec === null || !text) {
      return { text: line, startSec: null, endSec: null };
    }
    return { text, startSec, endSec };
  });

  const hasAnyTimestamp = parsedLines.some((l) => l.startSec !== null);

  if (!hasAnyTimestamp) {
    if (parsedLines.length === 1) {
      return [{ startSec: 0, endSec: dur, text: parsedLines[0].text }];
    }
    const weights = parsedLines.map((l) => Math.max(1, l.text.length));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const gap = dur > parsedLines.length * 0.4 ? 0.05 : 0;
    const usable = Math.max(0.1, dur - gap * (parsedLines.length - 1));
    let cursor = 0;
    return parsedLines.map((line, idx) => {
      const slice = (usable * weights[idx]) / totalWeight;
      const startSec = cursor;
      const endSec =
        idx === parsedLines.length - 1 ? dur : Math.min(dur, cursor + slice);
      cursor = Math.min(dur, endSec + gap);
      return {
        startSec,
        endSec: Math.max(startSec + 0.05, endSec),
        text: line.text,
      };
    });
  }

  const cues: RelativeSubtitleCue[] = [];
  for (const item of parsedLines) {
    if (item.startSec !== null && item.endSec !== null) {
      const start = Math.min(Math.max(0, item.startSec), Math.max(0, dur - 0.1));
      const rawEnd = item.endSec > start ? item.endSec : start + 0.5;
      const end = Math.min(dur, Math.max(start + 0.1, rawEnd));
      cues.push({ startSec: start, endSec: end, text: item.text });
    } else {
      const prevEnd = cues.length > 0 ? cues[cues.length - 1].endSec : 0;
      const start = Math.min(prevEnd + 0.05, Math.max(0, dur - 0.1));
      cues.push({ startSec: start, endSec: dur, text: item.text });
    }
  }

  cues.sort((a, b) => a.startSec - b.startSec);
  for (let i = 0; i < cues.length - 1; i++) {
    const nextStart = cues[i + 1].startSec;
    if (cues[i].endSec > nextStart - 0.02) {
      cues[i].endSec = Math.max(cues[i].startSec + 0.05, nextStart - 0.02);
    }
  }
  return cues;
}

function formatSecShort(sec: number): string {
  const rounded = Math.round(Math.max(0, sec) * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}.0` : String(rounded);
}

export function formatTimestampedSubtitles(cues: RelativeSubtitleCue[]): string {
  return cues
    .map((c) => c.text.trim())
    .map((text, idx) => {
      if (!text) return "";
      const c = cues[idx];
      return `[${formatSecShort(c.startSec)}-${formatSecShort(c.endSec)}] ${text}`;
    })
    .filter(Boolean)
    .join("\n");
}

export const TextModelProviderSchema = z.enum(["deepseek", "google"]);
export type TextModelProvider = z.infer<typeof TextModelProviderSchema>;

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  textModelConfigured: z.boolean(),
  textModelProvider: TextModelProviderSchema,
  textModel: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ShotRefineTargetSchema = z.enum([
  "imagePrompt",
  "videoPrompt",
  "subtitle",
  "all",
]);
export type ShotRefineTarget = z.infer<typeof ShotRefineTargetSchema>;

export const ShotRefineRequestSchema = z.object({
  target: ShotRefineTargetSchema,
  instruction: z.string().max(1000).optional().default(""),
  keyframeStrategy: StoryboardKeyframeStrategySchema.optional(),
});
export type ShotRefineRequest = z.infer<typeof ShotRefineRequestSchema>;

export const StoryboardShotRefineRequestSchema = z.object({
  shotId: z.string().trim().optional(),
  title: z.string().trim().optional().default(""),
  durationSec: z.coerce.number().positive().optional().default(4),
  mode: z.enum(["i2v", "ref2va", "t2v"]).optional().default("i2v"),
  characterIds: z.array(z.string()).optional().default([]),
  imagePrompt: z.string().optional().default(""),
  keyframePrompts: z.array(ShotKeyframePromptSchema).optional(),
  videoPrompt: z.string().optional().default(""),
  subtitle: z.string().optional().default(""),
  target: ShotRefineTargetSchema,
  instruction: z.string().max(1000).optional().default(""),
  keyframeStrategy: StoryboardKeyframeStrategySchema.optional(),
});
export type StoryboardShotRefineRequest = z.infer<
  typeof StoryboardShotRefineRequestSchema
>;

export const ShotRefineResultSchema = z.object({
  imagePrompt: z.string().optional(),
  keyframePrompts: z.array(ShotKeyframePromptSchema).optional(),
  videoPrompt: z.string().optional(),
  subtitle: z.string().optional(),
});
export type ShotRefineResult = z.infer<typeof ShotRefineResultSchema>;
