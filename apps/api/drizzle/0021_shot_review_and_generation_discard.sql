ALTER TABLE `shots` ADD `review_status` text DEFAULT 'unreviewed' NOT NULL;
--> statement-breakpoint
ALTER TABLE `shots` ADD `review_note` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `shots` ADD `review_updated_at` text;
--> statement-breakpoint
ALTER TABLE `generations` ADD `note` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `generations` ADD `discarded_at` text;
--> statement-breakpoint
ALTER TABLE `generations` ADD `completed_at` text;
