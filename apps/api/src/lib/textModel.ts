import type { TextModelCallAction } from "@storyloom/shared";
import { getTextModelConfig, type TextModelConfig } from "../config";
import { recordTextModelUsage } from "./textModelUsage";

export class TextModelConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TextModelConfigError";
  }
}

/** 单次结构化 JSON 输出的最大 token 数（DeepSeek 默认 8K，长分镜 JSON 会被截断）。 */
export const TEXT_MODEL_JSON_MAX_TOKENS = 32_768;

export interface RequestTextJsonInput {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  action?: TextModelCallAction;
  fetchImpl?: typeof fetch;
  invalidJsonError?: string;
}

interface ExtractedUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  hasUsage: boolean;
}

const EMPTY_USAGE: ExtractedUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
  hasUsage: false,
};

function toNonNegInt(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num);
}

function providerLabel(config: TextModelConfig): string {
  return config.provider === "google" ? "Google Gemini" : "DeepSeek";
}

function parseJsonResponse(
  rawContent: string,
  providerName: string,
  invalidJsonError?: string
): unknown {
  const cleaned = rawContent
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(
      invalidJsonError ?? `${providerName} 返回的内容不是合法 JSON，请重试`
    );
  }
}

function extractDeepSeekUsage(usage?: {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}): ExtractedUsage {
  if (!usage) return EMPTY_USAGE;
  const inputTokens = toNonNegInt(usage.prompt_tokens);
  const outputTokens = toNonNegInt(usage.completion_tokens);
  const cachedTokens = toNonNegInt(
    usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens
  );
  const hasUsage =
    usage.prompt_tokens !== undefined || usage.completion_tokens !== undefined;
  return { inputTokens, outputTokens, cachedTokens, hasUsage };
}

function extractGoogleUsage(usageMetadata?: {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
}): ExtractedUsage {
  if (!usageMetadata) return EMPTY_USAGE;
  const inputTokens = toNonNegInt(usageMetadata.promptTokenCount);
  // Gemini bills thoughtsTokenCount at the output token rate.
  const outputTokens =
    toNonNegInt(usageMetadata.candidatesTokenCount) +
    toNonNegInt(usageMetadata.thoughtsTokenCount);
  const cachedTokens = toNonNegInt(usageMetadata.cachedContentTokenCount);
  const hasUsage =
    usageMetadata.promptTokenCount !== undefined ||
    usageMetadata.candidatesTokenCount !== undefined ||
    usageMetadata.thoughtsTokenCount !== undefined;
  return { inputTokens, outputTokens, cachedTokens, hasUsage };
}

async function requestDeepSeekProvider(
  config: TextModelConfig,
  input: RequestTextJsonInput,
  fetchImpl: typeof fetch,
  onUsage: (usage: ExtractedUsage) => void
): Promise<unknown> {
  const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: input.temperature ?? 0.7,
      max_tokens: TEXT_MODEL_JSON_MAX_TOKENS,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: input.systemPrompt },
        { role: "user", content: input.userPrompt },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw new Error(`DeepSeek API 请求失败 (${response.status}): ${errText}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{
      finish_reason?: string;
      message?: { content?: string };
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      prompt_cache_hit_tokens?: number;
      prompt_tokens_details?: { cached_tokens?: number };
    };
  };
  onUsage(extractDeepSeekUsage(payload.usage));

  const choice = payload.choices?.[0];
  const rawContent = choice?.message?.content?.trim();
  if (choice?.finish_reason === "length") {
    throw new Error("DeepSeek 输出被截断，请重试");
  }
  if (!rawContent) {
    throw new Error("DeepSeek API 返回内容为空");
  }

  return parseJsonResponse(rawContent, "DeepSeek", input.invalidJsonError);
}

async function requestGoogleProvider(
  config: TextModelConfig,
  input: RequestTextJsonInput,
  fetchImpl: typeof fetch,
  onUsage: (usage: ExtractedUsage) => void
): Promise<unknown> {
  const modelPath = config.model.startsWith("models/")
    ? config.model
    : `models/${config.model}`;
  const url = `${config.baseUrl}/v1beta/${modelPath}:generateContent`;

  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": config.apiKey!,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: input.systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: input.userPrompt }],
        },
      ],
      generationConfig: {
        temperature: input.temperature ?? 0.7,
        maxOutputTokens: TEXT_MODEL_JSON_MAX_TOKENS,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw new Error(
      `Google Gemini API 请求失败 (${response.status}): ${errText}`
    );
  }

  const payload = (await response.json()) as {
    candidates?: Array<{
      finishReason?: string;
      content?: {
        parts?: Array<{ text?: string; thought?: boolean }>;
      };
    }>;
    promptFeedback?: { blockReason?: string };
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
      cachedContentTokenCount?: number;
    };
  };
  onUsage(extractGoogleUsage(payload.usageMetadata));

  const candidate = payload.candidates?.[0];
  if (candidate?.finishReason === "MAX_TOKENS") {
    throw new Error("Google Gemini 输出被截断，请重试");
  }
  if (!candidate && payload.promptFeedback?.blockReason) {
    throw new Error(
      `Google Gemini 拒绝响应 (${payload.promptFeedback.blockReason})`
    );
  }

  const parts = candidate?.content?.parts ?? [];
  const rawContent = parts
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!rawContent) {
    throw new Error("Google Gemini API 返回内容为空");
  }

  return parseJsonResponse(rawContent, "Google Gemini", input.invalidJsonError);
}

export async function requestTextJson(
  input: RequestTextJsonInput
): Promise<unknown> {
  const config = getTextModelConfig();
  if (!config.apiKey) {
    throw new TextModelConfigError(
      `未配置 ${config.apiKeyEnvName}（当前文本模型：${providerLabel(config)}），请在项目根目录 .env 或 .env.local 中设置后重试`
    );
  }

  const action: TextModelCallAction = input.action ?? "unknown";
  const fetchImpl = input.fetchImpl ?? fetch;
  const startedAt = performance.now();
  let capturedUsage: ExtractedUsage = EMPTY_USAGE;

  try {
    const result =
      config.provider === "google"
        ? await requestGoogleProvider(config, input, fetchImpl, (u) => {
            capturedUsage = u;
          })
        : await requestDeepSeekProvider(config, input, fetchImpl, (u) => {
            capturedUsage = u;
          });

    recordTextModelUsage({
      provider: config.provider,
      model: config.model,
      action,
      status: "success",
      inputTokens: capturedUsage.inputTokens,
      outputTokens: capturedUsage.outputTokens,
      cachedTokens: capturedUsage.cachedTokens,
      hasUsage: capturedUsage.hasUsage,
      durationMs: Math.round(performance.now() - startedAt),
    });

    return result;
  } catch (err) {
    recordTextModelUsage({
      provider: config.provider,
      model: config.model,
      action,
      status: "error",
      error: err instanceof Error ? err.message : String(err),
      inputTokens: capturedUsage.inputTokens,
      outputTokens: capturedUsage.outputTokens,
      cachedTokens: capturedUsage.cachedTokens,
      hasUsage: capturedUsage.hasUsage,
      durationMs: Math.round(performance.now() - startedAt),
    });
    throw err;
  }
}
