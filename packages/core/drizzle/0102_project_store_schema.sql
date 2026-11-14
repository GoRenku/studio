CREATE TABLE `project_store_schema` (
	`singleton_id` integer PRIMARY KEY NOT NULL,
	`generation` integer NOT NULL,
	CONSTRAINT "project_store_schema_singleton_id_check" CHECK("project_store_schema"."singleton_id" = 1)
);--> statement-breakpoint
INSERT INTO `project_store_schema` (`singleton_id`, `generation`) VALUES (1, 82);
