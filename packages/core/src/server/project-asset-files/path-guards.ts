import type { ProjectRelativePath } from '../../client/index.js';
import { ProjectDataError } from '../project-data-error.js';

export function assertDurableProjectDirectory(directory: ProjectRelativePath): void {
  if (directory === 'tmp' || directory.startsWith('tmp/')) {
    throw new ProjectDataError(
      'PROJECT_ASSET_FILE_DESTINATION_FORBIDDEN',
      `Retained files must not resolve into Project tmp: ${directory}.`,
      { suggestion: 'Use a retained destination outside Project tmp, then retry.' }
    );
  }
}

export function assertDurableProjectAssetFilePath(
  projectRelativePath: ProjectRelativePath
): void {
  if (
    projectRelativePath === 'generated' ||
    projectRelativePath.startsWith('generated/')
  ) {
    throw new ProjectDataError(
      'PROJECT_ASSET_FILE_DESTINATION_FORBIDDEN',
      `Durable asset files must not be stored under generated/: ${projectRelativePath}.`
    );
  }

}
