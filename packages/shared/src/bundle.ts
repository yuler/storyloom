import { z } from "zod";
import {
  SHOT_REVIEW_STATUS_LABELS,
  ShotReviewStatusSchema,
} from "./review";
import {
  CanvasDataSchema,
  CharacterGeminiPromptsSchema,
  CharacterImageKindSchema,
  CharacterOutfitPromptSchema,
  CharacterStylingSchema,
  EpisodeSchema,
  EpisodeStoryboardSchema,
  ProjectAssetKindSchema,
  SceneTransitionSchema,
  ShotKeyframePromptSchema,
  ShotModeSchema,
  ShotSchema,
  VideoDefaultsSchema,
} from "./schemas";

export const EPISODE_BUNDLE_FORMAT_VERSION = 1 as const;

export const ALLOWED_BUNDLE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/mp4",
  "audio/aac",
  "audio/flac",
  "audio/webm",
  "application/x-subrip",
  "text/plain",
]);

export const BundleAssetEntrySchema = z.object({
  id: z.string().min(1),
  filename: z
    .string()
    .min(1)
    .max(255)
    .refine(
      (v) => !/[\\/\0\r\n]/.test(v) && v !== "." && v !== "..",
      "Invalid asset filename"
    ),
  mimeType: z
    .string()
    .min(1)
    .refine(
      (v) => ALLOWED_BUNDLE_MIME_TYPES.has(v.toLowerCase().split(";")[0].trim()),
      "Unsupported or unsafe asset mimeType"
    ),
  size: z.number().int().nonnegative(),
  zipPath: z
    .string()
    .min(1)
    .max(512)
    .refine(
      (v) =>
        !v.includes("\0") &&
        !v.includes("\\") &&
        !v.startsWith("/") &&
        !/(?:^|\/)\.\.(?:\/|$)/.test(v),
      "Invalid zipPath"
    ),
});
export type BundleAssetEntry = z.infer<typeof BundleAssetEntrySchema>;

export const BundleCharacterOutfitSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().default(""),
  geminiPrompt: CharacterOutfitPromptSchema.nullable().optional(),
  isDefault: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});
export type BundleCharacterOutfit = z.infer<typeof BundleCharacterOutfitSchema>;

const BundleCharacterImageKindSchema = z
  .enum(["real", "avatar", "portrait", "outfit"])
  .transform((kind) => (kind === "outfit" ? ("portrait" as const) : kind));

export const BundleCharacterImageSchema = z.object({
  id: z.string(),
  outfitId: z.string().nullable().optional(),
  kind: BundleCharacterImageKindSchema,
  label: z.string(),
  assetId: z.string(),
  isDefault: z.boolean().default(false),
});
export type BundleCharacterImage = z.infer<typeof BundleCharacterImageSchema>;

export const BundleCharacterSchema = z.object({
  id: z.string(),
  name: z.string(),
  summary: z.string().default(""),
  description: z.string().default(""),
  voiceProfile: z.string().default(""),
  geminiPrompts: CharacterGeminiPromptsSchema.nullable().optional(),
  outfits: z.array(BundleCharacterOutfitSchema).default([]),
  images: z.array(BundleCharacterImageSchema).default([]),
});
export type BundleCharacter = z.infer<typeof BundleCharacterSchema>;

export const BundleProjectAssetImageSchema = z.object({
  id: z.string(),
  label: z.string(),
  assetId: z.string(),
  isDefault: z.boolean().default(false),
});
export type BundleProjectAssetImage = z.infer<
  typeof BundleProjectAssetImageSchema
>;

export const BundleProjectAssetSchema = z.object({
  id: z.string(),
  kind: ProjectAssetKindSchema.default("scene"),
  name: z.string(),
  description: z.string().default(""),
  imagePrompt: z.string().default(""),
  images: z.array(BundleProjectAssetImageSchema).default([]),
});
export type BundleProjectAsset = z.infer<typeof BundleProjectAssetSchema>;

export const BundleSceneSchema = z.object({
  id: z.string(),
  sortOrder: z.number().int().default(0),
  title: z.string(),
  summary: z.string().default(""),
  location: z.string().default(""),
  targetDurationSec: z.number().int().positive().nullable().optional(),
  characterIds: z.array(z.string()).default([]),
  characterOutfits: z.record(CharacterStylingSchema).optional().default({}),
  projectAssetIds: z.array(z.string()).default([]),
  canvas: CanvasDataSchema.default({ nodes: [], edges: [] }),
  bgmAssetId: z.string().nullable().optional(),
  bgmVolume: z.number().min(0).max(2).default(0.25),
  transitionOut: SceneTransitionSchema.default("none"),
});
export type BundleScene = z.infer<typeof BundleSceneSchema>;

export const BundleShotSchema = z.object({
  id: z.string(),
  sceneId: z.string().nullable().optional(),
  sortOrder: z.number().int().default(0),
  name: z.string(),
  imagePrompt: z.string().default(""),
  keyframePrompts: z.array(ShotKeyframePromptSchema).optional().default([]),
  projectAssetIds: z.array(z.string()).optional().default([]),
  prompt: z.string().default(""),
  subtitle: z.string().default(""),
  mode: ShotModeSchema.default("t2v"),
  modeManual: z.boolean().default(false),
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(42),
  seedLocked: z.boolean().optional().default(false),
  continueFromPrev: z.boolean().optional().default(false),
  length: z.number().int().min(1).max(2048).nullable().optional(),
  reviewStatus: ShotReviewStatusSchema.optional().default("unreviewed"),
  reviewNote: z.string().optional().default(""),
  reviewUpdatedAt: z.string().nullable().optional(),
});
export type BundleShot = z.infer<typeof BundleShotSchema>;

export const EpisodeBundleManifestSchema = z.object({
  formatVersion: z.literal(EPISODE_BUNDLE_FORMAT_VERSION),
  exportedAt: z.string(),
  sourceProject: z
    .object({
      id: z.string(),
      name: z.string(),
      description: z.string().default(""),
      stylePrefix: z.string().default(""),
      styleSuffix: z.string().default(""),
      defaults: VideoDefaultsSchema.default({}),
    })
    .optional(),
  episode: z.object({
    id: z.string(),
    name: z.string(),
    defaults: VideoDefaultsSchema.default({}),
    canvas: CanvasDataSchema.default({ nodes: [], edges: [] }),
    storyboard: EpisodeStoryboardSchema.nullable().optional(),
  }),
  scenes: z.array(BundleSceneSchema).max(500).optional().default([]),
  shots: z.array(BundleShotSchema).max(2000).default([]),
  characters: z.array(BundleCharacterSchema).max(500).default([]),
  projectAssets: z.array(BundleProjectAssetSchema).max(1000).optional().default([]),
  assets: z.array(BundleAssetEntrySchema).max(5000).default([]),
});
export type EpisodeBundleManifest = z.infer<typeof EpisodeBundleManifestSchema>;

export const ImportEpisodeBundleSummarySchema = z.object({
  episodeName: z.string(),
  shotsCreated: z.number().int().nonnegative(),
  assetsImported: z.number().int().nonnegative(),
  charactersCreated: z.array(z.string()),
  charactersReused: z.array(z.string()),
});
export type ImportEpisodeBundleSummary = z.infer<
  typeof ImportEpisodeBundleSummarySchema
>;

export const ImportEpisodeBundleResultSchema = z.object({
  episode: EpisodeSchema.extend({
    shots: z.array(ShotSchema),
  }),
  summary: ImportEpisodeBundleSummarySchema,
});
export type ImportEpisodeBundleResult = z.infer<
  typeof ImportEpisodeBundleResultSchema
>;

/**
 * Render a human-readable Markdown script document included inside the exported .zip bundle.
 */
export function formatBundleStoryboardMarkdown(
  manifest: EpisodeBundleManifest
): string {
  const lines: string[] = [];
  const assetById = new Map(manifest.assets.map((a) => [a.id, a]));
  const charById = new Map(manifest.characters.map((c) => [c.id, c]));

  lines.push(`# ${manifest.episode.name}`);
  lines.push("");

  if (manifest.sourceProject) {
    lines.push(`- 所属项目：${manifest.sourceProject.name}`);
    if (manifest.sourceProject.description.trim()) {
      lines.push(`- 故事简介：${manifest.sourceProject.description.trim()}`);
    }
    if (manifest.sourceProject.stylePrefix.trim()) {
      lines.push(`- 风格前缀：${manifest.sourceProject.stylePrefix.trim()}`);
    }
    if (manifest.sourceProject.styleSuffix.trim()) {
      lines.push(`- 风格后缀：${manifest.sourceProject.styleSuffix.trim()}`);
    }
  }
  lines.push(`- 导出时间：${manifest.exportedAt}`);
  lines.push("");

  if (manifest.characters.length > 0) {
    lines.push("## 出场角色");
    lines.push("");
    for (const ch of manifest.characters) {
      lines.push(`### ${ch.name}`);
      if (ch.summary.trim()) lines.push(`- 简介：${ch.summary.trim()}`);
      if (ch.description.trim()) lines.push(`- 设定：${ch.description.trim()}`);
      if (ch.outfits.length > 0) {
        lines.push("- 穿搭：");
        for (const o of ch.outfits) {
          const desc = o.description.trim() ? `：${o.description.trim()}` : "";
          lines.push(`  - ${o.name}${desc}`);
        }
      }
      if (ch.images.length > 0) {
        lines.push("- 设定图：");
        for (const img of ch.images) {
          const asset = assetById.get(img.assetId);
          if (asset) {
            lines.push(`  - ${img.label}（${img.kind}）：\`${asset.zipPath}\``);
          }
        }
      }
      lines.push("");
    }
  }

  const sb = manifest.episode.storyboard;
  if (sb) {
    lines.push("## 分镜策划");
    lines.push("");
    if (sb.story.trim()) {
      lines.push("### 故事概要");
      lines.push("");
      lines.push(sb.story.trim());
      lines.push("");
    }
    if (sb.durationSec != null) {
      lines.push(`- 目标时长：${sb.durationSec}s`);
    }
    if (sb.styleHint.trim()) {
      lines.push(`- 风格补充：${sb.styleHint.trim()}`);
    }
    lines.push("");

    if (sb.shots.length > 0) {
      lines.push("### 分镜脚本");
      lines.push("");
      const sorted = [...sb.shots].sort((a, b) => a.order - b.order);
      for (const s of sorted) {
        lines.push(`#### 镜 ${s.order}：${s.title}（${s.durationSec}s · ${s.mode}）`);
        lines.push("");
        const charNames = s.characterIds
          .map((id) => charById.get(id)?.name)
          .filter((n): n is string => Boolean(n));
        if (charNames.length > 0) {
          lines.push(`- 出场角色：${charNames.join("、")}`);
        }
        if (s.imageAssetId) {
          const asset = assetById.get(s.imageAssetId);
          if (asset) {
            lines.push(`- 首帧图：\`${asset.zipPath}\``);
          }
        }
        if (s.subtitle?.trim()) {
          lines.push(`- 字幕/台词：${s.subtitle.trim()}`);
        }
        if (s.imagePrompt.trim()) {
          lines.push("");
          lines.push("**画面 Prompt（首帧图）**");
          lines.push("");
          lines.push(s.imagePrompt.trim());
        }
        if (s.videoPrompt.trim()) {
          lines.push("");
          lines.push("**视频 Prompt（动态）**");
          lines.push("");
          lines.push(s.videoPrompt.trim());
        }
        lines.push("");
      }
    }
  }

  if (manifest.shots.length > 0) {
    lines.push("## 镜头列表");
    lines.push("");
    for (let i = 0; i < manifest.shots.length; i++) {
      const shot = manifest.shots[i];
      const reviewTag =
        shot.reviewStatus && shot.reviewStatus !== "unreviewed"
          ? ` · ${SHOT_REVIEW_STATUS_LABELS[shot.reviewStatus]}`
          : "";
      lines.push(`### ${i + 1}. ${shot.name}（${shot.mode}${reviewTag}）`);
      if (shot.reviewNote?.trim()) {
        lines.push(`- 打磨备注：${shot.reviewNote.trim()}`);
      }
      if (shot.subtitle.trim()) {
        lines.push(`- 字幕：${shot.subtitle.trim()}`);
      }
      if (shot.imagePrompt?.trim()) {
        lines.push(`- 画面 Prompt（首帧图）：${shot.imagePrompt.trim()}`);
      }
      if (shot.prompt.trim()) {
        lines.push(`- 视频 Prompt：${shot.prompt.trim()}`);
      }
      lines.push("");
    }
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
