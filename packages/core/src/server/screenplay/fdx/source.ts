import { createHash } from 'node:crypto';
import path from 'node:path';
import type { ProjectRelativePath } from '../../../client/index.js';
import { importProjectTemporaryFile } from '../../project-asset-files/index.js';
import { ProjectDataError } from '../../project-data-error.js';
import { projectFileSourceName, type ProjectFileSource } from '../../project-files/project-file-source.js';
import type { ProjectFileStat, ProjectFileStore } from '../../project-files/project-file-store.js';
import { FDX_LIMITS } from './limits.js';

export const MAX_FDX_SOURCE_BYTES = FDX_LIMITS.sourceBytes;

export interface FdxSource {
  filename: string;
  bytes: Buffer;
  sha256: string;
  xml: string;
}

/**
 * Copies an FDX file, from outside the Project or from a Project file such
 * as an upload, into tmp/imports, where it is read. The caller removes the
 * copy.
 */
export async function stageFdxSource(files: ProjectFileStore, source: ProjectFileSource): Promise<ProjectRelativePath> {
  try {
    const staged = await importProjectTemporaryFile({ files, destination: { kind: 'import' }, source });
    return staged.projectRelativePath;
  } catch (error) {
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw sourceError('SCREENPLAY_FDX_SOURCE_UNREADABLE', `FDX source could not be copied into the Project: ${projectFileSourceName(source)}.`);
  }
}

// Stat before and after the read: an exporter that is still writing, or that
// saves by renaming over the file, shows up as a changed size or time.
export async function readFdxSourceBytes(files: ProjectFileStore, projectPath: ProjectRelativePath): Promise<Buffer> {
  const before = files.stat(projectPath);
  if (!before) {
    throw sourceError('SCREENPLAY_FDX_SOURCE_NOT_FOUND', `FDX source could not be opened: ${projectPath}.`);
  }
  if (before.kind !== 'file') {
    throw sourceError('SCREENPLAY_FDX_SOURCE_NOT_FILE', 'FDX source is not a regular file.');
  }
  if (before.size > MAX_FDX_SOURCE_BYTES) {
    throw sourceError('SCREENPLAY_FDX_SOURCE_TOO_LARGE', 'FDX source exceeds the 10 MiB limit.');
  }
  let bytes: Uint8Array;
  try {
    bytes = await files.readBytes(projectPath);
  } catch (error) {
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw sourceError('SCREENPLAY_FDX_SOURCE_UNREADABLE', `FDX source could not be read: ${projectPath}.`);
  }
  if (bytes.byteLength > MAX_FDX_SOURCE_BYTES) {
    throw sourceError('SCREENPLAY_FDX_SOURCE_TOO_LARGE', 'FDX source exceeds the 10 MiB limit.');
  }
  const after = files.stat(projectPath);
  if (bytes.byteLength === 0 || bytes.byteLength !== before.size || !sameFileVersion(before, after)) {
    throw sourceError('SCREENPLAY_FDX_SOURCE_CHANGED', 'FDX export is still settling.');
  }
  return Buffer.from(bytes);
}

function sameFileVersion(left: ProjectFileStat, right: ProjectFileStat | null): boolean {
  return right !== null && left.kind === right.kind && left.size === right.size && left.modifiedMs === right.modifiedMs;
}

export function decodeFdxSource(sourcePath: string, bytes: Buffer): FdxSource {
  let xml: string;
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw sourceError('SCREENPLAY_FDX_INVALID_XML', 'FDX source is not valid UTF-8 XML.');
  }

  return {
    filename: path.basename(sourcePath),
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    xml,
  };
}

function sourceError(code: string, message: string): ProjectDataError {
  return new ProjectDataError(code, message, {
    suggestion: 'Choose a readable Final Draft XML screenplay file.',
  });
}
