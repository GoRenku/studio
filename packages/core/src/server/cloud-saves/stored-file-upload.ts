import fs from 'node:fs/promises';
import type { CloudStorageClient } from './cloud-storage-client.js';

/** Files over this size go up in parts. */
export const MULTIPART_THRESHOLD_BYTES = 64 * 1024 ** 2;
const PART_BYTES = 32 * 1024 ** 2;

/** Puts one file into storage under its SHA-256, in parts when it is large; an existing hash is left as it is. */
export async function uploadStoredFile(client: CloudStorageClient, projectId: string, absolutePath: string, file: { hash: string; size: number }): Promise<void> {
  if (await client.hasStoredFile(projectId, file.hash)) {
    return;
  }
  if (file.size <= MULTIPART_THRESHOLD_BYTES) {
    await client.putStoredFile(projectId, file.hash, await fs.readFile(absolutePath));
    return;
  }
  const uploadId = await client.createStoredFileUpload(projectId, file.hash);
  if (!uploadId) {
    return;
  }
  const parts: { partNumber: number; etag: string }[] = [];
  const handle = await fs.open(absolutePath, 'r');
  try {
    for (let offset = 0, partNumber = 1; offset < file.size; offset += PART_BYTES, partNumber += 1) {
      const buffer = Buffer.alloc(Math.min(PART_BYTES, file.size - offset));
      await handle.read(buffer, 0, buffer.length, offset);
      parts.push(await client.putStoredFilePart(projectId, file.hash, uploadId, partNumber, buffer));
    }
  } finally {
    await handle.close();
  }
  await client.completeStoredFileUpload(projectId, file.hash, uploadId, parts);
}
