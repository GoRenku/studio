import crypto from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import type { ProjectRelativePath } from '../../client/index.js';
import { normalizeProjectRelativePath } from '../files/project-relative-paths.js';
import {
  externalProjectFileSourceInvalid,
  projectFileContentInTransaction,
  projectFileExists,
  projectFileNotAFile,
  projectFileNotFound,
  projectFilePathInvalid,
} from './project-file-errors.js';
import type { ProjectFileDelivery, ProjectFileEntry, ProjectFileStat, ProjectFileStore } from './project-file-store.js';

/**
 * Project files in a folder on this computer. No Project path may pass through
 * a symbolic link: every operation refuses one, and so does a listing that meets one
 * unless it is asked to skip links.
 */
export class LocalProjectFileStore implements ProjectFileStore {
  readonly #projectFolder: string;
  readonly #inTransaction: () => boolean;

  constructor(input: { projectFolder: string; inTransaction: () => boolean }) {
    this.#projectFolder = input.projectFolder;
    this.#inTransaction = input.inTransaction;
  }

  exists(projectPath: ProjectRelativePath): boolean {
    return this.stat(projectPath) !== null;
  }

  stat(projectPath: ProjectRelativePath): ProjectFileStat | null {
    const absolutePath = this.#resolve(projectPath);
    const stats = statIfPresent(absolutePath);
    return stats ? toProjectFileStat(projectPath, stats) : null;
  }

  list(folder: ProjectRelativePath, options: { recursive: boolean; symbolicLinks?: 'refuse' | 'skip' }): ProjectFileEntry[] {
    const absoluteFolder = this.#resolve(folder);
    const stats = statIfPresent(absoluteFolder);
    if (!stats) { throw projectFileNotFound(folder); }
    if (!stats.isDirectory()) { throw projectFilePathInvalid(folder, 'Only a folder can be listed.'); }
    const entries: ProjectFileEntry[] = [];
    collectEntries(absoluteFolder, folder, { recursive: options.recursive, skipSymbolicLinks: options.symbolicLinks === 'skip' }, entries);
    return entries.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  }

  makeFolder(projectPath: ProjectRelativePath): void {
    fs.mkdirSync(this.#resolve(projectPath), { recursive: true });
  }

  move(from: ProjectRelativePath, to: ProjectRelativePath): void {
    const source = this.#resolveExisting(from);
    const destination = this.#resolveFree(to);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.renameSync(source, destination);
  }

  copy(from: ProjectRelativePath, to: ProjectRelativePath): void {
    const source = this.#resolveExisting(from);
    const destination = this.#resolveFree(to);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    if (fs.statSync(source).isDirectory()) {
      fs.cpSync(source, destination, { recursive: true, errorOnExist: true, force: false });
    } else {
      fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
    }
  }

  remove(projectPath: ProjectRelativePath, options: { recursive: boolean }): void {
    const absolutePath = this.#resolve(projectPath);
    const stats = statIfPresent(absolutePath);
    if (!stats) { return; }
    if (stats.isDirectory() && !options.recursive) {
      fs.rmdirSync(absolutePath);
      return;
    }
    fs.rmSync(absolutePath, { recursive: options.recursive, force: true });
  }

  fingerprint(projectPath: ProjectRelativePath): string {
    const absolutePath = this.#resolveFile(projectPath);
    const hash = crypto.createHash('sha256');
    const descriptor = fs.openSync(absolutePath, 'r');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    try {
      let bytesRead = 0;
      do {
        bytesRead = fs.readSync(descriptor, buffer, 0, buffer.length, null);
        if (bytesRead > 0) { hash.update(buffer.subarray(0, bytesRead)); }
      } while (bytesRead > 0);
    } finally {
      fs.closeSync(descriptor);
    }
    return hash.digest('hex');
  }

  deliver(projectPath: ProjectRelativePath): ProjectFileDelivery {
    return { kind: 'localFile', absolutePath: this.#resolveFile(projectPath) };
  }

  async readBytes(projectPath: ProjectRelativePath): Promise<Uint8Array> {
    this.#refuseInTransaction(projectPath);
    return await fsPromises.readFile(this.#resolveFile(projectPath));
  }

  async readText(projectPath: ProjectRelativePath): Promise<string> {
    this.#refuseInTransaction(projectPath);
    return await fsPromises.readFile(this.#resolveFile(projectPath), 'utf8');
  }

  async writeBytes(projectPath: ProjectRelativePath, bytes: Uint8Array): Promise<ProjectFileStat> {
    this.#refuseInTransaction(projectPath);
    const destination = this.#resolve(projectPath);
    const existing = statIfPresent(destination);
    if (existing?.isDirectory()) { throw projectFileNotAFile(projectPath); }
    await fsPromises.mkdir(path.dirname(destination), { recursive: true });
    const staging = stagingPathFor(destination);
    try {
      await fsPromises.writeFile(staging, bytes, { flag: 'wx' });
      // A replaced file keeps its permissions, so a private file stays private.
      if (existing) { await fsPromises.chmod(staging, existing.mode & 0o777); }
      await fsPromises.rename(staging, destination);
    } finally {
      await fsPromises.rm(staging, { force: true });
    }
    return toProjectFileStat(projectPath, await fsPromises.stat(destination));
  }

  async writeText(projectPath: ProjectRelativePath, text: string): Promise<ProjectFileStat> {
    return await this.writeBytes(projectPath, Buffer.from(text, 'utf8'));
  }

  async importExternal(sourcePath: string, to: ProjectRelativePath): Promise<ProjectFileStat> {
    this.#refuseInTransaction(to);
    if (!path.isAbsolute(sourcePath)) {
      throw externalProjectFileSourceInvalid(sourcePath, 'A file from outside the Project needs an absolute path.');
    }
    const before = readExternalSourceStats(sourcePath);
    const destination = this.#resolveFree(to);
    await fsPromises.mkdir(path.dirname(destination), { recursive: true });
    const staging = stagingPathFor(destination);
    try {
      await fsPromises.copyFile(sourcePath, staging, fs.constants.COPYFILE_EXCL);
      const after = readExternalSourceStats(sourcePath);
      if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
        throw externalProjectFileSourceInvalid(sourcePath, 'The file changed while it was being copied into the Project.');
      }
      await fsPromises.rename(staging, destination);
    } finally {
      await fsPromises.rm(staging, { force: true });
    }
    return toProjectFileStat(to, await fsPromises.stat(destination));
  }

  /** The absolute path of a valid Project path whose segments are not symbolic links. */
  #resolve(projectPath: ProjectRelativePath): string {
    let normalized: string;
    try {
      normalized = normalizeProjectRelativePath(projectPath);
    } catch {
      throw projectFilePathInvalid(projectPath, 'A Project path must be relative to the Project, without parent traversal.');
    }
    if (normalized !== projectPath) {
      throw projectFilePathInvalid(projectPath, 'A Project path must be normalized, with forward slashes.');
    }
    let current = this.#projectFolder;
    for (const segment of normalized.split('/')) {
      current = path.join(current, segment);
      const stats = lstatIfPresent(current);
      if (!stats) { break; }
      if (stats.isSymbolicLink()) {
        throw projectFilePathInvalid(projectPath, 'Project paths cannot pass through symbolic links.');
      }
    }
    return path.join(this.#projectFolder, normalized);
  }

  #resolveExisting(projectPath: ProjectRelativePath): string {
    const absolutePath = this.#resolve(projectPath);
    if (!fs.existsSync(absolutePath)) { throw projectFileNotFound(projectPath); }
    return absolutePath;
  }

  #resolveFile(projectPath: ProjectRelativePath): string {
    const absolutePath = this.#resolveExisting(projectPath);
    if (!fs.statSync(absolutePath).isFile()) { throw projectFileNotAFile(projectPath); }
    return absolutePath;
  }

  #resolveFree(projectPath: ProjectRelativePath): string {
    const absolutePath = this.#resolve(projectPath);
    if (fs.existsSync(absolutePath)) { throw projectFileExists(projectPath); }
    return absolutePath;
  }

  #refuseInTransaction(projectPath: ProjectRelativePath): void {
    if (this.#inTransaction()) { throw projectFileContentInTransaction(projectPath); }
  }
}

function toProjectFileStat(projectPath: ProjectRelativePath, stats: fs.Stats): ProjectFileStat {
  if (stats.isDirectory()) { return { kind: 'folder', size: 0, modifiedMs: stats.mtimeMs }; }
  if (stats.isFile()) { return { kind: 'file', size: stats.size, modifiedMs: stats.mtimeMs }; }
  throw projectFilePathInvalid(projectPath, 'A Project path must name a regular file or a folder.');
}

function collectEntries(
  absoluteFolder: string,
  folder: ProjectRelativePath,
  options: { recursive: boolean; skipSymbolicLinks: boolean },
  entries: ProjectFileEntry[]
): void {
  for (const dirent of fs.readdirSync(absoluteFolder, { withFileTypes: true })) {
    const entryPath = `${folder}/${dirent.name}` as ProjectRelativePath;
    if (dirent.isSymbolicLink()) {
      if (options.skipSymbolicLinks) { continue; }
      throw projectFilePathInvalid(entryPath, 'Project folders cannot contain symbolic links.');
    }
    if (!dirent.isFile() && !dirent.isDirectory()) { continue; }
    const absolutePath = path.join(absoluteFolder, dirent.name);
    entries.push({ path: entryPath, ...toProjectFileStat(entryPath, fs.statSync(absolutePath)) });
    if (options.recursive && dirent.isDirectory()) { collectEntries(absolutePath, entryPath, options, entries); }
  }
}

/** Stats of the path, or undefined when nothing is there, including when a parent is a file (ENOTDIR). */
function statIfPresent(absolutePath: string): fs.Stats | undefined {
  try {
    return fs.statSync(absolutePath, { throwIfNoEntry: false });
  } catch (error) {
    if (isNotADirectoryError(error)) { return undefined; }
    throw error;
  }
}

function lstatIfPresent(absolutePath: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(absolutePath, { throwIfNoEntry: false });
  } catch (error) {
    if (isNotADirectoryError(error)) { return undefined; }
    throw error;
  }
}

function isNotADirectoryError(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === 'ENOTDIR';
}

function readExternalSourceStats(sourcePath: string): fs.Stats {
  const stats = fs.statSync(sourcePath, { throwIfNoEntry: false });
  if (!stats) { throw externalProjectFileSourceInvalid(sourcePath, 'No file at this path.'); }
  if (!stats.isFile()) { throw externalProjectFileSourceInvalid(sourcePath, 'Only a regular file can be brought into the Project.'); }
  return stats;
}

function stagingPathFor(destination: string): string {
  return path.join(path.dirname(destination), `.${path.basename(destination)}.${crypto.randomUUID()}.partial`);
}
