import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveProjectDatabasePath } from '@gorenku/studio-core/server';
import { packTarArchive } from '../archives/tar-archive.js';
import { backupProjectDatabase } from '../saver/database-copy.js';
import { hashFile, scanProjectFiles } from '../saver/file-scan.js';
import { uploadStoredFile } from '../saver/stored-file-upload.js';
import type { DownloadLinkDependencies } from './download-links.js';
import { resolveInsideProject, type ToolProject } from './project-context.js';
import { sandboxError } from './tool-results.js';

/** A `.tar` archive with a one-hour download link, and the files it holds by project-relative path. */
export interface ProjectArchive {
  archiveUrl: string;
  expiresAt: string;
  files: { path: string; size: number }[];
}

/** One project folder as a `.tar` archive. */
export interface ProjectFolderArchive extends ProjectArchive {
  folder: string;
}

/**
 * Packs a project folder's contents into a `.tar` named after the folder, the
 * same shape renku_upload unpacks, stores it by its hash and links it for
 * download. The listing names each file by its project-relative path. A
 * folder that holds the project database never packs the live file, which
 * may be mid-write: it gets a consistent copy made by SQLite's own backup.
 */
export async function createProjectFolderArchive(deps: DownloadLinkDependencies, project: ToolProject, projectId: string, folder: string): Promise<ProjectFolderArchive> {
  const absolute = resolveInsideProject(project, folder, 'SANDBOX_DOWNLOAD_NOT_FOUND');
  if (!(await fs.stat(absolute).then((stats) => stats.isDirectory(), () => false))) {
    throw sandboxError('SANDBOX_DOWNLOAD_NOT_FOUND', `${folder} is not a folder in project ${project.projectName}.`);
  }
  const relativeFolder = projectRelative(project, absolute);
  const files = await listFolderFiles(project, absolute);
  const workFolder = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-folder-archive-'));
  try {
    const archive = path.join(workFolder, `${path.basename(absolute)}.tar`);
    const database = await backUpDatabaseInFolder(project, absolute, path.join(workFolder, 'database'));
    if (!database) {
      await packTarArchive(archive, [{ root: absolute, members: ['.'] }]);
      return { folder: relativeFolder, ...(await storeArchive(deps, projectId, archive)), files };
    }
    const folderFiles = files.filter((file) => !file.path.startsWith(database.path));
    await packTarArchive(archive, [
      { root: database.root, members: [database.member] },
      ...(folderFiles.length > 0 ? [{ root: absolute, members: folderFiles.map((file) => path.posix.relative(relativeFolder, file.path)) }] : []),
    ]);
    const archived = [...folderFiles, { path: database.path, size: database.size }].sort((left, right) => left.path.localeCompare(right.path));
    return { folder: relativeFolder, ...(await storeArchive(deps, projectId, archive)), files: archived };
  } finally {
    await fs.rm(workFolder, { recursive: true, force: true });
  }
}

/**
 * When the folder holds the project database, writes SQLite's backup copy of
 * it under `copyRoot` at its path inside the folder. The live file and its
 * -wal and -shm companions all start with the database's project path.
 */
async function backUpDatabaseInFolder(project: ToolProject, absoluteFolder: string, copyRoot: string): Promise<{ root: string; member: string; path: string; size: number } | null> {
  const database = resolveProjectDatabasePath(project.projectFolder);
  const member = path.relative(absoluteFolder, database);
  if (member.startsWith('..') || path.isAbsolute(member)) {
    return null;
  }
  const copy = path.join(copyRoot, member);
  await fs.mkdir(path.dirname(copy), { recursive: true });
  await backupProjectDatabase(project.projectFolder, copy);
  return { root: copyRoot, member: member.split(path.sep).join('/'), path: projectRelative(project, database), size: (await fs.stat(copy)).size };
}

/**
 * The whole project as one `.tar` named after it, holding what a save
 * holds: every project file except the temporary folder (tmp/), and the
 * live database as a consistent copy made by SQLite's own backup.
 */
export async function createProjectArchive(deps: DownloadLinkDependencies, project: ToolProject, projectId: string): Promise<ProjectArchive> {
  const workFolder = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-project-archive-'));
  try {
    const databaseFolder = path.join(workFolder, 'database');
    const databasePath = projectRelative(project, resolveProjectDatabasePath(project.projectFolder));
    const databaseCopy = path.join(databaseFolder, databasePath);
    await fs.mkdir(path.dirname(databaseCopy), { recursive: true });
    await backupProjectDatabase(project.projectFolder, databaseCopy);
    const projectFiles = await scanProjectFiles(project.projectFolder);
    const archive = path.join(workFolder, `${project.projectName}.tar`);
    await packTarArchive(archive, [
      { root: databaseFolder, members: [databasePath] },
      { root: project.projectFolder, members: projectFiles.map((file) => file.path) },
    ]);
    const files = [{ path: databasePath, size: (await fs.stat(databaseCopy)).size }, ...projectFiles.map((file) => ({ path: file.path, size: file.size }))];
    return { ...(await storeArchive(deps, projectId, archive)), files: files.sort((left, right) => left.path.localeCompare(right.path)) };
  } finally {
    await fs.rm(workFolder, { recursive: true, force: true });
  }
}

/** Stores an archive by its hash and links it for download. */
async function storeArchive(deps: DownloadLinkDependencies, projectId: string, archive: string): Promise<Omit<ProjectArchive, 'files'>> {
  const hash = await hashFile(archive);
  await uploadStoredFile(deps.storage, projectId, archive, { hash, size: (await fs.stat(archive)).size });
  const link = await deps.links.createDownloadLink(projectId, hash, path.basename(archive));
  return { archiveUrl: link.url, expiresAt: link.expiresAt };
}

/** Every regular file under the folder, by project-relative path. */
async function listFolderFiles(project: ToolProject, absoluteFolder: string): Promise<{ path: string; size: number }[]> {
  const entries = await fs.readdir(absoluteFolder, { recursive: true, withFileTypes: true });
  const files = [];
  for (const entry of entries.filter((candidate) => candidate.isFile())) {
    const absolute = path.join(entry.parentPath, entry.name);
    files.push({ path: projectRelative(project, absolute), size: (await fs.stat(absolute)).size });
  }
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

function projectRelative(project: ToolProject, absolute: string): string {
  return path.relative(project.projectFolder, absolute).split(path.sep).join('/');
}
