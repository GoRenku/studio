import path from 'node:path';
import type { ProjectRelativePath } from '../../../client/index.js';
import { FDX_EXPORT_PATH, type FdxExportReplacement } from '../../../client/screenplay/fdx-updates.js';
import { readProjectRecord } from '../../database/access/project.js';
import { openProjectSession } from '../../database/lifecycle/active-session.js';
import { ProjectDataError } from '../../project-data-error.js';
import { studioScreenplayFdxExportResourceKey } from '../../studio-coordination/resource-keys.js';
import type { ProjectFileSource } from '../../project-files/project-file-source.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import { createFdxExportFolders, requireFdxImport, resolveFdxExportPath, type FdxUpdateProjectInput } from './external-file.js';
import { mapFdxScreenplay } from './mapping/screenplay.js';
import { parseFdxDocument } from './parser/document.js';
import { requireImportSourceSha256 } from './persistence/import-record.js';
import { decodeFdxSource, MAX_FDX_SOURCE_BYTES, readFdxSourceBytes, stageFdxSource } from './source.js';

/** The handoff file's bytes, for editions where the person cannot open its folder. */
export interface FdxExportFile {
  fileName: string;
  bytes: Buffer;
}

/** An updated export from a file outside the Project or a Project file such as an upload, or from bytes the caller received. */
export type ReplaceFdxExportFileInput = FdxUpdateProjectInput & (
  | (ProjectFileSource & { bytes?: never })
  | { bytes: Uint8Array; sourcePath?: never; sourceProjectPath?: never }
);

/** The current handoff file; a project without one fails with `SCREENPLAY_FDX_SOURCE_NOT_FOUND`. */
export async function readFdxExportFile(input: FdxUpdateProjectInput): Promise<FdxExportFile> {
  const { session, files } = await openProjectSession(input);
  try {
    requireFdxImport(session);
    const exportPath = resolveFdxExportPath(files);
    return { fileName: path.posix.basename(exportPath), bytes: await readFdxSourceBytes(files, exportPath) };
  } finally {
    session.close();
  }
}

/**
 * Puts an updated FDX export in place of the project's handoff file, as
 * exporting from Final Draft into that folder does locally. The bytes must
 * be a Final Draft screenplay Renku can read. They replace the file whole,
 * so a status check never reads half a file. Nothing is accepted: the
 * person reviews and applies the update in Studio.
 */
export async function replaceFdxExportFile(input: ReplaceFdxExportFileInput): Promise<FdxExportReplacement> {
  const { session, files } = await openProjectSession(input);
  try {
    const bytes = input.bytes === undefined
      ? await readFdxExportSource(files, input)
      : requireFdxExportBytes(input.bytes);
    const source = decodeFdxSource(FDX_EXPORT_PATH, bytes);
    mapFdxScreenplay(parseFdxDocument(source.xml), source.sha256);
    const accepted = requireImportSourceSha256(session, requireFdxImport(session));
    const exportPath = createFdxExportFolders(files);
    await writeFdxExport(files, exportPath, bytes);
    const project = readProjectRecord(session);
    if (!project) {
      throw new ProjectDataError('PROJECT_DATA021', 'Project database has no project row.');
    }
    return {
      project: { id: project.id, projectName: input.projectName },
      exportPath: FDX_EXPORT_PATH,
      sourceSha256: source.sha256,
      state: source.sha256 === accepted ? 'current' : 'pending',
      resourceKeys: [studioScreenplayFdxExportResourceKey()],
    };
  } finally {
    session.close();
  }
}

function requireFdxExportBytes(bytes: Uint8Array): Buffer {
  if (bytes.byteLength === 0) {
    throw new ProjectDataError('SCREENPLAY_FDX_SOURCE_NOT_FILE', 'The uploaded FDX export is empty.', {
      suggestion: 'Choose the FDX file exported from Final Draft.',
    });
  }
  if (bytes.byteLength > MAX_FDX_SOURCE_BYTES) {
    throw new ProjectDataError('SCREENPLAY_FDX_SOURCE_TOO_LARGE', 'FDX source exceeds the 10 MiB limit.', {
      suggestion: 'Choose a Final Draft screenplay under 10 MiB.',
    });
  }
  return Buffer.from(bytes);
}

/** Reads an export from a file outside the Project, or a Project file, through a copy in tmp/imports. */
async function readFdxExportSource(files: ProjectFileStore, source: ProjectFileSource): Promise<Buffer> {
  const stagedSourcePath = await stageFdxSource(files, source);
  try {
    return await readFdxSourceBytes(files, stagedSourcePath);
  } finally {
    files.remove(stagedSourcePath, { recursive: false });
  }
}

async function writeFdxExport(files: ProjectFileStore, exportPath: ProjectRelativePath, bytes: Buffer): Promise<void> {
  try {
    await files.writeBytes(exportPath, bytes);
  } catch (error) {
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw new ProjectDataError('SCREENPLAY_FDX_EXPORT_WRITE_FAILED', `Cannot write the FDX export: ${exportPath}.`, {
      suggestion: 'Check that the project folder is writable, then put the export in place again.',
    });
  }
}
