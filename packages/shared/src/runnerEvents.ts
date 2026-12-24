import { z } from "zod";

export const RunnerPhaseNameSchema = z.enum([
  "allocate",
  "upload",
  "setup",
  "render",
  "stop",
]);
export type RunnerPhaseName = z.infer<typeof RunnerPhaseNameSchema>;

export const RunnerEndStatusSchema = z.enum([
  "done",
  "error",
  "aborted",
  "budget",
]);
export type RunnerEndStatus = z.infer<typeof RunnerEndStatusSchema>;

/** Progress events emitted by @storyloom/colab while a job runs. */
export const RunnerEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("run_start"), cu_before: z.number().nullable() }),
  z.object({
    type: z.literal("alloc_start"),
    gpu: z.string(),
    attempt: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("alloc"),
    gpu: z.string(),
    attempt: z.number().int().positive(),
    ok: z.boolean(),
    error: z.string().optional(),
    recovered: z.boolean().optional(),
    endpoint: z.string().optional(),
    shape: z.string().optional(),
    variant: z.string().optional(),
  }),
  z.object({
    type: z.literal("phase"),
    name: RunnerPhaseNameSchema,
    state: z.enum(["start", "end"]),
    sec: z.number().optional(),
  }),
  z.object({ type: z.literal("shot_start"), shot_id: z.string() }),
  z.object({
    type: z.literal("shot_done"),
    shot_id: z.string(),
    path: z.string(),
    sec: z.number(),
    upload_wait_sec: z.number().optional(),
    render_sec: z.number().optional(),
    download_sec: z.number().optional(),
    output_bytes: z.number().int().nonnegative().optional(),
    started_at: z.string().optional(),
    ended_at: z.string().optional(),
  }),
  z.object({
    type: z.literal("shot_error"),
    shot_id: z.string(),
    error: z.string(),
    failure_stage: z.enum(["upload", "render", "download", "unknown"]).optional(),
    upload_wait_sec: z.number().optional(),
    render_sec: z.number().optional(),
    download_sec: z.number().optional(),
    sec: z.number().optional(),
    started_at: z.string().optional(),
    ended_at: z.string().optional(),
  }),
  z.object({
    type: z.literal("cu"),
    balance: z.number().nullable(),
    used: z.number().nullable(),
  }),
  z.object({
    type: z.literal("run_end"),
    status: RunnerEndStatusSchema,
    cu_after: z.number().nullable(),
    cu_used: z.number().nullable(),
    error: z.string().optional(),
  }),
]);
export type RunnerEvent = z.infer<typeof RunnerEventSchema>;
