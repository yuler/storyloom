import {
  type CharacterPromptItem,
  type CharacterPromptTarget,
  type TextModelCallAction,
} from "@storyloom/shared";
import { z } from "zod";
import {
  requestTextJson,
  TEXT_MODEL_JSON_MAX_TOKENS,
  TextModelConfigError,
} from "./textModel";

export interface GenerateCharacterPromptInput {
  name: string;
  summary: string;
  description: string;
  target: CharacterPromptTarget;
  itemKey?: string;
  label?: string;
  hint?: string;
}

const SinglePromptResponseSchema = z.object({
  prompt: z.string().trim().min(1),
});

export { TextModelConfigError as DeepSeekConfigError };

export const DEEPSEEK_JSON_MAX_TOKENS = TEXT_MODEL_JSON_MAX_TOKENS;

export async function requestDeepSeekJson(input: {
  systemPrompt: string;
  userPrompt: string;
  action?: TextModelCallAction;
  fetchImpl?: typeof fetch;
  invalidJsonError?: string;
}): Promise<unknown> {
  return requestTextJson(input);
}

async function callDeepSeekJson(
  systemPrompt: string,
  userPrompt: string,
  fetchImpl: typeof fetch,
  action: TextModelCallAction
): Promise<unknown> {
  return requestDeepSeekJson({ systemPrompt, userPrompt, fetchImpl, action });
}

export async function generateCharacterGeminiPrompt(
  input: GenerateCharacterPromptInput,
  fetchImpl: typeof fetch = fetch
): Promise<CharacterPromptItem> {
  const isAvatar = input.target === "avatar";
  const isReal = input.target === "real";

  const noTextHardConstraint =
    "HARD CONSTRAINT (HIGHEST PRIORITY — STRICTLY OVERRIDES ANY LAYOUT OR STYLE REQUIREMENT): The generated image must be a 100% clean image with ZERO text, labels, annotations, arrows, color swatches/palettes, watermarks, or borders. Even if the user's requirement mentions annotations (标注), color palettes (色卡), exploded callouts (拆解), or journal/scrapbook style (手账), omit all text/labels/arrows/swatches/borders and express details visually on the character instead. ALWAYS end the generated Chinese prompt with: 「画面中不要出现任何文字、标签、箭头、色卡、水印或边框。」";

  const systemPrompt = isReal
    ? [
        "You are an expert visual director crafting an image-generation prompt for Google Gemini Nano Banana Pro (Gemini 3 Pro Image) in gemini.app. Write descriptive natural-language sentences (not keyword lists), and keep key camera/photography terms in English inside parentheses, e.g. photorealistic candid portrait, 85mm portrait.",
        "The character is newly created from a script with NO real reference photos yet. Write a prompt to generate a realistic, natural candid photograph (真实生活照) of this person based on the character profile so it can serve as the visual identity anchor for subsequent avatar and character design sheet generation.",
        "REQUIREMENTS:",
        "- Composition: 3:4 vertical natural candid portrait (front chest-up/half-body by default unless the user requirement specifies another angle), natural lighting, authentic everyday background with soft bokeh.",
        "- Style: 100% photorealistic real-person photography, natural skin texture and hair strands, NOT studio ID photo, NOT illustration or anime.",
        noTextHardConstraint,
        "- Write the prompt in natural, vivid Chinese optimized for Gemini image generation.",
        'Return ONLY valid JSON shaped as {"prompt": "..."}. No markdown fences, no extra commentary.',
      ].join("\n")
    : isAvatar
      ? [
          "You are an expert visual director crafting an image-generation prompt for Google Gemini Nano Banana Pro (Gemini 3 Pro Image) in gemini.app. Write descriptive natural-language sentences (not keyword lists), and keep key art-style / camera terms in English inside parentheses, e.g. chibi, cel-shading, photorealistic, 85mm portrait.",
          "The user will attach 1-3 real reference photos of the character in Gemini. The prompt must instruct Gemini to preserve the character's recognizable identity, facial features, hairstyle, expression vibe, and signature traits from the attached reference photos, while transforming them into a cute, stylized Q-version / chibi anime avatar headshot (Q版头像).",
          "REQUIREMENTS:",
          "- Composition: 1:1 square close-up portrait (head and shoulders / chest-up), centered, ideal as a profile avatar.",
          "- Style: Cute, clean Q-style / semi-chibi anime illustration, clean linework, expressive eyes, NOT photorealistic.",
          "- Background: Clean soft solid or subtle pastel gradient background with no clutter.",
          noTextHardConstraint,
          "- Write the prompt in natural, vivid Chinese optimized for Gemini image generation.",
          'Return ONLY valid JSON shaped as {"prompt": "..."}. No markdown fences, no extra commentary.',
        ].join("\n")
      : [
          "You are an expert visual director crafting an image-generation prompt for Google Gemini Nano Banana Pro (Gemini 3 Pro Image) in gemini.app. Write descriptive natural-language sentences (not keyword lists), and keep key art-style / camera terms in English inside parentheses, e.g. chibi, cel-shading, photorealistic, 85mm portrait.",
          "The user will attach 1-3 reference photos of the character in Gemini. The prompt must start by telling Gemini to strictly preserve the character's recognizable identity, face shape, facial features, hairstyle, hair color, and key traits from the attached reference images, then render them in the art style given in the user requirement below.",
          "ART STYLE: Follow the style in the requirement exactly. Only when it asks for a photorealistic / real-person (真人写实) look may the result be photographic; for every other style keep it a clearly illustrated or 3D-rendered character, NOT a photograph. Never blend styles.",
          "LAYOUT: ONE single 16:9 landscape character design sheet (人物定妆照，方便直接作为参考图传给视频生成模型): full-body turnaround (front, side, back) on the left with consistent proportions, and 3 head close-up expressions (calm, happy, surprised) on the right, on a clean light-gray studio background with soft even lighting. Outfit, colors, and accessories must be 100% consistent across all views.",
          "The user message contains a line starting with 「版式/画风要求」. Expand it into concrete, vivid instructions (subject to the hard constraint below). If it is absent, default to anime cel-shading with normal 7-head proportions.",
          noTextHardConstraint,
          "Write the prompt in natural, vivid Chinese optimized for Gemini image generation.",
          'Return ONLY valid JSON shaped as {"prompt": "..."}. No markdown fences, no extra commentary.',
        ].join("\n");

  const userLines = [
    `角色名：${input.name}`,
    input.summary.trim() ? `角色简介：${input.summary.trim()}` : null,
    input.description.trim() ? `角色设定：${input.description.trim()}` : null,
    input.hint?.trim()
      ? `${isAvatar || isReal ? "补充风格/要求" : "版式/画风要求"}：${input.hint.trim()}`
      : null,
  ].filter(Boolean);

  const parsedJson = await callDeepSeekJson(
    systemPrompt,
    userLines.join("\n"),
    fetchImpl,
    "character_prompt"
  );
  const validated = SinglePromptResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("DeepSeek 返回的字段不完整，请重试");
  }

  return {
    key: input.itemKey?.trim() || input.target,
    label:
      input.label?.trim() ||
      (isReal ? "真实照片" : isAvatar ? "Q 版头像" : "人物定妆照"),
    kind: input.target,
    prompt: validated.data.prompt,
  };
}

const RefineHintResponseSchema = z.object({
  hint: z.string().trim().min(1),
});

/** 优化（或在为空时撰写）用于生成 Q 版头像的风格 / 要求描述。 */
export async function refineAvatarHint(
  input: { name: string; summary: string; description: string; hint: string },
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const systemPrompt = [
    "You help refine a short style/requirement description used to generate a cute Q-version (chibi anime) 1:1 avatar headshot of a character.",
    "Rewrite the user's draft into a clearer, richer, more concrete Chinese description covering: art style, facial expression, hair/accessory details, color palette/lighting, and background.",
    "Keep every intent in the draft; stay consistent with the character info; keep it within 2-3 sentences (under 120 Chinese characters). If the draft is empty, write a fitting one from the character info.",
    "Do not mention the Gemini tool, do not write a full image prompt, no markdown.",
    'Return ONLY valid JSON shaped as {"hint": "..."}.',
  ].join("\n");

  const userLines = [
    `角色名：${input.name}`,
    input.summary.trim() ? `角色简介：${input.summary.trim()}` : null,
    input.description.trim() ? `角色设定：${input.description.trim()}` : null,
    `当前描述：${input.hint.trim() || "（空）"}`,
  ].filter(Boolean);

  const parsedJson = await callDeepSeekJson(
    systemPrompt,
    userLines.join("\n"),
    fetchImpl,
    "avatar_hint"
  );
  const validated = RefineHintResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("DeepSeek 返回的字段不完整，请重试");
  }
  return validated.data.hint;
}

const VoiceProfileResponseSchema = z.object({
  voiceProfile: z.string().trim().min(1),
});

/** 根据角色名、简介与设定，生成精炼的高辨识度中文声线设定（适配 MiniMax H3）。 */
export async function generateCharacterVoiceProfile(
  input: {
    name: string;
    summary: string;
    description: string;
    currentVoiceProfile?: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const systemPrompt = [
    "You are a voice casting director writing a concise, distinctive Chinese voice profile for a character so that MiniMax H3 keeps their voice consistent across shots.",
    "Cover 4 concrete acoustic dimensions in ONE compact Chinese sentence (25-60 Chinese characters): age & gender/type, timbre & pitch (e.g. 清亮高亢 / 低沉浑厚 / 电子合成质感), speaking pace & articulation, and signature emotional/delivery habit.",
    "Make the voice highly recognizable and distinct. Do NOT describe visual appearance or clothing. No markdown, no quotes, no prefix like '固定音色：'.",
    'Return ONLY valid JSON shaped as {"voiceProfile": "..."}.',
  ].join("\n");

  const userLines = [
    `角色名：${input.name}`,
    input.summary.trim() ? `角色简介：${input.summary.trim()}` : null,
    input.description.trim() ? `角色设定：${input.description.trim()}` : null,
    input.currentVoiceProfile?.trim()
      ? `当前声线草稿：${input.currentVoiceProfile.trim()}`
      : null,
  ].filter(Boolean);

  const parsedJson = await callDeepSeekJson(
    systemPrompt,
    userLines.join("\n"),
    fetchImpl,
    "character_voice"
  );
  const validated = VoiceProfileResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("文本模型返回的声线设定为空，请重试");
  }
  return validated.data.voiceProfile;
}
