import { afterEach, describe, expect, it } from "bun:test";
import { getTextModelConfig } from "../config";
import {
  requestTextJson,
  TEXT_MODEL_JSON_MAX_TOKENS,
  TextModelConfigError,
} from "./textModel";

const ENV_KEYS = [
  "TEXT_MODEL_PROVIDER",
  "DEEPSEEK_API_KEY",
  "DEEPSEEK_MODEL",
  "DEEPSEEK_BASE_URL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_BASE_URL",
  "GOOGLE_API_KEY",
  "GOOGLE_MODEL",
  "GOOGLE_BASE_URL",
] as const;

describe("textModel multi-provider adapter", () => {
  const savedEnv = Object.fromEntries(
    ENV_KEYS.map((k) => [k, process.env[k]])
  ) as Record<(typeof ENV_KEYS)[number], string | undefined>;

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const val = savedEnv[key];
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  });

  it("defaults to deepseek provider and calls /chat/completions", async () => {
    delete process.env.TEXT_MODEL_PROVIDER;
    process.env.DEEPSEEK_API_KEY = "sk-ds-test";
    delete process.env.DEEPSEEK_MODEL;

    let calledUrl = "";
    let calledAuth = "";
    let calledBody: Record<string, unknown> = {};

    const result = await requestTextJson({
      systemPrompt: "Return JSON",
      userPrompt: "Hello",
      fetchImpl: (async (url, init) => {
        calledUrl = String(url);
        calledAuth = (init?.headers as Record<string, string>).Authorization;
        calledBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({
            choices: [
              { finish_reason: "stop", message: { content: '{"ok":true}' } },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch,
    });

    expect(result).toEqual({ ok: true });
    expect(calledUrl).toBe("https://api.deepseek.com/chat/completions");
    expect(calledAuth).toBe("Bearer sk-ds-test");
    expect(calledBody.model).toBe("deepseek-chat");
    expect(calledBody.max_tokens).toBe(TEXT_MODEL_JSON_MAX_TOKENS);
  });

  it("calls Google Gemini native generateContent API with gemini-3-flash-preview default", async () => {
    process.env.TEXT_MODEL_PROVIDER = "google";
    process.env.GEMINI_API_KEY = "gm-test-key";
    delete process.env.GEMINI_MODEL;
    delete process.env.GOOGLE_MODEL;

    let calledUrl = "";
    let apiKeyHeader = "";
    let calledBody: Record<string, unknown> = {};

    const result = await requestTextJson({
      systemPrompt: "System instructions",
      userPrompt: "User prompt",
      fetchImpl: (async (url, init) => {
        calledUrl = String(url);
        apiKeyHeader = (init?.headers as Record<string, string>)[
          "x-goog-api-key"
        ];
        calledBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [
                    { text: "internal reasoning...", thought: true },
                    { text: '{"prompt":"纯手绘风格"}' },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch,
    });

    expect(result).toEqual({ prompt: "纯手绘风格" });
    expect(calledUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent"
    );
    expect(apiKeyHeader).toBe("gm-test-key");
    expect(calledBody.generationConfig).toEqual({
      temperature: 0.7,
      maxOutputTokens: TEXT_MODEL_JSON_MAX_TOKENS,
      responseMimeType: "application/json",
    });
  });

  it("falls back to GOOGLE_API_KEY when GEMINI_API_KEY is unset", () => {
    process.env.TEXT_MODEL_PROVIDER = "google";
    delete process.env.GEMINI_API_KEY;
    process.env.GOOGLE_API_KEY = "google-fallback-key";

    const cfg = getTextModelConfig();
    expect(cfg.provider).toBe("google");
    expect(cfg.apiKey).toBe("google-fallback-key");
    expect(cfg.model).toBe("gemini-3-flash-preview");
  });

  it("throws TextModelConfigError with provider-specific env name when key is missing", async () => {
    process.env.TEXT_MODEL_PROVIDER = "google";
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    await expect(
      requestTextJson({ systemPrompt: "s", userPrompt: "u" })
    ).rejects.toBeInstanceOf(TextModelConfigError);

    await expect(
      requestTextJson({ systemPrompt: "s", userPrompt: "u" })
    ).rejects.toThrow("GEMINI_API_KEY");
  });

  it("reports MAX_TOKENS truncation for Google Gemini", async () => {
    process.env.TEXT_MODEL_PROVIDER = "google";
    process.env.GEMINI_API_KEY = "gm-test-key";

    await expect(
      requestTextJson({
        systemPrompt: "s",
        userPrompt: "u",
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              candidates: [
                {
                  finishReason: "MAX_TOKENS",
                  content: { parts: [{ text: '{"shots":[' }] },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )) as unknown as typeof fetch,
      })
    ).rejects.toThrow("Google Gemini 输出被截断，请重试");
  });
});
