import type { ProjectMediaKind } from './types.js';
import { normalizeProjectRelativePath } from '../files/project-relative-paths.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import type { ProjectReferenceFileValidation } from './types.js';

export function validateProjectReferenceFileInput(input: {
  files: ProjectFileStore;
  projectRelativePath: string;
  mediaKind?: ProjectMediaKind;
}): ProjectReferenceFileValidation {
  const projectRelativePath = normalizeProjectRelativePath(
    input.projectRelativePath
  );
  const stats = input.files.stat(projectRelativePath);
  if (stats?.kind !== 'file') {
    throw new ProjectDataError(
      'PROJECT_ASSET_FILE_SOURCE_NOT_FOUND',
      `Project reference file was not found: ${projectRelativePath}.`
    );
  }
  return {
    projectRelativePath,
    sizeBytes: stats.size,
  };
}
