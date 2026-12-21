import {
  DEFAULT_VIDEO_PARAMS,
  type Episode,
  type Project,
  type ResolvedVideoDefaults,
  type Shot,
  type ShotMode,
} from "./schemas";

export interface ResolvedShot {
  id: string;
  name: string;
  mode: ShotMode;
  seed: number;
  prompt: string;
  width: number;
  height: number;
  length: number;
  steps: number;
  fps: number;
  gpu: string;
  ref_image_size?: string;
}

export const NO_BGM_PROMPT = "无背景音乐。";

export const NO_SUBTITLES_PROMPT =
  "画面中严禁出现任何字幕、底部对白文字、弹幕或水印（no subtitles, no captions, no burned-in text, no watermark）。";

const CJK_TRAILING_PUNCT = /[，。！？；：、”」』）\s]$/;
const CJK_LEADING_PUNCT = /^[，。！？；：、\s]/;
const BGM_MENTION_RE =
  /(?:背景音乐|配乐|\bBGM\b|no\s+bgm|no\s+background\s+music)/i;

export function defaultStepsForMode(mode: ShotMode): number {
  return mode === "ref2va" ? 4 : DEFAULT_VIDEO_PARAMS.steps;
}

export function joinPromptParts(
  prefix: string,
  body: string,
  suffix: string
): string {
  const parts = [prefix.trim(), body.trim(), suffix.trim()].filter(Boolean);
  if (parts.length === 0) return "";
  return parts.reduce((acc, part) => {
    if (!acc) return part;
    if (CJK_TRAILING_PUNCT.test(acc) || CJK_LEADING_PUNCT.test(part)) {
      return `${acc}${part}`;
    }
    return `${acc} ${part}`;
  }, "");
}

/** Ensure every video prompt defaults to no BGM unless the prompt explicitly mentions BGM/music. */
export function appendNoBgmGuard(prompt: string): string {
  const trimmed = prompt.trim();
  if (!trimmed) return "";
  if (BGM_MENTION_RE.test(trimmed)) {
    return trimmed;
  }
  return joinPromptParts("", trimmed, NO_BGM_PROMPT);
}

/** Ensure every video prompt explicitly forbids burned-in subtitles without duplicating. */
export function appendNoSubtitlesGuard(prompt: string): string {
  const trimmed = prompt.trim();
  if (!trimmed) return "";
  if (trimmed.includes(NO_SUBTITLES_PROMPT) || /no\s+subtitles/i.test(trimmed)) {
    return trimmed;
  }
  return joinPromptParts("", trimmed, NO_SUBTITLES_PROMPT);
}

const H3_DIALOGUE_TAG_RE = /<d>[\s\S]*?<\/d>/gi;
const SPOKEN_PUNCT_RE = /[，。！？、：；…]/;

function wrapH3SpokenLine(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return "";
  return `<d>[Chinese] ${trimmed}</d>`;
}

function looksLikeSpokenCornerQuote(inner: string): boolean {
  const text = inner.trim();
  if (!text) return false;
  return text.length >= 8 || SPOKEN_PUNCT_RE.test(text);
}

function convertQuotedSpeech(text: string): string {
  return text
    .replace(/“([^”]*)”/g, (full, inner: string) => wrapH3SpokenLine(inner) || full)
    .replace(/"([^"]*)"/g, (full, inner: string) => wrapH3SpokenLine(inner) || full)
    .replace(/「([^」]*)」/g, (full, inner: string) =>
      looksLikeSpokenCornerQuote(inner) ? wrapH3SpokenLine(inner) || full : full
    );
}

/**
 * MiniMax H3 treats quotation marks as on-screen text. Rewrite spoken lines into
 * `<d>[Chinese] ...</d>` so dialogue stays in the audio track.
 */
export function formatH3SpokenDialogue(prompt: string): string {
  if (!prompt) return prompt;
  const parts: string[] = [];
  let last = 0;
  for (const match of prompt.matchAll(H3_DIALOGUE_TAG_RE)) {
    const idx = match.index ?? 0;
    parts.push(convertQuotedSpeech(prompt.slice(last, idx)));
    parts.push(match[0]);
    last = idx + match[0].length;
  }
  parts.push(convertQuotedSpeech(prompt.slice(last)));
  return parts.join("");
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Partial<T> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined && value !== null) {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

export function resolveDefaults(
  project: Pick<Project, "defaults">,
  episode?: Pick<Episode, "defaults"> | null
): ResolvedVideoDefaults {
  return {
    ...DEFAULT_VIDEO_PARAMS,
    ...stripUndefined(project.defaults ?? {}),
    ...stripUndefined(episode?.defaults ?? {}),
  };
}

export function resolveShot(
  project: Pick<Project, "stylePrefix" | "styleSuffix" | "defaults">,
  episode: Pick<Episode, "defaults">,
  shot: Pick<Shot, "id" | "name" | "prompt" | "mode" | "seed" | "length">
): ResolvedShot {
  const merged = resolveDefaults(project, episode);
  const length = shot.length ?? merged.length;
  const explicitSteps = episode?.defaults?.steps ?? project.defaults?.steps;
  const steps = explicitSteps ?? defaultStepsForMode(shot.mode);
  const prompt = formatH3SpokenDialogue(
    appendNoSubtitlesGuard(
      appendNoBgmGuard(
        joinPromptParts(
          project.stylePrefix ?? "",
          shot.prompt ?? "",
          project.styleSuffix ?? ""
        )
      )
    )
  );

  return {
    id: shot.id,
    name: shot.name,
    mode: shot.mode,
    seed: shot.seed,
    prompt,
    width: merged.width,
    height: merged.height,
    length,
    steps,
    fps: merged.fps,
    gpu: merged.gpu,
    ...(merged.ref_image_size ? { ref_image_size: merged.ref_image_size } : {}),
  };
}
