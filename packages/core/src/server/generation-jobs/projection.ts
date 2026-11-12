import type { GenerationJob } from '../../client/generation-jobs.js';
import type { ProjectRelativePath } from '../../client/project/index.js';
import type { GenerationJobRecord } from '../database/access/generation-jobs.js';
import { readGenerationJobRecord } from '../database/access/generation-jobs.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';

export function toGenerationJob(record: GenerationJobRecord): GenerationJob {
  return { ...record, reviewPath: record.reviewPath as ProjectRelativePath };
}

export function requireGenerationJobRecord(session: DatabaseSession, jobId: string): GenerationJobRecord {
  const record = readGenerationJobRecord(session, jobId);
  if (!record) {
    throw new ProjectDataError('CORE_GENERATION_JOB_NOT_FOUND', `There is no recorded generation job ${jobId}.`, {
      suggestion: 'Use a job id from renku generation job record or renku generation job list.',
    });
  }
  return record;
}
