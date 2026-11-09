import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { assetFiles } from './asset-files.js';
import { shotPlans } from './shot-plans.js';

export const shotPlanPrevisRevisions = sqliteTable('shot_plan_previs_revision', {
  id: text('id').primaryKey(),
  shotPlanId: text('shot_plan_id').notNull().references(() => shotPlans.id),
  number: integer('number').notNull(),
  sourceDirectory: text('source_directory').notNull(),
  sourceHash: text('source_hash').notNull(),
  renderHash: text('render_hash').notNull(),
  assetFileId: text('asset_file_id').notNull().references(() => assetFiles.id),
  createdAt: text('created_at').notNull(),
}, (table) => [
  uniqueIndex('shot_plan_previs_number_idx').on(table.shotPlanId, table.number),
  uniqueIndex('shot_plan_previs_content_idx').on(table.shotPlanId, table.sourceHash, table.renderHash),
]);

/**
 * A video of one camera recorded with a staging revision, for a camera run
 * that has extra coverage. The revision's own video is the cut.
 */
export const shotPlanPrevisCoverageVideos = sqliteTable('shot_plan_previs_coverage_video', {
  id: text('id').primaryKey(),
  previsRevisionId: text('previs_revision_id').notNull().references(() => shotPlanPrevisRevisions.id),
  cameraKey: text('camera_key').notNull(),
  cameraLabel: text('camera_label').notNull(),
  startFrame: integer('start_frame').notNull(),
  endFrame: integer('end_frame').notNull(),
  assetFileId: text('asset_file_id').notNull().references(() => assetFiles.id),
  createdAt: text('created_at').notNull(),
}, (table) => [
  uniqueIndex('shot_plan_previs_coverage_span_idx').on(table.previsRevisionId, table.cameraKey, table.startFrame),
  uniqueIndex('shot_plan_previs_coverage_file_idx').on(table.assetFileId),
]);
