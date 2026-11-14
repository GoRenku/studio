import crypto from 'node:crypto';
import { StructuredError } from '@gorenku/studio-diagnostics';
import {
  personalModelGuideDocumentName,
  type PersonalModelGuideDocumentName,
} from '../account-state/account-state-store.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import type { MediaModelIdentity, MediaModelRoute, PersonalMediaModelMutation } from './contracts.js';
import { libraryError, parseLibraryDocument, routeIdentity } from './document.js';

const LIBRARY_DOCUMENT = 'personalMediaModelLibrary';

/** The account document of a route's personal guide, named by the route's identity. */
export function personalGuideDocument(identity: MediaModelIdentity): PersonalModelGuideDocumentName {
  return personalModelGuideDocumentName(sha256(routeIdentity(identity)));
}

/** Where a route's personal guide lives, beside the library, for answers that show it. */
export function personalGuidePath(options: RenkuConfigPathOptions, identity: MediaModelIdentity): string {
  return currentCoreHost().account(options).documentLocation(personalGuideDocument(identity));
}

export function sha256(contents: string | Buffer): string {
  return crypto.createHash('sha256').update(contents).digest('hex');
}

export async function withLibraryIo<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof StructuredError) {
      throw error;
    }
    throw libraryError('CORE_MEDIA_MODEL_LIBRARY_IO_FAILED',
      'Could not access the personal media model library.',
      error instanceof Error ? error.message : undefined);
  }
}

export async function readPersonalLibrary(options: RenkuConfigPathOptions) {
  const account = currentCoreHost().account(options);
  const contents = await account.readDocument(LIBRARY_DOCUMENT);
  return { libraryPath: account.documentLocation(LIBRARY_DOCUMENT), revision: contents === null ? null : sha256(contents),
    entries: contents === null ? [] : parseLibraryDocument(contents).entries };
}

export async function mutatePersonalLibrary(
  input: PersonalMediaModelMutation,
  update: (entries: MediaModelRoute[]) => MediaModelRoute[]
) {
  if (input.expectedRevision !== null && !/^[a-f0-9]{64}$/.test(input.expectedRevision)) {
    throw libraryError('CORE_MEDIA_MODEL_LIBRARY_INVALID', 'Expected revision must be a SHA-256 digest or null for an absent library.');
  }
  const account = currentCoreHost().account(input);
  const contents = await account.updateDocument(LIBRARY_DOCUMENT, (current) => {
    const entries = current === null ? [] : parseLibraryDocument(current).entries;
    if ((current === null ? null : sha256(current)) !== input.expectedRevision) {
      throw libraryError('CORE_MEDIA_MODEL_LIBRARY_CONFLICT', 'The personal media model library changed. Read it again before retrying.');
    }
    const replacement = `${JSON.stringify({ formatVersion: 1, entries: update(entries) }, null, 2)}\n`;
    parseLibraryDocument(replacement);
    return replacement;
  });
  return { revision: sha256(contents), libraryPath: account.documentLocation(LIBRARY_DOCUMENT) };
}
