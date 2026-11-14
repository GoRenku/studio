import { StructuredError } from '@gorenku/studio-diagnostics';

/** The file index names a blob that the bucket no longer holds. */
export function fileBlobMissing(projectPath: string, blobKey: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_FILE_BLOB_MISSING',
    message: `The stored bytes of ${projectPath} are missing (${blobKey}).`,
    suggestion: 'Write or upload the file again.',
  });
}
