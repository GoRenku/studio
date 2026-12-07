-- Custom SQL migration file, put your code below! --
-- Plan 0271 (ADR 0147): Screenplay Analyses now record turns, a story line and
-- audience questions instead of 0-100 scores. Scored analyses cannot be
-- converted, so they are cleared; the analyst writes new ones.
UPDATE `screenplay_analysis_state` SET `active_analysis_id` = NULL;--> statement-breakpoint
DELETE FROM `screenplay_analysis`;--> statement-breakpoint
UPDATE `project_store_schema` SET `generation` = 84;
