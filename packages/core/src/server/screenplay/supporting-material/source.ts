import path from 'node:path';
import type { ProjectRelativePath } from '../../../client/index.js';
import { importProjectTemporaryFile, writeProjectTemporaryFile } from '../../project-asset-files/index.js';
import { ProjectDataError } from '../../project-data-error.js';
import { projectFileSourceName, type ProjectFileSource } from '../../project-files/project-file-source.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';

export interface ScreenplaySupportingMaterialSource {
  filename: string;
  /** The material's bytes, copied into the Project's tmp/imports. */
  stagedSourcePath: ProjectRelativePath;
  sha256: string;
}

/**
 * Copies supporting material, from outside the Project or from a Project
 * file such as an upload, into tmp/imports. The caller removes the copy.
 */
export async function importScreenplaySupportingMaterialSource(
  files: ProjectFileStore,
  source: ProjectFileSource,
): Promise<ScreenplaySupportingMaterialSource> {
  const sourceName = projectFileSourceName(source);
  let stagedSourcePath: ProjectRelativePath;
  try {
    const staged = await importProjectTemporaryFile({
      files,
      destination: { kind: 'import' },
      source,
    });
    stagedSourcePath = staged.projectRelativePath;
  } catch (error) {
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw supportingMaterialInvalidSource(`Supporting material could not be read: ${sourceName}.`);
  }

  return {
    filename: path.basename(sourceName),
    stagedSourcePath,
    sha256: files.fingerprint(stagedSourcePath),
  };
}

/** Writes uploaded supporting material into tmp/imports. The caller removes the copy. */
export async function writeScreenplaySupportingMaterialSource(
  files: ProjectFileStore,
  fileName: string,
  contents: Uint8Array,
): Promise<ScreenplaySupportingMaterialSource> {
  const staged = await writeProjectTemporaryFile({
    files,
    destination: { kind: 'import' },
    fileNameHint: fileName,
    contents,
  });
  return {
    filename: fileName,
    stagedSourcePath: staged.projectRelativePath,
    sha256: files.fingerprint(staged.projectRelativePath),
  };
}

export function supportingMaterialInvalidSource(message: string): ProjectDataError {
  return new ProjectDataError(
    'SCREENPLAY_SUPPORTING_MATERIAL_INVALID_SOURCE',
    message,
    { suggestion: 'Choose a readable regular file.' },
  );
}
