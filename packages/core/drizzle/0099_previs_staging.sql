CREATE TABLE `shot_plan_staging` (
	`shot_plan_id` text PRIMARY KEY NOT NULL,
	`staging_json` text NOT NULL,
	`version` integer NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shot_plan_id`) REFERENCES `shot_plan`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `cast_member` ADD `stand_in` text;--> statement-breakpoint
ALTER TABLE `location` ADD `set_layout` text;--> statement-breakpoint
ALTER TABLE `prop` ADD `stand_in` text;--> statement-breakpoint
PRAGMA user_version = 79;
