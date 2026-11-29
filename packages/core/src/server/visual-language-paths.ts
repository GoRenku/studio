import path from 'node:path';
import {
  VISUAL_LANGUAGE_ROOT,
} from './files/asset-paths.js';
import {
  joinProjectRelativePath,
  normalizeProjectRelativePath,
} from './files/project-relative-paths.js';
import { ProjectDataError } from './project-data-error.js';
import type { ProjectFileStore } from './project-files/project-file-store.js';
import type { ProjectRelativePath } from '../client/index.js';

export const INSPIRATION_ROOT = joinProjectRelativePath(
  VISUAL_LANGUAGE_ROOT,
  'inspiration'
);
export function readablePathSegment(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'untitled';
}

export function allocateProjectRelativeFolderPath(input: {
  files: ProjectFileStore;
  parent: ProjectRelativePath;
  label: string;
  currentProjectRelativePath?: ProjectRelativePath;
}): ProjectRelativePath {
  const segment = readablePathSegment(input.label);
  const currentProjectRelativePath = input.currentProjectRelativePath
    ? normalizeProjectRelativePath(input.currentProjectRelativePath)
    : null;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = joinProjectRelativePath(
      input.parent,
      attempt === 0 ? segment : `${segment}-${attempt + 1}`
    );
    if (candidate === currentProjectRelativePath) {
      return candidate;
    }
    if (!input.files.exists(candidate)) {
      return candidate;
    }
  }
  throw new ProjectDataError(
    'PROJECT_DATA238',
    `Could not allocate a project-relative folder for ${input.label}.`
  );
}

export function allocateProjectRelativeFilePath(input: {
  files: ProjectFileStore;
  parent: ProjectRelativePath;
  fileName: string;
}): ProjectRelativePath {
  const normalizedFileName = normalizeFolderFileName(input.fileName);
  const parsed = path.parse(normalizedFileName);
  const name = parsed.name || 'untitled';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = joinProjectRelativePath(
      input.parent,
      attempt === 0 ? normalizedFileName : `${name}-${attempt + 1}${parsed.ext}`
    );
    if (!input.files.exists(candidate)) {
      return candidate;
    }
  }
  throw new ProjectDataError(
    'PROJECT_DATA247',
    `Could not allocate a project-relative file for ${input.fileName}.`
  );
}

export function assertProjectRelativeChildPath(input: {
  parent: ProjectRelativePath;
  child: ProjectRelativePath;
}): void {
  const parent = input.parent.endsWith('/') ? input.parent : `${input.parent}/`;
  if (!input.child.startsWith(parent)) {
    throw new ProjectDataError(
      'PROJECT_DATA239',
      `Path is outside the expected Visual Language folder: ${input.child}.`
    );
  }
}

export function normalizeFolderFileName(fileName: string): string {
  const normalized = normalizeProjectRelativePath(fileName);
  if (normalized.includes('/')) {
    throw new ProjectDataError(
      'PROJECT_DATA240',
      `Folder file name must not include path separators: ${fileName}.`
    );
  }
  return normalized;
}
