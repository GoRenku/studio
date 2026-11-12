import fs from 'node:fs/promises';
import path from 'node:path';
import type { RenkuConfigPathOptions } from '../config/index.js';
import type { MediaModelIdentity, PersonalModelGuide, PersonalModelGuideWriteReport } from './contracts.js';
import { libraryError, MEDIA_MODEL_LIBRARY_MAX_BYTES, parseMediaModelRoute } from './document.js';
import { assertSafePath, atomicWrite, personalGuidePath, readLibraryFile, withLibraryIo } from './file-store.js';

/**
 * A route's personal guide: the person's own Markdown notes about prompting
 * one provider route. Renku keeps the text as written and never reads it.
 */
export async function readPersonalModelGuide(
  input: RenkuConfigPathOptions & MediaModelIdentity
): Promise<PersonalModelGuide> {
  const identity = guideIdentity(input);
  return withLibraryIo(async () => {
    const guidePath = personalGuidePath(input, identity);
    const bytes = await readLibraryFile(guidePath);
    return { ...identity, guidePath, markdown: bytes === null ? null : decodeGuide(bytes) };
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
  decodeGuide(input.markdown);
  return withLibraryIo(async () => {
    const guidePath = personalGuidePath(input, identity);
    await assertSafePath(guidePath);
    await fs.mkdir(path.dirname(guidePath), { recursive: true, mode: 0o700 });
    await assertSafePath(guidePath);
    await atomicWrite(guidePath, input.markdown);
    return { ...identity, guidePath, bytes: input.markdown.byteLength };
  });
}

function guideIdentity(input: MediaModelIdentity): MediaModelIdentity {
  const route = parseMediaModelRoute({ provider: input.provider, apiId: input.apiId, name: input.apiId });
  return { provider: route.provider, apiId: route.apiId };
}

function decodeGuide(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw libraryError('CORE_MEDIA_MODEL_GUIDE_INVALID', 'A personal model guide must be UTF-8 text.',
      'Save the guide as a UTF-8 Markdown file and write it again.');
  }
}
