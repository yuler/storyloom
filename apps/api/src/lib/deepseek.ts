import {
  type CharacterPromptItem,
  type CharacterPromptTarget,
} from "@storyloom/shared";
import { z } from "zod";
import { getDeepSeekConfig } from "../config";

export interface GenerateCharacterPromptInput {
  name: string;
  summary: string;
  description: string;
  target: CharacterPromptTarget;
  itemKey?: string;
  label?: string;
  outfitSummary?: string;
  hint?: string;
}

export interface GenerateCharacterOutfitPromptInput {
  characterName: string;
  summary: string;
  description: string;
  outfitName: string;
  outfitDescription: string;
  hint?: string;
}

const SinglePromptResponseSchema = z.object({
  prompt: z.string().trim().min(1),
});

export class DeepSeekConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeepSeekConfigError";
  }
}

async function callDeepSeekJson(
  systemPrompt: string,
  userPrompt: string,
  fetchImpl: typeof fetch
): Promise<unknown> {
  const { apiKey, baseUrl, model } = getDeepSeekConfig();
  if (!apiKey) {
    throw new DeepSeekConfigError(
      "未配置 DEEPSEEK_API_KEY，请在项目根目录 .env 或 .env.local 中设置后重试"
    );
  }

  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw new Error(`DeepSeek API 请求失败 (${response.status}): ${errText}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawContent = payload.choices?.[0]?.message?.content?.trim();
  if (!rawContent) {
    throw new Error("DeepSeek API 返回内容为空");
  }

  const cleaned = rawContent
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error("DeepSeek 返回的内容不是合法 JSON，请重试");
  }
}

export async function generateCharacterGeminiPrompt(
  input: GenerateCharacterPromptInput,
  fetchImpl: typeof fetch = fetch
): Promise<CharacterPromptItem> {
  const isAvatar = input.target === "avatar";
  const isOutfit = input.target === "outfit";

  const noTextHardConstraint =
    "HARD CONSTRAINT (HIGHEST PRIORITY — STRICTLY OVERRIDES ANY LAYOUT OR STYLE REQUIREMENT): The generated image must be 100% pure illustration with ZERO text, labels, annotations, arrows, color swatches/palettes, watermarks, or borders. Even if the user's requirement mentions annotations (标注), color palettes (色卡), exploded callouts (拆解), or journal/scrapbook style (手账), omit all text/labels/arrows/swatches/borders and express details visually on the character instead. ALWAYS end the generated Chinese prompt with: 「画面中不要出现任何文字、标签、箭头、色卡、水印或边框。」";

  const systemPrompt = isAvatar
    ? [
        "You are an expert visual director crafting an image-generation prompt for Google Gemini (gemini.app).",
        "The user will attach 1-3 real reference photos of the character in Gemini. The prompt must instruct Gemini to preserve the character's recognizable identity, facial features, hairstyle, expression vibe, and signature traits from the attached reference photos, while transforming them into a cute, stylized Q-version / Live2D anime avatar headshot (Q版头像).",
        "REQUIREMENTS:",
        "- Composition: 1:1 square close-up portrait (head and shoulders / chest-up), centered, ideal as a profile avatar.",
        "- Style: Cute, clean Q-style / semi-chibi Live2D anime illustration, clean linework, expressive eyes, NOT photorealistic.",
        "- Background: Clean soft solid or subtle pastel gradient background with no clutter.",
        noTextHardConstraint,
        "- Write the prompt in natural, vivid Chinese optimized for Gemini image generation.",
        'Return ONLY valid JSON shaped as {"prompt": "..."}. No markdown fences, no extra commentary.',
      ].join("\n")
    : isOutfit
      ? [
          "You are an expert visual director crafting an outfit costume-change character sheet prompt for Google Gemini (gemini.app).",
          "The user will attach 1-3 reference photos of the character in Gemini. The prompt must instruct Gemini to preserve the character's recognizable identity, facial features, hairstyle, and proportions while dressing them in the outfit style described in the user requirement below.",
          "IMPORTANT: Keep it an illustrated, Q-styled / Live2D / anime character design (NOT photorealistic).",
          "LAYOUT: Compose into ONE single, clean full-body outfit sheet (换装设定图) with front view + 3/4 back view clearly showing clothing, shoes, and accessory details on a bright neutral studio background.",
          noTextHardConstraint,
          "Write the prompt in natural, vivid Chinese optimized for Gemini image generation.",
          'Return ONLY valid JSON shaped as {"prompt": "..."}. No markdown fences, no extra commentary.',
        ].join("\n")
      : [
          "You are an expert visual director crafting an image-generation prompt for Google Gemini (gemini.app).",
          "The user will attach 1-3 reference photos of the character in Gemini. The prompt must start by telling Gemini to preserve the character's recognizable identity, facial features, hairstyle, personality, and key traits from the attached reference images, while transforming them into a cute, Q-stylized illustrated character art style (exact style given in the user requirement below).",
          "IMPORTANT: Do NOT make it photorealistic or like a real-life photograph; keep it an illustrated, Q-styled character design.",
          "IMPORTANT LAYOUT REQUIREMENT: Everything must be composed into ONE single, high-detail character design sheet (人物定妆照 / 角色设定图，方便直接作为参考图传给视频生成模型), laid out cleanly on a bright neutral studio background with soft even lighting. All parts must be 100% consistent in character identity, colors, and proportions.",
          "The user message contains a line starting with 「版式/画风要求」. Follow it faithfully for art style, views, and expressions, expanding it into concrete, vivid instructions (subject to the hard constraint below). If it is absent, default to a Live2D-style sheet: full-body Q-style turnaround (front, side, back) and 2-3 close-up expression portraits clearly showcasing key accessories.",
          noTextHardConstraint,
          "Write the prompt in natural, vivid Chinese optimized for Gemini image generation.",
          'Return ONLY valid JSON shaped as {"prompt": "..."}. No markdown fences, no extra commentary.',
        ].join("\n");

  const userLines = [
    `角色名：${input.name}`,
    input.summary.trim() ? `角色简介：${input.summary.trim()}` : null,
    input.description.trim() ? `角色设定：${input.description.trim()}` : null,
    input.outfitSummary?.trim()
      ? `参考穿搭：${input.outfitSummary.trim()}`
      : null,
    input.hint?.trim()
      ? `${isAvatar ? "补充风格/要求" : isOutfit ? "穿搭与画风要求" : "版式/画风要求"}：${input.hint.trim()}`
      : null,
  ].filter(Boolean);

  const parsedJson = await callDeepSeekJson(
    systemPrompt,
    userLines.join("\n"),
    fetchImpl
  );
  const validated = SinglePromptResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("DeepSeek 返回的字段不完整，请重试");
  }

  return {
    key: input.itemKey?.trim() || input.target,
    label:
      input.label?.trim() ||
      (isAvatar ? "Q 版头像" : isOutfit ? "服装照片" : "人物定妆照"),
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
    "You help refine a short style/requirement description used to generate a cute Q-version (chibi / Live2D anime) 1:1 avatar headshot of a character.",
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
    fetchImpl
  );
  const validated = RefineHintResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("DeepSeek 返回的字段不完整，请重试");
  }
  return validated.data.hint;
}

export async function generateCharacterOutfitPrompt(
  input: GenerateCharacterOutfitPromptInput,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const systemPrompt = [
    "You are an expert visual director crafting an outfit/costume sheet prompt for Google Gemini (gemini.app).",
    "The user will attach the character's existing Q-style portrait/character sheet as reference in Gemini.",
    "The prompt must instruct Gemini to keep 100% consistency with the attached character's face, hairstyle, body proportions, and Q-style Live2D anime art style, while dressing them in the specified outfit.",
    "LAYOUT REQUIREMENT: Compose into ONE clean costume reference sheet on a bright neutral studio background: full-body front view and 3/4 or back view wearing this complete outfit, clearly showing garments, fabric textures, shoes, and matching accessories.",
    "HARD CONSTRAINT (HIGHEST PRIORITY): The generated image must be 100% pure illustration with ZERO text, labels, annotations, arrows, color swatches/palettes, watermarks, or borders. Even if the user's requirement mentions annotations (标注), color palettes (色卡), exploded callouts (拆解), or journal style (手账), omit all text/labels/arrows/swatches/borders. ALWAYS end the generated Chinese prompt with: 「画面中不要出现任何文字、标签、箭头、色卡、水印或边框。」",
    "Write the prompt in natural, vivid Chinese optimized for Gemini image generation.",
    'Return ONLY valid JSON shaped as {"prompt": "..."}. No markdown fences, no extra commentary.',
  ].join("\n");

  const userLines = [
    `角色名：${input.characterName}`,
    input.summary.trim() ? `角色简介：${input.summary.trim()}` : null,
    input.description.trim() ? `角色设定：${input.description.trim()}` : null,
    `服装名称：${input.outfitName}`,
    input.outfitDescription.trim()
      ? `服装穿搭描述：${input.outfitDescription.trim()}`
      : null,
    input.hint?.trim() ? `补充风格/要求：${input.hint.trim()}` : null,
  ].filter(Boolean);

  const parsedJson = await callDeepSeekJson(
    systemPrompt,
    userLines.join("\n"),
    fetchImpl
  );
  const validated = SinglePromptResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("DeepSeek 返回的字段不完整，请重试");
  }
  return validated.data.prompt;
}
