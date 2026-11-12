import { readRenkuEdition } from '../edition.js';
import { StudioCoordinationError } from './errors.js';
import type { StudioRuntimeDescriptor } from './runtime-descriptor.js';

/**
 * Where the person opens Studio. In Renku Cloud it is the front door's
 * address, RENKU_PUBLIC_ORIGIN, which the sandbox sets for every process it
 * starts. Locally it is the running server's own address, or null when no
 * local server runs.
 */
export function readStudioUrl(runtime: StudioRuntimeDescriptor | null): string | null {
  if (readRenkuEdition() === 'local') {
    return runtime?.serverUrl ?? null;
  }
  return readRenkuPublicOrigin();
}

/**
 * Renku Cloud's public origin, RENKU_PUBLIC_ORIGIN: the front door's address,
 * where the person opens Studio and its pages. The sandbox sets it for every
 * process it starts.
 */
export function readRenkuPublicOrigin(): string {
  const publicOrigin = process.env.RENKU_PUBLIC_ORIGIN;
  if (!publicOrigin) {
    throw new StudioCoordinationError(
      'STUDIO_COORDINATION045',
      'Renku Cloud started this process without RENKU_PUBLIC_ORIGIN, so the Studio address is unknown.',
      { suggestion: 'The sandbox sets RENKU_PUBLIC_ORIGIN for every process it starts; restart the sandbox.' }
    );
  }
  return publicOrigin;
}
