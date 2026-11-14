import fs from 'node:fs/promises';
import path from 'node:path';
import { RENKU_PROJECT_DATABASE, RENKU_PROJECT_DIR } from '../files/project-paths.js';
import type { FileHashCache, ScannedFile } from './file-hashes.js';
import type { SavedFileEntry } from './saved-file-list.js';

export const TEMPORARY_FOLDER = 'tmp';
const DATABASE_PREFIX = `${RENKU_PROJECT_DIR}/${RENKU_PROJECT_DATABASE}`;
const IGNORED_NAMES = new Set(['.DS_Store']);

/** Project files: everything except tmp/ and the live database, which is copied separately. */
export async function scanProjectFiles(projectFolder: string): Promise<ScannedFile[]> {
  const files = await walk(projectFolder, '');
  return files.filter((file) => isProjectFilePath(file.path));
}

/** Whether a project-relative path is a project file: not under tmp/ and not the live database. */
export function isProjectFilePath(relativePath: string): boolean {
  return !relativePath.startsWith(`${TEMPORARY_FOLDER}/`) && !relativePath.startsWith(DATABASE_PREFIX);
}

/** Temporary files: everything under tmp/, with paths relative to tmp/. */
export async function scanTemporaryFiles(projectFolder: string): Promise<ScannedFile[]> {
  return await walk(path.join(projectFolder, TEMPORARY_FOLDER), '');
}

/** Every project file in a folder with its SHA-256, sorted by path: the file list of a save of the whole folder. */
export async function listProjectFileEntries(projectFolder: string, hashCache: FileHashCache): Promise<SavedFileEntry[]> {
  const files = await scanProjectFiles(projectFolder);
  const entries: SavedFileEntry[] = [];
  for (const file of files.sort((left, right) => left.path.localeCompare(right.path))) {
    entries.push({ path: file.path, hash: await hashCache.hashOf(projectFolder, file), size: file.size, modifiedMs: Math.trunc(file.modifiedMs) });
  }
  return entries;
}

async function walk(root: string, relative: string): Promise<ScannedFile[]> {
  let entries;
  try {
    entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const files: ScannedFile[] = [];
  for (const entry of entries) {
    const childPath = relative ? `${relative}/${entry.name}` : entry.name;
    if (IGNORED_NAMES.has(entry.name)) {
      continue;
    }
    if (entry.isDirectory()) {
      files.push(...(await walk(root, childPath)));
    } else if (entry.isFile()) {
      const stats = await fs.stat(path.join(root, childPath));
      files.push({ path: childPath, size: stats.size, modifiedMs: stats.mtimeMs });
    }
  }
  return files;
}
