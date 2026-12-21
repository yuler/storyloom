import { CHARACTER_PROMPT_SLOTS, type CharacterPromptItem } from "@storyloom/shared";
import { z } from "zod";
import { getDeepSeekConfig } from "../config";

export interface GenerateCharacterPromptsInput {
  name: string;
  description: string;
  outfit: string;
  hint?: string;
}

const DeepSeekResponseSchema = z.object({
  prompts: z.object(
    Object.fromEntries(
      CHARACTER_PROMPT_SLOTS.map((slot) => [slot.key, z.string().trim().min(1)])
    ) as Record<(typeof CHARACTER_PROMPT_SLOTS)[number]["key"], z.ZodString>
  ),
});

const SLOT_BRIEFS: Record<(typeof CHARACTER_PROMPT_SLOTS)[number]["key"], string> = {
  character_sheet:
    "a single comprehensive Live2D-style Q-version (stylized cute anime / semi-chibi, NOT photorealistic) character design reference sheet (角色设定图) combining full-body turnaround views (front, side, back), facial/expression close-ups, outfit fabric/layering details, and neatly arranged accessory/jewelry/decoration callouts all in ONE unified image.",
};

export class DeepSeekConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeepSeekConfigError";
  }
}

export async function generateCharacterGeminiPrompts(
  input: GenerateCharacterPromptsInput,
  fetchImpl: typeof fetch = fetch
): Promise<CharacterPromptItem[]> {
  const { apiKey, baseUrl, model } = getDeepSeekConfig();
  if (!apiKey) {
    throw new DeepSeekConfigError(
      "未配置 DEEPSEEK_API_KEY，请在项目根目录 .env 或 .env.local 中设置后重试"
    );
  }

  const langInstruction =
    "Write the prompt in natural, vivid Chinese optimized for Gemini image generation.";

  const systemPrompt = [
    "You are an expert visual director crafting an image-generation prompt for Google Gemini (gemini.app).",
    "The user will attach 1-3 reference photos of the character in Gemini. The prompt must start by telling Gemini to preserve the character's recognizable identity, facial features, hairstyle, personality, and key traits from the attached reference images, while transforming them into a cute, Q-stylized Live2D / anime character art style.",
    "IMPORTANT STYLE REQUIREMENT: Do NOT make it photorealistic or like a real-life photograph. Keep both the full-body figures and close-ups Q-styled (偏Q版、可爱精致的二次元/Live2D角色设定稿画风), with clean linework, rich illustration details, and charming stylized proportions.",
    "IMPORTANT LAYOUT REQUIREMENT: Everything must be composed into ONE single, high-detail character design sheet (类似 Live2D 角色设定图 / 动画设定表，所有内容排版在同一张图里，方便直接作为单张参考图传给视频生成模型):",
    `1. character_sheet: ${SLOT_BRIEFS.character_sheet}`,
    "The single image should neatly arrange: (a) full-body Q-style costume turnaround views (front, side, back) showing silhouette and full outfit; (b) 2-3 close-up head/expression portraits highlighting facial traits and hairstyle; (c) outfit detail callouts (collar, sleeves, patterns, layering, shoes); (d) isolated close-up breakdown of all accessories, jewelry, and small decorations the character wears or carries.",
    "All parts in the sheet must be 100% consistent in character identity, colors, outfit, and accessories, laid out cleanly on a bright neutral/light studio sheet background with soft even lighting and no cluttered background.",
    "If the user provides an extra hint/style, blend it naturally while keeping the non-photorealistic Q-style single-sheet Live2D layout unless the user explicitly overrides it.",
    langInstruction,
    `Return ONLY valid JSON shaped as {"prompts": {${CHARACTER_PROMPT_SLOTS.map((s) => `"${s.key}": "..."`).join(", ")}}}. No markdown fences, no extra commentary.`,
  ].join("\n");

  const userLines = [
    `Character Name: ${input.name}`,
    input.outfit.trim() ? `Outfit: ${input.outfit.trim()}` : null,
    input.description.trim()
      ? `Description / Traits: ${input.description.trim()}`
      : null,
    input.hint?.trim() ? `User Extra Hint / Style: ${input.hint.trim()}` : null,
  ].filter(Boolean);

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
        {
          role: "user",
          content:
            userLines.join("\n") ||
            `Character Name: ${input.name}\nGenerate a cohesive, distinctive visual design.`,
        },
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

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    throw new Error("DeepSeek 返回的内容不是合法 JSON，请重试");
  }

  const validated = DeepSeekResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("DeepSeek 返回的字段不完整，请重试");
  }

  return CHARACTER_PROMPT_SLOTS.map((slot) => ({
    key: slot.key,
    label: slot.label,
    kind: slot.kind,
    prompt: validated.data.prompts[slot.key],
  }));
}
