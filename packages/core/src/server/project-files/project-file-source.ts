import path from 'node:path';
import type { ProjectRelativePath } from '../../client/index.js';
import { projectFileNotAFile, projectFileNotFound } from './project-file-errors.js';
import type { ProjectFileStore } from './project-file-store.js';

/**
 * A file a command brings into its Project, as the argument that names it
 * says: `sourcePath`, a path outside the Project on this computer, or
 * `sourceProjectPath`, a file in the Project already, such as one uploaded
 * to Renku Cloud, where nothing is outside the Project.
 */
export type ProjectFileSource =
  | { sourcePath: string; sourceProjectPath?: never }
  | { sourceProjectPath: ProjectRelativePath; sourcePath?: never };

/** How answers and errors name a source: its absolute path on this computer, or its Project path. */
export function projectFileSourceName(source: ProjectFileSource): string {
  return source.sourceProjectPath ?? path.resolve(source.sourcePath);
}

/**
 * Copies the source to `to`: a file from outside the Project through the
 * store's `importExternal`, a Project file as a copy, which is a metadata
 * operation in every edition.
 */
export async function copyProjectFileSource(files: ProjectFileStore, source: ProjectFileSource, to: ProjectRelativePath): Promise<void> {
  if (source.sourceProjectPath === undefined) {
    await files.importExternal(path.resolve(source.sourcePath), to);
    return;
  }
  const stat = files.stat(source.sourceProjectPath);
  if (!stat) {
    throw projectFileNotFound(source.sourceProjectPath);
  }
  if (stat.kind !== 'file') {
    throw projectFileNotAFile(source.sourceProjectPath);
  }
  files.copy(source.sourceProjectPath, to);
}
