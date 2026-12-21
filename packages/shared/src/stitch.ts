import { z } from "zod";

export const StitchTransitionSchema = z.enum(["fade", "none", "fadeblack"]);
export type StitchTransition = z.infer<typeof StitchTransitionSchema>;

export const EpisodeExportSchema = z.object({
  videoAssetId: z.string(),
  videoUrl: z.string(),
  srtAssetId: z.string().nullable().optional(),
  srtUrl: z.string().nullable().optional(),
  durationSec: z.number(),
  clipCount: z.number().int().positive(),
  skippedCount: z.number().int().nonnegative(),
  muteAudio: z.boolean(),
  burnSubtitles: z.boolean(),
  transition: StitchTransitionSchema,
  transitionSec: z.number().nonnegative(),
  createdAt: z.string(),
});
export type EpisodeExport = z.infer<typeof EpisodeExportSchema>;

export const StitchEpisodeRequestSchema = z.object({
  muteAudio: z.boolean().default(false),
  transition: StitchTransitionSchema.default("fade"),
  transitionSec: z.number().min(0).max(2).default(0.35),
  burnSubtitles: z.boolean().default(true),
  subtitles: z.record(z.string()).optional(),
  shotIds: z.array(z.string()).optional(),
});
export type StitchEpisodeRequest = z.infer<typeof StitchEpisodeRequestSchema>;

export const SubtitleItemSchema = z.object({
  shotId: z.string(),
  subtitle: z.string(),
});
export type SubtitleItem = z.infer<typeof SubtitleItemSchema>;

export const GenerateSubtitlesResponseSchema = z.object({
  subtitles: z.array(SubtitleItemSchema),
});
export type GenerateSubtitlesResponse = z.infer<
  typeof GenerateSubtitlesResponseSchema
>;
