import { extractH3Soundscape, sanitizeH3Prompt } from "./h3Sanitize";
import {
  DEFAULT_VIDEO_PARAMS,
  type Episode,
  type Project,
  type ResolvedVideoDefaults,
  type Shot,
  type ShotMode,
} from "./schemas";

export interface ShotSpeakerVoice {
  name: string;
  voiceProfile: string;
  /** True when the character is explicitly linked to this shot (canvas or storyboard). */
  linked?: boolean;
}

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
  /** Compile-time lossless sanitization changes applied outside `<d>` tags (for observability). */
  sanitizedChanges?: string[];
  /** Objective ambient/foley text extracted into `overall_soundscape`. */
  extractedSoundscape?: string;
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

// H3 samples at cfg 1 without a negative branch, so naming what to avoid
// ("no voiceover", "silent of speech") adds it. Keep both audio fields positive.
export const H3_DEFAULT_SOUNDSCAPE =
  "Speech consists solely of the tagged <d> lines from the listed speakers. Natural room tone and the physical sounds of the visible action continue throughout.";

export const H3_SILENT_SOUNDSCAPE =
  "Subtle natural ambient room tone and quiet realistic physical foley of the visible action.";

const CJK_TRAILING_PUNCT = /[，。！？；：、”」』）\s]$/;
const CJK_LEADING_PUNCT = /^[，。！？；：、\s]/;
const BGM_MENTION_RE =
  /(?:背景音乐|配乐|\bBGM\b|background\s+music)/i;
const NEGATED_BGM_RE =
  /(?:无|没有|不要|严禁|禁用|去除|去掉)\s*(?:背景音乐|配乐|BGM)|\bno\s+(?:background\s+music|bgm)\b/gi;
const OFFICIAL_PROMPT_RE = /^\s*integrated_multimodal_description\s*:/im;
const SPEAKER_ID_RE = /\(S\d+(?:,S\d+)*\)/i;
const SPEAKER_WINDOW_CHARS = 240;
const VOICEOVER_CUE_RE = /\b(?:voice[\s-]?over|narrator|narration)\b|旁白|画外音/i;
const SENTENCE_BOUNDARY_RE = /[.!?。！？\n]/g;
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

function mapOutsideDialogueTags(
  text: string,
  fn: (segment: string) => string
): string {
  const parts: string[] = [];
  let last = 0;
  for (const match of text.matchAll(H3_DIALOGUE_TAG_RE)) {
    const idx = match.index ?? 0;
    parts.push(fn(text.slice(last, idx)));
    parts.push(match[0]);
    last = idx + match[0].length;
  }
  parts.push(fn(text.slice(last)));
  return parts.join("");
}

function stripLegacyGuards(prompt: string): string {
  return mapOutsideDialogueTags(prompt, (seg) =>
    seg
      .replaceAll(NO_SUBTITLES_PROMPT, "")
      .replace(SUBTITLE_BAN_RE, "")
      .replaceAll(NO_BGM_PROMPT, "")
      .replace(NO_DIALOGUE_PREFIX_RE, "")
      .replace(/[^\S\n]{2,}/g, " ")
  ).trim();
}

function hasPositiveBgmMention(prompt: string): boolean {
  let found = false;
  mapOutsideDialogueTags(prompt, (seg) => {
    const withoutNegated = seg.replace(NEGATED_BGM_RE, "");
    if (BGM_MENTION_RE.test(withoutNegated)) {
      found = true;
    }
    return seg;
  });
  return found;
}

interface SpeakerBinding {
  tag: string;
  name: string;
  voiceProfile: string;
}

function sliceCurrentSentence(text: string): string {
  let lastEnd = 0;
  for (const m of text.matchAll(SENTENCE_BOUNDARY_RE)) {
    lastEnd = (m.index ?? 0) + m[0].length;
  }
  return text.slice(lastEnd);
}

function findMatchingSpeaker(
  windowText: string,
  candidates: readonly ShotSpeakerVoice[],
  singleLinkedFallback: ShotSpeakerVoice | null
): ShotSpeakerVoice | null {
  let best: ShotSpeakerVoice | null = null;
  let bestIdx = -1;
  for (const c of candidates) {
    const idx = windowText.lastIndexOf(c.name);
    if (
      idx > bestIdx ||
      (idx === bestIdx && idx >= 0 && best && c.name.length > best.name.length)
    ) {
      best = c;
      bestIdx = idx;
    }
  }
  return best ?? singleLinkedFallback;
}

function bindSpeakersAndVoices(
  prompt: string,
  speakerVoices?: readonly ShotSpeakerVoice[]
): { text: string; bindings: SpeakerBinding[] } {
  if (!/<d>/i.test(prompt)) return { text: prompt, bindings: [] };

  const validVoices = (speakerVoices ?? [])
    .map((v) => ({
      name: v.name.trim(),
      voiceProfile: v.voiceProfile.trim(),
      linked: v.linked,
    }))
    .filter((v) => v.name.length > 0 && v.voiceProfile.length > 0);

  const hasExplicitLinked = validVoices.some((v) => v.linked !== undefined);
  const linkedPool = hasExplicitLinked
    ? validVoices.filter((v) => v.linked)
    : validVoices;
  const singleLinkedFallback =
    linkedPool.length === 1 ? linkedPool[0] : null;

  const hasExistingIds = SPEAKER_ID_RE.test(prompt);
  const tagByName = new Map<string, string>();
  const bindingByTag = new Map<string, SpeakerBinding>();
  let nextId = 1;
  const usedTags = new Set<string>();
  for (const m of prompt.matchAll(/\((S\d+(?:,S\d+)*)\)/gi)) {
    for (const part of m[1].split(",")) {
      usedTags.add(part.toUpperCase());
    }
  }
  const allocTag = () => {
    while (usedTags.has(`S${nextId}`)) nextId += 1;
    const tag = `S${nextId++}`;
    usedTags.add(tag);
    return tag;
  };

  let out = "";
  let lastEnd = 0;
  for (const match of prompt.matchAll(/<d>/gi)) {
    const idx = match.index ?? 0;
    const beforeAll = prompt.slice(lastEnd, idx);
    // English descriptions are longer than Chinese ones, so look far enough
    // back to reach the `名字 (Sx)` that introduces this line.
    const windowStart = Math.max(lastEnd, idx - SPEAKER_WINDOW_CHARS);
    const windowText = prompt.slice(windowStart, idx);
    const tagGroupMatches = Array.from(
      windowText.matchAll(/\((S\d+(?:,S\d+)*)\)/gi)
    );
    const tagEntries = tagGroupMatches.flatMap((tm) =>
      tm[1].split(",").map((t) => ({
        tag: t.toUpperCase(),
        index: tm.index ?? 0,
      }))
    );

    if (tagEntries.length > 0) {
      if (validVoices.length > 0) {
        const isVoiceover = VOICEOVER_CUE_RE.test(windowText);
        for (const te of tagEntries) {
          const { tag } = te;
          if (bindingByTag.has(tag)) continue;
          const beforeTag = windowText.slice(0, te.index);
          const sameSentence = sliceCurrentSentence(beforeTag);
          const fallback =
            !isVoiceover && tagEntries.length === 1
              ? singleLinkedFallback
              : null;
          const matched = findMatchingSpeaker(
            sameSentence,
            validVoices,
            fallback
          );
          if (matched) {
            tagByName.set(matched.name, tag);
            bindingByTag.set(tag, {
              tag,
              name: matched.name,
              voiceProfile: matched.voiceProfile,
            });
          }
        }
      }
      out += beforeAll + match[0];
    } else if (!hasExistingIds) {
      const isVoiceover = VOICEOVER_CUE_RE.test(windowText);
      const searchText = isVoiceover
        ? sliceCurrentSentence(windowText)
        : windowText;
      const matched =
        validVoices.length > 0
          ? findMatchingSpeaker(
              searchText,
              validVoices,
              isVoiceover ? null : singleLinkedFallback
            )
          : null;
      let tag: string;
      if (matched) {
        tag = tagByName.get(matched.name) ?? allocTag();
        tagByName.set(matched.name, tag);
        if (!bindingByTag.has(tag)) {
          bindingByTag.set(tag, {
            tag,
            name: matched.name,
            voiceProfile: matched.voiceProfile,
          });
        }
      } else {
        tag = allocTag();
      }
      out += `${beforeAll}(${tag}) ${match[0]}`;
    } else {
      out += beforeAll + match[0];
    }

    lastEnd = idx + match[0].length;
  }
  out += prompt.slice(lastEnd);

  return { text: out, bindings: Array.from(bindingByTag.values()) };
}

function formatVoiceProfileClause(bindings: readonly SpeakerBinding[]): string {
  if (bindings.length === 0) return "";
  const items = bindings.map((b) => {
    const safeName = b.name.replace(/[\r\n]+/g, " ").trim();
    const safeProfile = b.voiceProfile
      .replace(/[\r\n]+/g, " ")
      .replace(/[。.；;\s]+$/, "")
      .trim();
    return `(${b.tag}) ${safeName}: ${safeProfile}`;
  });
  return `Speaker voice profiles: ${items.join(". ")}.`;
}

export function formatH3Ref2vaAlignment(refCount = 1): string {
  const safeRefCount = Number.isFinite(refCount) ? refCount : 1;
  const count = Math.min(16, Math.max(1, Math.floor(safeRefCount)));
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

export interface H3CompiledPrompt {
  prompt: string;
  sanitizedChanges: string[];
  extractedSoundscape: string;
}

/** Compile a shot body into MiniMax H3's official multimodal prompt structure with observability metadata. */
export function compileH3OfficialPrompt(
  mode: ShotMode,
  prompt: string,
  opts?: {
    refCount?: number;
    hasLastFrame?: boolean;
    speakerVoices?: readonly ShotSpeakerVoice[];
  }
): H3CompiledPrompt {
  const spoken = formatH3SpokenDialogue(prompt);
  const legacyCleaned = stripLegacyGuards(spoken);
  if (!legacyCleaned) {
    return { prompt: "", sanitizedChanges: [], extractedSoundscape: "" };
  }

  const isAlreadyOfficial = OFFICIAL_PROMPT_RE.test(legacyCleaned);
  const sanitized = isAlreadyOfficial
    ? { text: legacyCleaned, changes: [] }
    : sanitizeH3Prompt(legacyCleaned);
  const split = isAlreadyOfficial
    ? { body: sanitized.text, soundscape: "" }
    : extractH3Soundscape(sanitized.text);
  const cleaned = split.body || sanitized.text;
  const extractedSoundscape = split.body ? split.soundscape : "";

  const hasDialogue = /<d>/i.test(cleaned);
  const { text: withSpeaker, bindings } = hasDialogue
    ? bindSpeakersAndVoices(cleaned, opts?.speakerVoices)
    : { text: cleaned, bindings: [] };
  const voiceClause = formatVoiceProfileClause(bindings);
  const foleyClause = extractedSoundscape
    ? `Ambient & foley: ${extractedSoundscape}.`
    : "";

  const baseSoundscape = hasDialogue
    ? H3_DEFAULT_SOUNDSCAPE
    : H3_SILENT_SOUNDSCAPE;
  const soundscape = [baseSoundscape, foleyClause, voiceClause]
    .filter(Boolean)
    .join(" ");

  const music = hasPositiveBgmMention(sanitized.text)
    ? "The background music described in the shot."
    : "N/A";

  let body = cleaned;
  if (isAlreadyOfficial) {
    body = mapOutsideDialogueTags(withSpeaker, (seg) =>
      seg.replace(SUBTITLE_BAN_RE, "").replaceAll(NO_SUBTITLES_PROMPT, "")
    ).trim();
    if (voiceClause && !body.includes("Speaker voice profiles:")) {
      if (/overall_soundscape:/i.test(body)) {
        body = body.replace(
          /(overall_soundscape:[^\n]*)/i,
          (_m, line: string) => `${line} ${voiceClause}`
        );
      } else {
        body = `${body}\n\noverall_soundscape: ${H3_DEFAULT_SOUNDSCAPE} ${voiceClause}`;
      }
    }
  } else {
    const withRef =
      mode === "ref2va" && !/<Picture\s*\d+>/i.test(withSpeaker)
        ? `${formatH3Ref2vaAlignment(opts?.refCount)} ${withSpeaker}`
        : withSpeaker;
    body = officialFields(withRef, soundscape, music);
  }

  let finalPrompt = body;
  if (mode === "i2v") {
    if (!body.startsWith(H3_I2VA_ALIGNMENT)) {
      finalPrompt = `${
        opts?.hasLastFrame
          ? `${H3_I2VA_ALIGNMENT} ${H3_I2VA_LAST_FRAME_ALIGNMENT}`
          : H3_I2VA_ALIGNMENT
      }\n\n${body}`;
    } else if (
      opts?.hasLastFrame &&
      !body.includes(H3_I2VA_LAST_FRAME_ALIGNMENT)
    ) {
      finalPrompt = `${H3_I2VA_ALIGNMENT} ${H3_I2VA_LAST_FRAME_ALIGNMENT}${body.slice(H3_I2VA_ALIGNMENT.length)}`;
    }
  }

  return {
    prompt: finalPrompt,
    sanitizedChanges: sanitized.changes,
    extractedSoundscape,
  };
}

/** Wrap a shot body in MiniMax H3's official multimodal prompt structure. */
export function formatH3OfficialPrompt(
  mode: ShotMode,
  prompt: string,
  opts?: {
    refCount?: number;
    hasLastFrame?: boolean;
    speakerVoices?: readonly ShotSpeakerVoice[];
  }
): string {
  return compileH3OfficialPrompt(mode, prompt, opts).prompt;
}

const FORBIDDEN_PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Partial<T> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) continue;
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
    speakerVoices?: readonly ShotSpeakerVoice[];
  }
): ResolvedShot {
  const merged = resolveDefaults(project, episode);
  const length = shot.length ?? merged.length;
  const explicitSteps = episode?.defaults?.steps ?? project.defaults?.steps;
  const steps = explicitSteps ?? defaultStepsForMode(shot.mode);
  // Project style text is written for Gemini keyframes (often in Chinese). For
  // i2v/ref2va the look already comes from the first frame or reference
  // images, and Chinese text outside `<d>` risks being spoken by H3, so only
  // text-only t2v keeps the project style.
  const useProjectStyle = shot.mode === "t2v";
  const compiled = compileH3OfficialPrompt(
    shot.mode,
    joinPromptParts(
      useProjectStyle ? project.stylePrefix ?? "" : "",
      shot.prompt ?? "",
      useProjectStyle ? project.styleSuffix ?? "" : ""
    ),
    {
      refCount: shot.refCount,
      hasLastFrame: shot.hasLastFrame,
      speakerVoices: shot.speakerVoices,
    }
  );

  return {
    id: shot.id,
    name: shot.name,
    mode: shot.mode,
    seed: shot.seed,
    prompt: compiled.prompt,
    width: merged.width,
    height: merged.height,
    length,
    steps,
    fps: merged.fps,
    gpu: merged.gpu,
    ...(merged.ref_image_size ? { ref_image_size: merged.ref_image_size } : {}),
    ...(compiled.sanitizedChanges.length > 0
      ? { sanitizedChanges: compiled.sanitizedChanges }
      : {}),
    ...(compiled.extractedSoundscape
      ? { extractedSoundscape: compiled.extractedSoundscape }
      : {}),
  };
}
