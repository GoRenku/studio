import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import { unpackTarArchive } from '../archives/tar-archive.js';
import type { LinksClient, PendingUpload, UploadPlacement } from '../links/links-client.js';
import { resolveInsideProject, resolveToolProject, type ToolProject } from './project-context.js';
import { sandboxError } from './tool-results.js';

/** Where uploads land when the agent names no folder. */
export const DEFAULT_UPLOAD_FOLDER = 'tmp/uploads';

/** Archive names that can be unpacked on arrival, each with the extension its folder name drops. */
const ARCHIVE_EXTENSIONS: readonly string[] = ['.tar.gz', '.tgz', '.tar'];

/** The folder as a normalized project-relative path under tmp/; anything else is refused. */
export function requireUploadFolder(folder: string): string {
  const normalized = path.posix.normalize(folder).replace(/\/+$/, '');
  if (path.posix.isAbsolute(folder) || folder.includes('\\') || !normalized.startsWith('tmp/')) {
    throw sandboxError('SANDBOX_UPLOAD_INVALID', `${folder} is not a folder under the project's tmp/ folder.`, 'Pass a project-relative folder such as tmp/uploads/crops.');
  }
  return normalized;
}

/** The folder an archive unpacks into, named after the archive without its extension; null for a name that is not a tar archive. */
export function archiveFolderName(fileName: string): string | null {
  const extension = ARCHIVE_EXTENSIONS.find((candidate) => fileName.toLowerCase().endsWith(candidate));
  const name = extension ? fileName.slice(0, -extension.length) : '';
  return name.length > 0 ? name : null;
}

/** The project-relative path an upload arrives at: the file in its folder, or the folder an archive unpacks into. */
export function arrivedUploadPath(placement: UploadPlacement, fileName: string): string {
  const name = placement.unpack ? archiveFolderName(fileName) : fileName;
  if (!name) {
    throw sandboxError('SANDBOX_UPLOAD_INVALID', `${fileName} is not a .tar, .tar.gz or .tgz archive, so it cannot be unpacked.`, 'Pass unpack only for tar archives.');
  }
  return `${placement.folder}/${name}`;
}

/**
 * Moves every finished upload into its project, at the folder it was sent
 * with; archives sent with unpack are unpacked there instead. Runs before each
 * renku_command. An upload that cannot be placed, such as an unsafe archive,
 * is dropped, and after the others are placed the call fails naming it.
 */
export async function pullPendingUploads(links: LinksClient): Promise<string[]> {
  const pulled: string[] = [];
  const refused: StructuredError[] = [];
  for (const pending of await links.listPendingUploads()) {
    const project = await resolveToolProject(pending.projectName).catch(() => null);
    if (!project) {
      continue;
    }
    try {
      pulled.push(`${pending.projectName}/${await placePendingUpload(links, project, pending)}`);
    } catch (error) {
      if (!isStructuredError(error)) {
        throw error;
      }
      refused.push(error);
    }
    await links.deletePendingUpload(pending.key);
  }
  if (refused.length > 0) {
    throw combinedFailure(refused);
  }
  return pulled;
}

async function placePendingUpload(links: LinksClient, project: ToolProject, pending: PendingUpload): Promise<string> {
  const relativePath = arrivedUploadPath({ folder: requireUploadFolder(pending.folder), unpack: pending.unpack }, pending.fileName);
  const target = resolveInsideProject(project, relativePath, 'SANDBOX_UPLOAD_INVALID');
  if (pending.unpack) {
    await unpackPendingArchive(links, pending, target);
  } else {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await downloadPendingUpload(links, pending, target);
  }
  return relativePath;
}

/**
 * The archive is kept outside the project while it is checked; it unpacks
 * into a staging folder beside the target, which then replaces the target.
 * A refused archive leaves the project untouched.
 */
async function unpackPendingArchive(links: LinksClient, pending: PendingUpload, target: string): Promise<void> {
  const workFolder = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-upload-'));
  const staging = path.join(path.dirname(target), `.${path.basename(target)}.unpacking-${randomUUID().slice(0, 8)}`);
  try {
    const archive = path.join(workFolder, pending.fileName);
    await downloadPendingUpload(links, pending, archive);
    await unpackTarArchive(archive, staging);
    await fs.rm(target, { recursive: true, force: true });
    await fs.rename(staging, target);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
    await fs.rm(workFolder, { recursive: true, force: true });
  }
}

async function downloadPendingUpload(links: LinksClient, pending: PendingUpload, file: string): Promise<void> {
  await pipeline(Readable.fromWeb((await links.openPendingUpload(pending.key)) as WebReadableStream<Uint8Array>), createWriteStream(file));
}

function combinedFailure(errors: StructuredError[]): StructuredError {
  if (errors.length === 1) {
    return errors[0]!;
  }
  return new StructuredError({
    code: errors[0]!.code,
    message: errors.map((error) => error.message).join(' '),
    issues: errors.flatMap((error) => error.issues),
    suggestion: errors[0]!.suggestion,
  });
}
