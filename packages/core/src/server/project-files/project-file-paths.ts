import type { ProjectRelativePath } from '../../client/index.js';
import { normalizeProjectRelativePath } from '../files/project-relative-paths.js';
import { projectFilePathInvalid } from './project-file-errors.js';

/**
 * The path itself when it is a normalized Project path: relative, with
 * forward slashes and no parent traversal. Every ProjectFileStore refuses any
 * other path with CORE_PROJECT_FILE_PATH_INVALID, so each file has one name.
 */
export function validateProjectFilePath(projectPath: ProjectRelativePath): ProjectRelativePath {
  let normalized: string;
  try {
    normalized = normalizeProjectRelativePath(projectPath);
  } catch {
    throw projectFilePathInvalid(projectPath, 'A Project path must be relative to the Project, without parent traversal.');
  }
  if (normalized !== projectPath) {
    throw projectFilePathInvalid(projectPath, 'A Project path must be normalized, with forward slashes.');
  }
  return projectPath;
}
