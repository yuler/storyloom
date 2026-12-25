import type {
  TextModelCallAction,
  TextModelCallStatus,
} from "@storyloom/shared";
import type { TextModelProvider } from "../config";
import type { AppDb } from "../db";
import { textModelCalls } from "../db/schema";
import { newId, nowIso } from "./ids";
import { estimateTextModelCostCny } from "./textModelPricing";

export interface TextModelCallRecordInput {
  provider: TextModelProvider;
  model: string;
  action: TextModelCallAction;
  status: TextModelCallStatus;
  error?: string | null;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  hasUsage: boolean;
  durationMs: number;
  createdAt?: string;
}

export type TextModelUsageRecorder = (entry: TextModelCallRecordInput) => void;

let activeRecorder: TextModelUsageRecorder | null = null;

export function setTextModelUsageRecorder(
  recorder: TextModelUsageRecorder | null
): void {
  activeRecorder = recorder;
}

export function recordTextModelUsage(entry: TextModelCallRecordInput): void {
  if (!activeRecorder) return;
  try {
    activeRecorder(entry);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("closed database")) {
      console.warn("[text-model-usage] failed to record call:", err);
    }
  }
}

function truncateError(error: string | null | undefined): string | null {
  if (!error) return null;
  const trimmed = error.trim();
  if (!trimmed) return null;
  return trimmed.length > 500 ? `${trimmed.slice(0, 497)}...` : trimmed;
}

export function createDbTextModelUsageRecorder(
  db: AppDb
): TextModelUsageRecorder {
  return (entry) => {
    const estimatedCostCny = entry.hasUsage
      ? estimateTextModelCostCny({
          provider: entry.provider,
          model: entry.model,
          inputTokens: entry.inputTokens,
          outputTokens: entry.outputTokens,
          cachedTokens: entry.cachedTokens,
        })
      : null;

    void db
      .insert(textModelCalls)
      .values({
        id: newId("tmc"),
        provider: entry.provider,
        model: entry.model,
        action: entry.action,
        status: entry.status,
        error: truncateError(entry.error),
        inputTokens: Math.max(0, Math.round(entry.inputTokens)),
        outputTokens: Math.max(0, Math.round(entry.outputTokens)),
        cachedTokens: Math.max(0, Math.round(entry.cachedTokens)),
        estimatedCostCny,
        durationMs: Math.max(0, Math.round(entry.durationMs)),
        createdAt: entry.createdAt ?? nowIso(),
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes("closed database")) {
          console.warn("[text-model-usage] failed to record call:", err);
        }
      });
  };
}
