CREATE TABLE `shot_plan_previs_coverage_video` (
	`id` text PRIMARY KEY NOT NULL,
	`previs_revision_id` text NOT NULL,
	`camera_key` text NOT NULL,
	`camera_label` text NOT NULL,
	`start_frame` integer NOT NULL,
	`end_frame` integer NOT NULL,
	`asset_file_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`previs_revision_id`) REFERENCES `shot_plan_previs_revision`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`asset_file_id`) REFERENCES `asset_file`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shot_plan_previs_coverage_span_idx` ON `shot_plan_previs_coverage_video` (`previs_revision_id`,`camera_key`,`start_frame`);--> statement-breakpoint
CREATE UNIQUE INDEX `shot_plan_previs_coverage_file_idx` ON `shot_plan_previs_coverage_video` (`asset_file_id`);--> statement-breakpoint
ALTER TABLE `shot_plan_clip` ADD `coverage_video_id` text REFERENCES shot_plan_previs_coverage_video(id);--> statement-breakpoint
PRAGMA user_version = 80;
