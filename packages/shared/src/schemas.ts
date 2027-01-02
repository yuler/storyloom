import { z } from "zod";
import { ShotReviewStatusSchema } from "./review";
import { EpisodeExportSchema, SubtitleStyleSchema } from "./stitch";

export const ShotModeSchema = z.enum(["t2v", "i2v", "ref2va"]);
export type ShotMode = z.infer<typeof ShotModeSchema>;

export const FrameAnchorRoleSchema = z.enum(["first", "middle", "last"]);
export type FrameAnchorRole = z.infer<typeof FrameAnchorRoleSchema>;

export function clampMiddleFramePosition(value: unknown, fallback = 50): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(99, Math.round(num)));
}

export function readImageEdgeAnchor(data?: Record<string, unknown>): {
  role: FrameAnchorRole;
  position: number;
} {
  const rawRole = data?.frameRole;
  const role: FrameAnchorRole =
    rawRole === "first" || rawRole === "middle" || rawRole === "last"
      ? rawRole
      : "first";
  if (role === "first") return { role, position: 0 };
  if (role === "last") return { role, position: 100 };
  return { role, position: clampMiddleFramePosition(data?.framePosition, 50) };
}

export function formatFrameAnchorLabel(
  role: FrameAnchorRole,
  position?: number
): string {
  if (role === "first") return "首帧";
  if (role === "last") return "尾帧";
  return `中间帧 ${clampMiddleFramePosition(position, 50)}%`;
}

export const VideoDefaultsSchema = z.object({
  width: z.number().int().min(64).max(4096).optional(),
  height: z.number().int().min(64).max(4096).optional(),
  length: z.number().int().min(1).max(2048).optional(),
  steps: z.number().int().min(1).max(100).optional(),
  fps: z.number().min(1).max(120).optional(),
  gpu: z
    .string()
    .regex(
      /^[a-zA-Z0-9][a-zA-Z0-9,._-]{0,63}$/,
      "Invalid GPU spec"
    )
    .optional(),
  ref_image_size: z.string().min(1).optional(),
  subtitleStyle: SubtitleStyleSchema.optional(),
});
export type VideoDefaults = z.infer<typeof VideoDefaultsSchema>;

export const ResolvedVideoDefaultsSchema = z.object({
  width: z.number().int().min(64).max(4096),
  height: z.number().int().min(64).max(4096),
  length: z.number().int().min(1).max(2048),
  steps: z.number().int().min(1).max(100),
  fps: z.number().min(1).max(120),
  gpu: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9,._-]{0,63}$/, "Invalid GPU spec"),
  ref_image_size: z.string().min(1).optional(),
  subtitleStyle: SubtitleStyleSchema.optional(),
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

/** real = 真实参考照；avatar = Q 版头像；portrait = 人物定妆照 */
export const CharacterImageKindSchema = z.enum([
  "real",
  "avatar",
  "portrait",
]);
export type CharacterImageKind = z.infer<typeof CharacterImageKindSchema>;

export const CHARACTER_IMAGE_KIND_LABELS: Record<CharacterImageKind, string> = {
  real: "真实照片",
  avatar: "Q 版头像",
  portrait: "人物定妆照",
};

/** 每个角色最多 3 张真实照片 */
export const MAX_REAL_IMAGES = 3;
/** @deprecated use MAX_REAL_IMAGES */
export const MAX_REFERENCE_IMAGES = MAX_REAL_IMAGES;
/** 每个分镜（ref2va）最多接收的角色参考图数量 */
export const MAX_SHOT_REF_IMAGES = 4;

export const CharacterPromptTargetSchema = z.enum([
  "real",
  "avatar",
  "portrait",
]);
export type CharacterPromptTarget = z.infer<typeof CharacterPromptTargetSchema>;

export const CHARACTER_PROMPT_SLOTS = [
  { key: "real", label: "真实照片", kind: "real" },
  { key: "avatar", label: "Q 版头像", kind: "avatar" },
  { key: "portrait", label: "人物定妆照", kind: "portrait" },
] as const satisfies ReadonlyArray<{
  key: CharacterPromptTarget;
  label: string;
  kind: CharacterImageKind;
}>;

export const CharacterImageSchema = z.object({
  id: z.string(),
  characterId: z.string(),
  outfitId: z.string().nullable().optional(),
  kind: CharacterImageKindSchema.default("real"),
  label: z.string(),
  assetId: z.string(),
  assetUrl: z.string().optional(),
  isDefault: z.boolean(),
  createdAt: z.string(),
});
export type CharacterImage = z.infer<typeof CharacterImageSchema>;

export const CharacterOutfitPromptSchema = z.object({
  prompt: z.string(),
  hint: z.string().default(""),
  updatedAt: z.string(),
});
export type CharacterOutfitPrompt = z.infer<typeof CharacterOutfitPromptSchema>;

export const CharacterOutfitSchema = z.object({
  id: z.string(),
  characterId: z.string(),
  name: z.string(),
  description: z.string().default(""),
  geminiPrompt: CharacterOutfitPromptSchema.nullable().optional(),
  isDefault: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CharacterOutfit = z.infer<typeof CharacterOutfitSchema>;

export const CharacterPromptItemSchema = z.object({
  key: z.string(),
  label: z.string(),
  kind: CharacterImageKindSchema,
  prompt: z.string(),
});
export type CharacterPromptItem = z.infer<typeof CharacterPromptItemSchema>;

export const CharacterGeminiPromptsSchema = z.object({
  items: z.array(CharacterPromptItemSchema),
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
  summary: z.string().default(""),
  description: z.string().default(""),
  voiceProfile: z.string().default("").optional(),
  sortOrder: z.number().int().default(0).optional(),
  geminiPrompts: CharacterGeminiPromptsSchema.nullable().optional(),
  outfits: z.array(CharacterOutfitSchema).default([]),
  images: z.array(CharacterImageSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Character = z.infer<typeof CharacterSchema>;

export const CharacterStylingSchema = z.object({
  portraitImageId: z.string().nullable().optional(),
  outfitImageId: z.string().nullable().optional(),
});
export type CharacterStyling = z.infer<typeof CharacterStylingSchema>;

export const ProjectCastMemberSchema = z.object({
  characterId: z.string(),
  portraitImageId: z.string().nullable().optional(),
  outfitImageId: z.string().nullable().optional(),
});
export type ProjectCastMember = z.infer<typeof ProjectCastMemberSchema>;

export const ProjectAssetKindSchema = z.enum(["scene", "prop", "element"]);
export type ProjectAssetKind = z.infer<typeof ProjectAssetKindSchema>;

export const PROJECT_ASSET_KIND_LABELS: Record<ProjectAssetKind, string> = {
  scene: "场景",
  prop: "道具",
  element: "元素",
};

export const ProjectAssetImageSchema = z.object({
  id: z.string(),
  projectAssetId: z.string(),
  label: z.string(),
  assetId: z.string(),
  assetUrl: z.string().optional(),
  isDefault: z.boolean(),
  createdAt: z.string(),
});
export type ProjectAssetImage = z.infer<typeof ProjectAssetImageSchema>;

export const ProjectAssetSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  kind: ProjectAssetKindSchema.default("scene"),
  name: z.string(),
  description: z.string().default(""),
  imagePrompt: z.string().default(""),
  sortOrder: z.number().int().default(0),
  images: z.array(ProjectAssetImageSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProjectAsset = z.infer<typeof ProjectAssetSchema>;

export const ProductionPresetSchema = z.enum([
  "general",
  "live_action_vertical",
]);
export type ProductionPreset = z.infer<typeof ProductionPresetSchema>;

export const SceneTransitionSchema = z.enum(["none", "fade_black"]);
export type SceneTransition = z.infer<typeof SceneTransitionSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().default(""),
  productionPreset: ProductionPresetSchema.optional().default("general"),
  stylePrefix: z.string(),
  styleSuffix: z.string(),
  defaults: VideoDefaultsSchema,
  cast: z.array(ProjectCastMemberSchema).optional(),
  sortOrder: z.number().int().optional(),
  archivedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const CanvasViewportSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  zoom: z.number().finite().positive(),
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

export const StoryboardModeStrategySchema = z.enum(["auto", "i2v", "ref2va"]);
export type StoryboardModeStrategy = z.infer<
  typeof StoryboardModeStrategySchema
>;

export const StoryboardKeyframeStrategySchema = z.enum([
  "rich",
  "balanced",
  "first_only",
]);
export type StoryboardKeyframeStrategy = z.infer<
  typeof StoryboardKeyframeStrategySchema
>;

export const StoryboardLongTakeStrategySchema = z.enum([
  "auto",
  "none",
  "more",
]);
export type StoryboardLongTakeStrategy = z.infer<
  typeof StoryboardLongTakeStrategySchema
>;

export const StoryboardShotModeSchema = z.enum(["i2v", "ref2va"]);
export type StoryboardShotMode = z.infer<typeof StoryboardShotModeSchema>;

export const ShotKeyframePromptSchema = z.object({
  role: FrameAnchorRoleSchema,
  position: z.number().int().min(1).max(99).optional(),
  prompt: z.string().default(""),
});
export type ShotKeyframePrompt = z.infer<typeof ShotKeyframePromptSchema>;

export const StoryboardShotKeyframeSchema = ShotKeyframePromptSchema.extend({
  assetId: z.string().nullable().optional(),
  assetUrl: z.string().nullable().optional(),
  edgeId: z.string().nullable().optional(),
});
export type StoryboardShotKeyframe = z.infer<
  typeof StoryboardShotKeyframeSchema
>;

export const StoryboardShotPlanSchema = z.object({
  id: z.string(),
  order: z.number().int().positive(),
  title: z.string(),
  durationSec: z.number().positive(),
  mode: StoryboardShotModeSchema.optional().default("i2v"),
  characterIds: z.array(z.string()).default([]),
  projectAssetIds: z.array(z.string()).optional(),
  characterPortraitOverrides: z.record(z.string()).optional(),
  /** @deprecated legacy field kept for backwards-compatible reading */
  characterOutfitOverrides: z.record(z.string()).optional(),
  imagePrompt: z.string().default(""),
  keyframes: z.array(StoryboardShotKeyframeSchema).optional(),
  videoPrompt: z.string(),
  subtitle: z.string().optional().default(""),
  continueFromPrev: z.boolean().optional(),
  imageAssetId: z.string().nullable().optional(),
  imageAssetUrl: z.string().nullable().optional(),
  syncedShotId: z.string().nullable().optional(),
});
export type StoryboardShotPlan = z.infer<typeof StoryboardShotPlanSchema>;

export const EpisodeStoryboardSchema = z.object({
  story: z.string().default(""),
  durationSec: z.number().positive().nullable().optional(),
  shotCount: z.number().int().positive().nullable().optional(),
  modeStrategy: StoryboardModeStrategySchema.optional().default("i2v"),
  keyframeStrategy: StoryboardKeyframeStrategySchema.optional(),
  longTakeStrategy: StoryboardLongTakeStrategySchema.optional(),
  characterIds: z.array(z.string()).default([]),
  characterImageMap: z.record(z.string()).default({}),
  characterStylingMap: z.record(CharacterStylingSchema).optional(),
  projectAssetIds: z.array(z.string()).optional(),
  projectAssetImageMap: z.record(z.string()).optional(),
  styleHint: z.string().default(""),
  shots: z.array(StoryboardShotPlanSchema).default([]),
  updatedAt: z.string(),
});
export type EpisodeStoryboard = z.infer<typeof EpisodeStoryboardSchema>;

export const SceneSchema = z.object({
  id: z.string(),
  episodeId: z.string(),
  sortOrder: z.number().int().default(0),
  title: z.string(),
  summary: z.string().default(""),
  location: z.string().default(""),
  targetDurationSec: z.number().int().positive().nullable().optional(),
  characterIds: z.array(z.string()).default([]),
  characterOutfits: z.record(CharacterStylingSchema).default({}),
  projectAssetIds: z.array(z.string()).default([]),
  canvas: CanvasDataSchema,
  bgmAssetId: z.string().nullable().optional(),
  bgmVolume: z.number().min(0).max(2).default(0.25),
  transitionOut: SceneTransitionSchema.default("none"),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Scene = z.infer<typeof SceneSchema>;

export const EpisodeSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  sortOrder: z.number().int().default(0),
  defaults: VideoDefaultsSchema,
  canvas: CanvasDataSchema,
  scenes: z.array(SceneSchema).optional(),
  storyboard: EpisodeStoryboardSchema.nullable().optional(),
  lastExport: EpisodeExportSchema.nullable().optional(),
  archivedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Episode = z.infer<typeof EpisodeSchema>;

export const ShotSchema = z.object({
  id: z.string(),
  episodeId: z.string(),
  sceneId: z.string().nullable().optional(),
  sortOrder: z.number().int().default(0),
  name: z.string(),
  imagePrompt: z.string().default(""),
  keyframePrompts: z.array(ShotKeyframePromptSchema).optional().default([]),
  projectAssetIds: z.array(z.string()).optional(),
  prompt: z.string(),
  subtitle: z.string().default(""),
  mode: ShotModeSchema,
  modeManual: z.boolean().default(false),
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  seedLocked: z.boolean().default(false),
  continueFromPrev: z.boolean().optional(),
  length: z.number().int().positive().nullable().optional(),
  reviewStatus: ShotReviewStatusSchema.optional().default("unreviewed"),
  reviewNote: z.string().optional().default(""),
  reviewUpdatedAt: z.string().nullable().optional(),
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
  note: z.string().optional().default(""),
  discardedAt: z.string().nullable().optional(),
  completedAt: z.string().nullable().optional(),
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
  machineId: z.string().nullable().optional(),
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
