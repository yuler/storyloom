import { z } from "zod";
import { ShotModeSchema } from "./schemas";

export const JobDefaultsSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  length: z.number().int().positive().optional(),
  steps: z.number().int().positive(),
  fps: z.number().positive(),
  ref_image_size: z.string().optional(),
});
export type JobDefaults = z.infer<typeof JobDefaultsSchema>;

export const JobMiddleFrameSchema = z.object({
  image: z.string().min(1),
  position: z.number().min(1).max(99),
});
export type JobMiddleFrame = z.infer<typeof JobMiddleFrameSchema>;

export const JobShotSchema = z.object({
  id: z.string().min(1),
  mode: ShotModeSchema,
  prompt: z.string(),
  seed: z.number().int(),
  ref_image: z.string().optional(),
  last_frame: z.string().optional(),
  middle_frames: z.array(JobMiddleFrameSchema).optional(),
  ref_images: z.array(z.string()).optional(),
  length: z.number().int().positive().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  steps: z.number().int().positive().optional(),
  fps: z.number().positive().optional(),
  ref_image_size: z.string().optional(),
});
export type JobShot = z.infer<typeof JobShotSchema>;

export const JobSchema = z.object({
  gpu: z.string().min(1),
  session: z.string().min(1),
  defaults: JobDefaultsSchema,
  shots: z.array(JobShotSchema),
});
export type Job = z.infer<typeof JobSchema>;
