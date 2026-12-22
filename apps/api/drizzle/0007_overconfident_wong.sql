CREATE TABLE `character_outfits` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`gemini_prompt_json` text,
	`is_default` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `character_outfits` ("id", "character_id", "name", "description", "gemini_prompt_json", "is_default", "sort_order", "created_at", "updated_at")
SELECT 'coft_' || substr(replace("id", 'chr_', ''), 1, 12), "id", '默认服装', trim("outfit"), NULL, 1, 0, "created_at", "updated_at"
FROM `characters`
WHERE trim("outfit") != '';--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_character_images` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`outfit_id` text,
	`kind` text DEFAULT 'real' NOT NULL,
	`label` text DEFAULT '默认形象' NOT NULL,
	`asset_id` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`outfit_id`) REFERENCES `character_outfits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_character_images`("id", "character_id", "outfit_id", "kind", "label", "asset_id", "is_default", "created_at")
SELECT "id", "character_id", NULL, CASE WHEN "kind" = 'reference' THEN 'real' WHEN "kind" = 'detail' THEN 'portrait' ELSE "kind" END, "label", "asset_id", "is_default", "created_at"
FROM `character_images`;--> statement-breakpoint
DROP TABLE `character_images`;--> statement-breakpoint
ALTER TABLE `__new_character_images` RENAME TO `character_images`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `characters` ADD `summary` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` DROP COLUMN `outfit`;
