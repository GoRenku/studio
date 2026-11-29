import { closeGenerationJob, recordGenerationJobs } from '../generation-jobs/commands.js';
import { listGenerationJobs } from '../generation-jobs/queries.js';

/** Provider jobs started outside Renku from approved reviews: recorded, listed and closed. */
export function createGenerationJobServiceWiring() {
  return {
    recordGenerationJobs,
    listGenerationJobs,
    closeGenerationJob,
  };
}
