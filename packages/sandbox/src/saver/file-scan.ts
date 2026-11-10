import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { RENKU_PROJECT_DATABASE, RENKU_PROJECT_DIR } from '@gorenku/studio-core/server';

/** A regular file inside a project, with a project-relative forward-slash path. */
export interface ScannedFile {
  path: string;
  size: number;
  modifiedMs: number;
}

export const TEMPORARY_FOLDER = 'tmp';
const DATABASE_PREFIX = `${RENKU_PROJECT_DIR}/${RENKU_PROJECT_DATABASE}`;
const IGNORED_NAMES = new Set(['.DS_Store']);

/** Project files: everything except tmp/ and the live database, which is copied separately. */
export async function scanProjectFiles(projectFolder: string): Promise<ScannedFile[]> {
  const files = await walk(projectFolder, '');
  return files.filter((file) => !file.path.startsWith(`${TEMPORARY_FOLDER}/`) && !file.path.startsWith(DATABASE_PREFIX));
}

/** Temporary files: everything under tmp/, with paths relative to tmp/. */
export async function scanTemporaryFiles(projectFolder: string): Promise<ScannedFile[]> {
  return await walk(path.join(projectFolder, TEMPORARY_FOLDER), '');
}

export async function hashFile(absolutePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(absolutePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

/** Remembers hashes by path, size and modification time so unchanged files are not read again. */
export class FileHashCache {
  private readonly hashes = new Map<string, string>();

  async hashOf(folder: string, file: ScannedFile): Promise<string> {
    const key = signature(file);
    const known = this.hashes.get(key);
    if (known) {
      return known;
    }
    const hash = await hashFile(path.join(folder, file.path));
    this.hashes.set(key, hash);
    return hash;
  }

  remember(file: ScannedFile, hash: string): void {
    this.hashes.set(signature(file), hash);
  }
}

export function signature(file: ScannedFile): string {
  return `${file.path}\u0000${file.size}\u0000${Math.trunc(file.modifiedMs)}`;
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
