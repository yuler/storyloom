CREATE TABLE `text_model_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`action` text DEFAULT 'unknown' NOT NULL,
	`status` text DEFAULT 'success' NOT NULL,
	`error` text,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cached_tokens` integer DEFAULT 0 NOT NULL,
	`estimated_cost_cny` real,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);