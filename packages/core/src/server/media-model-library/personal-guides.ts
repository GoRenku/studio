import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import type { MediaModelIdentity, PersonalModelGuide, PersonalModelGuideWriteReport } from './contracts.js';
import { decodePersonalModelGuide, libraryError, MEDIA_MODEL_LIBRARY_MAX_BYTES, parseMediaModelRoute } from './document.js';
import { personalGuideDocument, withLibraryIo } from './personal-library.js';

/**
 * A route's personal guide: the person's own Markdown notes about prompting
 * one provider route. Renku keeps the text as written and never reads it.
 */
export async function readPersonalModelGuide(
  input: RenkuConfigPathOptions & MediaModelIdentity
): Promise<PersonalModelGuide> {
  const identity = guideIdentity(input);
  return withLibraryIo(async () => {
    const account = currentCoreHost().account(input);
    const guide = personalGuideDocument(identity);
    return { ...identity, guidePath: account.documentLocation(guide), markdown: await account.readDocument(guide) };
  });
}

/** Replaces a route's personal guide with `markdown`, the bytes of a UTF-8 Markdown file. */
export async function writePersonalModelGuide(
  input: RenkuConfigPathOptions & MediaModelIdentity & { markdown: Uint8Array }
): Promise<PersonalModelGuideWriteReport> {
  const identity = guideIdentity(input);
  if (input.markdown.byteLength > MEDIA_MODEL_LIBRARY_MAX_BYTES) {
    throw libraryError('CORE_MEDIA_MODEL_GUIDE_INVALID', 'A personal model guide must be no larger than 1 MiB.');
  }
  const markdown = decodePersonalModelGuide(input.markdown);
  return withLibraryIo(async () => {
    const account = currentCoreHost().account(input);
    const guide = personalGuideDocument(identity);
    await account.writeDocument(guide, markdown);
    return { ...identity, guidePath: account.documentLocation(guide), bytes: input.markdown.byteLength };
  });
}

function guideIdentity(input: MediaModelIdentity): MediaModelIdentity {
  const route = parseMediaModelRoute({ provider: input.provider, apiId: input.apiId, name: input.apiId });
  return { provider: route.provider, apiId: route.apiId };
}
