import type { GenerationJobListReport } from '../../client/generation-jobs.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { listGenerationJobRecords } from '../database/access/generation-jobs.js';
import { withProject } from '../project-operation.js';
import { toGenerationJob } from './projection.js';

/** The recorded jobs, in the order they were recorded; `unfinished` keeps only jobs nothing was imported from and that are not closed. */
export async function listGenerationJobs(input: RenkuConfigPathOptions & {
  projectName?: string;
  unfinished?: boolean;
}): Promise<GenerationJobListReport> {
  return withProject(input, ({ session }) => ({
    jobs: listGenerationJobRecords(session, input.unfinished ? { status: 'submitted' } : {}).map(toGenerationJob),
  }));
}
