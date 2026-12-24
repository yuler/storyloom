import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { UsageResponse } from "@storyloom/shared";
import { createApp } from "../app";
import { createDb } from "../db";
import { textModelCalls } from "../db/schema";
import { requestTextJson } from "../lib/textModel";
import { estimateTextModelCostCny } from "../lib/textModelPricing";
import { setTextModelUsageRecorder } from "../lib/textModelUsage";

const ENV_KEYS = [
  "TEXT_MODEL_PROVIDER",
  "DEEPSEEK_API_KEY",
  "DEEPSEEK_MODEL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
] as const;

describe("text model pricing & usage API", () => {
  const savedEnv = Object.fromEntries(
    ENV_KEYS.map((k) => [k, process.env[k]])
  ) as Record<(typeof ENV_KEYS)[number], string | undefined>;
  const tempDirs: string[] = [];

  afterEach(() => {
    setTextModelUsageRecorder(null);
    for (const key of ENV_KEYS) {
      const val = savedEnv[key];
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function setupApp() {
    const dir = mkdtempSync(path.join(tmpdir(), "storyloom-usage-test-"));
    tempDirs.push(dir);
    const { db, sqlite } = createDb(path.join(dir, "test.sqlite"));
    const app = createApp(db);
    return { db, sqlite, app };
  }

  it("estimates CNY cost for DeepSeek, Gemini (USD -> CNY), and returns null for unknown models", () => {
    // DeepSeek: 100k total input (60k cached, 40k uncached), 10k output
    // (40k*2 + 60k*0.2 + 10k*3) / 1M = (80000 + 12000 + 30000)/1M = 0.122 CNY
    const dsCost = estimateTextModelCostCny({
      provider: "deepseek",
      model: "deepseek-chat",
      inputTokens: 100_000,
      cachedTokens: 60_000,
      outputTokens: 10_000,
    });
    expect(dsCost).toBeCloseTo(0.122, 6);

    // Gemini 3 Flash: 100k input (20k cached, 80k uncached), 10k output
    // USD = (80k*0.5 + 20k*0.05 + 10k*3) / 1M = 0.071 USD -> * 7.2 = 0.5112 CNY
    const gmCost = estimateTextModelCostCny({
      provider: "google",
      model: "gemini-3-flash-preview",
      inputTokens: 100_000,
      cachedTokens: 20_000,
      outputTokens: 10_000,
    });
    expect(gmCost).toBeCloseTo(0.5112, 6);

    // Unknown custom model -> null
    const unknownCost = estimateTextModelCostCny({
      provider: "google",
      model: "my-custom-finetuned-model",
      inputTokens: 5000,
      cachedTokens: 0,
      outputTokens: 1000,
    });
    expect(unknownCost).toBeNull();
  });

  it("records DeepSeek, Gemini, and failed calls via requestTextJson and queries them via GET /api/usage", async () => {
    const { sqlite, app } = setupApp();
    try {
      // 1. DeepSeek success call
      process.env.TEXT_MODEL_PROVIDER = "deepseek";
      process.env.DEEPSEEK_API_KEY = "sk-test";
      delete process.env.DEEPSEEK_MODEL;

      await requestTextJson({
        systemPrompt: "sys",
        userPrompt: "usr",
        action: "storyboard_generate",
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              choices: [
                { finish_reason: "stop", message: { content: '{"ok":true}' } },
              ],
              usage: {
                prompt_tokens: 2000,
                completion_tokens: 500,
                prompt_cache_hit_tokens: 1200,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )) as unknown as typeof fetch,
      });

      // 2. Google Gemini success call with thoughtsTokenCount
      process.env.TEXT_MODEL_PROVIDER = "google";
      process.env.GEMINI_API_KEY = "gm-test";
      delete process.env.GEMINI_MODEL;

      await requestTextJson({
        systemPrompt: "sys",
        userPrompt: "usr",
        action: "shot_refine",
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              candidates: [
                {
                  finishReason: "STOP",
                  content: { parts: [{ text: '{"prompt":"refined"}' }] },
                },
              ],
              usageMetadata: {
                promptTokenCount: 1500,
                candidatesTokenCount: 300,
                thoughtsTokenCount: 200,
                cachedContentTokenCount: 500,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )) as unknown as typeof fetch,
      });

      // 3. Google Gemini failed call (HTTP 500)
      await expect(
        requestTextJson({
          systemPrompt: "sys",
          userPrompt: "usr",
          action: "character_prompt",
          fetchImpl: (async () =>
            new Response("upstream error", { status: 500 })) as unknown as typeof fetch,
        })
      ).rejects.toThrow("Google Gemini API 请求失败 (500)");

      // Query today (hourly timeline)
      const resToday = await app.request("/api/usage?range=today&provider=all&page=1&pageSize=20");
      expect(resToday.status).toBe(200);
      const body = (await resToday.json()) as UsageResponse;

      expect(body.granularity).toBe("hour");
      expect(body.timeline).toHaveLength(24);
      expect(body.summary.totalCalls).toBe(3);
      expect(body.summary.successCalls).toBe(2);
      expect(body.summary.errorCalls).toBe(1);
      expect(body.summary.inputTokens).toBe(3500);
      expect(body.summary.outputTokens).toBe(1000); // 500 + (300 + 200 thoughts)
      expect(body.summary.cachedTokens).toBe(1700);
      expect(body.summary.unpricedCalls).toBe(1); // the HTTP 500 call has no usage
      expect(body.summary.totalCostCny).toBeGreaterThan(0);
      expect(body.items).toHaveLength(3);
      expect(body.items[0]?.status).toBe("error");
      expect(body.items[0]?.error).toContain("500");

      // Filter by provider=deepseek
      const resDs = await app.request("/api/usage?range=7d&provider=deepseek");
      const dsBody = (await resDs.json()) as UsageResponse;
      expect(dsBody.granularity).toBe("day");
      expect(dsBody.timeline).toHaveLength(7);
      expect(dsBody.summary.totalCalls).toBe(1);
      expect(dsBody.items[0]?.action).toBe("storyboard_generate");
    } finally {
      sqlite.close();
    }
  });

  it("paginates call records cleanly", async () => {
    const { db, sqlite, app } = setupApp();
    try {
      const now = Date.now();
      for (let i = 0; i < 25; i++) {
        db.insert(textModelCalls)
          .values({
            id: `tmc_${i}`,
            provider: i % 2 === 0 ? "deepseek" : "google",
            model: i % 2 === 0 ? "deepseek-chat" : "gemini-3-flash-preview",
            action: "shot_refine",
            status: "success",
            error: null,
            inputTokens: 1000 + i,
            outputTokens: 200,
            cachedTokens: 0,
            estimatedCostCny: 0.005,
            durationMs: 420,
            createdAt: new Date(now - i * 1000).toISOString(),
          })
          .run();
      }

      const p1 = (await (
        await app.request("/api/usage?range=7d&page=1&pageSize=20")
      ).json()) as UsageResponse;
      expect(p1.pagination).toEqual({
        page: 1,
        pageSize: 20,
        total: 25,
        totalPages: 2,
      });
      expect(p1.items).toHaveLength(20);
      expect(p1.items[0]?.id).toBe("tmc_0");

      const p2 = (await (
        await app.request("/api/usage?range=7d&page=2&pageSize=20")
      ).json()) as UsageResponse;
      expect(p2.pagination.page).toBe(2);
      expect(p2.items).toHaveLength(5);
      expect(p2.items[0]?.id).toBe("tmc_20");
    } finally {
      sqlite.close();
    }
  });
});
