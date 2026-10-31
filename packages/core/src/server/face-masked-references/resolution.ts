import fs from 'node:fs';
import type { ProjectRelativePath } from '../../client/index.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { readAssetFileRecordByPath } from '../database/access/asset-files.js';
import { isAssetFileAvailableInSession } from '../asset-files/projection.js';
import { resolveProjectRelativePath } from '../files/project-relative-paths.js';
import { assertProjectFilePathWithoutSymlinks } from '../project-asset-files/path-guards.js';
import { mimeTypeForProjectPath } from '../project-asset-files/file-operations.js';
import { faceMaskedSourcePath } from '../project-asset-files/index.js';

export type FaceMaskedReferenceResolution =
  | {
    status: 'available';
    absolutePath: string;
    mimeType: string;
    mediaKind: 'image';
    faceMaskedSource: ProjectRelativePath;
  }
  | { status: 'unavailable' };

/**
 * Resolves a `.face-masked` copy of a registered image AssetFile. Returns null
 * when the path is not a masked copy of a registered file, so callers keep
 * their ordinary untracked-file handling.
 */
export function resolveFaceMaskedReferenceFile(input: {
  session: DatabaseSession;
  projectFolder: string;
  projectRelativePath: ProjectRelativePath;
}): FaceMaskedReferenceResolution | null {
  const sourcePath = faceMaskedSourcePath(input.projectRelativePath);
  if (sourcePath === null) {
    return null;
  }
  const source = readAssetFileRecordByPath(input.session, sourcePath);
  if (!source) {
    return null;
  }
  if (source.mediaKind !== 'image' || !isAssetFileAvailableInSession(input.session, source)) {
    return { status: 'unavailable' };
  }
  if (!isRegularProjectFile(input.projectFolder, input.projectRelativePath)) {
    return { status: 'unavailable' };
  }
  return {
    status: 'available',
    absolutePath: resolveProjectRelativePath(input.projectFolder, input.projectRelativePath),
    mimeType: mimeTypeForProjectPath(input.projectRelativePath, 'image'),
    mediaKind: 'image',
    faceMaskedSource: sourcePath,
  };
}

function isRegularProjectFile(projectFolder: string, projectRelativePath: ProjectRelativePath): boolean {
  try {
    assertProjectFilePathWithoutSymlinks(projectFolder, projectRelativePath);
    return fs.lstatSync(resolveProjectRelativePath(projectFolder, projectRelativePath)).isFile();
  } catch (error) {
    if (error instanceof Error && 'code' in error
      && ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(String(error.code))) {
      return false;
    }
    throw error;
  }
}
