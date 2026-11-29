import type { MediaGenerationProvenance } from '../../client/media-generation-review.js';

/** A file attached with Renku's generation record was generated; any other file comes from outside Renku. */
export function attachmentOrigin(generationProvenance: MediaGenerationProvenance | null | undefined): 'generated' | 'external' {
  return generationProvenance ? 'generated' : 'external';
}
