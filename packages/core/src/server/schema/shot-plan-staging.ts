import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { shotPlans } from './shot-plans.js';

/** One staging document per staging Shot Plan. */
export const shotPlanStagings = sqliteTable('shot_plan_staging', {
  shotPlanId: text('shot_plan_id').primaryKey().references(() => shotPlans.id),
  stagingJson: text('staging_json').notNull(),
  version: integer('version').notNull(),
  updatedAt: text('updated_at').notNull(),
});
