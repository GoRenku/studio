import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { packTarArchive } from '../archives/tar-archive.js';
import { hashFile } from '../saver/file-scan.js';
import { uploadStoredFile } from '../saver/stored-file-upload.js';
import type { DownloadLinkDependencies } from './download-links.js';
import { resolveInsideProject, type ToolProject } from './project-context.js';
import { sandboxError } from './tool-results.js';

/** One project folder as a `.tar` archive with a one-hour download link, and the files the folder holds. */
export interface ProjectFolderArchive {
  folder: string;
  archiveUrl: string;
  expiresAt: string;
  files: { path: string; size: number }[];
}

/**
 * Packs a project folder's contents into a `.tar` named after the folder, the
 * same shape renku_upload unpacks, stores it by its hash and links it for
 * download. The listing names each file by its project-relative path.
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
    await packTarArchive(absolute, '.', archive);
    const hash = await hashFile(archive);
    await uploadStoredFile(deps.storage, projectId, archive, { hash, size: (await fs.stat(archive)).size });
    const link = await deps.links.createDownloadLink(projectId, hash, path.basename(archive));
    return { folder: relativeFolder, archiveUrl: link.url, expiresAt: link.expiresAt, files };
  } finally {
    await fs.rm(workFolder, { recursive: true, force: true });
  }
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
