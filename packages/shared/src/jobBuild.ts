import { z } from "zod";
import { JobSchema, type Job, type JobShot } from "./job";
import { ShotModeSchema } from "./schemas";

export const GenerationMiddleFrameSchema = z.object({
  assetId: z.string().min(1),
  position: z.number().min(1).max(99),
});
export type GenerationMiddleFrame = z.infer<typeof GenerationMiddleFrameSchema>;

/** Frozen at enqueue time so a Generation can be re-run or audited later. */
export const GenerationParamsSchema = z.object({
  shotName: z.string().default(""),
  mode: ShotModeSchema,
  prompt: z.string(),
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  width: z.number().int().min(64).max(4096),
  height: z.number().int().min(64).max(4096),
  length: z.number().int().min(1).max(2048),
  steps: z.number().int().min(1).max(100),
  fps: z.number().min(1).max(120),
  gpu: z.string().min(1),
  ref_image_size: z.string().optional(),
  /** i2v first frame. */
  refImageAssetId: z.string().optional(),
  /** i2v optional last frame (FL2VA). */
  lastFrameAssetId: z.string().optional(),
  /** i2v optional middle keyframes anchored via MiniMaxH3AddGuide. */
  middleFrames: z.array(GenerationMiddleFrameSchema).optional(),
  /** ref2va character images, in order. */
  refImageAssetIds: z.array(z.string()).optional(),
  /** When set, this chained long-take shot awaits & extracts the real last frame from this preceding shot before rendering. */
  handoffFromShotId: z.string().optional(),
  /** Compile-time lossless H3 sanitization notes (for auditability). */
  sanitizedChanges: z.array(z.string()).optional(),
});
export type GenerationParams = z.infer<typeof GenerationParamsSchema>;

export interface JobItem {
  /** Generation id; becomes the shot id (and mp4 file name) in the job. */
  id: string;
  params: GenerationParams;
  /** Job-relative path of the i2v first frame. */
  refImage?: string;
  /** Job-relative path of the i2v last frame. */
  lastFrame?: string;
  /** Job-relative paths and percentage positions of i2v middle frames. */
  middleFrames?: Array<{ image: string; position: number }>;
  /** Job-relative paths of the ref2va images. */
  refImages?: string[];
}

export interface BuildJobInput {
  session: string;
  gpu: string;
  items: JobItem[];
}

export function buildJob({ session, gpu, items }: BuildJobInput): Job {
  if (items.length === 0) throw new Error("Cannot build a job with no shots");
  const first = items[0].params;

  const shots: JobShot[] = items.map(
    ({ id, params, refImage, lastFrame, middleFrames, refImages }) => {
      const shot: JobShot = {
        id,
        mode: params.mode,
        prompt: params.prompt,
        seed: params.seed,
        length: params.length,
        width: params.width,
        height: params.height,
        steps: params.steps,
        fps: params.fps,
      };
      if (params.ref_image_size) shot.ref_image_size = params.ref_image_size;
      if (params.mode === "i2v") {
        if (!refImage) throw new Error(`Shot ${params.shotName || id}: i2v 需要首帧图`);
        shot.ref_image = refImage;
        if (lastFrame) shot.last_frame = lastFrame;
        if (middleFrames?.length) shot.middle_frames = middleFrames;
      } else if (params.mode === "ref2va") {
        if (!refImages?.length) {
          throw new Error(`Shot ${params.shotName || id}: ref2va 需要角色参考图`);
        }
        shot.ref_images = refImages;
      }
      return shot;
    }
  );

  return JobSchema.parse({
    gpu,
    session,
    defaults: {
      width: first.width,
      height: first.height,
      length: first.length,
      steps: first.steps,
      fps: first.fps,
    },
    shots,
  });
}
