ALTER TABLE `episodes` ADD `last_export_json` text;--> statement-breakpoint
ALTER TABLE `shots` ADD `subtitle` text DEFAULT '' NOT NULL;