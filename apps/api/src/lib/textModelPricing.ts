import type { TextModelProvider } from "../config";

export interface ModelUnitPrice {
  currency: "CNY" | "USD";
  /** Price per 1M uncached input tokens. */
  inputPerMillion: number;
  /** Price per 1M cache-hit input tokens. */
  cachedInputPerMillion: number;
  /** Price per 1M output tokens (including Gemini thinking tokens). */
  outputPerMillion: number;
}

/** Fixed USD -> CNY exchange rate used to display all costs in ¥. */
export const DEFAULT_USD_TO_CNY_RATE = 7.2;

/**
 * Built-in unit prices (per 1M tokens) for common DeepSeek & Google Gemini models.
 * Unknown / custom models intentionally return `null` rather than guessing.
 */
const MODEL_PRICE_TABLE: Array<{
  provider: TextModelProvider;
  match: (normalizedModel: string) => boolean;
  price: ModelUnitPrice;
}> = [
  // DeepSeek official API pricing (CNY / 1M tokens)
  {
    provider: "deepseek",
    match: (m) => m === "deepseek-chat" || m.startsWith("deepseek-v3"),
    price: {
      currency: "CNY",
      inputPerMillion: 2,
      cachedInputPerMillion: 0.2,
      outputPerMillion: 3,
    },
  },
  {
    provider: "deepseek",
    match: (m) => m === "deepseek-reasoner" || m.startsWith("deepseek-r1"),
    price: {
      currency: "CNY",
      inputPerMillion: 2,
      cachedInputPerMillion: 0.2,
      outputPerMillion: 3,
    },
  },
  // Google Gemini official API pricing (USD / 1M tokens, standard <=200k tier)
  {
    provider: "google",
    match: (m) => m.startsWith("gemini-3-flash"),
    price: {
      currency: "USD",
      inputPerMillion: 0.5,
      cachedInputPerMillion: 0.05,
      outputPerMillion: 3,
    },
  },
  {
    provider: "google",
    match: (m) => m.startsWith("gemini-3-pro") || m.startsWith("gemini-3.1-pro"),
    price: {
      currency: "USD",
      inputPerMillion: 2,
      cachedInputPerMillion: 0.2,
      outputPerMillion: 12,
    },
  },
  {
    provider: "google",
    match: (m) => m.startsWith("gemini-2.5-flash-lite"),
    price: {
      currency: "USD",
      inputPerMillion: 0.1,
      cachedInputPerMillion: 0.01,
      outputPerMillion: 0.4,
    },
  },
  {
    provider: "google",
    match: (m) => m.startsWith("gemini-2.5-flash"),
    price: {
      currency: "USD",
      inputPerMillion: 0.3,
      cachedInputPerMillion: 0.03,
      outputPerMillion: 2.5,
    },
  },
  {
    provider: "google",
    match: (m) => m.startsWith("gemini-2.5-pro"),
    price: {
      currency: "USD",
      inputPerMillion: 1.25,
      cachedInputPerMillion: 0.125,
      outputPerMillion: 10,
    },
  },
  {
    provider: "google",
    match: (m) => m.startsWith("gemini-2.0-flash-lite"),
    price: {
      currency: "USD",
      inputPerMillion: 0.075,
      cachedInputPerMillion: 0.01875,
      outputPerMillion: 0.3,
    },
  },
  {
    provider: "google",
    match: (m) => m.startsWith("gemini-2.0-flash"),
    price: {
      currency: "USD",
      inputPerMillion: 0.1,
      cachedInputPerMillion: 0.025,
      outputPerMillion: 0.4,
    },
  },
];

function normalizeModelName(model: string): string {
  return model.trim().toLowerCase().replace(/^models\//, "");
}

export function lookupModelPrice(
  provider: TextModelProvider,
  model: string
): ModelUnitPrice | null {
  const normalized = normalizeModelName(model);
  if (!normalized) return null;
  for (const entry of MODEL_PRICE_TABLE) {
    if (entry.provider === provider && entry.match(normalized)) {
      return entry.price;
    }
  }
  return null;
}

export interface EstimateCostInput {
  provider: TextModelProvider;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  usdToCnyRate?: number;
}

/**
 * Estimate single-call cost in CNY (¥).
 * `inputTokens` is total prompt tokens (including `cachedTokens`), so uncached input
 * is `max(0, inputTokens - cachedTokens)`.
 */
export function estimateTextModelCostCny(
  input: EstimateCostInput
): number | null {
  const unit = lookupModelPrice(input.provider, input.model);
  if (!unit) return null;

  const totalInput = Math.max(0, input.inputTokens);
  const cached = Math.min(totalInput, Math.max(0, input.cachedTokens));
  const uncachedInput = totalInput - cached;
  const output = Math.max(0, input.outputTokens);

  const rawCost =
    (uncachedInput * unit.inputPerMillion +
      cached * unit.cachedInputPerMillion +
      output * unit.outputPerMillion) /
    1_000_000;

  const rate =
    unit.currency === "USD"
      ? (input.usdToCnyRate ?? DEFAULT_USD_TO_CNY_RATE)
      : 1;
  return Number((rawCost * rate).toFixed(6));
}
