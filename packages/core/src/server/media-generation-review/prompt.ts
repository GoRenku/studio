import type { MediaGenerationPreviewResource } from '../../client/media-generation-review.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { withProject } from '../project-operation.js';
import { normalizeReviewDocumentPath } from './review-path.js';
import { parseMediaGenerationReviewDocument } from './document.js';
import { ProjectDataError } from '../project-data-error.js';
import { readMediaGenerationPreview } from './preview.js';
import type { ProviderCatalog } from '../provider-catalog/contracts.js';

export async function updateMediaGenerationPreviewPrompt(
  input: RenkuConfigPathOptions & {
    projectName?: string;
    documentPath: string;
    prompt: string;
    providerCatalog: ProviderCatalog;
  },
): Promise<MediaGenerationPreviewResource> {
  await withProject(input, async ({ files }) => {
    const documentPath = normalizeReviewDocumentPath(input.documentPath);
    if (files.stat(documentPath)?.kind !== 'file') {
      throw reviewUpdateFailure(documentPath);
    }
    let document;
    try {
      document = parseMediaGenerationReviewDocument(
        JSON.parse(await files.readText(documentPath)),
      );
    } catch (error) {
      if (error instanceof ProjectDataError) {
        throw error;
      }
      throw reviewUpdateFailure(documentPath);
    }
    if (document.prompt === null) {
      throw new ProjectDataError(
        'CORE_MEDIA_GENERATION_REVIEW_INVALID',
        'This media generation review has no editable prompt.',
      );
    }
    await files.writeText(documentPath, `${JSON.stringify({ ...document, prompt: input.prompt }, null, 2)}\n`);
  });
  return readMediaGenerationPreview(input);
}

function reviewUpdateFailure(documentPath: string): ProjectDataError {
  return new ProjectDataError(
    'CORE_MEDIA_GENERATION_REVIEW_INVALID',
    `Media generation review document could not be updated: ${documentPath}.`,
  );
}
