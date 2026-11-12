CREATE TABLE `generation_job` (
	`id` text PRIMARY KEY NOT NULL,
	`review_path` text NOT NULL,
	`request_sha256` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`provider_job_id` text NOT NULL,
	`draft_id` text,
	`status` text NOT NULL,
	`close_reason` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);--> statement-breakpoint
PRAGMA user_version = 81;
