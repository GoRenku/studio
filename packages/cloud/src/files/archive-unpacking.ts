import { createDiagnosticError, isStructuredError, StructuredError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { validateProjectFilePath, type ProjectRelativePath } from '@gorenku/studio-core/server';
import type { CloudProjectFileStore, StoredBlob } from './cloud-project-file-store.js';
import { fileBlobMissing } from './file-store-errors.js';
import { sha256PassThrough, withKnownLength } from './sha256-stream.js';
import { readTarEntries } from './tar-reader.js';

/** Archive names that unpack on arrival, each with the extension its folder name drops; gzip ones decompress first. */
const ARCHIVE_EXTENSIONS: readonly { extension: string; gzip: boolean }[] = [
  { extension: '.tar.gz', gzip: true },
  { extension: '.tgz', gzip: true },
  { extension: '.tar', gzip: false },
];

/** The folder an archive unpacks into, named after it without its extension; null for a name that is not a tar archive. */
export function archiveFolderName(fileName: string): string | null {
  const archive = ARCHIVE_EXTENSIONS.find(({ extension }) => fileName.toLowerCase().endsWith(extension));
  const name = archive ? fileName.slice(0, -archive.extension.length) : '';
  return name.length > 0 ? name : null;
}

function isGzipArchive(fileName: string): boolean {
  return ARCHIVE_EXTENSIONS.some(({ extension, gzip }) => gzip && fileName.toLowerCase().endsWith(extension));
}

function archiveRefused(fileName: string, issues: DiagnosticIssue[]): StructuredError {
  return new StructuredError({
    code: 'CLOUD_UPLOAD_ARCHIVE_REFUSED',
    message: `${fileName} was not unpacked, and nothing from it was written: ${issues.map((issue) => issue.message).join(' ')}`,
    issues,
    suggestion: 'Pack only regular files and folders with paths inside the archive, such as tar -cf sources.tar -C sources ., then upload it again.',
  });
}

/**
 * Unpacks an uploaded `.tar`, `.tar.gz` or `.tgz` blob into `target`, one
 * new blob per member file, read once from R2 inside the Project object. The
 * folder's previous contents are replaced in one transaction. A member that
 * is a link or a device, or whose path is absolute or leaves the archive,
 * refuses the whole archive: every refused member is named, the blobs already
 * written are deleted, and the Project is unchanged. `alsoInTransaction`
 * runs in the transaction that places the members.
 */
export async function unpackArchiveBlob(input: {
  bucket: R2Bucket;
  files: CloudProjectFileStore;
  archive: StoredBlob & { fileName: string };
  target: ProjectRelativePath;
  alsoInTransaction?: () => void;
}): Promise<void> {
  const stored = await input.bucket.get(input.archive.blobKey);
  if (!stored) throw fileBlobMissing(input.target, input.archive.blobKey);
  const body = stored.body as ReadableStream<Uint8Array>;
  const source = isGzipArchive(input.archive.fileName) ? body.pipeThrough(new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>) : body;
  const issues: DiagnosticIssue[] = [];
  const folders: ProjectRelativePath[] = [];
  const written: (StoredBlob & { path: ProjectRelativePath })[] = [];
  try {
    for await (const entry of readTarEntries(source, input.archive.fileName)) {
      if (entry.kind === 'refused') {
        issues.push(createDiagnosticError('CLOUD_UPLOAD_ARCHIVE_REFUSED', `${entry.path}: ${entry.reason}.`, { path: [input.archive.fileName, entry.path] }));
        continue;
      }
      const path = memberProjectPath(input.target, entry.path, input.archive.fileName, issues);
      if (path === null) continue;
      if (entry.kind === 'folder') {
        folders.push(path);
      } else if (issues.length === 0) {
        written.push({ path, ...(await storeMember(input.bucket, input.files.newBlobKey(), entry.body, entry.size)) });
      }
    }
    if (issues.length > 0) throw archiveRefused(input.archive.fileName, issues);
    input.files.replaceFolderWithBlobs(input.target, { folders, files: written }, input.alsoInTransaction);
  } catch (error) {
    if (written.length > 0) await input.bucket.delete(written.map((file) => file.blobKey));
    throw error;
  }
}

function memberProjectPath(target: ProjectRelativePath, memberPath: string, fileName: string, issues: DiagnosticIssue[]): ProjectRelativePath | null {
  if (memberPath === '') return null;
  const path = `${target}/${memberPath}` as ProjectRelativePath;
  try {
    validateProjectFilePath(path);
    return path;
  } catch (error) {
    if (!isStructuredError(error)) throw error;
    issues.push(createDiagnosticError('CLOUD_UPLOAD_ARCHIVE_REFUSED', `${memberPath}: ${error.message}`, { path: [fileName, memberPath] }));
    return null;
  }
}

async function storeMember(bucket: R2Bucket, blobKey: string, body: ReadableStream<Uint8Array>, size: number): Promise<StoredBlob> {
  const hashed = sha256PassThrough();
  await bucket.put(blobKey, withKnownLength(body.pipeThrough(hashed.stream), size));
  return { blobKey, ...hashed.result() };
}
