import { z } from "zod";
import { UsagePaginationSchema, UsageRangeSchema } from "./usage";

export const ColabUsageViewSchema = z.enum(["shots", "sessions"]);
export type ColabUsageView = z.infer<typeof ColabUsageViewSchema>;

export const ColabShotStatusSchema = z.enum(["done", "failed", "skipped"]);
export type ColabShotStatus = z.infer<typeof ColabShotStatusSchema>;

export const ColabShotStatusFilterSchema = z.enum([
  "all",
  "done",
  "failed",
  "skipped",
]);
export type ColabShotStatusFilter = z.infer<typeof ColabShotStatusFilterSchema>;

export const ColabFailureStageSchema = z.enum([
  "upload",
  "render",
  "download",
  "unknown",
]);
export type ColabFailureStage = z.infer<typeof ColabFailureStageSchema>;

export const ColabStopReasonSchema = z.enum([
  "user",
  "idle",
  "budget",
  "auto_done",
  "vanished",
  "error",
  "recovered",
]);
export type ColabStopReason = z.infer<typeof ColabStopReasonSchema>;

export const COLAB_STOP_REASON_LABELS: Record<ColabStopReason, string> = {
  user: "手动停止",
  idle: "空转超时",
  budget: "达到预算上限",
  auto_done: "跑完自动停",
  vanished: "外部回收/断开",
  error: "异常终止",
  recovered: "重启恢复清理",
};

export const COLAB_FAILURE_STAGE_LABELS: Record<ColabFailureStage, string> = {
  upload: "上传参考图",
  render: "远端渲染",
  download: "下载视频",
  unknown: "未知阶段",
};

export const ColabShotRunItemSchema = z.object({
  id: z.string(),
  runId: z.string().nullable(),
  taskId: z.string().nullable(),
  generationId: z.string().nullable(),
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
  episodeId: z.string().nullable(),
  episodeName: z.string().nullable(),
  shotId: z.string().nullable(),
  shotName: z.string(),
  colabUser: z.string().nullable(),
  gpu: z.string().nullable(),
  gpuName: z.string().nullable(),
  mode: z.string(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  length: z.number().int().positive().nullable(),
  steps: z.number().int().positive().nullable(),
  refImageCount: z.number().int().nonnegative(),
  seed: z.number().int().nullable(),
  status: ColabShotStatusSchema,
  failureStage: ColabFailureStageSchema.nullable(),
  error: z.string().nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string(),
  uploadWaitSec: z.number().nonnegative().nullable(),
  renderSec: z.number().nonnegative().nullable(),
  downloadSec: z.number().nonnegative().nullable(),
  totalSec: z.number().nonnegative().nullable(),
  outputBytes: z.number().int().nonnegative().nullable(),
  ratePerHour: z.number().nonnegative().nullable(),
  estimatedCu: z.number().nonnegative().nullable(),
});
export type ColabShotRunItem = z.infer<typeof ColabShotRunItemSchema>;

export const ColabSessionRunItemSchema = z.object({
  id: z.string(),
  sessionName: z.string(),
  colabUser: z.string().nullable(),
  gpu: z.string().nullable(),
  gpuName: z.string().nullable(),
  vramGb: z.number().nonnegative().nullable(),
  status: z.string(),
  stopReason: ColabStopReasonSchema.nullable(),
  error: z.string().nullable(),
  cuBefore: z.number().nullable(),
  cuAfter: z.number().nullable(),
  cuUsed: z.number().nonnegative(),
  /** Session CU apportioned to the selected project/episode; null when unscoped. */
  attributedCu: z.number().nonnegative().nullable(),
  budget: z.number().nullable(),
  ratePerHour: z.number().nonnegative().nullable(),
  allocateSec: z.number().nonnegative().nullable(),
  setupSec: z.number().nonnegative().nullable(),
  setupComfyuiSec: z.number().nonnegative().nullable(),
  downloadWeightsSec: z.number().nonnegative().nullable(),
  startServerSec: z.number().nonnegative().nullable(),
  renderSec: z.number().nonnegative(),
  idleSec: z.number().nonnegative().nullable(),
  wallSec: z.number().nonnegative().nullable(),
  shotCount: z.number().int().nonnegative(),
  doneShots: z.number().int().nonnegative(),
  failedShots: z.number().int().nonnegative(),
  createdAt: z.string(),
  endedAt: z.string().nullable(),
});
export type ColabSessionRunItem = z.infer<typeof ColabSessionRunItemSchema>;

export const ColabOverheadBreakdownSchema = z.object({
  renderSec: z.number().nonnegative(),
  setupSec: z.number().nonnegative(),
  idleSec: z.number().nonnegative(),
  otherSec: z.number().nonnegative(),
  totalWallSec: z.number().nonnegative(),
  renderPct: z.number().nonnegative().nullable(),
  setupPct: z.number().nonnegative().nullable(),
  idlePct: z.number().nonnegative().nullable(),
  estimatedRenderCu: z.number().nonnegative(),
  estimatedOverheadCu: z.number().nonnegative(),
});
export type ColabOverheadBreakdown = z.infer<
  typeof ColabOverheadBreakdownSchema
>;

export const ColabUsageSummarySchema = z.object({
  totalShots: z.number().int().nonnegative(),
  doneShots: z.number().int().nonnegative(),
  failedShots: z.number().int().nonnegative(),
  skippedShots: z.number().int().nonnegative(),
  successRate: z.number().nonnegative().nullable(),
  totalSessions: z.number().int().nonnegative(),
  totalSessionCuUsed: z.number().nonnegative(),
  totalEstimatedShotCu: z.number().nonnegative(),
  avgRenderSec: z.number().nonnegative().nullable(),
  avgDownloadSec: z.number().nonnegative().nullable(),
  avgTotalSec: z.number().nonnegative().nullable(),
  avgEstimatedShotCu: z.number().nonnegative().nullable(),
  overhead: ColabOverheadBreakdownSchema,
});
export type ColabUsageSummary = z.infer<typeof ColabUsageSummarySchema>;

export const ColabBenchmarkRowSchema = z.object({
  gpu: z.string(),
  mode: z.string(),
  totalShots: z.number().int().nonnegative(),
  doneShots: z.number().int().nonnegative(),
  failedShots: z.number().int().nonnegative(),
  successRate: z.number().nonnegative().nullable(),
  avgRenderSec: z.number().nonnegative().nullable(),
  avgDownloadSec: z.number().nonnegative().nullable(),
  avgTotalSec: z.number().nonnegative().nullable(),
  avgEstimatedCu: z.number().nonnegative().nullable(),
});
export type ColabBenchmarkRow = z.infer<typeof ColabBenchmarkRowSchema>;

export const ColabUsageTimelineBucketSchema = z.object({
  bucket: z.string(),
  label: z.string(),
  shots: z.number().int().nonnegative(),
  doneShots: z.number().int().nonnegative(),
  failedShots: z.number().int().nonnegative(),
  sessions: z.number().int().nonnegative(),
  estimatedShotCu: z.number().nonnegative(),
  sessionCuUsed: z.number().nonnegative(),
  totalRenderSec: z.number().nonnegative(),
});
export type ColabUsageTimelineBucket = z.infer<
  typeof ColabUsageTimelineBucketSchema
>;

export const ColabUsageProjectOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  episodes: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type ColabUsageProjectOption = z.infer<
  typeof ColabUsageProjectOptionSchema
>;

export const ColabUsageOptionsSchema = z.object({
  gpus: z.array(z.string()),
  modes: z.array(z.string()),
  accounts: z.array(z.string()),
  /** Distinct projects/episodes seen in shot rows of the range (snapshot names). */
  projects: z.array(ColabUsageProjectOptionSchema),
  /** Some shot rows in the range have no project. */
  hasUnassignedProject: z.boolean(),
});
export type ColabUsageOptions = z.infer<typeof ColabUsageOptionsSchema>;

export const ColabUsageResponseSchema = z.object({
  range: UsageRangeSchema,
  view: ColabUsageViewSchema,
  granularity: z.enum(["hour", "day"]),
  filters: z.object({
    gpu: z.string(),
    mode: z.string(),
    status: ColabShotStatusFilterSchema,
    account: z.string(),
    /** "all", "none" (unassigned) or a project id. */
    project: z.string(),
    /** "all", "none" or an episode id; always "all" unless project is an id. */
    episode: z.string(),
  }),
  options: ColabUsageOptionsSchema,
  summary: ColabUsageSummarySchema,
  benchmarks: z.array(ColabBenchmarkRowSchema),
  timeline: z.array(ColabUsageTimelineBucketSchema),
  shots: z.array(ColabShotRunItemSchema),
  sessions: z.array(ColabSessionRunItemSchema),
  pagination: UsagePaginationSchema,
});
export type ColabUsageResponse = z.infer<typeof ColabUsageResponseSchema>;
