import type { JsonValue } from '../../client/json.js';
import type { MediaGenerationReviewDocument } from '../../client/media-generation-review.js';
import { ProjectDataError } from '../project-data-error.js';
import { mediaGenerationReferenceProjectPaths, replaceLocalMediaMarkers } from './local-media.js';
import type { ProviderInputLinkIssuer } from './provider-input-links.js';

/**
 * The review's request with each `$file` marker replaced by a link the
 * provider fetches the file from. The review document itself, and so its
 * provenance, keeps the markers. Without an issuer, as on a person's own
 * computer, a request that names local files cannot be sent this way.
 */
export async function resolveReviewMediaReferences(input: {
  document: MediaGenerationReviewDocument;
  projectFolder: string;
  issuer: ProviderInputLinkIssuer | null;
}): Promise<JsonValue> {
  const paths = [...new Set(mediaGenerationReferenceProjectPaths(input.document.request))];
  if (paths.length === 0) {
    return input.document.request;
  }
  if (!input.issuer) {
    throw new ProjectDataError(
      'CORE_PROVIDER_INPUT_LINKS_UNAVAILABLE',
      `The request names ${paths.length === 1 ? 'a local file' : `${paths.length} local files`}, and this Renku has no links a provider can fetch them from: ${paths.join(', ')}.`,
      { suggestion: 'On your own computer, generate with renku generation execute, which uploads the files to the provider itself.' },
    );
  }
  const links = await input.issuer.issueLinks({ projectFolder: input.projectFolder, paths });
  const urls = new Map(links.map((link) => [link.path, link.url]));
  return replaceLocalMediaMarkers(input.document.request, (projectRelativePath) => urls.get(projectRelativePath)!);
}
