ALTER TABLE `runs` ADD `gpu_name` text;
--> statement-breakpoint
ALTER TABLE `runs` ADD `vram_gb` real;
--> statement-breakpoint
ALTER TABLE `runs` ADD `colab_user` text;
--> statement-breakpoint
ALTER TABLE `runs` ADD `rate_per_hour` real;
--> statement-breakpoint
ALTER TABLE `runs` ADD `allocate_sec` real;
--> statement-breakpoint
ALTER TABLE `runs` ADD `setup_sec` real;
--> statement-breakpoint
ALTER TABLE `runs` ADD `setup_comfyui_sec` real;
--> statement-breakpoint
ALTER TABLE `runs` ADD `download_weights_sec` real;
--> statement-breakpoint
ALTER TABLE `runs` ADD `start_server_sec` real;
--> statement-breakpoint
ALTER TABLE `runs` ADD `idle_sec` real;
--> statement-breakpoint
ALTER TABLE `runs` ADD `stop_reason` text;
--> statement-breakpoint
ALTER TABLE `runs` ADD `error` text;
--> statement-breakpoint
CREATE TABLE `colab_shot_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text,
	`task_id` text,
	`generation_id` text,
	`project_id` text,
	`project_name` text,
	`episode_id` text,
	`episode_name` text,
	`shot_id` text,
	`shot_name` text DEFAULT '' NOT NULL,
	`colab_user` text,
	`gpu` text,
	`gpu_name` text,
	`mode` text DEFAULT 't2v' NOT NULL,
	`width` integer,
	`height` integer,
	`length` integer,
	`steps` integer,
	`ref_image_count` integer DEFAULT 0 NOT NULL,
	`seed` integer,
	`status` text DEFAULT 'done' NOT NULL,
	`failure_stage` text,
	`error` text,
	`started_at` text,
	`ended_at` text NOT NULL,
	`upload_wait_sec` real,
	`render_sec` real,
	`download_sec` real,
	`total_sec` real,
	`output_bytes` integer,
	`rate_per_hour` real,
	`estimated_cu` real
);
--> statement-breakpoint
CREATE INDEX `idx_colab_shot_runs_ended_at` ON `colab_shot_runs` (`ended_at`);
--> statement-breakpoint
CREATE INDEX `idx_colab_shot_runs_run_id` ON `colab_shot_runs` (`run_id`);
--> statement-breakpoint
CREATE INDEX `idx_colab_shot_runs_task_id` ON `colab_shot_runs` (`task_id`);
