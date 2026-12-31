ALTER TABLE `projects` ADD `production_preset` text DEFAULT 'general' NOT NULL;
--> statement-breakpoint
CREATE TABLE `scenes` (
	`id` text PRIMARY KEY NOT NULL,
	`episode_id` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`title` text DEFAULT '第 1 场' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`target_duration_sec` integer,
	`character_ids_json` text DEFAULT '[]' NOT NULL,
	`character_outfits_json` text DEFAULT '{}' NOT NULL,
	`project_asset_ids_json` text DEFAULT '[]' NOT NULL,
	`canvas_json` text DEFAULT '{"nodes":[],"edges":[]}' NOT NULL,
	`bgm_asset_id` text,
	`bgm_volume` real DEFAULT 0.25 NOT NULL,
	`transition_out` text DEFAULT 'none' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bgm_asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `shots` ADD `scene_id` text REFERENCES `scenes`(`id`) ON DELETE cascade;
