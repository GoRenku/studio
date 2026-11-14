import { StructuredError } from '@gorenku/studio-diagnostics';

/** The file index names a blob that the bucket no longer holds. */
export function fileBlobMissing(projectPath: string, blobKey: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_FILE_BLOB_MISSING',
    message: `The stored bytes of ${projectPath} are missing (${blobKey}).`,
    suggestion: 'Write or upload the file again.',
  });
}

/** A Studio response named a stored object that the bucket does not hold. */
export function storedObjectMissing(blobKey: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_FILE_BLOB_MISSING',
    message: `The stored bytes of this file are missing (${blobKey}).`,
    suggestion: 'Write or upload the file again.',
  });
}

/** A Studio response's stored-object header does not describe a stored object. */
export function storedObjectHeaderInvalid(): StructuredError {
  return new StructuredError({
    code: 'CLOUD_STORED_OBJECT_HEADER_INVALID',
    message: 'A Project object answered with a stored-object header the front door cannot read.',
    suggestion: 'This is a defect in Renku Cloud; report it.',
  });
}

/** A Project's index is written whole only when the Project arrives, before any file is in it. */
export function fileIndexNotEmpty(): StructuredError {
  return new StructuredError({
    code: 'CLOUD_FILE_INDEX_NOT_EMPTY',
    message: 'This Project already has files, so its file index cannot be written whole.',
    suggestion: 'Place a sample film or a moved-in Project only in a new Project object.',
  });
}
