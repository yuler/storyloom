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

export const NO_SUBTITLES_PROMPT =
  "画面中严禁出现任何字幕、底部对白文字、弹幕或水印（no subtitles, no captions, no burned-in text, no watermark）。";

const CJK_TRAILING_PUNCT = /[，。！？；：、\s]$/;
const CJK_LEADING_PUNCT = /^[，。！？；：、\s]/;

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

/** Ensure every video prompt explicitly forbids burned-in subtitles without duplicating. */
export function appendNoSubtitlesGuard(prompt: string): string {
  const trimmed = prompt.trim();
  if (!trimmed) return "";
  if (trimmed.includes(NO_SUBTITLES_PROMPT) || /no\s+subtitles/i.test(trimmed)) {
    return trimmed;
  }
  return joinPromptParts("", trimmed, NO_SUBTITLES_PROMPT);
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
  const prompt = appendNoSubtitlesGuard(
    joinPromptParts(
      project.stylePrefix ?? "",
      shot.prompt ?? "",
      project.styleSuffix ?? ""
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
    steps: merged.steps,
    fps: merged.fps,
    gpu: merged.gpu,
    ...(merged.ref_image_size ? { ref_image_size: merged.ref_image_size } : {}),
  };
}
