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

export const H3_I2VA_ALIGNMENT =
  "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.";

export const H3_I2VA_LAST_FRAME_ALIGNMENT =
  "At the end of the target video, <Picture 2> (from [Shot 1]) is fully referenced.";

export const H3_CLEAN_FRAME_CUE =
  "Clean full-bleed picture from edge to edge.";

export const H3_DEFAULT_SOUNDSCAPE =
  "Natural room tone and the physical sounds of the visible action continue throughout.";

export const H3_SILENT_SOUNDSCAPE =
  "Silent of any speech, dialogue, voiceover, narration, or vocalizations; only subtle natural ambient room tone and quiet realistic physical foley.";

const CJK_TRAILING_PUNCT = /[，。！？；：、”」』）\s]$/;
const CJK_LEADING_PUNCT = /^[，。！？；：、\s]/;
const BGM_MENTION_RE =
  /(?:背景音乐|配乐|\bBGM\b|no\s+bgm|no\s+background\s+music)/i;
const OFFICIAL_PROMPT_RE = /integrated_multimodal_description\s*:/i;
const SPEAKER_ID_RE = /\(S\d+(?:,S\d+)*\)/;
const SUBTITLE_BAN_RE =
  /(?:画面中)?严禁出现任何字幕[^。]*。?|\(?\s*no subtitles[^)\n]*\)?\.?/gi;
const NO_DIALOGUE_PREFIX_RE =
  /(?:无对白|没有对白|无人声|无旁白|无背景音(?:乐)?|没有背景音(?:乐)?)[，,。、；;\s]*/g;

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

const H3_DIALOGUE_TAG_RE = /<d>[\s\S]*?<\/d>/gi;
const SPOKEN_PUNCT_RE = /[，。！？、：；…]/;
const SPEECH_INTRO_RE =
  /(?:说|说道|问|问道|喊|喊道|叫|叫道|答|答道|回应|回复|笑|笑着说|叹|叹气|嘀咕|喃喃|自语|念|唱|吐槽|道|低语|质问|追问|解释|提醒|催促)\s*[：:]?\s*$|[:：]\s*$/;

function wrapH3SpokenLine(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return "";
  return `<d>[Chinese] ${trimmed}</d>`;
}

function looksLikeSpokenQuote(inner: string, preceding: string): boolean {
  const text = inner.trim();
  if (!text) return false;
  if (text.length >= 8 || SPOKEN_PUNCT_RE.test(text)) return true;
  return SPEECH_INTRO_RE.test(preceding);
}

function convertQuotedSpeech(text: string): string {
  return text.replace(
    /“([^”]*)”|"([^"]*)"|「([^」]*)」/g,
    (full, curly?: string, straight?: string, corner?: string, offset?: number) => {
      const inner = curly ?? straight ?? corner ?? "";
      const preceding = text.slice(Math.max(0, (offset ?? 0) - 16), offset ?? 0);
      return looksLikeSpokenQuote(inner, preceding)
        ? wrapH3SpokenLine(inner) || full
        : full;
    }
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

function stripLegacyGuards(prompt: string): string {
  return prompt
    .replaceAll(NO_SUBTITLES_PROMPT, "")
    .replace(SUBTITLE_BAN_RE, "")
    .replaceAll(NO_BGM_PROMPT, "")
    .replace(NO_DIALOGUE_PREFIX_RE, "")
    .replace(/[^\S\n]{2,}/g, " ")
    .trim();
}

function ensureSpeakerIds(prompt: string): string {
  if (!/<d>/i.test(prompt) || SPEAKER_ID_RE.test(prompt)) return prompt;
  let nextId = 1;
  return prompt.replace(/<d>/gi, () => `(S${nextId++}) <d>`);
}

export function formatH3Ref2vaAlignment(refCount = 1): string {
  const count = Math.max(1, Math.floor(refCount));
  if (count === 1) {
    return "Use <Picture 1> solely as the character's appearance and outfit reference; render a single continuous cinematic scene without reproducing any sheet layout, multi-view grid, color swatches, or labels from the reference.";
  }
  const refs = Array.from({ length: count }, (_, i) => `<Picture ${i + 1}>`).join(", ");
  return `Use ${refs} solely as the characters' appearance and outfit references; render a single continuous cinematic scene without reproducing any sheet layout, multi-view grids, color swatches, or labels from the references.`;
}

function officialFields(
  description: string,
  soundscape: string,
  music: string
): string {
  const shotBody = /^\[Shot\s*1\]/i.test(description)
    ? description
    : `[Shot 1] ${description}`;
  const framedBody = shotBody.includes(H3_CLEAN_FRAME_CUE)
    ? shotBody
    : `${shotBody} ${H3_CLEAN_FRAME_CUE}`;
  return [
    `integrated_multimodal_description: ${framedBody}`,
    `overall_soundscape: ${soundscape}`,
    `non_diegetic_music: ${music}`,
  ].join("\n\n");
}

/** Wrap a shot body in MiniMax H3's official multimodal prompt structure. */
export function formatH3OfficialPrompt(
  mode: ShotMode,
  prompt: string,
  opts?: { refCount?: number; hasLastFrame?: boolean }
): string {
  const spoken = formatH3SpokenDialogue(prompt);
  const cleaned = stripLegacyGuards(spoken);
  if (!cleaned) return "";

  const hasDialogue = /<d>/i.test(cleaned);
  const soundscape = hasDialogue ? H3_DEFAULT_SOUNDSCAPE : H3_SILENT_SOUNDSCAPE;
  const music = BGM_MENTION_RE.test(cleaned)
    ? "The background music described in the shot."
    : "N/A";

  let body = cleaned;
  if (OFFICIAL_PROMPT_RE.test(cleaned)) {
    body = cleaned
      .replace(SUBTITLE_BAN_RE, "")
      .replaceAll(NO_SUBTITLES_PROMPT, "")
      .trim();
  } else {
    const withSpeaker = ensureSpeakerIds(cleaned);
    const withRef =
      mode === "ref2va" && !/<Picture\s*\d+>/i.test(withSpeaker)
        ? `${formatH3Ref2vaAlignment(opts?.refCount)} ${withSpeaker}`
        : withSpeaker;
    body = officialFields(withRef, soundscape, music);
  }

  if (mode === "i2v" && !body.startsWith(H3_I2VA_ALIGNMENT)) {
    const alignment = opts?.hasLastFrame
      ? `${H3_I2VA_ALIGNMENT} ${H3_I2VA_LAST_FRAME_ALIGNMENT}`
      : H3_I2VA_ALIGNMENT;
    return `${alignment}\n\n${body}`;
  }
  return body;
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
  shot: Pick<Shot, "id" | "name" | "prompt" | "mode" | "seed" | "length"> & {
    refCount?: number;
    hasLastFrame?: boolean;
  }
): ResolvedShot {
  const merged = resolveDefaults(project, episode);
  const length = shot.length ?? merged.length;
  const explicitSteps = episode?.defaults?.steps ?? project.defaults?.steps;
  const steps = explicitSteps ?? defaultStepsForMode(shot.mode);
  const prompt = formatH3OfficialPrompt(
    shot.mode,
    joinPromptParts(
      project.stylePrefix ?? "",
      shot.prompt ?? "",
      project.styleSuffix ?? ""
    ),
    { refCount: shot.refCount, hasLastFrame: shot.hasLastFrame }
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
