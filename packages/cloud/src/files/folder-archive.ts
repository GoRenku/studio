import { fileBlobMissing } from './file-store-errors.js';
import { tarEndBlocks, tarMemberHeader, tarPadding } from './tar-format.js';

/** One member of a folder archive: its path inside the archive, and for a file the blob that holds it. */
export type FolderArchiveMember =
  | { kind: 'folder'; path: string; modifiedMs: number }
  | { kind: 'file'; path: string; modifiedMs: number; size: number; blobKey: string };

function headerOf(member: FolderArchiveMember): Uint8Array {
  return tarMemberHeader({ path: member.path, kind: member.kind, size: member.kind === 'file' ? member.size : 0, modifiedMs: member.modifiedMs });
}

/** The archive's length in bytes, known before any blob is read, so the download says its size. */
export function folderArchiveSize(members: readonly FolderArchiveMember[]): number {
  const membersSize = members.reduce((sum, member) => {
    const body = member.kind === 'file' ? member.size + tarPadding(member.size) : 0;
    return sum + headerOf(member).length + body;
  }, 0);
  return membersSize + tarEndBlocks().length;
}

/**
 * A `.tar` of a folder's members, streamed from their blobs one after
 * another: the same shape renku_upload unpacks. A blob the bucket no longer
 * holds fails the stream with CLOUD_FILE_BLOB_MISSING.
 */
export function folderArchiveStream(bucket: R2Bucket, members: readonly FolderArchiveMember[]): ReadableStream<Uint8Array> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  void (async () => {
    const writer = writable.getWriter();
    try {
      for (const member of members) {
        await writer.write(headerOf(member));
        if (member.kind === 'file') {
          await writeBlob(bucket, member, writer);
          await writer.write(new Uint8Array(tarPadding(member.size)));
        }
      }
      await writer.write(tarEndBlocks());
      await writer.close();
    } catch (error) {
      await writer.abort(error);
    }
  })();
  return readable;
}

async function writeBlob(bucket: R2Bucket, member: Extract<FolderArchiveMember, { kind: 'file' }>, writer: WritableStreamDefaultWriter<Uint8Array>): Promise<void> {
  const stored = await bucket.get(member.blobKey);
  if (!stored) throw fileBlobMissing(member.path, member.blobKey);
  const reader = (stored.body as ReadableStream<Uint8Array>).getReader();
  for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
    await writer.write(piece.value);
  }
}
