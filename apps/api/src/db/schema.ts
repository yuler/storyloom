import {
  integer,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

export const assets = sqliteTable("assets", {
  id: text("id").primaryKey(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  relPath: text("rel_path").notNull(),
  createdAt: text("created_at").notNull(),
});

export const characters = sqliteTable("characters", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  summary: text("summary").notNull().default(""),
  description: text("description").notNull().default(""),
  voiceProfile: text("voice_profile").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  geminiPromptsJson: text("gemini_prompts_json"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const characterOutfits = sqliteTable("character_outfits", {
  id: text("id").primaryKey(),
  characterId: text("character_id")
    .notNull()
    .references(() => characters.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  geminiPromptJson: text("gemini_prompt_json"),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const characterImages = sqliteTable("character_images", {
  id: text("id").primaryKey(),
  characterId: text("character_id")
    .notNull()
    .references(() => characters.id, { onDelete: "cascade" }),
  outfitId: text("outfit_id").references(() => characterOutfits.id, {
    onDelete: "cascade",
  }),
  kind: text("kind").notNull().default("real"),
  label: text("label").notNull().default("默认形象"),
  assetId: text("asset_id")
    .notNull()
    .references(() => assets.id, { onDelete: "cascade" }),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  productionPreset: text("production_preset").notNull().default("general"),
  stylePrefix: text("style_prefix").notNull().default(""),
  styleSuffix: text("style_suffix").notNull().default(""),
  defaultsJson: text("defaults_json").notNull().default("{}"),
  castJson: text("cast_json").notNull().default("[]"),
  sortOrder: integer("sort_order").notNull().default(0),
  archivedAt: text("archived_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const projectAssets = sqliteTable("project_assets", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("scene"),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  imagePrompt: text("image_prompt").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const projectAssetImages = sqliteTable("project_asset_images", {
  id: text("id").primaryKey(),
  projectAssetId: text("project_asset_id")
    .notNull()
    .references(() => projectAssets.id, { onDelete: "cascade" }),
  label: text("label").notNull().default("默认设定图"),
  assetId: text("asset_id")
    .notNull()
    .references(() => assets.id, { onDelete: "cascade" }),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const episodes = sqliteTable("episodes", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  defaultsJson: text("defaults_json").notNull().default("{}"),
  canvasJson: text("canvas_json").notNull().default('{"nodes":[],"edges":[]}'),
  storyboardJson: text("storyboard_json"),
  lastExportJson: text("last_export_json"),
  archivedAt: text("archived_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const scenes = sqliteTable("scenes", {
  id: text("id").primaryKey(),
  episodeId: text("episode_id")
    .notNull()
    .references(() => episodes.id, { onDelete: "cascade" }),
  sortOrder: integer("sort_order").notNull().default(0),
  title: text("title").notNull().default("第 1 场"),
  summary: text("summary").notNull().default(""),
  location: text("location").notNull().default(""),
  targetDurationSec: integer("target_duration_sec"),
  characterIdsJson: text("character_ids_json").notNull().default("[]"),
  characterOutfitsJson: text("character_outfits_json").notNull().default("{}"),
  projectAssetIdsJson: text("project_asset_ids_json").notNull().default("[]"),
  canvasJson: text("canvas_json").notNull().default('{"nodes":[],"edges":[]}'),
  bgmAssetId: text("bgm_asset_id").references(() => assets.id, {
    onDelete: "set null",
  }),
  bgmVolume: real("bgm_volume").notNull().default(0.25),
  transitionOut: text("transition_out").notNull().default("none"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const shots = sqliteTable("shots", {
  id: text("id").primaryKey(),
  episodeId: text("episode_id")
    .notNull()
    .references(() => episodes.id, { onDelete: "cascade" }),
  sceneId: text("scene_id").references(() => scenes.id, {
    onDelete: "cascade",
  }),
  sortOrder: integer("sort_order").notNull().default(0),
  name: text("name").notNull(),
  imagePrompt: text("image_prompt").notNull().default(""),
  keyframePromptsJson: text("keyframe_prompts_json").notNull().default("[]"),
  projectAssetIdsJson: text("project_asset_ids_json").notNull().default("[]"),
  prompt: text("prompt").notNull().default(""),
  subtitle: text("subtitle").notNull().default(""),
  mode: text("mode").notNull().default("t2v"),
  modeManual: integer("mode_manual", { mode: "boolean" }).notNull().default(false),
  seed: integer("seed").notNull().default(42),
  seedLocked: integer("seed_locked", { mode: "boolean" }).notNull().default(false),
  continueFromPrev: integer("continue_from_prev", { mode: "boolean" }).notNull().default(false),
  length: integer("length"),
  reviewStatus: text("review_status").notNull().default("unreviewed"),
  reviewNote: text("review_note").notNull().default(""),
  reviewUpdatedAt: text("review_updated_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const generations = sqliteTable("generations", {
  id: text("id").primaryKey(),
  shotId: text("shot_id")
    .notNull()
    .references(() => shots.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("queued"),
  paramsSnapshotJson: text("params_snapshot_json").notNull().default("{}"),
  assetId: text("asset_id").references(() => assets.id, { onDelete: "set null" }),
  error: text("error"),
  note: text("note").notNull().default(""),
  discardedAt: text("discarded_at"),
  completedAt: text("completed_at"),
  createdAt: text("created_at").notNull(),
});

export const runs = sqliteTable("runs", {
  id: text("id").primaryKey(),
  sessionName: text("session_name").notNull(),
  machineId: text("machine_id"),
  gpu: text("gpu"),
  gpuName: text("gpu_name"),
  vramGb: real("vram_gb"),
  colabUser: text("colab_user"),
  cuBefore: real("cu_before"),
  cuAfter: real("cu_after"),
  cuUsed: real("cu_used").notNull().default(0),
  budget: real("budget"),
  ratePerHour: real("rate_per_hour"),
  allocateSec: real("allocate_sec"),
  setupSec: real("setup_sec"),
  setupComfyuiSec: real("setup_comfyui_sec"),
  downloadWeightsSec: real("download_weights_sec"),
  startServerSec: real("start_server_sec"),
  idleSec: real("idle_sec"),
  stopReason: text("stop_reason"),
  error: text("error"),
  status: text("status").notNull().default("running"),
  createdAt: text("created_at").notNull(),
  endedAt: text("ended_at"),
});

export const colabShotRuns = sqliteTable("colab_shot_runs", {
  id: text("id").primaryKey(),
  runId: text("run_id"),
  taskId: text("task_id"),
  generationId: text("generation_id"),
  projectId: text("project_id"),
  projectName: text("project_name"),
  episodeId: text("episode_id"),
  episodeName: text("episode_name"),
  shotId: text("shot_id"),
  shotName: text("shot_name").notNull().default(""),
  colabUser: text("colab_user"),
  gpu: text("gpu"),
  gpuName: text("gpu_name"),
  mode: text("mode").notNull().default("t2v"),
  width: integer("width"),
  height: integer("height"),
  length: integer("length"),
  steps: integer("steps"),
  refImageCount: integer("ref_image_count").notNull().default(0),
  seed: integer("seed"),
  status: text("status").notNull().default("done"),
  failureStage: text("failure_stage"),
  error: text("error"),
  startedAt: text("started_at"),
  endedAt: text("ended_at").notNull(),
  uploadWaitSec: real("upload_wait_sec"),
  renderSec: real("render_sec"),
  downloadSec: real("download_sec"),
  totalSec: real("total_sec"),
  outputBytes: integer("output_bytes"),
  ratePerHour: real("rate_per_hour"),
  estimatedCu: real("estimated_cu"),
});

export const tasks = sqliteTable("tasks", {
  id: text("id").primaryKey(),
  generationId: text("generation_id")
    .notNull()
    .references(() => generations.id, { onDelete: "cascade" }),
  runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
  machineId: text("machine_id"),
  status: text("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  error: text("error"),
  /** Hidden from the queue panel by "clear finished"; the history row is kept. */
  dismissed: integer("dismissed", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const textModelCalls = sqliteTable("text_model_calls", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  action: text("action").notNull().default("unknown"),
  status: text("status").notNull().default("success"),
  error: text("error"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  cachedTokens: integer("cached_tokens").notNull().default(0),
  estimatedCostCny: real("estimated_cost_cny"),
  durationMs: integer("duration_ms").notNull().default(0),
  createdAt: text("created_at").notNull(),
});
