import { z } from "zod";
import { ShotModeSchema } from "./schemas";

export const SAFE_IDENTIFIER_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
export const SAFE_GPU_SPEC_RE = /^[a-zA-Z0-9][a-zA-Z0-9,._-]{0,63}$/;

const SafeJobPathSchema = z
  .string()
  .min(1)
  .refine(
    (v) => !v.includes("\0") && !/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(v),
    "Path must not contain '..' segments or NUL bytes"
  );

export const JobDefaultsSchema = z.object({
  width: z.number().int().min(64).max(4096),
  height: z.number().int().min(64).max(4096),
  length: z.number().int().min(1).max(2048).optional(),
  steps: z.number().int().min(1).max(100),
  fps: z.number().min(1).max(120),
  ref_image_size: z.string().optional(),
});
export type JobDefaults = z.infer<typeof JobDefaultsSchema>;

export const JobMiddleFrameSchema = z.object({
  image: SafeJobPathSchema,
  position: z.number().min(1).max(99),
});
export type JobMiddleFrame = z.infer<typeof JobMiddleFrameSchema>;

export const JobShotSchema = z
  .object({
    id: z
      .string()
      .regex(
        SAFE_IDENTIFIER_RE,
        "Shot id must be 1-128 alphanumeric/._- chars starting with alphanumeric"
      ),
    mode: ShotModeSchema,
    prompt: z.string(),
    seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    ref_image: SafeJobPathSchema.optional(),
    last_frame: SafeJobPathSchema.optional(),
    middle_frames: z.array(JobMiddleFrameSchema).max(16).optional(),
    ref_images: z.array(SafeJobPathSchema).max(16).optional(),
    length: z.number().int().min(1).max(2048).optional(),
    width: z.number().int().min(64).max(4096).optional(),
    height: z.number().int().min(64).max(4096).optional(),
    steps: z.number().int().min(1).max(100).optional(),
    fps: z.number().min(1).max(120).optional(),
    ref_image_size: z.string().optional(),
  })
  .superRefine((shot, ctx) => {
    if (shot.mode === "i2v" && !shot.ref_image) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ref_image"],
        message: "i2v shot requires ref_image",
      });
    }
    if (shot.mode === "ref2va" && (!shot.ref_images || shot.ref_images.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ref_images"],
        message: "ref2va shot requires non-empty ref_images",
      });
    }
  });
export type JobShot = z.infer<typeof JobShotSchema>;

export const JobSchema = z.object({
  gpu: z
    .string()
    .regex(
      SAFE_GPU_SPEC_RE,
      "GPU spec must start with alphanumeric and contain only letters, digits, commas, dots, underscores, or hyphens"
    ),
  session: z
    .string()
    .regex(
      SAFE_IDENTIFIER_RE,
      "Session name must be 1-128 alphanumeric/._- chars starting with alphanumeric"
    ),
  defaults: JobDefaultsSchema,
  shots: z.array(JobShotSchema).min(1).max(2000),
});
export type Job = z.infer<typeof JobSchema>;
