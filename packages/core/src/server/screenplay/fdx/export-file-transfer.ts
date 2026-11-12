import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FDX_EXPORT_PATH, type FdxExportReplacement } from '../../../client/screenplay/fdx-updates.js';
import { readProjectRecord } from '../../database/access/project.js';
import { openProjectSession } from '../../database/lifecycle/active-session.js';
import { ProjectDataError } from '../../project-data-error.js';
import { createFdxExportFolders, requireFdxImport, resolveFdxExportPath, type FdxUpdateProjectInput } from './external-file.js';
import { mapFdxScreenplay } from './mapping/screenplay.js';
import { parseFdxDocument } from './parser/document.js';
import { requireImportSourceSha256 } from './persistence/import-record.js';
import { decodeFdxSource, MAX_FDX_SOURCE_BYTES, readFdxSourceBytes } from './source.js';

/** The handoff file's bytes, for editions where the person cannot open its folder. */
export interface FdxExportFile {
  fileName: string;
  bytes: Buffer;
}

/** An updated export from a file the caller can read, or from bytes it received. */
export type ReplaceFdxExportFileInput = FdxUpdateProjectInput & (
  | { sourcePath: string; bytes?: never }
  | { bytes: Uint8Array; sourcePath?: never }
);

/** The current handoff file; a project without one fails with `SCREENPLAY_FDX_SOURCE_NOT_FOUND`. */
export async function readFdxExportFile(input: FdxUpdateProjectInput): Promise<FdxExportFile> {
  const { session, projectFolder } = await openProjectSession(input);
  try {
    requireFdxImport(session);
    const exportPath = resolveFdxExportPath(session, projectFolder);
    return { fileName: path.basename(exportPath), bytes: readFdxSourceBytes(exportPath) };
  } finally {
    session.close();
  }
}

/**
 * Puts an updated FDX export in place of the project's handoff file, as
 * exporting from Final Draft into that folder does locally. The bytes must
 * be a Final Draft screenplay Renku can read. They replace the file by
 * rename, so a status check never reads half a file. Nothing is accepted:
 * the person reviews and applies the update in Studio.
 */
export async function replaceFdxExportFile(input: ReplaceFdxExportFileInput): Promise<FdxExportReplacement> {
  const bytes = input.sourcePath === undefined
    ? requireFdxExportBytes(input.bytes)
    : readFdxSourceBytes(path.resolve(input.sourcePath));
  const source = decodeFdxSource(FDX_EXPORT_PATH, bytes);
  mapFdxScreenplay(parseFdxDocument(source.xml), source.sha256);
  const { session, projectFolder } = await openProjectSession(input);
  try {
    const accepted = requireImportSourceSha256(session, requireFdxImport(session));
    const exportPath = createFdxExportFolders(session, projectFolder);
    writeFdxExportByRename(exportPath, bytes);
    resolveFdxExportPath(session, projectFolder);
    const project = readProjectRecord(session);
    if (!project) {
      throw new ProjectDataError('PROJECT_DATA021', 'Project database has no project row.');
    }
    return {
      project: { id: project.id, projectName: input.projectName },
      exportPath: FDX_EXPORT_PATH,
      sourceSha256: source.sha256,
      state: source.sha256 === accepted ? 'current' : 'pending',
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

/** Writes beside the handoff file, then renames over it. */
function writeFdxExportByRename(exportPath: string, bytes: Buffer): void {
  const staging = path.join(path.dirname(exportPath), `.${path.basename(exportPath)}.${randomUUID()}.writing`);
  try {
    fs.writeFileSync(staging, bytes, { flag: 'wx' });
    fs.renameSync(staging, exportPath);
  } catch {
    throw new ProjectDataError('SCREENPLAY_FDX_EXPORT_WRITE_FAILED', `Cannot write the FDX export: ${exportPath}.`, {
      suggestion: 'Check that the project folder is writable, then put the export in place again.',
    });
  } finally {
    fs.rmSync(staging, { force: true });
  }
}
