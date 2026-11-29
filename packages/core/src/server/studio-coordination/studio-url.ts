import { currentCoreHost } from '../core-host/core-host.js';
import { StudioCoordinationError } from './errors.js';
import type { StudioRuntimeDescriptor } from './runtime-descriptor.js';

/**
 * Where the person opens Studio. In Renku Cloud it is the front door's
 * address, the public origin the cloud host names. Locally it is the running
 * server's own address, or null when no local server runs.
 */
export function readStudioUrl(runtime: StudioRuntimeDescriptor | null): string | null {
  const edition = currentCoreHost().edition;
  return edition.kind === 'cloud' ? edition.publicOrigin : (runtime?.serverUrl ?? null);
}

/**
 * Renku Cloud's public origin: the front door's address, where the person
 * opens Studio and its pages, as the cloud host names it. The local edition
 * has none.
 */
export function readRenkuPublicOrigin(): string {
  const edition = currentCoreHost().edition;
  if (edition.kind !== 'cloud') {
    throw new StudioCoordinationError(
      'STUDIO_COORDINATION045',
      'Renku on this computer has no Renku Cloud public origin, so there is no cloud Studio address.',
      { suggestion: 'Open the local Studio with renku studio start; cloud addresses exist only in Renku Cloud.' }
    );
  }
  return edition.publicOrigin;
}
