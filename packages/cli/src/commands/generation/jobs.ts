import { readRequiredJsonInput } from '../command-io.js';
import { requiredFlag } from '../structured-command.js';
import type { GenerationCommandInput } from './command.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';

/** Records the provider jobs started from approved reviews, from a `generationJobs` document. */
export async function recordGenerationJobs(input: GenerationCommandInput) {
  const file = typeof input.flags.file === 'string' ? input.flags.file : undefined;
  return input.runtime.projectDataService.recordGenerationJobs({
    projectName: input.runtime.projectName,
    homeDir: input.runtime.homeDir,
    providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
    document: await readRequiredJsonInput(file, 'generation job record'),
  });
}

export async function listGenerationJobs(input: GenerationCommandInput) {
  return input.runtime.projectDataService.listGenerationJobs({
    projectName: input.runtime.projectName,
    homeDir: input.runtime.homeDir,
    unfinished: input.flags.unfinished === true,
  });
}

export async function closeGenerationJob(input: GenerationCommandInput) {
  return input.runtime.projectDataService.closeGenerationJob({
    projectName: input.runtime.projectName,
    homeDir: input.runtime.homeDir,
    jobId: requiredFlag(input.flags.job, '--job'),
    reason: requiredFlag(input.flags.reason, '--reason'),
  });
}
