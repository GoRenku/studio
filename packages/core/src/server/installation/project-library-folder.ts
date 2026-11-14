import fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import { RenkuConfigError } from '../config/errors.js';

/**
 * The Project Library folder on this computer, which `renku init` and
 * first-run setup prepare before Renku records it as the storage root.
 */

/** Creates the folder, unless something other than a folder is already there. */
export async function prepareProjectLibraryFolder(storageRoot: string): Promise<void> {
  try {
    const stats = await fs.stat(storageRoot);
    if (!stats.isDirectory()) {
      throw new RenkuConfigError(
        'CONFIG008',
        `Cannot create Renku storageRoot: ${storageRoot} already exists and is not a directory.`
      );
    }
    return;
  } catch (error) {
    if (error instanceof RenkuConfigError) {
      throw error;
    }
    if (isNodeError(error) && error.code === 'ENOENT') {
      await fs.mkdir(storageRoot, { recursive: true });
      return;
    }
    throw error;
  }
}

/** Creates the recommended folder and checks that this user can read and write it. */
export async function prepareRecommendedProjectLibraryFolder(storageRoot: string): Promise<void> {
  try {
    await fs.mkdir(storageRoot, { recursive: true });
    const stats = await fs.stat(storageRoot);
    if (!stats.isDirectory()) {
      throw new RenkuConfigError(
        'CONFIG008',
        `Cannot create Renku storageRoot: ${storageRoot} already exists and is not a directory.`
      );
    }
    await fs.access(storageRoot, fsConstants.R_OK | fsConstants.W_OK);
  } catch (error) {
    if (error instanceof RenkuConfigError) {
      throw error;
    }
    throw new RenkuConfigError(
      'CONFIG015',
      `Renku could not prepare the recommended Project Library at ${storageRoot}.`,
      {
        issues: [
          createDiagnosticError(
            'CONFIG015',
            'The recommended Project Library must be a readable and writable directory.',
            { path: [storageRoot], context: 'First-run setup' }
          ),
        ],
        suggestion:
          'Check the parent directory permissions, then try first-run setup again.',
      }
    );
  }
}

function isNodeError(error: unknown): error is Error & { code?: string } {
  return error instanceof Error && 'code' in error;
}
