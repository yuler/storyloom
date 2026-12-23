ALTER TABLE `shots` ADD `sort_order` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `shots` ADD `image_prompt` text DEFAULT '' NOT NULL;