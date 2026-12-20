import { z } from "zod";
import { getDeepSeekConfig } from "../config";

export interface GenerateCharacterPromptsInput {
  name: string;
  description: string;
  outfit: string;
  hint?: string;
  language: "en" | "zh";
}

export interface GeneratedCharacterPrompts {
  portraitPrompt: string;
  fullBodyPrompt: string;
}

const DeepSeekResponseSchema = z.object({
  portraitPrompt: z.string().trim().min(1),
  fullBodyPrompt: z.string().trim().min(1),
});

export class DeepSeekConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeepSeekConfigError";
  }
}

export async function generateCharacterGeminiPrompts(
  input: GenerateCharacterPromptsInput,
  fetchImpl: typeof fetch = fetch
): Promise<GeneratedCharacterPrompts> {
  const { apiKey, baseUrl, model } = getDeepSeekConfig();
  if (!apiKey) {
    throw new DeepSeekConfigError(
      "未配置 DEEPSEEK_API_KEY，请在项目根目录 .env 或 .env.local 中设置后重试"
    );
  }

  const langInstruction =
    input.language === "zh"
      ? "Write both prompts in natural, vivid Chinese optimized for Gemini image generation."
      : "Write both prompts in natural, vivid English optimized for Gemini image generation.";

  const systemPrompt = [
    "You are an expert visual director crafting image-generation prompts for Google Gemini (gemini.app).",
    "Given a character profile and optional user hint, produce TWO self-contained, ready-to-paste prompts for consistent character reference sheets:",
    "1. portraitPrompt: A character costume portrait (定妆照) — head-and-shoulders / upper-body studio reference shot clearly showing facial features, hairstyle, expression, makeup/accessories, lighting, and upper outfit details.",
    "2. fullBodyPrompt: A full-body reference photo (全身照) — head-to-toe standing full-body shot on a clean neutral studio backdrop, clearly showing body proportions, complete outfit, footwear, and matching the exact same character identity as the portrait.",
    langInstruction,
    "Return ONLY valid JSON with exact keys: {\"portraitPrompt\": \"...\", \"fullBodyPrompt\": \"...\"}. No markdown fences, no extra commentary.",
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

  return validated.data;
}
