/**
 * Lossless compile-time sanitization & soundscape splitting for MiniMax H3 prompts.
 *
 * All transformations operate strictly outside `<d>...</d>` dialogue tags so
 * spoken lines are never altered.
 */

const H3_DIALOGUE_TAG_RE = /<d>[\s\S]*?<\/d>/gi;

const EXPLICIT_SOUNDSCAPE_TAIL_RE =
  /(?:^|[\n。！？；;.!?])\s*(?:SFX|Sound\s+effects|Ambience|音效|环境音|现场音效|背景音效|声音)\s*[：:]\s*([^\n]+?)\s*$/i;

const IMPLICIT_SOUNDSCAPE_SENTENCE_RE =
  /^(?:伴随(?:着)?|室内安静[，,]|现场响起|结尾伴随(?:着)?|背景(?:只有|仅有)|只有|仅有)[\s\S]*(?:声|底噪|音效|低鸣|回响|蜂鸣|提示音|滴答|摩擦|脚步|碰撞|敲击|轻响|闷响|响声)[。！!]?$/;

/** Clauses outside `<d>` that inline fixed character voice profiles (already injected into overall_soundscape). */
const VOICE_PROFILE_MARKER_RE =
  /(?:(?:偏)?清亮|高亢|低沉|浑厚|磁性|冷淡平直|电子\s*AI|AI\s*合成音|合成音|青年男声|青年女声|中年男声|中年女声|中低音男声|少年音|少女音|大叔音|萝莉音|御姐音|播音腔男声|播音腔女声)[\s\S]{0,40}?(?:男声|女声|童声|合成音|嗓音|声线)/;

const VOICE_MODIFIER_ONLY_RE =
  /^(?:语速偏快|语速偏慢|语速轻快|语速急促|中气十足|几乎无情绪起伏|毫无情绪起伏|字正腔圆|带点[\u4e00-\u9fa5]{1,8}感|略带[\u4e00-\u9fa5]{1,8}感|满带[\u4e00-\u9fa5]{1,8}感|却礼貌十足|平淡得像[\u4e00-\u9fa5]{2,8}|瞬间破功[\u4e00-\u9fa5]{0,4}|刻意拔高[\u4e00-\u9fa5]{0,4}|爽朗得意|饶有兴致|得意洋洋|笑里藏刀|难以置信|冷漠无情|礼貌平稳|充满[\u4e00-\u9fa5]{2,6})[、，,\s]*$/;

const VISUAL_ANCHOR_RE = /(?:镜头|画面|近景|中景|全景|特写|推|拉|摇|站起|坐|转身|抬手|点头|摇头|瞪大|屏幕)/;
const SPEAKER_TAG_RE = /\(S\d+(?:,S\d+)*\)/i;

interface OnomatopoeiaRule {
  re: RegExp;
  replacement: string;
  label: string;
}

const ONOMATOPOEIA_RULES: readonly OnomatopoeiaRule[] = [
  { re: /乒乒乓乓/g, replacement: "碰撞", label: "乒乒乓乓→碰撞" },
  { re: /咔哒作响的?/g, replacement: "", label: "咔哒作响" },
  { re: /咔嚓(?:一声|音效|声)?/g, replacement: "", label: "咔嚓" },
  { re: /哐当(?:一声)?/g, replacement: "", label: "哐当" },
  { re: /咔哒(?:一声)?/g, replacement: "", label: "咔哒" },
  { re: /啪(?:地|的一声)/g, replacement: "", label: "啪地" },
  { re: /叮(?:地|的一声)/g, replacement: "", label: "叮地" },
  { re: /哔(?:一声|警报)/g, replacement: "警报", label: "哔→警报" },
  { re: /哗啦(?:一下|一声)?/g, replacement: "", label: "哗啦" },
  { re: /嗡嗡(?:作响)?/g, replacement: "", label: "嗡嗡" },
  { re: /咕噜(?:滚动)?/g, replacement: "滚动", label: "咕噜→滚动" },
  { re: /吱呀(?:作响|一声)?/g, replacement: "", label: "吱呀" },
  { re: /滋啦(?:一声)?/g, replacement: "", label: "滋啦" },
  { re: /扑腾/g, replacement: "急促", label: "扑腾→急促" },
];

export interface H3SanitizeResult {
  text: string;
  changes: string[];
}

export interface H3SoundscapeSplitResult {
  body: string;
  soundscape: string;
}

function mapOutsideDialogue(
  text: string,
  fn: (narrative: string) => string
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

function cleanPunctuation(text: string): string {
  return text
    .replace(/([，,、；;])\s*[，,、；;]+/g, "$1")
    .replace(/[，,、]\s*([。！？；;：:])/g, "$1")
    .replace(/([。！？])\s*[，,、]+/g, "$1")
    .replace(/^\s*[，,、；;]+\s*/g, "")
    .replace(/发出\s*声响/g, "发出碰撞声响")
    .replace(/伴随一声\s*，/g, "")
    .replace(/一声清脆的定格\s*后/g, "画面定格后")
    .replace(/一声清脆的定格\s*伴随/g, "画面定格并伴随")
    .replace(/[^\S\n]{2,}/g, " ");
}

function stripVoiceProfileClauses(
  narrative: string,
  changes: string[]
): string {
  // Split into sentence/clause tokens preserving separators.
  const tokens = narrative.split(/([，,。！？；;\n]+)/);
  const out: string[] = [];
  let prevWasVoiceClause = false;

  for (let i = 0; i < tokens.length; i += 2) {
    const clause = tokens[i] ?? "";
    const sep = tokens[i + 1] ?? "";
    const trimmed = clause.trim();

    if (!trimmed) {
      if (!prevWasVoiceClause) out.push(clause + sep);
      continue;
    }

    const hasSpeakerTag = SPEAKER_TAG_RE.test(trimmed);
    const hasVisualAnchor = VISUAL_ANCHOR_RE.test(trimmed);

    if (
      !hasSpeakerTag &&
      !hasVisualAnchor &&
      VOICE_PROFILE_MARKER_RE.test(trimmed)
    ) {
      changes.push(`声线词:${trimmed}`);
      prevWasVoiceClause = true;
      continue;
    }

    if (prevWasVoiceClause && !hasSpeakerTag && VOICE_MODIFIER_ONLY_RE.test(trimmed)) {
      changes.push(`声线修饰:${trimmed}`);
      continue;
    }

    // Also strip inline "用<voice profile>..." fragments right before a speech verb
    const inlineCleaned = clause.replace(
      /用?(?:偏)?(?:清亮|高亢|低沉|浑厚|磁性|冷淡平直)[^，。！？；:：]{2,36}(?:男声|女声|童声|合成音)(?:[、，][^，。！？；:：]{1,18})*(?:背景音)?(?:响起)?/g,
      (m) => {
        changes.push(`声线词:${m.trim()}`);
        return "";
      }
    );

    prevWasVoiceClause = false;
    out.push(inlineCleaned + sep);
  }

  return out.join("");
}

function stripOnomatopoeia(narrative: string, changes: string[]): string {
  let text = narrative;
  for (const rule of ONOMATOPOEIA_RULES) {
    if (rule.re.test(text)) {
      rule.re.lastIndex = 0;
      changes.push(`拟声词:${rule.label}`);
      text = text.replace(rule.re, rule.replacement);
    }
  }
  return text;
}

/**
 * Losslessly sanitize narrative segments (strictly outside `<d>...</d>`) by
 * stripping inline fixed voice-profile clauses and Chinese onomatopoeia.
 */
export function sanitizeH3Prompt(prompt: string): H3SanitizeResult {
  if (!prompt) return { text: prompt, changes: [] };
  const changes: string[] = [];

  const cleaned = mapOutsideDialogue(prompt, (seg) => {
    let next = stripVoiceProfileClauses(seg, changes);
    next = stripOnomatopoeia(next, changes);
    return cleanPunctuation(next);
  });

  return {
    text: cleaned.trim(),
    changes,
  };
}

function normalizeSoundscapeText(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, " ")
    .trim()
    .replace(/^(?:伴随(?:着)?|结尾伴随(?:着)?)\s*/, "")
    .replace(/[。！!.]+$/, "")
    .trim();
}

/**
 * Extract trailing explicit (`SFX:` / `音效：` / `环境音：`) or standalone objective
 * foley/ambient sentence from the shot prompt so it can be placed into H3's
 * `overall_soundscape:` field instead of `integrated_multimodal_description:`.
 */
export function extractH3Soundscape(prompt: string): H3SoundscapeSplitResult {
  if (!prompt) return { body: prompt, soundscape: "" };

  // Find the index right after the last `</d>` tag so we only inspect the tail.
  let tailStart = 0;
  for (const m of prompt.matchAll(H3_DIALOGUE_TAG_RE)) {
    tailStart = (m.index ?? 0) + m[0].length;
  }

  const head = prompt.slice(0, tailStart);
  const tail = prompt.slice(tailStart);

  // 1. Explicit label anywhere in the trailing segment (e.g. `音效：...` or `环境音：...`)
  const explicitMatch = tail.match(EXPLICIT_SOUNDSCAPE_TAIL_RE);
  if (explicitMatch && explicitMatch[1]) {
    const matchStart = explicitMatch.index ?? 0;
    const leadChar = tail[matchStart];
    const keepSep = /^[。！？.!?]$/.test(leadChar ?? "") ? leadChar! : "";
    const newTail = (tail.slice(0, matchStart) + keepSep).trim();
    const body = `${head}${newTail ? (head && !/[\s，。！？；：]$/.test(head) ? " " : "") + newTail : ""}`.trim();
    return {
      body,
      soundscape: normalizeSoundscapeText(explicitMatch[1]),
    };
  }

  // 2. Fallback: standalone trailing sound sentence (either right after `</d>` or after `。`/`\n`)
  const trimmedTail = tail.trim();
  if (!trimmedTail) return { body: prompt, soundscape: "" };

  // Case 2a: whole tail after `</d>` is a single standalone sound sentence
  if (tailStart > 0 && IMPLICIT_SOUNDSCAPE_SENTENCE_RE.test(trimmedTail)) {
    return {
      body: head.trim(),
      soundscape: normalizeSoundscapeText(trimmedTail),
    };
  }

  // Case 2b: final sentence separated by `。` or `\n` in the tail
  const sepMatch = tail.match(/([\s\S]*[。\n])\s*([^。\n]+)$/);
  if (sepMatch && sepMatch[2]) {
    const candidate = sepMatch[2].trim();
    if (IMPLICIT_SOUNDSCAPE_SENTENCE_RE.test(candidate)) {
      const before = sepMatch[1].trim();
      const body = `${head}${before ? (head && !/[\s，。！？；：]$/.test(head) ? " " : "") + before : ""}`.trim();
      return {
        body,
        soundscape: normalizeSoundscapeText(candidate),
      };
    }
  }

  return { body: prompt, soundscape: "" };
}
