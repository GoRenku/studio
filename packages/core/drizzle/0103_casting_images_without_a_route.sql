PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_casting_candidate` (
	`asset_file_id` text PRIMARY KEY NOT NULL,
	`casting_round_id` text NOT NULL,
	`status` text NOT NULL,
	`model_key` text,
	FOREIGN KEY (`asset_file_id`) REFERENCES `asset_file`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`casting_round_id`) REFERENCES `casting_round`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_casting_candidate`("asset_file_id", "casting_round_id", "status", "model_key") SELECT "asset_file_id", "casting_round_id", "status", "model_key" FROM `casting_candidate`;--> statement-breakpoint
DROP TABLE `casting_candidate`;--> statement-breakpoint
ALTER TABLE `__new_casting_candidate` RENAME TO `casting_candidate`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `casting_candidate_round_idx` ON `casting_candidate` (`casting_round_id`);--> statement-breakpoint
UPDATE `project_store_schema` SET `generation` = 83;
