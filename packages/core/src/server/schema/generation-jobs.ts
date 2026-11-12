import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { GenerationJobCloseReason, GenerationJobStatus } from '../../client/generation-jobs.js';

/**
 * A provider job started from an approved review outside Renku. It keeps the
 * review's path and hash, so an import can check the request is unchanged,
 * and the provider's job id, so a later session can finish the job.
 */
export const generationJobs = sqliteTable('generation_job', {
  id: text('id').primaryKey(),
  reviewPath: text('review_path').notNull(),
  requestSha256: text('request_sha256').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  providerJobId: text('provider_job_id').notNull(),
  draftId: text('draft_id'),
  status: text('status').$type<GenerationJobStatus>().notNull(),
  closeReason: text('close_reason').$type<GenerationJobCloseReason>(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});
