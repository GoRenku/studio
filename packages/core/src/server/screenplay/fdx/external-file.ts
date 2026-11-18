import { createHash } from 'node:crypto';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import type { ProjectRelativePath } from '../../../client/index.js';
import { FDX_EXPORT_PATH, type FdxUpdateStatus } from '../../../client/screenplay/fdx-updates.js';
import type { RenkuConfigPathOptions } from '../../config/index.js';
import { openProjectSession } from '../../database/lifecycle/active-session.js';
import type { DatabaseSession } from '../../database/lifecycle/store.js';
import { ProjectDataError } from '../../project-data-error.js';
import type { ProjectFileStat, ProjectFileStore } from '../../project-files/project-file-store.js';
import { readScreenplayImport, requireImportSourceSha256 } from './persistence/import-record.js';
import { readFdxSourceBytes } from './source.js';

export type FdxUpdateProjectInput = RenkuConfigPathOptions & { projectName: string };

const FDX_EXPORT_FOLDER = 'screenplay/edit' as ProjectRelativePath;
const FDX_EXPORT_FILE = FDX_EXPORT_PATH as ProjectRelativePath;

/** The handoff file's Project path, once its folders are folders and the file, when present, is a file. */
export function resolveFdxExportPath(files: ProjectFileStore): ProjectRelativePath {
  for (const folder of ['screenplay' as ProjectRelativePath, FDX_EXPORT_FOLDER]) {
    const stats = statExportPath(files, folder);
    if (stats && stats.kind !== 'folder') {
      throw invalidExportPath(folder);
    }
  }
  const stats = statExportPath(files, FDX_EXPORT_FILE);
  if (stats && stats.kind !== 'file') {
    throw invalidExportPath(FDX_EXPORT_FILE);
  }
  return FDX_EXPORT_FILE;
}

function statExportPath(files: ProjectFileStore, projectPath: ProjectRelativePath): ProjectFileStat | null {
  try {
    return files.stat(projectPath);
  } catch (error) {
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw new ProjectDataError('SCREENPLAY_FDX_SOURCE_UNREADABLE', `Cannot inspect export path: ${projectPath}.`);
  }
}

function invalidExportPath(exportPath: string): ProjectDataError {
  return new ProjectDataError('SCREENPLAY_FDX_EXPORT_PATH_INVALID',
    `External export must be a separate regular file with no symlinked path segments: ${exportPath}.`);
}

export function requireFdxImport(session: DatabaseSession) {
  const currentImport = readScreenplayImport(session);
  if (!currentImport) {
    throw new ProjectDataError('SCREENPLAY_FDX_UPDATE_NOT_APPLICABLE', 'This Project has no accepted FDX screenplay.');
  }
  return currentImport;
}

export async function prepareFdxExportFolder(input: FdxUpdateProjectInput): Promise<{ exportPath: string }> {
  const { session, projectFolder, files } = await openProjectSession(input);
  try {
    requireFdxImport(session);
    return { exportPath: path.join(projectFolder, createFdxExportFolders(files)) };
  } finally {
    session.close();
  }
}

/** Creates only the handoff file's folders and returns the checked file path. */
export function createFdxExportFolders(files: ProjectFileStore): ProjectRelativePath {
  resolveFdxExportPath(files);
  try {
    files.makeFolder(FDX_EXPORT_FOLDER);
  } catch (error) {
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw new ProjectDataError('SCREENPLAY_FDX_SOURCE_UNREADABLE', `Cannot create export folder: ${FDX_EXPORT_FOLDER}.`);
  }
  return resolveFdxExportPath(files);
}

export async function readStableFdxExport(files: ProjectFileStore, acceptedHash: string) {
  const exportPath = resolveFdxExportPath(files);
  const first = await readFdxSourceBytes(files, exportPath);
  const sha256 = createHash('sha256').update(first).digest('hex');
  if (sha256 === acceptedHash) {
    return { exportPath, bytes: first, sha256 };
  }
  await setTimeout(750);
  const second = await readFdxSourceBytes(files, resolveFdxExportPath(files));
  if (createHash('sha256').update(second).digest('hex') !== sha256) {
    throw new ProjectDataError('SCREENPLAY_FDX_SOURCE_CHANGED', 'FDX export is still settling.');
  }
  return { exportPath, bytes: second, sha256 };
}

/**
 * Where the Project's handoff file is, or would be, on this computer. It
 * opens the Project but not the file, so the local Studio server can watch
 * the file for changes saved outside Renku; whether the Project has an
 * accepted FDX import is the update status's answer, not this one's.
 */
export async function readFdxExportLocation(input: FdxUpdateProjectInput): Promise<{ exportPath: string }> {
  const { session, projectFolder } = await openProjectSession(input);
  session.close();
  return { exportPath: path.join(projectFolder, FDX_EXPORT_FILE) };
}

export async function readFdxUpdateStatus(input: FdxUpdateProjectInput): Promise<FdxUpdateStatus> {
  const { session, projectFolder, files } = await openProjectSession(input);
  try {
    const currentImport = readScreenplayImport(session);
    if (!currentImport) {
      return { state: 'notApplicable' };
    }
    const common = {
      exportPath: path.join(projectFolder, 'screenplay/edit/script.fdx'),
      acceptedSourceSha256: requireImportSourceSha256(session, currentImport),
    };
    try {
      const source = await readStableFdxExport(files, common.acceptedSourceSha256);
      // No transaction spans settling. Re-read the accepted baseline after it.
      common.acceptedSourceSha256 = requireImportSourceSha256(session, requireFdxImport(session));
      return { ...common, state: source.sha256 === common.acceptedSourceSha256 ? 'current' : 'pending', sourceSha256: source.sha256 };
    } catch (error) {
      if (!(error instanceof ProjectDataError)) {
        throw error;
      }
      if (error.code === 'SCREENPLAY_FDX_SOURCE_NOT_FOUND') {
        return { ...common, state: 'missing' };
      }
      if (error.code === 'SCREENPLAY_FDX_SOURCE_CHANGED') {
        return { ...common, state: 'settling' };
      }
      return { ...common, state: 'unavailable', diagnostics: [{
        code: error.code, message: error.message, severity: 'error', location: { path: ['screenplay', 'export'] },
      }] };
    }
  } finally {
    session.close();
  }
}
