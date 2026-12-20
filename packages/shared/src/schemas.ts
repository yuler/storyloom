import { z } from "zod";

export const ShotModeSchema = z.enum(["t2v", "i2v", "ref2va"]);
export type ShotMode = z.infer<typeof ShotModeSchema>;

export const VideoDefaultsSchema = z.object({
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  length: z.number().int().positive().optional(),
  steps: z.number().int().positive().optional(),
  fps: z.number().positive().optional(),
  gpu: z.string().min(1).optional(),
  ref_image_size: z.string().min(1).optional(),
});
export type VideoDefaults = z.infer<typeof VideoDefaultsSchema>;

export const ResolvedVideoDefaultsSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  length: z.number().int().positive(),
  steps: z.number().int().positive(),
  fps: z.number().positive(),
  gpu: z.string().min(1),
  ref_image_size: z.string().min(1).optional(),
});
export type ResolvedVideoDefaults = z.infer<typeof ResolvedVideoDefaultsSchema>;

export const DEFAULT_VIDEO_PARAMS: ResolvedVideoDefaults = {
  width: 960,
  height: 544,
  length: 124,
  steps: 8,
  fps: 24,
  gpu: "L4",
};

export const AssetSchema = z.object({
  id: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  path: z.string(),
  url: z.string(),
  createdAt: z.string(),
});
export type Asset = z.infer<typeof AssetSchema>;

export const CharacterImageSchema = z.object({
  id: z.string(),
  characterId: z.string(),
  label: z.string(),
  assetId: z.string(),
  assetUrl: z.string().optional(),
  isDefault: z.boolean(),
  createdAt: z.string(),
});
export type CharacterImage = z.infer<typeof CharacterImageSchema>;

export const CharacterGeminiPromptsSchema = z.object({
  portraitPrompt: z.string(),
  fullBodyPrompt: z.string(),
  language: z.enum(["en", "zh"]),
  hint: z.string().default(""),
  updatedAt: z.string(),
});
export type CharacterGeminiPrompts = z.infer<
  typeof CharacterGeminiPromptsSchema
>;

export const CharacterSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  outfit: z.string(),
  geminiPrompts: CharacterGeminiPromptsSchema.nullable().optional(),
  images: z.array(CharacterImageSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Character = z.infer<typeof CharacterSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  stylePrefix: z.string(),
  styleSuffix: z.string(),
  defaults: VideoDefaultsSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const CanvasViewportSchema = z.object({
  x: z.number(),
  y: z.number(),
  zoom: z.number(),
});

export const CanvasNodeSchema = z.object({
  id: z.string(),
  type: z.enum(["character", "image", "shot", "video"]),
  position: z.object({ x: z.number(), y: z.number() }),
  data: z.record(z.unknown()),
});
export type CanvasNode = z.infer<typeof CanvasNodeSchema>;

export const CanvasEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  sourceHandle: z.string().nullable().optional(),
  targetHandle: z.string().nullable().optional(),
  data: z.record(z.unknown()).optional(),
});
export type CanvasEdge = z.infer<typeof CanvasEdgeSchema>;

export const CanvasDataSchema = z.object({
  nodes: z.array(CanvasNodeSchema).default([]),
  edges: z.array(CanvasEdgeSchema).default([]),
  viewport: CanvasViewportSchema.optional(),
});
export type CanvasData = z.infer<typeof CanvasDataSchema>;

export const EpisodeSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  sortOrder: z.number().int().default(0),
  defaults: VideoDefaultsSchema,
  canvas: CanvasDataSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Episode = z.infer<typeof EpisodeSchema>;

export const ShotSchema = z.object({
  id: z.string(),
  episodeId: z.string(),
  name: z.string(),
  prompt: z.string(),
  mode: ShotModeSchema,
  modeManual: z.boolean().default(false),
  seed: z.number().int(),
  length: z.number().int().positive().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Shot = z.infer<typeof ShotSchema>;

export const GenerationStatusSchema = z.enum([
  "queued",
  "running",
  "done",
  "failed",
  "skipped",
]);
export type GenerationStatus = z.infer<typeof GenerationStatusSchema>;

export const GenerationSchema = z.object({
  id: z.string(),
  shotId: z.string(),
  status: GenerationStatusSchema,
  paramsSnapshot: z.record(z.unknown()),
  assetId: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type Generation = z.infer<typeof GenerationSchema>;

export const TaskStatusSchema = z.enum([
  "queued",
  "running",
  "done",
  "failed",
  "skipped",
]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TaskSchema = z.object({
  id: z.string(),
  generationId: z.string(),
  runId: z.string().nullable().optional(),
  status: TaskStatusSchema,
  attempts: z.number().int().nonnegative().default(0),
  error: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Task = z.infer<typeof TaskSchema>;

export const RunStatusSchema = z.enum([
  "running",
  "idle",
  "completed",
  "failed",
  "stopped",
]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const RunSchema = z.object({
  id: z.string(),
  sessionName: z.string(),
  gpu: z.string().nullable().optional(),
  cuBefore: z.number().nullable().optional(),
  cuAfter: z.number().nullable().optional(),
  cuUsed: z.number().default(0),
  budget: z.number().nullable().optional(),
  status: RunStatusSchema,
  createdAt: z.string(),
  endedAt: z.string().nullable().optional(),
});
export type Run = z.infer<typeof RunSchema>;
