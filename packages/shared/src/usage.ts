import { z } from "zod";
import { TextModelProviderSchema } from "./subtitles";

export const TextModelCallActionSchema = z.enum([
  "storyboard_generate",
  "project_assets_extract",
  "shot_refine",
  "character_prompt",
  "character_voice",
  "avatar_hint",
  "subtitle_generate",
  "unknown",
]);
export type TextModelCallAction = z.infer<typeof TextModelCallActionSchema>;

export const TEXT_MODEL_ACTION_LABELS: Record<TextModelCallAction, string> = {
  storyboard_generate: "分镜生成",
  project_assets_extract: "素材提取",
  shot_refine: "镜头润色",
  character_prompt: "角色提示词",
  character_voice: "角色声线",
  avatar_hint: "头像风格描述",
  subtitle_generate: "字幕生成",
  unknown: "其他调用",
};

export const TextModelCallStatusSchema = z.enum(["success", "error"]);
export type TextModelCallStatus = z.infer<typeof TextModelCallStatusSchema>;

export const UsageRangeSchema = z.enum(["today", "7d", "30d", "all"]);
export type UsageRange = z.infer<typeof UsageRangeSchema>;

export const UsageProviderFilterSchema = z.enum(["all", "deepseek", "google"]);
export type UsageProviderFilter = z.infer<typeof UsageProviderFilterSchema>;

export const TextModelCallItemSchema = z.object({
  id: z.string(),
  provider: TextModelProviderSchema,
  model: z.string(),
  action: TextModelCallActionSchema,
  status: TextModelCallStatusSchema,
  error: z.string().nullable(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cachedTokens: z.number().int().nonnegative(),
  estimatedCostCny: z.number().nullable(),
  durationMs: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type TextModelCallItem = z.infer<typeof TextModelCallItemSchema>;

export const UsageSummarySchema = z.object({
  totalCalls: z.number().int().nonnegative(),
  successCalls: z.number().int().nonnegative(),
  errorCalls: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cachedTokens: z.number().int().nonnegative(),
  totalCostCny: z.number().nonnegative(),
  unpricedCalls: z.number().int().nonnegative(),
});
export type UsageSummary = z.infer<typeof UsageSummarySchema>;

export const UsageTimelineBucketSchema = z.object({
  bucket: z.string(),
  label: z.string(),
  calls: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cachedTokens: z.number().int().nonnegative(),
  costCny: z.number().nonnegative(),
});
export type UsageTimelineBucket = z.infer<typeof UsageTimelineBucketSchema>;

export const UsagePaginationSchema = z.object({
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type UsagePagination = z.infer<typeof UsagePaginationSchema>;

export const UsageResponseSchema = z.object({
  range: UsageRangeSchema,
  provider: UsageProviderFilterSchema,
  granularity: z.enum(["hour", "day"]),
  summary: UsageSummarySchema,
  timeline: z.array(UsageTimelineBucketSchema),
  items: z.array(TextModelCallItemSchema),
  pagination: UsagePaginationSchema,
});
export type UsageResponse = z.infer<typeof UsageResponseSchema>;
