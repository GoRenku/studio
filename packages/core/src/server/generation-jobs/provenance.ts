import { isStructuredError } from '@gorenku/studio-diagnostics';
import type { JsonValue } from '../../client/json.js';
import type { MediaGenerationProvenance } from '../../client/media-generation-review.js';
import { validateMediaGenerationProvenance } from '../asset-files/generation-provenance.js';
import type { GenerationJobRecord } from '../database/access/generation-jobs.js';
import { readReviewDocumentFile } from '../media-generation-review/review-file.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import type { ProviderCatalog } from '../provider-catalog/contracts.js';

/**
 * The provenance of media a recorded job made: its approved review document,
 * checked to be unchanged since the job was recorded, with the provider's
 * receipt. It has the shape a local run writes, and the same safety checks.
 */
export async function buildGenerationJobProvenance(input: {
  files: ProjectFileStore;
  job: GenerationJobRecord;
  receipt: JsonValue;
  providerCatalog: ProviderCatalog;
}): Promise<MediaGenerationProvenance> {
  const review = await readReviewDocumentFile({
    files: input.files,
    documentPath: input.job.reviewPath,
    expectedRequestSha256: input.job.requestSha256,
    providerCatalog: input.providerCatalog,
  }).catch((error: unknown) => {
    if (isStructuredError(error) && error.code === 'CORE_MEDIA_GENERATION_REVIEW_CHANGED') {
      throw new ProjectDataError(
        'CORE_GENERATION_JOB_REQUEST_CHANGED',
        `The review ${input.job.reviewPath} changed after job ${input.job.id} was recorded, so it is not the request the provider ran.`,
        { suggestion: 'Restore the review the job was recorded with. A changed request needs its own approval and a new job.' },
      );
    }
    throw error;
  });
  return validateMediaGenerationProvenance({ ...review.document, receipt: input.receipt }, input.providerCatalog);
}
