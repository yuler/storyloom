import { z } from "zod";
import { JobSchema, type Job, type JobShot } from "./job";
import { ShotModeSchema } from "./schemas";

/** Frozen at enqueue time so a Generation can be re-run or audited later. */
export const GenerationParamsSchema = z.object({
  shotName: z.string().default(""),
  mode: ShotModeSchema,
  prompt: z.string(),
  seed: z.number().int(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  length: z.number().int().positive(),
  steps: z.number().int().positive(),
  fps: z.number().positive(),
  gpu: z.string().min(1),
  ref_image_size: z.string().optional(),
  /** i2v first frame. */
  refImageAssetId: z.string().optional(),
  /** ref2va character images, in order. */
  refImageAssetIds: z.array(z.string()).optional(),
});
export type GenerationParams = z.infer<typeof GenerationParamsSchema>;

export interface JobItem {
  /** Generation id; becomes the shot id (and mp4 file name) in the job. */
  id: string;
  params: GenerationParams;
  /** Job-relative path of the i2v first frame. */
  refImage?: string;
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

  const shots: JobShot[] = items.map(({ id, params, refImage, refImages }) => {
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
    } else if (params.mode === "ref2va") {
      if (!refImages?.length) {
        throw new Error(`Shot ${params.shotName || id}: ref2va 需要角色参考图`);
      }
      shot.ref_images = refImages;
    }
    return shot;
  });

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
